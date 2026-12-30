// levels-admin.js — الإدارة تتحكم في كل حساب:
//   لكل مستوى: مخفي / كامل / مجدول  +  جدول إتاحة معيّن  +  المواد المسموحة  +  فتح محاضرات يدوياً
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc, updateDoc }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);
const $app = document.getElementById('app');
const LV = [1, 2, 3, 4], NAMES = { 1: 'الأول', 2: 'الثاني', 3: 'الثالث', 4: 'الرابع' };
const MAIN_SUBJECTS = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr = esc;

let users = [], schedules = [], subjects = [], lecturesByLevel = {};   // lecturesByLevel[level] = [{course, n}]
let filterText = '', filterLevelMode = '';
const selected = new Set();

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') {
      $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return;
    }
    const [uSnap, sSnap, mSnap, subjSnap] = await Promise.all([
      getDocs(collection(db, 'users')), getDocs(collection(db, 'schedules')),
      getDocs(collection(db, 'materials')), getDocs(collection(db, 'subjects'))
    ]);
    users = uSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(u => ['mateen', 'student'].includes(u.role))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
    users.forEach(u => { u._acc = readAccess(u); u._unl = new Set(Array.isArray(u.lectureUnlocks) ? u.lectureUnlocks : []); });
    schedules = sSnap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
    const names = new Set(MAIN_SUBJECTS);
    subjSnap.docs.forEach(d => { if (d.data().name) names.add(d.data().name); });
    const seen = {};
    mSnap.docs.forEach(d => {
      const m = d.data(); if (!m.course) return;
      names.add(m.course);
      if (m.lectureNumber == null) return;
      const lv = Number(m.level ?? 2), k = `${lv}|${m.course}|${m.lectureNumber}`;
      if (seen[k]) return; seen[k] = 1;
      (lecturesByLevel[lv] ||= []).push({ course: m.course, n: Number(m.lectureNumber) });
    });
    Object.values(lecturesByLevel).forEach(a => a.sort((x, y) => x.course.localeCompare(y.course, 'ar') || x.n - y.n));
    subjects = [...names];
    render();
  } catch (e) {
    $app.innerHTML = `<div class="lv-card" style="text-align:center;color:#b42318">تعذّر تحميل البيانات: ${esc(e.message)}</div>`;
  }
});

// ── قراءة/كتابة الإعداد (يقبل الصيغة القديمة النصية) ──
function readAccess(u) {
  const raw = (u.levelAccess && typeof u.levelAccess === 'object') ? u.levelAccess : { '2': 'full' };   // الافتراضي: المستوى الثاني كامل
  const out = {};
  LV.forEach(n => {
    const v = raw[n];
    if (v === 'full' || v === 'scheduled') out[n] = { mode: v, scheduleId: '', subjects: null };
    else if (v && typeof v === 'object' && (v.mode === 'full' || v.mode === 'scheduled'))
      out[n] = { mode: v.mode, scheduleId: v.scheduleId || '', subjects: Array.isArray(v.subjects) ? v.subjects : null };
    else out[n] = { mode: 'hidden', scheduleId: '', subjects: null };
  });
  return out;
}
function serialize(acc) {
  const out = {};
  LV.forEach(n => {
    const a = acc[n];
    if (!a || a.mode === 'hidden') return;
    if (!a.scheduleId && !a.subjects) out[n] = a.mode;
    else out[n] = { mode: a.mode, ...(a.scheduleId ? { scheduleId: a.scheduleId } : {}), ...(a.subjects ? { subjects: a.subjects } : {}) };
  });
  return out;
}
async function persist(u) {
  const levelAccess = serialize(u._acc);
  const lectureUnlocks = [...u._unl];
  await updateDoc(doc(db, 'users', u.id), { levelAccess, lectureUnlocks });
}

const scheduleOpts = (lv, sel) =>
  `<option value="">بمواعيد المحتوى (بدون جدول مخصص)</option>` +
  schedules.filter(s => Number(s.level) === lv).map(s => `<option value="${attr(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
const modeOpts = sel => [['hidden', 'مخفي'], ['full', 'كامل'], ['scheduled', 'مجدول']]
  .map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${t}</option>`).join('');
const summary = u => LV.map(n => {
  const a = u._acc[n]; if (a.mode === 'hidden') return '';
  const sch = a.scheduleId ? schedules.find(s => s.id === a.scheduleId) : null;
  return `<span class="lv-chip">${NAMES[n]}: ${a.mode === 'full' ? 'كامل' : 'مجدول' + (sch ? ' · ' + esc(sch.name) : '')}${a.subjects ? ' · ' + a.subjects.length + ' مواد' : ''}</span>`;
}).join('') || '<span class="lv-sub">لا مستويات ظاهرة</span>';

function visibleUsers() {
  const q = filterText.trim();
  return users.filter(u => {
    if (q && !((u.name || '').includes(q) || (u.email || '').includes(q))) return false;
    if (filterLevelMode) { const [lv, m] = filterLevelMode.split(':'); if (u._acc[lv].mode !== m) return false; }
    return true;
  });
}

