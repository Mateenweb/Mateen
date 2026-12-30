
import { roleKeysOf } from "./news-audience.js";
import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, addDoc, deleteDoc, doc,
         onSnapshot, query, orderBy, where, getDoc, setDoc, updateDoc, getDocs, serverTimestamp,
         collectionGroup, deleteField }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { exportWord, exportPdf, exportAttendanceWord, exportAttendancePdf, exportAttendanceExcel } from "./export.js";
import { fullDeleteUser } from "./delete-account.js";
import { loadSubjectsFor } from "./subjects.js";
import { uploadToCloudinary } from "./cloud-upload.js";
import { mountMultiCert } from "./cert-multi.js";
import { effectiveRole, mountTestModeSwitcher } from "./test-mode.js";
import { loadAttendanceSchedule, saveAttendanceSchedule, applyScheduleTo, saveAttendanceSession } from "./attendance-schedule.js";
import { resolveLevel, mountRecordLevelBar } from "./student-level.js";
mountRecordLevelBar();
import { openScheduleEditor } from "./schedule-editor.js";
import { enhanceDateInput } from "./dual-date-picker.js";
import { loadPenaltyRules } from "./penalty-store.js";
import { totalDeduction } from "./penalty-calc.js";
import { openPenaltyRules as openPenaltyRulesDialog } from "./penalty-ui.js";

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);
let allMats = [];

// بتحوّل رابط Cloudinary لصيغة تجبر المتصفح ينزّل الملف بدل ما يفتحه في تاب
function forceDownloadUrl(url) {
  if (!url) return url;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/') && !url.includes('fl_attachment')) {
    return url.replace('/upload/', '/upload/fl_attachment/');
  }
  return url;
}
let currentUserRole = null;
let currentViewerEmail = '';
let _baAllSubjects = []; // كل المواد — تستخدم كـ fallback لو اليوم مش موجود في الجدول
// جدول مواد كل يوم — نفس الجدول المستخدم في مودال الطالبة (student.js) بالضبط
const BA_DAY_SUBJECTS = {
  'الأحد':    ['الفقه', 'التفسير', 'مقرأة متين'],
  'الاثنين':  ['التفسير', 'الفقه', 'مقرأة متين'],
  'الثلاثاء': ['العقيدة', 'الحديث', 'مقرأة متين'],
  'الأربعاء': ['الفقه', 'الحديث', 'مقرأة متين'],
  'الخميس':   ['التفسير', 'العقيدة', 'مقرأة متين'],
};
// بتوحّد اختلافات كتابة الهمزة على الألف، والتشكيل، والرموز الخفية (RTL marks/BOM)،
// وعلامات الترقيم والمسافات الزايدة، عشان اسم اليوم لو اتكتب بأي شكل قريب يفضل يتطابق صح مع جدول المواد
function normalizeDayKey(day) {
  return (day || '')
    .replace(/[\u200B-\u200F\uFEFF\u061C]/g, '')   // رموز خفية (RTL/LTR marks, BOM)
    .replace(/[\u064B-\u065F\u0670]/g, '')          // كل علامات التشكيل العربية
    .replace(/[أإآٱ]/g, 'ا')                        // توحيد أشكال الألف
    .replace(/[ىي]/g, 'ي')                          // توحيد الياء
    .replace(/ة/g, 'ه')                             // توحيد التاء المربوطة
    .replace(/[\s\u00A0.:،,\-–—_]+/g, '')           // مسافات وعلامات ترقيم شائعة
    .trim();
}
const BA_DAY_SUBJECTS_LOOKUP = {};
Object.keys(BA_DAY_SUBJECTS).forEach(k => { BA_DAY_SUBJECTS_LOOKUP[normalizeDayKey(k)] = BA_DAY_SUBJECTS[k]; });
let _baAttSubjects = null; // المواد المتاحة في الحضور (حسب إعداد inAttendance لكل مادة)
// بتستبدل جدول الأيام (اللي الإدارة بتعدّله من الشاشة) في نفس الكائنات اللي باقي الكود بيقرا منها
function applyBASchedule(days) {
  Object.keys(BA_DAY_SUBJECTS_LOOKUP).forEach(k => delete BA_DAY_SUBJECTS_LOOKUP[k]);
  applyScheduleTo(BA_DAY_SUBJECTS, days);
  Object.keys(BA_DAY_SUBJECTS).forEach(k => { BA_DAY_SUBJECTS_LOOKUP[normalizeDayKey(k)] = BA_DAY_SUBJECTS[k]; });
}
// المواد المجدولة لليوم فقط (من غير fallback)
function baScheduledForDay(day) { return BA_DAY_SUBJECTS_LOOKUP[normalizeDayKey(day)] || []; }
// كل المواد المتاحة للحضور
function baAllAttSubjects() { return (_baAttSubjects && _baAttSubjects.length) ? _baAttSubjects : _baAllSubjects; }
// كل المواد، والمجدولة لليوم أولاً
function baOrderedSubjects() {
  const sched = baScheduledForDay(document.getElementById('baDay')?.value || '');
  return [...new Set([...sched, ...baAllAttSubjects()])];
}
function getDaySubjects(day) {
  return BA_DAY_SUBJECTS_LOOKUP[normalizeDayKey(day)] || BA_DAY_SUBJECTS[day] || _baAllSubjects;
}
// بترجع أقرب اسم يوم رسمي معروف لأي تهجئة أو صياغة قريبة (مطابقة تامة أولاً، وإلا مطابقة جزئية/احتواء)
function canonicalDayName(day) {
  const norm = normalizeDayKey(day);
  if (!norm) return day;
  const known = (typeof ATT_MSG_DAY_NAMES !== 'undefined' ? ATT_MSG_DAY_NAMES : Object.keys(BA_DAY_SUBJECTS));
  let match = known.find(d => normalizeDayKey(d) === norm);
  if (!match) match = known.find(d => norm.includes(normalizeDayKey(d)) || normalizeDayKey(d).includes(norm));
  return match || day;
}
function baSubjectsForCurrentDay() {
  const day = document.getElementById('baDay')?.value || '';
  return getDaySubjects(day);
}

// ── AUTH GUARD ────────────────────────────────────────
onAuthStateChanged(auth, async user => {
  if (!user) { window.location.href = '../html/login.html'; return; }
  const snap = await getDoc(doc(db, 'users', user.uid));
  const userData = snap.exists() ? snap.data() : {};
  const role = effectiveRole(userData, user.email) || 'student';
  currentUserRole = role;
  currentViewerEmail = (user.email || '').toLowerCase();
  if (role !== 'admin') {
    window.location.href = '../html/home.html'; return;
  }
  mountTestModeSwitcher(userData, user.email);
  loadAttendanceSchedule(db).then(d => { if (d && Object.keys(d).length) applyBASchedule(d); });
  document.getElementById('navUserName').textContent  = user.displayName || 'الإدارة';
  document.getElementById('authGate').style.display   = 'none';
  document.getElementById('mainContent').classList.remove('main-content-hidden');

  if (role === 'admin' || role === 'supervisor') {
    document.getElementById('pendingSection').style.display = 'block';
    loadPendingAccounts();
    loadAllUsers();
    document.getElementById('allUsersSection').style.display = 'block';
    document.getElementById('deletionRequestsSection').style.display = 'block';
    loadDeletionRequests();
  }
  if (role !== 'admin') {
    document.getElementById('studentsSection').style.display = 'none';
  }
  // الأدمن لا يشوف قسم فحص الموقع
  const testerEl = document.getElementById('siteTesterSection');
  if (testerEl) testerEl.style.display = 'none';
  loadMats();
  loadSubjectOptions();
  // loadTeachers تتشتغل بس لما تاب المعلمات يتفتح
});


// ── عرض الأرشيف ────────────────────────────────────────
window.showArchive = async () => {
  const snap = await getDocs(query(
    collection(db, 'students'),
    where('archived', '==', true),
    orderBy('archivedAt', 'desc')
  ));

  if (snap.empty) {
    alert('لا توجد طالبات في الأرشيف');
    return;
  }

  const rows = snap.docs.map(d => {
    const s = { id: d.id, ...d.data() };
    const arDate = s.archivedAt ? new Date(s.archivedAt.seconds*1000).toLocaleDateString('ar-EG') : '—';
    return `<tr>
      <td style="font-weight:600">${esc(s.name||'—')}</td>
      <td style="font-size:12px;color:var(--text-mid)">${arDate}</td>
      <td>
        <button onclick="restoreStudent('${s.id}')"
          style="background:var(--green-dark);color:#e8c96a;border:none;border-radius:6px;padding:5px 12px;font-family:inherit;cursor:pointer;font-size:12px">
          <i class="ti ti-restore"></i> استعادة
        </button>
        <button onclick="stuDeletePermanent('${s.id}')"
          style="background:#fff0f0;color:#c0392b;border:1px solid #f5c6c6;border-radius:6px;padding:5px 12px;font-family:inherit;cursor:pointer;font-size:12px;margin-right:6px">
          <i class="ti ti-trash"></i> حذف نهائي
        </button>
      </td>
    </tr>`;
  }).join('');

  const archiveModal = document.getElementById('archiveModal');
  document.getElementById('archiveBody').innerHTML = rows;
  archiveModal.style.display = 'flex';
};

window.restoreStudent = async id => {
  await updateDoc(doc(db, 'students', id), { archived: false, archivedAt: null });
  showToast('✅ تمت استعادة الطالبة');
  document.getElementById('archiveModal').style.display = 'none';
};

window.closeArchiveModal = () => {
  document.getElementById('archiveModal').style.display = 'none';
};
window.doLogout = () => signOut(auth).then(() => window.location.href = '../html/login.html');

// ── مصدر محتوى المادة: رابط أو رفع ملف مباشر ──────────────────
let _matUploadedUrl = null;
let _matSourceMode = 'link';

window.setMatSourceMode = (mode) => {
  _matSourceMode = mode;
  const urlWrap    = document.getElementById('fUrlFieldWrap');
  const uploadWrap = document.getElementById('fFileUploadWrap');
  const linkBtn    = document.getElementById('fSourceModeLinkBtn');
  const uploadBtn  = document.getElementById('fSourceModeUploadBtn');
  const isUpload = mode === 'upload';

  if (urlWrap)    urlWrap.style.display    = isUpload ? 'none' : 'block';
  if (uploadWrap) uploadWrap.style.display = isUpload ? 'block' : 'none';
  if (linkBtn)    linkBtn.classList.toggle('active', !isUpload);
  if (uploadBtn)  uploadBtn.classList.toggle('active', isUpload);
  if (!isUpload) _matUploadedUrl = null;
};

window.handleMatFileUpload = async (input) => {
  const file = input.files[0];
  if (!file) return;
  const progressWrap = document.getElementById('fFileUploadProgress');
  const progressBar  = document.getElementById('fFileProgressBar');
  const doneMsg      = document.getElementById('fFileUploadDone');
  const uploadBox     = document.getElementById('fFileUploadBox');

  progressWrap.style.display = 'block';
  doneMsg.style.display = 'none';
  uploadBox.style.display = 'none';
  progressBar.style.width = '0%';

  try {
    let pct = 0;
    const tick = setInterval(() => {
      pct = Math.min(pct + 8, 90);
      progressBar.style.width = pct + '%';
    }, 200);

    const url = await uploadToCloudinary(file);
    clearInterval(tick);
    progressBar.style.width = '100%';

    _matUploadedUrl = url;
    progressWrap.style.display = 'none';
    doneMsg.style.display = 'block';
    doneMsg.textContent = '✅ تم الرفع — ' + file.name;
  } catch (e) {
    progressWrap.style.display = 'none';
    uploadBox.style.display = 'block';
    alert('فشل رفع الملف: ' + e.message);
  }
};

