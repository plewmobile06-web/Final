"""
เซิร์ฟเวอร์ของเกม: เสิร์ฟไฟล์หน้าเว็บ + API สร้างโจทย์คณิต ม.3 ตามเรื่องที่เลือก ด้วย AI (Gemini หรือ OpenAI)

วิธีรัน (ในโฟลเดอร์ Code):
    python server.py
แล้วเปิด http://localhost:8000

ตั้งค่า API key ในไฟล์ .env (คัดลอกจาก .env.example) — key อยู่ฝั่ง server เท่านั้น ไม่หลุดไปที่หน้าเว็บ
ถ้าไม่มี key หน้าเกมจะสุ่มโจทย์ในเครื่องแทน (เล่นได้ปกติ)

ใช้แค่ Python standard library ไม่ต้อง pip install อะไรเพิ่ม
"""
import ast
import json
import os
import random
import re
import sys
import urllib.error
import urllib.request
from fractions import Fraction
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
# console ของ Windows อาจพิมพ์ภาษาไทยไม่ได้ (cp1252) จึงบังคับเป็น UTF-8
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def load_env():
    """อ่านไฟล์ .env (รูปแบบ KEY=VALUE) เข้า environment ถ้ามี"""
    env_file = ROOT / '.env'
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env()
PORT = int(os.environ.get('PORT', 8000))
GEMINI_KEY = os.environ.get('GEMINI_API_KEY', '')
OPENAI_KEY = os.environ.get('OPENAI_API_KEY', '')
GEMINI_MODEL = os.environ.get('GEMINI_MODEL', 'gemini-2.5-flash')
OPENAI_MODEL = os.environ.get('OPENAI_MODEL', 'gpt-4o-mini')
# เลือกผู้ให้บริการ AI: กำหนดเองด้วย AI_PROVIDER หรือเลือกจาก key ที่มี
PROVIDER = os.environ.get('AI_PROVIDER', '').lower() or ('gemini' if GEMINI_KEY else 'openai' if OPENAI_KEY else '')

# เรื่องที่ออกโจทย์: คณิตศาสตร์ ม.3 (id ต้องตรงกับ js/topics.js) -> คำอธิบายให้ AI
TOPICS = {
    'inequality': 'อสมการเชิงเส้นตัวแปรเดียว: one-variable linear inequalities, e.g. ask for the smallest/largest integer that satisfies the inequality, or word problems',
    'factoring': 'การแยกตัวประกอบของพหุนามดีกรีสูงกว่าสอง: factoring polynomials of degree higher than 2 (sum/difference of cubes, perfect squares, grouping); ask for a missing number in the factored form or the value of an expression',
    'quadratic-equation': 'สมการกำลังสองตัวแปรเดียว: one-variable quadratic equations (factoring, completing the square, formula) and word problems; ask for the larger/positive root or the sum of roots',
    'similarity': 'ความคล้าย: similar triangles and similar figures; ask for a missing length or a ratio as a number',
    'quadratic-graph': 'กราฟของฟังก์ชันกำลังสอง: graphs of quadratic functions y = ax^2 + bx + c; ask for the vertex coordinates, axis of symmetry, maximum/minimum value, or y when x is given',
    'statistics': 'สถิติ: statistics (mean, median, mode, quartiles, range, box plots) from a small data set',
    'linear-system': 'ระบบสมการเชิงเส้นสองตัวแปร: systems of two linear equations in two variables and word problems; ask for the value of x, y, or x + y',
    'circle': 'วงกลม: circle theorems (central and inscribed angles, angles in a semicircle, tangents and radius, chords); ask for an angle in degrees or a length',
    'solids': 'พีระมิด กรวย และทรงกลม: surface area and volume of pyramids, cones and spheres; use π = 22/7 and choose numbers so the answer is exact',
    'probability': 'ความน่าจะเป็น: probability of simple experiments (dice, coins, cards, balls in a bag); ask for the number of outcomes or the probability as a percentage',
    'trigonometry': 'อัตราส่วนตรีโกณมิติ: trigonometric ratios in right triangles with 30, 45, 60 degree angles and heights/distances problems; choose numbers so the answer is a whole number',
}

