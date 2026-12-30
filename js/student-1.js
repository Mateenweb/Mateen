// ===========================
//  Student file — student-1.js
// ===========================
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getFirestore, doc, getDoc, collection, query,
         orderBy, onSnapshot, addDoc, updateDoc, serverTimestamp, deleteDoc }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signOut,
         EmailAuthProvider, reauthenticateWithCredential, deleteUser }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { FIREBASE_CONFIG } from './config.js';
import { loadSubjectsFor } from './subjects.js';
import { effectiveRole, mountTestModeSwitcher } from './test-mode.js';
import { loadAttendanceSchedule, applyScheduleTo, saveAttendanceSession } from './attendance-schedule.js';
import { resolveLevel, mountRecordLevelBar, filterByLevel, levelOptionsHTML } from './student-level.js';
mountRecordLevelBar();
import { enhanceDateInput } from './dual-date-picker.js';
import { loadPenaltyRules } from './penalty-store.js';
import { totalDeduction } from './penalty-calc.js';

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
let _isAdmin = false;
let _studentId = '';
let _sessions = [];
// فلتر المستوى في صفحة الطالبة: 'all' = إجمالي كل المستويات
let _lvl = 'all';
let _rawSessions = [], _rawGrades = [], _rawCerts = [], _rawAwards = [];
function _refreshLevelViews() {
  _sessions = filterByLevel(_rawSessions, _lvl);
  _lastGrades = filterByLevel(_rawGrades, _lvl);
  renderSessions(_sessions);
  updateStats(_sessions);
  renderGrades(_lastGrades);
  updateGradeAvg(_lastGrades);
  renderCerts(filterByLevel(_rawCerts, _lvl));
  renderAwards(filterByLevel(_rawAwards, _lvl));
}
window.setStudentLevelFilter = function (v) { _lvl = v === 'all' ? 'all' : Number(v); _refreshLevelViews(); };
let _penaltyRules = [];   // قواعد خصم التأخير/الغياب (فاضية = الحساب القديم زي ما هو)
let _lastGrades = [];

// بتحوّل رابط Cloudinary لصيغة تجبر المتصفح ينزّل الملف بدل ما يفتحه في تاب
// (Cloudinary بيدعم fl_attachment كـ transformation جوه الرابط)
function forceDownloadUrl(url) {
  if (!url) return url;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/') && !url.includes('fl_attachment')) {
    return url.replace('/upload/', '/upload/fl_attachment/');
  }
  return url;
}
// معدل خصم التأخير: 0.2 درجة لكل ساعة = 0.2/60 لكل دقيقة — محسوب بالدقيقة مباشرة
const LATE_DEDUCTION_PER_MINUTE = 0.2 / 60;
const db   = getFirestore(app);
const auth = getAuth(app);

// ── Tab switcher (global) ─────────────────────
window.switchTab = name => {
  document.querySelectorAll('.stu-tab').forEach(t =>
    t.classList.toggle('active', t.getAttribute('onclick').includes(`'${name}'`)));
  document.querySelectorAll('.stu-panel').forEach(p =>
    p.classList.toggle('active', p.id === `tab-${name}`));
};

// ── Auth Guard ────────────────────────────────
onAuthStateChanged(auth, async user => {
  if (!user) { window.location.href = '../html/login.html'; return; }

  const userSnap = await getDoc(doc(db, 'users', user.uid));
  if (!userSnap.exists()) { window.location.href = '../html/login.html'; return; }

  const userData = userSnap.data();
  const role     = effectiveRole(userData, user.email);
  const status   = userData.status || '';
  mountTestModeSwitcher(userData, user.email);

  if (status === 'pending' || status === 'suspended') {
    window.location.href = '../html/home.html'; return;
  }

  // تحthisد studentId
  let studentId = new URLSearchParams(location.search).get('id');

  if (role === 'student' || role === 'mateen') {
    // Student (f) تشوف but/only Rowحتها — نجيب linkedStudentId من users doc
    studentId = userData.linkedStudentId || null;
    if (!studentId) {
      showNoData();
      showPage();
      document.getElementById('studentName').textContent = user.email?.split('@')[0] || 'الطالبة';
      document.getElementById('studentEmail').textContent = user.email || '';
      return;
    }
  } else if (role === 'admin' || role === 'teacher' || role === 'supervisor') {
    if (!studentId) { window.location.href = '../html/home.html'; return; }
  } else {
    window.location.href = '../html/login.html'; return;
  }

  showPage();
  document.getElementById('studentEmail').textContent = user.email || '';
  initPage(studentId, user, role);
});

function showPage() {
  document.getElementById('authGate').style.display  = 'none';
  document.getElementById('mainContent').style.display = 'block';
}

function showNoData() {
  ['attendanceList','gradesList','certsList','awardsList'].forEach(id => {
    document.getElementById(id).innerHTML =
      '<div class="stu-empty"><i class="ti ti-alert-circle"></i><span>لم يتم ربط حسابك ببيانات طالبة بعد. تواصلي مع الإدارة.</span></div>';
  });
}