// ── ADD ───────────────────────────────────────────────
window.doAdd = async () => {
  hideErr();
  const isUpload = _matSourceMode === 'upload';
  const url    = isUpload ? (_matUploadedUrl || '') : document.getElementById('fUrl').value.trim();
  const course = document.getElementById('fCourse').value;
  const title  = document.getElementById('fTitle').value.trim();
  if (!url)    { showErr(isUpload ? 'يرجى رفع الملف أولاً' : 'يرجى إدخال رابط الملف'); return; }
  if (!isUpload && !url.startsWith('http')) { showErr('الرابط يجب أن يبدأ بـ https://'); return; }
  if (!course) { showErr('يرجى اختيار المادة'); return; }
  if (!title)  { showErr('يرجى إدخال عنوان المادة'); return; }

  const btn = document.getElementById('addBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader spin"></i> جارٍ الحفظ...';

  try {
    await addDoc(collection(db, 'materials'), {
      url, course, title,
      type:     document.getElementById('fType').value,
      notes:    document.getElementById('fNotes').value.trim(),
      linkType: detectType(url),
      audience: 'all',
      addedAt:  Date.now(),
      addedBy:  auth.currentUser.email,
    });
    showToast('✓ تمت إضافة المادة بنجاح');
    ['fUrl','fTitle','fNotes'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('fCourse').value = '';
    _matUploadedUrl = null;
    setMatSourceMode('link');
    document.getElementById('fFileUploadDone').style.display = 'none';
    document.getElementById('fFileUploadBox').style.display = 'block';
    document.getElementById('fContentFileInput').value = '';
  } catch(e) { showErr('خطأ: ' + e.message); }

  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-circle-plus"></i> إضافة المادة';
};

// ── LOAD ──────────────────────────────────────────────
// تتنادى لما تاب المعلمات يتفتح (مرة واحدة بس)
let _teachersLoaded = false;
window.loadTeachersTab = function() {
  if (_teachersLoaded) return;
  _teachersLoaded = true;
  loadTeachers();
};

function loadTeachers() {
  const SUBJECT_AR = {
    tafseer: 'التفسير', fiqh: 'الفقه', aqeedah: 'العقيدة',
    hadith: 'الحديث', hadeeth: 'الحديث', quran: 'مقرأة متين',
    quran1: 'مقرأة متين (١)', quran2: 'مقرأة متين (٢)'
  };
  const SUBJECT_PAGE = {
    tafseer: 'teacher-tafseer.html', fiqh: 'teacher-fiqh.html',
    aqeedah: 'teacher-aqeedah.html', hadith: 'teacher-hadeeth.html',
    hadeeth: 'teacher-hadeeth.html', quran: 'teacher-quran1.html',
    quran1: 'teacher-quran1.html', quran2: 'teacher-quran2.html'
  };

  getDocs(query(collection(db, 'users'), where('role', '==', 'teacher'))).then(snap => {
    const grid = document.getElementById('teachersList');
    if (!grid) return;
    if (snap.empty) { grid.innerHTML = '<div style="color:var(--text-mid);font-size:13px;text-align:center;padding:20px;grid-column:1/-1">لا توجد معلمات مسجلات</div>'; return; }

    grid.innerHTML = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'))
      .map(t => {
      const subjectAr = SUBJECT_AR[t.subject] || t.subject || '—';
      const page = SUBJECT_PAGE[t.subject];
      return `
        <div style="background:var(--white);border:1px solid var(--border);border-radius:12px;padding:16px;display:flex;align-items:center;gap:12px;">
          <div style="width:44px;height:44px;border-radius:50%;background:var(--green-dark);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">📚</div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:14px;font-weight:700;color:var(--text-dark);margin-bottom:2px">${t.name || '—'}</div>
            <div style="font-size:12px;color:var(--text-mid);margin-bottom:4px">${t.email || ''}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span style="font-size:11px;background:rgba(45,110,69,0.1);color:var(--green-dark);border-radius:20px;padding:2px 10px;border:1px solid rgba(45,110,69,0.2)">${subjectAr}</span>
              <span style="font-size:11px;background:${t.status==='active'?'rgba(39,174,96,0.1)':'rgba(230,126,34,0.1)'};color:${t.status==='active'?'#1e8449':'#a04000'};border-radius:20px;padding:2px 10px;">${t.status==='active'?'نشطة':'موقوفة'}</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
            ${page ? `<a href="${page}" style="color:var(--green-dark);font-size:20px;" title="صفحة المعلمة"><i class="ti ti-external-link"></i></a>` : ''}
            <a href="messages.html?uid=${t.id}" style="color:var(--gold);font-size:20px;" title="رسائلها"><i class="ti ti-message-circle"></i></a>
          </div>
        </div>`;
    }).join('');
  }).catch(e => console.error('loadTeachers:', e));
}

// ── تحميل المواد من Firestore وملء كل الـ selects ──────────────────
const DEFAULT_SUBJECTS = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];

async function loadSubjectOptions() {
  try {
    // ملحوظة: courses.html بيحفظ تاريخ الإضافة في addedAt، مش createdAt — orderBy('createdAt')
    // كان بيستبعد أي مادة اتضافت من هناك بالكامل. بنجيب الكل من غير استبعاد ونرتب يدويًا.
    let snap = await getDocs(collection(db, 'subjects'));

    // لو الـ collection فاضية تمامًا — seed المواد الافتراضية
    if (snap.empty) {
      for (const name of DEFAULT_SUBJECTS) {
        await addDoc(collection(db, 'subjects'), { name, createdAt: serverTimestamp() });
      }
      snap = await getDocs(collection(db, 'subjects'));
    }

    const toMillis = v => v?.toMillis?.() ?? 0;
    const subjects = snap.docs
      .map(d => d.data())
      .sort((a, b) => (toMillis(a.addedAt) || toMillis(a.createdAt)) - (toMillis(b.addedAt) || toMillis(b.createdAt)))
      .map(d => d.name)
      .filter(Boolean);

    // ملء fCourse
    const fCourse = document.getElementById('fCourse');
    if (fCourse) {
      fCourse.innerHTML = '<option value="">اختاري المادة</option>' +
        subjects.map(s => `<option>${s}</option>`).join('');
    }

    // ملء filterCourse
    const filterCourse = document.getElementById('filterCourse');
    if (filterCourse) {
      filterCourse.innerHTML = '<option value="">كل المواد</option>' +
        subjects.map(s => `<option>${s}</option>`).join('');
    }

    // ملء bgSubject
    const bgSubject = document.getElementById('bgSubject');
    if (bgSubject) {
      bgSubject.innerHTML = '<option value="">— اختاري المادة —</option>' +
        subjects.map(s => `<option>${s}</option>`).join('');
    }

    // ملء baSubject
    const baSubject = document.getElementById('baSubject');
    if (baSubject) {
      baSubject.innerHTML = '<option value="">— اختاري —</option><option value="__ALL__">📚 كل المواد</option>' +
        subjects.map(s => `<option>${s}</option>`).join('');
    }
    _baAllSubjects = subjects;
    loadSubjectsFor('inAttendance').then(l => { _baAttSubjects = l; }).catch(() => {});

  } catch(e) {
    console.error('loadSubjectOptions:', e);
  }
}

function loadMats() {
  onSnapshot(query(collection(db, 'materials'), orderBy('addedAt','desc')), snap => {
    allMats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderMats();
    updateStats();
  });
}

window.renderMats = () => {
  const q  = document.getElementById('searchQ').value.toLowerCase();
  const fc = document.getElementById('filterCourse').value;
  const ft = document.getElementById('filterType').value;
  const list = allMats.filter(m =>
    (!q  || m.title.toLowerCase().includes(q) || (m.course||'').includes(q)) &&
    (!fc || m.course === fc) && (!ft || m.type === ft)
  );
  const c = document.getElementById('matsContainer');
  if (!list.length) { c.innerHTML = '<div class="empty-state"><i class="ti ti-inbox"></i>لا توجد نتائج</div>'; return; }
  c.innerHTML = `
  <table class="mat-table">
    <thead><tr><th>المادة</th><th>المسار</th><th>النوع</th><th>المصدر</th><th>التاريخ</th><th></th></tr></thead>
    <tbody>${list.map(m=>`
    <tr>
      <td><div style="display:flex;align-items:center;gap:10px">
        <div class="type-icon ${icClass(m.linkType)}">${icHtml(m.linkType)}</div>
        <div>
          <div style="font-weight:500">${esc(m.title)}</div>
          ${m.notes?`<div style="font-size:11px;color:var(--text-mid)">${esc(m.notes)}</div>`:''}
        </div></div></td>
      <td><span class="badge badge-green">${esc(m.course)}</span></td>
      <td><span class="badge badge-gray">${esc(m.type)}</span></td>
      <td style="font-size:12px;color:var(--text-mid)">${srcName(m.url)}</td>
      <td style="font-size:12px;color:var(--text-mid);white-space:nowrap">${fmtDate(m.addedAt)}</td>
      <td><div style="display:flex;gap:2px">
        <a href="${esc(m.url)}" target="_blank" class="btn-icon btn-open" title="فتح"><i class="ti ti-external-link"></i></a>
        <button class="btn-icon btn-del" title="حذف" onclick="delMat('${m.id}')"><i class="ti ti-trash"></i></button>
      </div></td>
    </tr>`).join('')}</tbody>
  </table>`;
};

function updateStats() {
  document.getElementById('sTotal').textContent = allMats.length;
  document.getElementById('sMah').textContent   = allMats.filter(m=>m.type==='محاضرة').length;
  document.getElementById('sVid').textContent   = allMats.filter(m=>m.type==='فيديو'||m.linkType==='youtube').length;
  document.getElementById('sOth').textContent   = allMats.filter(m=>m.type!=='محاضرة'&&m.type!=='فيديو'&&m.linkType!=='youtube').length;
}

window.delMat = async id => {
  if (!confirm('هل تريدين حذف هذه المادة نهائياً؟')) return;
  await deleteDoc(doc(db, 'materials', id));
  showToast('تم الحذف');
};

// ── HELPERS ───────────────────────────────────────────
function detectType(url) {
  if (url.includes('youtube.com')||url.includes('youtu.be')) return 'youtube';
  if (url.includes('drive.google.com'))  return 'drive';
  if (url.includes('dropbox.com'))       return 'dropbox';
  if (url.match(/\.pdf$/i))              return 'pdf';
  if (url.match(/\.(mp4|mov)$/i))        return 'video';
  return 'link';
}
function srcName(url='') {
  if (url.includes('youtube.com')||url.includes('youtu.be')) return 'YouTube';
  if (url.includes('drive.google.com'))  return 'Google Drive';
  if (url.includes('dropbox.com'))       return 'Dropbox';
  if (url.includes('onedrive'))          return 'OneDrive';
  try { return new URL(url).hostname.replace('www.',''); } catch { return 'رابط'; }
}
function icClass(t){ return {youtube:'ic-yt',drive:'ic-drive',pdf:'ic-pdf',video:'ic-video'}[t]||'ic-link'; }
function icHtml(t){ return {youtube:'<i class="ti ti-brand-youtube"></i>',drive:'<i class="ti ti-brand-google-drive"></i>',pdf:'<i class="ti ti-file-type-pdf"></i>',video:'<i class="ti ti-video"></i>'}[t]||'<i class="ti ti-link"></i>'; }
function fmtDate(ts){ if(!ts)return'—'; return new Date(ts).toLocaleDateString('ar-EG',{year:'numeric',month:'short',day:'numeric'}); }
function esc(s){ return(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
// ══════════════════════════════════════
//  الحسابات المعلقة (admin only)
// ══════════════════════════════════════

const ROLE_LABELS = {
  student:    '🤝 أصدقاء متين',
  mateen:     '📖 بنات متين',
  teacher:    '🧕‍🏫 معلمة',
  supervisor: '🛡️ مشرفة',
  admin:      '👑 إدارة',
};

function loadPendingAccounts() {
  // Admin يشوف كل الحسابات المعلقة (معWhenت + not/don'tرفات + طالبات متين)
  onSnapshot(
    query(collection(db, 'users'), orderBy('createdAt', 'desc')),
    snap => {
      const pending = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(u => u.status === 'pending');
      renderPending(pending);
    }
  );
}

function renderPending(list) {
  const badge = document.getElementById('pendingBadge');
  const cont  = document.getElementById('pendingContainer');

  if (!list.length) {
    badge.style.display = 'none';
    cont.innerHTML = '<div class="empty-state"><i class="ti ti-inbox"></i>لا توجد حسابات معلقة</div>';
    return;
  }

  badge.style.display = 'inline';
  badge.textContent   = list.length;

  // فصل: طالبات متين (موافقة not/don'tرفة)  and the باقي (موافقة أدمن)
  const mateen = list.filter(u => u.role === 'mateen');
  const others = list.filter(u => u.role !== 'mateen');

  const tableHTML = (rows) => `<div style="overflow-x:auto">
    <table class="pending-table">
      <thead><tr>
        <th>الاسم</th><th>الصفة</th><th>العمر</th><th>السنة</th>
        <th>الجوال</th><th>البريد الإلكتروني</th><th>تاريخ التسجيل</th><th></th>
      </tr></thead>
      <tbody>${rows.map(u => `
        <tr>
          <td style="font-weight:600">${esc(u.name||'—')}</td>
          <td><span style="font-size:12px;background:var(--beige2);padding:2px 8px;border-radius:4px">${ROLE_LABELS[u.role]||u.role}</span></td>
          <td>${u.age||'—'}</td>
          <td>${esc(u.year||'—')}</td>
          <td dir="ltr">${esc(u.phone||'—')}</td>
          <td dir="ltr" style="font-size:12px">${esc(u.email||'—')}</td>
          <td style="font-size:12px;color:var(--text-mid)">${u.createdAt ? new Date(u.createdAt.seconds*1000).toLocaleDateString('ar-EG',{year:'numeric',month:'short',day:'numeric'}) : '—'}</td>
          <td><div style="display:flex;gap:6px">
            <button class="btn-approve" onclick="approveUser('${u.id}')"><i class="ti ti-check"></i> قبول</button>
            <button class="btn-reject"  onclick="rejectUser('${u.id}')"><i class="ti ti-x"></i> رفض</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;

  let html = '';
  if (mateen.length) {
    html += `<div style="padding:10px 16px 4px;font-size:12px;font-weight:600;color:var(--text-mid);border-bottom:1px solid var(--border)">
      📖 طالبات متين — تحتاج موافقة المشرفة (${mateen.length})
    </div>${tableHTML(mateen)}`;
  }
  if (others.length) {
    html += `<div style="padding:10px 16px 4px;font-size:12px;font-weight:600;color:var(--text-mid);border-top:${mateen.length?'2px':'0'} solid var(--border)">
      🛡️ معلمات ومشرفات — تحتاج موافقة الأدمن (${others.length})
    </div>${tableHTML(others)}`;
  }
  cont.innerHTML = html;
}

// ── Modal الربط ───────────────────────────────────────────
let _pendingApproveId   = null;   // uid Userة المنتظرة للموافقة
window._selectedLinkId  = null;   // id Student (f) المختارة in the Schedule/Table

window.approveUser = async id => {
  const snap = await getDoc(doc(db, 'users', id));
  if (!snap.exists()) return;
  const userData = snap.data();
  const role = userData.role || '';
  const name = userData.name || 'مستخدم';

  // غير بنات متين → قبول مباشر بدون Modal
  if (role !== 'mateen') {
    if (!confirm(`قبول حساب "${name}"؟`)) return;
    // أصدقاء متين: التحاق تلقائي بمواد التسجيل، وإلا صفحة المواد هتظهر لهم فاضية
    const extra = role === 'student' ? { enrolledSubjects: await loadSubjectsFor('inEnrollment') } : {};
    await updateDoc(doc(db, 'users', id), { status: 'active', ...extra });
    showToast('✓ تم قبول الحساب');
    return;
  }

  // بنات متين → افتح Modal الربط
  _pendingApproveId      = id;
  window._selectedLinkId = null;

  document.getElementById('linkModalSubtitle').textContent =
    'اختاري طالبة لربطها بحساب: ' + name;

  document.getElementById('linkSearch').value = '';
  renderLinkList(allStudents.filter(s => !s.archived));

  const modal = document.getElementById('linkModal');
  modal.classList.add('show');
};

window.closeLinkModal = () => {
  document.getElementById('linkModal').classList.remove('show');
  _pendingApproveId = null;
  window._selectedLinkId = null;
};

window.filterLinkList = () => {
  const q = document.getElementById('linkSearch').value.trim().toLowerCase();
  const base = allStudents.filter(s => !s.archived);
  renderLinkList(q ? base.filter(s => (s.name||'').toLowerCase().includes(q)) : base);
};

function renderLinkList(list) {
  const el = document.getElementById('linkStudentList');
  list = [...list].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  if (!list.length) {
    el.innerHTML = '<div style="text-align:center;color:#aaa;padding:28px;font-family:Noto Naskh Arabic,serif">لا توجد نتائج</div>';
    return;
  }
  el.innerHTML = list.map(s => {
    const linked    = s.uid ? `<span style="font-size:11px;background:#d8f3dc;color:#1a4a2e;padding:2px 8px;border-radius:10px;margin-right:6px">مرتبطة ✓</span>` : '';
    const dayTime   = [s.day, s.hour ? s.hour + ' ' + (s.ampm||'') : ''].filter(Boolean).join(' — ');
    return `<div id="linkItem_${s.id}"
      onclick="selectLinkStudent('${s.id}')"
      style="display:flex;align-items:center;gap:12px;padding:11px 18px;cursor:pointer;border-bottom:1px solid #f5f0e8;transition:background .15s">
      <div style="width:38px;height:38px;border-radius:50%;background:#e9f5db;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;color:#1a4a2e;font-family:'Noto Naskh Arabic',serif;flex-shrink:0">
        ${(s.name||'؟')[0]}
      </div>
      <div style="flex:1;min-width:0">
        <div style="font-family:'Noto Naskh Arabic',serif;font-weight:600;font-size:14px;color:#1a4a2e">${s.name||'—'}${linked}</div>
        <div style="font-size:12px;color:#999;font-family:'Noto Naskh Arabic',serif">${dayTime||'لم يحدد موعد'}</div>
      </div>
      <div id="linkCheck_${s.id}" style="width:22px;height:22px;border-radius:50%;border:2px solid #d4c9a8;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .15s"></div>
    </div>`;
  }).join('');
}

window.selectLinkStudent = id => {
  // أزل تحthisد القthisم
  if (window._selectedLinkId) {
    const prev = document.getElementById('linkItem_' + window._selectedLinkId);
    const prevCheck = document.getElementById('linkCheck_' + window._selectedLinkId);
    if (prev)      prev.style.background = '';
    if (prevCheck) { prevCheck.style.background = ''; prevCheck.style.borderColor = '#d4c9a8'; prevCheck.innerHTML = ''; }
  }
  window._selectedLinkId = id;
  const item  = document.getElementById('linkItem_' + id);
  const check = document.getElementById('linkCheck_' + id);
  if (item)  item.style.background  = '#f0faf3';
  if (check) { check.style.background = '#1a4a2e'; check.style.borderColor = '#1a4a2e'; check.innerHTML = '<i class="ti ti-check" style="font-size:12px;color:#fff"></i>'; }

  const btn = document.getElementById('linkConfirmBtn');
  btn.disabled = false;
  btn.style.opacity = '1';
};

// كل Academic subjects — تتسجل فيها بنت متين أوتوماتيك بعد القبول (Dynamic من Firestore)

window.confirmLinkModal = async (studentId) => {
  if (!_pendingApproveId) return;
  const uid = _pendingApproveId;

  // أغلق Modal أولاً
  document.getElementById('linkModal').classList.remove('show');
  _pendingApproveId = null;
  window._selectedLinkId = null;

  // فعّل الحساب + التحاق تلقائي بكل Academic subjects
  await updateDoc(doc(db, 'users', uid), {
    status: 'active',
    enrolledSubjects: await loadSubjectsFor('inEnrollment'),
    ...(studentId ? { linkedStudentId: studentId } : {})
  });

  // If في ربط، حفظ uid في سجل Student (f) in the Schedule/Table
  if (studentId) {
    await updateDoc(doc(db, 'students', studentId), { uid });
    showToast('✓ تم قبول الحساب، وربطه بالطالبة، والتحاقها بكل المواد');
  } else {
    showToast('✓ تم قبول الحساب والتحاقها بكل المواد');
  }
};

window.rejectUser = async id => {
  if (!confirm('هل تريدين رفض هذا الحساب وحذفه نهائياً؟')) return;
  await fullDeleteUser(id);
  showToast('تم رفض الحساب وحذفه');
};

// ══════════════════════════════════════
//  قاعدة بيانات Studentات  and the مقابلات
// ══════════════════════════════════════

let allStudents = [];
let stuSortAlpha = true;
const stuDateParts = {};

const MONTHS_HIJRI = ['محرم','صفر','ربيع الأول','ربيع الثاني','جمادى الأولى','جمادى الثانية','رجب','شعبان','رمضان','شوال','ذو القعدة','ذو الحجة'];
const MONTHS_AR    = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const YEARS_HIJRI  = Array.from({length:11},(_,i)=>1442+i);

function hijriToGregorian(hd,hm,hy) {
  hd=parseInt(hd); hm=parseInt(hm); hy=parseInt(hy);
  if(!hd||!hm||!hy) return null;
  const jdn = Math.floor((11*hy+3)/30)+354*hy+30*hm-Math.floor((hm-1)/2)+hd+1948440-385;
  let l=jdn+68569;
  const n=Math.floor((4*l)/146097);
  l=l-Math.floor((146097*n+3)/4);
  const ii=Math.floor((4000*(l+1))/1461001);
  l=l-Math.floor((1461*ii)/4)+31;
  const j=Math.floor((80*l)/2447);
  const day=l-Math.floor((2447*j)/80);
  l=Math.floor(j/11);
  const month=j+2-12*l;
  const year=100*(n-49)+ii+l;
  return {d:String(day).padStart(2,'0'),m:String(month).padStart(2,'0'),y:String(year)};
}

function parseDateParts(s){if(!s)return{d:'',m:'',y:''};const[d,m,y]=s.split('-');return{d:d||'',m:m||'',y:y||''};}

function makeDatePicker(sid, dateStr) {
  const {d,m,y}=parseDateParts(dateStr||'');
  const days=Array.from({length:30},(_,i)=>i+1);
  const dayOpts=days.map(n=>{const v=String(n).padStart(2,'0');return`<option value="${v}"${d===v?' selected':''}>${n}</option>`;}).join('');
  const monthOpts=MONTHS_HIJRI.map((mn,i)=>{const v=String(i+1).padStart(2,'0');return`<option value="${v}"${m===v?' selected':''}>${mn}</option>`;}).join('');
  const yearOpts=YEARS_HIJRI.map(yr=>`<option value="${yr}"${y===String(yr)?' selected':''}>${yr}</option>`).join('');
  return `<div class="arabic-date">
    <select class="date-day-sel" onchange="stuUpdateDatePart('${sid}','hd',this.value)"><option value="">يوم</option>${dayOpts}</select>
    <select class="date-month-sel" onchange="stuUpdateDatePart('${sid}','hm',this.value)"><option value="">شهر</option>${monthOpts}</select>
    <select class="date-year-sel" onchange="stuUpdateDatePart('${sid}','hy',this.value)"><option value="">سنة</option>${yearOpts}</select>
  </div>`;
}

const stuQuery = query(collection(db,'students'), orderBy('order'));
onSnapshot(stuQuery, snap => {
  allStudents = snap.docs.map(d=>({id:d.id,...d.data()}));
  renderStudents(allStudents);
  updateStuStats(allStudents);
  renderCertStudentSelect();
  renderAwardStudentSelect();
});

function updateStuStats(list) {
  document.getElementById('stuTotal').textContent    = list.length;
  document.getElementById('stuDone').textContent     = list.filter(s=>s.interview==='done').length;
  document.getElementById('stuPending').textContent  = list.filter(s=>s.interview==='pending').length;
  document.getElementById('stuAccepted').textContent = list.filter(s=>s.accepted==='accepted').length;
  document.getElementById('stuRejected').textContent = list.filter(s=>s.accepted==='rejected').length;
}

window.applyStudentFilters = () => {
  const q  = (document.getElementById('stuSearch').value||'').toLowerCase();
  const fi = document.getElementById('stuFilterInterview').value;
  const fr = document.getElementById('stuFilterResult').value;
  const fs = document.getElementById('stuFilterStatus').value;
  let filtered = allStudents.filter(s=>
    (!q  || (s.name||'').toLowerCase().includes(q)) &&
    (fi==='all' || s.interview===fi) &&
    (fr==='all' || s.accepted===fr) &&
    (fs==='all' || s.status===fs)
  );
  if (stuSortAlpha) {
    filtered = [...filtered].sort((a,b) => (a.name||'').localeCompare(b.name||'', 'ar'));
  }
  renderStudents(filtered);
};

window.toggleAlphaSort = () => {
  stuSortAlpha = !stuSortAlpha;
  const btn = document.getElementById('sortAlphaBtn');
  if (btn) btn.classList.toggle('active', stuSortAlpha);
  window.applyStudentFilters();
};

window.openExportModal = () => {
  const m = document.getElementById('exportModal');
  if (m) { m.classList.add('show'); }
  renderExportStudentList();
};

function renderExportStudentList() {
  const list = document.getElementById('exportStudentList');
  if (!list) return;

  const q  = (document.getElementById('stuSearch')?.value||'').toLowerCase();
  const fi = document.getElementById('stuFilterInterview')?.value || 'all';
  const fr = document.getElementById('stuFilterResult')?.value || 'all';
  const fs = document.getElementById('stuFilterStatus')?.value || 'all';

  const students = allStudents.filter(s =>
    !s.archived && s.name && s.name !== 'طالبة جديدة' &&
    (!q  || (s.name||'').toLowerCase().includes(q)) &&
    (fi==='all' || s.interview===fi) &&
    (fr==='all' || s.accepted===fr) &&
    (fs==='all' || s.status===fs)
  ).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));

  if (!students.length) {
    list.innerHTML = '<div class="stu-empty" style="padding:14px;text-align:center;color:var(--text-mid);font-size:13px">لا توجد طالبات مطابقة</div>';
    return;
  }

  list.innerHTML = students.map(s => `
    <label class="att-stu-label">
      <input type="checkbox" class="export-check" data-id="${s.id}" checked/>
      <span>${esc(s.name||'—')}</span>
    </label>
  `).join('');
}

window.exportSelectAll = (checked) => {
  document.querySelectorAll('.export-check').forEach(cb => cb.checked = checked);
};

window.closeExportModal = () => {
  const m = document.getElementById('exportModal');
  if (m) { m.classList.remove('show'); }
};

// ── Modal تصدير الحضور والغياب ──────────────────────────────
window.openAttModal = () => {
  const m = document.getElementById('attModal');
  if (m) { m.classList.add('show'); }
  renderAttStudentList();
};

function renderAttStudentList() {
  const list = document.getElementById('attStudentList');
  if (!list) return;
  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  if (!students.length) {
    list.innerHTML = '<div class="stu-empty" style="padding:14px;text-align:center;color:var(--text-mid);font-size:13px">لا توجد طالبات</div>';
    return;
  }
  list.innerHTML = students.map(s => `
    <label class="att-stu-label">
      <input type="checkbox" class="att-check" data-id="${s.id}" data-name="${esc(s.name||'')}" checked/>
      <span>${esc(s.name||'—')}</span>
    </label>
  `).join('');
}

window.closeAttModal = () => {
  const m = document.getElementById('attModal');
  if (m) { m.classList.remove('show'); }
};

window.attSelectAll = (checked) => {
  document.querySelectorAll('#attStudentList input[type="checkbox"]').forEach(cb => cb.checked = checked);
};

window.attQuickRange = (days) => {
  const toEl = document.getElementById('attTo');
  const fromEl = document.getElementById('attFrom');
  if (days === 0) { fromEl.value = ''; toEl.value = ''; return; }
  const today = new Date();
  const from = new Date(today);
  from.setDate(today.getDate() - days);
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  toEl.value = fmt(today);
  fromEl.value = fmt(from);
};

window.doAttExport = async (type) => {
  const mode = document.getElementById('attMode')?.value || 'perStudent';
  const checked = [...document.querySelectorAll('.att-check:checked')];
  const fromDate = document.getElementById('attFrom')?.value || '';
  const toDate = document.getElementById('attTo')?.value || '';
  const includeSummary = document.getElementById('attIncludeSummary')?.checked ?? true;

  if (!checked.length) { showToast('اختاري طالبة واحدة على الأقل'); return; }

  // مهم لآيفون/سفاري: لازم نفتح النافذة فورًا جوه حدث الضغطة (قبل أي await)
  // عشان المتصفح يعتبرها فتحت بأمر المستخدم مباشرة، مش نافذة منبثقة (popup) اتحجب.
  let preOpenedWin = null;
  if (type === 'pdf') {
    preOpenedWin = window.open('', '_blank');
    if (preOpenedWin) {
      preOpenedWin.document.write('<meta charset="UTF-8"><body style="font-family:sans-serif;padding:40px;text-align:center;color:#8a6a52">جارٍ تجهيز الملف...</body>');
    }
  }

  showToast('جارٍ تجهيز التصدير...');

  try {
    const studentsData = await Promise.all(checked.map(async cb => {
      const sid  = cb.dataset.id;
      const name = cb.dataset.name;
      const sessSnap = await getDocs(collection(db, 'students', sid, 'sessions'));
      let sessions = sessSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (fromDate) sessions = sessions.filter(se => (se.date || '') >= fromDate);
      if (toDate)   sessions = sessions.filter(se => (se.date || '') <= toDate);
      return { name, sessions };
    }));

    if (type === 'excel') {
      await exportAttendanceExcel(studentsData, includeSummary);
    } else if (type === 'word') {
      await exportAttendanceWord(studentsData, mode, includeSummary);
    } else {
      if (!preOpenedWin) { showToast('المتصفح منع فتح نافذة الطباعة — فعّلي السماح بالنوافذ المنبثقة وحاولي تاني'); return; }
      await exportAttendancePdf(studentsData, mode, preOpenedWin, includeSummary);
    }

    window.closeAttModal();
  } catch (e) {
    console.error('doAttExport error:', e);
    if (preOpenedWin) preOpenedWin.close();
    showToast('حدث خطأ أثناء التصدير: ' + e.message);
  }
};

window.doExport = async (type) => {
  const checked = [...document.querySelectorAll('.export-check:checked')].map(cb => cb.dataset.id);
  if (!checked.length) { showToast('اختاري طالبة واحدة على الأقل'); return; }

  let data = allStudents.filter(s => checked.includes(s.id));
  if (stuSortAlpha) data = [...data].sort((a,b)=>(a.name||'').localeCompare(b.name||'','ar'));
  if (type === 'word') await exportWord(data);
  else await exportPdf(data);
  window.closeExportModal();
};

function renderStudents(list) {
  // استثناء المؤرشفين من العرض الافتراضي
  list = list.filter(s => !s.archived);
  const tb   = document.getElementById('stuTableBody');
  const isMob = window.innerWidth <= 640;

  if (!list.length) {
    tb.innerHTML = `<tr><td colspan="9" class="empty-state"><i class="ti ti-inbox"></i>لا توجد طالبات</td></tr>`;
    return;
  }

  if (isMob) {
    // ── MOBILE: Card لكل طالبة ──────────────────────────────
    // نخرج من tbody ونdark brown cards في wrapper منفصل
    const wrap = document.getElementById('stu-cards-wrap');
    if (wrap) {
      wrap.innerHTML = list.map((s, i) => {
        const intClass = s.interview === 'done' ? 'btn-done' : 'btn-pending';
        const intLabel = s.interview === 'done' ? '✅ تمت' : '⏳ لم تتم';
        let accClass = 'btn-na', accLabel = '— لم يحدد';
        if (s.accepted === 'accepted') { accClass = 'btn-accepted'; accLabel = '✔️ مقبولة'; }
        if (s.accepted === 'rejected') { accClass = 'btn-rejected'; accLabel = '✖️ مرفوضة'; }

        const statusLabel = s.status === 'mateen' ? '📖 بنات متين' : s.status === 'new' ? '✨ مستجدة' : '';
        const dayTime = [s.day, s.hour ? `${s.hour} ${s.ampm || ''}` : ''].filter(Boolean).join(' — ');
        const dateDisplay = s.dateH ? s.dateH.replace(/-/g, '/') : '';

        return `<div class="stu-mob-card">
          <div class="stu-mob-top">
            <div class="stu-mob-name">
              <a class="btn-stu-link" href="student.html?id=${s.id}">👤</a>
              <input type="text" value="${esc(s.name || '')}"
                oninput="stuAutoName('${s.id}', this.value)"
                class="stu-mob-name-input"/>
            </div>
            <button class="btn-del-stu" onclick="stuDelete('${s.id}')" title="حذف">
              <i class="ti ti-trash"></i>
            </button>
            <button class="btn-del-stu" onclick="openQuickAdd('${s.id}','certificates')" title="إضافة شهادة" style="color:#8a6d1f">
              <i class="ti ti-certificate"></i>
            </button>
            <button class="btn-del-stu" onclick="openQuickAdd('${s.id}','awards')" title="إضافة إجازة" style="color:#1f6f8a">
              <i class="ti ti-award"></i>
            </button>
          </div>

          <div class="stu-mob-row">
            <select class="stu-mob-sel" onchange="stuField('${s.id}','status',this.value)">
              <option value=""${!s.status ? ' selected' : ''}>🏷️ التصنيف</option>
              <option value="mateen"${s.status === 'mateen' ? ' selected' : ''}>📖 بنات متين</option>
              <option value="new"${s.status === 'new' ? ' selected' : ''}>✨ مستجدات</option>
            </select>
            ${s.status ? `<span class="stu-mob-badge">${statusLabel}</span>` : ''}
          </div>

          <div class="stu-mob-row">
            <span class="stu-mob-label">📅 اليوم</span>
            <select class="stu-mob-sel" onchange="stuField('${s.id}','day',this.value)">
              <option value="">— اليوم —</option>
              ${['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'].map(d => `<option${s.day === d ? ' selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>

          <div class="stu-mob-row">
            <span class="stu-mob-label">📅 التاريخ</span>
            ${makeDatePicker(s.id, s.dateH)}
          </div>

          <div class="stu-mob-row">
            <span class="stu-mob-label">🕐 الوقت</span>
            <select class="stu-mob-sel" onchange="stuField('${s.id}','hour',this.value)" style="width:60px">
              <option value="">—</option>
              ${[1,2,3,4,5,6,7,8,9,10,11,12].map(h => `<option${s.hour == h ? ' selected' : ''}>${h}</option>`).join('')}
            </select>
            <select class="stu-mob-sel" onchange="stuField('${s.id}','ampm',this.value)" style="width:80px">
              <option value="ص"${s.ampm === 'ص' ? ' selected' : ''}>صباحاً</option>
              <option value="م"${s.ampm === 'م' ? ' selected' : ''}>مساءً</option>
            </select>
          </div>

          ${s.status === 'new' ? `<div class="stu-mob-row">
            <span class="stu-mob-label">📊 درجة اختبار القبول في متين</span>
            <input type="number" min="0" max="50" value="${s.placementScore ?? ''}"
              placeholder="0" class="stu-mob-score"
              onchange="stuField('${s.id}','placementScore',this.value===''?null:Number(this.value))">
            <span style="font-size:12px;color:#999">/ 50</span>
          </div>` : ''}

          <div class="stu-mob-actions">
            <button class="btn-interview ${intClass}" onclick="stuToggleInterview('${s.id}','${s.interview}')">${intLabel}</button>
            <button class="btn-accept ${accClass}" onclick="stuToggleAccept('${s.id}','${s.accepted}','${s.interview}')">${accLabel}</button>
          </div>
        </div>`;
      }).join('');
    }
    tb.innerHTML = '';  // Schedule/Table فاضي on Mobile
    return;
  }

  // ── DESKTOP: Schedule/Table العاthis ────────────────────────────────
  tb.innerHTML = list.map((s, i) => {
    const intClass = s.interview==='done'?'btn-done':'btn-pending';
    const intLabel = s.interview==='done'?'✅ تمت':'⏳ لم تتم';
    let accClass='btn-na', accLabel='— لم يحدد';
    if(s.accepted==='accepted'){accClass='btn-accepted';accLabel='✔️ مقبولة';}
    if(s.accepted==='rejected'){accClass='btn-rejected';accLabel='✖️ مرفوضة';}
    const statusSel = `<select class="status-sel" onchange="stuField('${s.id}','status',this.value)">
      <option value=""${!s.status?' selected':''}>🏷️ التصنيف</option>
      <option value="mateen"${s.status==='mateen'?' selected':''}>📖 بنات متين</option>
      <option value="new"${s.status==='new'?' selected':''}>✨ المستجدات</option>
    </select>`;
    const daySel=`<select class="day-sel" onchange="stuField('${s.id}','day',this.value)">
      <option value="">-اليوم-</option>
      ${['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'].map(d=>`<option${s.day===d?' selected':''}>${d}</option>`).join('')}
    </select>`;
    const timeSel=`<div class="time-cell">
      <select class="time-hour" onchange="stuField('${s.id}','hour',this.value)">
        <option value="">-</option>${[1,2,3,4,5,6,7,8,9,10,11,12].map(h=>`<option${s.hour==h?' selected':''}>${h}</option>`).join('')}
      </select>:
      <select class="time-ampm" onchange="stuField('${s.id}','ampm',this.value)">
        <option value="ص"${s.ampm==='ص'?' selected':''}>صباحاً</option>
        <option value="م"${s.ampm==='م'?' selected':''}>مساءً</option>
      </select>
    </div>`;
    const placementCell = s.status === 'new'
      ? `<div class="placement-wrap">
           <input type="number" class="placement-input" min="0" max="50"
             value="${s.placementScore ?? ''}" placeholder="درجة اختبار القبول في متين"
             onchange="stuField('${s.id}','placementScore',this.value===''?null:Number(this.value))">
           <span class="placement-unit">/ 50</span>
         </div>`
      : `<span style="color:var(--text-mid);font-size:12px">—</span>`;
    return `<tr>
      <td><input type="checkbox" class="row-check" data-id="${s.id}" onchange="onRowCheck()"></td>
      <td style="color:var(--text-mid);font-size:12px">${i+1}</td>
      <td><div class="stu-name-cell">
        <a class="btn-stu-link" href="student.html?id=${s.id}" title="صفحة الطالبة">👤</a>
        <input type="text" value="${esc(s.name||'')}" oninput="stuAutoName('${s.id}',this.value)" style="min-width:100px">
        ${statusSel}
      </div></td>
      <td><div style="display:flex;flex-direction:column;gap:4px">${daySel}${makeDatePicker(s.id,s.dateH)}</div></td>
      <td>${timeSel}</td>
      <td><button class="btn-interview ${intClass}" onclick="stuToggleInterview('${s.id}','${s.interview}')">${intLabel}</button></td>
      <td><button class="btn-accept ${accClass}" onclick="stuToggleAccept('${s.id}','${s.accepted}','${s.interview}')">${accLabel}</button></td>
      <td>${placementCell}</td>
      <td><div style="display:flex;gap:4px;align-items:center">
        <button class="btn-del-stu" onclick="stuDelete('${s.id}')" title="حذف"><i class="ti ti-trash"></i></button>
        <button class="btn-del-stu" onclick="openQuickAdd('${s.id}','certificates')" title="إضافة شهادة" style="color:#8a6d1f"><i class="ti ti-certificate"></i></button>
        <button class="btn-del-stu" onclick="openQuickAdd('${s.id}','awards')" title="إضافة إجازة" style="color:#1f6f8a"><i class="ti ti-award"></i></button>
      </div></td>
    </tr>`;
  }).join('');
}

const stuDefault = () => ({order:Date.now(), name:'طالبة جديدة', status:'', day:'', dateH:'', dateG:'', hour:'', minute:'00', ampm:'ص', interview:'pending', accepted:'na'});

// ── إضافة سريعة لشهادة/إجازة من جدول الطالبات مباشرة (من غير الدخول لصفحة الطالبة) ──
let _quickAddStudentId = null;
let _quickAddType = null; // 'certificates' | 'awards'

window.openQuickAdd = (studentId, type) => {
  const s = allStudents.find(x => x.id === studentId);
  _quickAddStudentId = studentId;
  _quickAddType = type;
  const isCert = type === 'certificates';
  document.getElementById('quickAddTitle').textContent = isCert
    ? `🎓 إضافة شهادة${s ? ' — ' + s.name : ''}`
    : `📜 إضافة إجازة${s ? ' — ' + s.name : ''}`;
  document.getElementById('quickAddNameLabel').textContent = isCert ? 'اسم الشهادة *' : 'اسم الإجازة *';
  document.getElementById('quickAddTitleInput').value = '';
  document.getElementById('quickAddTitleInput').placeholder = isCert
    ? 'مثال: شهادة إتمام حفظ جزء عمّ'
    : 'مثال: إجازة في حفظ سورة البقرة';
  document.getElementById('quickAddDateInput').value = '';
  document.getElementById('quickAddNoteInput').value = '';
  document.getElementById('quickAddFileInput').value = '';
  document.getElementById('quickAddLinkInput').value = '';
  document.getElementById('quickAddModal').style.display = 'flex';
};

window.saveQuickAdd = async () => {
  const title = document.getElementById('quickAddTitleInput').value.trim();
  const date  = document.getElementById('quickAddDateInput').value;
  const note  = document.getElementById('quickAddNoteInput').value.trim();
  const file  = document.getElementById('quickAddFileInput').files[0];
  const link  = document.getElementById('quickAddLinkInput').value.trim();
  if (!title) { showToast('من فضلك أدخلي الاسم'); return; }
  if (!_quickAddStudentId || !_quickAddType) return;

  const saveBtn = document.getElementById('quickAddSaveBtn');
  const statusEl = document.getElementById('quickAddUploadStatus');

  let fileUrl = link || '';
  try {
    if (file) {
      statusEl.style.display = 'flex';
      if (saveBtn) saveBtn.disabled = true;
      fileUrl = await uploadToCloudinary(file);
    }
  } catch (e) {
    console.error('quick-add upload error:', e);
    showToast('فشل رفع الملف: ' + (e.message || 'خطأ غير معروف'));
    statusEl.style.display = 'none';
    if (saveBtn) saveBtn.disabled = false;
    return;
  }
  statusEl.style.display = 'none';
  if (saveBtn) saveBtn.disabled = false;

  try {
    await addDoc(collection(db, 'students', _quickAddStudentId, _quickAddType), {
      title, date, note, fileUrl, level: await resolveLevel(db, _quickAddStudentId), createdAt: serverTimestamp(),
    });
    document.getElementById('quickAddModal').style.display = 'none';
    document.getElementById('quickAddFileInput').value = '';
    document.getElementById('quickAddLinkInput').value = '';
    showToast(_quickAddType === 'certificates' ? '✓ تمت إضافة الشهادة' : '✓ تمت إضافة الإجازة');
  } catch (e) {
    showToast('حدث خطأ أثناء الحفظ');
    console.error('saveQuickAdd:', e);
  }
};

// ── إضافة جماعية لشهادة/إجازة لعدة طالبات مرة واحدة ─────────────
let _bulkCAType = null; // 'certificates' | 'awards'

window.openBulkCertAwardModal = (type) => {
  _bulkCAType = type;
  const isCert = type === 'certificates';
  document.getElementById('bulkCATitle').textContent = isCert ? '🎓 إضافة شهادة جماعية' : '📜 إضافة إجازة جماعية';
  document.getElementById('bulkCANameLabel').textContent = isCert ? 'اسم الشهادة *' : 'اسم الإجازة *';
  document.getElementById('bulkCATitleInput').value = '';
  document.getElementById('bulkCATitleInput').placeholder = isCert
    ? 'مثال: شهادة إتمام حفظ جزء عمّ'
    : 'مثال: إجازة في حفظ سورة البقرة';
  document.getElementById('bulkCADateInput').value = '';
  document.getElementById('bulkCANoteInput').value = '';
  document.getElementById('bulkCAFileInput').value = '';
  document.getElementById('bulkCALinkInput').value = '';
  renderBulkCAStudents();
  document.getElementById('bulkCAModal').style.display = 'flex';
};

window.closeBulkCAModal = () => {
  document.getElementById('bulkCAModal').style.display = 'none';
};

function renderBulkCAStudents() {
  const list = document.getElementById('bulkCAStudentsList');
  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  list.innerHTML = students.map(s => `
    <label style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid var(--border);cursor:pointer;font-size:13px">
      <input type="checkbox" class="bulk-ca-check" data-id="${s.id}"/>
      <span>${esc(s.name || '—')}</span>
    </label>
  `).join('');
}

window.bulkCASelectAll = () => document.querySelectorAll('.bulk-ca-check').forEach(cb => cb.checked = true);
window.bulkCAClearAll  = () => document.querySelectorAll('.bulk-ca-check').forEach(cb => cb.checked = false);

window.saveBulkCertAward = async () => {
  const title = document.getElementById('bulkCATitleInput').value.trim();
  const date  = document.getElementById('bulkCADateInput').value;
  const note  = document.getElementById('bulkCANoteInput').value.trim();
  const file  = document.getElementById('bulkCAFileInput').files[0];
  const link  = document.getElementById('bulkCALinkInput').value.trim();
  const ids   = [...document.querySelectorAll('.bulk-ca-check:checked')].map(cb => cb.dataset.id);

  if (!title) { showToast('من فضلك أدخلي الاسم'); return; }
  if (!ids.length) { showToast('اختاري طالبة واحدة على الأقل'); return; }

  const btn = document.querySelector('[onclick="saveBulkCertAward()"]');
  const statusEl = document.getElementById('bulkCAUploadStatus');

  let fileUrl = link || '';
  if (file) {
    try {
      statusEl.style.display = 'flex';
      if (btn) btn.disabled = true;
      fileUrl = await uploadToCloudinary(file);
    } catch (e) {
      console.error('bulk cert/award upload error:', e);
      showToast('فشل رفع الملف: ' + (e.message || 'خطأ غير معروف'));
      statusEl.style.display = 'none';
      if (btn) btn.disabled = false;
      return;
    }
    statusEl.style.display = 'none';
  }

  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    await Promise.all(ids.map(async id =>
      addDoc(collection(db, 'students', id, _bulkCAType), { title, date, note, fileUrl, level: await resolveLevel(db, id), createdAt: serverTimestamp() })
    ));
    showToast(`✓ تمت الإضافة لـ ${ids.length} طالبة`);
    closeBulkCAModal();
  } catch (e) {
    showToast('حدث خطأ أثناء الحفظ');
    console.error('saveBulkCertAward:', e);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ للمحددين'; }
  }
};

// ── عرض/إدارة كل الشهادات والإجازات في مكان واحد ────────────────
let _manageCAType = 'certificates'; // التاب المفتوح حاليًا
let _manageCAEntries = []; // كاش آخر تحميل

window.openManageCertAwards = async () => {
  document.getElementById('manageCAModal').style.display = 'flex';
  document.getElementById('manageCASearch').value = '';
  window.switchManageCATab(_manageCAType);
};

window.closeManageCAModal = () => {
  document.getElementById('manageCAModal').style.display = 'none';
};

window.switchManageCATab = async (type) => {
  _manageCAType = type;
  document.getElementById('manageCATabCerts').classList.toggle('active', type === 'certificates');
  document.getElementById('manageCATabAwards').classList.toggle('active', type === 'awards');
  await loadManageCAEntries();
};

async function loadManageCAEntries() {
  const list = document.getElementById('manageCAList');
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ التحميل...</div>';

  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
  try {
    const results = await Promise.all(students.map(async s => {
      const snap = await getDocs(collection(db, 'students', s.id, _manageCAType));
      return snap.docs.map(d => ({ id: d.id, studentId: s.id, studentName: s.name, ...d.data() }));
    }));
    _manageCAEntries = results.flat().sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    renderManageCAList();
  } catch (e) {
    console.error('loadManageCAEntries:', e);
    list.innerHTML = '<div style="text-align:center;color:#c0392b;font-size:13px;padding:20px">حصل خطأ أثناء التحميل</div>';
  }
}

function renderManageCAList() {
  const list = document.getElementById('manageCAList');
  const filtered = getManageCAFiltered();

  if (!filtered.length) {
    list.innerHTML = `<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:24px">لا توجد ${_manageCAType === 'certificates' ? 'شهادات' : 'إجازات'} مسجّلة</div>`;
    return;
  }

  list.innerHTML = filtered.map(e => {
    const noteIsLink = e.note && /^https?:\/\//i.test(e.note.trim());
    return `
    <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-bottom:1px solid var(--border)">
      <div style="flex:1">
        <div style="font-size:13px;font-weight:700;color:var(--green-dark)">${esc(e.title || '—')}</div>
        <div style="font-size:11.5px;color:var(--text-mid);margin-top:2px">${esc(e.studentName || '—')}${e.date ? ' · ' + esc(e.date) : ''}</div>
        ${e.note ? (noteIsLink
          ? `<div style="margin-top:3px"><a href="${esc(e.note.trim())}" target="_blank" rel="noopener" style="font-size:11.5px;color:#1a5fb4;text-decoration:underline">${esc(e.note.trim())}</a></div>`
          : `<div style="font-size:11.5px;color:var(--text-dark);margin-top:3px">${esc(e.note)}</div>`) : ''}
        ${e.fileUrl ? `<div style="display:flex;gap:10px;margin-top:5px">
          <a href="${esc(e.fileUrl)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:#1e8449;text-decoration:none;font-weight:600"><i class="ti ti-paperclip"></i> عرض الملف</a>
          <a href="${esc(forceDownloadUrl(e.fileUrl))}" download style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:#1a5fb4;text-decoration:none;font-weight:600"><i class="ti ti-download"></i> تحميل</a>
        </div>` : ''}
      </div>
      <button onclick="manageCADeleteEntry('${e.studentId}','${e.id}')" title="حذف" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:16px;flex-shrink:0">
        <i class="ti ti-trash"></i>
      </button>
    </div>
  `;
  }).join('');
}

window.filterManageCAList = () => renderManageCAList();

function getManageCAFiltered() {
  const q = (document.getElementById('manageCASearch').value || '').trim().toLowerCase();
  return q
    ? _manageCAEntries.filter(e => (e.studentName || '').toLowerCase().includes(q) || (e.title || '').toLowerCase().includes(q))
    : _manageCAEntries;
}

// حذف جماعي — بيحذف كل الشهادات/الإجازات الظاهرة حاليًا في القايمة (بعد فلترة البحث لو موجودة)
window.manageCADeleteAllShown = async () => {
  const filtered = getManageCAFiltered();
  if (!filtered.length) { showToast('مفيش حاجة ظاهرة تتحذف'); return; }
  const typeLabel = _manageCAType === 'certificates' ? 'شهادة' : 'إجازة';
  if (!confirm(`هيتم حذف ${filtered.length} ${typeLabel} نهائيًا (كل الظاهر في القايمة دلوقتي). الإجراء ده مينفعش يتراجع فيه. متأكدة؟`)) return;
  try {
    showToast('جاري الحذف...');
    await Promise.all(filtered.map(e => deleteDoc(doc(db, 'students', e.studentId, _manageCAType, e.id))));
    const removedKeys = new Set(filtered.map(e => e.studentId + '|' + e.id));
    _manageCAEntries = _manageCAEntries.filter(e => !removedKeys.has(e.studentId + '|' + e.id));
    renderManageCAList();
    showToast(`✅ اتحذف ${filtered.length} ${typeLabel}`);
  } catch (e) {
    console.error('manageCADeleteAllShown:', e);
    showToast('❌ حصل خطأ أثناء الحذف الجماعي');
  }
};

window.manageCADeleteEntry = async (studentId, entryId) => {
  if (!confirm(`متأكدة إنك عاوزة تحذفي ${_manageCAType === 'certificates' ? 'الشهادة' : 'الإجازة'} دي؟`)) return;
  try {
    await deleteDoc(doc(db, 'students', studentId, _manageCAType, entryId));
    _manageCAEntries = _manageCAEntries.filter(e => !(e.studentId === studentId && e.id === entryId));
    renderManageCAList();
    showToast('✓ تم الحذف');
  } catch (e) {
    console.error('manageCADeleteEntry:', e);
    showToast('حدث خطأ أثناء الحذف');
  }
};


window.addStudentRow = async () => { await addDoc(collection(db,'students'), stuDefault()); };

window.addBulkNames = async () => {
  const txt = document.getElementById('bulkNames').value;
  if(!txt.trim()) return;
  const names = txt.split('\n').filter(n=>n.trim());
  for(let i=0;i<names.length;i++) await addDoc(collection(db,'students'),{...stuDefault(),order:Date.now()+i,name:names[i].trim()});
  document.getElementById('bulkNames').value='';
  showToast('✓ تمت إضافة الأسماء');
};

window.stuAutoName = async (id,v) => updateDoc(doc(db,'students',id),{name:v});
window.stuField    = async (id,f,v) => updateDoc(doc(db,'students',id),{[f]:v});

window.stuUpdateDatePart = async (id,key,value) => {
  const s = allStudents.find(s=>s.id===id)||{};
  if(!stuDateParts[id]) stuDateParts[id]=parseDateParts(s.dateH||'');
  const pk={hd:'d',hm:'m',hy:'y'}[key];
  if(pk) stuDateParts[id][pk]=value;
  const {d,m,y}=stuDateParts[id];
  const up={dateH:`${d}-${m}-${y}`};
  if(d&&m&&y){const gr=hijriToGregorian(d,m,y);if(gr)up.dateG=`${gr.d}-${gr.m}-${gr.y}`;}
  await updateDoc(doc(db,'students',id),up);
};

window.stuToggleInterview = async (id,cur) => updateDoc(doc(db,'students',id),{interview:cur==='done'?'pending':'done'});

window.stuToggleAccept = async (id,cur,interview) => {
  if(interview!=='done'){showToast('يجب إجراء المقابلة أولاً','err');return;}
  const order=['na','accepted','rejected'];
  await updateDoc(doc(db,'students',id),{accepted:order[(order.indexOf(cur)+1)%3]});
};

window.stuDelete = async id => {
  // أرشفة بدل الحذف النهائي — لحماية البيانات من الحذف الخطأ
  if(!confirm('هل تريدين أرشفة هذه الطالبة؟\nيمكن استعادتها لاحقاً من قسم الأرشيف.')) return;
  await updateDoc(doc(db, 'students', id), { archived: true, archivedAt: serverTimestamp() });
  showToast('✅ تمت الأرشفة — يمكن الاستعادة من الأرشيف');
};

// حذف نهائي (للإدارة العليا فقط — من الأرشيف)
window.stuDeletePermanent = async id => {
  if(!confirm('⚠️ حذف نهائي لا يمكن التراجع عنه!\nهل أنتِ متأكدة؟')) return;
  if(!confirm('تأكيد أخير: سيتم حذف كل بيانات الطالبة نهائياً.')) return;
  await fullDeleteUser(id);
  showToast('تم الحذف النهائي');
};

window.toggleSelectAll = checked => {
  document.querySelectorAll('.row-check').forEach(cb=>{
    cb.checked=checked;
    cb.closest('tr').classList.toggle('selected-row',checked);
  });
  document.getElementById('selectedCount').textContent=(checked?document.querySelectorAll('.row-check').length:0)+' محددة';
};

window.onRowCheck = () => {
  const checked=document.querySelectorAll('.row-check:checked');
  document.getElementById('selectedCount').textContent=checked.length+' محددة';
  document.querySelectorAll('.row-check').forEach(cb=>cb.closest('tr').classList.toggle('selected-row',cb.checked));
};

window.applyBulkDateTime = async () => {
  const checked=document.querySelectorAll('.row-check:checked');
  if(!checked.length){showToast('اختاري طالبات أولاً','err');return;}
  const day=document.getElementById('bulkDay').value;
  const dd=String(document.getElementById('bulkDD').value||'').padStart(2,'0');
  const mm=document.getElementById('bulkMM').value;
  const yy=document.getElementById('bulkYY').value;
  const hour=document.getElementById('bulkHour').value;
  const ampm=document.getElementById('bulkAmpm').value;
  const up={};
  if(day) up.day=day;
  if(dd&&mm&&yy){up.dateH=`${dd}-${mm}-${yy}`;const gr=hijriToGregorian(dd,mm,yy);if(gr)up.dateG=`${gr.d}-${gr.m}-${gr.y}`;}
  if(hour) up.hour=hour;
  if(ampm) up.ampm=ampm;
  if(!Object.keys(up).length){showToast('حددي بيانات للتطبيق','err');return;}
  for(const cb of checked) await updateDoc(doc(db,'students',cb.dataset.id),up);
  showToast(`✓ تم التطبيق على ${checked.length} طالبة`);
  toggleSelectAll(false);
};

// patch showToast to accept error flag
const _origToast = window.showToast ? null : null;

function hideErr(){ document.getElementById('errMsg').classList.remove('show'); }
function showToast(msg,err=false){ const t=document.getElementById('toast'); t.textContent=msg; t.className='toast'+(err?' error':''); t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),3000); }
function showErr(msg){ showToast(msg, true); }

// ══════════════════════════════════════
//  جميع الحسابات المسجلة (admin only)
// ══════════════════════════════════════

let allUsersData = [];

const STATUS_LABELS = {
  active:    '✅ مفعّل',
  pending:   '⏳ معلق',
  suspended: '🚫 موقوف',
};
const STATUS_COLORS = {
  active:    '#2d6a4f',
  pending:   '#c9a227',
  suspended: '#c0392b',
};
const STATUS_BG = {
  active:    '#d8f3dc',
  pending:   '#fff3cd',
  suspended: '#fde8e8',
};

function loadAllUsers() {
  onSnapshot(
    collection(db, 'users'),
    snap => {
      allUsersData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // ترتيب أبجدي افتراضي بالاسم
      allUsersData.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
      renderAllUsers();
      updateUsersStats();

      const badge = document.getElementById('allUsersBadge');
      if (badge) {
        badge.textContent = allUsersData.length;
        badge.style.display = 'inline';
      }
    }
  );
}

function updateUsersStats() {
  const el = id => document.getElementById(id);
  if (!el('uTotal')) return;
  el('uTotal').textContent     = allUsersData.length;
  el('uActive').textContent    = allUsersData.filter(u => u.status === 'active').length;
  el('uPending').textContent   = allUsersData.filter(u => u.status === 'pending').length;
  el('uSuspended').textContent = allUsersData.filter(u => u.status === 'suspended').length;
}

window.renderAllUsers = () => {
  const q   = (document.getElementById('usersSearch')?.value || '').toLowerCase().trim();
  const fr  = document.getElementById('usersFilterRole')?.value   || 'all';
  const fs  = document.getElementById('usersFilterStatus')?.value || 'all';

  const list = allUsersData.filter(u =>
    (fr === 'all' || u.role === fr) &&
    (fs === 'all' || u.status === fs) &&
    (!q  || (u.name||'').toLowerCase().includes(q) || (u.email||'').toLowerCase().includes(q))
  );

  const tbody = document.getElementById('allUsersBody');
  if (!tbody) return;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-state"><i class="ti ti-user-off"></i> لا توجد نتائج</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((u, i) => {
    const statusLabel = STATUS_LABELS[u.status] || u.status || '—';
    const statusColor = STATUS_COLORS[u.status] || '#888';
    const statusBg    = STATUS_BG[u.status]     || '#f5f5f5';
    const roleLabel   = ROLE_LABELS[u.role]     || u.role || '—';
    const createdAt   = u.createdAt
      ? new Date(u.createdAt.seconds * 1000).toLocaleDateString('ar-EG', { year:'numeric', month:'short', day:'numeric' })
      : '—';

    const toggleBtn = u.status === 'active'
      ? `<button class="btn-reject" style="font-size:11px;padding:4px 10px"
           onclick="suspendUser('${u.id}')">
           <i class="ti ti-ban"></i> إيقاف
         </button>`
      : u.status === 'suspended'
      ? `<button class="btn-approve" style="font-size:11px;padding:4px 10px"
           onclick="reactivateUser('${u.id}')">
           <i class="ti ti-player-play"></i> إعادة تفعيل
         </button>`
      : `<span style="color:var(--text-mid);font-size:12px">—</span>`;

     const actionBtns = `<div style="display:flex;gap:6px;align-items:center;white-space:nowrap">
       ${toggleBtn}
       <button title="حذف"
         onclick="deleteUserAccount('${u.id}','${u.name ? u.name.replace(/'/g,"\\'") : ""}')" 
         style="padding:4px 12px;font-size:12px;background:#fff0f0;color:#c0392b;border:1px solid #f5c6c6;border-radius:6px;cursor:pointer;flex-shrink:0">
         <i class="ti ti-trash"></i> حذف
       </button>
     </div>`;

    // السنة
    const yearCell = u.year
      ? `<span style="font-size:12px;background:#e8f5e9;color:#2e7d32;padding:2px 8px;border-radius:8px">${esc(u.year)}</span>`
      : `<span style="color:var(--text-mid);font-size:12px">—</span>`;

    // الربط
    const linkMap = {};
    allStudents.forEach(s => { if (s.uid) linkMap[s.uid] = { studentId: s.id, name: s.name || '—' }; });
    const linked = linkMap[u.id];
    const linkCell = linked
      ? `<div style="display:flex;align-items:center;gap:5px;white-space:nowrap">
           <span style="font-size:11px;background:#d8f3dc;color:#1a4a2e;padding:2px 8px;border-radius:10px">✅ ${esc(linked.name)}</span>
           <button onclick="adminUnlinkStudent('${u.id}','${linked.studentId}')"
             style="padding:2px 7px;font-size:11px;background:#fff0f0;color:#c0392b;border:1px solid #f5c6c6;border-radius:6px;cursor:pointer">
             <i class="ti ti-unlink"></i>
           </button>
         </div>`
      : (u.role === 'mateen' || (u.email && u.email.toLowerCase() === 'rahmaahmed56kishk@outlook.com'))
        ? `<button onclick="adminOpenLinkModal('${u.id}','${(u.name||'').replace(/'/g,"\'")}') "
             style="padding:3px 10px;font-size:11px;background:transparent;color:var(--gold);border:1px solid var(--gold);border-radius:6px;cursor:pointer">
             <i class="ti ti-link"></i> ربط
           </button>`
        : `<span style="color:var(--text-mid);font-size:12px">—</span>`;

    return `<tr>
      <td style="color:var(--text-mid);font-size:12px">${i + 1}</td>

      <!-- الاسم — قابل للتعديل للأدمن فقط -->
      <td><input type="text" value="${esc(u.name || '')}" placeholder="الاسم"
        style="border:none;border-bottom:1px solid var(--border);background:transparent;font-family:inherit;font-size:13px;width:100%;min-width:100px;padding:2px 4px;"
        ${currentUserRole !== 'admin' ? 'readonly disabled style="cursor:not-allowed;opacity:0.7"' : ''}
        onchange="userFieldUpdate('${u.id}','name',this.value)"/></td>

      <!-- الدور -->
      <td><select style="border:1px solid var(--border);border-radius:6px;font-family:inherit;font-size:12px;padding:2px 6px;background:var(--beige);"
          onchange="userFieldUpdate('${u.id}','role',this.value)">
        <option value="mateen"  ${u.role==='mateen'  ?'selected':''}>بنت متين</option>
        <option value="student" ${u.role==='student' ?'selected':''}>أصدقاء متين</option>
        <option value="teacher" ${u.role==='teacher' ?'selected':''}>معلمة</option>
        <option value="supervisor" ${u.role==='supervisor'?'selected':''}>مشرفة</option>
        <option value="admin"   ${u.role==='admin'   ?'selected':''}>إدارة</option>
      </select></td>

      <!-- البريد -->
      <td><input type="email" value="${esc(u.email || '')}" dir="ltr" placeholder="البريد"
        style="border:none;border-bottom:1px solid var(--border);background:transparent;font-family:inherit;font-size:12px;width:100%;min-width:130px;padding:2px 4px;color:var(--text-mid);"
        onchange="userFieldUpdate('${u.id}','email',this.value)"/></td>

      <!-- الجوال -->
      <td><input type="text" value="${esc(u.phone || '')}" dir="ltr" placeholder="الجوال"
        style="border:none;border-bottom:1px solid var(--border);background:transparent;font-family:inherit;font-size:12px;width:100%;min-width:90px;padding:2px 4px;"
        onchange="userFieldUpdate('${u.id}','phone',this.value)"/></td>

      <!-- السنة -->
      <td><input type="text" value="${esc(u.year || '')}" placeholder="السنة"
        style="border:none;border-bottom:1px solid var(--border);background:transparent;font-family:inherit;font-size:12px;width:60px;padding:2px 4px;text-align:center;"
        onchange="userFieldUpdate('${u.id}','year',this.value)"/></td>

      <!-- تاريخ التسجيل — للعرض فقط -->
      <td style="font-size:12px;color:var(--text-mid);white-space:nowrap">${createdAt}</td>

      <!-- الحالة -->
      <td><select style="border:1px solid var(--border);border-radius:6px;font-family:inherit;font-size:12px;padding:2px 6px;background:${statusBg};color:${statusColor};"
          onchange="userFieldUpdate('${u.id}','status',this.value)">
        <option value="active"    ${u.status==='active'    ?'selected':''}>✅ مفعّلة</option>
        <option value="pending"   ${u.status==='pending'   ?'selected':''}>⏳ معلقة</option>
        <option value="suspended" ${u.status==='suspended' ?'selected':''}>🚫 موقوفة</option>
      </select></td>

      <td>${linkCell}</td>
      <td style="white-space:nowrap;min-width:160px">${actionBtns}</td>
    </tr>`;
  }).join('');
};

window.adminOpenLinkModal = async (userId, userName) => {
  _pendingApproveId = userId;
  window._selectedLinkId = null;
  document.getElementById('linkModalSubtitle').textContent = 'اختاري طالبة لربطها بحساب: ' + userName;
  document.getElementById('linkSearch').value = '';
  renderLinkList(allStudents.filter(s => !s.archived));
  document.getElementById('linkModal').classList.add('show');
};

window.adminUnlinkStudent = async (userId, studentId) => {
  if (!confirm('فك الربط بين هذا الحساب وملف الطالبة؟')) return;
  await updateDoc(doc(db, 'students', studentId), { uid: '' });
  showToast('تم فك الربط');
};

window.suspendUser = async id => {
  if (!confirm('هل تريدين إيقاف هذا الحساب مؤقتاً؟')) return;
  await updateDoc(doc(db, 'users', id), { status: 'suspended' });
  showToast('تم إيقاف الحساب');
};

window.reactivateUser = async id => {
  await updateDoc(doc(db, 'users', id), { status: 'active' });
  showToast('✓ تم إعادة تفعيل الحساب');
};

window.deleteUserAccount = async (id, name) => {
  const label = name || 'هذا المستخدم';
  if (!confirm(`هل أنتِ متأكدة من حذف حساب "${label}" نهائياً؟\nلا يمكن التراجع عن هذا الإجراء.`)) return;
  if (!confirm(`تأكيد أخير: سيُحذف حساب "${label}" بشكل دائم.`)) return;

  try {
    showToast('جاري الحذف...');

    // مسح students + subcollections
    const studentRef  = doc(db, 'students', id);
    const studentSnap = await getDoc(studentRef);
    if (studentSnap.exists()) {
      for (const sub of ['sessions', 'grades']) {
        const snap = await getDocs(collection(db, 'students', id, sub));
        await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
      }
      await deleteDoc(studentRef);
    }

    // مسح conversations + messages
    const convSnap = await getDocs(
      query(collection(db, 'conversations'), where('participants', 'array-contains', id))
    );
    await Promise.all(convSnap.docs.map(async convDoc => {
      const msgs = await getDocs(collection(db, 'conversations', convDoc.id, 'messages'));
      await Promise.all(msgs.docs.map(m => deleteDoc(m.ref)));
      await deleteDoc(convDoc.ref);
    }));

    // مسح users/{id} — الـ Cloud Function هتمسح Auth تلقائياً
    await deleteDoc(doc(db, 'users', id));

    showToast(`✅ تم حذف حساب "${label}" نهائياً`);
  } catch(e) {
    console.error('خطأ في حذف الحساب:', e);
    showToast('❌ حدث خطأ: ' + (e.message || e), true);
  }
};




// ══════════════════════════════════════════════════════
//  إدارة الأخبار والمواعيد — Admin Panel
// ══════════════════════════════════════════════════════
let _editingNewsId  = null;
let _editingEventId = null;
let _currentNewsTab = 'news';

// ── تحميل الأخبار ──────────────────────────────────────
onSnapshot(query(collection(db,'news'), orderBy('createdAt','desc')), snap => {
  const el = document.getElementById('newsAdminList');
  if (!el) return;
  if (snap.empty) {
    el.innerHTML = '<div style="text-align:center;color:var(--text-mid);padding:24px;font-size:13px">لا توجد أخبار</div>';
    return;
  }
  el.innerHTML = snap.docs.map(d => {
    const n = d.data();
    const date = n.createdAt?.toDate?.()?.toLocaleDateString('ar-EG',{day:'numeric',month:'short',year:'numeric'}) || '';
    const vis = n.visibility === 'public'
      ? '<span style="background:#dcfce7;color:#15803d;font-size:11px;padding:2px 8px;border-radius:8px">🌐 للجميع</span>'
      : '<span style="background:#f1f5f9;color:#64748b;font-size:11px;padding:2px 8px;border-radius:8px">🔒 للمسجلات</span>';
    const pinBadge = n.pinned ? '<span style="background:#fef9c3;color:#854d0e;font-size:11px;padding:2px 8px;border-radius:8px">📌 مثبت</span>' : '';
    const roleLabels = { student: '🤝 أصدقاء متين', teacher: '👩‍🏫 معلمات', supervisor: '🧑‍💼 مشرفات', admin: '🛡️ أدمن' };
    const rolesBadge = (n.targetRoles && n.targetRoles.length)
      ? `<span style="background:#ede0cc;color:#5c3d2e;font-size:11px;padding:2px 8px;border-radius:8px">${n.targetRoles.map(r => roleLabels[r] || r).join('، ')}</span>`
      : '';
    return `<div style="background:var(--white);border:1px solid var(--border);border-radius:10px;padding:12px 14px">
      <div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:6px">
        <div style="flex:1">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
            <span style="font-size:12px;background:var(--beige2);padding:2px 8px;border-radius:6px">${n.tag||'خبر'}</span>
            ${vis} ${pinBadge} ${rolesBadge}
            <span style="font-size:11px;color:var(--text-mid);margin-right:auto">${date}</span>
          </div>
          <div style="font-weight:600;font-size:14px;color:var(--text-dark)">${n.title||''}</div>
          <div style="font-size:12.5px;color:var(--text-mid);margin-top:4px;line-height:1.6">${n.body||''}</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button onclick="openEditNewsModal('${d.id}')"
            style="padding:5px 10px;font-size:12px;background:transparent;border:1px solid var(--gold);color:var(--gold);border-radius:6px;cursor:pointer">
            <i class="ti ti-pencil"></i>
          </button>
          <button onclick="deleteAdminNews('${d.id}')"
            style="padding:5px 10px;font-size:12px;background:#fff0f0;color:#c0392b;border:1px solid #f5c6c6;border-radius:6px;cursor:pointer">
            <i class="ti ti-trash"></i>
          </button>
        </div>
      </div>
    </div>`;
  }).join('');
});

// ── تحميل المواعيد ────────────────────────────────────
onSnapshot(query(collection(db,'events'), orderBy('order','asc')), snap => {
  const el = document.getElementById('eventsAdminList');
  if (!el) return;
  if (snap.empty) {
    el.innerHTML = '<div style="text-align:center;color:var(--text-mid);padding:24px;font-size:13px">لا توجد مواعيد</div>';
    return;
  }
  el.innerHTML = snap.docs.map((d,i) => {
    const e = d.data();
    const dotColor = e.highlight ? '#c9a227' : '#2d6e45';
    return `<div style="display:flex;align-items:center;gap:10px;background:var(--white);border:1px solid var(--border);border-radius:10px;padding:10px 14px">
      <div style="width:12px;height:12px;border-radius:50%;background:${dotColor};flex-shrink:0"></div>
      <div style="flex:1">
        <div style="font-weight:600;font-size:13.5px">${e.label||e.title||''}</div>
        <div style="font-size:12px;color:var(--text-mid)">${e.date||''}</div>
      </div>
      <div style="display:flex;gap:6px">
        <button onclick="openEditEventModal('${d.id}')"
          style="padding:4px 9px;font-size:12px;background:transparent;border:1px solid var(--gold);color:var(--gold);border-radius:6px;cursor:pointer">
          <i class="ti ti-pencil"></i>
        </button>
        <button onclick="deleteAdminEvent('${d.id}')"
          style="padding:4px 9px;font-size:12px;background:#fff0f0;color:#c0392b;border:1px solid #f5c6c6;border-radius:6px;cursor:pointer">
          <i class="ti ti-trash"></i>
        </button>
      </div>
    </div>`;
  }).join('');
});

// ── تبديل التابز ──────────────────────────────────────
window.switchNewsTab = tab => {
  _currentNewsTab = tab;
  document.getElementById('newsTabContent').style.display   = tab === 'news'   ? '' : 'none';
  document.getElementById('eventsTabContent').style.display = tab === 'events' ? '' : 'none';
  const nb = document.getElementById('newsTabBtn');
  const eb = document.getElementById('eventsTabBtn');
  nb.style.color       = tab==='news'   ? 'var(--green-dark)' : 'var(--text-mid)';
  nb.style.borderBottom= tab==='news'   ? '2px solid var(--green-dark)' : '2px solid transparent';
  eb.style.color       = tab==='events' ? 'var(--green-dark)' : 'var(--text-mid)';
  eb.style.borderBottom= tab==='events' ? '2px solid var(--green-dark)' : '2px solid transparent';
};

// ── Modals فتح ────────────────────────────────────────
window.openAddNewsModal = () => {
  _editingNewsId = null;
  document.getElementById('adminNewsModalTitle').textContent = 'خبر جديد';
  document.getElementById('anTitle').value = '';
  document.getElementById('anBody').value  = '';
  document.getElementById('anTag').value   = '📢 إعلان';
  document.getElementById('anVisibility').value = 'public';
  document.getElementById('anPinned').checked   = false;
  document.querySelectorAll('.an-role-check').forEach(cb => cb.checked = false);
  anToggleRolesBox();
  document.getElementById('adminNewsModal').classList.add('show');
};

// صندوق اختيار الأدوار يظهر بس لما الخبر "للمسجلات فقط" — الزوار (public) مفيش لهم دور أصلاً
window.anToggleRolesBox = () => {
  const box = document.getElementById('anRolesBox');
  box.style.display = document.getElementById('anVisibility').value === 'members' ? 'flex' : 'none';
};

window.openEditNewsModal = async id => {
  const snap = await getDoc(doc(db,'news',id));
  if (!snap.exists()) return;
  const n = snap.data();
  _editingNewsId = id;
  document.getElementById('adminNewsModalTitle').textContent = 'تعديل الخبر';
  document.getElementById('anTitle').value       = n.title      || '';
  document.getElementById('anBody').value        = n.body       || '';
  document.getElementById('anTag').value         = n.tag        || '📢 إعلان';
  document.getElementById('anVisibility').value  = n.visibility || 'public';
  document.getElementById('anPinned').checked    = n.pinned     || false;
  const targetRoles = n.targetRoles || [];
  document.querySelectorAll('.an-role-check').forEach(cb => cb.checked = targetRoles.includes(cb.value));
  anToggleRolesBox();
  document.getElementById('adminNewsModal').classList.add('show');
};

window.submitAdminNews = async () => {
  const title      = document.getElementById('anTitle').value.trim();
  const body       = document.getElementById('anBody').value.trim();
  const tag        = document.getElementById('anTag').value;
  const visibility = document.getElementById('anVisibility').value;
  const pinned     = document.getElementById('anPinned').checked;
  // فاضي = يوصل لكل الأدوار (زي السلوك الافتراضي القديم قبل الميزة دي)
  const targetRoles = visibility === 'members'
    ? [...document.querySelectorAll('.an-role-check:checked')].map(cb => cb.value)
    : [];
  if (!title) { showToast('أدخلي عنوان الخبر','err'); return; }
  if (_editingNewsId) {
    await updateDoc(doc(db,'news',_editingNewsId), {title,body,tag,visibility,pinned,targetRoles,roleKeys:roleKeysOf(targetRoles)});
    showToast('✅ تم تحديث الخبر');
  } else {
    await addDoc(collection(db,'news'), {title,body,tag,visibility,pinned,targetRoles,roleKeys:roleKeysOf(targetRoles), createdAt: serverTimestamp()});
    showToast('✅ تم نشر الخبر');
  }
  document.getElementById('adminNewsModal').classList.remove('show');
};

window.deleteAdminNews = async id => {
  if (!confirm('حذف هذا الخبر نهائياً؟')) return;
  await deleteDoc(doc(db,'news',id));
  showToast('تم الحذف');
};

// ── Events CRUD ───────────────────────────────────────
window.openAddEventModal = () => {
  _editingEventId = null;
  document.getElementById('adminEventModalTitle').textContent = 'موعد مهم جديد';
  document.getElementById('aeName').value      = '';
  document.getElementById('aeDate').value      = '';
  document.getElementById('aeHighlight').checked = false;
  document.getElementById('adminEventModal').classList.add('show');
};

window.openEditEventModal = async id => {
  const snap = await getDoc(doc(db,'events',id));
  if (!snap.exists()) return;
  const e = snap.data();
  _editingEventId = id;
  document.getElementById('adminEventModalTitle').textContent = 'تعديل الموعد';
  document.getElementById('aeName').value        = e.label     || '';
  document.getElementById('aeDate').value        = e.date      || '';
  document.getElementById('aeHighlight').checked = e.highlight || false;
  document.getElementById('adminEventModal').classList.add('show');
};

window.submitAdminEvent = async () => {
  const label     = document.getElementById('aeName').value.trim();
  const date      = document.getElementById('aeDate').value.trim();
  const highlight = document.getElementById('aeHighlight').checked;
  if (!label) { showToast('أدخلي اسم الموعد','err'); return; }
  if (_editingEventId) {
    await updateDoc(doc(db,'events',_editingEventId), {label,date,highlight});
    showToast('✅ تم تحديث الموعد');
  } else {
    const snap = await getDocs(collection(db,'events'));
    await addDoc(collection(db,'events'), {label,date,highlight, order: snap.size});
    showToast('✅ تمت إضافة الموعد');
  }
  document.getElementById('adminEventModal').classList.remove('show');
};

window.deleteAdminEvent = async id => {
  if (!confirm('حذف هذا الموعد؟')) return;
  await deleteDoc(doc(db,'events',id));
  showToast('تم الحذف');
};

// ── تفعيل قسم الأخبار عند الفتح ─────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const newsHead = document.querySelector('#newsSection .section-head');
  if (newsHead) newsHead.style.cursor = 'pointer';
});

