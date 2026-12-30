// schedules-admin.js — جداول الإتاحة: كل جدول = مواعيد فتح المحاضرات لمستوى معيّن + خيار "بالترتيب"
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc, addDoc, setDoc, deleteDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);
const $app = document.getElementById('app');
const NAMES = { 1: 'الأول', 2: 'الثاني', 3: 'الثالث', 4: 'الرابع' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toInput = ms => { if (!ms) return ''; const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromInput = v => { if (!v) return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };

let schedules = [], users = [], lecturesByLevel = {};
let current = null;      // الجدول قيد التحرير (نسخة عمل)

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') {
      $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return;
    }
    await loadAll();
    renderList();
  } catch (e) { $app.innerHTML = `<div class="lv-card" style="color:#b42318;text-align:center">تعذّر التحميل: ${esc(e.message)}</div>`; }
});

async function loadAll() {
  const [sSnap, uSnap, mSnap] = await Promise.all([
    getDocs(collection(db, 'schedules')), getDocs(collection(db, 'users')), getDocs(collection(db, 'materials'))
  ]);
  schedules = sSnap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  users = uSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  lecturesByLevel = {};
  const seen = {};
  mSnap.docs.forEach(d => {
    const m = d.data(); if (!m.course || m.lectureNumber == null) return;
    const lv = Number(m.level ?? 2), k = `${lv}|${m.course}|${m.lectureNumber}`;
    if (seen[k]) return; seen[k] = 1;
    (lecturesByLevel[lv] ||= []).push({ course: m.course, n: Number(m.lectureNumber) });
  });
  Object.values(lecturesByLevel).forEach(a => a.sort((x, y) => x.course.localeCompare(y.course, 'ar') || x.n - y.n));
}

const usersOf = id => users.filter(u => u.levelAccess && typeof u.levelAccess === 'object' &&
  Object.values(u.levelAccess).some(v => v && typeof v === 'object' && v.scheduleId === id));

function renderList() {
  current = null;
  $app.innerHTML = `
    <div class="lv-card">
      <div class="lv-name" style="margin-bottom:8px">➕ جدول جديد</div>
      <div class="lv-tools" style="grid-template-columns:2fr 1fr auto">
        <input id="nName" placeholder="اسم الجدول (مثال: مجموعة السبت)"/>
        <select id="nLevel">${[1, 2, 3, 4].map(n => `<option value="${n}">المستوى ${NAMES[n]}</option>`).join('')}</select>
        <button class="lv-btn" id="nCreate">إنشاء</button>
      </div>
    </div>
    ${schedules.map(s => `
      <div class="lv-card">
        <div class="lv-top">
          <div><span class="lv-name">${esc(s.name)}</span> <span class="lv-chip">المستوى ${NAMES[s.level] || s.level}</span>
          <span class="lv-chip">${s.sequential === false ? 'بدون ترتيب إجباري' : 'بالترتيب'}</span>
          <span class="lv-chip">${(s.items || []).filter(i => i.at).length} موعد</span>
          <span class="lv-chip">👥 ${usersOf(s.id).length} حساب</span></div>
          <button class="lv-btn alt" data-open="${esc(s.id)}">فتح</button>
        </div>
      </div>`).join('') || '<div class="lv-card lv-sub" style="text-align:center">لا توجد جداول بعد.</div>'}`;
  document.getElementById('nCreate').addEventListener('click', () => {
    const name = document.getElementById('nName').value.trim();
    if (!name) return alert('اكتبي اسم الجدول');
    current = { id: null, name, level: Number(document.getElementById('nLevel').value), sequential: true, items: [] };
    renderEditor();
  });
  $app.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    const s = schedules.find(x => x.id === b.dataset.open);
    current = { id: s.id, name: s.name, level: Number(s.level), sequential: s.sequential !== false, items: (s.items || []).map(i => ({ ...i })) };
    renderEditor();
  }));
}

