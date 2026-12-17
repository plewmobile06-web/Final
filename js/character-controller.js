// รับปุ่มเดิน/วิ่ง/กระโดด, กล้องบุคคลที่ 3 แบบ Genshin Impact (เมาส์หมุนกล้องอิสระ ตัวละครหันตามทิศที่เดิน)
// และอัปเดตแอนิเมชันตัวละคร
import * as THREE from 'three';

const WALK_SPEED = 1.6;           // เมตร/วินาที (ใช้เมื่อคำนวณจากท่าไม่ได้)
const RUN_SPEED = 4.5;
const TURN_SPEED = 12;            // ความเร็วหมุนตัวไปทางที่เดิน
const FADE = 0.2;                 // เวลา crossfade ระหว่างแอนิเมชัน (วินาที)
const MOUSE_SENSITIVITY = 0.0025; // เรเดียน/พิกเซล
const CAMERA_TARGET_HEIGHT = 1.3; // กล้องมองไปที่ระดับหน้าอก/ไหล่
const PITCH_MIN = -0.9;           // มุมก้ม/เงยของกล้อง (เรเดียน): ติดลบ = กล้องต่ำมองเงยขึ้นฟ้า
const PITCH_MAX = 1.3;
const DISTANCE_MIN = 1.5;         // ระยะกล้อง (ซูมด้วยลูกกลิ้งเมาส์)
const DISTANCE_MAX = 10;
const CAMERA_MIN_HEIGHT = 0.2;    // กล้องไม่มุดลงใต้พื้น
const FOLLOW_SMOOTH = 10;         // ความหน่วงตอนกล้องตามตัวละคร (มากขึ้น = ตามติดขึ้น)
const ZOOM_SMOOTH = 8;            // ความนุ่มนวลตอนซูม
const AUTO_FOLLOW = 1.2;          // กล้องค่อยๆ หมุนตามตอนวิ่งไปด้านข้าง (เรเดียน/วินาที)
// มุมกล้องตอนตอบคำถาม: ตัวละครหันหน้าเข้ากล้อง เห็นช่วงบน (หัวถึงเอว) อยู่ฝั่งซ้ายของจอ
const QUIZ_DISTANCE = 1.0;        // ใกล้มาก เห็นแค่ช่วงบน (ไม่เห็นขา)
const QUIZ_PITCH = 0.05;
const QUIZ_TARGET_HEIGHT = 1.25;  // มองที่ระดับไหล่/อก
const QUIZ_SCREEN_SHIFT = 0.28;   // เลื่อนภาพให้ตัวละครไปอยู่ซ้าย (สัดส่วนความกว้างจอ)
const QUIZ_BLEND_SPEED = 5;

export class CharacterController {
  constructor(root, mixer, actions, camera, domElement) {
    this.root = root;
    this.mixer = mixer;
    this.actions = actions;
    this.camera = camera;
    this.dom = domElement;
    this.current = null;
    this.jumping = false;
    this.keys = {};
    this.altHeld = false;
    this.rightHeld = false; // คลิกขวาค้างอยู่หรือไม่
    this.paused = false;    // หยุดควบคุมชั่วคราว (เปิดหน้าต่างโจทย์อยู่)

    // ใช้ความเร็วจริงของท่าเดิน/วิ่ง (คำนวณตอน retarget) เท้าจะได้ไม่ลื่นไถล
    const clipSpeed = (action, fallback) => {
      const speed = action.getClip().userData?.speed;
      return speed > 0.3 ? speed : fallback;
    };
    this.walkSpeed = clipSpeed(actions.Walking, WALK_SPEED);
    this.runSpeed = clipSpeed(actions.Run, RUN_SPEED);

    // มุมกล้อง: yaw = หมุนรอบตัวละคร, pitch = ก้ม/เงย, distance = ระยะซูม
    this.yaw = root.rotation.y;
    this.pitch = 0.2;
    this.distance = 4.5;
    this.currentDistance = this.distance;
    this.cameraTarget = root.position.clone().setY(root.position.y + CAMERA_TARGET_HEIGHT);
    this.facing = root.rotation.y; // ทิศที่ตัวละครหันหน้า
    this.override = null;          // ท่าพิเศษที่กำลังเล่น (PickUp / Think): ระหว่างนี้เดินไม่ได้
    this.quizView = false;         // อยู่ในโหมดตอบคำถาม
    this.quizBlend = 0;            // 0 = กล้องปกติ, 1 = กล้องโหมดตอบคำถาม (ค่อยๆ เปลี่ยน)

    // Jump เล่นครั้งเดียว แล้วกลับไปท่าเดิน/ยืน
    const jump = actions.Jump;
    jump.setLoop(THREE.LoopOnce, 1);
    jump.clampWhenFinished = true;
    mixer.addEventListener('finished', (e) => {
      if (e.action === jump) this.jumping = false;
    });

    this.bindInput();
    this.play('Idle');
  }