# ระดับความยาก (ยิ่งตอบถูกมาก ยิ่งยาก — หน้าเกมเป็นคนเลือกระดับ)
LEVELS = {
    'easy': 'easy: one step, small numbers, a direct use of the basic idea',
    'medium': 'medium: two or three steps, typical textbook exercise',
    'hard': 'hard: multi-step or a short word problem',
}

PROMPT = """You write math questions for Thai Mathayom 3 (Grade 9) students, following the IPST curriculum.
{topic_line}
Difficulty: {level}.
Create {count} different questions written in Thai.
Rules:
- Each question must have exactly ONE numeric answer. Prefer whole numbers. If a decimal is unavoidable, the question must say to answer with 2 decimal places.
- If a problem naturally has several answers (e.g. two roots), ask for one specific value, such as the larger root.
- Do not reveal the answer in the question. Keep each question under 220 characters. Plain text only; you may use ², ³, √, π, °, ×, ÷.
- "expression" is an arithmetic expression using only numbers, + - * / and parentheses that calculates the answer from the numbers in the question.
- "answer" is the final numeric answer.
Random seed (for variety): {seed}
Respond with JSON only, in this format:
{{"problems": [{{"topic": "<one of: {topic_ids}>", "question": "...", "expression": "...", "answer": 0}}]}}"""


