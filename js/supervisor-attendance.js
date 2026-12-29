// ===========================
//  Bulk attendance for the supervisor dashboard
//  Records into students/{id}/sessions — the same data the admin and the student pages use.
//  Shows ALL attendance subjects (today's scheduled ones first, marked 📅).
// ===========================
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getFirestore, collection, getDocs, query, orderBy }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { loadSubjectsFor } from "./subjects.js";
import { loadAttendanceSchedule, DEFAULT_DAY_SUBJECTS, saveAttendanceSession } from "./attendance-schedule.js";
import { mountRecordLevelBar } from "./student-level.js";
mountRecordLevelBar();
import { enhanceDateInput } from "./dual-date-picker.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const db  = getFirestore(app);

const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const FALLBACK_SUBJECTS = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];
const STATUS = {
  present: { text: 'حاضرة',  mark: '✔', color: '#1e8449', bg: 'rgba(39,174,96,0.15)' },
  absent:  { text: 'غائبة',  mark: '✖', color: '#c0392b', bg: 'rgba(192,57,43,0.12)' },
  excused: { text: 'معتذرة', mark: '⭕', color: '#a3801d', bg: 'rgba(201,162,39,0.15)' },
};

let students = [];
let allSubjects = [...FALLBACK_SUBJECTS];
let schedule = { ...DEFAULT_DAY_SUBJECTS };
let loaded = false;
const state = new Map();            // sid -> { single: status|null, subj: { subject: status } }
const unchecked = new Set();        // الطالبات اللي المشرفة شالت علامة ✓ عنهن (بتفضل محفوظة بعد إعادة الرسم)
const stOf = sid => { if (!state.has(sid)) state.set(sid, { single: null, subj: {}, subjLate: {} }); return state.get(sid); };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function currentDay() {
  const v = $('saDate')?.value;
  return v ? DAY_NAMES[new Date(v + 'T00:00:00').getDay()] : '';
}
function scheduledToday() { return schedule[currentDay()] || []; }
function orderedSubjects() { return [...new Set([...scheduledToday(), ...allSubjects])]; }

const btnCss = (on, s) =>
  `font-size:12px;padding:4px 9px;border-radius:6px;cursor:pointer;font-family:inherit;border:1px solid ${on ? s.color : 'var(--border)'};background:${on ? s.bg : 'var(--beige2)'};color:${on ? s.color : 'var(--text-mid)'}`;

function statusButtons(sid, subj, current) {
  return Object.entries(STATUS).map(([val, s]) =>
    `<button type="button" data-act="st" data-sid="${esc(sid)}" ${subj ? `data-subj="${esc(subj)}"` : ''} data-val="${val}" title="${s.text}" style="${btnCss(current === val, s)}">${s.mark}${subj ? '' : ' ' + s.text}</button>`
  ).join('');
}

