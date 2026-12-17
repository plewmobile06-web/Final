// ขอโจทย์คณิต ม.3 ตามเรื่องที่เลือก จาก AI ผ่าน server.py (/api/questions) แล้วเก็บเป็นคิวไว้ล่วงหน้า
// ถ้าเรียก AI ไม่ได้ (ไม่มี key / เปิดผ่าน Live Server / เน็ตหลุด) จะสุ่มโจทย์ในเครื่องแทน
import { TOPICS } from './topics.js';

const API_URL = 'api/questions';
const BATCH_SIZE = 8; // ขอทีละกี่ข้อ
const PREFETCH_AT = 3; // เหลือในคิวน้อยกว่านี้ให้ขอชุดใหม่ล่วงหน้า

// ระดับความยากตามคะแนน
export function levelForScore(score) {
  if (score >= 10) return 'hard';
  if (score >= 5) return 'medium';
  return 'easy';
}

export class QuestionService {
  // topic = id ใน TOPICS หรือ 'random' (สุ่มทุกเรื่อง)
  constructor(topic) {
    this.topic = topic;
    this.queues = { easy: [], medium: [], hard: [] };
    this.pending = {};
    this.apiAvailable = true;
  }

  // คืนโจทย์ { question, answer, topic, source: 'gemini' | 'openai' | 'local' }
  async next(level) {
    const queue = this.queues[level];
    if (!queue.length) await this.refill(level);
    if (queue.length < PREFETCH_AT) this.refill(level);
    return queue.shift() ?? localQuestion(this.topic, level);
  }

  refill(level) {
    if (this.pending[level]) return this.pending[level];
    const queue = this.queues[level];
    const request = this.apiAvailable
      ? fetch(`${API_URL}?topic=${this.topic}&level=${level}&count=${BATCH_SIZE}`).then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          // 404 = ไม่ได้รันผ่าน server.py, 503 = ยังไม่ได้ใส่ key: เลิกเรียก AI ไปเลย
          if (res.status === 404 || res.status === 503) this.apiAvailable = false;
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        return data.problems.map((p) => ({ ...p, source: data.source }));
      })
      : Promise.reject(new Error('AI ไม่พร้อมใช้งาน'));

    this.pending[level] = request
      .then((problems) => queue.push(...shuffle(problems)))
      .catch((err) => {
        console.warn('ใช้โจทย์สุ่มในเครื่องแทน:', err.message);
        for (let i = 0; i < BATCH_SIZE; i++) queue.push(localQuestion(this.topic, level));
      })
      .finally(() => { this.pending[level] = null; });
    return this.pending[level];
  }
}