// ── Main init ─────────────────────────────────
async function initPage(studentId, user, role) {
  _isAdmin = role === 'admin';
  _studentId = studentId;

  // ملء قايمة مادة الدرجة من نفس مصدر المواد الحقيقي بدل القايمة الثابتة
  loadSubjectsFor('inExams').then(subjects => {
    const sel = document.getElementById('gradeSubject');
    if (sel && subjects.length) {
      sel.innerHTML = subjects.map(s => `<option value="${s}">${s}</option>`).join('');
    }
  }).catch(e => console.error('loadSubjectsFor(inExams):', e));

  // Load student info
  const stuSnap = await getDoc(doc(db, 'students', studentId));
  if (!stuSnap.exists()) { showNoData(); return; }
  const s = stuSnap.data();

  // Fill profile header
  document.getElementById('studentName').textContent = s.name || 'بدون اسم';
  document.title = (s.name || 'الطالبة') + ' — متين';

  const statusMap = { mateen: '📖 بنات متين', new: '✨ المستجدات' };
  const badge = document.getElementById('studentStatus');
  badge.textContent = statusMap[s.status] || '';
  if (!statusMap[s.status]) badge.style.display = 'none';

  // Fill info tab
  document.getElementById('infoName').textContent     = s.name || '—';
  document.getElementById('infoStatus').textContent   = statusMap[s.status] || '—';
  const accMap = { accepted: '✅ مقبولة', rejected: '❌ غير مقبولة', na: '⏳ لم يحدد' };
  document.getElementById('infoAccepted').textContent  = accMap[s.accepted] || '—';
  document.getElementById('infoDay').textContent       = formatDayDate(s.day, s.month) || '—';
  document.getElementById('infoTime').textContent      = formatTime(s.hour, s.ampm) || '—';
  const intMap = { done: '✅ تمت', pending: '⏳ لم تتم' };
  document.getElementById('infoInterview').textContent = intMap[s.interview] || '—';

  // Notes
  document.getElementById('notesContent').textContent = s.notes || 'لا توجد ملاحظات بعد.';

  // قواعد خصم التأخير/الغياب — لو مفيش قواعد الحساب القديم زي ما هو
  loadPenaltyRules(db).then(r => { _penaltyRules = r; if (_lastGrades.length) { renderGrades(_lastGrades); updateGradeAvg(_lastGrades); } });
  { const sel = document.getElementById('studentLevelFilter'); if (sel) sel.innerHTML = levelOptionsHTML('all', { all: true }); }

  // Attendance
  const sessQ = query(collection(db,'students',studentId,'sessions'), orderBy('date','desc'));
  onSnapshot(sessQ, snap => {
    _rawSessions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _refreshLevelViews(); // يعيد رسم الدرجات كمان عشان خصم التأخير يتحدث
  });

  // Grades
  const gradeQ = query(collection(db,'students',studentId,'grades'), orderBy('createdAt','desc'));
  onSnapshot(gradeQ, snap => {
    _rawGrades = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _refreshLevelViews();
  });

  // Certificates (شهاداتي)
  const certQ = query(collection(db,'students',studentId,'certificates'), orderBy('createdAt','desc'));
  onSnapshot(certQ, snap => {
    _rawCerts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _refreshLevelViews();
  });

  // Awards / إجازات علمية (إجازاتي)
  const awardQ = query(collection(db,'students',studentId,'awards'), orderBy('createdAt','desc'));
  onSnapshot(awardQ, snap => {
    _rawAwards = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    _refreshLevelViews();
  });

  // Hide Button Delete الحساب للأدمن/Teacher (f)/الnot/don'tرفة
  if (role !== 'student' && role !== 'mateen') {
    document.getElementById('deleteAccBtn')?.closest('.delete-acc-section')?.remove();
  }

  // الnot/don'tرفة: تشوف but/only تبويبي "حضوري" و"Notes" — وتقدر تسجل حضور وتكتب Notes
  if (role === 'supervisor') {
    // إخفاء الإحصائيات
    const statsBar = document.getElementById('statsBar');
    if (statsBar) statsBar.style.display = 'none';

    // إخفاء تبويبي "بياناتي" و"درجاتي" و"شهاداتي" و"إجازاتي" فقط — بس مش نشيلهم (hide مش remove)
    const tabInfo   = document.getElementById('tabBtn-info');
    const tabGrades = document.getElementById('tabBtn-grades');
    const tabCerts  = document.getElementById('tabBtn-certs');
    const tabAwards = document.getElementById('tabBtn-awards');
    if (tabInfo)   tabInfo.style.display   = 'none';
    if (tabGrades) tabGrades.style.display = 'none';
    if (tabCerts)  tabCerts.style.display  = 'none';
    if (tabAwards) tabAwards.style.display = 'none';

    // إظهار نموذج تسجيل حضور جديد — بدون قايمة الجلسات القديمة
    document.getElementById('newSessionWrap').style.display = 'block';
    document.getElementById('attendanceList').style.display = 'none';

    // تبويب الملاحظات — نموذج فاضي بدون عرض الملاحظات القديمة
    document.getElementById('notesEditWrap').style.display  = 'block';
    document.getElementById('notesTextarea').value          = '';
    document.getElementById('notesContent').style.display   = 'none';

    setupSupervisorAttendance(studentId);
    setupSupervisorNotes(studentId);
    switchTab('attend');
  }

  // الإدارة: صلاحية كاملة — تشوف كل التبويبات وتقدر تعدّل حضور + Grades + Notes
  if (role === 'admin') {
    document.getElementById('newSessionWrap').style.display = 'block';
    document.getElementById('newGradeWrap').style.display   = 'block';
    document.getElementById('newCertWrap').style.display    = 'block';
    document.getElementById('newAwardWrap').style.display   = 'block';
    document.getElementById('notesEditWrap').style.display  = 'block';
    document.getElementById('notesTextarea').value = s.notes || '';
    setupSupervisorAttendance(studentId);
    setupAdminGrades(studentId);
    setupAdminCerts(studentId);
    setupAdminAwards(studentId);
    setupSupervisorNotes(studentId);
  }

  // لو مفتوحة من رابط فيه تحديد تاب معين (زي درجاتي/شهاداتي/إجازاتي من السايد بار)
  const hashTab = (location.hash || '').replace('#', '');
  if (['info','attend','grades','certs','awards','notes'].includes(hashTab)) {
    switchTab(hashTab);
  }

  // Logout
  document.getElementById('logoutBtn').onclick = () =>
    signOut(auth).then(() => window.location.href = '../html/login.html');

  // Delete account
  setupDeleteAccount(user);
}