function render() {
  const list = $('saList');
  const allMode = $('saSubject').value === '__ALL__';
  const subjects = allMode ? orderedSubjects() : [];
  const sched = scheduledToday();
  $('saDay').textContent = currentDay() ? 'اليوم: ' + currentDay() : '';

  if (!students.length) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-mid);padding:20px;font-size:13px">لا توجد طالبات</div>';
    return;
  }
  list.innerHTML = students.map(s => {
    const st = stOf(s.id);
    const right = allMode
      ? `<div style="display:flex;flex-direction:column;gap:3px">${subjects.map(sub => `
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:11px;min-width:96px;flex-shrink:0;color:${sched.includes(sub) ? 'var(--text-dark)' : 'var(--text-mid)'};${sched.includes(sub) ? 'font-weight:700' : ''}">${sched.includes(sub) ? '📅 ' : ''}${esc(sub)}</span>
            <div style="display:flex;gap:4px">${statusButtons(s.id, sub, st.subj[sub])}</div>
            <input type="number" min="0" class="sa-subj-late" data-sid="${esc(s.id)}" data-subj="${esc(sub)}" value="${esc(st.subjLate[sub] ?? '')}" placeholder="د" title="تأخير هذه المادة بالدقائق"
              style="width:46px;border:1px solid var(--border);border-radius:6px;padding:2px 4px;font-family:inherit;font-size:11px;text-align:center"/>
          </div>`).join('')}</div>`
      : `<div style="display:flex;gap:6px;flex-wrap:wrap">${statusButtons(s.id, null, st.single)}</div>`;
    return `<div style="display:flex;align-items:${allMode ? 'flex-start' : 'center'};gap:10px;padding:9px 12px;border-bottom:1px solid var(--border)">
      <input type="checkbox" class="sa-check" data-sid="${esc(s.id)}" ${unchecked.has(s.id) ? '' : 'checked'} style="width:16px;height:16px;cursor:pointer;margin-top:${allMode ? '2px' : '0'}"/>
      <span style="flex:1;font-size:13px;font-weight:600">${esc(s.name || '—')}</span>
      ${right}
      <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
        <input type="number" min="0" class="sa-late" data-sid="${esc(s.id)}" value="${esc(st.late || 0)}" title="دقائق التأخير"
          style="width:56px;border:1px solid var(--border);border-radius:6px;padding:4px 6px;font-family:inherit;font-size:12px;text-align:center"/>
        <span style="font-size:11px;color:var(--text-mid);white-space:nowrap">د. تأخير</span>
      </div>
    </div>`;
  }).join('');
  updateLateTotal();
}

function updateLateTotal() {
  const total = [...document.querySelectorAll('.sa-late, .sa-subj-late')].reduce((n, el) => n + (parseInt(el.value, 10) || 0), 0);
  $('saLateTotal').textContent = total;
}

function setStatus(msg, kind) {
  const el = $('saMsg');
  el.textContent = msg || '';
  el.style.color = kind === 'err' ? '#c0392b' : '#1e8449';
  el.style.display = msg ? 'block' : 'none';
}

function checkedIds() { return [...document.querySelectorAll('.sa-check:checked')].map(c => c.dataset.sid); }

function bulkSet(val) {
  const allMode = $('saSubject').value === '__ALL__';
  const base = allMode ? (scheduledToday().length ? scheduledToday() : orderedSubjects()) : [];
  checkedIds().forEach(sid => {
    const st = stOf(sid);
    if (allMode) base.forEach(sub => { st.subj[sub] = val; }); else st.single = val;
  });
  render();
}

async function save() {
  const date = $('saDate').value;
  const day = currentDay();
  const subject = $('saSubject').value;
  if (!date) { setStatus('اختاري التاريخ أولاً', 'err'); return; }
  if (!subject) { setStatus('اختاري المادة أو "كل المواد"', 'err'); return; }
  const allMode = subject === '__ALL__';

  const jobs = [];
  let skipped = 0;
  checkedIds().forEach(sid => {
    const st = stOf(sid);
    const subjects = allMode
      ? Object.fromEntries(Object.entries(st.subj).filter(([, v]) => v))
      : (st.single ? { [subject]: st.single } : {});
    const late = parseInt(document.querySelector(`.sa-late[data-sid="${CSS.escape(sid)}"]`)?.value, 10) || 0;
    const subjectLate = {};
    let lateMinutes = 0;
    if (allMode) {
      Object.entries(st.subjLate).forEach(([sub, n]) => {           // تأخير مادة معينة (0 = تصفير)
        subjectLate[sub] = n;
        if (n > 0 && !subjects[sub]) subjects[sub] = 'present';       // متأخرة = حضرت متأخرة
      });
      lateMinutes = late;                                              // التأخير العام لليوم
    } else if (late > 0 && subjects[subject]) {
      subjectLate[subject] = late;                                     // في وضع مادة واحدة التأخير ده لهذه المادة
    }
    if (!Object.keys(subjects).length) { skipped++; return; }
    jobs.push({ sid, subjects, lateMinutes, subjectLate });
  });
  if (!jobs.length) { setStatus('حددي حالة طالبة واحدة على الأقل', 'err'); return; }

  const btn = $('saSave');
  btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; setStatus('');
  let added = 0, merged = 0, failed = 0;
  await Promise.all(jobs.map(async j => {
    try {
      const r = await saveAttendanceSession(db, j.sid, { day, date, subjects: j.subjects, lateMinutes: j.lateMinutes, subjectLate: j.subjectLate });
      if (r === 'merged') merged++; else added++;
    } catch (e) { failed++; console.error('attendance save failed', j.sid, e); }
  }));
  btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ الحضور';

  const parts = [`تم تسجيل ${added + merged} طالبة`];
  if (merged) parts.push(`${merged} منهن كان لهن حضور في نفس اليوم فتم تحديثه`);
  if (skipped) parts.push(`تم تجاهل ${skipped} بدون حالة`);
  if (failed) { setStatus(parts.join(' — ') + ` — تعذّر حفظ ${failed} (تأكدي من الاتصال والصلاحيات)`, 'err'); return; }
  setStatus('✅ ' + parts.join(' — '));
  jobs.forEach(j => state.delete(j.sid));
  render();
}

