// กระดาษโจทย์ที่ลอยกระจายอยู่รอบตัวละคร (แต่ละใบไม่อยู่ติดกัน)
// ตรวจว่าตัวละครอยู่ใกล้กระดาษใบไหน และจัดการตอนหยิบ (วางลงพื้น -> ติดมือ -> คืนที่เดิม)
import * as THREE from 'three';

const PAPER_COUNT = 6;     // จำนวนกระดาษในฉากพร้อมกัน
const SPAWN_MIN = 4;       // ระยะห่างจากตัวละครตอนเกิด (เมตร)
const SPAWN_MAX = 14;
const MIN_GAP = 4;         // ระยะห่างขั้นต่ำระหว่างกระดาษแต่ละใบ
const PICKUP_RADIUS = 1.3; // อยู่ใกล้เท่านี้ = คลิกซ้ายเก็บได้
const FLOAT_HEIGHT = 1.0;

// วาดลายกระดาษ: พื้นขาว มีเส้นบรรทัด และเครื่องหมาย ?
function makePaperTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#cfd8e8';
  ctx.lineWidth = 3;
  for (let y = 60; y < canvas.height - 20; y += 34) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(canvas.width - 24, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#b9a6e0';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);
  ctx.fillStyle = '#6b4fbb';
  ctx.font = 'bold 200px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', canvas.width / 2, canvas.height / 2 + 10);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class PaperManager {
  constructor(scene, player) {
    this.scene = scene;
    this.player = player;
    this.papers = [];
    this.blocked = null; // กระดาษที่เพิ่งปิดไปโดยไม่ได้ตอบ: ห้ามเปิดซ้ำจนกว่าจะเดินออกไปก่อน
    this.time = 0;
    this.geometry = new THREE.PlaneGeometry(0.5, 0.7);
    this.material = new THREE.MeshStandardMaterial({
      map: makePaperTexture(),
      side: THREE.DoubleSide,
      emissive: 0xffffff,
      emissiveIntensity: 0.15,
    });
    for (let i = 0; i < PAPER_COUNT; i++) this.spawn();
  }

  // หาตำแหน่งสุ่มรอบตัวละครที่ไม่ใกล้กระดาษใบอื่น
  pickPosition() {
    const center = this.player.position;
    const pos = new THREE.Vector3();
    for (let tries = 0; tries < 100; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const r = SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN);
      pos.set(center.x + Math.cos(angle) * r, FLOAT_HEIGHT, center.z + Math.sin(angle) * r);
      const farEnough = this.papers.every((p) => Math.hypot(p.position.x - pos.x, p.position.z - pos.z) >= MIN_GAP);
      if (farEnough) break;
    }
    return pos;
  }

  spawn() {
    const paper = new THREE.Mesh(this.geometry, this.material);
    paper.position.copy(this.pickPosition());
    paper.rotation.y = Math.random() * Math.PI * 2;
    paper.castShadow = true;
    paper.userData.phase = Math.random() * Math.PI * 2;
    this.scene.add(paper);
    this.papers.push(paper);
  }

  remove(paper) {
    paper.removeFromParent();
    this.papers.splice(this.papers.indexOf(paper), 1);
    if (this.blocked === paper) this.blocked = null;
  }

  block(paper) {
    this.blocked = paper;
  }

  // เริ่มหยิบ: ให้กระดาษค่อยๆ ร่อนลงไปวางราบบนพื้นตรงหน้าตัวละคร
  take(paper, groundPos) {
    paper.userData.taken = true;
    paper.userData.home = paper.position.clone();
    paper.userData.drop = { from: paper.position.clone(), to: groundPos.clone().setY(0.02), t: 0 };
  }

  // ตอนมือแตะกระดาษ: ย้ายไปติดกับกระดูกมือ แล้วค่อยๆ ดูดเข้าฝ่ามือ
  attachToHand(paper, hand) {
    paper.userData.drop = null;
    hand.attach(paper);
    paper.userData.toHand = { from: paper.position.clone(), t: 0 };
  }

  // ปิดโจทย์โดยไม่ตอบ: คืนกระดาษกลับที่เดิม
  restore(paper) {
    this.scene.attach(paper);
    paper.position.copy(paper.userData.home);
    paper.rotation.set(0, Math.random() * Math.PI * 2, 0);
    paper.scale.setScalar(1);
    paper.visible = true;
    paper.userData.taken = false;
    paper.userData.toHand = null;
    this.block(paper);
  }

  // ขยับกระดาษให้ลอยขึ้นลง/หมุน แล้วคืนกระดาษที่อยู่ใกล้ตัวละคร (ถ้ามี)
  update(dt) {
    this.time += dt;
    let nearest = null;
    let nearestDist = PICKUP_RADIUS;
    for (const paper of this.papers) {
      const { drop, toHand } = paper.userData;
      if (drop) {
        drop.t = Math.min(1, drop.t + dt * 4); // ร่อนลงพื้นใน 0.25 วิ (ให้ทันมือที่ก้มลงมาเร็ว)
        paper.position.lerpVectors(drop.from, drop.to, drop.t);
        paper.rotation.x = THREE.MathUtils.lerp(0, -Math.PI / 2, drop.t);
      }
      if (toHand) {
        toHand.t = Math.min(1, toHand.t + dt * 6);
        paper.position.lerpVectors(toHand.from, new THREE.Vector3(), toHand.t);
        paper.scale.setScalar(THREE.MathUtils.lerp(1, 0.5, toHand.t));
      }
      if (paper.userData.taken) continue;

      paper.position.y = FLOAT_HEIGHT + Math.sin(this.time * 2 + paper.userData.phase) * 0.12;
      paper.rotation.y += dt * 1.2;
      const dist = Math.hypot(paper.position.x - this.player.position.x, paper.position.z - this.player.position.z);
      if (paper === this.blocked && dist > PICKUP_RADIUS * 2) this.blocked = null;
      if (dist < nearestDist && paper !== this.blocked) {
        nearest = paper;
        nearestDist = dist;
      }
    }
    return nearest;
  }
}