// ── الnot/don'tرفة: تسجيل حضور جthisد ──────────────────
// مواد كل يوم — من student.js
const DAY_SUBJECTS_MAP = {
  'الأحد':    ['الفقه', 'التفسير', 'مقرأة متين'],
  'الاثنين':  ['التفسير', 'الفقه', 'مقرأة متين'],
  'الثلاثاء': ['العقيدة', 'الحديث', 'مقرأة متين'],
  'الأربعاء': ['الفقه', 'الحديث', 'مقرأة متين'],
  'الخميس':   ['التفسير', 'العقيدة', 'مقرأة متين'],
};
// الجدول بتتحكم فيه الإدارة (attendanceConfig/weekly)؛ الافتراضي فوق بيفضل لو مفيش جدول محفوظ
let attAllSubjects = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];
// المواد المجدولة لليوم (بتتسجل "حاضرة" تلقائياً)
function getScheduledSubjects(day) { return DAY_SUBJECTS_MAP[day] || []; }
// كل المواد، والمجدولة لليوم أولاً — الباقي متاح للتسجيل لو احتاجته المشرفة
function getSupervisorSubjects(day) {
  return [...new Set([...getScheduledSubjects(day), ...attAllSubjects])];
}
// "كل حاضرة / كل غائبة / كل بعذر" بتشمل مواد اليوم المجدولة بس (أو كل المواد لو اليوم مالوش جدول)
function getBulkSubjects(day) {
  const s = getScheduledSubjects(day);
  return s.length ? s : getSupervisorSubjects(day);
}

function setupSupervisorAttendance(studentId) {
  const toggleBtn = document.getElementById('newSessionBtn');
  const form       = document.getElementById('newSessionForm');
  const subjWrap   = document.getElementById('sessSubjects');
  const dateInput  = document.getElementById('sessDate');
  const dayInput   = document.getElementById('sessDay');

  // قيم افتراضية: تاريخ اليوم + اسم اليوم بالعربي
  const dayNames = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];

  function updateDayFromDate(dateStr) {
    if (!dateStr) return;
    // نضيف T00:00:00 So that نتجنب not/don'tكلة timezone
    const d = new Date(dateStr + 'T00:00:00');
    dayInput.value = dayNames[d.getDay()];
  }

  const todayISO = new Date().toISOString().split('T')[0];
  dateInput.value = todayISO;
  updateDayFromDate(todayISO);
  enhanceDateInput(dateInput);                 // اختيار التاريخ ميلادي أو هجري
  dateInput._dualPicker?.refresh();

  // When تغيري التاريخ — اسم اليوم يتحدث تلقائياً
  dateInput.addEventListener('change', () => {
    updateDayFromDate(dateInput.value);
    renderSubjRow();
  });

  // حالة كل مادة (present/absent) — افتراضياً غائبة until تتحدد
  const subjState = {};
  getSupervisorSubjects(dayInput.value).forEach(s => subjState[s] = null);
  const subjLate = {};   // تأخير كل مادة بالدقائق (اختياري) — بيتسجل للمادة نفسها

  // تحميل جدول الإدارة والمواد المتاحة للحضور ثم إعادة الرسم
  Promise.all([
    loadAttendanceSchedule(db),
    loadSubjectsFor('inAttendance').catch(() => null),
  ]).then(([days, list]) => {
    if (days && Object.keys(days).length) applyScheduleTo(DAY_SUBJECTS_MAP, days);
    if (list && list.length) attAllSubjects = list;
    // نبدأ من جديد بناءً على جدول الإدارة: المجدول حاضرة، والباقي غير مسجّل
    Object.keys(subjState).forEach(k => { subjState[k] = null; });
    getSupervisorSubjects(dayInput.value).forEach(s => { subjState[s] = null; });
    getScheduledSubjects(dayInput.value).forEach(s => { subjState[s] = 'present'; });
    Object.keys(subjLate).forEach(k => delete subjLate[k]);
    renderSubjRow();
  });

  function renderSubjRow() {
    const todaySubjs = getBulkSubjects(dayInput.value);
    const allPresent = todaySubjs.every(s => subjState[s] === 'present');
    const allAbsent  = todaySubjs.every(s => subjState[s] === 'absent');
    const allExcused = todaySubjs.every(s => subjState[s] === 'excused');

    const btnStyle = (active, color) => `
      flex:1;padding:6px 4px;border-radius:7px;font-size:12px;cursor:pointer;font-family:inherit;
      border:1.5px solid ${color};
      background:${active ? color : 'transparent'};
      color:${active ? '#fff' : color};`;

    subjWrap.innerHTML = `
      <!-- Buttons تحthisد الكل -->
      <div style="display:flex;gap:6px;margin-bottom:10px;padding-bottom:10px;border-bottom:2px solid var(--border)">
        <button type="button" onclick="setAllSubj('present')"  style="${btnStyle(allPresent,'#1a6a3a')}">✓ كل حاضرة</button>
        <button type="button" onclick="setAllSubj('absent')"   style="${btnStyle(allAbsent,'#c0392b')}">✗ كل غائبة</button>
        <button type="button" onclick="setAllSubj('excused')"  style="${btnStyle(allExcused,'#b8860b')}">~ كل بعذر</button>
      </div>
      ${getSupervisorSubjects(dayInput.value).map((s, i, arr) => {
        const sched = getScheduledSubjects(dayInput.value);
        const isSched = sched.includes(s);
        const firstOther = !isSched && sched.length > 0 && (i === 0 || sched.includes(arr[i - 1]));
        return `${firstOther ? '<div style="font-size:11px;color:var(--text-mid);padding:8px 0 2px">مواد أخرى (اختياري)</div>' : ''}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:13px;font-weight:${isSched ? '700' : '500'};min-width:50px">${isSched ? '📅 ' : ''}${s}</span>
        <div style="display:flex;gap:5px">
          <button type="button" data-subj="${s}" data-val="present"
            style="padding:4px 10px;font-size:11px;border-radius:6px;cursor:pointer;font-family:inherit;
              border:1.5px solid #1a6a3a;
              background:${subjState[s]==='present' ? '#1a6a3a' : 'transparent'};
              color:${subjState[s]==='present' ? '#fff' : '#1a6a3a'};">حاضرة</button>
          <button type="button" data-subj="${s}" data-val="absent"
            style="padding:4px 10px;font-size:11px;border-radius:6px;cursor:pointer;font-family:inherit;
              border:1.5px solid #c0392b;
              background:${subjState[s]==='absent' ? '#c0392b' : 'transparent'};
              color:${subjState[s]==='absent' ? '#fff' : '#c0392b'};">غائبة</button>
          <button type="button" data-subj="${s}" data-val="excused"
            style="padding:4px 10px;font-size:11px;border-radius:6px;cursor:pointer;font-family:inherit;
              border:1.5px solid #b8860b;
              background:${subjState[s]==='excused' ? '#b8860b' : 'transparent'};
              color:${subjState[s]==='excused' ? '#fff' : '#b8860b'};">بعذر</button>
        </div>
        <input type="number" min="0" class="subj-late-input" data-subj="${s}" value="${subjLate[s] ?? ''}" placeholder="تأخير د"
          title="تأخير هذه المادة بالدقائق (اتركيها فاضية لو مفيش)"
          style="width:72px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-family:inherit;font-size:11px;text-align:center">
      </div>`;
      }).join('')}`;

    subjWrap.querySelectorAll('button[data-subj]').forEach(btn => {
      btn.onclick = () => { subjState[btn.dataset.subj] = btn.dataset.val; renderSubjRow(); };
    });
    subjWrap.querySelectorAll('.subj-late-input').forEach(inp => {
      inp.oninput = () => {
        if (inp.value === '') delete subjLate[inp.dataset.subj];
        else subjLate[inp.dataset.subj] = Math.max(0, parseInt(inp.value, 10) || 0);
      };
    });
  }

  window.setAllSubj = (val) => { getBulkSubjects(dayInput.value).forEach(s => subjState[s] = val); renderSubjRow(); };

  // افتراضياً: مواد اليوم المجدولة حاضرة، والباقي غير مسجّل لحد ما تحدديه المشرفة
  getScheduledSubjects(dayInput.value).forEach(s => subjState[s] = 'present');
  renderSubjRow();

  toggleBtn.onclick = () => {
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  };
  document.getElementById('cancelSessionBtn').onclick = () => {
    form.style.display = 'none';
  };

  document.getElementById('saveSessionBtn').onclick = async () => {
    const subjects = {};
    getSupervisorSubjects(dayInput.value).forEach(s => { if (subjState[s]) subjects[s] = subjState[s]; });
    // تأخير مادة معينة: لو اتكتب تأخير لمادة من غير حالة، بنعتبرها حاضرة متأخرة
    const subjectLate = {};
    getSupervisorSubjects(dayInput.value).forEach(s => {
      if (subjLate[s] === undefined) return;
      subjectLate[s] = subjLate[s];
      if (subjLate[s] > 0 && !subjects[s]) subjects[s] = 'present';
    });

    if (!dateInput.value) { alert('اختاري التاريخ أولاً'); return; }
    if (!Object.keys(subjects).length) {
      alert('حددي حضور أو غياب لمادة واحدة على الأقل');
      return;
    }

    try {
      const lateMinutes = parseInt(document.getElementById('sessLateMinutes')?.value, 10) || 0;
      // لو في حضور مسجل لنفس التاريخ (من مشرفة أو من الإدارة) بيتدمج فيه بدل ما يتكرر
      await saveAttendanceSession(db, studentId, {
        date: dateInput.value,
        day:  dayInput.value,
        subjects,
        lateMinutes,
        subjectLate,
      });
      form.style.display = 'none';
      getSupervisorSubjects(dayInput.value).forEach(s => subjState[s] = null);
      Object.keys(subjLate).forEach(k => delete subjLate[k]);
      renderSubjRow();
      if (document.getElementById('sessLateMinutes')) document.getElementById('sessLateMinutes').value = 0;
    } catch (e) {
      alert('حدث خطأ أثناء حفظ الحضور');
      console.error(e);
    }
  };
}

