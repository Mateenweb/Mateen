// student-level.js — مستوى كل سجل (غياب/تأخير، درجات، شهادات، إجازات) لبنات متين.
//   • كل سجل فيه حقل level (1..4). السجل القديم بدون level = المستوى الثاني.
//   • كل طالبة لها currentLevel (مستند students). لو مش موجود = المستوى الثاني.
//   • عند التسجيل: "تلقائي" = مستوى الطالبة الحالي، أو مستوى مختار يدوياً من الشريط العائم.
import { getFirestore, doc, getDoc }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

export const LEVELS = [
  { n: 1, name: 'المستوى الأول' }, { n: 2, name: 'المستوى الثاني' },
  { n: 3, name: 'المستوى الثالث' }, { n: 4, name: 'المستوى الرابع' }
];
export const DEFAULT_LEVEL = 2;
const valid = n => Number.isInteger(n) && n >= 1 && n <= 4;
export const levelName = n => (LEVELS.find(l => l.n === Number(n)) || LEVELS[1]).name;
/** مستوى سجل (غياب/درجة/شهادة...). القديم بدون level = الثاني */
export const recLevel = r => { const n = Number(r && r.level); return valid(n) ? n : DEFAULT_LEVEL; };
/** مستوى الطالبة الحالي */
export const studentLevel = s => { const n = Number(s && s.currentLevel); return valid(n) ? n : DEFAULT_LEVEL; };
export const filterByLevel = (list, level) => (level === 'all' || level == null) ? list : list.filter(r => recLevel(r) === Number(level));

// ── اختيار مستوى التسجيل ──
const KEY = 'mateenRecordLevel';
export function getRecordLevelChoice() {
  try { const v = sessionStorage.getItem(KEY); const n = Number(v); return valid(n) ? n : 'auto'; } catch (e) { return 'auto'; }
}
export function setRecordLevelChoice(v) {
  try { if (v === 'auto' || !valid(Number(v))) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, String(v)); } catch (e) { /* يتجاهل */ }
}
const cache = new Map();
/** المستوى اللي يتسجل عليه سجل جديد لطالبة معينة */
export async function resolveLevel(db, studentId) {
  const c = getRecordLevelChoice();
  if (c !== 'auto') return c;
  if (cache.has(studentId)) return cache.get(studentId);
  let lv = DEFAULT_LEVEL;
  try {
    const s = await getDoc(doc(db, 'students', studentId));
    if (s.exists()) lv = studentLevel(s.data());
  } catch (e) { /* نرجع للافتراضي ولا نوقف التسجيل */ }
  cache.set(studentId, lv);
  return lv;
}
export function forgetStudentLevel(studentId) { cache.delete(studentId); }

export function levelOptionsHTML(selected, { all = false, allLabel = 'كل المستويات (الإجمالي)' } = {}) {
  return (all ? `<option value="all"${selected === 'all' ? ' selected' : ''}>${allLabel}</option>` : '') +
    LEVELS.map(l => `<option value="${l.n}"${String(selected) === String(l.n) ? ' selected' : ''}>${l.name}</option>`).join('');
}

/** شريط عائم صغير: "مستوى التسجيل" (تلقائي أو مستوى معيّن) */
export function mountRecordLevelBar() {
  if (typeof document === 'undefined' || document.getElementById('recordLevelBar')) return;
  const bar = document.createElement('div');
  bar.id = 'recordLevelBar';
  bar.style.cssText = 'position:fixed;bottom:14px;left:14px;z-index:900;background:#fff;border:1.5px solid #c9a24b;border-radius:14px;padding:6px 10px;box-shadow:0 4px 14px rgba(0,0,0,.18);font-family:inherit;font-size:12px;display:flex;gap:6px;align-items:center;direction:rtl';
  const c = getRecordLevelChoice();
  bar.innerHTML = `<span style="color:#6b5a3a">مستوى التسجيل:</span>
    <select style="border:1px solid #d8d2c0;border-radius:8px;padding:3px 6px;font-family:inherit;font-size:12px">
      <option value="auto"${c === 'auto' ? ' selected' : ''}>تلقائي (مستوى الطالبة)</option>${levelOptionsHTML(c)}
    </select>`;
  bar.querySelector('select').addEventListener('change', e => setRecordLevelChoice(e.target.value));
  document.body.appendChild(bar);
}
