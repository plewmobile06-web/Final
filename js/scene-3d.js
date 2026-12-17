// โหลดโมเดล .vrm, แสง, กล้อง และเล่น AnimationClip (จากไฟล์ .fbx)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { CharacterController } from './character-controller.js';
import { PaperManager } from './papers.js';
import { QuizUI } from './quiz-ui.js';
import { QuestionService, levelForScore } from './question-service.js';
import { selectedTopic, topicName } from './topics.js';
import { saveResult } from './stats.js';

// ตัวละครที่เลือกจาก index.html ('female' | 'male')
const character = localStorage.getItem('selectedCharacter') === 'male' ? 'male' : 'female';
const MODEL_PATH = `3D/${character}.vrm`;
const ANIM_DIR = `3D/animations/${character}/`;
const ANIMATIONS = ['Idle', 'Walking', 'Run', 'Jump', 'PickUp', 'Think'];
const PICKUP_SPEED = 3; // เล่นท่าก้มเก็บกระดาษเร็วขึ้นกี่เท่า
const GAME_SECONDS = 5 * 60; // เวลาต่อเกม

const container = document.getElementById('scene-container');
const status = document.getElementById('status');

// ---------- renderer / scene / camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa0c4e8);
scene.fog = new THREE.Fog(0xa0c4e8, 20, 60);

// ตำแหน่งกล้องถูกควบคุมโดย CharacterController (มุมมองด้านหลังตัวละคร)
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);

// ---------- แสง ----------
scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(5, 10, 5);
sun.castShadow = true;
sun.shadow.camera.left = sun.shadow.camera.bottom = -10;
sun.shadow.camera.right = sun.shadow.camera.top = 10;
scene.add(sun);
scene.add(sun.target);
const SUN_OFFSET = sun.position.clone();

// ---------- พื้น ----------
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ color: 0x7fa36b })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(200, 200, 0x000000, 0x000000);
grid.material.opacity = 0.15;
grid.material.transparent = true;
scene.add(grid);

// ---------- โหลดโมเดล + แอนิเมชัน ----------
const gltfLoader = new GLTFLoader();
gltfLoader.register((parser) => new VRMLoaderPlugin(parser));
// ไฟล์แอนิเมชัน .fbx อ้างถึง texture .png ที่ไม่มีอยู่ (ใช้แค่ท่าทาง) จึงแทนด้วยรูปว่าง 1x1 เพื่อไม่ให้ขึ้น 404
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const fbxManager = new THREE.LoadingManager();
fbxManager.setURLModifier((url) => (/\.(png|jpe?g|tga)$/i.test(url) ? BLANK_PNG : url));
const fbxLoader = new FBXLoader(fbxManager);
let vrm = null;
let mixer = null;
let controller = null;