function build() {
  if ($('supAttModal')) return;
  const ov = document.createElement('div');
  ov.id = 'supAttModal';
  ov.className = 'modal-overlay';
  ov.style.cssText = 'display:none';
  ov.innerHTML = `
    <div class="modal-box" style="max-width:720px;width:95vw">
      <div class="modal-head">
        <span class="m-title m-title-amber">📋 تسجيل الحضور والغياب</span>
        <button type="button" class="m-close" data-act="close">✕</button>
      </div>
      <div class="modal-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:6px">
          <div>
            <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">التاريخ *</label>
            <input id="saDate" type="date" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-family:inherit;font-size:13px"/>
          </div>
          <div>
            <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">المادة *</label>
            <select id="saSubject" style="width:100%;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-family:inherit;font-size:13px"></select>
          </div>
        </div>
        <div id="saDay" style="font-size:12px;color:var(--text-mid);margin-bottom:12px"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
          <button type="button" data-act="all-on"  style="font-size:12px;background:var(--beige2);border:1px solid var(--border);border-radius:6px;padding:4px 12px;cursor:pointer;font-family:inherit">تحديد الكل</button>
          <button type="button" data-act="all-off" style="font-size:12px;background:var(--beige2);border:1px solid var(--border);border-radius:6px;padding:4px 12px;cursor:pointer;font-family:inherit">إلغاء الكل</button>
          <button type="button" data-act="bulk" data-val="present" style="font-size:12px;background:rgba(39,174,96,0.1);color:#1e8449;border:1px solid rgba(39,174,96,0.3);border-radius:6px;padding:4px 12px;cursor:pointer;font-family:inherit">الكل حاضرة</button>
          <button type="button" data-act="bulk" data-val="absent"  style="font-size:12px;background:rgba(192,57,43,0.1);color:#c0392b;border:1px solid rgba(192,57,43,0.3);border-radius:6px;padding:4px 12px;cursor:pointer;font-family:inherit">الكل غائبة</button>
          <button type="button" data-act="bulk" data-val="excused" style="font-size:12px;background:rgba(201,162,39,0.1);color:#a3801d;border:1px solid rgba(201,162,39,0.3);border-radius:6px;padding:4px 12px;cursor:pointer;font-family:inherit">الكل معتذرة</button>
        </div>
        <div id="saList" style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:4px"></div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;background:rgba(230,126,34,0.1);border:1px solid rgba(230,126,34,0.3);border-radius:8px;padding:8px 14px">
          <span style="font-size:13px;font-weight:600;color:#a3552a">إجمالي دقائق التأخير</span>
          <span id="saLateTotal" style="font-size:15px;font-weight:800;color:#a3552a">0</span>
        </div>
        <div id="saMsg" role="status" style="display:none;margin-top:12px;font-size:13px"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px">
          <button type="button" data-act="close" style="background:var(--beige2);border:1px solid var(--border);border-radius:8px;padding:9px 20px;font-family:inherit;cursor:pointer">إغلاق</button>
          <button type="button" id="saSave" data-act="save" style="background:linear-gradient(135deg,#2c1a0e,#5c3d2e);color:#e8c96a;border:none;border-radius:8px;padding:9px 24px;font-family:inherit;font-weight:700;cursor:pointer"><i class="ti ti-device-floppy"></i> حفظ الحضور</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(ov);

  ov.addEventListener('click', e => {
    if (e.target === ov) { close(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') close();
    else if (act === 'save') save();
    else if (act === 'all-on')  { unchecked.clear(); document.querySelectorAll('.sa-check').forEach(c => { c.checked = true; }); }
    else if (act === 'all-off') document.querySelectorAll('.sa-check').forEach(c => { c.checked = false; unchecked.add(c.dataset.sid); });
    else if (act === 'bulk') bulkSet(b.dataset.val);
    else if (act === 'st') {
      const st = stOf(b.dataset.sid);
      const cur = b.dataset.subj ? st.subj[b.dataset.subj] : st.single;
      const next = cur === b.dataset.val ? null : b.dataset.val;      // الضغط مرتين يلغي الاختيار
      if (b.dataset.subj) st.subj[b.dataset.subj] = next; else st.single = next;
      render();
    }
  });
  ov.addEventListener('change', e => {
    if (e.target.classList.contains('sa-check')) {
      if (e.target.checked) unchecked.delete(e.target.dataset.sid); else unchecked.add(e.target.dataset.sid);
    }
  });
  ov.addEventListener('input', e => {
    if (e.target.classList.contains('sa-subj-late')) {
      const st = stOf(e.target.dataset.sid);
      if (e.target.value === '') delete st.subjLate[e.target.dataset.subj];
      else st.subjLate[e.target.dataset.subj] = Math.max(0, parseInt(e.target.value, 10) || 0);
      updateLateTotal();
    } else if (e.target.classList.contains('sa-late')) {
      if (e.target.value < 0) e.target.value = 0;
      stOf(e.target.dataset.sid).late = parseInt(e.target.value, 10) || 0;
      updateLateTotal();
    }
  });
  $('saDate').addEventListener('change', () => { fillSubjectSelect(); render(); });
  $('saSubject').addEventListener('change', render);
  enhanceDateInput($('saDate'));
}

function fillSubjectSelect() {
  const sel = $('saSubject');
  const prev = sel.value;
  sel.innerHTML = '<option value="">— اختاري —</option><option value="__ALL__">📚 كل المواد</option>' +
    orderedSubjects().map(s => `<option value="${esc(s)}">${scheduledToday().includes(s) ? '📅 ' : ''}${esc(s)}</option>`).join('');
  // تفتح على "كل المواد" افتراضياً، وتحافظ على اختيار المشرفة لو غيّرته
  sel.value = (prev && [...sel.options].some(o => o.value === prev)) ? prev : '__ALL__';
}

function close() { const m = $('supAttModal'); if (m) { m.style.display = 'none'; } }

async function loadData() {
  const [snap, days, subs] = await Promise.all([
    getDocs(query(collection(db, 'students'), orderBy('order'))),
    loadAttendanceSchedule(db),
    loadSubjectsFor('inAttendance').catch(() => null),
  ]);
  students = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(s => s.name && s.name.trim() && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  if (days && Object.keys(days).length) schedule = days;
  if (subs && subs.length) allSubjects = subs;
  loaded = true;
}

window.openSupAttendance = async () => {
  build();
  const m = $('supAttModal');
  m.style.display = 'flex';
  setStatus('');
  if (!$('saDate').value) $('saDate').value = todayISO();
  $('saDate')._dualPicker?.refresh();
  if (!loaded) {
    $('saList').innerHTML = '<div style="text-align:center;color:var(--text-mid);padding:20px;font-size:13px">جارٍ التحميل...</div>';
    try { await loadData(); }
    catch (e) {
      console.error(e);
      $('saList').innerHTML = '<div style="text-align:center;color:#c0392b;padding:20px;font-size:13px">تعذّر تحميل الطالبات</div>';
      return;
    }
  }
  fillSubjectSelect();
  render();
};