// إعادة render عند تغيير حجم الScreen (Mobile ↔ Desktop)
window.addEventListener("resize", () => {
  if (allStudents.length) renderStudents(allStudents);
});






// ══════════════════════════════════════════════════════════════
//  Add اختبار جماعي
// ══════════════════════════════════════════════════════════════
window.openBulkGradeModal = () => {
  const modal = document.getElementById('bulkGradeModal');
  modal.style.display = 'flex';
  document.getElementById('bgExistingExam').innerHTML = '<option value="">— اختبار جديد —</option>';
  renderBGStudents();
};

window.closeBulkGradeModal = () => {
  document.getElementById('bulkGradeModal').style.display = 'none';
};

// لما تختار مادة، نجيب كل الاختبارات الموجودة بالفعل لنفس المادة عند أي طالبة،
// عشان تختاري منهم بدل ما تكتبي اسم جديد يمكن يختلف عن التسمية القديمة ويتحسب
// كاختبار منفصل غلط في جدول الإحصائيات
window.bgLoadExistingExams = async () => {
  const subject = document.getElementById('bgSubject').value;
  const sel = document.getElementById('bgExistingExam');

  if (!subject) { sel.innerHTML = '<option value="">— اختبار جديد —</option>'; return; }

  sel.disabled = true;
  sel.innerHTML = '<option value="">جارٍ التحميل...</option>';

  try {
    const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
    const examMap = new Map();
    await Promise.all(students.map(async s => {
      const snap = await getDocs(collection(db, 'students', s.id, 'grades'));
      snap.docs.forEach(d => {
        const g = d.data();
        if (g.subject !== subject) return;
        if ((g.addType || 'subjectTotal') === 'overallBonus') return;
        const key = g.label || 'اختبار';
        if (!examMap.has(key)) {
          examMap.set(key, { label: key, total: g.total || 100, addType: g.addType || 'subjectTotal' });
        }
      });
    }));

    const exams = [...examMap.values()];
    sel.innerHTML = '<option value="">— اختبار جديد —</option>' +
      exams.map(e => `<option value="${esc(e.label)}" data-total="${e.total}" data-addtype="${e.addType}">${esc(e.label)}</option>`).join('');
  } catch (err) {
    console.error('bgLoadExistingExams error:', err);
    sel.innerHTML = '<option value="">— اختبار جديد —</option>';
  } finally {
    sel.disabled = false;
  }
};