  get locked() {
    return document.pointerLockElement === this.dom;
  }

  // ซ่อนเมาส์และล็อกไว้ในฉาก (เบราว์เซอร์อนุญาตเฉพาะตอนผู้ใช้กดปุ่ม/คลิก)
  lock() {
    if (this.locked || this.altHeld || this.paused) return;
    const result = this.dom.requestPointerLock();
    if (result instanceof Promise) result.catch(() => {});
  }

  // หยุดควบคุมชั่วคราว (ตอนเปิดหน้าต่างโจทย์): ปล่อยเมาส์และไม่รับปุ่มเดิน
  setPaused(paused) {
    this.paused = paused;
    this.keys = {};
    this.rightHeld = false;
    if (paused) document.exitPointerLock();
    else this.lock();
    this.updateHint();
  }

  // ---------- ท่าพิเศษ ----------
  // เล่นท่าครั้งเดียว (เช่น PickUp) โดยหันหน้าไปทาง facing คืน Promise ตอนเล่นจบ
  // speed = ความเร็วท่า (2 = เร็วขึ้น 2 เท่า)
  playOnce(name, facing, speed = 1) {
    const action = this.actions[name];
    action.timeScale = speed;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    this.override = name;
    this.facing = facing;
    if (this.current === name) action.reset();
    this.play(name);
    return new Promise((resolve) => {
      const onFinished = (e) => {
        if (e.action !== action) return;
        this.mixer.removeEventListener('finished', onFinished);
        resolve();
      };
      this.mixer.addEventListener('finished', onFinished);
    });
  }

  // โหมดตอบคำถาม: ตัวละครหันหน้าเข้ากล้องและเล่นท่าคิด (เล่นครั้งเดียว จะถูกค้างไว้ตอนยกมือ)
  enterQuizView() {
    this.quizView = true;
    this.override = 'Think';
    this.facing = this.yaw + Math.PI;
    const think = this.actions.Think;
    think.setLoop(THREE.LoopOnce, 1);
    think.clampWhenFinished = true;
    think.paused = false;
    if (this.current === 'Think') think.reset();
    this.play('Think');
    this.thinkDone = new Promise((resolve) => {
      const onFinished = (e) => {
        if (e.action !== think) return;
        this.mixer.removeEventListener('finished', onFinished);
        resolve();
      };
      this.mixer.addEventListener('finished', onFinished);
    });
  }

  // ค้างท่าคิดไว้ที่เวลา time (จังหวะที่ยกมือสูงสุด)
  holdThink(time) {
    const think = this.actions.Think;
    think.time = time;
    think.paused = true;
  }

  // ปล่อยท่าคิดให้เล่นต่อจนเอามือลง (รอไม่เกิน 3 วินาที)
  finishThink() {
    this.actions.Think.paused = false;
    return Promise.race([this.thinkDone, new Promise((r) => setTimeout(r, 3000))]);
  }

