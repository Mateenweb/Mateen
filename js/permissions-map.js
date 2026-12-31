// permissions-map.js — خريطة الصلاحيات (للأدمن فقط) — قابلة للتعديل
// الجداول مكتوبة يدويًا (وثيقة مرجعية) وليست قراءة حيّة. التعديل هنا يغيّر الوثيقة فقط، ولا يغيّر الصلاحيات الفعلية
// (الصلاحيات الفعلية: كود الصفحات + قواعد Firestore). النسخة المعدّلة تتحفظ في settings/permissionsMap.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// الأدوار بالترتيب: إدارة، مشرفة، دعم، معلمة، أصدقاء متين (student)، بنات متين (mateen)
const ROLES = ['الإدارة', 'المشرفة', 'الدعم', 'المعلمة', 'أصدقاء متين', 'بنات متين'];
const Y = '✅', N = '—', P = '◐';

// [الصفحة, الملف, [admin, supervisor, support, teacher, student, mateen], ملاحظة]
const PAGES = [
  ['الرئيسية', 'home.html', [Y, Y, Y, Y, Y, Y], 'مفتوحة للزوّار كمان'],
  ['تسجيل الدخول / التسجيل', 'login.html', [Y, Y, Y, Y, Y, Y], 'للزوّار'],
  ['عن البرنامج', 'about.html', [Y, Y, Y, Y, Y, Y], 'مفتوحة للزوّار'],
  ['الأخبار', 'news.html', [Y, Y, Y, Y, Y, Y], 'الزائر يشوف العام فقط. النشر والتعديل: الإدارة والمشرفة والمعلمة'],
  ['المواد والمحاضرات', 'courses.html', [Y, P, Y, P, Y, Y], 'المشرفة: إضافة فقط. المعلمة: مادتها. الطالبة: حسب المستوى والمواد المسجّلة'],
  ['المكتبة', 'library.html', [Y, P, Y, Y, Y, Y], 'المشرفة: إضافة فقط (ما تقراش المحتوى). الإضافة والحذف للإدارة. الجمهور يتحدد بالقواعد'],
  ['المسار المسجّل', 'track.html', [Y, Y, Y, Y, Y, Y], 'الإدارة والمشرفة والمعلمة: إدارة الدروس. الباقي: مشاهدة وتقدّم'],
  ['الرسائل', 'messages.html', [Y, Y, Y, Y, Y, Y], 'أصدقاء متين يراسلوا المعلمات والمشرفة والإدارة. بنات متين يراسلوا كل الطاقم. حذف المحادثة: الإدارة. البث: الإدارة والمشرفة والمعلمة والدعم'],
  ['ملفي (الطالبة)', 'student.html', [Y, Y, N, Y, Y, Y], 'الطالبة تشوف ملفها. الإدارة/المشرفة/المعلمة يفتحوا ملف أي طالبة. لوحة إعدادات الحساب: الإدارة فقط'],
  ['عرض ملف طالبة', 'student-view.html', [Y, Y, N, Y, N, N], 'تعديل: الإدارة والمشرفة والمعلمة'],
  ['الصفحة العامة للصديقة', 'student-general.html', [N, N, N, N, Y, N], 'أصدقاء متين فقط'],
  ['جدولي', 'schedule.html', [N, N, N, N, N, Y], 'بنات متين فقط (الحساب المفعّل)'],
  ['تقرير الطالبة', 'report.html', [Y, Y, Y, Y, P, P], 'ما فيهاش حارس في الصفحة؛ البيانات محمية بالقواعد: الطاقم أي طالبة، والطالبة ملفها فقط'],
  ['الإحصائيات', 'stats.html', [Y, Y, N, Y, N, N], 'الحضور والدرجات وتصدير التقارير'],
  ['لوحة الإدارة', 'admin.html', [Y, N, N, N, N, N], 'الإدارة فقط (الصفحة تحوّل غيرها للرئيسية)'],
  ['لوحة المشرفة', 'supervisor.html', [Y, Y, N, N, N, N], 'الحضور الجماعي والتأخير وتسجيل الطالبات'],
  ['لوحة الدعم الفني', 'support.html', [Y, N, Y, N, N, N], 'إدارة المستخدمين وفحص الموقع'],
  ['طالباتي', 'my-students.html', [Y, N, Y, Y, N, N], 'المعلمة ترى طالبات مادتها'],
  ['صفحات المعلمات (المواد)', 'teacher-quran1 / quran2 / tafseer / fiqh / aqeedah / hadeeth / ithraiyat .html', [Y, Y, N, Y, N, N], 'صفحة المادة لمعلمتها، والإدارة والمشرفة يفتحوا الكل'],
  ['مكتبة المعلمة / ملفها / جدولها', 'teacher-library / teacher-profile / teacher-schedule .html', [Y, Y, N, Y, N, N], ''],
  ['طالبات المعلمة', 'teacher-students.html', [N, N, N, Y, N, N], 'المعلمة فقط'],
  ['مركز الإدارة (تبويب الأدوات)', 'admin.html#tools', [Y, N, N, N, N, N], 'الإدارة فقط. admin-hub.html بيحوّل له'],
  ['حماية الجمهور / الأخبار', 'audience-admin / news-audience-admin .html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['مستويات الطالبات وسجلاتها', 'levels-admin / student-levels .html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['جداول الإتاحة', 'schedules-admin.html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['خريطة الصلاحيات', 'permissions-map.html', [Y, N, N, N, N, N], 'الإدارة فقط'],
];

// [البيانات, [admin, supervisor, support, teacher, student, mateen], ملاحظة]   R=قراءة، W=كتابة، R/W=الاتنين
const DATA = [
  ['الحسابات (users)', ['R/W', 'R + تفعيل/تعليق الطالبات', 'R + الثيم', 'R', 'R (ملفها + الطاقم)', 'R (ملفها + الطاقم)'], 'الحذف: الإدارة (والمشرفة للمرفوضة والمعلّقة من بنات متين)'],
  ['الطالبات والحضور والدرجات', ['R/W', 'R/W', 'R', 'R + تسجيل حضور ودرجات', 'R (ملفها)', 'R (ملفها)'], 'الشهادات والجوائز: الإدارة والمشرفة'],
  ['المواد العلمية (materials)', ['R/W', 'إضافة فقط', 'R', 'R + إضافة + تعديل مادتها', 'R (جمهورها)', 'R (جمهورها)'], 'المشرفة ما تقراش'],
  ['المكتبة (courses / رياض / مواد المكتبة)', ['R/W', 'إضافة فقط', 'R', 'R', 'R (جمهورها)', 'R (جمهورها)'], 'الحجب لحساب معين: من صفحة الطالبة'],
  ['الواجبات', ['R/W', 'R/W', 'R', 'R/W', 'R + تسليم', 'R + تسليم'], 'التسليمات: الطاقم والطالبة صاحبتها'],
  ['الأخبار', ['R/W', 'R/W', 'R', 'R/W', 'R (حسب دورها)', 'R (حسب دورها)'], 'الزائر يقرأ العام (لو الحماية مفعّلة)'],
  ['الرسائل والمحادثات', ['R/W + كل المحادثات', 'مشاركة', 'مشاركة + رسائل الدعم', 'مشاركة', 'مشاركة', 'مشاركة'], 'الإدارة ترى كل المحادثات'],
  ['المسار المسجّل', ['R/W', 'R/W', 'R', 'R/W', 'R + تقدّمها', 'R + تقدّمها'], ''],
  ['الإعدادات والجداول (settings / schedules)', ['R/W', 'R/W إعدادات', 'R', 'R + إعدادات المادة', 'R', 'R'], 'الجداول وإعداد الحضور: الإدارة فقط للتعديل'],
  ['سجل التغييرات (adminLog)', ['R/W (إضافة فقط)', N, N, N, N, N], 'ما بيتعدلش ولا بيتمسح'],
  ['طلبات الحذف', ['R/W', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء'], 'القراءة والتنفيذ: الإدارة'],
];


// ---------- الحالة ----------
const toPages = a => a.map(([t, f, r, n]) => ({ t, f, r: [...r], n }));
const toData = a => a.map(([t, r, n]) => ({ t, r: [...r], n }));
const clone = x => JSON.parse(JSON.stringify(x));
const DEFAULTS = { pages: toPages(PAGES), data: toData(DATA) };
let state = clone(DEFAULTS), edit = false, savedAt = null, saving = false;
const ref = () => doc(db, 'settings', 'permissionsMap');

const sane = (rows, n) => Array.isArray(rows) && rows.every(x => x && typeof x.t === 'string' && Array.isArray(x.r) && x.r.length === n);
async function load() {
  try {
    const s = await getDoc(ref());
    if (s.exists()) {
      const d = s.data();
      if (sane(d.pages, ROLES.length) && sane(d.data, ROLES.length)) { state = { pages: d.pages, data: d.data }; savedAt = d.updatedAt || null; }
    }
  } catch (e) { console.warn('permissionsMap load', e); }
}

// ---------- العرض ----------
const TH = 'padding:7px 8px;border:1px solid #e6e0d0;white-space:nowrap';
const TD = 'padding:6px 8px;border:1px solid #eee';
const IN = 'width:100%;padding:4px 6px;border:1px solid #d8d2c0;border-radius:6px;font-family:inherit;font-size:12px';
const tbl = (head, rows) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
  <thead><tr style="background:#f3efe2">${head.map(h => `<th style="${TH}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

function ctl(k, i, n) {
  return `<td style="${TD};white-space:nowrap;text-align:center">
    <button class="lv-btn alt" data-act="up" data-k="${k}" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="فوق">↑</button>
    <button class="lv-btn alt" data-act="down" data-k="${k}" data-i="${i}" ${i === n - 1 ? 'disabled' : ''} title="تحت">↓</button>
    <button class="lv-btn alt" data-act="del" data-k="${k}" data-i="${i}" title="حذف الصف" style="color:#b91c1c">🗑</button></td>`;
}
function symSelect(k, i, j, v) {
  const opts = [Y, P, N]; if (!opts.includes(v)) opts.push(v);
  return `<td style="${TD};text-align:center"><select data-k="${k}" data-i="${i}" data-f="r${j}" style="${IN};width:auto">${opts.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></td>`;
}

function pageRow(p, i, n) {
  if (!edit) return `<tr><td style="${TD}"><b>${esc(p.t)}</b><div style="font-size:10px;color:#6b7280;direction:ltr;text-align:right">${esc(p.f)}</div></td>${p.r.map(v => `<td style="${TD};text-align:center">${esc(v)}</td>`).join('')}<td style="${TD};color:#6b7280">${esc(p.n)}</td></tr>`;
  return `<tr><td style="${TD};min-width:170px"><input data-k="pages" data-i="${i}" data-f="t" value="${esc(p.t)}" style="${IN};font-weight:700" placeholder="اسم الصفحة"/>
      <input data-k="pages" data-i="${i}" data-f="f" value="${esc(p.f)}" style="${IN};direction:ltr;margin-top:4px;font-size:11px" placeholder="الملف"/></td>
    ${p.r.map((v, j) => symSelect('pages', i, j, v)).join('')}
    <td style="${TD};min-width:200px"><textarea data-k="pages" data-i="${i}" data-f="n" rows="2" style="${IN}">${esc(p.n)}</textarea></td>${ctl('pages', i, n)}</tr>`;
}
function dataRow(p, i, n) {
  if (!edit) return `<tr><td style="${TD}"><b>${esc(p.t)}</b></td>${p.r.map(v => `<td style="${TD};text-align:center;font-size:11px">${esc(v)}</td>`).join('')}<td style="${TD};color:#6b7280">${esc(p.n)}</td></tr>`;
  return `<tr><td style="${TD};min-width:150px"><input data-k="data" data-i="${i}" data-f="t" value="${esc(p.t)}" style="${IN};font-weight:700"/></td>
    ${p.r.map((v, j) => `<td style="${TD}"><input data-k="data" data-i="${i}" data-f="r${j}" value="${esc(v)}" style="${IN};min-width:90px;font-size:11px"/></td>`).join('')}
    <td style="${TD};min-width:200px"><textarea data-k="data" data-i="${i}" data-f="n" rows="2" style="${IN}">${esc(p.n)}</textarea></td>${ctl('data', i, n)}</tr>`;
}

function render() {
  const ex = edit ? ['إجراء'] : [];
  const when = savedAt ? new Date(savedAt).toLocaleString('ar-EG') : null;
  $app.innerHTML = `
    <div class="lv-card"><div class="lv-top"><div class="lv-name">كيف تقرئي الجداول</div>
      <div>${edit
        ? `<button class="lv-btn" data-act="save" ${saving ? 'disabled' : ''}>💾 حفظ</button> <button class="lv-btn alt" data-act="cancel">إلغاء</button>`
        : `<button class="lv-btn" data-act="edit">✏️ تعديل الجداول</button>`}</div></div>
      <div class="lv-sub" style="line-height:1.9;margin-top:6px">
        ${Y} مفتوحة للدور · ${P} مفتوحة بشروط (اقرئي الملاحظة) · ${N} غير مفتوحة.<br>
        <b style="color:#b45309">التعديل هنا يغيّر الوثيقة فقط. الصلاحيات الفعلية بتتحكم فيها قواعد Firestore وكود الصفحات.</b><br>
        ${when ? `آخر حفظ: ${esc(when)}` : 'النسخة الحالية هي الأصلية (لم يتم حفظ تعديلات).'}
        ${edit ? '' : ` · <a href="#" data-act="reset">استرجاع النسخة الأصلية</a>`}
      </div></div>
    <div class="lv-card"><div class="lv-name">1) الصفحات: مين يفتح إيه</div>
      <div class="lv-body">${tbl(['الصفحة', ...ROLES, 'ملاحظة', ...ex], state.pages.map((p, i) => pageRow(p, i, state.pages.length)))}</div>
      ${edit ? '<div style="margin-top:8px"><button class="lv-btn alt" data-act="add" data-k="pages">+ صف جديد</button></div>' : ''}</div>
    <div class="lv-card"><div class="lv-name">2) البيانات: مين يقرأ ويكتب إيه</div>
      <div class="lv-body">${tbl(['البيانات', ...ROLES, 'ملاحظة', ...ex], state.data.map((p, i) => dataRow(p, i, state.data.length)))}</div>
      ${edit ? '<div style="margin-top:8px"><button class="lv-btn alt" data-act="add" data-k="data">+ صف جديد</button></div>' : ''}
      <div class="lv-sub" style="margin-top:8px">R = قراءة · W = كتابة. أصدقاء متين = student، بنات متين = mateen. الحساب لازم يكون مفعّل (status=active).</div></div>`;
}

// ---------- التفاعل ----------
let backup = null;
$app.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k; if (!k) return;
  const row = state[k][+t.dataset.i], f = t.dataset.f;
  if (f[0] === 'r' && f.length === 2) row.r[+f[1]] = t.value; else row[f] = t.value;
});
$app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault();
  const act = b.dataset.act, k = b.dataset.k, i = +b.dataset.i;
  if (act === 'edit') { backup = clone(state); edit = true; render(); }
  else if (act === 'cancel') { state = backup || state; edit = false; render(); }
  else if (act === 'add') { state[k].push(k === 'pages' ? { t: '', f: '', r: ROLES.map(() => N), n: '' } : { t: '', r: ROLES.map(() => N), n: '' }); render(); }
  else if (act === 'del') { if (confirm('حذف الصف؟')) { state[k].splice(i, 1); render(); } }
  else if (act === 'up' && i > 0) { [state[k][i - 1], state[k][i]] = [state[k][i], state[k][i - 1]]; render(); }
  else if (act === 'down' && i < state[k].length - 1) { [state[k][i + 1], state[k][i]] = [state[k][i], state[k][i + 1]]; render(); }
  else if (act === 'save') {
    state.pages = state.pages.filter(p => p.t.trim()); state.data = state.data.filter(p => p.t.trim());
    saving = true; render();
    try { savedAt = Date.now(); await setDoc(ref(), { pages: state.pages, data: state.data, updatedAt: savedAt, by: auth.currentUser?.email || '' }); edit = false; backup = null; }
    catch (err) { alert('تعذّر الحفظ: ' + (err.code || err.message)); }
    saving = false; render();
  }
  else if (act === 'reset') {
    if (!confirm('هترجعي الجداول للنسخة الأصلية وتتمسح تعديلاتك المحفوظة. متأكدة؟')) return;
    try { await deleteDoc(ref()); state = clone(DEFAULTS); savedAt = null; render(); } catch (err) { alert('تعذّر الاسترجاع: ' + (err.code || err.message)); }
  }
});

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    await load(); render();
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + esc(e.message) + '</div>'; }
});