// ── الإدارة: Add درجة جthisدة ──────────────────
function setupAdminGrades(studentId) {
  const toggleBtn = document.getElementById('newGradeBtn');
  const form       = document.getElementById('newGradeForm');

  toggleBtn.onclick = () => {
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  };
  document.getElementById('cancelGradeBtn').onclick = () => {
    form.style.display = 'none';
  };

  document.getElementById('saveGradeBtn').onclick = async () => {
    const label   = document.getElementById('gradeLabel').value.trim();
    const subject = document.getElementById('gradeSubject').value;
    const score   = Number(document.getElementById('gradeScore').value);
    const total   = Number(document.getElementById('gradeTotal').value);

    if (!label || !total) {
      alert('من فضلك أدخلي اسم الاختبار والدرجة الكلية');
      return;
    }

    try {
      await addDoc(collection(db, 'students', studentId, 'grades'), {
        label, subject, score, total,
        level: await resolveLevel(db, studentId),
        createdAt: serverTimestamp(),
      });
      form.style.display = 'none';
      document.getElementById('gradeLabel').value = '';
      document.getElementById('gradeScore').value = '';
      document.getElementById('gradeTotal').value = '';
      showSavedToast();
    } catch (e) {
      alert('حدث خطأ أثناء حفظ الدرجة');
      console.error(e);
    }
  };
}

// ── الإدارة: إضافة شهادة جديدة ─────────────────
function setupAdminCerts(studentId) {
  const toggleBtn = document.getElementById('newCertBtn');
  const form      = document.getElementById('newCertForm');

  toggleBtn.onclick = () => {
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  };
  document.getElementById('cancelCertBtn').onclick = () => {
    form.style.display = 'none';
  };

  document.getElementById('saveCertBtn').onclick = async () => {
    const title = document.getElementById('certTitle').value.trim();
    const date  = document.getElementById('certDate').value;
    const note  = document.getElementById('certNote').value.trim();

    if (!title) {
      alert('من فضلك أدخلي اسم الشهادة');
      return;
    }

    try {
      await addDoc(collection(db, 'students', studentId, 'certificates'), {
        title, date, note,
        level: await resolveLevel(db, studentId),
        createdAt: serverTimestamp(),
      });
      form.style.display = 'none';
      document.getElementById('certTitle').value = '';
      document.getElementById('certDate').value  = '';
      document.getElementById('certNote').value  = '';
      showSavedToast();
    } catch (e) {
      alert('حدث خطأ أثناء حفظ الشهادة');
      console.error(e);
    }
  };
}

