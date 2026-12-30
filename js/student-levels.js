// student-levels.js — إدارة: مستوى كل طالبة الحالي + مستوى كل سجل + نقل السجلات القديمة (بدون level).
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc, updateDoc, writeBatch }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { logAdmin } from "./admin-log.js";
import { LEVELS, levelName, recLevel, studentLevel, levelOptionsHTML, forgetStudentLevel } from "./student-level.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KINDS = [
  { key: 'sessions', label: 'الحضور والغياب', text: r => `${r.day || ''} ${r.date || ''}` },
  { key: 'grades', label: 'الدرجات', text: r => `${r.subject || ''} — ${r.label || ''} (${r.score ?? ''})` },
  { key: 'certificates', label: 'الشهادات', text: r => r.title || '' },
  { key: 'awards', label: 'الإجازات', text: r => r.title || '' }
];
let students = [], filterText = '', open = null, records = {};
let rg = { from: '', to: '', lv: 2, kinds: ['sessions', 'grades', 'certificates', 'awards'], onlyLegacy: false };

// وقت السجل بالملّي ثانية: تاريخ الجلسة (date) ثم createdAt — null لو غير معروف
function recTime(r, kind) {
  if (kind === 'sessions' && r.date) {
    const m = String(r.date).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(r.date);
    if (!isNaN(d)) return d.getTime();
  }
  const c = r.createdAt;
  if (c && typeof c.toMillis === 'function') return c.toMillis();
  if (typeof c === 'number') return c;
  if (c && typeof c.seconds === 'number') return c.seconds * 1000;
  return null;
}
function readRg() {
  rg.from = document.getElementById('rgFrom').value; rg.to = document.getElementById('rgTo').value;
  rg.lv = Number(document.getElementById('rgLv').value); rg.onlyLegacy = document.getElementById('rgOnlyLegacy').checked;
  rg.kinds = [...document.querySelectorAll('.rgKind:checked')].map(x => x.value);
}
async function applyRange() {
  readRg();
  if (!rg.from && !rg.to) { alert('اختاري تاريخ البداية أو النهاية على الأقل'); return; }
  if (!rg.kinds.length) { alert('اختاري نوع سجل واحد على الأقل'); return; }
  const from = rg.from ? new Date(rg.from + 'T00:00:00').getTime() : -Infinity;
  const to = rg.to ? new Date(rg.to + 'T23:59:59.999').getTime() : Infinity;
  const list = students.filter(s => !filterText || (s.name || '').includes(filterText));
  const btn = document.getElementById('rgApply'); btn.disabled = true; btn.textContent = 'جارٍ الفحص…';
  const hits = []; let noDate = 0;
  await Promise.all(list.map(async s => {
    await Promise.all(rg.kinds.map(async kind => {
      const snap = await getDocs(collection(db, 'students', s.id, kind));
      snap.docs.forEach(d => {
        const r = d.data();
        if (rg.onlyLegacy && r.level != null) return;
        if (r.level != null && Number(r.level) === rg.lv) return;
        const tm = recTime(r, kind);
        if (tm == null) { noDate++; return; }
        if (tm >= from && tm <= to) hits.push({ sid: s.id, kind, id: d.id });
      });
    }));
  }));
  btn.disabled = false; btn.textContent = 'معاينة وتطبيق';
  if (!hits.length) { alert('لا توجد سجلات مطابقة' + (noDate ? ` (${noDate} سجل بدون تاريخ تم تجاهله)` : '')); return; }
  if (!confirm(`سيتم تعيين ${levelName(rg.lv)} لـ ${hits.length} سجل عند ${list.length} طالبة.` + (noDate ? `\n(${noDate} سجل بدون تاريخ لن يتغير)` : '') + '\nمتابعة؟')) return;
  for (let i = 0; i < hits.length; i += 400) {
    const b = writeBatch(db);
    hits.slice(i, i + 400).forEach(h => b.update(doc(db, 'students', h.sid, h.kind, h.id), { level: rg.lv }));
    await b.commit();
  }
  records = {}; if (open) await loadRecords(open);
  await logAdmin(db, auth, 'records-level-range', { level: rg.lv, from: rg.from, to: rg.to, kinds: rg.kinds, onlyLegacy: rg.onlyLegacy, count: hits.length, students: list.length });
  alert(`تم تعيين ${levelName(rg.lv)} لـ ${hits.length} سجل ✅`); render();
}

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    const snap = await getDocs(collection(db, 'students'));
    students = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.archived)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
    render();
  } catch (e) { console.error(e); $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + esc(e.message) + '</div>'; }
});