# ---------- เรียก AI ----------
def post_json(url, headers, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', **headers})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read())


def ask_gemini(prompt):
    data = post_json(
        f'https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent',
        {'x-goog-api-key': GEMINI_KEY},
        {
            'contents': [{'parts': [{'text': prompt}]}],
            'generationConfig': {'responseMimeType': 'application/json', 'temperature': 1.0},
        },
    )
    return data['candidates'][0]['content']['parts'][0]['text']


def ask_openai(prompt):
    data = post_json(
        'https://api.openai.com/v1/chat/completions',
        {'Authorization': f'Bearer {OPENAI_KEY}'},
        {
            'model': OPENAI_MODEL,
            'messages': [{'role': 'user', 'content': prompt}],
            'response_format': {'type': 'json_object'},
        },
    )
    return data['choices'][0]['message']['content']


# ---------- ตรวจโจทย์จาก AI: คำนวณ expression เอง แล้วเทียบกับคำตอบของ AI ----------
def evaluate(expr):
    """คำนวณนิพจน์อย่างปลอดภัย (รับแค่ตัวเลข + - * / วงเล็บ) คืนค่าเป็น Fraction หรือ None ถ้าไม่ถูกต้อง"""
    if not isinstance(expr, str) or len(expr) > 120 or not re.fullmatch(r'[\d\s+\-*/().]+', expr):
        return None

    def calc(node):
        if isinstance(node, ast.Expression):
            return calc(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return Fraction(str(node.value))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return -calc(node.operand)
        if isinstance(node, ast.BinOp):
            a, b = calc(node.left), calc(node.right)
            if isinstance(node.op, ast.Add):
                return a + b
            if isinstance(node.op, ast.Sub):
                return a - b
            if isinstance(node.op, ast.Mult):
                return a * b
            if isinstance(node.op, ast.Div):
                if b == 0:
                    raise ValueError
                return a / b
        raise ValueError

    try:
        return calc(ast.parse(expr, mode='eval'))
    except (SyntaxError, ValueError, RecursionError):
        return None


def check_problem(item, allowed_topics):
    """คืนโจทย์ที่ผ่านการตรวจ หรือ None: expression ต้องคำนวณได้เท่ากับ answer (ทศนิยมไม่เกิน 2 ตำแหน่ง)"""
    if not isinstance(item, dict):
        return None
    question = item.get('question')
    if not isinstance(question, str) or not 5 <= len(question) <= 300:
        return None
    value = evaluate(item.get('expression'))
    try:
        answer = Fraction(str(item.get('answer')))
    except (ValueError, TypeError):
        return None
    if value is None or abs(value) > 1_000_000:
        return None
    rounded = round(value, 2)
    if abs(rounded - answer) > Fraction(1, 200):  # AI คำนวณผิด / คำตอบไม่ตรงกับ expression
        return None
    topic = item.get('topic')
    if topic not in allowed_topics:
        topic = allowed_topics[0] if len(allowed_topics) == 1 else 'random'
    number = int(rounded) if rounded.denominator == 1 else float(rounded)
    return {'question': question.strip(), 'answer': number, 'topic': topic}


def generate_problems(topic, level, count):
    if topic == 'random':
        allowed = list(TOPICS)
        topic_line = 'Topics: mix these topics, spreading questions across them:\n' + '\n'.join(f'- {k}: {v}' for k, v in TOPICS.items())
    else:
        allowed = [topic]
        topic_line = f'Topic ({topic}): {TOPICS[topic]}'
    prompt = PROMPT.format(
        topic_line=topic_line, level=LEVELS[level], count=count,
        topic_ids=', '.join(allowed), seed=random.randint(1, 1_000_000),
    )
    text = ask_gemini(prompt) if PROVIDER == 'gemini' else ask_openai(prompt)
    problems, seen = [], set()
    for item in json.loads(text).get('problems', []):
        problem = check_problem(item, allowed)
        if problem and problem['question'] not in seen:
            seen.add(problem['question'])
            problems.append(problem)
    return problems


# ---------- HTTP ----------
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        # ปิด cache ตอนพัฒนา แก้ไฟล์แล้วรีเฟรชเห็นผลทันที
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def send_head(self):
        # ห้ามเปิดไฟล์ลับ เช่น .env (มี API key) และโฟลเดอร์ตั้งค่า
        parts = urlparse(self.path).path.split('/')
        if any(p.startswith('.env') or p in ('.claude', '__pycache__') for p in parts):
            self.send_error(404)
            return None
        return super().send_head()

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == '/api/questions':
            return self.handle_questions(parse_qs(url.query))
        return super().do_GET()

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_questions(self, query):
        if not PROVIDER:
            return self.send_json(503, {'error': 'ยังไม่ได้ตั้งค่า API key ในไฟล์ .env'})
        level = query.get('level', ['easy'])[0]
        level = level if level in LEVELS else 'easy'
        topic = query.get('topic', ['random'])[0]
        topic = topic if topic in TOPICS else 'random'
        try:
            count = max(1, min(10, int(query.get('count', ['8'])[0])))
        except ValueError:
            count = 8
        try:
            problems = generate_problems(topic, level, count)
        except urllib.error.HTTPError as e:
            print(f'[AI] HTTP {e.code}: {e.read()[:300]!r}')
            return self.send_json(502, {'error': f'AI ตอบกลับผิดพลาด (HTTP {e.code})'})
        except Exception as e:  # เน็ตหลุด / AI ตอบไม่เป็น JSON ฯลฯ
            print(f'[AI] {type(e).__name__}: {e}')
            return self.send_json(502, {'error': 'สร้างโจทย์ด้วย AI ไม่สำเร็จ'})
        if not problems:
            return self.send_json(502, {'error': 'AI ไม่ได้ส่งโจทย์ที่ใช้ได้กลับมา'})
        self.send_json(200, {'problems': problems, 'source': PROVIDER})


if __name__ == '__main__':
    print(f'AI: {PROVIDER or "ไม่ได้ตั้งค่า (ใช้โจทย์สุ่มในเครื่อง)"}')
    print(f'เปิดเกมที่ http://localhost:{PORT}')
    ThreadingHTTPServer(('', PORT), Handler).serve_forever()