// ── الإدارة: إضافة إجازة علمية جديدة ───────────
function setupAdminAwards(studentId) {
  const toggleBtn = document.getElementById('newAwardBtn');
  const form      = document.getElementById('newAwardForm');

  toggleBtn.onclick = () => {
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  };
  document.getElementById('cancelAwardBtn').onclick = () => {
    form.style.display = 'none';
  };

  document.getElementById('saveAwardBtn').onclick = async () => {
    const title = document.getElementById('awardTitle').value.trim();
    const date  = document.getElementById('awardDate').value;
    const note  = document.getElementById('awardNote').value.trim();

    if (!title) {
      alert('من فضلك أدخلي اسم الإجازة');
      return;
    }

    try {
      await addDoc(collection(db, 'students', studentId, 'awards'), {
        title, date, note,
        level: await resolveLevel(db, studentId),
        createdAt: serverTimestamp(),
      });
      form.style.display = 'none';
      document.getElementById('awardTitle').value = '';
      document.getElementById('awardDate').value  = '';
      document.getElementById('awardNote').value  = '';
      showSavedToast();
    } catch (e) {
      alert('حدث خطأ أثناء حفظ الإجازة');
      console.error(e);
    }
  };
}

// ── الnot/don'tرفة: كتابة/Edit الNotes ────────────
function setupSupervisorNotes(studentId) {
  document.getElementById('saveNotesBtn').onclick = async () => {
    const val = document.getElementById('notesTextarea').value.trim();
    try {
      await updateDoc(doc(db, 'students', studentId), { notes: val });
      document.getElementById('notesContent').textContent = val || 'لا توجد ملاحظات بعد.';
      showSavedToast();
    } catch (e) {
      alert('حدث خطأ أثناء حفظ الملاحظات');
      console.error(e);
    }
  };
}

function showSavedToast() {
  const t = document.createElement('div');
  t.textContent = '✓ تم الحفظ';
  t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--green-dark);color:#fff;padding:10px 20px;border-radius:30px;font-size:13px;z-index:9999';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2000);
}

// ── Render Sessions ───────────────────────────
// وسم تأخير المادة (لو اتسجل لها تأخير)
function subjLateTag(s, k) {
  const m = Number(s.subjectLate?.[k] || 0);
  return m > 0 ? ` <small style="color:#a3552a;font-weight:400">⏱ ${m} د</small>` : '';
}

function renderSessions(sessions) {
  const list = document.getElementById('attendanceList');
  if (!sessions.length) {
    list.innerHTML = '<div class="stu-empty"><i class="ti ti-calendar-off"></i><span>لا توجد جلسات مسجلة بعد</span></div>';
    return;
  }
  list.innerHTML = sessions.map(s => {
    const subjects = s.subjects || {};
    const keys     = Object.keys(subjects);
    const present  = keys.filter(k => subjects[k] === 'present').length;
    const subjRows = keys.map(k => {
      const v = subjects[k];
      const chip = v === 'present' ? 'present' : v === 'absent' ? 'absent' : v === 'excused' ? 'excused' : 'empty';
      const label = v === 'present' ? 'حاضرة' : v === 'absent' ? 'غائبة' : v === 'excused' ? 'معتذرة' : '—';
      if (_isAdmin) {
        return `<div class="subj-row">
        <span class="subj-name">${k}${subjLateTag(s, k)}</span>
        <select class="att-chip ${chip}" data-session="${s.id}" data-subject="${k}"
          onclick="event.stopPropagation()" onchange="event.stopPropagation();updateAttendanceStatus(this)"
          style="border:none;border-radius:20px;padding:3px 10px;font-family:inherit;font-size:12px;cursor:pointer">
          <option value="present" ${v === 'present' ? 'selected' : ''}>حاضرة</option>
          <option value="absent" ${v === 'absent' ? 'selected' : ''}>غائبة</option>
          <option value="excused" ${v === 'excused' ? 'selected' : ''}>معتذرة</option>
        </select>
      </div>`;
      }
      return `<div class="subj-row">
        <span class="subj-name">${k}${subjLateTag(s, k)}</span>
        <span class="att-chip ${chip}">${label}</span>
      </div>`;
    }).join('');

    const dayHtml = _isAdmin
      ? `<input type="text" class="session-day-edit" value="${(s.day || '').replace(/"/g, '&quot;')}"
          data-session="${s.id}" placeholder="اسم اليوم"
          onclick="event.stopPropagation()" onchange="event.stopPropagation();updateSessionDay(this)"
          style="border:1px solid var(--border,#e3d7c3);border-radius:6px;padding:2px 8px;font-family:inherit;font-size:13px;font-weight:700;color:inherit;width:90px;background:#fff">`
      : (s.day || '');

    return `<div class="session-card">
      <div class="session-head" onclick="toggleSession('${s.id}')">
        <div>
          <div class="session-day-date">${dayHtml} — ${formatDate(s.date)}</div>
          <div class="session-summary">${present}/${keys.length} مواد حاضرة
            ${_isAdmin
              ? ` · ⏱ <input type="number" min="0" class="session-late-edit" value="${Number(s.lateMinutes || 0)}"
                  data-session="${s.id}" onclick="event.stopPropagation()"
                  onchange="event.stopPropagation();updateSessionLateMinutes(this)"
                  style="width:50px;border:1px solid var(--border,#e3d7c3);border-radius:6px;padding:1px 4px;font-family:inherit;font-size:12px;text-align:center;background:#fff">
                  دقيقة تأخير`
              : (s.lateMinutes ? ` · ⏱ تأخير ${s.lateMinutes} دقيقة` : '')}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          ${_isAdmin ? `<button onclick="event.stopPropagation();deleteSession('${s.id}')"
            style="background:none;border:none;cursor:pointer;color:#c0392b;font-size:15px;padding:4px;border-radius:6px;"
            title="حذف الجلسة">
            <i class="ti ti-trash"></i>
          </button>` : ''}
          <i class="ti ti-chevron-down session-arrow" id="arr_${s.id}"></i>
        </div>
      </div>
      <div class="session-body" id="subj_${s.id}">${subjRows || '<div class="stu-empty" style="padding:12px"><span>لا توجد مواد</span></div>'}</div>
    </div>`;
  }).join('');
}

window.toggleSession = id => {
  document.getElementById(`subj_${id}`)?.classList.toggle('open');
  const arr = document.getElementById(`arr_${id}`);
  if (arr) arr.style.transform = arr.style.transform === 'rotate(180deg)' ? '' : 'rotate(180deg)';
};

