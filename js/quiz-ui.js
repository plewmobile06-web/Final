// หน้าต่างโจทย์ (ตาม mockup): กล่องโจทย์ + ช่องพิมพ์คำตอบเป็นตัวเลข
// ด้านซ้ายเว้นว่างไว้ให้เห็นตัวละคร 3D ที่กำลังทำท่าคิด
import { topicName } from './topics.js';

const LONG_QUESTION = 24; // โจทย์ยาวกว่านี้ (เช่นโจทย์ปัญหา) ใช้ตัวอักษรเล็กลง

export class QuizUI {
  constructor() {
    this.root = document.getElementById('quiz');
    this.topicEl = document.getElementById('quiz-topic');
    this.questionEl = document.getElementById('quiz-question');
    this.sourceEl = document.getElementById('quiz-source');
    this.form = document.getElementById('quiz-form');
    this.input = document.getElementById('quiz-input');
    this.feedback = document.getElementById('quiz-feedback');
    this.problem = null;
    this.resolve = null;

    // รับเฉพาะตัวเลข เครื่องหมายลบนำหน้า และจุดทศนิยม 1 จุด
    this.input.addEventListener('input', () => {
      this.input.value = this.input.value
        .replace(/[^\d.-]/g, '')
        .replace(/(?!^)-/g, '')
        .replace(/(\..*)\./g, '$1');
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.check();
    });
    document.getElementById('quiz-close').addEventListener('click', () => this.close(false));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) this.close(false);
    });
  }

  get isOpen() {
    return !this.root.classList.contains('hidden');
  }

  // เปิดหน้าต่างโจทย์ คืน Promise<boolean> ว่าตอบถูกหรือไม่ (false = ปิดไปก่อน)
  open(problemPromise) {
    this.problem = null;
    this.questionEl.textContent = 'กำลังสร้างโจทย์...';
    this.questionEl.classList.add('long');
    this.topicEl.textContent = '';
    this.sourceEl.textContent = '';
    this.setFeedback('', '');
    this.input.value = '';
    this.input.disabled = true;
    this.root.classList.remove('hidden');

    problemPromise.then((problem) => {
      if (!this.isOpen) return;
      this.problem = problem;
      this.questionEl.textContent = problem.question;
      this.questionEl.classList.toggle('long', problem.question.length > LONG_QUESTION);
      this.topicEl.textContent = `เรื่อง: ${topicName(problem.topic)}`;
      this.sourceEl.textContent = problem.source === 'local' ? 'โจทย์สุ่มในเครื่อง' : `โจทย์จาก AI (${problem.source})`;
      this.input.disabled = false;
      this.input.focus();
    });

    return new Promise((resolve) => { this.resolve = resolve; });
  }

  check() {
    const value = this.input.value.trim();
    if (!this.problem || value === '' || value === '-' || value === '.') return;
    // เทียบแบบยอมให้คลาดเคลื่อนเล็กน้อย (คำตอบทศนิยม 2 ตำแหน่ง)
    if (Math.abs(Number(value) - this.problem.answer) < 0.005) {
      this.input.disabled = true;
      this.setFeedback('ถูกต้อง! 🎉', 'correct');
      setTimeout(() => this.close(true), 800);
    } else {
      this.setFeedback('ยังไม่ถูก ลองอีกครั้ง', 'wrong');
      this.input.select();
      // เขย่ากล่องคำตอบ
      this.form.classList.remove('shake');
      void this.form.offsetWidth;
      this.form.classList.add('shake');
    }
  }

  setFeedback(text, type) {
    this.feedback.textContent = text;
    this.feedback.className = `quiz-feedback ${type}`;
  }

  close(solved) {
    if (!this.isOpen) return;
    this.root.classList.add('hidden');
    this.input.blur();
    const resolve = this.resolve;
    this.resolve = null;
    resolve?.(solved);
  }
}