window.bgApplyExistingExam = () => {
  const sel = document.getElementById('bgExistingExam');
  const opt = sel.options[sel.selectedIndex];
  if (!opt || !opt.value) return; // "اختبار جديد" — سيبي حقول الاسم/الدرجة/النوع زي ما هي
  document.getElementById('bgLabel').value   = opt.value;
  document.getElementById('bgTotal').value   = opt.dataset.total || 100;
  document.getElementById('bgAddType').value = opt.dataset.addtype || 'subjectTotal';
};

function renderBGStudents() {
  const list = document.getElementById('bgStudentsList');
  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  list.innerHTML = students.map(s => `
    <div style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border)">
      <input type="checkbox" class="bg-check" data-id="${s.id}" data-name="${esc(s.name||'')}" checked style="width:16px;height:16px;cursor:pointer"/>
      <span style="flex:1;font-size:13px;font-weight:600">${esc(s.name||'—')}</span>
      <input type="number" class="bg-score" data-id="${s.id}" placeholder="الدرجة"
        style="width:80px;border:1px solid var(--border);border-radius:7px;padding:5px 8px;font-family:inherit;font-size:13px;text-align:center"/>
    </div>
  `).join('');
}

window.bgSelectAll = () => document.querySelectorAll('.bg-check').forEach(cb => cb.checked = true);
window.bgClearAll  = () => document.querySelectorAll('.bg-check').forEach(cb => cb.checked = false);

// ── استيراد الدرجات من ملف Excel ────────────────────────────
let bgImportRows = [];
let bgActiveStudents = [];

function normalizeName(name) {
  return (name || '')
    .replace(/[أإآا]/g, 'ا')       // توحيد الألف
    .replace(/[ةه]/g, 'ه')          // توحيد التاء المربوطة
    .replace(/ى/g, 'ي')              // توحيد الألف المقصورة
    .replace(/[\u064B-\u065F]/g, '') // إزالة التشكيل
    .replace(/\s+/g, '')             // إزالة المسافات
    .trim();
}

function firstNameNormalized(name) {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  return normalizeName(first);
}

window.importExcelGrades = async () => {
  const fileInput = document.getElementById('bgExcelFile');
  const file = fileInput.files[0];
  if (!file) { showToast('اختاري ملف أولاً'); return; }

  try {
    const { read, utils } = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const data = await file.arrayBuffer();
    const workbook = read(data, { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = utils.sheet_to_json(sheet, { defval: '' });

    if (!rows.length) { showToast('الملف فارغ'); return; }

    const keys = Object.keys(rows[0]);
    // تنضيف رموز مخفية (RTL/LTR marks, zero-width, BOM) بتضيفها جوجل شيتس أحيانًا في العناوين
    const clean = k => String(k).replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '').trim();
    const isTimestampCol = k => /timestamp|الطابع\s*الزمني|طابع\s*زمني/i.test(clean(k));
    const looksNumeric = v => v !== '' && !isNaN(Number(v));

    let nameKey  = keys.find(k => /اسم|name/i.test(clean(k)) && !isTimestampCol(k));
    let scoreKey = keys.find(k => /score|درجة|الدرجه|نتيجة/i.test(clean(k)) && !isTimestampCol(k));

    // Fallback: مفيش عنوان مطابق — نلاقي عمود قيمه نص (مش رقم) للاسم، وعمود قيمه رقم للدرجة
    if (!nameKey) {
      nameKey = keys.find(k => !isTimestampCol(k) && k !== scoreKey &&
        rows.slice(0, 5).some(r => r[k] !== '' && !looksNumeric(r[k])));
    }
    if (!scoreKey) {
      scoreKey = keys.find(k => !isTimestampCol(k) && k !== nameKey &&
        rows.slice(0, 5).every(r => looksNumeric(r[k]) || r[k] === ''));
    }

    if (!nameKey || !scoreKey) { showToast('لم يتم التعرف على أعمدة الاسم أو الدرجة في الملف'); return; }

    bgActiveStudents = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);

    // خرائط المطابقة: بالاسم الكامل، وبأول اسم
    const fullNameMap = new Map();
    const firstNameMap = new Map();
    bgActiveStudents.forEach(s => {
      fullNameMap.set(normalizeName(s.name), s);
      const fn = firstNameNormalized(s.name);
      if (!firstNameMap.has(fn)) firstNameMap.set(fn, []);
      firstNameMap.get(fn).push(s);
    });

    bgImportRows = rows.map(row => {
      const rawName = String(row[nameKey] || '').trim();
      if (!rawName) return null;
      const score = Number(row[scoreKey]) || 0;

      const exact = fullNameMap.get(normalizeName(rawName));
      if (exact) {
        return { rawName, score, studentId: exact.id, matchType: 'exact', include: true };
      }

      const candidates = firstNameMap.get(firstNameNormalized(rawName)) || [];
      if (candidates.length === 1) {
        // اسم أول متطابق مع طالبة واحدة بس — مطابقة محتملة تحتاج تأكيدك
        return { rawName, score, studentId: candidates[0].id, matchType: 'suggested', include: true };
      }
      if (candidates.length > 1) {
        // أكتر من طالبة بنفس أول اسم — لازم تختاري إنتِ
        return { rawName, score, studentId: null, matchType: 'ambiguous', include: false };
      }
      // مفيش أي تطابق
      return { rawName, score, studentId: null, matchType: 'none', include: false };
    }).filter(Boolean);

    renderBGPreview();
    document.getElementById('bgPreviewSection').style.display = 'block';

    const exact = bgImportRows.filter(r => r.matchType === 'exact').length;
    const needsReview = bgImportRows.filter(r => r.matchType !== 'exact').length;
    showToast(`تم استيراد ${bgImportRows.length} صف — ${exact} تطابقت تلقائيًا${needsReview ? `، و${needsReview} محتاجة مراجعتك` : ''}`);
  } catch (e) {
    console.error('importExcelGrades error:', e);
    showToast('حدث خطأ أثناء قراءة الملف: ' + e.message);
  }
};

function buildStudentOptions(selectedId) {
  const activeStudents = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
  const sorted = [...activeStudents].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  return `<option value="">— اختاري الطالبة —</option>` +
    sorted.map(s => `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
}

function renderBGPreview() {
  const tbody = document.getElementById('bgPreviewBody');
  tbody.innerHTML = bgImportRows.map((r, i) => {
    const needsReview = r.matchType !== 'exact';
    const rowBg = r.matchType === 'exact' ? '' : r.matchType === 'none' ? ';background:rgba(192,57,43,0.06)' : ';background:rgba(201,162,39,0.08)';

    const statusLabel = {
      exact:     '<span style="color:#2e8b57">✅ تطابق تام</span>',
      suggested: '<span style="color:#c9852b">🔶 راجعي التطابق</span>',
      ambiguous: '<span style="color:#c9852b">🔶 أكتر من احتمال</span>',
      none:      '<span style="color:#c0392b">❌ اختاري يدويًا</span>',
    }[r.matchType];

    const nameCell = needsReview
      ? `<div style="font-weight:600;margin-bottom:4px">${esc(r.rawName)}</div>
         <select onchange="bgSelectStudent(${i}, this.value)" style="width:100%;border:1px solid var(--border);border-radius:6px;padding:3px 6px;font-family:inherit;font-size:11px">
           ${buildStudentOptions(r.studentId)}
         </select>`
      : `${esc(r.rawName)}`;

    return `
    <tr style="border-bottom:1px solid var(--border)${rowBg}">
      <td style="padding:6px 8px">
        <input type="checkbox" ${r.include ? 'checked' : ''} onchange="bgToggleRow(${i}, this.checked)" style="margin-left:6px;vertical-align:top" ${r.studentId ? '' : 'disabled'}/>
        ${nameCell}
      </td>
      <td style="padding:6px 8px;text-align:center;vertical-align:top">
        <input type="number" value="${r.score}" min="0" onchange="bgUpdateRowScore(${i}, this.value)"
          style="width:60px;border:1px solid var(--border);border-radius:6px;padding:3px 6px;text-align:center;font-family:inherit;font-size:12px"/>
      </td>
      <td style="padding:6px 8px;text-align:center;vertical-align:top">${statusLabel}</td>
    </tr>
  `;
  }).join('');

  const exact = bgImportRows.filter(r => r.matchType === 'exact').length;
  const resolved = bgImportRows.filter(r => r.studentId).length;
  document.getElementById('bgMatchCount').textContent =
    `✅ ${exact} تطابق تلقائي | 🔶 ${resolved - exact} اتأكدت يدويًا | ❌ ${bgImportRows.length - resolved} لسه محتاجة اختيار`;
}

window.bgToggleRow = (i, checked) => { if (bgImportRows[i]) bgImportRows[i].include = checked; };
window.bgUpdateRowScore = (i, val) => { if (bgImportRows[i]) bgImportRows[i].score = Number(val) || 0; };

window.bgSelectStudent = (i, studentId) => {
  if (!bgImportRows[i]) return;
  bgImportRows[i].studentId = studentId || null;
  bgImportRows[i].include = !!studentId;
  renderBGPreview();
};

window.clearExcelImport = () => {
  bgImportRows = [];
  document.getElementById('bgPreviewSection').style.display = 'none';
  document.getElementById('bgExcelFile').value = '';
};

// تطبيق الدرجات المستوردة (بعد المراجعة) على قايمة الطالبات تحت
window.applyExcelImport = () => {
  const toApply = bgImportRows.filter(r => r.studentId && r.include);
  const pending = bgImportRows.filter(r => !r.studentId);
  if (!toApply.length) { showToast('لا يوجد صفوف جاهزة للتطبيق — راجعي الاختيارات أولاً'); return; }

  // نلغي تحديد كل الطالبات أولاً، بعدين نحدد بس اللي جايين من الملف
  document.querySelectorAll('.bg-check').forEach(cb => cb.checked = false);

  toApply.forEach(r => {
    const cb = document.querySelector(`.bg-check[data-id="${r.studentId}"]`);
    const scoreInput = document.querySelector(`.bg-score[data-id="${r.studentId}"]`);
    if (cb) cb.checked = true;
    if (scoreInput) scoreInput.value = r.score;
  });

  showToast(`✅ تم تطبيق درجات ${toApply.length} طالبة على القائمة${pending.length ? ` — لسه ${pending.length} محتاجة اختيار يدوي` : ''} — راجعيها ثم اضغطي "حفظ الدرجات"`);
};

window.saveBulkGrades = async () => {
  const label   = document.getElementById('bgLabel').value.trim();
  const subject = document.getElementById('bgSubject').value;
  const total   = Number(document.getElementById('bgTotal').value);
  const addType = document.getElementById('bgAddType')?.value || 'subjectTotal';

  if (!label) { showToast('أدخلي اسم الاختبار'); return; }
  if (addType === 'subjectTotal' && !total) {
    showToast('أدخلي الدرجة الكلية — لازمة عشان تدخل في حساب توتال المادة');
    return;
  }
  if (!subject && (addType === 'subjectTotal' || addType === 'subjectBonus')) {
    showToast('لازم تختاري المادة، وإلا الدرجة مش هتظهر في إحصائيات أي مادة');
    return;
  }

  const checked = [...document.querySelectorAll('.bg-check:checked')];
  if (!checked.length) { showToast('اختاري طالبة واحدة على الأقل'); return; }

  const btn = document.querySelector('#bulkGradeModal .m-btn') ||
    document.querySelector('[onclick="saveBulkGrades()"]');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    await Promise.all(checked.map(async cb => {
      const sid   = cb.dataset.id;
      const score = Number(document.querySelector(`.bg-score[data-id="${sid}"]`)?.value || 0);
      const payload = { label, subject, score, addType, level: await resolveLevel(db, sid), createdAt: serverTimestamp() };
      if (addType === 'subjectTotal') payload.total = total; // البونص مالوش توتال ثابت خالص
      return addDoc(collection(db, 'students', sid, 'grades'), payload);
    }));
    showToast(`✅ تم حفظ الدرجات لـ ${checked.length} طالبة`);
    closeBulkGradeModal();
  } catch(e) {
    showToast('خطأ: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ الدرجات'; }
  }
};

// ── تعديل حقل في حساب مستخدم مباشرة من الجدول ────────────
window.userFieldUpdate = async (uid, field, value) => {
  // الأدمن فقط يقدر يعدل
  if (currentUserRole !== 'admin') {
    console.warn('ليس لديك صلاحية التعديل');
    return;
  }
  try {
    if (field === 'name') {
      value = String(value || '').trim();
      if (!value) { alert('الاسم لا يمكن أن يكون فارغاً'); filterUsersTable(); return; }
    }
    await updateDoc(doc(db, 'users', uid), { [field]: value });
    // تغيير الاسم يشمل ملف الطالبة المرتبط (الإحصائيات والحضور والشهادات بتقرأ من students)
    if (field === 'name') {
      try {
        const ids = new Set();
        const us = await getDoc(doc(db, 'users', uid));
        if (us.exists() && us.data().linkedStudentId) ids.add(us.data().linkedStudentId);
        const linked = await getDocs(query(collection(db, 'students'), where('uid', '==', uid)));
        linked.docs.forEach(d => ids.add(d.id));
        await Promise.all([...ids].map(id => updateDoc(doc(db, 'students', id), { name: value })));
      } catch (e) { console.warn('تعذّر تحديث اسم ملف الطالبة المرتبط:', e); }
    }
    if (field === 'role' || field === 'status') {
      filterUsersTable();
    }
  } catch(e) {
    console.error('userFieldUpdate error:', e);
    alert('حدث خطأ أثناء الحفظ');
  }
};

// ── طلبات حذف الحسابات ────────────────────────────────────
async function loadDeletionRequests() {
  const container = document.getElementById('deletionRequestsContainer');
  const badge     = document.getElementById('deletionBadge');
  try {
    const snap = await getDocs(query(
      collection(db, 'deletionRequests'),
      where('status', '==', 'pending')
    ));

    if (snap.empty) {
      container.innerHTML = '<div class="empty-state"><i class="ti ti-inbox"></i> لا توجد طلبات حذف حالياً</div>';
      badge.style.display = 'none';
      return;
    }

    badge.textContent = snap.size;
    badge.style.display = 'inline-block';

    const roleLabels = { mateen:'بنت متين', student:'أصدقاء متين', teacher:'معلمة', supervisor:'مشرفة', admin:'إدارة' };

    container.innerHTML = snap.docs.map(d => {
      const r = { id: d.id, ...d.data() };
      const date = r.requestedAt ? new Date(r.requestedAt.seconds*1000).toLocaleDateString('ar-EG') : '—';
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border:1px solid var(--border);border-radius:12px;margin-bottom:10px;background:var(--white)">
          <div>
            <div style="font-weight:700;color:var(--green-dark)">${esc(r.name||'—')}</div>
            <div style="font-size:12px;color:var(--text-mid)">${esc(r.email||'')} · ${roleLabels[r.role]||r.role||''} · طلبت بتاريخ ${date}</div>
          </div>
          <div style="display:flex;gap:8px">
            <button onclick="approveDeletion('${r.id}','${r.uid}')"
              style="background:#c0392b;color:#fff;border:none;border-radius:8px;padding:7px 16px;font-family:inherit;cursor:pointer;font-size:13px">
              <i class="ti ti-trash"></i> موافقة وحذف
            </button>
            <button onclick="rejectDeletion('${r.id}')"
              style="background:var(--beige2);color:var(--text-dark);border:1px solid var(--border);border-radius:8px;padding:7px 16px;font-family:inherit;cursor:pointer;font-size:13px">
              رفض
            </button>
          </div>
        </div>`;
    }).join('');
  } catch(e) {
    console.error('loadDeletionRequests:', e);
    container.innerHTML = '<div class="empty-state"><i class="ti ti-alert-triangle"></i> حدث خطأ أثناء التحميل</div>';
  }
}