window.updateAttendanceStatus = async (selectEl) => {
  const sessionId = selectEl.dataset.session;
  const subject   = selectEl.dataset.subject;
  const newVal    = selectEl.value;
  try {
    const studentId = new URLSearchParams(location.search).get('id');
    await updateDoc(doc(db, 'students', studentId, 'sessions', sessionId), {
      [`subjects.${subject}`]: newVal,
    });
    selectEl.className = `att-chip ${newVal === 'present' ? 'present' : newVal === 'absent' ? 'absent' : 'excused'}`;
    showSavedToast();
  } catch (e) {
    alert('حدث خطأ أثناء تعديل الحضور');
    console.error(e);
  }
};

window.updateSessionDay = async (inputEl) => {
  const sessionId = inputEl.dataset.session;
  const newVal    = inputEl.value.trim();
  try {
    const studentId = new URLSearchParams(location.search).get('id');
    await updateDoc(doc(db, 'students', studentId, 'sessions', sessionId), {
      day: newVal,
    });
    showSavedToast();
  } catch (e) {
    alert('حدث خطأ أثناء تعديل اسم اليوم');
    console.error(e);
  }
};

window.updateSessionLateMinutes = async (inputEl) => {
  const sessionId = inputEl.dataset.session;
  let newVal = parseInt(inputEl.value, 10);
  if (isNaN(newVal) || newVal < 0) newVal = 0;
  inputEl.value = newVal;
  try {
    const studentId = new URLSearchParams(location.search).get('id');
    await updateDoc(doc(db, 'students', studentId, 'sessions', sessionId), {
      lateMinutes: newVal,
    });
    showSavedToast();
  } catch (e) {
    alert('حدث خطأ أثناء تعديل دقائق التأخير');
    console.error(e);
  }
};

window.deleteSession = async (sessionId) => {
  if (!confirm('هل أنتِ متأكدة من حذف هذه الجلسة؟')) return;
  try {
    const studentId = new URLSearchParams(location.search).get('id');
    await deleteDoc(doc(db, 'students', studentId, 'sessions', sessionId));
  } catch(e) {
    alert('حدث خطأ أثناء الحذف');
    console.error(e);
  }
};