function render() {
  const list = visibleUsers();
  const bulkSubj = subjects.map(s => `<label class="lv-chk"><input type="checkbox" class="bSubj" value="${attr(s)}" checked/> ${esc(s)}</label>`).join('');
  $app.innerHTML = `
    <div class="lv-card">
      <div class="lv-name" style="margin-bottom:8px">⚡ تطبيق جماعي على الطالبات المحدّدات (<span id="selCount">${selected.size}</span>)</div>
      <div class="lv-tools">
        <select id="bLv">${LV.map(n => `<option value="${n}">المستوى ${NAMES[n]}</option>`).join('')}</select>
        <select id="bMode">${modeOpts('full')}</select>
        <select id="bSched">${scheduleOpts(1, '')}</select>
        <button class="lv-btn" id="bApply">تطبيق وحفظ</button>
      </div>
      <details style="margin-top:8px"><summary class="lv-sub" style="cursor:pointer">المواد المسموحة (الكل افتراضياً)</summary><div style="margin-top:6px">${bulkSubj}</div></details>
    </div>
    <div class="lv-card">
      <div class="lv-tools" style="grid-template-columns:1.4fr 1fr auto auto">
        <input id="q" placeholder="بحث بالاسم أو الإيميل" value="${attr(filterText)}"/>
        <select id="fMode">
          <option value="">كل الحالات</option>
          ${LV.map(n => ['full', 'scheduled', 'hidden'].map(m => `<option value="${n}:${m}" ${filterLevelMode === n + ':' + m ? 'selected' : ''}>المستوى ${NAMES[n]} — ${{ full: 'كامل', scheduled: 'مجدول', hidden: 'مخفي' }[m]}</option>`).join('')).join('')}
        </select>
        <button class="lv-btn alt" id="selAll">تحديد الكل (${list.length})</button>
        <button class="lv-btn alt" id="selNone">إلغاء التحديد</button>
      </div>
    </div>
    ${list.map(userCard).join('') || '<div class="lv-card lv-sub" style="text-align:center">لا توجد نتائج.</div>'}`;
  wire();
}

function userCard(u) {
  return `<div class="lv-card" data-uid="${attr(u.id)}">
    <div class="lv-top">
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;min-width:0">
        <input type="checkbox" class="uSel" ${selected.has(u.id) ? 'checked' : ''}/>
        <span><span class="lv-name">${esc(u.name || 'بدون اسم')}</span>
        <span class="lv-sub"> ${esc(u.email || '')}${u.status && u.status !== 'active' ? ' · ' + esc(u.status) : ''}</span></span>
      </label>
      <button class="lv-btn alt" data-toggle>تعديل</button>
    </div>
    <div class="lv-sum">${summary(u)}${u._unl.size ? `<span class="lv-chip">🔓 ${u._unl.size} فتح يدوي</span>` : ''}</div>
    <div class="lv-body" style="display:none"></div>
  </div>`;
}

function bodyHTML(u) {
  return LV.map(n => {
    const a = u._acc[n];
    const subj = subjects.map(s => `<label class="lv-chk"><input type="checkbox" data-subj value="${attr(s)}" ${!a.subjects || a.subjects.includes(s) ? 'checked' : ''}/> ${esc(s)}</label>`).join('');
    const lecs = (lecturesByLevel[n] || []);
    const unl = lecs.length ? lecs.map(l => {
      const k = `${l.course}|${n}|${l.n}`;
      return `<label class="lv-chk"><input type="checkbox" data-unl value="${attr(k)}" ${u._unl.has(k) ? 'checked' : ''}/> ${esc(l.course)} — م${l.n}</label>`;
    }).join('') : '<span class="lv-sub">لا توجد محاضرات مرقّمة في هذا المستوى</span>';
    return `<div class="lv-lvl" data-lv="${n}">
      <div class="lv-lh">المستوى ${NAMES[n]}</div>
      <div class="lv-tools" style="grid-template-columns:1fr 2fr">
        <select data-mode>${modeOpts(a.mode)}</select>
        <select data-sched ${a.mode === 'scheduled' ? '' : 'disabled'}>${scheduleOpts(n, a.scheduleId)}</select>
      </div>
      <details><summary class="lv-sub">المواد المسموحة</summary><div class="lv-grid">${subj}</div></details>
      <details><summary class="lv-sub">🔓 فتح محاضرات يدوياً (تُفتح لها حتى لو لم يحن موعدها)</summary><div class="lv-grid">${unl}</div></details>
    </div>`;
  }).join('') + `<div style="margin-top:10px"><button class="lv-btn" data-save>حفظ هذه الطالبة</button> <span class="lv-sub" data-msg></span></div>`;
}