window.approveDeletion = async (reqId, uid) => {
  if (!confirm('سيتم حذف الحساب وكل بياناته نهائياً. متأكدة؟')) return;
  try {
    await fullDeleteUser(uid);
    await deleteDoc(doc(db, 'deletionRequests', reqId));
    showToast('✅ تم حذف الحساب بناءً على الطلب');
    loadDeletionRequests();
  } catch(e) {
    console.error('approveDeletion:', e);
    alert('حدث خطأ أثناء الحذف');
  }
};

window.rejectDeletion = async (reqId) => {
  if (!confirm('رفض طلب الحذف؟')) return;
  await updateDoc(doc(db, 'deletionRequests', reqId), { status: 'rejected' });
  showToast('تم رفض الطلب');
  loadDeletionRequests();
};

// ════════════════════════════════════════════════════════════════
// حذف اختبار جماعي من عند كل الطالبات
window.openDeleteExamModal = async () => {
  const modal = document.getElementById('deleteExamModal');
  const list  = document.getElementById('examListToDelete');
  if (!modal) { alert('المودال مش موجود'); return; }
  
  modal.style.display = 'flex';
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ التحميل...</div>';

  try {
    // جيب كل الطالبات وكل الاختبارات بتاعتهم
    const studSnap = await getDocs(collection(db, 'students'));
    const examMap = {}; // { label_subject: [ {studentId, gradeId, studentName, score, active} ] }

    await Promise.all(studSnap.docs.filter(sDoc => !sDoc.data().archived).map(async sDoc => {
      const gradesSnap = await getDocs(collection(db, 'students', sDoc.id, 'grades'));
      gradesSnap.docs.forEach(g => {
        const data = g.data();
        const key = `${data.label || 'اختبار'}|||${data.subject || ''}`;
        if (!examMap[key]) {
          examMap[key] = [];
          examMap[key].meta = { total: data.total || 0, addType: data.addType || 'subjectTotal', active: data.active !== false };
        }
        examMap[key].push({
          studentId: sDoc.id, gradeId: g.id,
          studentName: sDoc.data().name || '—',
          score: data.score, active: data.active !== false,
        });
      });
    }));

    if (Object.keys(examMap).length === 0) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">لا توجد اختبارات</div>';
      return;
    }

    list.innerHTML = Object.entries(examMap).map(([key, entries]) => {
      const [label, subject] = key.split('|||');
      const isBonusType = ['subjectBonus', 'overallBonus', 'bonus'].includes(entries.meta.addType);
      const isActive = entries.meta.active;
      return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:${isActive ? 'rgba(92,61,46,0.05)' : 'rgba(150,150,150,0.08)'};border-radius:10px;border:1px solid var(--border);margin-bottom:8px;opacity:${isActive ? '1' : '0.6'}">
        <div>
          <div style="font-size:13px;font-weight:700">${esc(label)}${!isActive ? ' <span style="color:#999;font-weight:400">(مطفي مؤقتًا)</span>' : ''}</div>
          ${subject ? `<div style="font-size:11px;color:var(--text-mid)">${esc(subject)}</div>` : `<div style="font-size:11px;color:#c0392b">⚠️ بدون مادة محددة — مش هيظهر في إحصائيات أي مادة</div>`}
          <div style="font-size:11px;color:var(--text-mid)">📊 ${entries.length} طالبة</div>
        </div>
        <div style="display:flex;align-items:center;flex-shrink:0">
          ${isBonusType ? `<button onclick="toggleBulkExamActive('${encodeURIComponent(key)}')" title="${isActive ? 'إطفاء مؤقت' : 'تشغيل تاني'}" style="background:none;border:1px solid ${isActive ? '#c9852b' : '#1e8449'};color:${isActive ? '#c9852b' : '#1e8449'};border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap;margin-inline-end:6px">
            <i class="ti ti-power"></i> ${isActive ? 'إطفاء' : 'تشغيل'}
          </button>` : ''}
          <button onclick="openEditExamModal('${encodeURIComponent(key)}')" style="background:none;border:1px solid var(--green-dark);color:var(--green-dark);border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap;margin-inline-end:6px">
            <i class="ti ti-pencil"></i> تعديل
          </button>
          <button onclick="deleteBulkExam('${encodeURIComponent(key)}')" style="background:none;border:1px solid #e74c3c;color:#e74c3c;border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap">
            <i class="ti ti-trash"></i> حذف
          </button>
        </div>
      </div>`;
    }).join('');

    // حفظ examMap للاستخدام لاحقاً
    window._examMapCache = examMap;
  } catch(e) {
    list.innerHTML = `<div style="color:#e74c3c;font-size:13px;padding:20px">❌ خطأ: ${e.message}</div>`;
    console.error('openDeleteExamModal:', e);
  }
};

window.toggleBulkExamActive = async (encodedKey) => {
  const key = decodeURIComponent(encodedKey);
  const entries = window._examMapCache?.[key];
  if (!entries || !entries.length) { alert('مفيش بيانات'); return; }

  const newActive = !entries.meta.active;
  try {
    await Promise.all(entries.map(({ studentId, gradeId }) =>
      updateDoc(doc(db, 'students', studentId, 'grades', gradeId), { active: newActive })
    ));
    showToast?.(newActive ? '✅ الاختبار اشتغل تاني وبيتحسب في الدرجات' : '⏸️ الاختبار اتوقف مؤقتًا ومش بيتحسب في الدرجات');
    openDeleteExamModal(); // إعادة تحميل القايمة
  } catch (e) {
    showToast?.('❌ خطأ: ' + e.message);
    console.error('toggleBulkExamActive:', e);
  }
};

window.openEditExamModal = async (encodedKey) => {
  const key = decodeURIComponent(encodedKey);
  const [label, subject] = key.split('|||');
  const entries = window._examMapCache?.[key];
  if (!entries || !entries.length) { alert('مفيش بيانات'); return; }
  const meta = entries.meta || { total: 0, addType: 'subjectTotal' };

  // ملء قايمة المواد
  try {
    const subjects = await loadSubjectsFor('inExams');
    const sel = document.getElementById('eeSubject');
    sel.innerHTML = '<option value="">— اختاري المادة —</option>' + subjects.map(s => `<option>${s}</option>`).join('');
  } catch (e) { console.error('loadSubjectsFor:', e); }

  document.getElementById('eeLabel').value   = label;
  document.getElementById('eeSubject').value = subject || '';
  document.getElementById('eeTotal').value   = meta.total || '';
  document.getElementById('eeAddType').value = meta.addType || 'subjectTotal';
  // طالبات غير مؤرشفات وملهمش درجة في الاختبار ده خالص (مش موجودة في entries أصلًا)
  const presentIds = new Set(entries.map(e => e.studentId));
  const missing = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived && !presentIds.has(s.id));

  document.getElementById('eeAffectedNote').textContent =
    `التعديل هيتطبق على درجات ${entries.length} طالبة لهذا الاختبار` +
    (missing.length ? ` — ⚠️ ${missing.length} طالبة غير مؤرشفة ملهاش درجة في الاختبار ده خالص، هتلاقيها في آخر القايمة تحت وتقدري تضيفي درجتها` : '');

  const scoresList = document.getElementById('eeScoresList');
  if (scoresList) {
    const dayTimeOf = (studentId) => {
      const st = allStudents.find(x => x.id === studentId);
      if (!st) return '';
      return [st.day, st.hour ? `${st.hour} ${st.ampm || ''}` : ''].filter(Boolean).join(' — ');
    };

    const existingRows = [...entries].map(e => ({ studentId: e.studentId, gradeId: e.gradeId, studentName: e.studentName, score: e.score, isNew: false }));
    const missingRows  = missing.map(s => ({ studentId: s.id, gradeId: '', studentName: s.name || '—', score: '', isNew: true }));
    const allRows = [...existingRows, ...missingRows];

    // اكتشاف الأسماء المكررة عشان نضيف جنبها تمييز (يوم/معاد الحصة) يفرّق بين طالبتين بنفس الاسم
    const nameCounts = {};
    allRows.forEach(r => { nameCounts[r.studentName] = (nameCounts[r.studentName] || 0) + 1; });

    scoresList.innerHTML = allRows
      .sort((a, b) => (a.studentName || '').localeCompare(b.studentName || '', 'ar'))
      .map(e => {
        const isDup = nameCounts[e.studentName] > 1;
        const tag = isDup ? dayTimeOf(e.studentId) : '';
        return `
        <div class="ee-score-row" data-name="${esc(e.studentName)}" style="display:flex;align-items:center;justify-content:space-between;font-size:13px;gap:8px">
          <label style="display:flex;align-items:center;justify-content:space-between;flex:1;gap:8px">
            <span>
              ${esc(e.studentName)}${e.isNew ? ' <span style="color:#c9852b">(لا توجد درجة)</span>' : ''}
              ${isDup ? `<span title="فيه أكتر من طالبة بنفس الاسم" style="display:inline-block;margin-inline-start:6px;font-size:10px;background:#fdf3e3;color:#a9720f;border-radius:10px;padding:1px 8px">⚠️ ${esc(tag || 'اسم مكرر')}</span>` : ''}
            </span>
            <input type="number" class="ee-score" data-grade-id="${e.gradeId}" data-student-id="${e.studentId}"
              value="${e.score ?? ''}"
              style="width:80px;border:1px solid ${e.isNew ? '#c9852b' : 'var(--border)'};border-radius:6px;padding:4px 8px;text-align:center">
          </label>
          ${isDup ? `<button type="button" onclick="removeExamScoreRow(this,'${e.gradeId}','${e.studentId}')" title="احذفي الصف ده" style="background:none;border:none;color:#e74c3c;cursor:pointer;font-size:15px;padding:2px 4px">🗑️</button>` : ''}
        </div>`;
      }).join('');
  }

  window._editingExamKey = key;
  document.getElementById('editExamModal').style.display = 'flex';
};

// حذف صف طالبة من قايمة الدرجات جوه مودال التعديل (مفيدة للأسماء المكررة)
// لو الصف ده كان درجة حقيقية محفوظة، بيتحذف من قاعدة البيانات كمان مش بس من الشاشة
window.removeExamScoreRow = async (btn, gradeId, studentId) => {
  if (!confirm('تأكيد حذف الصف ده؟')) return;
  if (gradeId) {
    try {
      await deleteDoc(doc(db, 'students', studentId, 'grades', gradeId));
    } catch (e) {
      alert('حصل خطأ أثناء الحذف: ' + e.message);
      return;
    }
  }
  btn.closest('.ee-score-row')?.remove();
};

window.saveEditExam = async () => {
  const key = window._editingExamKey;
  const entries = window._examMapCache?.[key];
  if (!entries || !entries.length) { alert('مفيش بيانات'); return; }

  const newLabel   = document.getElementById('eeLabel').value.trim();
  const newSubject = document.getElementById('eeSubject').value;
  const newTotal   = Number(document.getElementById('eeTotal').value);
  const newAddType = document.getElementById('eeAddType').value;

  if (!newLabel) { showToast('أدخلي اسم الاختبار'); return; }
  if (newAddType === 'subjectTotal' && !newTotal) {
    showToast('أدخلي الدرجة الكلية — لازمة عشان تدخل في حساب توتال المادة');
    return;
  }
  if (!newSubject && (newAddType === 'subjectTotal' || newAddType === 'subjectBonus')) {
    showToast('لازم تختاري المادة، وإلا الدرجة مش هتظهر في إحصائيات أي مادة');
    return;
  }

  // ما نسمحش بالحفظ لو لسه فيه أسماء مكررة (لازم تتحل الأول بزرار الحذف)، أو لو فيه خانة درجة فاضية
  const rowNames = [...document.querySelectorAll('.ee-score-row')].map(r => r.dataset.name);
  const dupNames = [...new Set(rowNames.filter((n, i) => rowNames.indexOf(n) !== i))];
  if (dupNames.length) {
    showToast(`لسه فيه أسماء مكررة (${dupNames.join('، ')}) — احذفي الصف الغلط الأول قبل الحفظ`);
    return;
  }
  const emptyInputs = [...document.querySelectorAll('.ee-score')].filter(i => i.value.trim() === '');
  if (emptyInputs.length) {
    showToast(`فيه ${emptyInputs.length} طالبة من غير درجة — اكتبي درجتها أو احذفي صفها قبل الحفظ`);
    return;
  }

  try {
    const scoreInputs = [...document.querySelectorAll('.ee-score')];
    await Promise.all(scoreInputs.map(async input => {
      const gradeId   = input.dataset.gradeId;
      const studentId = input.dataset.studentId;
      const raw = input.value;

      if (gradeId) {
        // درجة موجودة أصلًا — تعديل
        const payload = { label: newLabel, subject: newSubject, addType: newAddType };
        payload.total = newAddType === 'subjectTotal' ? newTotal : deleteField();
        if (raw !== '') payload.score = Number(raw);
        return updateDoc(doc(db, 'students', studentId, 'grades', gradeId), payload);
      }

      // طالبة ملهاش درجة أصلًا — تتضاف بس لو المعلمة كتبت رقم في خانتها
      if (raw === '') return Promise.resolve();
      const payload = { label: newLabel, subject: newSubject, addType: newAddType, score: Number(raw), level: await resolveLevel(db, studentId), createdAt: serverTimestamp() };
      if (newAddType === 'subjectTotal') payload.total = newTotal;
      return addDoc(collection(db, 'students', studentId, 'grades'), payload);
    }));
    showToast?.(`✅ اتعدّل الاختبار`);
    document.getElementById('editExamModal').style.display = 'none';
    openDeleteExamModal(); // إعادة تحميل القايمة
  } catch (e) {
    showToast?.('❌ خطأ: ' + e.message);
    console.error('saveEditExam:', e);
  }
};

window.deleteBulkExam = async (encodedKey) => {
  const key = decodeURIComponent(encodedKey);
  const [label] = key.split('|||');
  if (!confirm(`متأكدة من حذف "${label}" من عند كل الطالبات؟`)) return;

  const entries = window._examMapCache?.[key] || [];
  if (!entries.length) { alert('مفيش بيانات'); return; }

  try {
    await Promise.all(entries.map(({ studentId, gradeId }) =>
      deleteDoc(doc(db, 'students', studentId, 'grades', gradeId))
    ));
    showToast?.(`✅ تم حذف "${label}" من ${entries.length} طالبة`);
    openDeleteExamModal(); // إعادة تحميل القايمة
  } catch(e) {
    showToast?.('❌ خطأ: ' + e.message);
    console.error('deleteBulkExam:', e);
  }
};

// ══════════════════════════════════════════════════════════════
//  إضافة حضور جماعي
// ══════════════════════════════════════════════════════════════
// جدول أسماء الأيام حسب getDay() (0=الأحد ... 6=السبت) — نفس الترتيب المستخدم في ميزة لصق الرسالة
const BA_WEEKDAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

// بيحسب اسم اليوم من التاريخ المختار ويحدّث dropdown "اليوم" تلقائيًا
function baSyncDayFromDate() {
  const dateVal = document.getElementById('baDate')?.value;
  const daySelect = document.getElementById('baDay');
  if (!dateVal || !daySelect) return;
  const d = new Date(dateVal + 'T00:00:00');
  daySelect.value = BA_WEEKDAY_NAMES[d.getDay()];
}

window.openBulkAttModal = () => {
  const modal = document.getElementById('bulkAttModal');
  modal.style.display = 'flex';
  const dateInput = document.getElementById('baDate');
  if (dateInput && !dateInput.value) dateInput.value = todayLocalISO();
  enhanceDateInput(dateInput);               // اختيار التاريخ ميلادي أو هجري
  dateInput?._dualPicker?.refresh();
  baSyncDayFromDate();
  renderBAStudents();
};

// لو غيّرت التاريخ، يتحدّث اسم اليوم تلقائيًا وتتحدث معه مواد "كل مواد اليوم"
document.getElementById('baDate')?.addEventListener('change', () => {
  baSyncDayFromDate();
  renderBAStudents();
});

// إعادة عرض المواد لما تتغيّر اليوم يدويًا — يهم فقط في وضع "كل مواد اليوم"
document.getElementById('baDay')?.addEventListener('change', renderBAStudents);

window.closeBulkAttModal = () => {
  document.getElementById('bulkAttModal').style.display = 'none';
};

// قواعد خصم التأخير والغياب — للإدارة فقط (بتتحفظ في attendanceConfig/penaltyRules، ومابتلمسش أي جلسة أو درجة)
window.openPenaltyRules = () => {
  if (currentUserRole !== 'admin') { showToast('قواعد الخصم للإدارة فقط'); return; }
  openPenaltyRulesDialog({ db, getStudents: () => allStudents, uid: auth.currentUser?.uid });
};

// تعديل جدول مواد الأيام — للإدارة فقط (القواعد كمان بتمنع غير الأدمن من الحفظ)
window.openBAScheduleEditor = () => {
  if (currentUserRole !== 'admin') { showToast('تعديل الجدول للإدارة فقط'); return; }
  openScheduleEditor({
    subjects: baAllAttSubjects(),
    days: JSON.parse(JSON.stringify(BA_DAY_SUBJECTS)),
    onSave: async days => {
      if (!Object.keys(days).length) throw new Error('اختاري مادة واحدة على الأقل في يوم واحد');
      const saved = await saveAttendanceSchedule(db, days, auth.currentUser?.uid);
      applyBASchedule(saved);
      const bulk = document.getElementById('bulkAttModal');
      if (bulk && getComputedStyle(bulk).display !== 'none') renderBAStudents();   // لو نافذة الغياب الجماعي مفتوحة
      showToast('✅ تم حفظ جدول المواد');
    }
  });
};

function baBtnHtml(sid, status) {
  const presentActive = status === 'present';
  const absentActive  = status === 'absent';
  const excusedActive = status === 'excused';
  return `
    <button type="button" onclick="baSetStatus('${sid}','present')"
      style="font-size:12px;padding:5px 10px;border-radius:6px;cursor:pointer;font-family:inherit;border:1px solid ${presentActive ? '#1e8449' : 'var(--border)'};background:${presentActive ? 'rgba(39,174,96,0.15)' : 'var(--beige2)'};color:${presentActive ? '#1e8449' : 'var(--text-mid)'}">✔ حاضرة</button>
    <button type="button" onclick="baSetStatus('${sid}','absent')"
      style="font-size:12px;padding:5px 10px;border-radius:6px;cursor:pointer;font-family:inherit;border:1px solid ${absentActive ? '#c0392b' : 'var(--border)'};background:${absentActive ? 'rgba(192,57,43,0.12)' : 'var(--beige2)'};color:${absentActive ? '#c0392b' : 'var(--text-mid)'}">✖ غائبة</button>
    <button type="button" onclick="baSetStatus('${sid}','excused')"
      style="font-size:12px;padding:5px 10px;border-radius:6px;cursor:pointer;font-family:inherit;border:1px solid ${excusedActive ? '#c9a227' : 'var(--border)'};background:${excusedActive ? 'rgba(201,162,39,0.15)' : 'var(--beige2)'};color:${excusedActive ? '#a3801d' : 'var(--text-mid)'}">⭕ معتذرة</button>`;
}

function baSubjBtnsHtml(status) {
  const presentActive = status === 'present';
  const absentActive  = status === 'absent';
  const excusedActive = status === 'excused';
  return `
    <button type="button" onclick="baToggleSubjStatus(this,'present')"
      style="font-size:11px;padding:3px 8px;border-radius:5px;cursor:pointer;font-family:inherit;border:1px solid ${presentActive ? '#1e8449' : 'var(--border)'};background:${presentActive ? 'rgba(39,174,96,0.15)' : 'var(--beige2)'};color:${presentActive ? '#1e8449' : 'var(--text-mid)'}">✔</button>
    <button type="button" onclick="baToggleSubjStatus(this,'absent')"
      style="font-size:11px;padding:3px 8px;border-radius:5px;cursor:pointer;font-family:inherit;border:1px solid ${absentActive ? '#c0392b' : 'var(--border)'};background:${absentActive ? 'rgba(192,57,43,0.12)' : 'var(--beige2)'};color:${absentActive ? '#c0392b' : 'var(--text-mid)'}">✖</button>
    <button type="button" onclick="baToggleSubjStatus(this,'excused')"
      style="font-size:11px;padding:3px 8px;border-radius:5px;cursor:pointer;font-family:inherit;border:1px solid ${excusedActive ? '#c9a227' : 'var(--border)'};background:${excusedActive ? 'rgba(201,162,39,0.15)' : 'var(--beige2)'};color:${excusedActive ? '#a3801d' : 'var(--text-mid)'}">⭕</button>`;
}

function baSubjRowHtml(sid, subj, status = null, scheduled = false) {
  return `<div class="ba-subj-wrap" data-id="${sid}" data-subject="${esc(subj)}" data-status="${status || ''}" style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
    <span style="font-size:11px;color:${scheduled ? 'var(--text-dark)' : 'var(--text-mid)'};${scheduled ? 'font-weight:700;' : ''}min-width:92px;flex-shrink:0">${scheduled ? '📅 ' : ''}${esc(subj)}</span>
    <div class="ba-subj-btns" style="display:flex;gap:4px">${baSubjBtnsHtml(status)}</div>
    <input type="number" min="0" class="ba-subj-late" data-id="${sid}" data-subject="${esc(subj)}" placeholder="د" title="تأخير هذه المادة بالدقائق"
      oninput="if(this.value<0)this.value=0;updateBALateTotal()"
      style="width:46px;border:1px solid var(--border);border-radius:6px;padding:2px 4px;font-family:inherit;font-size:11px;text-align:center"/>
  </div>`;
}

window.baToggleSubjStatus = (btnEl, status) => {
  const wrap = btnEl.closest('.ba-subj-wrap');
  if (!wrap) return;
  const newStatus = wrap.dataset.status === status ? null : status;
  wrap.dataset.status = newStatus || '';
  wrap.querySelector('.ba-subj-btns').innerHTML = baSubjBtnsHtml(newStatus);
};

window.renderBAStudents = renderBAStudents;
function renderBAStudents() {
  const list = document.getElementById('baStudentsList');
  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  const subjectVal = document.getElementById('baSubject')?.value || '';
  const allMode = subjectVal === '__ALL__';
  const baShown = allMode ? baOrderedSubjects() : [];
  const baSched = allMode ? baScheduledForDay(document.getElementById('baDay')?.value || '') : [];

  list.innerHTML = students.map(s => `
    <div style="display:flex;align-items:${allMode ? 'flex-start' : 'center'};gap:10px;padding:9px 12px;border-bottom:1px solid var(--border)">
      <input type="checkbox" class="ba-check" data-id="${s.id}" data-name="${esc(s.name||'')}" checked style="width:16px;height:16px;cursor:pointer;margin-top:${allMode ? '2px' : '0'}"/>
      <span style="flex:1;font-size:13px;font-weight:600">${esc(s.name||'—')}</span>
      ${allMode
        ? `<div style="display:flex;flex-direction:column;gap:2px">${baShown.map(subj => baSubjRowHtml(s.id, subj, null, baSched.includes(subj))).join('')}</div>`
        : `<div class="ba-status-wrap" data-id="${s.id}" data-status="" style="display:flex;gap:6px">${baBtnHtml(s.id, null)}</div>`
      }
      <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
        <input type="number" min="0" class="ba-late-input" data-id="${s.id}" value="0"
          oninput="if(this.value<0)this.value=0;updateBALateTotal()"
          title="دقائق التأخير"
          style="width:56px;border:1px solid var(--border);border-radius:6px;padding:4px 6px;font-family:inherit;font-size:12px;text-align:center"/>
        <span style="font-size:11px;color:var(--text-mid);white-space:nowrap">د. تأخير</span>
      </div>
    </div>
  `).join('');
  updateBALateTotal();
}

window.updateBALateTotal = () => {
  const total = [...document.querySelectorAll('.ba-late-input, .ba-subj-late')]
    .reduce((sum, el) => sum + (parseInt(el.value, 10) || 0), 0);
  const totalEl = document.getElementById('baLateTotal');
  if (totalEl) totalEl.textContent = total;
};

window.baSelectAll = () => document.querySelectorAll('.ba-check').forEach(cb => cb.checked = true);
window.baClearAll  = () => document.querySelectorAll('.ba-check').forEach(cb => cb.checked = false);

window.baSetStatus = (sid, status) => {
  const wrap = document.querySelector(`.ba-status-wrap[data-id="${sid}"]`);
  if (!wrap) return;
  const newStatus = wrap.dataset.status === status ? null : status;
  wrap.dataset.status = newStatus || '';
  wrap.innerHTML = baBtnHtml(sid, newStatus);
};

window.baMarkAllPresent = () => {
  document.querySelectorAll('.ba-status-wrap').forEach(el => baSetStatusForce(el.dataset.id, 'present'));
  document.querySelectorAll('.ba-subj-wrap').forEach(el => {
    el.dataset.status = 'present';
    el.querySelector('.ba-subj-btns').innerHTML = baSubjBtnsHtml('present');
  });
};
window.baMarkAllAbsent = () => {
  document.querySelectorAll('.ba-status-wrap').forEach(el => baSetStatusForce(el.dataset.id, 'absent'));
  document.querySelectorAll('.ba-subj-wrap').forEach(el => {
    el.dataset.status = 'absent';
    el.querySelector('.ba-subj-btns').innerHTML = baSubjBtnsHtml('absent');
  });
};
window.baMarkAllExcused = () => {
  document.querySelectorAll('.ba-status-wrap').forEach(el => baSetStatusForce(el.dataset.id, 'excused'));
  document.querySelectorAll('.ba-subj-wrap').forEach(el => {
    el.dataset.status = 'excused';
    el.querySelector('.ba-subj-btns').innerHTML = baSubjBtnsHtml('excused');
  });
};
function baSetStatusForce(sid, status) {
  const wrap = document.querySelector(`.ba-status-wrap[data-id="${sid}"]`);
  if (!wrap) return;
  wrap.dataset.status = status;
  wrap.innerHTML = baBtnHtml(sid, status);
}

window.saveBulkAttendance = async () => {
  const day     = document.getElementById('baDay').value;
  const date    = document.getElementById('baDate').value;
  const subject = document.getElementById('baSubject').value;

  if (!day || !date) { showToast('اختاري اليوم والتاريخ'); return; }
  if (!subject) { showToast('اختاري المادة'); return; }

  const checked = [...document.querySelectorAll('.ba-check:checked')];
  if (!checked.length) { showToast('اختاري طالبة واحدة على الأقل'); return; }

  const allMode = subject === '__ALL__';
  if (allMode && !baOrderedSubjects().length) { showToast('لا توجد مواد'); return; }

  const btn = document.querySelector('[onclick="saveBulkAttendance()"]');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    let skippedCount = 0;
    const toSave = checked.filter(cb => {
      const sid = cb.dataset.id;
      if (allMode) {
        const anyStatus = [...document.querySelectorAll(`.ba-subj-wrap[data-id="${sid}"]`)].some(w => w.dataset.status || (parseInt(w.querySelector('.ba-subj-late')?.value, 10) || 0) > 0);
        if (!anyStatus) { skippedCount++; return false; }
        return true;
      }
      const status = document.querySelector(`.ba-status-wrap[data-id="${sid}"]`)?.dataset.status;
      if (!status) { skippedCount++; return false; }
      return true;
    });

    await Promise.all(toSave.map(cb => {
      const sid = cb.dataset.id;
      let subjectsMap;
      const subjectLate = {};
      const late = parseInt(document.querySelector(`.ba-late-input[data-id="${sid}"]`)?.value, 10) || 0;
      let lateMinutes = 0;
      if (allMode) {
        subjectsMap = {};
        document.querySelectorAll(`.ba-subj-wrap[data-id="${sid}"]`).forEach(w => {
          const subj = w.dataset.subject;
          if (w.dataset.status) subjectsMap[subj] = w.dataset.status;
          const raw = w.querySelector('.ba-subj-late')?.value;
          if (raw !== undefined && raw !== '') {                    // تأخير مادة معينة (0 = تصفير)
            const n = Math.max(0, parseInt(raw, 10) || 0);
            subjectLate[subj] = n;
            if (n > 0 && !subjectsMap[subj]) subjectsMap[subj] = 'present';   // متأخرة = حضرت متأخرة
          }
        });
        lateMinutes = late;                                          // التأخير العام لليوم
      } else {
        const status = document.querySelector(`.ba-status-wrap[data-id="${sid}"]`)?.dataset.status;
        subjectsMap = { [subject]: status };
        if (late > 0) subjectLate[subject] = late;                   // في وضع مادة واحدة التأخير ده لهذه المادة
      }
      // لو الطالبة ليها حضور مسجل في نفس التاريخ، المواد الجديدة بتتدمج فيه بدل ما يتكرر
      return saveAttendanceSession(db, sid, { day, date, subjects: subjectsMap, lateMinutes, subjectLate });
    }));
    const skipMsg = skippedCount ? ` (تم تجاهل ${skippedCount} بدون تحديد حالة)` : '';
    showToast(`✅ تم تسجيل الحضور لـ ${toSave.length} طالبة${skipMsg}`);
    closeBulkAttModal();
  } catch(e) {
    showToast('خطأ: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ الحضور'; }
  }
};

// ══════════════════════════════════════════════════════════════
//  حذف حضور جماعي من عند كل الطالبات
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
//  فحص نقص الحضور — أي يوم فيه طالبة (غير مؤرشفة) ناقصها تسجيل حضور
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
//  فحص الأسماء المكررة — ملفات منفصلة لنفس الطالبة في كل قائمة الطالبات
// ══════════════════════════════════════════════════════════════
function normalizeStuName(name) {
  return (name || '')
    .replace(/[أإآا]/g, 'ا').replace(/[ةه]/g, 'ه').replace(/[يى]/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

window.openDuplicateNamesModal = async () => {
  const modal = document.getElementById('duplicateNamesModal');
  const list  = document.getElementById('duplicateNamesList');
  if (!modal) { alert('المودال مش موجود'); return; }

  modal.style.display = 'flex';
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ الفحص...</div>';

  try {
    const studSnap = await getDocs(collection(db, 'students'));
    const active = studSnap.docs
      .filter(d => !d.data().archived && d.data().name && d.data().name !== 'طالبة جديدة');

    // تجميع حسب الاسم بعد التطبيع (بيتجاهل اختلافات بسيطة زي الألف/التاء المربوطة/الياء والمسافات)
    const groups = {};
    active.forEach(d => {
      const norm = normalizeStuName(d.data().name);
      if (!groups[norm]) groups[norm] = [];
      groups[norm].push(d);
    });

    const dupGroups = Object.values(groups).filter(g => g.length > 1);

    if (!dupGroups.length) {
      list.innerHTML = '<div style="text-align:center;color:#1e8449;font-size:13px;padding:20px">✅ مفيش أسماء مكررة</div>';
      return;
    }

    // نجيب عدد الدرجات والحضور لكل ملف عشان تقدري تحكمي أي ملف هو "الصح"
    const rows = await Promise.all(dupGroups.map(async group => {
      const docsInfo = await Promise.all(group.map(async d => {
        const [gradesSnap, sessSnap] = await Promise.all([
          getDocs(collection(db, 'students', d.id, 'grades')),
          getDocs(collection(db, 'students', d.id, 'sessions')),
        ]);
        const data = d.data();
        const dayTime = [data.day, data.hour ? `${data.hour} ${data.ampm || ''}` : ''].filter(Boolean).join(' — ');
        return {
          id: d.id, name: data.name, dayTime,
          linked: !!data.uid,
          gradesCount: gradesSnap.size, sessionsCount: sessSnap.size,
        };
      }));
      return { name: group[0].data().name, docs: docsInfo };
    }));

    list.innerHTML = rows.map(({ name, docs }) => `
      <div style="border:1px solid #c0392b;border-radius:10px;padding:12px 14px;background:rgba(192,57,43,0.04)">
        <div style="font-size:13px;font-weight:700;margin-bottom:8px">⚠️ ${esc(name)} — ${docs.length} ملفات</div>
        ${docs.map(dc => `
          <div style="display:flex;align-items:center;justify-content:space-between;background:#fff;border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:6px">
            <div style="font-size:11.5px;color:var(--text-mid)">
              <div>${dc.dayTime ? esc(dc.dayTime) : '<span style="color:#c0392b">بدون يوم/معاد محدد</span>'}</div>
              <div>${dc.linked ? '🔗 مرتبطة بحساب دخول' : '⚪ مش مرتبطة بأي حساب'} · 📊 ${dc.gradesCount} درجة · 📅 ${dc.sessionsCount} جلسة حضور</div>
            </div>
            <button onclick="deleteDuplicateStudent('${dc.id}', this)" style="background:none;border:1px solid #e74c3c;color:#e74c3c;border-radius:8px;padding:5px 10px;cursor:pointer;font-size:11.5px;font-family:inherit;white-space:nowrap;flex-shrink:0">
              <i class="ti ti-trash"></i> حذف نهائي
            </button>
          </div>`).join('')}
      </div>`).join('');
  } catch (e) {
    list.innerHTML = `<div style="color:#e74c3c;font-size:13px;padding:20px">❌ خطأ: ${e.message}</div>`;
    console.error('openDuplicateNamesModal:', e);
  }
};

window.deleteDuplicateStudent = async (studentId, btn) => {
  if (!confirm('⚠️ حذف نهائي لملف الطالبة ده بكل درجاته وحضوره — مينفعش يترجع تاني.\nمتأكدة إن ده الملف الغلط/الناقص؟')) return;
  if (!confirm('تأكيد أخير: هل تحذفي الملف ده نهائيًا؟')) return;
  try {
    await fullDeleteUser(studentId);
    showToast('✅ اتحذف الملف نهائيًا');
    openDuplicateNamesModal(); // إعادة تحميل القايمة
  } catch (e) {
    showToast('❌ خطأ: ' + e.message);
    console.error('deleteDuplicateStudent:', e);
  }
};

window.openMissingAttModal = async () => {
  const modal = document.getElementById('missingAttModal');
  const list  = document.getElementById('missingAttList');
  if (!modal) { alert('المودال مش موجود'); return; }

  modal.style.display = 'flex';
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ الفحص...</div>';

  try {
    const studSnap = await getDocs(collection(db, 'students'));
    const activeStudents = studSnap.docs
      .filter(d => !d.data().archived && d.data().name && d.data().name !== 'طالبة جديدة')
      .map(d => ({ id: d.id, name: d.data().name }));

    if (!activeStudents.length) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">مفيش طالبات نشطات</div>';
      return;
    }

    const dateMap = {}; // date -> { day, presentIds:Set }
    await Promise.all(activeStudents.map(async s => {
      const sessSnap = await getDocs(collection(db, 'students', s.id, 'sessions'));
      sessSnap.docs.forEach(se => {
        const data = se.data();
        const date = data.date;
        if (!date) return;
        if (!dateMap[date]) dateMap[date] = { day: data.day || '', presentIds: new Set() };
        dateMap[date].presentIds.add(s.id);
      });
    }));

    const results = [];
    Object.keys(dateMap).forEach(date => {
      const { day, presentIds } = dateMap[date];
      const missing = activeStudents.filter(s => !presentIds.has(s.id));
      // نطلع بس الأيام اللي أغلب الطالبات مسجلين فيها وناقص شوية بس (مش يوم مفيش فيه حضور خالص لحد)
      if (missing.length && missing.length < activeStudents.length) {
        results.push({ date, day, missing });
      }
    });

    if (!results.length) {
      list.innerHTML = '<div style="text-align:center;color:#1e8449;font-size:13px;padding:20px">✅ كل الطالبات عندهم حضور مسجل في كل الأيام</div>';
      return;
    }

    results.sort((a, b) => b.date.localeCompare(a.date));
    list.innerHTML = results.map(r => `
      <div style="padding:10px 14px;background:rgba(230,126,34,0.08);border-radius:10px;border:1px solid rgba(230,126,34,0.3)">
        <div style="font-size:13px;font-weight:700">${esc(r.date)}${r.day ? ` — ${esc(r.day)}` : ''}</div>
        <div style="font-size:11px;color:var(--text-mid);margin:4px 0 6px">ناقص حضور ${r.missing.length} طالبة:</div>
        <div style="font-size:12px;color:#c0392b">${r.missing.map(s => esc(s.name)).join('، ')}</div>
      </div>`).join('');
  } catch (e) {
    list.innerHTML = `<div style="color:#e74c3c;font-size:13px;padding:20px">❌ خطأ: ${e.message}</div>`;
    console.error('openMissingAttModal:', e);
  }
};

window.openDeleteAttModal = async () => {
  const modal = document.getElementById('deleteAttModal');
  const list  = document.getElementById('attListToDelete');
  if (!modal) { alert('المودال مش موجود'); return; }

  modal.style.display = 'flex';
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ التحميل...</div>';

  try {
    const studSnap = await getDocs(collection(db, 'students'));
    const attMap = {}; // { date|||day: [ {studentId, sessionId} ] }

    await Promise.all(studSnap.docs.filter(sDoc => !sDoc.data().archived).map(async sDoc => {
      const sessSnap = await getDocs(collection(db, 'students', sDoc.id, 'sessions'));
      sessSnap.docs.forEach(se => {
        const data = se.data();
        const key = `${data.date || ''}|||${data.day || ''}`;
        if (!attMap[key]) attMap[key] = [];
        attMap[key].push({ studentId: sDoc.id, sessionId: se.id });
      });
    }));

    if (Object.keys(attMap).length === 0) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">لا توجد جلسات حضور</div>';
      return;
    }

    const sortedKeys = Object.keys(attMap).sort((a, b) => b.localeCompare(a));

    list.innerHTML = sortedKeys.map(key => {
      const [date, day] = key.split('|||');
      const entries = attMap[key];
      return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(92,61,46,0.05);border-radius:10px;border:1px solid var(--border);margin-bottom:8px">
        <div>
          <div style="font-size:13px;font-weight:700">${esc(date || '—')}${day ? ` — ${esc(day)}` : ''}</div>
          <div style="font-size:11px;color:var(--text-mid)">📊 ${entries.length} سجل حضور</div>
        </div>
        <div style="display:flex;align-items:center;flex-shrink:0">
          <button onclick="editBulkAttendanceDay('${encodeURIComponent(key)}')" style="background:none;border:1px solid var(--green-dark);color:var(--green-dark);border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap;margin-inline-end:6px">
            <i class="ti ti-pencil"></i> تعديل الاسم
          </button>
          <button onclick="deleteBulkAttendance('${encodeURIComponent(key)}')" style="background:none;border:1px solid #e74c3c;color:#e74c3c;border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px;font-family:inherit;white-space:nowrap">
            <i class="ti ti-trash"></i> حذف
          </button>
        </div>
      </div>`;
    }).join('');

    window._attMapCache = attMap;
  } catch(e) {
    list.innerHTML = `<div style="color:#e74c3c;font-size:13px;padding:20px">❌ خطأ: ${e.message}</div>`;
    console.error('openDeleteAttModal:', e);
  }
};