// ── Render Grades ─────────────────────────────
function renderGrades(grades) {
  const list = document.getElementById('gradesList');
  if (!grades.length) {
    list.innerHTML = '<div class="stu-empty"><i class="ti ti-school-off"></i><span>لا توجد درجات مسجلة</span></div>';
    return;
  }

  // درجة المشاركة اللي المعلمة بتسجلها بنفس آلية الدرجات العادية —
  // بتظهر تلقائيًا للأدمن بس (مش للطالبة)، وطول ما مش متطفّية (active !== false)،
  // من غير ما تدخل في حساب "الإجمالي" الظاهر فوق كل مادة هنا (زي ما هو من قبل)
  const isTeacherGrade = g => g.label === 'المشاركة';
  const visibleGrades = grades.filter(g => !isTeacherGrade(g));
  const participationGrades = grades.filter(g => isTeacherGrade(g) && g.active !== false);

  if (!visibleGrades.length && !_isAdmin) {
    list.innerHTML = '<div class="stu-empty"><i class="ti ti-school-off"></i><span>لا توجد درجات مسجلة</span></div>';
    return;
  }

  // تجميع الدرجات حسب المادة — كل مادة في قسم لوحده
  const groups = {};
  const order = []; // نحافظ على ترتيب ظهور أول مادة زي ما جاءت في البيانات
  visibleGrades.forEach(g => {
    const subj = g.subject || 'أخرى';
    if (!groups[subj]) { groups[subj] = []; order.push(subj); }
    groups[subj].push(g);
  });
  // لو مادة عندها بس درجة مشاركة/نهائية (اتفلترت فوق) بس مفيهاش درجات
  // عادية، لازم برضه تظهر كقسم فاضي عشان زرار الجلب يبان للأدمن
  if (_isAdmin) {
    [...new Set(grades.map(g => g.subject).filter(Boolean))].forEach(subj => {
      if (!groups[subj]) { groups[subj] = []; order.push(subj); }
    });
  }

  // إجمالي عام بالنقط الحقيقية (زي حساب متوسط الدرجات فوق بالظبط) — يتحط كسطر فوق قائمة المواد
  const overallBase = grades.filter(g => g.active !== false && (g.addType || 'subjectTotal') === 'subjectTotal' && g.total > 0);
  const overallBonusScore = grades
    .filter(g => g.active !== false && (g.addType === 'subjectBonus' || g.addType === 'overallBonus'))
    .reduce((s, g) => s + Number(g.score || 0), 0);
  const _ded             = totalDeduction(_sessions, _studentId, _penaltyRules);
  const totalLateMinutes = _ded.lateMinutes;
  const lateDeduction    = Math.round(_ded.total * 10) / 10;
  const overallEarned = Math.round((overallBase.reduce((s, g) => s + Number(g.score || 0), 0) + overallBonusScore - lateDeduction) * 10) / 10;
  const overallMax     = overallBase.reduce((s, g) => s + Number(g.total || 0), 0);
  const overallHeaderHtml = overallMax > 0
    ? `<div style="text-align:center;font-size:15px;font-weight:700;color:var(--green-dark);padding:10px;margin-bottom:12px;background:#fff;border-radius:10px;border:1px solid var(--border)">
        الإجمالي: ${overallEarned}/${overallMax}
        ${lateDeduction ? `<div style="font-size:11px;font-weight:400;color:#c0392b;margin-top:4px">(بعد خصم ${lateDeduction} درجة ${_ded.absence ? 'تأخير وغياب' : 'تأخير'} — ${totalLateMinutes} دقيقة)</div>` : ''}
      </div>`
    : '';

  list.innerHTML = overallHeaderHtml + order.map(subj => {
    const subjGrades = groups[subj];
    const valid = subjGrades.filter(g => g.total > 0);
    const subjAvg = valid.length
      ? Math.round(valid.reduce((s, g) => s + g.score/g.total*100, 0) / valid.length)
      : null;
    const totalScore = valid.reduce((s, g) => s + Number(g.score || 0), 0);
    const totalMax    = valid.reduce((s, g) => s + Number(g.total || 0), 0);

    const cardsHtml = subjGrades.map(g => {
      const hasTotal = g.total !== undefined && g.total !== null && g.total !== '';
      const pct   = hasTotal ? Math.round(g.score / g.total * 100) : null;
      const cls   = pct === null ? '' : pct >= 75 ? 'high' : pct >= 50 ? 'mid' : 'low';
      const pctEl = pct !== null ? `<span class="grade-pct ${cls}">${pct}%</span>` : '';
      const scoreEl = hasTotal
        ? `<span class="grade-num">${g.score}</span><span class="grade-total">/ ${g.total}</span>`
        : `<span class="grade-num">+${g.score}</span>`; // بونص من غير سقف — بيتضاف زي ما هو
      return `<div class="grade-card">
        <div class="grade-label-wrap">
          <div class="grade-label-text">${g.label || 'اختبار'}</div>
        </div>
        <div class="grade-score-wrap">
          ${pctEl}
          ${scoreEl}
          ${_isAdmin ? `<button onclick="deleteGrade('${_studentId}','${g.id}')" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:15px;padding:0 4px;opacity:0.7" title="حذف"><i class="ti ti-trash"></i></button>` : ''}
        </div>
      </div>`;
    }).join('');

    const partGrade = participationGrades.find(g => g.subject === subj);
    const partCardHtml = (_isAdmin && partGrade) ? `<div class="grade-card" style="border-color:var(--gold,#c9a227)">
        <div class="grade-label-wrap">
          <div class="grade-label-text">${partGrade.label} <span style="font-size:10px;color:var(--text-mid);font-weight:400">(من المعلمة)</span></div>
        </div>
        <div class="grade-score-wrap">
          <span class="grade-num">${partGrade.score}</span>
          <button onclick="deleteGrade('${_studentId}','${partGrade.id}')" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:15px;padding:0 4px;opacity:0.7" title="حذف"><i class="ti ti-trash"></i></button>
        </div>
      </div>` : '';

    return `
      <div class="grade-subject-group" style="margin-bottom:16px">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 4px;border-bottom:2px solid var(--gold,#c9a227);margin-bottom:8px">
          <span style="font-size:14px;font-weight:700;color:var(--green-dark)">${subj}</span>
          <div style="display:flex;align-items:center;gap:8px">
            ${totalMax > 0 ? `<span style="font-size:12px;color:var(--text-mid);font-weight:600">الإجمالي: ${totalScore}/${totalMax}</span>` : ''}
            ${subjAvg !== null ? `<span class="grade-pct ${subjAvg>=75?'high':subjAvg>=50?'mid':'low'}" style="font-size:12px">${subjAvg}%</span>` : ''}
          </div>
        </div>
        ${cardsHtml}
        ${partCardHtml}
      </div>`;
  }).join('');
}
function renderCerts(items) {
  const list = document.getElementById('certsList');
  if (!items.length) {
    list.innerHTML = '<div class="stu-empty"><i class="ti ti-certificate-off"></i><span>لا توجد شهادات مسجلة بعد</span></div>';
    return;
  }
  list.innerHTML = items.map(c => {
    const noteIsLink = c.note && /^https?:\/\//i.test(c.note.trim());
    return `<div class="grade-card">
      <div class="grade-label-wrap">
        <div class="grade-label-text"><i class="ti ti-certificate"></i> ${c.title || 'شهادة'}</div>
        ${c.date ? `<span class="grade-subject-tag">${formatDate(c.date)}</span>` : ''}
        ${c.note ? (noteIsLink
          ? `<div style="margin-top:4px"><a href="${c.note.trim()}" target="_blank" rel="noopener" style="font-size:12px;color:#1a5fb4;text-decoration:underline">${c.note.trim()}</a></div>`
          : `<div style="font-size:12px;color:var(--text-mid);margin-top:4px">${c.note}</div>`) : ''}
        ${c.fileUrl ? `<div style="display:flex;gap:12px;margin-top:5px">
          <a href="${c.fileUrl}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#1e8449;text-decoration:none;font-weight:600"><i class="ti ti-paperclip"></i> عرض الشهادة</a>
          <a href="${forceDownloadUrl(c.fileUrl)}" download style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#1a5fb4;text-decoration:none;font-weight:600"><i class="ti ti-download"></i> تحميل</a>
        </div>` : ''}
      </div>
      <div class="grade-score-wrap">
        ${_isAdmin ? `<button onclick="deleteCert('${_studentId}','${c.id}')" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:15px;padding:0 4px;opacity:0.7" title="حذف"><i class="ti ti-trash"></i></button>` : ''}
      </div>
    </div>`;
  }).join('');
}

// ── Render Awards / إجازات علمية ───────────────
function renderAwards(items) {
  const list = document.getElementById('awardsList');
  if (!items.length) {
    list.innerHTML = '<div class="stu-empty"><i class="ti ti-award-off"></i><span>لا توجد إجازات مسجلة بعد</span></div>';
    return;
  }
  list.innerHTML = items.map(a => {
    const noteIsLink = a.note && /^https?:\/\//i.test(a.note.trim());
    return `<div class="grade-card">
      <div class="grade-label-wrap">
        <div class="grade-label-text"><i class="ti ti-award"></i> ${a.title || 'إجازة'}</div>
        ${a.date ? `<span class="grade-subject-tag">${formatDate(a.date)}</span>` : ''}
        ${a.note ? (noteIsLink
          ? `<div style="margin-top:4px"><a href="${a.note.trim()}" target="_blank" rel="noopener" style="font-size:12px;color:#1a5fb4;text-decoration:underline">${a.note.trim()}</a></div>`
          : `<div style="font-size:12px;color:var(--text-mid);margin-top:4px">${a.note}</div>`) : ''}
        ${a.fileUrl ? `<div style="display:flex;gap:12px;margin-top:5px">
          <a href="${a.fileUrl}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#1e8449;text-decoration:none;font-weight:600"><i class="ti ti-paperclip"></i> عرض الإجازة</a>
          <a href="${forceDownloadUrl(a.fileUrl)}" download style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#1a5fb4;text-decoration:none;font-weight:600"><i class="ti ti-download"></i> تحميل</a>
        </div>` : ''}
      </div>
      <div class="grade-score-wrap">
        ${_isAdmin ? `<button onclick="deleteAward('${_studentId}','${a.id}')" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:15px;padding:0 4px;opacity:0.7" title="حذف"><i class="ti ti-trash"></i></button>` : ''}
      </div>
    </div>`;
  }).join('');
}

window.deleteCert = async (studentId, certId) => {
  if (!confirm('هل أنتِ متأكدة من حذف هذه الشهادة؟')) return;
  try {
    await deleteDoc(doc(db, 'students', studentId, 'certificates', certId));
  } catch (e) {
    alert('حدث خطأ أثناء الحذف');
    console.error(e);
  }
};

window.deleteAward = async (studentId, awardId) => {
  if (!confirm('هل أنتِ متأكدة من حذف هذه الإجازة؟')) return;
  try {
    await deleteDoc(doc(db, 'students', studentId, 'awards', awardId));
  } catch (e) {
    alert('حدث خطأ أثناء الحذف');
    console.error(e);
  }
};

// ── Stats ─────────────────────────────────────
// أول 3 اعتذارات بس (إجمالي على كل المواد مع بعض) بتفضل اعتذار مايتحسبش ضد النسبة،
// من الاعتذار الرابع فما فوق (بترتيب التاريخ) بيتحول لغياب فعلي في حساب النسبة
function updateStats(sessions) {
  const entries = [];
  [...sessions]
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .forEach(s => Object.values(s.subjects || {}).forEach(v => entries.push(v)));

  let excusedSeen = 0, present = 0, absent = 0, total = 0;
  entries.forEach(v => {
    const effective = v === 'excused' ? (++excusedSeen <= 3 ? 'excused' : 'absent') : v;
    if (effective === 'present') { present++; total++; }
    else if (effective === 'absent') { absent++; total++; }
  });

  const totalLate = sessions.reduce((acc, s) => acc + Number(s.lateMinutes || 0), 0);

  document.getElementById('statPresent').textContent = present;
  document.getElementById('statAbsent').textContent  = absent;
  document.getElementById('statPct').textContent     = total ? Math.round(present/total*100) + '%' : '—';
  const lateEl = document.getElementById('statLate');
  if (lateEl) lateEl.textContent = totalLate;
  const lateHoursEl = document.getElementById('statLateHours');
  if (lateHoursEl) {
    const h = Math.floor(totalLate / 60), m = totalLate % 60;
    lateHoursEl.textContent = totalLate ? `(${h} ساعة و${m} دقيقة)` : '';
  }
}

// متوسط الدرجات الظاهر فوق الصفحة — مطابق لمنطق صفحة الإدارة:
// البونص (زي المشاركة أو اختبارات الإثرائيات) بيتضاف للإجمالي المكتسب، من غير ما يزوّد الأقصى الممكن
// وخصم التأخير (0.2 درجة لكل ساعة) بيتنزل من المكتسب برضه
function updateGradeAvg(grades) {
  const base = grades.filter(g => g.active !== false && (g.addType || 'subjectTotal') === 'subjectTotal' && g.total > 0);
  if (!base.length) { document.getElementById('statGrade').textContent = '—'; return; }

  const bonusScore = grades
    .filter(g => g.active !== false && (g.addType === 'subjectBonus' || g.addType === 'overallBonus'))
    .reduce((s, g) => s + Number(g.score || 0), 0);
  const lateDeduction = totalDeduction(_sessions, _studentId, _penaltyRules).total;

  const earned = base.reduce((s, g) => s + Number(g.score || 0), 0) + bonusScore - lateDeduction;
  const max    = base.reduce((s, g) => s + Number(g.total || 0), 0);

  document.getElementById('statGrade').textContent = max > 0 ? Math.round(earned / max * 100) + '%' : '—';
}

// ── Delete Account ────────────────────────────
function setupDeleteAccount(user) {
  const btn = document.getElementById('deleteAccBtn');
  if (!btn) return;
  btn.onclick = () => document.getElementById('delModal').classList.add('open');
  document.getElementById('delCancelBtn').onclick = () => {
    document.getElementById('delModal').classList.remove('open');
    document.getElementById('delError').textContent = '';
    document.getElementById('delPassInput').value = '';
  };
  document.getElementById('delConfirmBtn').onclick = async () => {
    const pass = document.getElementById('delPassInput').value;
    const errEl = document.getElementById('delError');
    if (!pass) { errEl.textContent = 'أدخلي كلمة المرور'; return; }
    try {
      const cred = EmailAuthProvider.credential(user.email, pass);
      await reauthenticateWithCredential(user, cred);
      await deleteUser(user);
      window.location.href = '../html/login.html';
    } catch(e) {
      errEl.textContent = e.code === 'auth/wrong-password' ? 'كلمة المرور غير صحيحة' : 'حدث خطأ، حاولي مرة أخرى';
    }
  };
}

// ── Helpers ───────────────────────────────────
function formatDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  return `${parseInt(day)} ${months[parseInt(m)-1]} ${y}`;
}

function formatDayDate(day, month) {
  if (!day) return null;
  const months = ['محرم','صفر','ربيع الأول','ربيع الثاني','جمادى الأولى','جمادى الثانية','رجب','شعبان','رمضان','شوال','ذو القعدة','ذو الحجة'];
  return `${day}${month ? ' — ' + (months[month-1] || '') : ''}`;
}

function formatTime(hour, ampm) {
  if (!hour) return null;
  return `${hour}:00 ${ampm === 'am' ? 'صباحاً' : ampm === 'pm' ? 'مساءً' : ''}`;
}


// ── Delete درجة (أدمن only) ────────────────────────────────────
window.deleteGrade = async (studentId, gradeId) => {
  if (!confirm('حذف هذه الدرجة؟')) return;
  try {
    await deleteDoc(doc(db, 'students', studentId, 'grades', gradeId));
    showSavedToast();
  } catch(e) {
    alert('خطأ: ' + e.message);
  }
};