function readCard(card) {
  const u = users.find(x => x.id === card.dataset.uid);
  const acc = {}; const unl = new Set();
  card.querySelectorAll('.lv-lvl').forEach(box => {
    const n = Number(box.dataset.lv);
    const mode = box.querySelector('[data-mode]').value;
    const checks = [...box.querySelectorAll('[data-subj]')];
    const on = checks.filter(c => c.checked).map(c => c.value);
    acc[n] = {
      mode,
      scheduleId: mode === 'scheduled' ? box.querySelector('[data-sched]').value : '',
      subjects: on.length === checks.length ? null : on        // الكل = بدون قيد
    };
    box.querySelectorAll('[data-unl]').forEach(c => { if (c.checked) unl.add(c.value); });
  });
  return { u, acc, unl };
}

function wire() {
  const sel = () => document.getElementById('selCount').textContent = selected.size;
  const bLv = document.getElementById('bLv'), bSched = document.getElementById('bSched');
  bLv.addEventListener('change', () => { bSched.innerHTML = scheduleOpts(Number(bLv.value), ''); });
  const bMode = document.getElementById('bMode');
  const syncB = () => { bSched.disabled = bMode.value !== 'scheduled'; }; bMode.addEventListener('change', syncB); syncB();

  document.getElementById('q').addEventListener('input', e => { filterText = e.target.value; const p = e.target.selectionStart; render(); const q = document.getElementById('q'); q.focus(); q.setSelectionRange(p, p); });
  document.getElementById('fMode').addEventListener('change', e => { filterLevelMode = e.target.value; render(); });
  document.getElementById('selAll').addEventListener('click', () => { visibleUsers().forEach(u => selected.add(u.id)); render(); });
  document.getElementById('selNone').addEventListener('click', () => { selected.clear(); render(); });

  $app.querySelectorAll('.uSel').forEach(c => c.addEventListener('change', () => {
    const id = c.closest('[data-uid]').dataset.uid; c.checked ? selected.add(id) : selected.delete(id); sel();
  }));

  $app.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
    const card = b.closest('[data-uid]'), body = card.querySelector('.lv-body');
    if (body.style.display === 'none') {
      const u = users.find(x => x.id === card.dataset.uid);
      body.innerHTML = bodyHTML(u); body.style.display = 'block'; b.textContent = 'إغلاق';
      body.querySelectorAll('[data-mode]').forEach(m => m.addEventListener('change', () => {
        body.querySelector(`.lv-lvl[data-lv="${m.closest('.lv-lvl').dataset.lv}"] [data-sched]`).disabled = m.value !== 'scheduled';
      }));
      body.querySelector('[data-save]').addEventListener('click', async ev => {
        const btn = ev.target, msg = body.querySelector('[data-msg]');
        const r = readCard(card);
        // تنبيه: جدول مجدول بدون جدول مخصص = يعتمد على مواعيد المحتوى (مقبول)
        btn.disabled = true; msg.textContent = 'جارٍ الحفظ…';
        try {
          r.u._acc = r.acc; r.u._unl = r.unl; await persist(r.u);
          msg.textContent = '✔ تم الحفظ';
          card.querySelector('.lv-sum').innerHTML = summary(r.u) + (r.u._unl.size ? `<span class="lv-chip">🔓 ${r.u._unl.size} فتح يدوي</span>` : '');
        } catch (e) { msg.textContent = 'تعذّر الحفظ: ' + e.message; }
        btn.disabled = false;
      });
    } else { body.style.display = 'none'; b.textContent = 'تعديل'; }
  }));

  document.getElementById('bApply').addEventListener('click', async () => {
    const ids = [...selected].filter(id => users.some(u => u.id === id));
    if (!ids.length) return alert('حددي طالبة واحدة على الأقل.');
    const lv = Number(bLv.value), mode = bMode.value;
    const checks = [...document.querySelectorAll('.bSubj')], on = checks.filter(c => c.checked).map(c => c.value);
    if (mode !== 'hidden' && !on.length) return alert('اختاري مادة واحدة على الأقل.');
    const subj = on.length === checks.length ? null : on;
    const sid = mode === 'scheduled' ? bSched.value : '';
    const label = { hidden: 'مخفي', full: 'كامل', scheduled: 'مجدول' }[mode];
    if (!confirm(`تطبيق «المستوى ${NAMES[lv]}: ${label}» على ${ids.length} طالبة؟`)) return;
    const btn = document.getElementById('bApply'); btn.disabled = true;
    let ok = 0, fail = 0;
    for (const id of ids) {
      const u = users.find(x => x.id === id);
      const prev = JSON.stringify(u._acc);
      u._acc[lv] = { mode, scheduleId: sid, subjects: mode === 'hidden' ? null : subj };
      try { await persist(u); ok++; } catch (e) { u._acc = JSON.parse(prev); fail++; }
    }
    alert(`تم الحفظ لـ ${ok} طالبة` + (fail ? `، وفشل ${fail}.` : '.'));
    render();
  });
}
