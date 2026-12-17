// จัดการปุ่มกดเริ่มเกม / เลือกเพศตัวละคร / เลือกเรื่องโจทย์ / เปลี่ยนหน้าไป 3d-mode.html
import { TOPICS, RANDOM_TOPIC } from './topics.js';
import { loadStats, clearStats } from './stats.js';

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
    if (e.key === 'Escape') {
      topicPanel.classList.add('hidden');
      statsPanel?.classList.add('hidden');
    }
  });
}

// index.html: ปุ่มสถิติ -> ตารางคะแนนครั้งล่าสุด / ดีที่สุด ของแต่ละเรื่อง
const statsPanel = document.getElementById('stats-panel');
if (statsPanel) {
  const body = document.getElementById('stats-body');
  const formatDate = (iso) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const renderStats = () => {
    const stats = loadStats();
    body.replaceChildren();
    for (const [label, topics] of [['เทอม 1', TOPICS.filter((t) => t.term === 1)], ['เทอม 2', TOPICS.filter((t) => t.term === 2)], ['สุ่ม', [RANDOM_TOPIC]]]) {
      const header = body.insertRow();
      header.className = 'stats-term';
      const cell = header.insertCell();
      cell.colSpan = 4;
      cell.textContent = label;
      for (const topic of topics) {
        const s = stats[topic.id];
        const row = body.insertRow();
        row.insertCell().textContent = topic.name;
        const last = row.insertCell();
        last.textContent = s ? `${s.last.score} คะแนน` : '–';
        if (s) {
          const date = document.createElement('small');
          date.textContent = formatDate(s.last.date);
          last.append(document.createElement('br'), date);
        }
        row.insertCell().textContent = s ? `${s.best}` : '–';
        row.insertCell().textContent = s ? `${s.plays} ครั้ง` : '–';
      }
    }
  };

  document.getElementById('btn-stats').addEventListener('click', () => {
    renderStats();
    statsPanel.classList.remove('hidden');
  });
  document.getElementById('stats-back').addEventListener('click', () => statsPanel.classList.add('hidden'));
  document.getElementById('stats-clear').addEventListener('click', () => {
    if (confirm('ล้างสถิติทั้งหมด? ลบแล้วกู้คืนไม่ได้')) {
      clearStats();
      renderStats();
    }
  });
}

// lobby.html: เลือกตัวละคร -> เก็บค่าไว้ แล้วไปหน้า 3D
document.querySelectorAll('.btn-character').forEach((btn) => {
  btn.addEventListener('click', () => {
    localStorage.setItem('selectedCharacter', btn.dataset.character);
    window.location.href = '3d-mode.html';
  });
});
