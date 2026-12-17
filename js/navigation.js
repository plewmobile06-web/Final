// จัดการปุ่มกดเริ่มเกม / เลือกเพศตัวละคร / เลือกเรื่องโจทย์ / เปลี่ยนหน้าไป 3d-mode.html
import { TOPICS } from './topics.js';

// index.html: สลับวิดีโอตามเพศที่เลือก แล้วเก็บค่าไว้ให้หน้า 3D ใช้
const video = document.getElementById('character-video');
const genderButtons = document.querySelectorAll('.btn-gender');

function selectCharacter(character) {
  localStorage.setItem('selectedCharacter', character);
  genderButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.character === character));
  if (video) {
    video.src = `.VDO/${character}.mp4`;
    video.play().catch(() => {});
  }
}

if (genderButtons.length) {
  genderButtons.forEach((btn) => btn.addEventListener('click', () => selectCharacter(btn.dataset.character)));
  selectCharacter(localStorage.getItem('selectedCharacter') === 'male' ? 'male' : 'female');
}

// index.html: ปุ่มเริ่มเกม -> เปิดหน้าต่างเลือกเรื่อง -> เลือกแล้วไปหน้า 3D
const topicPanel = document.getElementById('topic-panel');
if (topicPanel) {
  for (const list of topicPanel.querySelectorAll('.topic-list')) {
    for (const topic of TOPICS.filter((t) => t.term === Number(list.dataset.term))) {
      const btn = document.createElement('button');
      btn.className = 'btn-topic';
      btn.dataset.topic = topic.id;
      btn.textContent = topic.name;
      list.appendChild(btn);
    }
  }
  topicPanel.querySelectorAll('.btn-topic').forEach((btn) => {
    btn.addEventListener('click', () => {
      localStorage.setItem('selectedTopic', btn.dataset.topic);
      window.location.href = '3d-mode.html';
    });
  });
  document.getElementById('btn-start').addEventListener('click', () => topicPanel.classList.remove('hidden'));
  document.getElementById('topic-back').addEventListener('click', () => topicPanel.classList.add('hidden'));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') topicPanel.classList.add('hidden');
  });
}

// lobby.html: เลือกตัวละคร -> เก็บค่าไว้ แล้วไปหน้า 3D
document.querySelectorAll('.btn-character').forEach((btn) => {
  btn.addEventListener('click', () => {
    localStorage.setItem('selectedCharacter', btn.dataset.character);
    window.location.href = '3d-mode.html';
  });
});