// ---------- โจทย์สุ่มในเครื่อง (สำรองตอนไม่มี AI) ----------
const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (items) => items[Math.floor(Math.random() * items.length)];
// เขียนพจน์ให้สวย: term(-3, 'x') = ' − 3x', term(1, 'x') = ' + x', term(0) = ''
const term = (n, v = '') => (n === 0 ? '' : ` ${n < 0 ? '−' : '+'} ${Math.abs(n) === 1 && v ? '' : Math.abs(n)}${v}`);
const num = (n) => (n < 0 ? `−${-n}` : `${n}`);

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// แต่ละเรื่องมีแม่แบบโจทย์ คืน [โจทย์, คำตอบ]; big = ระดับ medium/hard ใช้ตัวเลขใหญ่ขึ้น
const GENERATORS = {
  inequality(big) {
    const a = rand(2, big ? 9 : 5);
    const b = rand(-10, 15);
    const n = rand(-5, big ? 20 : 10);
    const c = a * (n - 1) + b; // ax + b > c  <=>  x > n - 1
    return [`จำนวนเต็มที่น้อยที่สุดที่สอดคล้องกับอสมการ ${a}x${term(b)} > ${num(c)} คือจำนวนใด`, n];
  },
  factoring(big) {
    if (Math.random() < 0.5) {
      const a = rand(2, big ? 6 : 4);
      return [`x³ − ${a ** 3} = (x − ${a})(x² + ${a}x + m) จงหาค่า m`, a * a];
    }
    const p = rand(1, big ? 9 : 5);
    const q = rand(1, big ? 9 : 5);
    return [`x³ + ${p + q}x² + ${p * q}x = x(x + ${p})(x + m) จงหาค่า m`, q];
  },
  'quadratic-equation'(big) {
    const p = rand(1, big ? 12 : 7);
    const q = rand(-6, p - 1);
    return [`ถ้า x²${term(-(p + q), 'x')}${term(p * q)} = 0 คำตอบที่มากกว่าของสมการคือจำนวนใด`, p];
  },
  similarity(big) {
    const k = rand(2, big ? 5 : 3);
    const ab = rand(2, 9);
    const bc = rand(3, 12);
    return [`△ABC คล้ายกับ △DEF โดย AB = ${ab} ซม., BC = ${bc} ซม. และ DE = ${ab * k} ซม. จงหาความยาวของ EF (ซม.)`, bc * k];
  },
  'quadratic-graph'(big) {
    const h = rand(-5, 5) || 2;
    const k = rand(-9, 9);
    if (big && Math.random() < 0.5) {
      return [`กราฟของ y = x²${term(-2 * h, 'x')}${term(h * h + k)} มีจุดวกกลับที่ x เท่ากับเท่าใด`, h];
    }
    return [`ค่าต่ำสุดของ y = x²${term(-2 * h, 'x')}${term(h * h + k)} คือจำนวนใด`, k];
  },
  statistics(big) {
    const n = big ? 6 : 5;
    const mean = rand(10, 60);
    const data = Array.from({ length: n - 1 }, () => mean + rand(-8, 8));
    data.push(mean * n - data.reduce((s, x) => s + x, 0));
    if (data[n - 1] <= 0) data[n - 1] = 1;
    const total = data.reduce((s, x) => s + x, 0);
    if (total % n !== 0) data[n - 1] += n - (total % n);
    return [`ค่าเฉลี่ยเลขคณิตของข้อมูล ${shuffle(data).join(', ')} คือจำนวนใด`, data.reduce((s, x) => s + x, 0) / n];
  },
  'linear-system'(big) {
    const x = rand(1, big ? 20 : 10);
    const y = rand(1, big ? 20 : 10);
    const a = rand(1, big ? 5 : 2);
    const b = rand(1, 3);
    const system = `กำหนด ${a === 1 ? '' : a}x + y = ${a * x + y} และ x − ${b === 1 ? '' : b}y = ${num(x - b * y)}`;
    // ถ้าสมการแรกคือ x + y อยู่แล้ว ให้ถามหา x แทน (ไม่งั้นคำตอบอยู่ในโจทย์)
    return a === 1 ? [`${system} จงหาค่าของ x`, x] : [`${system} จงหาค่าของ x + y`, x + y];
  },
  circle(big) {
    if (!big || Math.random() < 0.5) {
      const angle = rand(15, 85);
      return [`มุมในส่วนโค้งของวงกลมรองรับส่วนโค้งเดียวกับมุมที่จุดศูนย์กลาง ถ้ามุมในส่วนโค้งเท่ากับ ${angle}° มุมที่จุดศูนย์กลางเท่ากับกี่องศา`, angle * 2];
    }
    const [r, t, d] = pick([[3, 4, 5], [5, 12, 13], [6, 8, 10], [8, 15, 17], [9, 12, 15]]);
    return [`PT เป็นเส้นสัมผัสวงกลมที่จุด T รัศมี OT = ${r} ซม. และ OP = ${d} ซม. จงหาความยาว PT (ซม.)`, t];
  },
  solids(big) {
    if (Math.random() < 0.5) {
      const s = rand(2, big ? 12 : 6);
      const h = 3 * rand(1, big ? 6 : 3);
      return [`พีระมิดฐานสี่เหลี่ยมจัตุรัสยาวด้านละ ${s} ซม. สูง ${h} ซม. มีปริมาตรกี่ลูกบาศก์เซนติเมตร`, (s * s * h) / 3];
    }
    const r = 7 * rand(1, big ? 2 : 1);
    const h = 3 * rand(1, big ? 4 : 2);
    return [`กรวยรัศมีฐาน ${r} ซม. สูง ${h} ซม. มีปริมาตรกี่ลูกบาศก์เซนติเมตร (ใช้ π = 22/7)`, (22 / 7) * r * r * h / 3];
  },
  probability(big) {
    const total = pick([10, 20, 25, 50]);
    const red = rand(1, total - 1);
    if (big && Math.random() < 0.5) {
      return [`ทอดลูกเต๋า 2 ลูกพร้อมกัน ผลลัพธ์ที่เป็นไปได้ทั้งหมดมีกี่แบบ`, 36];
    }
    return [`ถุงใบหนึ่งมีลูกบอลสีแดง ${red} ลูก และสีน้ำเงิน ${total - red} ลูก สุ่มหยิบ 1 ลูก ความน่าจะเป็นที่จะได้สีแดงคิดเป็นร้อยละเท่าใด`, (red * 100) / total];
  },
  trigonometry(big) {
    const c = 2 * rand(2, big ? 25 : 10);
    if (big && Math.random() < 0.5) {
      return [`บันไดยาว ${c} เมตร พาดกำแพงทำมุม 60° กับพื้นราบ เชิงบันไดห่างจากกำแพงกี่เมตร (cos 60° = 1/2)`, c / 2];
    }
    return [`สามเหลี่ยมมุมฉากมีด้านตรงข้ามมุมฉากยาว ${c} ซม. และมีมุมหนึ่งเท่ากับ 30° ด้านตรงข้ามมุม 30° ยาวกี่ซม. (sin 30° = 1/2)`, c / 2];
  },
};

function localQuestion(topic, level) {
  const id = topic === 'random' ? pick(TOPICS).id : topic;
  const [question, answer] = GENERATORS[id](level !== 'easy');
  return { question, answer: Math.round(answer * 100) / 100, topic: id, source: 'local' };
}