window.editBulkAttendanceDay = async (encodedKey) => {
  const key = decodeURIComponent(encodedKey);
  const [date, day] = key.split('|||');
  const entries = window._attMapCache?.[key] || [];
  if (!entries.length) { alert('مفيش بيانات'); return; }

  const newDay = prompt(`اسم اليوم الجديد لجلسة "${date || day}" (هيتطبق على ${entries.length} طالبة):`, day || '');
  if (newDay === null) return; // اتلغى
  const trimmed = newDay.trim();
  if (!trimmed) { alert('لازم تكتبي اسم اليوم'); return; }

  try {
    await Promise.all(entries.map(({ studentId, sessionId }) =>
      updateDoc(doc(db, 'students', studentId, 'sessions', sessionId), { day: trimmed })
    ));
    showToast?.(`✅ اتعدّل اسم اليوم لـ ${entries.length} طالبة`);
    openDeleteAttModal(); // إعادة تحميل القايمة
  } catch(e) {
    showToast?.('❌ خطأ: ' + e.message);
    console.error('editBulkAttendanceDay:', e);
  }
};

window.deleteBulkAttendance = async (encodedKey) => {
  const key = decodeURIComponent(encodedKey);
  const [date, day] = key.split('|||');
  if (!confirm(`متأكدة من حذف حضور يوم "${date || day}" من عند كل الطالبات؟`)) return;

  const entries = window._attMapCache?.[key] || [];
  if (!entries.length) { alert('مفيش بيانات'); return; }

  try {
    await Promise.all(entries.map(({ studentId, sessionId }) =>
      deleteDoc(doc(db, 'students', studentId, 'sessions', sessionId))
    ));
    showToast?.(`✅ تم حذف الحضور من ${entries.length} طالبة`);
    openDeleteAttModal(); // إعادة تحميل القايمة
  } catch(e) {
    showToast?.('❌ خطأ: ' + e.message);
    console.error('deleteBulkAttendance:', e);
  }
};

// ══════════════════════════════════════════════════════════════
//  استيراد حضور من رسالة نصية (زي رسائل واتساب)
// ══════════════════════════════════════════════════════════════
const ATT_MSG_EMOJI_RE = /(✅️|❌️|⭕️|✅|❌|⭕)/g;
const ATT_MSG_DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

window.openPasteAttModal = () => {
  document.getElementById('pasteAttModal').style.display = 'flex';
  document.getElementById('paDate').value = todayLocalISO();
  document.getElementById('paMessage').value = '';
  document.getElementById('paPreviewSection').style.display = 'none';
  window._paParsed = null;
  window._paExtraSubjects = [];
  document.getElementById('paExtraSubjectSelect').innerHTML =
    `<option value="">— اختاري مادة تضيفيها يدويًا —</option>` +
    _baAllSubjects.map(s => `<option>${s}</option>`).join('');
  paRenderExtraSubjects();
  window.paUpdateDayInfo();
};

// بتحسب اسم اليوم ومواده من BA_DAY_SUBJECTS حسب التاريخ المختار، وتعرضهم كمربعات اختيار فردية (كل مادة تتحدد لوحدها)
window.paUpdateDayInfo = () => {
  const date = document.getElementById('paDate').value;
  const info = document.getElementById('paDayInfo');
  if (!date) { info.style.display = 'none'; info.innerHTML = ''; return; }
  const d = new Date(date + 'T00:00:00');
  const day = ATT_MSG_DAY_NAMES[d.getDay()];
  const subjects = getDaySubjects(day);
  info.style.display = 'block';
  if (!subjects.length) {
    info.innerHTML = `<div style="font-size:12px;color:var(--text-mid)">📅 اليوم: <strong>${day}</strong> — لا توجد مواد مُعتمدة لهذا اليوم.</div>`;
    return;
  }
  info.innerHTML = `
    <div style="font-size:12px;color:var(--text-mid);margin-bottom:6px">📅 اليوم: <strong>${day}</strong> — اختاري مواد اليوم اللي عايزة تدخليها (مش لازم كلها). ⚠️ ترتيب اختيارك هنا لازم يطابق ترتيب الرموز في الرسالة لكل طالبة.</div>
    <div style="display:flex;flex-wrap:wrap;gap:10px;background:var(--beige2);border:1px solid var(--border);border-radius:8px;padding:8px 10px">
      ${subjects.map((s, i) => `
        <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer">
          <input type="checkbox" class="pa-day-subject-check" value="${esc(s)}" checked/> ${esc(s)}
        </label>`).join('')}
    </div>`;
};

window.paAddExtraSubject = () => {
  const sel = document.getElementById('paExtraSubjectSelect');
  const name = sel.value;
  if (!name) return;
  window._paExtraSubjects = window._paExtraSubjects || [];
  window._paExtraSubjects.push(name);
  sel.value = '';
  paRenderExtraSubjects();
};
window.paRemoveExtraSubject = (i) => {
  window._paExtraSubjects.splice(i, 1);
  paRenderExtraSubjects();
};
function paRenderExtraSubjects() {
  const c = document.getElementById('paExtraSubjectsList');
  if (!c) return;
  c.innerHTML = (window._paExtraSubjects || []).map((s, i) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;background:var(--beige2);border:1px solid var(--border);border-radius:14px;padding:3px 10px;font-size:11px;margin:2px 4px 2px 0">${esc(s)} <button type="button" onclick="paRemoveExtraSubject(${i})" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:12px;padding:0;line-height:1">✕</button></span>`
  ).join('');
}

function paGetSubjectLabels() {
  const checkedSubjects = [...document.querySelectorAll('.pa-day-subject-check:checked')].map(cb => cb.value);
  return [...checkedSubjects, ...(window._paExtraSubjects || [])];
}

function paPeriodLabel(subjNames, i) {
  return subjNames[i] || ['الحصة الأولى', 'الحصة الثانية', 'الحصة الثالثة', 'الحصة الرابعة', 'الحصة الخامسة'][i] || `الحصة ${i + 1}`;
}

window.closePasteAttModal = () => {
  document.getElementById('pasteAttModal').style.display = 'none';
};

// كلمات حشو شائعة في الاسم الرسمي (بنت/بن..) مش بتتكتب عادة في رسايل الواتساب
const AR_FILLER_WORDS = new Set(['بنت', 'بن', 'ابن', 'ابنة']);

// نفس فكرة normalizeName المستخدمة في استيراد الإكسل بالاختبار الجماعي — توحيد اختلافات الحروف
function normalizeArName(s) {
  return (s || '')
    .replace(/[أإآا]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .trim();
}

function stripFillerWords(name) {
  return (name || '').trim().split(/\s+/).filter(w => w && !AR_FILLER_WORDS.has(w));
}

// بنى regex من مجموعة كلمات (بدل الاسم الكامل) بيقبل اختلافات الألف/التاء المربوطة/الياء، ومسافات مرنة
function buildAttNameRegexFromWords(words) {
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = words.map(w => {
    let pattern = '';
    for (const ch of w) {
      if ('أإآا'.includes(ch)) pattern += '[أإآا]';
      else if (ch === 'ة' || ch === 'ه') pattern += '[ةه]';
      else if (ch === 'ي' || ch === 'ى') pattern += '[يى]';
      else pattern += escRe(ch);
    }
    return pattern;
  });
  return new RegExp(parts.join('\\s*'), 'g');
}

// بروفايلات مطابقة لكل طالبة: الاسم الكامل (بدون بنت/بن) كأولوية، وبعدين أول كلمتين بس (الاسم + اسم الأب)
// نفس فكرة "تطابق تام" و"مطابقة مقترحة بالاسم الأول" في استيراد الإكسل
function studentNameProfiles(name) {
  const words = stripFillerWords(name);
  const profiles = [];
  if (words.length) profiles.push({ words, level: 'full' });
  if (words.length > 2) profiles.push({ words: words.slice(0, 2), level: 'short' });
  return profiles;
}

// نجهّز فهرس: أي جزء اسم (full/short) مشترك بين أكتر من طالبة يبقى "مشكوك فيه" لازم تأكيد يدوي
function buildProfileIndex(students) {
  const index = new Map();
  const studentProfiles = new Map();
  students.forEach(s => {
    if (!s.name) return;
    const profiles = studentNameProfiles(s.name);
    studentProfiles.set(s.id, profiles);
    profiles.forEach(p => {
      const key = p.level + '|' + p.words.map(normalizeArName).join(' ');
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(s.id);
    });
  });
  return { index, studentProfiles };
}

// بيدور على كل أسماء الطالبات جوه النص، ويقسّم النص لقطع (اسم + رموز + ملاحظة) لكل طالبة
// بتقسّم النص لسطور (كل طالبة عادة سطر لوحدها في رسايل الواتساب)، وتدور على اسم في بداية كل سطر
// المهم: أي سطر مش متعرف عليه بيفضل لوحده منفصل، وميتلخبطش/يتضاف غلط لرموز الطالبة اللي قبله
function parseAttendanceMessage(text, students) {
  const { index, studentProfiles } = buildProfileIndex(students);
  const rawLines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);

  const segments = [];

  rawLines.forEach(line => {
    let best = null; // { studentId, name, matchLevel, ambiguous, end }

    for (const s of students) {
      if (!s.name) continue;
      const profiles = studentProfiles.get(s.id) || [];
      for (const p of profiles) {
        const key = p.level + '|' + p.words.map(normalizeArName).join(' ');
        const ambiguous = (index.get(key) || []).length > 1;
        const re = buildAttNameRegexFromWords(p.words);
        const m = re.exec(line);
        if (m && m.index === 0) {
          const cand = { studentId: s.id, name: s.name, matchLevel: p.level, ambiguous, end: m[0].length };
          // فضّلي أطول تطابق (أدق)، ولو متساويين فضّلي الاسم الكامل على المختصر
          if (!best || cand.end > best.end || (cand.end === best.end && cand.matchLevel === 'full' && best.matchLevel !== 'full')) {
            best = cand;
          }
          break; // full بيجي قبل short في نفس مصفوفة البروفايلات، يبقى كفاية
        }
      }
    }

    if (!best) {
      // سطر متعرفناش على طالبة فيه — يفضل منفصل عشان مايتلخبطش مع طالبة تانية
      const marks = line.match(ATT_MSG_EMOJI_RE) || [];
      const noteText = line.replace(ATT_MSG_EMOJI_RE, '').trim();
      const periods = marks.map(mk => mk.includes('✅') ? 'present' : mk.includes('❌') ? 'absent' : 'excused');
      segments.push({
        studentId: null,
        name: noteText || line,
        rawLine: line,
        periods,
        note: '',
        include: false,
        matchLevel: 'none',
        ambiguous: false,
        unmatched: true,
        suspicious: true,
      });
      return;
    }

    const chunk = line.slice(best.end);
    const marks = chunk.match(ATT_MSG_EMOJI_RE) || [];
    const noteText = chunk.replace(ATT_MSG_EMOJI_RE, '').trim();
    const periods = marks.map(mk => mk.includes('✅') ? 'present' : mk.includes('❌') ? 'absent' : 'excused');
    segments.push({
      studentId: best.studentId,
      name: best.name,
      periods,
      note: noteText,
      include: true,
      matchLevel: best.matchLevel,
      ambiguous: best.ambiguous,
      // مشكوك فيها لو: عدد رموز غريب، أو تطابق جزئي بس (اسم+اسم أب)، أو الاسم المختصر مشترك بين أكتر من طالبة
      suspicious: periods.length === 0 || periods.length > 4 || best.matchLevel !== 'full' || best.ambiguous,
    });
  });

  const matchedIds = new Set(segments.filter(s => s.studentId).map(s => s.studentId));
  const notMentioned = students.filter(s => !matchedIds.has(s.id));

  return { segments, notMentioned };
}

// قايمة اختيار طالبة يدويًا — نفس فكرة buildStudentOptions في استيراد الإكسل
function paStudentOptions(selectedId) {
  const students = allStudents
    .filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  return `<option value="">— اختاري الطالبة —</option>` +
    students.map(s => `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
}

function paReasonTag(s) {
  if (s.unmatched) return ' — سطر متعرفناش على اسم طالبة فيه، اختاري صاحبته يدويًا';
  if (s.ambiguous) return ' — تشابه أسماء، تأكدي من الطالبة الصحيحة';
  if (s.matchLevel === 'short') return ' — تطابق بالاسم واسم الأب فقط';
  if (s.periods.length === 0) return ' — لم يُقرأ أي رمز حضور/غياب بعد الاسم';
  if (s.periods.length > 4) return ' — عدد رموز أكبر من عدد المواد المتوقع';
  return '';
}

function paRowHtml(s, i) {
  const subjNames = paGetSubjectLabels();
  const periodsHtml = s.periods.map((p, pi) => {
    const icon = p === 'present' ? '✔' : p === 'absent' ? '✖' : '⭕';
    return `${esc(paPeriodLabel(subjNames, pi))}: ${icon}`;
  }).join('  |  ');
  const titleText = s.unmatched ? (s.rawLine || s.name) : s.name;
  return `
    <div class="pa-row" data-idx="${i}" style="display:flex;align-items:flex-start;gap:10px;padding:8px 12px;border-bottom:1px solid var(--border);${s.suspicious ? 'background:rgba(201,162,39,0.08)' : ''}">
      <input type="checkbox" ${s.include ? 'checked' : ''} onchange="paToggleInclude(${i}, this.checked)" style="width:16px;height:16px;cursor:pointer;flex-shrink:0;margin-top:3px"/>
      <div style="flex:1;min-width:0;overflow-wrap:break-word;word-break:break-word">
        <div style="font-size:13px;font-weight:600">${esc(titleText)}${s.suspicious ? ' ⚠️' : ''}</div>
        <div style="font-size:11px;color:var(--text-mid);margin-bottom:${s.suspicious ? '6px' : '0'};white-space:normal">${periodsHtml || '—'}${(!s.unmatched && s.note) ? ' — 📝 ' + esc(s.note) : ''}</div>
        ${s.suspicious ? `
          <div style="font-size:11px;color:#a04000;margin-bottom:4px">${esc(paReasonTag(s))}</div>
          <select onchange="paChangeStudent(${i}, this.value)" style="width:100%;max-width:280px;border:1px solid var(--border);border-radius:6px;padding:3px 6px;font-family:inherit;font-size:11px">
            ${paStudentOptions(s.studentId)}
          </select>` : ''}
      </div>
    </div>`;
}

window.paChangeStudent = (idx, studentId) => {
  const row = window._paParsed?.[idx];
  if (!row) return;
  const s = allStudents.find(x => x.id === studentId);
  row.studentId = studentId || null;
  row.name = s ? s.name : row.name;
  row.include = !!studentId;
  row.suspicious = false; // اتأكدت منها يدويًا
  if (row.unmatched && studentId) row.unmatched = false; // بقت طالبة معروفة دلوقتي
  const el = document.querySelector(`.pa-row[data-idx="${idx}"]`);
  if (el) el.outerHTML = paRowHtml(row, idx);
};

window.parseAttendanceMessageUI = () => {
  const text = document.getElementById('paMessage').value.trim();
  const date = document.getElementById('paDate').value;
  if (!date) { showToast('حددي التاريخ'); return; }
  if (!text) { showToast('الصقي نص الرسالة'); return; }

  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
  const { segments, notMentioned } = parseAttendanceMessage(text, students);
  window._paParsed = segments;

  if (!segments.length) {
    document.getElementById('paSummary').innerHTML = '❌ مفيش أي اسم طالبة اتعرف عليه في الرسالة. تأكدي إن الأسماء مطابقة لأسماء الطالبات المسجّلة.';
    document.getElementById('paNotMentioned').style.display = 'none';
    document.getElementById('paRowsList').innerHTML = '';
    document.getElementById('paPreviewSection').style.display = 'block';
    return;
  }

  const recognized = segments.filter(s => !s.unmatched);
  const unmatchedLines = segments.filter(s => s.unmatched);
  const suspiciousCount = recognized.filter(s => s.suspicious).length;
  document.getElementById('paSummary').innerHTML =
    `✅ اتعرف على <strong>${recognized.length}</strong> طالبة من الرسالة` +
    (suspiciousCount ? ` — ⚠️ <strong>${suspiciousCount}</strong> منهم محتاجين مراجعة (تطابق جزئي أو تشابه أسماء أو عدد رموز غريب)` : '') +
    (unmatchedLines.length ? ` — 🔎 <strong>${unmatchedLines.length}</strong> سطر متعرفناش على طالبة فيه خالص` : '') +
    (suspiciousCount || unmatchedLines.length ? ' — استخدمي القايمة تحت السطر لتصحيحه' : '');

  const nmDiv = document.getElementById('paNotMentioned');
  if (notMentioned.length) {
    nmDiv.style.display = 'block';
    nmDiv.innerHTML = `⚠️ <strong>${notMentioned.length}</strong> طالبة من القائمة متذكروش في الرسالة خالص (ممكن يبقوا غايبين ونسيتي تكتبيهم، أو الاسم مكتوب مختلف شوية):<br>` +
      notMentioned.map(s => esc(s.name)).join('، ');
  } else {
    nmDiv.style.display = 'none';
  }

  document.getElementById('paRowsList').innerHTML = segments.map((s, i) => paRowHtml(s, i)).join('');

  document.getElementById('paPreviewSection').style.display = 'block';
};

window.paToggleInclude = (idx, checked) => {
  if (window._paParsed?.[idx]) window._paParsed[idx].include = checked;
};

window.confirmPasteAttendance = async () => {
  const date   = document.getElementById('paDate').value;
  const segments = (window._paParsed || []).filter(s => s.include);
  if (!segments.length) { showToast('مفيش صفوف متحددة للحفظ'); return; }

  const d = new Date(date + 'T00:00:00');
  const day = ATT_MSG_DAY_NAMES[d.getDay()];

  if (!confirm(`هيتم إنشاء ${segments.length} سجل حضور ليوم ${day} (${date}). متأكدة؟`)) return;

  const btn = document.querySelector('[onclick="confirmPasteAttendance()"]');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    const subjNames = paGetSubjectLabels();
    await Promise.all(segments.map(async s => {
      const subjects = {};
      s.periods.forEach((status, i) => {
        subjects[paPeriodLabel(subjNames, i)] = status;
      });
      return addDoc(collection(db, 'students', s.studentId, 'sessions'), {
        day, date, subjects, level: await resolveLevel(db, s.studentId), createdAt: Date.now(),
      });
    }));

    const withNotes = segments.filter(s => s.note);
    await Promise.all(withNotes.map(async s => {
      const sSnap = await getDoc(doc(db, 'students', s.studentId));
      const existing = sSnap.exists() ? (sSnap.data().notes || '') : '';
      const combined = (existing ? existing + '\n' : '') + `[${date}] ${s.note}`;
      await updateDoc(doc(db, 'students', s.studentId), { notes: combined });
    }));

    showToast(`✅ تم تسجيل حضور ${segments.length} طالبة${withNotes.length ? ` و${withNotes.length} ملاحظة` : ''}`);
    closePasteAttModal();
  } catch(e) {
    showToast('❌ خطأ: ' + e.message);
    console.error('confirmPasteAttendance:', e);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> تأكيد وحفظ الحضور'; }
  }
};


