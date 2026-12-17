// เรื่องที่ใช้ออกโจทย์: คณิตศาสตร์ ม.3 (อิงหนังสือเรียน สสวท. หลักสูตรปรับปรุง พ.ศ. 2560)
// id ต้องตรงกับ TOPICS ใน server.py

export const TOPICS = [
  { id: 'inequality', term: 1, name: 'อสมการเชิงเส้นตัวแปรเดียว' },
  { id: 'factoring', term: 1, name: 'การแยกตัวประกอบของพหุนามดีกรีสูงกว่าสอง' },
  { id: 'quadratic-equation', term: 1, name: 'สมการกำลังสองตัวแปรเดียว' },
  { id: 'similarity', term: 1, name: 'ความคล้าย' },
  { id: 'quadratic-graph', term: 1, name: 'กราฟของฟังก์ชันกำลังสอง' },
  { id: 'statistics', term: 1, name: 'สถิติ' },
  { id: 'linear-system', term: 2, name: 'ระบบสมการเชิงเส้นสองตัวแปร' },
  { id: 'circle', term: 2, name: 'วงกลม' },
  { id: 'solids', term: 2, name: 'พีระมิด กรวย และทรงกลม' },
  { id: 'probability', term: 2, name: 'ความน่าจะเป็น' },
  { id: 'trigonometry', term: 2, name: 'อัตราส่วนตรีโกณมิติ' },
];

export const RANDOM_TOPIC = { id: 'random', name: 'สุ่มทุกเรื่อง' };

export function topicName(id) {
  return (TOPICS.find((t) => t.id === id) ?? RANDOM_TOPIC).name;
}

// เรื่องที่เลือกไว้ในหน้าแรก (ค่าเริ่มต้น = สุ่ม)
export function selectedTopic() {
  const id = localStorage.getItem('selectedTopic');
  return TOPICS.some((t) => t.id === id) ? id : RANDOM_TOPIC.id;
}