function renderEditor() {
  const c = current, lecs = lecturesByLevel[c.level] || [];
  const at = (course, n) => (c.items.find(i => i.course === course && Number(i.lecture) === n) || {}).at;
  const byCourse = {};
  lecs.forEach(l => (byCourse[l.course] ||= []).push(l.n));
  const used = c.id ? usersOf(c.id).length : 0;
  $app.innerHTML = `
    <div class="lv-card">
      <div class="lv-top"><div class="lv-name">✏️ ${c.id ? 'تعديل' : 'جدول جديد'} — المستوى ${NAMES[c.level]}</div>
        <button class="lv-btn alt" id="back">رجوع للقائمة</button></div>
      <div class="lv-tools" style="grid-template-columns:2fr 1fr;margin-top:10px">
        <input id="eName" value="${esc(c.name)}" placeholder="اسم الجدول"/>
        <label class="lv-chk"><input type="checkbox" id="eSeq" ${c.sequential ? 'checked' : ''}/> فتح بالترتيب (لا تُفتح المحاضرة قبل إنهاء السابقة)</label>
      </div>
    </div>
    <div class="lv-card">
      <div class="lv-name" style="margin-bottom:8px">⚙️ أدوات سريعة</div>
      <div class="lv-tools" style="grid-template-columns:1.4fr 1fr auto">
        <input id="gStart" type="datetime-local"/>
        <input id="gStep" type="number" min="0" value="7" title="كل كم يوم"/>
        <button class="lv-btn" id="gGen">توليد مواعيد (كل محاضرة بعد التي قبلها بـ N يوم)</button>
      </div>
      <div class="lv-tools" style="grid-template-columns:1fr auto auto;margin-top:8px">
        <input id="sShift" type="number" value="7" title="عدد الأيام (يقبل سالب)"/>
        <button class="lv-btn alt" id="sGo">تحريك كل المواعيد بعدد الأيام</button>
        <button class="lv-btn alt" id="sClear">مسح كل المواعيد</button>
      </div>
      <div class="lv-sub" style="margin-top:6px">التوليد يبدأ كل مادة من تاريخ البداية، ويضيف N يوم لكل محاضرة بعدها. المحاضرة بدون موعد تتبع موعد المحتوى نفسه، وإن لم يوجد تُفتح فوراً.</div>
    </div>
    <div class="lv-card">
      <div class="lv-name" style="margin-bottom:6px">📅 المواعيد</div>
      ${lecs.length ? Object.entries(byCourse).map(([course, nums]) => `
        <div class="lv-lh" style="margin-top:10px">${esc(course)}</div>
        ${nums.map(n => `<div class="lv-tools" style="grid-template-columns:90px 1fr;margin-bottom:6px">
          <span class="lv-sub">المحاضرة ${n}</span>
          <input type="datetime-local" data-course="${esc(course)}" data-n="${n}" value="${toInput(at(course, n))}"/>
        </div>`).join('')}`).join('')
        : '<div class="lv-sub">لا توجد محاضرات مرقّمة في هذا المستوى بعد. أضيفي محتوى برقم محاضرة أولاً.</div>'}
    </div>
    <div class="lv-card">
      <button class="lv-btn" id="save">💾 حفظ الجدول</button>
      ${c.id ? `<button class="lv-btn alt" id="dup">نسخ كجدول جديد</button><button class="lv-btn alt" id="del" style="color:#b42318">حذف</button>` : ''}
      <span class="lv-sub" id="msg"></span>
      ${used ? `<div class="lv-sub" style="margin-top:8px">⚠️ هذا الجدول مرتبط بـ ${used} حساب. التعديل ينطبق عليهن فوراً.</div>` : ''}
    </div>`;

  const inputs = () => [...$app.querySelectorAll('input[data-course]')];
  const collect = () => {
    c.name = document.getElementById('eName').value.trim();
    c.sequential = document.getElementById('eSeq').checked;
    c.items = inputs().map(i => ({ course: i.dataset.course, lecture: Number(i.dataset.n), at: fromInput(i.value) })).filter(i => i.at);
  };
  document.getElementById('back').addEventListener('click', renderList);
  document.getElementById('gGen').addEventListener('click', () => {
    const start = fromInput(document.getElementById('gStart').value), step = Number(document.getElementById('gStep').value);
    if (!start) return alert('اختاري تاريخ ووقت البداية');
    if (!Number.isFinite(step) || step < 0) return alert('عدد الأيام غير صحيح');
    const idx = {};
    inputs().forEach(i => { const n = idx[i.dataset.course] = (idx[i.dataset.course] ?? -1) + 1; i.value = toInput(start + n * step * 864e5); });
  });
  document.getElementById('sGo').addEventListener('click', () => {
    const d = Number(document.getElementById('sShift').value);
    if (!Number.isFinite(d)) return alert('عدد الأيام غير صحيح');
    inputs().forEach(i => { const t = fromInput(i.value); if (t) i.value = toInput(t + d * 864e5); });
  });
  document.getElementById('sClear').addEventListener('click', () => { if (confirm('مسح كل المواعيد؟')) inputs().forEach(i => { i.value = ''; }); });

  const save = async (asNew) => {
    collect();
    const msg = document.getElementById('msg');
    if (!c.name) return alert('اكتبي اسم الجدول');
    msg.textContent = 'جارٍ الحفظ…';
    try {
      const data = { name: asNew ? c.name + ' (نسخة)' : c.name, level: c.level, sequential: c.sequential, items: c.items, updatedAt: serverTimestamp() };
      if (c.id && !asNew) await setDoc(doc(db, 'schedules', c.id), data, { merge: true });
      else { const r = await addDoc(collection(db, 'schedules'), data); c.id = r.id; c.name = data.name; }
      await loadAll();
      msg.textContent = '✔ تم الحفظ';
      renderEditor();
      document.getElementById('msg').textContent = '✔ تم الحفظ';
    } catch (e) { msg.textContent = 'تعذّر الحفظ: ' + e.message; }
  };
  document.getElementById('save').addEventListener('click', () => save(false));
  document.getElementById('dup')?.addEventListener('click', () => save(true));
  document.getElementById('del')?.addEventListener('click', async () => {
    const n = usersOf(c.id).length;
    if (!confirm(`حذف هذا الجدول؟${n ? `\nمرتبط بـ ${n} حساب، وسيرجعن لمواعيد المحتوى.` : ''}`)) return;
    try { await deleteDoc(doc(db, 'schedules', c.id)); await loadAll(); renderList(); }
    catch (e) { alert('تعذّر الحذف: ' + e.message); }
  });
}