  exitQuizView() {
    this.quizView = false;
    this.override = null;
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (this.paused) return;
      if (e.key === 'Alt') {
        // กด Alt ค้าง = ปล่อยเมาส์ออกมาใช้งาน
        e.preventDefault();
        this.altHeld = true;
        document.exitPointerLock();
        return;
      }
      this.keys[e.code] = true;
      this.lock();
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') {
        // ปล่อย Alt = ซ่อนเมาส์กลับเข้าเกม
        e.preventDefault();
        this.altHeld = false;
        this.lock();
        return;
      }
      this.keys[e.code] = false;
    });

    // สลับหน้าต่าง/แท็บ: ล้างปุ่มที่ค้างอยู่
    window.addEventListener('blur', () => {
      this.keys = {};
      this.altHeld = false;
      this.rightHeld = false;
    });

    this.dom.addEventListener('click', () => this.lock());

    // คลิกขวาค้าง = วิ่ง (ใช้ document เพราะตอนล็อกเมาส์ event ไม่ผ่าน element)
    document.addEventListener('mousedown', (e) => {
      if (e.button === 2 && !this.paused) this.rightHeld = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.rightHeld = false;
    });
    document.addEventListener('contextmenu', (e) => {
      if (!this.paused) e.preventDefault();
    });

    // แสดงข้อความ "คลิกเพื่อเริ่มควบคุม" ตอนเมาส์ยังไม่ถูกล็อก
    const hint = document.getElementById('lock-hint');
    this.updateHint = () => hint?.classList.toggle('hidden', this.locked || this.altHeld || this.paused);
    document.addEventListener('pointerlockchange', this.updateHint);
    // กันกรณีคลิกขอล็อกเมาส์แล้วล็อกสำเร็จหลังจากหยุดเกมไปแล้ว
    document.addEventListener('pointerlockchange', () => {
      if (this.paused && this.locked) document.exitPointerLock();
    });
    window.addEventListener('keydown', this.updateHint);
    window.addEventListener('keyup', this.updateHint);

    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.paused) return;
      this.yaw -= e.movementX * MOUSE_SENSITIVITY;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * MOUSE_SENSITIVITY, PITCH_MIN, PITCH_MAX);
    });

    this.dom.addEventListener('wheel', (e) => {
      this.distance = THREE.MathUtils.clamp(this.distance + e.deltaY * 0.005, DISTANCE_MIN, DISTANCE_MAX);
    }, { passive: true });
  }

  play(name) {
    if (this.current === name) return;
    const next = this.actions[name];
    const prev = this.actions[this.current];
    next.reset().play();
    if (prev) prev.crossFadeTo(next, FADE, false);
    this.current = name;
  }

  update(dt) {
    if (this.override) {
      // กำลังเล่นท่าพิเศษ: ไม่เดิน แค่หันตัวไปทาง facing
      this.turnToFacing(dt);
      this.updateCamera(dt);
      return;
    }

    const k = this.keys;
    const forwardInput = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const rightInput = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const moving = forwardInput !== 0 || rightInput !== 0;
    const running = k.ShiftLeft || k.ShiftRight || this.rightHeld;

    if (k.Space && !this.jumping) {
      this.jumping = true;
      this.play('Jump');
    }

    if (moving) {
      // ทิศที่เดินเทียบกับมุมกล้อง: W = เดินออกจากกล้อง, S = เดินเข้าหากล้อง, A/D = ซ้าย/ขวาของจอ
      const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const right = new THREE.Vector3(-forward.z, 0, forward.x);
      const dir = forward.multiplyScalar(forwardInput).add(right.multiplyScalar(rightInput)).normalize();
      const speed = running ? this.runSpeed : this.walkSpeed;
      this.root.position.addScaledVector(dir, speed * dt);
      this.facing = Math.atan2(dir.x, dir.z);

      // กล้องค่อยๆ หมุนตามเมื่อวิ่งไปด้านข้าง (วิ่งเข้าหากล้องตรงๆ จะไม่หมุน)
      const diff = Math.atan2(Math.sin(this.facing - this.yaw), Math.cos(this.facing - this.yaw));
      this.yaw += Math.sin(diff) * AUTO_FOLLOW * (running ? 1.5 : 1) * dt;
    }

    // ตัวละครหันหน้าไปทางที่เดิน (ไม่ใช่ทางที่กล้องหัน)
    this.turnToFacing(dt);

    if (!this.jumping) {
      this.play(moving ? (running ? 'Run' : 'Walking') : 'Idle');
    }

    this.updateCamera(dt);
  }

  turnToFacing(dt) {
    const targetQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.facing);
    this.root.quaternion.slerp(targetQuat, Math.min(1, TURN_SPEED * dt));
  }

  // กล้องโคจรรอบตัวละครตามมุม yaw/pitch แบบหน่วงนิดๆ ให้ภาพนุ่มนวล
  // ตอนตอบคำถามจะค่อยๆ เปลี่ยนเป็นมุมเห็นเต็มตัว และเลื่อนตัวละครไปอยู่ซ้ายจอ
  updateCamera(dt) {
    this.quizBlend += ((this.quizView ? 1 : 0) - this.quizBlend) * (1 - Math.exp(-QUIZ_BLEND_SPEED * dt));
    const b = this.quizBlend;
    const lerp = THREE.MathUtils.lerp;

    const desired = this.root.position.clone();
    desired.y += lerp(CAMERA_TARGET_HEIGHT, QUIZ_TARGET_HEIGHT, b);
    this.cameraTarget.lerp(desired, 1 - Math.exp(-FOLLOW_SMOOTH * dt));
    this.currentDistance += (this.distance - this.currentDistance) * (1 - Math.exp(-ZOOM_SMOOTH * dt));

    const distance = lerp(this.currentDistance, QUIZ_DISTANCE, b);
    const pitch = lerp(this.pitch, QUIZ_PITCH, b);
    const target = this.cameraTarget;
    const horizontal = Math.cos(pitch) * distance;
    this.camera.position.set(
      target.x - Math.sin(this.yaw) * horizontal,
      Math.max(CAMERA_MIN_HEIGHT, target.y + Math.sin(pitch) * distance),
      target.z - Math.cos(this.yaw) * horizontal
    );
    this.camera.lookAt(target);

    // เลื่อนภาพ (view offset) ให้ตัวละครไปอยู่ฝั่งซ้าย เว้นที่ให้กล่องโจทย์ด้านขวา
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (b > 0.001) this.camera.setViewOffset(w, h, w * QUIZ_SCREEN_SHIFT * b, 0, w, h);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }
}