// ── نظام الشهادات التلقائي ─────────────────────
const LATE_DEDUCTION_PER_MINUTE = 0.2 / 60;
let _certTemplate = null; // { imageUrl, fields: { name:{x,y,fontSize,color}, subject:{...}, date:{...} } }

window.loadCertTemplate = async () => {
  try {
    const snap = await getDoc(doc(db, 'settings', 'certificateTemplate'));
    _certTemplate = snap.exists() ? snap.data() : null;
    renderCertTemplateUI();
  } catch (e) { console.error('loadCertTemplate:', e); }
};

function renderCertTemplateUI() {
  const wrap = document.getElementById('certTemplateWrap');
  if (!wrap) return;
  if (!_certTemplate?.imageUrl) {
    wrap.innerHTML = `<div style="color:var(--text-mid);font-size:13px">لسه معملتيش رفع قالب شهادة.</div>`;
    return;
  }
  const f = _certTemplate.fields || {};
  const marker = (key, label, color) => f[key] ? `
    <div style="position:absolute;left:${f[key].x}%;top:${f[key].y}%;width:${f[key].width}%;height:${f[key].height}%;border:2px dashed ${color};background:${color}22;pointer-events:none">
      <span style="position:absolute;top:-18px;right:0;background:${color};color:#fff;font-size:10px;padding:1px 6px;border-radius:8px;white-space:nowrap">${label}</span>
    </div>` : '';
  wrap.innerHTML = `
    <div style="position:relative;display:inline-block;max-width:100%">
      <img src="${_certTemplate.imageUrl}" id="certTemplateImg" style="max-width:100%;display:block;border-radius:8px;border:1px solid var(--border);cursor:crosshair;user-select:none">
      ${marker('name', 'اسم الطالبة', '#1e8449')}
      ${marker('subject', 'المادة/البرنامج', '#2266cc')}
      ${marker('date', 'التاريخ', '#c9852b')}
    </div>`;
  setupTemplateBoxDrag(document.getElementById('certTemplateImg'), _certTemplate, 'certFieldToPlace', 'certFontSize', renderCertTemplateUI, syncCertFontSizeInput);
  syncCertFontSizeInput();
}

// ارسمي مستطيل بالسحب (دوسي واسحبي) عشان تحددي مكان وعرض البيانة على القالب
function setupTemplateBoxDrag(imgEl, template, fieldSelectId, fontSizeInputId, rerender, syncFontSize) {
  if (!imgEl) return;
  let startX = 0, startY = 0;
  imgEl.onmousedown = (e) => {
    e.preventDefault();
    const rect = imgEl.getBoundingClientRect();
    startX = (e.clientX - rect.left) / rect.width * 100;
    startY = (e.clientY - rect.top) / rect.height * 100;
  };
  imgEl.onmouseup = (e) => {
    const rect = imgEl.getBoundingClientRect();
    const endX = (e.clientX - rect.left) / rect.width * 100;
    const endY = (e.clientY - rect.top) / rect.height * 100;
    let x = Math.min(startX, endX), y = Math.min(startY, endY);
    let width  = Math.abs(endX - startX);
    let height = Math.abs(endY - startY);
    if (width < 3)  width  = 25; // مجرد دوسة من غير سحب — عرض افتراضي معقول
    if (height < 2) height = 7;
    const field = document.getElementById(fieldSelectId).value;
    if (!template.fields) template.fields = {};
    template.fields[field] = {
      x, y, width, height,
      fontSize: template.fields[field]?.fontSize || Number(document.getElementById(fontSizeInputId)?.value || 60),
      color: template.fields[field]?.color || '#000000',
    };
    rerender();
    syncFontSize();
  };
}

// خانة حجم الخط بتعرض/تعدّل حجم خط البيانة المختارة حاليًا في القائمة، وتعيد رسم المعاينة فورًا
function syncCertFontSizeInput() {
  const sizeInput = document.getElementById('certFontSize');
  const fieldSel  = document.getElementById('certFieldToPlace');
  if (!sizeInput || !fieldSel) return;
  const current = _certTemplate?.fields?.[fieldSel.value]?.fontSize;
  sizeInput.value = current || 60;
}

window.applyCertFontSize = () => {
  const field = document.getElementById('certFieldToPlace')?.value;
  const size  = Number(document.getElementById('certFontSize')?.value || 60);
  if (!_certTemplate?.fields?.[field]) { showToast('حددي مكان البيانة دي على الصورة الأول'); return; }
  _certTemplate.fields[field].fontSize = size;
  renderCertTemplateUI();
};

window.uploadCertTemplate = async () => {
  const file = document.getElementById('certTemplateFile')?.files?.[0];
  if (!file) { showToast('اختاري صورة القالب الأول'); return; }
  try {
    showToast('جاري رفع القالب...');
    const url = await uploadToCloudinary(file);
    _certTemplate = { imageUrl: url, fields: (_certTemplate?.fields) || {} };
    renderCertTemplateUI();
    showToast('✅ اترفع القالب — دلوقتي حددي أماكن الاسم والمادة والتاريخ وبعدين احفظي');
  } catch (e) {
    console.error('uploadCertTemplate:', e);
    showToast('❌ حصل خطأ في رفع القالب');
  }
};

window.saveCertTemplate = async () => {
  if (!_certTemplate?.imageUrl) { showToast('ارفعي القالب الأول'); return; }
  if (!_certTemplate.fields?.name) { showToast('حددي مكان اسم الطالبة على القالب الأول'); return; }
  try {
    await setDoc(doc(db, 'settings', 'certificateTemplate'), _certTemplate);
    showToast('✅ اتحفظ إعداد قالب الشهادة');
  } catch (e) {
    console.error('saveCertTemplate:', e);
    showToast('❌ خطأ في الحفظ');
  }
};

// بيرسم القالب + البيانات على canvas ويرفع الناتج Cloudinary، ويرجع رابط الصورة
function generateCertificateImage(studentName, subjectText, dateText) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const f = _certTemplate.fields || {};
        const draw = (text, field) => {
          if (!field || !text) return;
          const boxW = canvas.width  * (field.width  || 25) / 100; // 25% افتراضي لو القالب اتظبط بالنظام القديم (نقطة بس)
          const boxH = canvas.height * (field.height || 7) / 100;
          let fontSize = field.fontSize || 60;
          ctx.font = `${fontSize}px 'Amiri', 'Noto Naskh Arabic', serif`;
          while (ctx.measureText(text).width > boxW && fontSize > 8) {
            fontSize -= 2;
            ctx.font = `${fontSize}px 'Amiri', 'Noto Naskh Arabic', serif`;
          }
          ctx.fillStyle = field.color || '#000000';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.direction = 'rtl';
          const cx = canvas.width  * field.x / 100 + boxW / 2;
          const cy = canvas.height * field.y / 100 + boxH / 2;
          ctx.fillText(text, cx, cy);
        };
        draw(studentName, f.name);
        draw(subjectText, f.subject);
        draw(dateText, f.date);
        canvas.toBlob(async (blob) => {
          try {
            const file = new File([blob], 'certificate.png', { type: 'image/png' });
            resolve(await uploadToCloudinary(file));
          } catch (err) { reject(err); }
        }, 'image/png');
      } catch (err) { reject(err); }
    };
    img.onerror = reject;
    img.src = _certTemplate.imageUrl;
  });
}

function renderCertStudentSelect() {
  const sel = document.getElementById('certStudentSelect');
  if (!sel) return;
  const students = allStudents
    .filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  const current = sel.value;
  sel.innerHTML = '<option value="">— اختاري الطالبة —</option>' +
    students.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  if (current) sel.value = current;
}

window.issueSingleCertificate = async () => {
  if (!_certTemplate?.imageUrl || !_certTemplate.fields?.name) { showToast('لازم تظبطي قالب الشهادة وتحفظيه فوق الأول'); return; }
  const studentId   = document.getElementById('certStudentSelect')?.value;
  const subjectText = document.getElementById('certSubjectInput')?.value.trim() || '';
  const dateText    = document.getElementById('certDateInput')?.value.trim() || new Date().toLocaleDateString('ar-EG');
  if (!studentId) { showToast('اختاري الطالبة'); return; }
  const student = allStudents.find(s => s.id === studentId);
  if (!student) { showToast('الطالبة مش موجودة'); return; }
  try {
    showToast('جاري إصدار الشهادة...');
    const url = await generateCertificateImage(student.name || '', subjectText, dateText);
    await addDoc(collection(db, 'students', studentId, 'certificates'), {
      title: subjectText || 'شهادة',
      fileUrl: url,
      level: await resolveLevel(db, studentId),
      createdAt: serverTimestamp(),
    });
    showToast('✅ اتصدرت الشهادة وحُطت في ملف الطالبة');
  } catch (e) {
    console.error('issueSingleCertificate:', e);
    showToast('❌ حصل خطأ أثناء إصدار الشهادة');
  }
};

// نسبة الحضور ونسبة الدرجات لطالبة — مطابق لمنطق صفحة الطالبة الشخصية، لفحص الاستحقاق
async function getStudentEligibilityStats(studentId) {
  const [sessSnap, gradeSnap] = await Promise.all([
    getDocs(collection(db, 'students', studentId, 'sessions')),
    getDocs(collection(db, 'students', studentId, 'grades')),
  ]);
  const sessions = sessSnap.docs.map(d => d.data());
  const grades   = gradeSnap.docs.map(d => d.data());

  let excusedSeen = 0, present = 0, total = 0;
  const entries = [];
  [...sessions].sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .forEach(s => Object.values(s.subjects || {}).forEach(v => entries.push(v)));
  entries.forEach(v => {
    const effective = v === 'excused' ? (++excusedSeen <= 3 ? 'excused' : 'absent') : v;
    if (effective === 'present') { present++; total++; }
    else if (effective === 'absent') { total++; }
  });
  const attPct = total ? Math.round(present / total * 100) : null;

  const base = grades.filter(g => g.active !== false && (g.addType || 'subjectTotal') === 'subjectTotal' && g.total > 0);
  const bonusScore = grades
    .filter(g => g.active !== false && (g.addType === 'subjectBonus' || g.addType === 'overallBonus'))
    .reduce((s, g) => s + Number(g.score || 0), 0);
  const penaltyRules  = await loadPenaltyRules(db);
  const lateDeduction = totalDeduction(sessions, studentId, penaltyRules).total;
  const earned = base.reduce((s, g) => s + Number(g.score || 0), 0) + bonusScore - lateDeduction;
  const max    = base.reduce((s, g) => s + Number(g.total || 0), 0);
  const gradePct = max > 0 ? Math.round(earned / max * 100) : null;

  return { attPct, gradePct };
}

window.issueBulkCertificates = async () => {
  if (!_certTemplate?.imageUrl || !_certTemplate.fields?.name) { showToast('لازم تظبطي قالب الشهادة وتحفظيه فوق الأول'); return; }
  const subjectText = document.getElementById('certBulkSubjectInput')?.value.trim() || '';
  const dateText     = document.getElementById('certBulkDateInput')?.value.trim() || new Date().toLocaleDateString('ar-EG');
  const minAtt   = Number(document.getElementById('certMinAtt')?.value || 0);
  const minGrade = Number(document.getElementById('certMinGrade')?.value || 0);

  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
  if (!confirm(`هيتم فحص ${students.length} طالبة، وإصدار شهادة تلقائيًا لكل واحدة مستوفية الشرط (حضور ≥ ${minAtt}% ودرجات ≥ ${minGrade}%). ده ممكن ياخد وقت حسب عدد الطالبات. تكملي؟`)) return;

  let checked = 0, issued = 0, failed = 0;
  showToast('جاري الفحص والإصدار...');
  for (const student of students) {
    checked++;
    try {
      const { attPct, gradePct } = await getStudentEligibilityStats(student.id);
      const attOk   = minAtt   <= 0 || (attPct   !== null && attPct   >= minAtt);
      const gradeOk = minGrade <= 0 || (gradePct !== null && gradePct >= minGrade);
      if (!attOk || !gradeOk) continue;
      const url = await generateCertificateImage(student.name || '', subjectText, dateText);
      await addDoc(collection(db, 'students', student.id, 'certificates'), {
        title: subjectText || 'شهادة',
        fileUrl: url,
        level: await resolveLevel(db, student.id),
        createdAt: serverTimestamp(),
      });
      issued++;
    } catch (e) {
      console.error('issueBulkCertificates:', student.id, e);
      failed++;
    }
  }
  showToast?.(`✅ اتفحصت ${checked} طالبة، اتصدرلها ${issued} شهادة${failed ? ` (فشل ${failed})` : ''}`);
};

// شهادة متعددة الخانات (قيم من جدول الدرجات) — بتتركّب مرة واحدة جوه نافذة الشهادات
let _multiCert = null;
window.openAutoCertModal = () => {
  document.getElementById('autoCertModal').style.display = 'flex';
  renderCertTemplateUI();
  renderCertStudentSelect();
  const wrap = document.getElementById('multiCertWrap');
  if (wrap) {
    if (!_multiCert) _multiCert = mountMultiCert({ container: wrap, db, getStudents: () => allStudents, uploadToCloudinary, toast: showToast, getEligibility: getStudentEligibilityStats });
    else _multiCert.refresh();
  }
};

loadCertTemplate();

// ── نظام الإجازات التلقائي (زي الشهادات بالظبط، لكن بيحفظ في مجموعة awards) ──
let _awardTemplate = null;

window.loadAwardTemplate = async () => {
  try {
    const snap = await getDoc(doc(db, 'settings', 'awardTemplate'));
    _awardTemplate = snap.exists() ? snap.data() : null;
    renderAwardTemplateUI();
  } catch (e) { console.error('loadAwardTemplate:', e); }
};

function renderAwardTemplateUI() {
  const wrap = document.getElementById('awardTemplateWrap');
  if (!wrap) return;
  if (!_awardTemplate?.imageUrl) {
    wrap.innerHTML = `<div style="color:var(--text-mid);font-size:13px">لسه معملتيش رفع قالب إجازة.</div>`;
    return;
  }
  const f = _awardTemplate.fields || {};
  const marker = (key, label, color) => f[key] ? `
    <div style="position:absolute;left:${f[key].x}%;top:${f[key].y}%;width:${f[key].width}%;height:${f[key].height}%;border:2px dashed ${color};background:${color}22;pointer-events:none">
      <span style="position:absolute;top:-18px;right:0;background:${color};color:#fff;font-size:10px;padding:1px 6px;border-radius:8px;white-space:nowrap">${label}</span>
    </div>` : '';
  wrap.innerHTML = `
    <div style="position:relative;display:inline-block;max-width:100%">
      <img src="${_awardTemplate.imageUrl}" id="awardTemplateImg" style="max-width:100%;display:block;border-radius:8px;border:1px solid var(--border);cursor:crosshair;user-select:none">
      ${marker('name', 'اسم الطالبة', '#1e8449')}
      ${marker('subject', 'بيان الإجازة', '#2266cc')}
      ${marker('date', 'التاريخ', '#c9852b')}
    </div>`;
  setupTemplateBoxDrag(document.getElementById('awardTemplateImg'), _awardTemplate, 'awardFieldToPlace', 'awardFontSize', renderAwardTemplateUI, syncAwardFontSizeInput);
  syncAwardFontSizeInput();
}

function syncAwardFontSizeInput() {
  const sizeInput = document.getElementById('awardFontSize');
  const fieldSel  = document.getElementById('awardFieldToPlace');
  if (!sizeInput || !fieldSel) return;
  sizeInput.value = _awardTemplate?.fields?.[fieldSel.value]?.fontSize || 60;
}

window.applyAwardFontSize = () => {
  const field = document.getElementById('awardFieldToPlace')?.value;
  const size  = Number(document.getElementById('awardFontSize')?.value || 60);
  if (!_awardTemplate?.fields?.[field]) { showToast('حددي مكان البيانة دي على الصورة الأول'); return; }
  _awardTemplate.fields[field].fontSize = size;
  renderAwardTemplateUI();
};

window.uploadAwardTemplate = async () => {
  const file = document.getElementById('awardTemplateFile')?.files?.[0];
  if (!file) { showToast('اختاري صورة القالب الأول'); return; }
  try {
    showToast('جاري رفع القالب...');
    const url = await uploadToCloudinary(file);
    _awardTemplate = { imageUrl: url, fields: (_awardTemplate?.fields) || {} };
    renderAwardTemplateUI();
    showToast('✅ اترفع القالب — دلوقتي حددي أماكن الاسم والبيان والتاريخ وبعدين احفظي');
  } catch (e) {
    console.error('uploadAwardTemplate:', e);
    showToast('❌ حصل خطأ في رفع القالب');
  }
};

window.saveAwardTemplate = async () => {
  if (!_awardTemplate?.imageUrl) { showToast('ارفعي القالب الأول'); return; }
  if (!_awardTemplate.fields?.name) { showToast('حددي مكان اسم الطالبة على القالب الأول'); return; }
  try {
    await setDoc(doc(db, 'settings', 'awardTemplate'), _awardTemplate);
    showToast('✅ اتحفظ إعداد قالب الإجازة');
  } catch (e) {
    console.error('saveAwardTemplate:', e);
    showToast('❌ خطأ في الحفظ');
  }
};

function generateAwardImage(studentName, subjectText, dateText) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const f = _awardTemplate.fields || {};
        const draw = (text, field) => {
          if (!field || !text) return;
          const boxW = canvas.width  * (field.width  || 25) / 100; // 25% افتراضي لو القالب اتظبط بالنظام القديم (نقطة بس)
          const boxH = canvas.height * (field.height || 7) / 100;
          let fontSize = field.fontSize || 60;
          ctx.font = `${fontSize}px 'Amiri', 'Noto Naskh Arabic', serif`;
          while (ctx.measureText(text).width > boxW && fontSize > 8) {
            fontSize -= 2;
            ctx.font = `${fontSize}px 'Amiri', 'Noto Naskh Arabic', serif`;
          }
          ctx.fillStyle = field.color || '#000000';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.direction = 'rtl';
          const cx = canvas.width  * field.x / 100 + boxW / 2;
          const cy = canvas.height * field.y / 100 + boxH / 2;
          ctx.fillText(text, cx, cy);
        };
        draw(studentName, f.name);
        draw(subjectText, f.subject);
        draw(dateText, f.date);
        canvas.toBlob(async (blob) => {
          try {
            const file = new File([blob], 'award.png', { type: 'image/png' });
            resolve(await uploadToCloudinary(file));
          } catch (err) { reject(err); }
        }, 'image/png');
      } catch (err) { reject(err); }
    };
    img.onerror = reject;
    img.src = _awardTemplate.imageUrl;
  });
}

function renderAwardStudentSelect() {
  const sel = document.getElementById('awardStudentSelect');
  if (!sel) return;
  const students = allStudents
    .filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  const current = sel.value;
  sel.innerHTML = '<option value="">— اختاري الطالبة —</option>' +
    students.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  if (current) sel.value = current;
}

window.issueSingleAward = async () => {
  if (!_awardTemplate?.imageUrl || !_awardTemplate.fields?.name) { showToast('لازم تظبطي قالب الإجازة وتحفظيه فوق الأول'); return; }
  const studentId   = document.getElementById('awardStudentSelect')?.value;
  const subjectText = document.getElementById('awardSubjectInput')?.value.trim() || '';
  const dateText    = document.getElementById('awardDateInput')?.value.trim() || new Date().toLocaleDateString('ar-EG');
  if (!studentId) { showToast('اختاري الطالبة'); return; }
  const student = allStudents.find(s => s.id === studentId);
  if (!student) { showToast('الطالبة مش موجودة'); return; }
  try {
    showToast('جاري إصدار الإجازة...');
    const url = await generateAwardImage(student.name || '', subjectText, dateText);
    await addDoc(collection(db, 'students', studentId, 'awards'), {
      title: subjectText || 'إجازة',
      date: dateText,
      fileUrl: url,
      level: await resolveLevel(db, studentId),
      createdAt: serverTimestamp(),
    });
    showToast('✅ اتصدرت الإجازة وحُطت في ملف الطالبة');
  } catch (e) {
    console.error('issueSingleAward:', e);
    showToast('❌ حصل خطأ أثناء إصدار الإجازة');
  }
};