function render() {
  const list = students.filter(s => !filterText || (s.name || '').includes(filterText));
  $app.innerHTML = `<div class="lv-card"><div class="lv-lh">🗓 تعيين مستوى لكل السجلات في فترة زمنية</div>
      <div class="lv-tools" style="grid-template-columns:1fr 1fr 1fr">
        <label class="lv-sub">من تاريخ<input type="date" id="rgFrom" value="${rg.from}"></label>
        <label class="lv-sub">إلى تاريخ<input type="date" id="rgTo" value="${rg.to}"></label>
        <label class="lv-sub">المستوى<select id="rgLv">${levelOptionsHTML(rg.lv)}</select></label></div>
      <div class="lv-grid">${KINDS.map(k => `<label class="lv-chk"><input type="checkbox" class="rgKind" value="${k.key}" ${rg.kinds.includes(k.key) ? 'checked' : ''}> ${k.label}</label>`).join('')}
        <label class="lv-chk"><input type="checkbox" id="rgOnlyLegacy" ${rg.onlyLegacy ? 'checked' : ''}> السجلات بدون مستوى فقط</label></div>
      <div class="lv-sub" style="margin-top:6px">تُطبَّق على الطالبات الظاهرات في القائمة (استعملي البحث لتحديد طالبة أو أكثر). التاريخ = تاريخ الجلسة، أو تاريخ إضافة الدرجة/الشهادة/الإجازة.
        <button class="lv-btn" id="rgApply" style="margin-right:8px">معاينة وتطبيق</button></div></div>
    <div class="lv-card"><div class="lv-tools" style="grid-template-columns:2fr 1fr">
      <input id="q" placeholder="بحث بالاسم…" value="${esc(filterText)}">
      <select id="bulkLv">${levelOptionsHTML(2)}</select></div>
      <div class="lv-sub" style="margin-top:6px">اختاري مستوى ثم زر "تعيين لكل الطالبات الظاهرات" لتحديد المستوى الحالي لمن في القائمة.
      <button class="lv-btn alt" id="bulkSet" style="margin-right:8px">تعيين لكل الطالبات الظاهرات</button></div></div>` +
    list.map(s => `<div class="lv-card" data-sid="${s.id}"><div class="lv-top">
      <div><div class="lv-name">${esc(s.name || 'بدون اسم')}</div>
      <div class="lv-sub">المستوى الحالي: ${levelName(studentLevel(s))}${s.currentLevel ? '' : ' (افتراضي)'}</div></div>
      <div style="display:flex;gap:6px;align-items:center">
        <select class="curLv">${levelOptionsHTML(studentLevel(s))}</select>
        <button class="lv-btn alt openRec">السجلات</button></div></div>
      ${open === s.id ? recordsHTML(s) : ''}</div>`).join('');
  document.getElementById('q').oninput = e => { readRg(); filterText = e.target.value; render(); document.getElementById('q').focus(); };
  document.getElementById('bulkSet').onclick = bulkSetCurrent;
  document.getElementById('rgApply').onclick = applyRange;
  $app.querySelectorAll('[data-sid]').forEach(card => {
    const sid = card.dataset.sid;
    card.querySelector('.curLv').onchange = async e => {
      await updateDoc(doc(db, 'students', sid), { currentLevel: Number(e.target.value) });
      await logAdmin(db, auth, 'student-current-level', { student: sid, level: Number(e.target.value) });
      const s = students.find(x => x.id === sid); s.currentLevel = Number(e.target.value); forgetStudentLevel(sid); render();
    };
    card.querySelector('.openRec').onclick = async () => { open = open === sid ? null : sid; if (open) await loadRecords(sid); render(); };
    card.querySelectorAll('.recLv').forEach(sel => sel.onchange = async e => {
      const { kind, id } = e.target.dataset;
      await updateDoc(doc(db, 'students', sid, kind, id), { level: Number(e.target.value) });
      records[sid][kind].find(r => r.id === id).level = Number(e.target.value); render();
    });
    card.querySelectorAll('.moveLegacy').forEach(btn => btn.onclick = () => moveLegacy(sid, btn.dataset.kind));
  });
}
async function loadRecords(sid) {
  records[sid] = {};
  await Promise.all(KINDS.map(async k => {
    const s = await getDocs(collection(db, 'students', sid, k.key));
    records[sid][k.key] = s.docs.map(d => ({ id: d.id, ...d.data() }));
  }));
}
function recordsHTML(s) {
  const rec = records[s.id]; if (!rec) return '';
  return '<div class="lv-body">' + KINDS.map(k => {
    const rows = rec[k.key] || [], legacy = rows.filter(r => r.level == null).length;
    return `<div class="lv-lvl"><div class="lv-lh">${k.label} (${rows.length})${legacy ? ` — <span style="color:#b45309">${legacy} قديم بدون مستوى (يُحسب مستوى ثانٍ)</span>` : ''}</div>
      ${legacy ? `<div style="margin:4px 0"><select id="mv_${s.id}_${k.key}">${levelOptionsHTML(studentLevel(s))}</select>
        <button class="lv-btn alt moveLegacy" data-kind="${k.key}">نقل القديم إلى هذا المستوى</button></div>` : ''}
      ${rows.map(r => `<div class="lv-grid" style="align-items:center"><span class="lv-sub" style="min-width:60%">${esc(k.text(r))}</span>
        <select class="recLv" data-kind="${k.key}" data-id="${r.id}">${levelOptionsHTML(recLevel(r))}</select>${r.level == null ? '<span class="lv-chip">قديم</span>' : ''}</div>`).join('')}</div>`;
  }).join('') + '</div>';
}
async function moveLegacy(sid, kind) {
  const lv = Number(document.getElementById(`mv_${sid}_${kind}`).value);
  const legacy = (records[sid][kind] || []).filter(r => r.level == null);
  if (!legacy.length || !confirm(`نقل ${legacy.length} سجل قديم إلى ${levelName(lv)}؟`)) return;
  for (let i = 0; i < legacy.length; i += 400) {
    const b = writeBatch(db);
    legacy.slice(i, i + 400).forEach(r => b.update(doc(db, 'students', sid, kind, r.id), { level: lv }));
    await b.commit();
  }
  await logAdmin(db, auth, 'records-move-legacy', { student: sid, kind, level: lv, count: legacy.length });
  legacy.forEach(r => r.level = lv); render();
}
async function bulkSetCurrent() {
  const lv = Number(document.getElementById('bulkLv').value);
  const list = students.filter(s => !filterText || (s.name || '').includes(filterText));
  if (!list.length || !confirm(`تعيين ${levelName(lv)} كمستوى حالي لـ ${list.length} طالبة؟`)) return;
  for (let i = 0; i < list.length; i += 400) {
    const b = writeBatch(db);
    list.slice(i, i + 400).forEach(s => b.update(doc(db, 'students', s.id), { currentLevel: lv }));
    await b.commit();
  }
  await logAdmin(db, auth, 'students-current-level', { level: lv, count: list.length });
  list.forEach(s => { s.currentLevel = lv; forgetStudentLevel(s.id); }); render();
}
