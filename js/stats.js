// สถิติคะแนนของแต่ละเรื่อง เก็บใน localStorage ของเบราว์เซอร์เครื่องนี้
// รูปแบบ: { [topicId]: { last: { score, date }, best, plays } }

const STORAGE_KEY = 'mathStats';

export function loadStats() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

// บันทึกผลรอบที่เพิ่งเล่นจบ คืน { previous, best } ไว้เทียบกับรอบก่อน
export function saveResult(topic, score) {
  const stats = loadStats();
  const old = stats[topic];
  const best = Math.max(score, old?.best ?? 0);
  stats[topic] = { last: { score, date: new Date().toISOString() }, best, plays: (old?.plays ?? 0) + 1 };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // บันทึกไม่ได้ (เช่นโหมดไม่ระบุตัวตน) ก็เล่นต่อได้ตามปกติ
  }
  return { previous: old?.last?.score ?? null, best, isBest: score > (old?.best ?? -1) };
}

export function clearStats() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ไม่ต้องทำอะไร
  }
}