// แปลงแอนิเมชันจาก .fbx (โครงกระดูก J_Bip_*) ให้เล่นกับโมเดล .vrm ได้ (retarget)
// อิงวิธีเดียวกับตัวอย่าง loadMixamoAnimation ของ three-vrm
//
// หมายเหตุ: ในไฟล์ .fbx ชุดนี้ การเคลื่อนที่ของสะโพก (ขยับขึ้นลง, โน้มตัว, เดินไปข้างหน้า)
// ถูกเก็บไว้ที่โหนด Armature ไม่ใช่ที่กระดูก Hips จึงต้องรวม Armature เข้ากับ Hips ก่อนแปลง
function retargetClip(fbx, vrm, name) {
  const clip = fbx.animations[0];
  fbx.updateMatrixWorld(true);

  // ชื่อโหนดใน .fbx (J_Bip_*) -> ชื่อกระดูก humanoid ของ VRM (hips, spine, ...)
  const nodeToHuman = {};
  for (const [humanName, bone] of Object.entries(vrm.humanoid.rawHumanBones)) {
    if (bone?.node) nodeToHuman[bone.node.name] = humanName;
  }

  const hips = fbx.getObjectByName('J_Bip_C_Hips');
  const armature = hips.parent.parent; // Armature -> Root -> J_Bip_C_Hips
  const restHipsPos = hips.getWorldPosition(new THREE.Vector3());
  const restHipsInv = hips.getWorldQuaternion(new THREE.Quaternion()).invert();
  const vrmHipsHeight = vrm.humanoid.normalizedRestPose.hips.position[1];
  const hipsScale = vrmHipsHeight / restHipsPos.y;
  const isVRM0 = vrm.meta?.metaVersion === '0';
  const flipQuat = (val, i) => (isVRM0 && i % 2 === 0 ? -val : val);

  const restInv = new THREE.Quaternion();
  const parentRest = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const tracks = [];

  for (const track of clip.tracks) {
    const [nodeName, prop] = track.name.split('.');
    const humanName = nodeToHuman[nodeName];
    const target = humanName && vrm.humanoid.getNormalizedBoneNode(humanName);
    const node = fbx.getObjectByName(nodeName);
    if (!target || !node || prop !== 'quaternion' || humanName === 'hips') continue;

    node.getWorldQuaternion(restInv).invert();
    node.parent.getWorldQuaternion(parentRest);
    const values = track.values.slice();
    for (let i = 0; i < values.length; i += 4) {
      q.fromArray(values, i).premultiply(parentRest).multiply(restInv);
      q.toArray(values, i);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${target.name}.quaternion`, track.times, values.map(flipQuat)));
  }

  // ---------- Hips: จำลองท่าทีละเฟรม (Armature + Hips) แล้วอ่านตำแหน่ง/การหมุนในโลก ----------
  const findTrack = (pred) => clip.tracks.find((t) => pred(t.name));
  const armPosTrack = findTrack((n) => n.startsWith('Armature') && n.endsWith('.position'));
  const armQuatTrack = findTrack((n) => n.startsWith('Armature') && n.endsWith('.quaternion'));
  const hipsQuatTrack = findTrack((n) => n === 'J_Bip_C_Hips.quaternion');
  const sample = (track) => track && track.createInterpolant(new Float32Array(track.getValueSize()));
  const armPosAt = sample(armPosTrack);
  const armQuatAt = sample(armQuatTrack);
  const hipsQuatAt = sample(hipsQuatTrack);

  // ใช้เวลาของ track ที่มีคีย์เฟรมมากที่สุด (track ของ Hips มักมีแค่คีย์เดียว ส่วน Armature มีทุกเฟรม)
  const times = [hipsQuatTrack, armQuatTrack, armPosTrack]
    .filter(Boolean)
    .reduce((best, t) => (t.times.length > best.length ? t.times : best), [0]);
  const saved = [armature.position.clone(), armature.quaternion.clone(), hips.quaternion.clone()];
  const hipsQuat = new Float32Array(times.length * 4);
  const hipsPos = new Float32Array(times.length * 3);
  const p = new THREE.Vector3();
  times.forEach((t, i) => {
    if (armPosAt) armature.position.fromArray(armPosAt.evaluate(t));
    if (armQuatAt) armature.quaternion.fromArray(armQuatAt.evaluate(t)).normalize();
    if (hipsQuatAt) hips.quaternion.fromArray(hipsQuatAt.evaluate(t)).normalize();
    fbx.updateMatrixWorld(true);
    hips.getWorldQuaternion(q).multiply(restHipsInv).toArray(hipsQuat, i * 4);
    hips.getWorldPosition(p).toArray(hipsPos, i * 3);
  });
  [armature.position, armature.quaternion, hips.quaternion].forEach((v, i) => v.copy(saved[i]));
  fbx.updateMatrixWorld(true);

  // บางท่าถูกอัดมาโดยหันไปทางอื่น (เช่น Walking หันเฉียง 90°): หาทิศเฉลี่ยของสะโพกแล้วหมุนกลับให้หันหน้าตรง
  const fwd = new THREE.Vector3();
  const avgFwd = new THREE.Vector3();
  for (let i = 0; i < times.length; i++) {
    avgFwd.add(fwd.set(0, 0, 1).applyQuaternion(q.fromArray(hipsQuat, i * 4)));
  }
  const yawFix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(avgFwd.x, avgFwd.z));
  for (let i = 0; i < times.length; i++) {
    q.fromArray(hipsQuat, i * 4).premultiply(yawFix).toArray(hipsQuat, i * 4);
    p.fromArray(hipsPos, i * 3).applyQuaternion(yawFix).toArray(hipsPos, i * 3);
  }

  // ตัดระยะเดินไปข้างหน้า (root motion) ออกแบบเส้นตรง ให้เล่นอยู่กับที่แต่ยังเหลือการโยกซ้ายขวา/ขึ้นลง
  // และเก็บความเร็วจริงของท่าไว้ใช้เป็นความเร็วเดิน เท้าจะได้ไม่ลื่นไถล
  const last = (times.length - 1) * 3;
  const travelX = hipsPos[last] - hipsPos[0];
  const travelZ = hipsPos[last + 2] - hipsPos[2];
  const duration = times[times.length - 1] - times[0];
  const [startX, , startZ] = hipsPos;
  for (let i = 0; i < times.length; i++) {
    const k = duration > 0 ? (times[i] - times[0]) / duration : 0;
    hipsPos[i * 3] -= startX + travelX * k;
    hipsPos[i * 3 + 2] -= startZ + travelZ * k;
  }
  tracks.push(new THREE.QuaternionKeyframeTrack(`${vrm.humanoid.getNormalizedBoneNode('hips').name}.quaternion`, times, Array.from(hipsQuat, flipQuat)));
  tracks.push(new THREE.VectorKeyframeTrack(
    `${vrm.humanoid.getNormalizedBoneNode('hips').name}.position`,
    times,
    Array.from(hipsPos, (val, i) => (isVRM0 && i % 3 !== 1 ? -val : val) * hipsScale)
  ));

  const result = new THREE.AnimationClip(name, clip.duration, tracks);
  result.userData = { speed: duration > 0 ? (Math.hypot(travelX, travelZ) * hipsScale) / duration : 0 };
  return result;
}

// ตัดช่วงยืนนิ่งตอนต้น/ท้ายท่าออก (เช่น PickUp ยาว 9.6 วิ แต่ขยับจริงแค่ช่วงกลาง)
// วัดจากการหมุนของกระดูกทุกชิ้นระหว่างเฟรม เทียบกับช่วงที่ขยับมากที่สุดของท่า
function trimStill(clip, ratio = 0.15) {
  const quatTracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') && t.times.length > 2);
  const times = quatTracks.reduce((best, t) => (t.times.length > best.length ? t.times : best), []);
  if (times.length < 3) return clip;
  const a = new THREE.Quaternion();
  const b = new THREE.Quaternion();
  const motion = times.map((_, i) => {
    if (i === 0) return 0;
    let sum = 0;
    for (const t of quatTracks) {
      if (t.times.length !== times.length) continue;
      sum += a.fromArray(t.values, (i - 1) * 4).angleTo(b.fromArray(t.values, i * 4));
    }
    return sum;
  });
  const threshold = Math.max(...motion) * ratio;
  const first = Math.max(0, motion.findIndex((m) => m > threshold) - 1);
  const last = Math.min(times.length - 1, motion.findLastIndex((m) => m > threshold) + 1);
  if (first <= 0 && last >= times.length - 1) return clip;
  const fps = (times.length - 1) / (times[times.length - 1] - times[0]);
  return THREE.AnimationUtils.subclip(clip, clip.name, first, last, fps);
}

async function init() {
  status.textContent = `กำลังโหลด ${character}...`;
  const gltf = await gltfLoader.loadAsync(MODEL_PATH);
  vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.removeUnnecessaryJoints(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM 0.x หันหน้าไป -Z: หมุนให้หันไป +Z

  vrm.scene.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.frustumCulled = false;
    }
  });

  // root ใช้เคลื่อนที่/หมุนตัวละคร
  const root = new THREE.Group();
  root.add(vrm.scene);
  scene.add(root);

  mixer = new THREE.AnimationMixer(vrm.scene);
  const actions = {};
  const fbxs = await Promise.all(ANIMATIONS.map((name) => fbxLoader.loadAsync(`${ANIM_DIR}${name}.fbx`)));
  fbxs.forEach((fbx, i) => {
    let clip = retargetClip(fbx, vrm, ANIMATIONS[i]);
    if (ANIMATIONS[i] === 'PickUp') clip = trimStill(clip);
    actions[ANIMATIONS[i]] = mixer.clipAction(clip);
  });

  thinkPeakTime = findHandPeakTime(actions.Think.getClip());
  controller = new CharacterController(root, mixer, actions, camera, renderer.domElement);
  papers = new PaperManager(scene, root);  questions.refill(levelForScore(score)); // ขอโจทย์ชุดแรกไว้ล่วงหน้า
  status.textContent = 'WASD = เดิน · คลิกขวาค้าง / Shift = วิ่ง · Space = กระโดด · เมาส์ = หันมุมมอง · กด Alt ค้าง = ใช้เมาส์';
  startTimer();}

// ---------- กระดาษโจทย์ ----------
let papers = null;
let score = 0;
let busy = false;        // กำลังหยิบกระดาษ / ตอบคำถามอยู่
let nearPaper = null;    // กระดาษที่อยู่ใกล้พอจะคลิกเก็บได้
let pickup = null;       // สถานะระหว่างเล่นท่าหยิบ (ใช้หาจังหวะที่มือแตะกระดาษ)
let think = null;        // สถานะระหว่างท่าคิด (ค้างท่าไว้ตอนยกมือสูงสุด)
let thinkPeakTime = 0;   // วินาทีในท่าคิดที่มือยกสูงสุด (คำนวณตอนโหลด)
const questions = new QuestionService(selectedTopic()); // เรื่องที่เลือกในหน้าแรก
const quiz = new QuizUI();
const scoreEl = document.getElementById('score');
document.getElementById('topic-hud').textContent = `เรื่อง: ${topicName(questions.topic)}`;
const pickupHint = document.getElementById('pickup-hint');

// คลิกซ้ายตอนอยู่ใกล้กระดาษ = เก็บกระดาษ
document.addEventListener('mousedown', (e) => {
  if (e.button === 0 && nearPaper && !busy && !gameEnded) collectPaper(nearPaper);
});

// ---------- เวลา 5 นาทีต่อเกม ----------
let endAt = null;        // เวลาที่เกมจะจบ (performance.now) เริ่มนับเมื่อโหลดเสร็จ
let gameEnded = false;
const timerEl = document.getElementById('timer');

function startTimer() {
  endAt = performance.now() + GAME_SECONDS * 1000;
}

function updateTimer() {
  const left = Math.max(0, Math.ceil((endAt - performance.now()) / 1000));
  timerEl.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  timerEl.classList.toggle('warning', left <= 30);
  if (left === 0) endGame();
}

// หมดเวลา: หยุดเกม ปิดหน้าต่างโจทย์ (ข้อที่ค้างอยู่ไม่นับ) บันทึกสถิติ แล้วแสดงคะแนน
function endGame() {
  gameEnded = true;
  quiz.close(false);
  controller.setPaused(true);
  pickupHint.classList.add('hidden');

  const topic = questions.topic;
  const result = saveResult(topic, score);
  document.getElementById('game-over-topic').textContent = `เรื่อง: ${topicName(topic)}`;
  document.getElementById('game-over-score').textContent = score;
  let compare = 'เล่นเรื่องนี้ครั้งแรก';
  if (result.previous !== null) {
    const diff = score - result.previous;
    compare = `ครั้งที่แล้ว ${result.previous} คะแนน (${diff > 0 ? `+${diff}` : diff === 0 ? 'เท่าเดิม' : diff})`;
    compare += result.isBest ? ' · 🏆 สถิติใหม่!' : ` · ดีที่สุด ${result.best} คะแนน`;
  }
  document.getElementById('game-over-compare').textContent = compare;
  document.getElementById('game-over').classList.remove('hidden');
}

document.getElementById('btn-play-again').addEventListener('click', () => window.location.reload());

// เก็บกระดาษ: ท่าหยิบ -> ท่าคิด (หันหน้าเข้ากล้อง) -> ตอบคำถาม
// ตอบถูก = ได้คะแนน กระดาษหาย และมีใบใหม่โผล่ที่อื่น / ปิดไปก่อน = คืนกระดาษที่เดิม
async function collectPaper(paper) {
  busy = true;
  controller.setPaused(true);
  const problem = questions.next(levelForScore(score)); // ขอโจทย์ไปพร้อมกันระหว่างเล่นท่าหยิบ

  // หันไปทางกระดาษ แล้ววางกระดาษลงพื้นตรงหน้าตัวละคร
  const player = controller.root.position;
  const facing = Math.atan2(paper.position.x - player.x, paper.position.z - player.z);
  const ground = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(0.45).add(player);
  papers.take(paper, ground);

  const hands = ['leftHand', 'rightHand'].map((name) => vrm.humanoid.getRawBoneNode(name));
  pickup = { paper, hands, minY: Infinity, lowHand: hands[1], grabbed: false, elapsed: 0, duration: actionsDuration('PickUp') / PICKUP_SPEED };
  await controller.playOnce('PickUp', facing, PICKUP_SPEED);
  if (!pickup.grabbed) papers.attachToHand(paper, pickup.lowHand);
  pickup = null;
  paper.visible = false;
  if (gameEnded) return; // หมดเวลาระหว่างก้มเก็บ

  // ท่าคิด: ค้างไว้ตอนยกมือสูงสุดจนกว่าจะตอบเสร็จ แล้วค่อยเล่นต่อจนเอามือลง
  controller.enterQuizView();
  think = { held: false };
  const solved = await quiz.open(problem);
  think = null;
  await controller.finishThink();
  controller.exitQuizView();

  if (gameEnded) return; // หมดเวลาระหว่างตอบ: ไม่นับข้อนี้ และไม่ให้กลับมาเดินได้
  if (solved) {
    score++;
    scoreEl.textContent = `คะแนน ${score}`;
    papers.remove(paper);
    papers.spawn();
  } else {
    papers.restore(paper);
  }
  controller.setPaused(false);
  busy = false;
}

// ท่าพิเศษบางไฟล์ (เช่นของตัวละครหญิง) ไม่มีข้อมูลการย่อตัวของสะโพก ทำให้เท้าลอย:
// ระหว่างเล่นท่าพิเศษ ดึงตัวลงให้เท้าข้างที่ต่ำสุดแตะพื้นพอดี
let feet = null;
let restFootY = 0;
const footPos = new THREE.Vector3();
function groundFeet(dt) {
  if (!feet) {
    feet = ['leftFoot', 'rightFoot'].map((name) => vrm.humanoid.getRawBoneNode(name));
    restFootY = Math.min(...feet.map((f) => f.getWorldPosition(footPos).y - controller.root.position.y));
  }
  let target = 0;
  if (controller.override) {
    const lowest = Math.min(...feet.map((f) => f.getWorldPosition(footPos).y)) - controller.root.position.y;
    target = Math.min(0, vrm.scene.position.y - (lowest - restFootY)); // ดึงลงอย่างเดียว ไม่ดันขึ้น
  }
  vrm.scene.position.y += (target - vrm.scene.position.y) * (1 - Math.exp(-12 * dt));
}

function actionsDuration(name) {
  return controller.actions[name].getClip().duration;
}

// ระหว่างท่าหยิบ: หาจังหวะที่มือข้างที่ต่ำสุดลงไปถึงจุดต่ำสุดแล้วเริ่มยกขึ้น = จับกระดาษ
function updatePickup(dt) {
  pickup.elapsed += dt;
  if (pickup.grabbed) return;
  const pos = new THREE.Vector3();
  for (const hand of pickup.hands) {
    const y = hand.getWorldPosition(pos).y;
    if (y < pickup.minY) {
      pickup.minY = y;
      pickup.lowHand = hand;
    }
  }
  const lowY = pickup.lowHand.getWorldPosition(pos).y;
  if (pickup.elapsed > pickup.duration * 0.2 && lowY > pickup.minY + 0.03) {
    pickup.grabbed = true;
    papers.attachToHand(pickup.paper, pickup.lowHand);
  }
}

// หาวินาทีที่มือยกสูงสุดในท่า (จำลองท่าทีละเฟรมบนโมเดลจริงตอนโหลด)
function findHandPeakTime(clip) {
  const probe = new THREE.AnimationMixer(vrm.scene);
  probe.clipAction(clip).play();
  const hands = ['leftHand', 'rightHand'].map((name) => vrm.humanoid.getRawBoneNode(name));
  const pos = new THREE.Vector3();
  let best = { y: -Infinity, time: 0 };
  for (let t = 0; t <= clip.duration; t += 1 / 30) {
    probe.setTime(t);
    vrm.humanoid.update(); // normalized -> raw bones
    vrm.scene.updateMatrixWorld(true);
    const y = Math.max(...hands.map((h) => h.getWorldPosition(pos).y));
    if (y > best.y) best = { y, time: t };
  }
  probe.stopAllAction();
  probe.uncacheRoot(vrm.scene);
  return best.time;
}

// ระหว่างท่าคิด: เล่นจนถึงจังหวะที่มือยกสูงสุดแล้วค้างไว้
function updateThink() {
  if (think.held) return;
  if (controller.actions.Think.time >= thinkPeakTime) {
    controller.holdThink(thinkPeakTime);
    think.held = true;
  }
}

init().catch((err) => {
  console.error(err);
  status.textContent = `โหลดโมเดลไม่สำเร็จ: ${err.message}`;
});

// ---------- loop ----------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (controller) controller.update(dt);
  if (mixer) mixer.update(dt);
  if (vrm) vrm.update(dt); // อัปเดต spring bone (ผม/เสื้อ) และ normalized -> raw bones
  if (papers) {
    nearPaper = papers.update(dt);
    pickupHint.classList.toggle('hidden', !nearPaper || busy);
  }
  if (pickup) updatePickup(dt);
  if (think) updateThink();
  if (endAt && !gameEnded) updateTimer();
  if (controller) groundFeet(dt);
  if (controller) {
    // ให้แสงแดด/เงาตามตัวละครไป
    sun.target.position.copy(controller.root.position);
    sun.position.copy(controller.root.position).add(SUN_OFFSET);
  }
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