window.issueBulkAwards = async () => {
  if (!_awardTemplate?.imageUrl || !_awardTemplate.fields?.name) { showToast('لازم تظبطي قالب الإجازة وتحفظيه فوق الأول'); return; }
  const subjectText = document.getElementById('awardBulkSubjectInput')?.value.trim() || '';
  const dateText     = document.getElementById('awardBulkDateInput')?.value.trim() || new Date().toLocaleDateString('ar-EG');
  const minAtt   = Number(document.getElementById('awardMinAtt')?.value || 0);
  const minGrade = Number(document.getElementById('awardMinGrade')?.value || 0);

  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
  if (!confirm(`هيتم فحص ${students.length} طالبة، وإصدار إجازة تلقائيًا لكل واحدة مستوفية الشرط (حضور ≥ ${minAtt}% ودرجات ≥ ${minGrade}%). ده ممكن ياخد وقت حسب عدد الطالبات. تكملي؟`)) return;

  let checked = 0, issued = 0, failed = 0;
  showToast('جاري الفحص والإصدار...');
  for (const student of students) {
    checked++;
    try {
      const { attPct, gradePct } = await getStudentEligibilityStats(student.id);
      const attOk   = minAtt   <= 0 || (attPct   !== null && attPct   >= minAtt);
      const gradeOk = minGrade <= 0 || (gradePct !== null && gradePct >= minGrade);
      if (!attOk || !gradeOk) continue;
      const url = await generateAwardImage(student.name || '', subjectText, dateText);
      await addDoc(collection(db, 'students', student.id, 'awards'), {
        title: subjectText || 'إجازة',
        date: dateText,
        fileUrl: url,
        level: await resolveLevel(db, student.id),
        createdAt: serverTimestamp(),
      });
      issued++;
    } catch (e) {
      console.error('issueBulkAwards:', student.id, e);
      failed++;
    }
  }
  showToast?.(`✅ اتفحصت ${checked} طالبة، اتصدرلها ${issued} إجازة${failed ? ` (فشل ${failed})` : ''}`);
};

window.openAutoAwardModal = () => {
  document.getElementById('autoAwardModal').style.display = 'flex';
  renderAwardTemplateUI();
  renderAwardStudentSelect();
};

loadAwardTemplate();

// ── حذف اختبار جماعي من عند كل الطالبات ─────────────────────

// ── تصحيح درجات المشاركة القديمة (نقلها لنوع "بونص" بدل "جزء من توتال المادة") ──
// إجراء لمرة واحدة: قبل كده كانت درجة المشاركة بتتسجل بـ total:10 وبدون addType،
// فكانت بتدخل في متوسط اختبارات المادة وتبوّظه. هنا بنحوّلها لـ subjectBonus
// (تتضاف فوق درجة المادة بالرقم زي ما هو، من غير سقف) ونشيل الـ total الثابت.
window.fixOldParticipationGrades = async () => {
  if (!confirm('هيتم تصحيح كل درجات المشاركة القديمة عشان تتحسب "بونص" فوق درجة المادة بدل ما تدخل في متوسط الاختبارات. الإجراء ده لمرة واحدة ومينفعش يتراجع فيه. تكملي؟')) return;
  try {
    const snap = await getDocs(collectionGroup(db, 'grades'));
    let fixed = 0, checked = 0;
    for (const d of snap.docs) {
      if (!d.id.startsWith('participation_')) continue;
      checked++;
      const data = d.data();
      if (data.addType === 'subjectBonus' && data.total === undefined) continue; // اتصحّحت قبل كده
      await updateDoc(d.ref, { addType: 'subjectBonus', total: deleteField() });
      fixed++;
    }
    alert(`تم فحص ${checked} درجة مشاركة، وتصحيح ${fixed} منها.`);
  } catch (e) {
    console.error('fixOldParticipationGrades:', e);
    alert('حصل خطأ أثناء التصحيح: ' + e.message);
  }
};

// ملحوظة: زرار "تصحيح توتال اختبارات البونص اللي اتصفّر" اتشال — كان بيشيل
// total من أي اختبار نوعه بونص من غير تفرقة، فمسح بيانات صحيحة لاختبارات
// زي "الإثرائيات" اللي فعلًا محتاجة توتال ثابت. التصحيح دلوقتي بيتم يدويًا
// من "حذف اختبار جماعي" ← تعديل، لكل اختبار على حدة.

// ── مسح كل الدرجات والغياب ─────────────────────────────────────

window.openResetDataModal = async (defaultType) => {
  const modal = document.getElementById('resetDataModal');
  const list  = document.getElementById('resetStudentsList');
  modal.style.display = 'flex';
  list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">جارٍ التحميل...</div>';

  if (defaultType) {
    const radio = document.querySelector(`input[name="resetType"][value="${defaultType}"]`);
    if (radio) radio.checked = true;
  }

  try {
    const snap = await getDocs(collection(db, 'students'));
    const studentsWithData = [];

    await Promise.all(snap.docs.map(async sDoc => {
      const data = sDoc.data();
      const gradesSnap   = await getDocs(collection(db, 'students', sDoc.id, 'grades'));
      const sessionsSnap = await getDocs(collection(db, 'students', sDoc.id, 'sessions'));
      if (gradesSnap.size > 0 || sessionsSnap.size > 0) {
        studentsWithData.push({
          id: sDoc.id,
          name: data.name || 'طالبة',
          archived: !!data.archived,
          grades: gradesSnap.size,
          sessions: sessionsSnap.size,
        });
      }
    }));

    if (studentsWithData.length === 0) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-mid);font-size:13px;padding:20px">لا توجد بيانات للمسح</div>';
      return;
    }

    window._resetStudentsCache = studentsWithData;
    list.innerHTML = studentsWithData.map(s => `
      <label style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:rgba(92,61,46,0.04);border-radius:8px;cursor:pointer">
        <input type="checkbox" class="reset-student-cb" data-id="${s.id}" checked style="width:16px;height:16px"/>
        <div style="flex:1">
          <div style="font-size:13px;font-weight:600">${s.name} ${s.archived ? '<span style="font-size:10px;color:#e67e22">(مؤرشفة)</span>' : ''}</div>
          <div style="font-size:11px;color:var(--text-mid)">
            ${s.grades > 0 ? `📊 ${s.grades} درجة` : ''}
            ${s.sessions > 0 ? `📋 ${s.sessions} سجل حضور` : ''}
          </div>
        </div>
      </label>`).join('');

  } catch(e) {
    list.innerHTML = `<div style="color:#e74c3c;font-size:13px;padding:10px">خطأ: ${e.message}</div>`;
  }
};

window.selectAllResetStudents = (val) => {
  document.querySelectorAll('.reset-student-cb').forEach(cb => cb.checked = val);
};

window.confirmResetSelected = async () => {
  const type = document.querySelector('input[name="resetType"]:checked')?.value || 'all';
  const selected = [...document.querySelectorAll('.reset-student-cb:checked')].map(cb => cb.dataset.id);

  if (!selected.length) { alert('اختاري طالبة واحدة على الأقل'); return; }

  const typeName = type === 'grades' ? 'الدرجات' : type === 'sessions' ? 'الحضور والغياب' : 'الدرجات والحضور';
  if (!confirm(`متأكدة من مسح ${typeName} من عند ${selected.length} طالبة؟`)) return;

  const types = type === 'all' ? ['grades', 'sessions'] : [type];
  let totalGrades = 0, totalSessions = 0;

  try {
    await Promise.all(selected.map(async sid => {
      await Promise.all(types.map(async sub => {
        const subSnap = await getDocs(collection(db, 'students', sid, sub));
        if (sub === 'grades') totalGrades += subSnap.size;
        if (sub === 'sessions') totalSessions += subSnap.size;
        await Promise.all(subSnap.docs.map(d => deleteDoc(doc(db, 'students', sid, sub, d.id))));
      }));
    }));

    let summary = `✅ تم المسح:
`;
    if (totalGrades > 0) summary += `• ${totalGrades} درجة
`;
    if (totalSessions > 0) summary += `• ${totalSessions} سجل حضور
`;
    summary += `• من عند ${selected.length} طالبة`;
    alert(summary);

    document.getElementById('resetDataModal').style.display = 'none';
    showToast('✅ تم المسح بنجاح');
  } catch(e) {
    showToast('خطأ: ' + e.message);
  }
};

// ══════════════════════════════════════════════════════════════
//  استيراد حضور من ملف Excel (شكل أسبوعي: أعمدة = أيام)
// ══════════════════════════════════════════════════════════════
const EA_DAY_OFFSETS = { 'الأحد': 0, 'الاثنين': 1, 'الإثنين': 1, 'الثلاثاء': 2, 'الأربعاء': 3, 'الخميس': 4, 'الجمعة': 5, 'السبت': 6 };

// تاريخ اليوم بتوقيت الجهاز المحلي (من غير تحويل لـ UTC) — بديل آمن لـ new Date().toISOString()
function todayLocalISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function eaAddDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  // ملحوظة: متستخدميش toISOString() هنا — بتحوّل للتوقيت العالمي (UTC)
  // وبما إن توقيت مصر أسبق من UTC، كانت بتزوّق التاريخ يوم للخلف كل مرة تتنادى فيها
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

window.openExcelAttModal = () => {
  document.getElementById('excelAttModal').style.display = 'flex';
  document.getElementById('eaDate').value = '';
  document.getElementById('eaFile').value = '';
  document.getElementById('eaStatus').style.display = 'none';
  document.getElementById('eaPreviewSection').style.display = 'none';
  window._eaParsed = null;
  window._eaExtraSubjects = [];
  document.getElementById('eaExtraSubjectSelect').innerHTML =
    `<option value="">— اختاري مادة تضيفيها يدويًا —</option>` +
    _baAllSubjects.map(s => `<option>${s}</option>`).join('');
  eaRenderExtraSubjects();
  eaRenderDaySubjects();
};

// مربعات اختيار فردية لمواد كل يوم (بدل الكل/ولا حاجة) — كل يوم بمواده المعتمدة من الجدول
function eaRenderDaySubjects() {
  const c = document.getElementById('eaDaySubjectsInfo');
  if (!c) return;
  const days = Object.keys(BA_DAY_SUBJECTS);
  c.innerHTML = `
    <div style="font-size:12px;color:var(--text-mid);margin-bottom:6px">اختاري مواد كل يوم اللي عايزة تدخليها من الملف (مش لازم كلها). ⚠️ ترتيب اختيارك لازم يطابق ترتيب الرموز في خلية كل يوم بالملف.</div>
    <div style="display:flex;flex-direction:column;gap:6px;background:var(--beige2);border:1px solid var(--border);border-radius:8px;padding:8px 10px">
      ${days.map(day => `
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:12px;font-weight:600;min-width:60px;flex-shrink:0">${esc(day)}</span>
          ${BA_DAY_SUBJECTS[day].map(s => `
            <label style="display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer">
              <input type="checkbox" class="ea-day-subject-check" data-day="${esc(day)}" value="${esc(s)}" checked/> ${esc(s)}
            </label>`).join('')}
        </div>`).join('')}
    </div>`;
}

window.closeExcelAttModal = () => {
  document.getElementById('excelAttModal').style.display = 'none';
};

window.eaAddExtraSubject = () => {
  const sel = document.getElementById('eaExtraSubjectSelect');
  const name = sel.value;
  if (!name) return;
  window._eaExtraSubjects = window._eaExtraSubjects || [];
  window._eaExtraSubjects.push(name);
  sel.value = '';
  eaRenderExtraSubjects();
};
window.eaRemoveExtraSubject = (i) => {
  window._eaExtraSubjects.splice(i, 1);
  eaRenderExtraSubjects();
};
function eaRenderExtraSubjects() {
  const c = document.getElementById('eaExtraSubjectsList');
  if (!c) return;
  c.innerHTML = (window._eaExtraSubjects || []).map((s, i) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;background:var(--beige2);border:1px solid var(--border);border-radius:14px;padding:3px 10px;font-size:11px;margin:2px 4px 2px 0">${esc(s)} <button type="button" onclick="eaRemoveExtraSubject(${i})" style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:12px;padding:0;line-height:1">✕</button></span>`
  ).join('');
}

// بتاخد اسم المادة المناسب لليوم ده من المربعات المختارة فرديًا + أي مواد إضافية اتضافت يدويًا
function eaPeriodLabel(day, i) {
  const base = [...document.querySelectorAll(`.ea-day-subject-check[data-day="${CSS.escape(day)}"]:checked`)].map(cb => cb.value);
  const subjNames = [...base, ...(window._eaExtraSubjects || [])];
  return subjNames[i] || ['الحصة الأولى', 'الحصة الثانية', 'الحصة الثالثة', 'الحصة الرابعة', 'الحصة الخامسة'][i] || `الحصة ${i + 1}`;
}

window.parseAttendanceExcelUI = async () => {
  const fileInput   = document.getElementById('eaFile');
  const file        = fileInput.files[0];
  const weekStart   = document.getElementById('eaDate').value; // تاريخ يوم الأحد

  if (!file) { showToast('اختاري ملف أولاً'); return; }
  if (!weekStart) { showToast('حددي تاريخ يوم الأحد لهذا الأسبوع'); return; }

  const status = document.getElementById('eaStatus');
  status.style.display = 'block';
  status.textContent = '⏳ جارٍ قراءة الملف...';

  try {
    const XLSXmod = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const buffer = await file.arrayBuffer();
    const wb = XLSXmod.read(buffer, { type: 'array' });

    const sheetNames = wb.SheetNames;

    const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived);
    const fullNameMap = new Map();
    const firstNameMap = new Map();
    students.forEach(s => {
      fullNameMap.set(normalizeName(s.name), s);
      const fn = firstNameNormalized(s.name);
      if (!firstNameMap.has(fn)) firstNameMap.set(fn, []);
      firstNameMap.get(fn).push(s);
    });

    const parsedRows = [];

    sheetNames.forEach((sheetName, sheetIdx) => {
      const ws = wb.Sheets[sheetName];
      const rows = XLSXmod.utils.sheet_to_json(ws, { header: 1, defval: '' });
      if (!rows.length) return;
      const header = rows[0];
      const dayCols = [];
      for (let c = 1; c < header.length; c++) {
        const label = String(header[c] || '').trim();
        const canonDay = canonicalDayName(label);
        if (EA_DAY_OFFSETS[canonDay] !== undefined) dayCols.push({ col: c, day: canonDay });
      }
      if (!dayCols.length) return; // شيت مفيهوش أعمدة أيام معروفة — تجاهليه

      // كل شيت بيمثل أسبوع تاني — نزود 7 أيام لكل شيت بعد الأول
      // (بافتراض إن ترتيب الشيتات في الملف هو نفسه الترتيب الزمني للأسابيع)
      const sheetWeekStart = eaAddDays(weekStart, sheetIdx * 7);

      for (let r = 1; r < rows.length; r++) {
        const rawName = String(rows[r][0] || '').trim();
        if (!rawName) continue;

        const exact = fullNameMap.get(normalizeName(rawName));
        let studentId = null, matchType = 'none';
        if (exact) { studentId = exact.id; matchType = 'exact'; }
        else {
          const candidates = firstNameMap.get(firstNameNormalized(rawName)) || [];
          if (candidates.length === 1) { studentId = candidates[0].id; matchType = 'suggested'; }
          else if (candidates.length > 1) matchType = 'ambiguous';
        }

        dayCols.forEach(({ col, day }) => {
          const raw = String(rows[r][col] || '').trim();
          if (!raw) return;
          const marks = raw.match(ATT_MSG_EMOJI_RE) || [];
          const noteText = raw.replace(ATT_MSG_EMOJI_RE, '').trim();
          const periods = marks.map(m => m.includes('✅') ? 'present' : m.includes('❌') ? 'absent' : 'excused');
          const date = eaAddDays(sheetWeekStart, EA_DAY_OFFSETS[day]);
          parsedRows.push({
            _idx: parsedRows.length,
            sheet: sheetName, rawName, studentId, matchType,
            day, date, periods, note: noteText,
            suspicious: periods.length === 0 || periods.length > 5,
          });
        });
      }
    });

    window._eaParsed = parsedRows;
    renderEAPreview(parsedRows);
    document.getElementById('eaPreviewSection').style.display = 'block';
    status.textContent = `✅ تم تحليل ${parsedRows.length} خلية عبر ${sheetNames.length} شيت`;
  } catch(e) {
    console.error('parseAttendanceExcelUI:', e);
    status.textContent = '❌ خطأ: ' + e.message;
  }
};

function renderEAPreview(rows) {
  const exactCount = rows.filter(r => r.matchType === 'exact').length;
  const reviewRows = rows.filter(r => r.matchType !== 'exact');
  document.getElementById('eaSummary').innerHTML =
    `✅ <strong>${exactCount}</strong> خلية تطابقت تلقائيًا` +
    (reviewRows.length ? ` — 🔶 <strong>${reviewRows.length}</strong> محتاجة مراجعة` : '');

  const nmDiv = document.getElementById('eaNotMentioned');
  const uniqueNames = [...new Set(reviewRows.map(r => r.rawName))];
  if (uniqueNames.length) {
    nmDiv.style.display = 'block';
    nmDiv.innerHTML = `🔶 أسماء محتاجة اختيار الطالبة يدويًا:<br>` + uniqueNames.map(n => esc(n)).join('، ');
  } else {
    nmDiv.style.display = 'none';
  }

  // اجمعي الصفوف حسب (الاسم + الشيت) عشان العرض يبقى مختصر بدل صف لكل يوم
  const grouped = {};
  rows.forEach(r => {
    const key = `${r.rawName}|||${r.sheet}`;
    if (!grouped[key]) grouped[key] = { rawName: r.rawName, sheet: r.sheet, studentId: r.studentId, matchType: r.matchType, entries: [] };
    grouped[key].entries.push(r);
  });

  document.getElementById('eaRowsList').innerHTML = Object.values(grouped).map(g => {
    const daysHtml = g.entries.map(e => {
      const periodsHtml = e.periods.map((p, pi) => `
        <span style="display:inline-flex;align-items:center;gap:3px;margin-inline-end:10px;margin-bottom:3px">
          <span style="font-size:10px;color:var(--text-mid)">${esc(e.periodSubjects?.[pi] || eaPeriodLabel(e.day, pi))}</span>
          <select onchange="eaEditPeriod(${e._idx}, ${pi}, this.value)" style="font-size:11px;border:1px solid var(--border);border-radius:5px;padding:1px 3px;cursor:pointer">
            <option value="present" ${p === 'present' ? 'selected' : ''}>✅ حضور</option>
            <option value="absent" ${p === 'absent' ? 'selected' : ''}>❌ غياب</option>
            <option value="excused" ${p === 'excused' ? 'selected' : ''}>⭕ عذر</option>
          </select>
          <button type="button" onclick="eaRemovePeriod(${e._idx}, ${pi})" title="حذف المادة دي من الصف"
            style="background:none;border:none;color:#c0392b;cursor:pointer;font-size:12px;padding:0 2px;line-height:1">✕</button>
        </span>`).join('');
      return `
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:6px 8px;border-bottom:1px dashed var(--border);${e.suspicious ? 'background:rgba(201,133,43,0.1)' : ''}">
          <span style="font-size:11.5px;font-weight:700;min-width:64px;flex-shrink:0">${esc(e.day)}${e.suspicious ? ' ⚠️' : ''}</span>
          <div style="display:flex;flex-wrap:wrap;flex:1;align-items:center">${periodsHtml || '<span style="font-size:11px;color:var(--text-mid)">مفيش حصص</span>'}
            <select onchange="if(this.value){eaAddPeriod(${e._idx}, this.value);this.value='';}" title="إضافة مادة لهذا اليوم"
              style="font-size:10px;background:var(--beige2);border:1px solid var(--border);border-radius:5px;padding:2px 4px;cursor:pointer;font-family:inherit;margin-inline-end:6px">
              <option value="">+ مادة</option>
              ${_baAllSubjects.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
            </select>
          </div>
          <input type="text" value="${esc(e.note || '')}" placeholder="ملاحظة..." oninput="eaEditNote(${e._idx}, this.value)"
            style="width:120px;font-size:11px;border:1px solid var(--border);border-radius:5px;padding:3px 6px;font-family:inherit">
        </div>`;
    }).join('');
    return `<div style="padding:8px 10px;border-bottom:2px solid var(--border);font-size:11.5px;${g.matchType !== 'exact' ? 'background:rgba(201,162,39,0.08)' : ''}">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
        <span style="font-size:13px;font-weight:700">${esc(g.rawName)}</span>
        <span style="font-size:10px;color:var(--text-mid)">(${esc(g.sheet)})</span>
      </div>
      <select onchange="eaSelectStudent('${esc(g.rawName).replace(/'/g, "\\'")}','${esc(g.sheet).replace(/'/g, "\\'")}', this.value)" style="width:100%;margin-bottom:6px;border:1px solid var(--border);border-radius:6px;padding:4px 6px;font-family:inherit;font-size:11px">${buildStudentOptions(g.studentId)}</select>
      <div style="display:flex;flex-direction:column">${daysHtml}</div>
    </div>`;
  }).join('');
}

// تعديل حالة حصة معينة (حضور/غياب/عذر) مباشرة من المعاينة قبل الحفظ
window.eaEditPeriod = (idx, periodIdx, value) => {
  const row = (window._eaParsed || [])[idx];
  if (row) row.periods[periodIdx] = value;
};

// إضافة مادة (حصة) جديدة لصف معين — بتتحط باسم المادة اللي اخترتيها من القايمة، وحالتها الافتراضية "حضور"
window.eaAddPeriod = (idx, subjectName) => {
  const row = (window._eaParsed || [])[idx];
  if (!row) return;
  row.periods.push('present');
  row.periodSubjects = row.periodSubjects || [];
  row.periodSubjects[row.periods.length - 1] = subjectName || '';
  renderEAPreview(window._eaParsed);
};

// حذف مادة (حصة) معينة من صف — لو الطالبة ماحضرتش المادة دي أصلاً أو اتكتبت غلط
window.eaRemovePeriod = (idx, periodIdx) => {
  const row = (window._eaParsed || [])[idx];
  if (!row) return;
  row.periods.splice(periodIdx, 1);
  if (row.periodSubjects) row.periodSubjects.splice(periodIdx, 1);
  renderEAPreview(window._eaParsed);
};

// تعديل ملاحظة صف معين مباشرة من المعاينة قبل الحفظ
window.eaEditNote = (idx, value) => {
  const row = (window._eaParsed || [])[idx];
  if (row) row.note = value;
};

window.eaSelectStudent = (rawName, sheet, studentId) => {
  (window._eaParsed || []).forEach(r => {
    if (r.rawName === rawName && r.sheet === sheet) {
      r.studentId = studentId || null;
      r.matchType = studentId ? 'manual' : 'none';
    }
  });
};

window.confirmExcelAttendance = async () => {
  const rows = (window._eaParsed || []).filter(r => r.studentId);
  if (!rows.length) { showToast('مفيش صفوف صالحة للحفظ (راجعي الأسماء المحتاجة اختيار يدوي)'); return; }

  if (!confirm(`هيتم إنشاء ${rows.length} سجل حضور. متأكدة؟`)) return;

  const btn = document.querySelector('[onclick="confirmExcelAttendance()"]');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    await Promise.all(rows.map(async r => {
      const subjects = {};
      r.periods.forEach((status, i) => { subjects[r.periodSubjects?.[i] || eaPeriodLabel(r.day, i)] = status; });
      return addDoc(collection(db, 'students', r.studentId, 'sessions'), {
        day: `${r.day} (${r.sheet})`,
        date: r.date, subjects, level: await resolveLevel(db, r.studentId), createdAt: Date.now(),
      });
    }));

    const notesByStudent = {};
    rows.filter(r => r.note).forEach(r => {
      if (!notesByStudent[r.studentId]) notesByStudent[r.studentId] = [];
      notesByStudent[r.studentId].push(`[${r.date} ${r.day}] ${r.note}`);
    });
    await Promise.all(Object.entries(notesByStudent).map(async ([sid, lines]) => {
      const sSnap = await getDoc(doc(db, 'students', sid));
      const existing = sSnap.exists() ? (sSnap.data().notes || '') : '';
      const combined = (existing ? existing + '\n' : '') + lines.join('\n');
      await updateDoc(doc(db, 'students', sid), { notes: combined });
    }));

    showToast(`✅ تم تسجيل ${rows.length} سجل حضور${Object.keys(notesByStudent).length ? ` و${Object.keys(notesByStudent).length} ملاحظة` : ''}`);
    closeExcelAttModal();
  } catch(e) {
    showToast('❌ خطأ: ' + e.message);
    console.error('confirmExcelAttendance:', e);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> تأكيد وحفظ الحضور'; }
  }
};


// ── محرر الملاحظات الجماعي ──────────────────────────────────
window.openBulkNotesModal = () => {
  document.getElementById('bulkNotesModal').style.display = 'flex';
  document.getElementById('bnSharedNote').value = '';
  renderBNStudents();
};

window.closeBulkNotesModal = () => {
  document.getElementById('bulkNotesModal').style.display = 'none';
};

function renderBNStudents() {
  const list = document.getElementById('bnStudentsList');
  const students = allStudents.filter(s => s.name && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  list.innerHTML = students.map(s => `
    <div style="display:flex;align-items:flex-start;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border)">
      <input type="checkbox" class="bn-check" data-id="${s.id}" checked style="width:16px;height:16px;cursor:pointer;margin-top:6px;flex-shrink:0"/>
      <div style="flex:1">
        <div style="font-size:13px;font-weight:600;margin-bottom:4px">${esc(s.name || '—')}</div>
        <textarea class="bn-note" data-id="${s.id}" data-original="${esc(s.notes || '')}" rows="2" style="width:100%;border:1px solid var(--border);border-radius:6px;padding:6px 8px;font-family:inherit;font-size:12px;resize:vertical">${esc(s.notes || '')}</textarea>
      </div>
    </div>
  `).join('');
}

window.bnSelectAll = () => document.querySelectorAll('.bn-check').forEach(cb => cb.checked = true);
window.bnClearAll  = () => document.querySelectorAll('.bn-check').forEach(cb => cb.checked = false);

window.bnApplySharedNote = () => {
  const shared = document.getElementById('bnSharedNote').value.trim();
  if (!shared) { showToast('اكتبي الملاحظة المشتركة أولاً'); return; }
  const checkedIds = new Set([...document.querySelectorAll('.bn-check:checked')].map(cb => cb.dataset.id));
  document.querySelectorAll('.bn-note').forEach(ta => {
    if (!checkedIds.has(ta.dataset.id)) return;
    ta.value = (ta.value ? ta.value + '\n' : '') + shared;
  });
  showToast(`✅ اتضافت الملاحظة لـ ${checkedIds.size} طالبة (متنسيش تدوسي "حفظ التعديلات")`);
};

window.saveBulkNotes = async () => {
  const textareas = [...document.querySelectorAll('.bn-note')];
  const changed = textareas.filter(ta => ta.value !== ta.dataset.original);
  if (!changed.length) { showToast('مفيش أي تعديل جديد'); return; }

  const btn = document.querySelector('[onclick="saveBulkNotes()"]');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ...'; }

  try {
    await Promise.all(changed.map(ta =>
      updateDoc(doc(db, 'students', ta.dataset.id), { notes: ta.value })
    ));
    showToast(`✅ تم حفظ ملاحظات ${changed.length} طالبة`);
    closeBulkNotesModal();
  } catch(e) {
    showToast('❌ خطأ: ' + e.message);
    console.error('saveBulkNotes:', e);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ التعديلات'; }
  }
};
