// report.js — تقرير طالبة قابل للطباعة/PDF (حضور + درجات بعد الخصم + شهادات وإجازات) لكل مستوى أو إجمالي.
// الرابط: report.html?id=<معرّف الطالبة>&level=all|1|2|3|4
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { loadPenaltyRules } from "./penalty-store.js";
import { setPenaltyRules, gradesTableRow, getAttPct, getAttCounts, getSubjectAttPct, getTotalLateMinutes, getDeduction, SUBJECTS, fmtNum } from "./grades-calc.js";
import { recLevel, studentLevel, levelName, levelOptionsHTML, filterByLevel } from "./student-level.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $rep = document.getElementById('rep'), $lv = document.getElementById('lv');
const params = new URLSearchParams(location.search);
const sid = params.get('id');
let level = ['1', '2', '3', '4'].includes(params.get('level')) ? Number(params.get('level')) : 'all';
let stu = null, raw = null;

onAuthStateChanged(auth, async user => {
  if (!user) { $rep.innerHTML = '<p>سجّلي الدخول أولاً.</p>'; return; }
  if (!sid) { $rep.innerHTML = '<p>الرابط ناقص: لازم <code>?id=</code> معرّف الطالبة.</p>'; return; }
  try {
    const sd = await getDoc(doc(db, 'students', sid));
    if (!sd.exists()) { $rep.innerHTML = '<p>الطالبة غير موجودة.</p>'; return; }
    stu = { id: sid, ...sd.data() };
    const get = async n => (await getDocs(collection(db, 'students', sid, n))).docs.map(d => ({ id: d.id, ...d.data() }));
    const [sessions, grades, certs, awards, rules] = await Promise.all([get('sessions'), get('grades'), get('certificates'), get('awards'), loadPenaltyRules(db).catch(() => [])]);
    setPenaltyRules(rules);
    raw = { sessions, grades, certs, awards };
    $lv.innerHTML = levelOptionsHTML(level, { all: true, allLabel: 'كل المستويات (الإجمالي)' });
    $lv.onchange = () => { level = $lv.value === 'all' ? 'all' : Number($lv.value); render(); };
    render();
  } catch (e) { console.error(e); $rep.innerHTML = '<p>تعذّر تحميل التقرير: ' + esc(e.code || e.message) + '</p>'; }
});

const pct = v => (v === null || v === undefined || isNaN(v)) ? '—' : fmtNum(v) + '%';
function render() {
  const s = { ...stu, sessions: filterByLevel(raw.sessions, level), grades: filterByLevel(raw.grades, level) };
  const certs = filterByLevel(raw.certs, level), awards = filterByLevel(raw.awards, level);
  const att = getAttPct(s), c = getAttCounts(s), row = gradesTableRow(s);
  const dedu = getDeduction(s), late = getTotalLateMinutes(s);
  const dt = x => x && x.seconds ? new Date(x.seconds * 1000).toLocaleDateString('ar-EG') : (x && x.toMillis ? new Date(x.toMillis()).toLocaleDateString('ar-EG') : '');
  const lvLabel = level === 'all' ? 'كل المستويات (الإجمالي)' : levelName(level);

  $rep.innerHTML = `
    <div class="head"><div><h1>تقرير الطالبة: ${esc(stu.name || '—')}</h1>
      <div class="meta">برنامج متين العلمي<br>${esc(lvLabel)} · المستوى الحالي: ${esc(levelName(studentLevel(stu)))}</div></div>
      <div class="meta" style="text-align:left">تاريخ التقرير<br>${new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })}</div></div>

    <h2>الحضور</h2>
    <div class="cards">
      <div class="card"><b>${att === null ? '—' : att + '%'}</b><span>نسبة الحضور</span></div>
      <div class="card"><b>${c.present}</b><span>حضور</span></div>
      <div class="card"><b>${c.absent}</b><span>غياب</span></div>
      <div class="card"><b>${c.excused}</b><span>اعتذار</span></div>
      <div class="card"><b>${late}</b><span>دقائق التأخير</span></div>
    </div>
    <table style="margin-top:10px"><tr><th>المادة</th><th>نسبة الحضور</th></tr>
      ${SUBJECTS.map(sub => { const p = getSubjectAttPct(s, sub); return `<tr><td class="l">${esc(sub)}</td><td>${p === null ? '—' : fmtNum(p * 100) + '%'}</td></tr>`; }).join('')}</table>
    <div class="muted" style="margin-top:4px">اعتذارات أول 3 فقط تُحتسب اعتذارًا، وما بعدها تُحتسب غيابًا (قاعدة المنصة).</div>

    <h2>الدرجات</h2>
    ${row ? `<table><tr><th>المادة</th><th>الدرجة</th><th>من</th><th>النسبة</th></tr>
      ${row.subjScores.map(x => `<tr><td class="l">${esc(x.subj)}</td><td>${x.total === null ? '—' : fmtNum(x.total)}</td><td>${x.total === null ? '—' : fmtNum(x.max)}</td><td>${x.norm === null ? '—' : fmtNum(x.norm) + '%'}</td></tr>`).join('')}
      ${row.overallBonus ? `<tr><td class="l">إضافة للتوتال العام</td><td colspan="3">+${fmtNum(row.overallBonus)}</td></tr>` : ''}
      <tr><td class="l">خصم التأخير</td><td colspan="3" class="neg">−${fmtNum(row.lateDed)}</td></tr>
      <tr><td class="l">خصم الغياب</td><td colspan="3" class="neg">−${fmtNum(row.absDed)}</td></tr>
      <tr style="font-weight:700;background:var(--soft)"><td class="l">الإجمالي</td><td>${fmtNum(row.total)}</td><td>${fmtNum(row.max)}</td><td>${fmtNum(row.pct)}%</td></tr></table>`
      : '<div class="muted">لا توجد درجات مسجّلة لهذا الاختيار.</div>'}

    <h2>الشهادات والإجازات</h2>
    ${(certs.length || awards.length) ? `<ul>${certs.map(x => `<li>📜 ${esc(x.title || 'شهادة')} <span class="muted">${esc(x.date || dt(x.createdAt))}</span></li>`).join('')}
      ${awards.map(x => `<li>🎓 ${esc(x.title || 'إجازة')} <span class="muted">${esc(x.date || dt(x.createdAt))}</span></li>`).join('')}</ul>` : '<div class="muted">لا توجد شهادات أو إجازات.</div>'}
    <div class="muted" style="margin-top:18px;border-top:1px solid var(--line);padding-top:6px">صدر من منصة متين العلمي — الأرقام محسوبة بنفس قواعد صفحة الإحصائيات.</div>`;
}
