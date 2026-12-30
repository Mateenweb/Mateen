import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, query, orderBy, where, onSnapshot, addDoc, getDoc, doc, updateDoc, deleteDoc, arrayUnion, getDocs, setDoc, writeBatch }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { effectiveRole, mountTestModeSwitcher } from "./test-mode.js";
import { getAudienceCtx, audConstraint, audienceOptionsHTML } from "./audience.js";
import { renderAssignmentsSection, renderLectureAssignmentControls } from "./assignments-ui.js";
import { deleteAssignmentsForMaterial } from "./assignments.js";
import { uploadToCloudinary } from "./cloud-upload.js";
window.refreshAssignmentsFor = (materialId, course) => {
  document.querySelectorAll(`[data-asg-container="${materialId}"]`).forEach(el => {
    renderAssignmentsSection(materialId, course, el.id, false);
  });
  document.querySelectorAll(`[data-lec-asg-container="${materialId}"]`).forEach(el => {
    const group = allMats.filter(m => `lecture-${m.course}-${m.lectureNumber}` === materialId);
    const targets = group.map(m => ({ id: m.id, title: m.title }));
    renderLectureAssignmentControls(materialId, course, el.id, targets);
  });
};

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);

// ═══════════════════════════════════════════════════════
// Seed: أضف Subjects الأساسية لـ Firebase If not/don't موجودة
// ═══════════════════════════════════════════════════════
const SEED_SUBJECTS = [
  { id:'tafseer', name:'التفسير', icon:'📖', color:'linear-gradient(135deg,#5c3d2e,#8a5e3c)', desc:'دراسة معاني كتاب الله وفهم آياته والاستنباط منها وفق منهج السلف الصالح.', meetings:'٣ لقاءات أسبوعياً', weeks:'٦ أسابيع', level:'المستوى الثاني', topics:['مقدمات في علم التفسير','أسباب النزول','الناسخ والمنسوخ','تفسير المفردات','الاستنباط الفقهي','التدبر والتطبيق'], addedAt:1000 },
  { id:'fiqh',    name:'الفقه',    icon:'⚖️',  color:'linear-gradient(135deg,#1a3a5c,#2a5298)', desc:'تعلّم أحكام العبادات والمعاملات وفق المذهب الفقهي مع الأدلة الشرعية والتطبيق العملي.', meetings:'٣ لقاءات أسبوعياً', weeks:'٦ أسابيع', level:'المستوى الثاني', topics:['الطهارة والصلاة','الزكاة والصيام','الحج والعمرة','فقه الأسرة','المعاملات المالية','الفقه المعاصر'], addedAt:1001 },
  { id:'aqeedah', name:'العقيدة',  icon:'🕌',  color:'linear-gradient(135deg,#4a2e1a,#8b5e3c)', desc:'تأصيل عقيدة أهل السنة والجماعة في أسماء الله وصفاته والإيمان بالغيب وأصول الدين.',    meetings:'لقاءان أسبوعياً',    weeks:'٦ أسابيع', level:'المستوى الثاني', topics:['أصول الإيمان الستة','التوحيد وأقسامه','الأسماء والصفات','القضاء والقدر','الولاء والبراء','الفرق والمذاهب'],   addedAt:1002 },
  { id:'hadith',  name:'الحديث',   icon:'📜',  color:'linear-gradient(135deg,#2e1a4a,#5e3c8b)', desc:'دراسة الأحاديث النبوية وشرحها واستنباط الأحكام منها مع تعلّم أصول علم المصطلح.',     meetings:'لقاءان أسبوعياً',    weeks:'٦ أسابيع', level:'المستوى الثاني', topics:['مصطلح الحديث','أقسام الحديث','شرح الأربعين النووية','الجرح والتعديل','فقه الحديث','التخريج والدراسة'],       addedAt:1003 },
  { id:'quran',   name:'مقرأة متين',icon:'🌿', color:'linear-gradient(135deg,#5c3d2e,#8a5e3c)', desc:'تلاوة مقرأة متين بالتجويد وحفظ المقرر مع الإتقان والمراجعة المنتظمة.',               meetings:'يومياً',             weeks:'٦ أسابيع', level:'المستوى الثاني', topics:['أحكام التجويد','المخارج والصفات','حفظ المقرر','المراجعة الأسبوعية','التلاوة الجماعية','الإجازة والسند'],       addedAt:1004 },
];

async function seedSubjects() {
  for (const s of SEED_SUBJECTS) {
    const ref = doc(db, 'subjects', s.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, { ...s });
      console.log('[Seed] أضفت:', s.name);
    }
  }
}
seedSubjects().catch(e => console.warn('[Seed] خطأ:', e));

let allMats = [];          // المحتوى الظاهر فعلاً للمستوى النشط (بعد الفلترة والجدولة)
let rawMats = [];          // كل المحتوى من Firestore
let currentUserRole = null;
let currentUserSubjects = [];

// ═══════════ المستويات ═══════════
const LEVELS = [
  { n: 1, name: 'المستوى الأول' }, { n: 2, name: 'المستوى الثاني' },
  { n: 3, name: 'المستوى الثالث' }, { n: 4, name: 'المستوى الرابع' }
];
let activeLevel = 2;
let userLevelAccess = null;     // { "2": "full" | "scheduled" }  (المستوى غير الموجود = مخفي)
let doneLectures = new Set();   // مفاتيح المحاضرات المنتهية (للوضع المجدول)
let unlockedLectures = new Set(); // محاضرات فتحتها الإدارة يدوياً لهذه الطالبة: "المادة|المستوى|رقم"
let schedulesById = {};         // جداول الإتاحة المرتبطة بحسابها
const matLevel = m => Number(m.level ?? 2);       // المحتوى القديم بدون level = المستوى الثاني
const isStaffRole = () => ['admin', 'supervisor', 'support', 'teacher'].includes(currentUserRole);
// المشرفة: تضيف محتوى فقط، ولا تشاهد المحتوى الموجود (القواعد بتمنع القراءة كمان)
const isSupervisorRole = () => currentUserRole === 'supervisor';
// تعديل/حذف المواد الرئيسية للإدارة فقط
const isFullAdmin = () => currentUserRole === 'admin';
// رسالة تأكيد للمشرفة بعد كل إضافة (هي لا ترى المحتوى، فبنأكد لها إن الإضافة اتحفظت)
function notifyAdded(msg) {
  if (!isSupervisorRole()) return;
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.textContent = '✅ ' + msg;
  el.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1e8449;color:#fff;padding:12px 22px;border-radius:12px;font-size:14px;font-weight:700;z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,.25)';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
const SUPERVISOR_NOTE = '<div style="font-size:12px;color:var(--text-mid);background:var(--beige,#f7efe3);border:1px dashed var(--border);border-radius:10px;padding:10px 14px;margin:8px 0;grid-column:1/-1">🔒 عرض المحتوى غير متاح لحساب المشرفة — يمكنك إضافة محتوى جديد فقط.</div>';
const lectureKey = m => `${m.course}|${matLevel(m)}|${m.lectureNumber}`;
// الإعداد يُقبل بصيغتين: نص ('full' | 'scheduled') أو كائن { mode, scheduleId, subjects }
function normAccess(v) {
  if (v === 'full' || v === 'scheduled') return { mode: v, scheduleId: null, subjects: null };
  if (v && typeof v === 'object' && (v.mode === 'full' || v.mode === 'scheduled')) {
    return { mode: v.mode, scheduleId: v.scheduleId || null, subjects: Array.isArray(v.subjects) ? v.subjects : null };
  }
  return null;   // مخفي
}
function accessFor(n) {
  if (isStaffRole()) return { mode: 'full', scheduleId: null, subjects: null };
  return normAccess((userLevelAccess || { '2': 'full' })[n]);
}
function allowedLevels() {
  if (!currentUserRole) return [];
  if (isStaffRole()) return [1, 2, 3, 4];
  return [1, 2, 3, 4].filter(n => accessFor(n));
}
function levelMode(n) { return accessFor(n)?.mode || null; }
const isScheduledView = () => !isStaffRole() && levelMode(activeLevel) === 'scheduled';
const fmtDT = ms => new Date(ms).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });

// الجدولة: المحاضرة تُفتح عند حلول موعدها (من جدول الطالبة، وإلا من موعد المحتوى نفسه)
// + بعد إنهاء كل المحاضرات الأقدم منها (لو الجدول "بالترتيب")، إلا لو فتحتها الإدارة يدوياً.
function applySchedule(list) {
  const now = Date.now();
  const acc = accessFor(activeLevel) || {};
  const sched = acc.scheduleId ? schedulesById[acc.scheduleId] : null;
  const sequential = sched ? sched.sequential !== false : true;
  const schedMap = {};
  (sched?.items || []).forEach(it => { if (it && it.at) schedMap[`${it.course}|${it.lecture}`] = Number(it.at); });
  const lock = (m, why) => ({ ...m, url: '', notes: '', assignment: null, locked: true, lockReason: why });
  const minRel = arr => { const v = arr.map(m => m.releaseAt).filter(Boolean); return v.length ? Math.min(...v) : null; };
  const out = [];
  [...new Set(list.map(m => m.course))].forEach(course => {
    const mats = list.filter(m => m.course === course);
    const nums = [...new Set(mats.filter(m => m.lectureNumber != null).map(m => m.lectureNumber))].sort((a, b) => a - b);
    const why = {};
    nums.forEach((n, i) => {
      if (unlockedLectures.has(`${course}|${activeLevel}|${n}`)) return;     // فتح يدوي
      const rel = schedMap[`${course}|${n}`] ?? minRel(mats.filter(m => m.lectureNumber === n));
      const prevDone = !sequential || nums.slice(0, i).every(p =>
        doneLectures.has(`${course}|${activeLevel}|${p}`) || unlockedLectures.has(`${course}|${activeLevel}|${p}`));
      if (!prevDone) why[n] = 'أكملي المحاضرة السابقة أولاً';
      else if (rel != null && rel > now) why[n] = `تُفتح في ${fmtDT(rel)}`;
    });
    mats.forEach(m => {
      if (m.lectureNumber != null) out.push(why[m.lectureNumber] ? lock(m, why[m.lectureNumber]) : m);
      else out.push(m.releaseAt && m.releaseAt > now ? lock(m, `تُفتح في ${fmtDT(m.releaseAt)}`) : m);
    });
  });
  return out;
}

function recompute() {
  const levels = allowedLevels();
  if (levels.length && !levels.includes(activeLevel)) activeLevel = levels[0];
  let list = rawMats.filter(m => matLevel(m) === activeLevel);
  if (currentUserRole && !isStaffRole()) {
    const acc = accessFor(activeLevel);
    if (!acc) list = [];
    else {
      if (acc.subjects) list = list.filter(m => acc.subjects.includes(m.course));   // المواد المسموحة لها فقط
      if (acc.mode === 'scheduled') list = applySchedule(list);
    }
  }
  if (isSupervisorRole()) list = [];   // المشرفة لا ترى المحتوى الموجود
  allMats = list;
  renderLevelBar();
}

function renderLevelBar() {
  const bar = document.getElementById('levelBar');
  if (!bar) return;
  const levels = allowedLevels();
  const name = (LEVELS.find(l => l.n === activeLevel) || LEVELS[1]).name;
  const badge = document.querySelector('.page-hero .hero-badge');
  if (badge) badge.textContent = '📚 ' + name;
  document.querySelectorAll('.modal-subtitle').forEach(el => {
    el.textContent = el.textContent.replace(/المستوى (الأول|الثاني|الثالث|الرابع)/, name);
  });
  const sel = document.getElementById('newCourseLevel');
  if (sel && !sel.dataset.touched) sel.value = String(activeLevel);
  if (!levels.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  bar.innerHTML = levels.map(n => {
    const l = LEVELS.find(x => x.n === n);
    const m = levelMode(n);
    const tag = !isStaffRole() && m === 'scheduled' ? ' <span style="font-size:10px;opacity:.8">🗓️ مجدول</span>' : '';
    return `<button type="button" onclick="setActiveLevel(${n})"
      style="padding:9px 18px;border-radius:12px;border:1.5px solid var(--green-dark);font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;
      background:${n === activeLevel ? 'var(--green-dark)' : 'transparent'};color:${n === activeLevel ? '#fff' : 'var(--green-dark)'}">${l.name}${tag}</button>`;
  }).join('') + (currentUserRole === 'admin' ? `
    <button type="button" onclick="copyMatsToAllLevels()" title="نسخ المحتوى الحالي لباقي المستويات"
      style="padding:9px 14px;border-radius:12px;border:1.5px dashed var(--gold-dark,#b8860b);background:transparent;color:var(--gold-dark,#b8860b);font-family:inherit;font-size:12px;cursor:pointer">📋 نسخ المحتوى لكل المستويات</button>
    <a href="schedules-admin.html" style="padding:9px 14px;border-radius:12px;border:1.5px solid var(--gold-dark,#b8860b);color:var(--gold-dark,#b8860b);font-size:12px;text-decoration:none">🗓️ جداول الإتاحة</a>
    <a href="student-levels.html" style="padding:9px 14px;border-radius:12px;border:1.5px solid var(--gold-dark,#b8860b);color:var(--gold-dark,#b8860b);font-size:12px;text-decoration:none">🎓 مستوى الطالبة وسجلاتها</a>
    <a href="audience-admin.html" style="padding:9px 14px;border-radius:12px;border:1.5px solid var(--gold-dark,#b8860b);color:var(--gold-dark,#b8860b);font-size:12px;text-decoration:none">🔒 حماية الجمهور</a>
    <a href="admin-hub.html" style="padding:9px 14px;border-radius:12px;border:1.5px solid var(--gold-dark,#b8860b);color:var(--gold-dark,#b8860b);font-size:12px;text-decoration:none">🧰 مركز الإدارة</a>
    <a href="levels-admin.html" style="padding:9px 14px;border-radius:12px;border:1.5px solid var(--gold-dark,#b8860b);color:var(--gold-dark,#b8860b);font-size:12px;text-decoration:none">👥 صلاحيات المستويات للطالبات</a>` : '');
}

window.setActiveLevel = n => {
  activeLevel = n;
  const sel = document.getElementById('newCourseLevel');
  if (sel) { sel.value = String(n); delete sel.dataset.touched; }
  recompute();
  window.filterMats();
  renderModalMats();
};

window.markLectureDone = async key => {
  if (!auth.currentUser) return;
  try {
    await setDoc(doc(db, 'materialProgress', auth.currentUser.uid), { done: arrayUnion(key) }, { merge: true });
    doneLectures.add(key);
    recompute(); window.filterMats(); renderModalMats();
  } catch (e) { alert('تعذّر حفظ الإنجاز، حاولي مرة أخرى'); }
};

// شارة المحاضرة (قفل / منجزة / زر إنهاء) في رأس المحاضرة
function lectureStatusHTML(group) {
  const m0 = group[0];
  const stop = 'onclick="event.stopPropagation()"';
  if (isScheduledView()) {
    if (m0.locked) return `<span ${stop} style="font-size:11px;background:#fdf0e6;color:#b45309;padding:3px 10px;border-radius:10px">🔒 ${m0.lockReason}</span>`;
    const key = lectureKey(m0);
    if (doneLectures.has(key)) return `<span ${stop} style="font-size:11px;background:#e7f6ec;color:#1e8449;padding:3px 10px;border-radius:10px">✔ مكتملة</span>`;
    return `<button type="button" onclick="event.stopPropagation();markLectureDone('${key}')" style="font-size:11px;background:var(--green-dark);color:#fff;border:0;padding:4px 12px;border-radius:10px;cursor:pointer;font-family:inherit">✔ أنهيتُ المحاضرة</button>`;
  }
  if (isStaffRole()) {
    const rel = Math.min(...group.map(m => m.releaseAt).filter(Boolean), Infinity);
    if (rel !== Infinity) return `<span ${stop} style="font-size:11px;background:#f1f5f9;color:#475569;padding:3px 10px;border-radius:10px">📅 ${fmtDT(rel)}</span>`;
  }
  return '';
}

function lockedCardHTML(m) {
  return `<div style="text-decoration:none;"><div class="mat-card-item" style="opacity:.7">
    <div style="display:flex;align-items:center;gap:10px">
      <span style="font-size:20px">🔒</span>
      <div>
        <div style="font-size:13px;font-weight:700;color:var(--green-dark)">${m.title}</div>
        <div style="font-size:11px;color:#b45309;margin-top:2px">${m.lockReason || 'مغلق'}</div>
      </div>
    </div></div></div>`;
}
const MAIN_SUBJECTS = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];

const TYPE_ICONS = {
  محاضرة: '🎙️', ملخص: '📄', واجب: '📝', اختبار: '✅',
  مرجع: '📚', فيديو: '🎬', 'تسجيل صوتي': '🎧', أخرى: '📎'
};

function detectLinkType(url) {
  if (!url) return 'default';
  if (url.includes('youtube') || url.includes('youtu.be')) return 'youtube';
  if (url.includes('drive.google')) return 'drive';
  if (url.includes('dropbox')) return 'dropbox';
  return 'default';
}

const LINK_LABELS = { youtube: '▶️ يوتيوب', drive: '📁 درايف', dropbox: '☁️ دروبوكس', default: '🔗 فتح الرابط' };

const isAdmin = () => currentUserRole === 'admin' || currentUserRole === 'supervisor';

// Teacher (f) تقدر تعدل/تDelete مواد مادتها but/only
const canEditMat = (m) => {
  if (isAdmin()) return true;
  if (currentUserRole === 'teacher') {
    return currentUserSubjects.some(s => m.course === s);
  }
  return false;
};

function matCardHTML(m) {
  if (m.locked) return lockedCardHTML(m);
  const editBtns = canEditMat(m) ? `
    <div style="display:flex;gap:8px;margin-top:10px;border-top:1px solid var(--border);padding-top:10px;">
      <button onclick="event.preventDefault();event.stopPropagation();openEditModal('${m.id}')"
        style="flex:1;padding:6px;border:1px solid var(--green-dark);background:transparent;color:var(--green-dark);border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-pencil"></i> تعديل
      </button>
      <button onclick="event.preventDefault();event.stopPropagation();confirmDeleteMat('${m.id}','${m.title.replace(/'/g,"\\'")}' )"
        style="flex:1;padding:6px;border:1px solid #c0392b;background:transparent;color:#c0392b;border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-trash"></i> حذف
      </button>
    </div>` : '';

  return `
    <div style="text-decoration:none;">
      <div class="mat-card-item">
        ${m.type === 'تسجيل صوتي' ? `
        <div>
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            <span style="font-size:20px">🎧</span>
            <div>
              <div style="font-size:13px;font-weight:700;color:var(--green-dark)">${m.title}</div>
              <div style="font-size:11px;color:var(--text-mid);margin-top:2px">تسجيل صوتي</div>
            </div>
          </div>
          ${m.notes ? `<div style="font-size:12px;color:var(--text-mid);background:var(--beige);padding:7px 10px;border-radius:8px;margin-bottom:10px">${m.notes}</div>` : ''}
          <div style="background:var(--beige,#f7f0e5);border-radius:12px;padding:12px;">
            <audio id="audio-${m.id}" src="${m.url}" preload="metadata" style="display:none" controlsList="nodownload" oncontextmenu="return false"></audio>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <button onclick="toggleAudio('${m.id}')" id="playBtn-${m.id}"
                style="width:38px;height:38px;border-radius:50%;background:var(--green-dark);color:white;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                <i class="ti ti-player-play" id="playIcon-${m.id}"></i>
              </button>
              <div style="flex:1">
                <div style="position:relative;height:6px;background:rgba(0,0,0,0.1);border-radius:3px;cursor:pointer;margin-bottom:4px" onclick="seekAudio('${m.id}',event)">
                  <div id="progress-${m.id}" style="height:100%;background:var(--green-dark);border-radius:3px;width:0%;transition:width 0.1s"></div>
                </div>
                <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-mid)">
                  <span id="curTime-${m.id}">0:00</span>
                  <span id="durTime-${m.id}">0:00</span>
                </div>
              </div>
              <button onclick="changeSpeed('${m.id}')" id="speedBtn-${m.id}"
                style="font-size:11px;font-weight:700;color:var(--green-dark);background:transparent;border:1px solid var(--green-dark);border-radius:6px;padding:2px 6px;cursor:pointer">1x</button>
            </div>
          </div>
        </div>
        ` : (m.url ? `
        <a href="${m.url}" target="_blank" rel="noopener" style="text-decoration:none;display:block;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
            <span style="font-size:20px">${TYPE_ICONS[m.type] || '📎'}</span>
            <div>
              <div style="font-size:13px;font-weight:700;color:var(--green-dark)">${m.title}</div>
              <div style="font-size:11px;color:var(--text-mid);margin-top:2px">${m.type || ''}</div>
            </div>
          </div>
          ${m.notes ? `<div style="font-size:12px;color:var(--text-mid);background:var(--beige);padding:7px 10px;border-radius:8px;margin-bottom:8px">${m.notes}</div>` : ''}
          <div style="font-size:12px;color:var(--gold-dark)">${LINK_LABELS[detectLinkType(m.url)]}</div>
        </a>` : `
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <span style="font-size:20px">${m.assignment?.title ? '📝' : '📎'}</span>
          <div>
            <div style="font-size:13px;font-weight:700;color:var(--green-dark)">${m.title}</div>
            <div style="font-size:11px;color:var(--text-mid);margin-top:2px">${m.assignment?.title ? 'بدون محتوى مرفق — واجب/اختبار فقط' : (m.type || '')}</div>
          </div>
        </div>
        ${m.notes ? `<div style="font-size:12px;color:var(--text-mid);background:var(--beige);padding:7px 10px;border-radius:8px;margin-bottom:8px">${m.notes}</div>` : ''}`)}
        ${m.assignment?.title ? `
        <div style="margin-top:8px;background:rgba(201,162,39,0.08);border:1px solid rgba(201,162,39,0.25);border-radius:8px;padding:8px 10px;">
          <div style="font-size:12px;font-weight:700;color:var(--green-dark);margin-bottom:3px;"><i class="ti ti-clipboard-list"></i> واجب: ${m.assignment.title}</div>
          ${m.assignment.deadline ? `<div style="font-size:11px;color:var(--text-mid)">⏰ آخر موعد: ${new Date(m.assignment.deadline).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'})}</div>` : ''}
          ${m.assignment.desc ? `<div style="font-size:11px;color:var(--text-mid);margin-top:3px">${m.assignment.desc}</div>` : ''}
        </div>` : ''}
        ${editBtns}
        <div id="asg-${m.id}" data-asg-container="${m.id}"></div>
      </div>
    </div>`;
}

function renderMats(mats) {
  const container = document.getElementById('matsContainer');
  const section   = document.getElementById('dynamicMatsSection');
  if (!container) return;

  if (isSupervisorRole()) { section.style.display = 'block'; container.innerHTML = SUPERVISOR_NOTE; return; }

  if (mats.length === 0) {
    if (isAdmin()) {
      section.style.display = 'block';
      container.innerHTML = `<div style="text-align:center;color:var(--text-mid);padding:40px;grid-column:1/-1;">
        <i class="ti ti-files-off" style="font-size:28px;"></i>
        <div style="margin-top:8px">لا توجد مواد مضافة بعد</div>
      </div>`;
    } else {
      section.style.display = 'none';
    }
  } else {
    section.style.display = 'block';
    container.innerHTML = mats.map(matCardHTML).join('');
    mats.forEach(m => renderAssignmentsSection(m.id, m.course, 'asg-' + m.id, false));
  }
}

function renderModalMats() {
  const modalMap = {
    'التفسير':    { id: 'tafseer',  staticId: 'static-tafseer'  },
    'الفقه':      { id: 'fiqh',     staticId: 'static-fiqh'     },
    'العقيدة':    { id: 'aqeedah',  staticId: 'static-aqeedah'  },
    'الحديث':    { id: 'hadith',   staticId: 'static-hadith'   },
    'مقرأة متين': { id: 'quran',    staticId: 'static-quran'    },
  };

  Object.entries(modalMap).forEach(([subj, { id: modalId }]) => {
    // ── Buttons Edit/Delete اWhenدة الرئيسية (للأدمن only) ──
    const adminActionsEl = document.getElementById('modal-admin-actions-' + modalId);
    if (adminActionsEl) {
      if (isFullAdmin()) {
        adminActionsEl.innerHTML = `
          <div style="display:flex;gap:8px;margin:12px 0 4px;">
            <button onclick="openEditStaticSubject('${subj}')"
              style="flex:1;padding:7px;border:1px solid var(--green-dark);background:transparent;color:var(--green-dark);border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
              <i class="ti ti-pencil"></i> تعديل المادة
            </button>
          </div>`;
      } else {
        adminActionsEl.innerHTML = '';
      }
    }

    // ── Subjects المضافة من Firebase ──
    const el = document.getElementById('modal-mats-' + modalId);
    if (!el) return;
    const subjMats = allMats.filter(m => m.course === subj);
    const canAdd = isAdmin() || (currentUserRole === 'teacher' && currentUserSubjects.includes(subj));
    const addBtnHTML = canAdd ? `
      <button onclick="document.getElementById('newCourseCat').value='${subj}';updateLectureOptions();document.getElementById('addCourseModal').style.display='flex'"
        style="display:flex;align-items:center;gap:6px;background:var(--green-dark);color:white;border:none;padding:8px 14px;border-radius:8px;font-family:inherit;font-size:13px;cursor:pointer;margin-bottom:10px;margin-top:8px;">
        <i class="ti ti-plus"></i> إضافة محتوى لـ${subj}
      </button>` : '';

    if (subjMats.length === 0) { el.innerHTML = (isSupervisorRole() ? SUPERVISOR_NOTE : '') + addBtnHTML; return; }
    el.innerHTML = `
      <div style="margin:14px 0 6px;">
        <div style="font-size:13px;font-weight:700;color:var(--green-dark);margin-bottom:8px;">
          <i class="ti ti-files" style="margin-left:4px;"></i> المواد المضافة (${subjMats.length})
        </div>
        ${addBtnHTML}
      </div>
      ${matsGroupedHTML(subjMats)}`;
    subjMats.forEach(m => renderAssignmentsSection(m.id, m.course, 'asg-' + m.id, false));
    renderLectureControls(subjMats);
  });
}

// ── رقم المحاضرة: تحديث القايمة حسب المادة المختارة ────────────
window.updateLectureOptions = () => {
  const course = document.getElementById('newCourseCat')?.value;
  const sel = document.getElementById('newCourseLecture');
  if (!sel) return;

  const nums = [...new Set(
    (isSupervisorRole() ? [] : rawMats).filter(m => m.course === course && matLevel(m) === (Number(document.getElementById('newCourseLevel')?.value) || activeLevel) && m.lectureNumber != null).map(m => m.lectureNumber)
  )].sort((a, b) => a - b);

  sel.innerHTML = '<option value="">بدون محاضرة محددة</option>' +
    nums.map(n => `<option value="${n}">المحاضرة ${n}</option>`).join('') +
    `<option value="__new__">+ محاضرة جديدة</option>`;

  sel.onchange = () => {
    const wrap = document.getElementById('newLectureNumWrap');
    if (sel.value === '__new__') {
      wrap.style.display = 'block';
      document.getElementById('newLectureNumInput').value = (nums.length ? Math.max(...nums) : 0) + 1;
    } else {
      wrap.style.display = 'none';
    }
  };
};

// ── تجميع المواد المضافة حسب رقم المحاضرة قبل عرضها ────────────
// ترتيب ثابت لعناصر المحاضرة الواحدة: اختبار/واجب أولًا (لو موجودين)، ثم محاضرة، ثم ملخص، ثم الباقي
function matPriority(m) {
  if (m.assignment?.title) return 0;
  if (m.type === 'محاضرة') return 1;
  if (m.type === 'ملخص') return 2;
  return 3;
}
function sortMatsForLecture(mats) {
  return [...mats].sort((a, b) => matPriority(a) - matPriority(b));
}

// بعد إدراج matsGroupedHTML في الـ DOM، ناديها عشان تملى شارات الاختبار/الواجب جنب كل محاضرة
function renderLectureControls(mats) {
  const withLecture = mats.filter(m => m.lectureNumber != null);
  const lectureNums = [...new Set(withLecture.map(m => m.lectureNumber))];
  lectureNums.forEach(n => {
    const group = withLecture.filter(m => m.lectureNumber === n);
    const course = group[0]?.course || '';
    const lectureId = `lecture-${course}-${n}`;
    const targets = group.map(m => ({ id: m.id, title: m.title }));
    renderLectureAssignmentControls(lectureId, course, 'lecAsgControls-' + lectureId, targets);
  });
}

function matsGroupedHTML(mats) {
  const withLecture = mats.filter(m => m.lectureNumber != null);
  const without = mats.filter(m => m.lectureNumber == null);
  const lectureNums = [...new Set(withLecture.map(m => m.lectureNumber))].sort((a, b) => a - b);

  let html = '';
  lectureNums.forEach(n => {
    const group = sortMatsForLecture(withLecture.filter(m => m.lectureNumber === n));
    const course = group[0]?.course || '';
    const lectureId = `lecture-${course}-${n}`;
    html += `
      <div style="border:1px solid var(--border);border-radius:14px;overflow:hidden;margin-bottom:14px">
        <div onclick="const b=this.nextElementSibling;const open=b.style.display!=='none';b.style.display=open?'none':'flex';this.querySelector('.lec-chevron').style.transform=open?'rotate(-90deg)':'rotate(0deg)'"
          style="background:rgba(201,162,39,0.1);padding:10px 14px;font-size:13px;font-weight:700;color:var(--gold-dark,#b8860b);display:flex;align-items:center;justify-content:space-between;cursor:pointer">
          <span style="display:flex;align-items:center;gap:6px"><i class="ti ti-bookmark"></i> المحاضرة ${n}
            <span id="lecAsgControls-${lectureId}" data-lec-asg-container="${lectureId}" onclick="event.stopPropagation()" style="display:inline-flex;align-items:center;gap:4px"></span>
          </span>
          ${lectureStatusHTML(group)}
          <i class="ti ti-chevron-down lec-chevron" style="transition:.2s"></i>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;padding:12px;background:var(--beige,#faf6ee)">
          ${group.map(matCardHTML).join('')}
        </div>
      </div>`;
  });
  if (without.length) {
    const withoutHTML = `<div style="display:flex;flex-direction:column;gap:8px">${sortMatsForLecture(without).map(matCardHTML).join('')}</div>`;
    html += lectureNums.length ? `
      <div style="margin-bottom:14px">
        <div style="font-size:12px;font-weight:600;color:var(--text-mid);margin:10px 0 8px">📎 مواد غير مرتبطة بمحاضرة</div>
        ${withoutHTML}
      </div>` : withoutHTML;
  }
  return html;
}

window.filterMats = () => {
  const val = document.getElementById('filterCourse').value;
  let mats = allMats;

  if (currentUserRole === 'student') {
    mats = mats.filter(m => currentUserSubjects.includes(m.course));
  }

  renderMats(val ? mats.filter(m => m.course === val) : mats);
};

// ===== Edit Subjects الثابتة (التفسير، الفقه، إلخ) =====
const STATIC_SUBJECTS_DATA = {
  'التفسير':    { modalId: 'tafseer',  bannerClass: 'banner-tafseer'  },
  'الفقه':      { modalId: 'fiqh',     bannerClass: 'banner-fiqh'     },
  'العقيدة':    { modalId: 'aqeedah',  bannerClass: 'banner-aqeedah'  },
  'الحديث':    { modalId: 'hadith',   bannerClass: 'banner-hadith'   },
  'مقرأة متين': { modalId: 'quran',    bannerClass: 'banner-quran'    },
};

window.openEditStaticSubject = (subj) => {
  // اجمع Data الحالية من Modal
  const { modalId } = STATIC_SUBJECTS_DATA[subj];
  const modalEl = document.getElementById('modal-' + modalId);
  const title    = modalEl.querySelector('.modal-title')?.textContent || subj;
  const subtitle = modalEl.querySelector('.modal-subtitle')?.textContent || '';
  const desc     = modalEl.querySelector('.modal-desc')?.textContent?.trim() || '';
  const topicsEls = modalEl.querySelectorAll('.topics-list li');
  const topics   = Array.from(topicsEls).map(li => li.textContent).join('\n');

  // اdark brown Modal الEdit
  const old = document.getElementById('editStaticModal');
  if (old) old.remove();

  const m = document.createElement('div');
  m.id = 'editStaticModal';
  m.style.cssText = 'display:flex;position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:2000;align-items:center;justify-content:center;padding:20px;';
  m.innerHTML = `
    <div style="background:white;border-radius:16px;padding:28px;width:90%;max-width:500px;direction:rtl;max-height:90vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <div style="font-family:Amiri,serif;font-size:17px;color:var(--green-dark);font-weight:700;">
          <i class="ti ti-pencil"></i> تعديل مادة — ${subj}
        </div>
        <button onclick="document.getElementById('editStaticModal').remove()"
          style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--text-mid);">✕</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div>
          <label style="font-size:13px;color:var(--text-dark);display:block;margin-bottom:6px;">العنوان الفرعي</label>
          <input id="esSubtitle" value="${subtitle}" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:13px;box-sizing:border-box;">
        </div>
        <div>
          <label style="font-size:13px;color:var(--text-dark);display:block;margin-bottom:6px;">وصف المادة</label>
          <textarea id="esDesc" rows="4" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:13px;box-sizing:border-box;resize:vertical;">${desc}</textarea>
        </div>
        <div>
          <label style="font-size:13px;color:var(--text-dark);display:block;margin-bottom:6px;">المحاور الرئيسية (سطر لكل محور)</label>
          <textarea id="esTopics" rows="6" style="width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:13px;box-sizing:border-box;resize:vertical;">${topics}</textarea>
        </div>
        <div id="esErr" style="display:none;color:#c0392b;font-size:13px;"></div>
        <div style="display:flex;gap:10px;margin-top:4px;">
          <button id="esSubmit" onclick="saveStaticSubject('${subj}')"
            style="flex:1;padding:11px;background:var(--green-dark);color:white;border:none;border-radius:8px;font-family:inherit;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">
            <i class="ti ti-device-floppy"></i> حفظ التعديلات
          </button>
          <button onclick="document.getElementById('editStaticModal').remove()"
            style="padding:11px 20px;background:var(--beige);color:var(--text-dark);border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:14px;cursor:pointer;">
            إلغاء
          </button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(m);
};

window.saveStaticSubject = async (subj) => {
  const { modalId } = STATIC_SUBJECTS_DATA[subj];
  const subtitle = document.getElementById('esSubtitle').value.trim();
  const desc     = document.getElementById('esDesc').value.trim();
  const topics   = document.getElementById('esTopics').value.trim().split('\n').filter(Boolean);
  const err      = document.getElementById('esErr');
  const btn      = document.getElementById('esSubmit');

  if (!desc) { err.style.display='block'; err.textContent='الوصف مطلوب'; return; }
  err.style.display = 'none';
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحفظ...';

  try {
    // احفظ في Firestore collection staticSubjects
    const { setDoc, doc: fsDoc } = await import("https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js");
    await setDoc(fsDoc(db, 'staticSubjects', modalId), { subj, subtitle, desc, topics, updatedAt: Date.now() }, { merge: true });

    // حدّث Modal مباشرة بدون reload
    const modalEl = document.getElementById('modal-' + modalId);
    if (modalEl.querySelector('.modal-subtitle')) modalEl.querySelector('.modal-subtitle').textContent = subtitle;
    if (modalEl.querySelector('.modal-desc'))     modalEl.querySelector('.modal-desc').textContent = desc;
    const topicsList = modalEl.querySelector('.topics-list');
    if (topicsList) topicsList.innerHTML = topics.map(t => `<li>${t}</li>`).join('');

    document.getElementById('editStaticModal').remove();
  } catch(e) {
    err.style.display = 'block';
    err.textContent = 'حدث خطأ: ' + e.message;
  }
  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ التعديلات';
};

// Load Editات Subjects الثابتة من Firestore عند فتح Page
onSnapshot(collection(db, 'staticSubjects'), snap => {
  snap.docs.forEach(d => {
    const data = d.data();
    const modalEl = document.getElementById('modal-' + d.id);
    if (!modalEl) return;
    if (data.subtitle && modalEl.querySelector('.modal-subtitle'))
      modalEl.querySelector('.modal-subtitle').textContent = data.subtitle;
    if (data.desc && modalEl.querySelector('.modal-desc'))
      modalEl.querySelector('.modal-desc').textContent = data.desc;
    if (data.topics?.length && modalEl.querySelector('.topics-list'))
      modalEl.querySelector('.topics-list').innerHTML = data.topics.map(t => `<li>${t}</li>`).join('');
  });
});

// ===== Edit اWHENدة (MATERIALS) =====
let _editUploadedContentUrl = null;
let _editContentSourceMode = 'link';

window.setEditContentSourceMode = (mode) => {
  _editContentSourceMode = mode;
  const urlWrap    = document.getElementById('editUrlFieldWrap');
  const uploadWrap = document.getElementById('editFileUploadWrap');
  const linkBtn    = document.getElementById('editSourceModeLinkBtn');
  const uploadBtn  = document.getElementById('editSourceModeUploadBtn');
  const isUpload = mode === 'upload';

  if (urlWrap)    urlWrap.style.display    = isUpload ? 'none' : 'block';
  if (uploadWrap) uploadWrap.style.display = isUpload ? 'block' : 'none';
  if (linkBtn)    linkBtn.classList.toggle('active', !isUpload);
  if (uploadBtn)  uploadBtn.classList.toggle('active', isUpload);
};

window.handleEditContentFileUpload = async (input) => {
  const file = input.files[0];
  if (!file) return;
  const progressWrap = document.getElementById('editFileUploadProgress');
  const progressBar  = document.getElementById('editFileProgressBar');
  const doneMsg      = document.getElementById('editFileUploadDone');
  const uploadBox    = document.getElementById('editFileUploadBox');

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

    _editUploadedContentUrl = url;
    progressWrap.style.display = 'none';
    doneMsg.style.display = 'block';
    doneMsg.textContent = '✅ تم الرفع — ' + file.name;

  } catch(e) {
    progressWrap.style.display = 'none';
    uploadBox.style.display = 'block';
    alert('فشل رفع الملف: ' + e.message);
  }
};

window.openEditModal = (id) => {
  const m = allMats.find(x => x.id === id);
  if (!m) return;

  document.getElementById('editMatId').value    = id;
  document.getElementById('editCourseTitle').value = m.title;
  document.getElementById('editCourseCat').value   = m.course;
  document.getElementById('editCourseType').value  = m.type || 'محاضرة';
  document.getElementById('editCourseUrl').value   = m.url;
  document.getElementById('editCourseNotes').value = m.notes || '';
  const _eL = document.getElementById('editCourseLevel'); if (_eL) _eL.value = String(matLevel(m));
  const _eA = document.getElementById('editCourseAudience'); if (_eA) _eA.value = m.audience || 'all';
  const _eR = document.getElementById('editCourseRelease');
  if (_eR) { const d = m.releaseAt ? new Date(m.releaseAt - new Date(m.releaseAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''; _eR.value = d; }
  document.getElementById('editCourseErr').style.display = 'none';

  // إعادة الفورم لوضع "رابط" الافتراضي (اللينك الحالي بيتعرض جاهز للتعديل)
  _editUploadedContentUrl = null;
  const fileInput = document.getElementById('editContentFileInput');
  if (fileInput) fileInput.value = '';
  const doneMsg   = document.getElementById('editFileUploadDone');
  const uploadBox = document.getElementById('editFileUploadBox');
  if (doneMsg)   doneMsg.style.display = 'none';
  if (uploadBox) uploadBox.style.display = 'block';
  setEditContentSourceMode('link');

  document.getElementById('editCourseModal').style.display = 'flex';
};

window.submitEditCourse = async () => {
  const id    = document.getElementById('editMatId').value;
  const title = document.getElementById('editCourseTitle').value.trim();
  const course= document.getElementById('editCourseCat').value;
  const type  = document.getElementById('editCourseType').value;
  const isUpload = _editContentSourceMode === 'upload';
  const url   = isUpload ? (_editUploadedContentUrl || document.getElementById('editCourseUrl').value.trim())
                          : document.getElementById('editCourseUrl').value.trim();
  const notes = document.getElementById('editCourseNotes').value.trim();
  const err   = document.getElementById('editCourseErr');

  if (!title || !course || !url) {
    err.style.display = 'block';
    err.textContent = isUpload ? 'يرجى رفع الملف أولاً' : 'يرجى تعبئة الحقول المطلوبة (الاسم، المادة، الرابط)';
    return;
  }
  err.style.display = 'none';

  const btn = document.getElementById('editCourseSubmit');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحفظ...';

  try {
    const _rel = document.getElementById('editCourseRelease')?.value;
    await updateDoc(doc(db, 'materials', id), {
      title, course, type, url, notes,
      level: Number(document.getElementById('editCourseLevel')?.value) || activeLevel,
      audience: document.getElementById('editCourseAudience')?.value || 'all',
      releaseAt: _rel ? new Date(_rel).getTime() : null
    });
    document.getElementById('editCourseModal').style.display = 'none';
  } catch(e) {
    err.style.display = 'block';
    err.textContent = 'حدث خطأ، حاولي مرة أخرى';
  }

  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ التعديلات';
};

// ===== Delete اWHENدة =====
window.confirmDeleteMat = (id, title) => {
  document.getElementById('deleteMatId').value = id;
  document.getElementById('deleteMatTitle').textContent = title;
  document.getElementById('deleteConfirmModal').style.display = 'flex';
};

window.executeDeleteMat = async () => {
  const id  = document.getElementById('deleteMatId').value;
  const btn = document.getElementById('deleteConfirmBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحذف...';

  try {
    await deleteAssignmentsForMaterial(id);
    await deleteDoc(doc(db, 'materials', id));
    document.getElementById('deleteConfirmModal').style.display = 'none';
  } catch(e) {
    alert('حدث خطأ أثناء الحذف، حاولي مرة أخرى');
  }

  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-trash"></i> تأكيد الحذف';
};

// المعلمة بتتسجل بمعرف إنجليزي (data.subject زي "tafseer")، لكن اسم المادة في المحتوى نفسه
// (materials.course) بالعربي زي "التفسير" — من غير الترجمة دي، أي معلمة معندهاش صلاحية
// تضيف محتوى لمادتها لإن المقارنة كانت بتتم بين قيمتين مختلفتين شكلًا
const SUBJECT_ID_TO_AR = {
  tafseer: 'التفسير', fiqh: 'الفقه', aqeedah: 'العقيدة', hadeeth: 'الحديث',
  quran1: 'مقرأة متين', quran2: 'مقرأة متين', ithraiyat: 'الإثرائيات',
};

// تحthisد دور Userة
onAuthStateChanged(auth, async user => {
  if (!user) {
    currentUserRole = null;
    currentUserSubjects = [];
    userLevelAccess = null; doneLectures = new Set(); unlockedLectures = new Set(); schedulesById = {};
    authReady = true;
    recompute();
    window.filterMats();
    renderModalMats();
    return;
  }
  const snap = await getDoc(doc(db, 'users', user.uid));
  const data = snap.exists() ? snap.data() : {};
  const role = effectiveRole(data, user.email) || '';
  currentUserRole = role;
  mountTestModeSwitcher(data, user.email);

  if (role === 'teacher') {
    const teacherSubject = data.subject || '';
    const arSubject = SUBJECT_ID_TO_AR[teacherSubject] || teacherSubject;
    currentUserSubjects = teacherSubject ? [arSubject] : [];
  } else {
    currentUserSubjects = Array.isArray(data.enrolledSubjects) ? data.enrolledSubjects : [];
  }

  userLevelAccess = (data.levelAccess && typeof data.levelAccess === 'object') ? data.levelAccess : { '2': 'full' };
  startMatsListener();
  unlockedLectures = new Set(Array.isArray(data.lectureUnlocks) ? data.lectureUnlocks : []);
  schedulesById = {};
  for (const id of [...new Set(Object.values(userLevelAccess).map(v => v && typeof v === 'object' ? v.scheduleId : null).filter(Boolean))]) {
    try { const sd = await getDoc(doc(db, 'schedules', id)); if (sd.exists()) schedulesById[id] = sd.data(); } catch (e) { /* يُتجاهل: نرجع لمواعيد المحتوى */ }
  }
  try {
    const pg = await getDoc(doc(db, 'materialProgress', user.uid));
    doneLectures = new Set(pg.exists() ? (pg.data().done || []) : []);
  } catch (e) { doneLectures = new Set(); }
  recompute();

  if (isAdmin()) {
    const btns = document.getElementById('adminBtns');
    if (btns) btns.style.display = 'flex';
  }

  authReady = true;
  updateEnrollButtons();
  window.filterMats();
  renderModalMats();

  // If الـ snapshot وصل قبل الـ auth — اعمل render تاني
  if (pendingRender) {
    pendingRender = false;
    window.filterMats();
    renderModalMats();
  }
});

const SUBJ_MODAL_IDS = {
  'التفسير': 'tafseer', 'الفقه': 'fiqh', 'العقيدة': 'aqeedah',
  'الحديث': 'hadith', 'مقرأة متين': 'quran'
};

function updateEnrollButtons() {
  MAIN_SUBJECTS.forEach(subj => {
    const modalId = SUBJ_MODAL_IDS[subj];
    const btn = document.getElementById('enrollBtn-' + modalId);
    if (!btn) return;

    const joined = currentUserSubjects.includes(subj);

    if (!auth.currentUser) {
      btn.textContent = 'سجّلي / اشتركي للالتحاق بالمادة';
      btn.disabled = false;
      btn.onclick = () => location.href = 'login.html';
    } else if (currentUserRole === 'mateen') {
      btn.textContent = joined ? '✓ ملتحقة بالفعل' : 'بانتظار قبول حسابك';
      btn.disabled = true;
    } else if (joined) {
      btn.textContent = '✓ ملتحقة بهذه المادة';
      btn.disabled = true;
    } else {
      btn.textContent = 'التسجيل في المادة';
      btn.disabled = false;
      btn.onclick = () => joinSubject(subj);
    }
  });
}

window.joinSubject = async (subj) => {
  if (!auth.currentUser) { location.href = 'login.html'; return; }
  await updateDoc(doc(db, 'users', auth.currentUser.uid), {
    enrolledSubjects: arrayUnion(subj)
  });
  if (!currentUserSubjects.includes(subj)) currentUserSubjects.push(subj);
  updateEnrollButtons();
  window.filterMats();
};

window.submitNewCourse = async () => {
  const title = document.getElementById('newCourseTitle').value.trim();
  const course = document.getElementById('newCourseCat').value;
  const type  = document.getElementById('newCourseType').value;
  const isUpload = _contentSourceMode === 'upload';
  const url   = isUpload ? (_uploadedContentUrl || '') : document.getElementById('newCourseUrl').value.trim();
  const notes = document.getElementById('newCourseNotes').value.trim();
  const err   = document.getElementById('addCourseErr');

  // رقم المحاضرة (اختياري): من القايمة، أو رقم جديد لو اختارت "+ محاضرة جديدة"
  const lectureSel = document.getElementById('newCourseLecture')?.value;
  let lectureNumber = null;
  if (lectureSel === '__new__') {
    const n = parseInt(document.getElementById('newLectureNumInput')?.value, 10);
    lectureNumber = isNaN(n) ? null : n;
  } else if (lectureSel) {
    lectureNumber = parseInt(lectureSel, 10);
  }

  // واجب/اختبار بقى ليهم مسار مستقل (زرار "➕ إضافة واجب" اللي بيظهر تحت المادة بعد إضافتها)

  if (!course) {
    err.style.display = 'block';
    err.textContent = 'يرجى اختيار المادة';
    return;
  }
  if (!title || !url) {
    err.style.display = 'block';
    err.textContent = isUpload ? 'يرجى رفع الملف أولاً' : 'يرجى تعبئة الحقول المطلوبة (الاسم، الرابط)';
    return;
  }
  err.style.display = 'none';

  const finalTitle = title || 'بدون عنوان';

  const btn = document.getElementById('addCourseSubmit');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الإضافة...';

  try {
    await addDoc(collection(db, 'materials'), {
      title: finalTitle, course, type, url, notes,
      ...(lectureNumber != null ? { lectureNumber } : {}),
      level: Number(document.getElementById('newCourseLevel')?.value) || activeLevel,
      audience: document.getElementById('newCourseAudience')?.value || 'all',
      ...(document.getElementById('newCourseRelease')?.value ? { releaseAt: new Date(document.getElementById('newCourseRelease').value).getTime() } : {}),
      addedAt: Date.now(),
      addedBy: auth.currentUser.email,
    });

    // reset all fields
    ['newCourseTitle','newCourseCat','newCourseUrl','newCourseNotes','newCourseLecture','newLectureNumInput','newCourseRelease'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const lectureWrap = document.getElementById('newLectureNumWrap');
    if (lectureWrap) lectureWrap.style.display = 'none';
    document.getElementById('addCourseModal').style.display = 'none';
    notifyAdded('تمت إضافة المحتوى');

    // reset upload state/UI
    _uploadedContentUrl = null;
    setContentSourceMode('link');
    const doneMsg   = document.getElementById('fileUploadDone');
    const uploadBox = document.getElementById('fileUploadBox');
    const fileInput = document.getElementById('contentFileInput');
    if (doneMsg)   doneMsg.style.display = 'none';
    if (uploadBox) uploadBox.style.display = 'block';
    if (fileInput) fileInput.value = '';
  } catch(e) {
    err.style.display = 'block';
    err.textContent = 'حدث خطأ، حاولي مرة أخرى';
  }

  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-circle-plus"></i> إضافة المادة';
};

let authReady = false;
let pendingRender = false;

// الاستماع للمواد بيبدأ بعد ما نعرف الدور وهل حماية الجمهور شغّالة (القواعد ترفض الاستعلام غير المفلتر لحساب طالبة بعد التفعيل)
let _matsUnsub = null;
async function startMatsListener() {
  if (_matsUnsub) { try { _matsUnsub(); } catch (e) { /* يتجاهل */ } _matsUnsub = null; }
  const c = audConstraint(await getAudienceCtx());
  const q = c ? query(collection(db, 'materials'), c) : query(collection(db, 'materials'), orderBy('addedAt', 'desc'));
  _matsUnsub = onSnapshot(q, snap => {
    rawMats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (c) rawMats.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    recompute();
    if (authReady) {
      window.filterMats();
      renderModalMats();
    } else {
      pendingRender = true;
    }
  }, err => {
    // المشرفة غير مسموح لها بقراءة المحتوى (من القواعد): نكمل بقائمة فاضية بدل ما يظهر خطأ
    console.warn('materials listener:', err?.code || err);
    rawMats = [];
    recompute();
    if (authReady) { window.filterMats(); renderModalMats(); } else { pendingRender = true; }
  });
}

// =============================================
// إدارة Subjects الرئيسية (subjects collection)
// =============================================

let allSubjects = [];

// الصور بتترفع بحجمها الأصلي على Cloudinary من غير ضغط، فبتاخد وقت كبير عشان تحمّل خصوصًا في الكروت الصغيرة.
// الدالة دي بتضيف تحويل تلقائي (w=العرض المطلوب, ضغط تلقائي, أفضل صيغة زي webp) لو الرابط من Cloudinary.
function optimizedImg(url, width = 500) {
  if (!url) return url;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', `/upload/w_${width},q_auto,f_auto,c_limit/`);
  }
  return url;
}

function subjectCardHTML(s) {
  const adminActions = isFullAdmin() ? `
    <div style="display:flex;gap:8px;padding:10px 16px;border-top:1px solid var(--border);" onclick="event.stopPropagation()">
      <button onclick="openEditSubjectModal('${s.id}')"
        style="flex:1;padding:7px;border:1px solid var(--green-dark);background:transparent;color:var(--green-dark);border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-pencil"></i> تعديل
      </button>
      <button onclick="confirmDeleteSubject('${s.id}','${s.name.replace(/'/g,"\\'")}' )"
        style="flex:1;padding:7px;border:1px solid #c0392b;background:transparent;color:#c0392b;border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-trash"></i> حذف
      </button>
    </div>` : '';

  const safeId = 'dyn-' + s.id;
  return `
    <div class="course-card" onclick="openDynModal('${s.id}')">
      <div class="card-banner" style="background:var(--beige,#f7efe3)">
        <div class="card-badge">أساسية</div>
        <div class="card-icon" style="display:flex;align-items:center;justify-content:center;${s.iconData || s.iconUrl ? 'position:absolute;inset:0;width:100%;height:100%;' : 'width:64px;height:64px;'}">
          ${s.iconData || s.iconUrl
            ? `<img src="${optimizedImg(s.iconData || s.iconUrl, 400)}" style="width:100%;height:100%;object-fit:contain;display:block;background:transparent;" loading="lazy">`
            : `<span style="font-size:40px">${s.icon || '📚'}</span>`}
        </div>
      </div>
      <div class="card-body">
        <div class="card-title">${s.name}</div>
        <div class="card-desc">${s.desc || ''}</div>
        <div class="card-meta">
          ${s.meetings ? `<div class="meta-item"><i class="ti ti-clock"></i> ${s.meetings}</div>` : ''}
          ${s.weeks ? `<div class="meta-item"><i class="ti ti-calendar"></i> ${s.weeks}</div>` : ''}
        </div>
        <div class="card-footer">
          <div class="card-level"><i class="ti ti-award" style="color:var(--gold)"></i> ${s.level || ''}</div>
          <button class="btn-details">عرض التفاصيل</button>
        </div>
      </div>
      ${adminActions}
    </div>`;
}

function renderSubjects() {
  const grid = document.getElementById('dynamicSubjectsGrid');
  if (!grid) return;
  if (allSubjects.length === 0) { grid.innerHTML = ''; return; }
  grid.innerHTML = allSubjects.map(subjectCardHTML).join('');
}

// فتح Modal thisناميكي لWhenدة الرئيسية
window.openDynModal = (id) => {
  const s = allSubjects.find(x => x.id === id);
  if (!s) return;

  // اDelete أي Modal قthisم
  const old = document.getElementById('dynModal-' + id);
  if (old) old.remove();

  const topics = Array.isArray(s.topics) ? s.topics : (s.topics || '').split('\n').filter(Boolean);
  const mats = allMats.filter(m => m.course === s.name);

  const addBtnHTML = isAdmin() ? `
    <button onclick="document.getElementById('newCourseCat').value='${s.name}';updateLectureOptions();document.getElementById('addCourseModal').style.display='flex'"
      style="display:flex;align-items:center;gap:6px;background:var(--green-dark);color:white;border:none;padding:8px 14px;border-radius:8px;font-family:inherit;font-size:13px;cursor:pointer;margin-bottom:10px;margin-top:12px;">
      <i class="ti ti-plus"></i> إضافة محتوى لـ${s.name}
    </button>` : '';

  const matsHTML = mats.length > 0 ? `
    <div style="margin-top:14px;">
      <div style="font-size:13px;font-weight:700;color:var(--green-dark);margin-bottom:8px;">
        <i class="ti ti-files" style="margin-left:4px;"></i> المواد المضافة (${mats.length})
      </div>
      ${addBtnHTML}
      ${matsGroupedHTML(mats)}
    </div>` : addBtnHTML ? `<div style="margin-top:8px">${isSupervisorRole() ? SUPERVISOR_NOTE : ''}${addBtnHTML}</div>` : '';

  const modal = document.createElement('div');
  modal.id = 'dynModal-' + id;
  modal.className = 'modal-overlay';
  modal.style.cssText = 'display:flex;position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:1000;align-items:center;justify-content:center;padding:20px;';
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
  modal.innerHTML = `
    <div class="modal-box">
      <div class="modal-banner" style="background:var(--beige,#f7efe3)">
        <button class="modal-close" onclick="document.getElementById('dynModal-${id}').remove()">✕</button>
        <div class="modal-icon" style="${s.iconData || s.iconUrl ? 'position:absolute;inset:0;width:100%;height:100%;display:flex;' : 'display:flex;align-items:center;justify-content:center;width:72px;height:72px;'}">
          ${s.iconData || s.iconUrl
            ? `<img src="${optimizedImg(s.iconData || s.iconUrl, 700)}" style="width:100%;height:100%;object-fit:contain;display:block;background:transparent;" loading="lazy">`
            : `<span style="font-size:48px">${s.icon || '📚'}</span>`}
        </div>
      </div>
      <div class="modal-content">
        <div class="modal-title">${s.name}</div>
        <div class="modal-subtitle">مادة أساسية — ${s.level || ''}</div>
        <div class="modal-desc">${s.desc || ''}</div>
        ${topics.length > 0 ? `
          <div class="modal-topics-title">📌 المحاور الرئيسية:</div>
          <ul class="topics-list">${topics.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
        ${matsHTML}
        <div class="modal-actions">
          ${isFullAdmin() ? `
          <button onclick="document.getElementById('dynModal-${id}').remove();openEditSubjectModal('${id}')"
            style="flex:1;padding:8px 14px;border:1px solid var(--green-dark);background:transparent;color:var(--green-dark);border-radius:8px;font-family:inherit;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">
            <i class="ti ti-pencil"></i> تعديل
          </button>
          <button onclick="document.getElementById('dynModal-${id}').remove();confirmDeleteSubject('${id}','${s.name.replace(/'/g, "\\'")}')"
            style="flex:1;padding:8px 14px;border:1px solid #c0392b;background:transparent;color:#c0392b;border-radius:8px;font-family:inherit;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">
            <i class="ti ti-trash"></i> حذف
          </button>` : ''}
          <button class="btn-close-modal" onclick="document.getElementById('dynModal-${id}').remove()">إغلاق</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  mats.forEach(m => renderAssignmentsSection(m.id, m.course, 'asg-' + m.id, false));
  renderLectureControls(mats);
};

// Add مادة رئيسية
window.submitNewSubject = async () => {
  if (window._iconUploadInProgress) { alert('استني لحظة، الصورة لسه بترفع...'); return; }
  const name  = document.getElementById('sbjName').value.trim();
  const desc  = document.getElementById('sbjDesc').value.trim();
  const meetings = document.getElementById('sbjMeetings').value.trim();
  const weeks    = document.getElementById('sbjWeeks').value.trim();
  const level    = document.getElementById('sbjLevel').value.trim();
  const topics   = document.getElementById('sbjTopics').value.trim();
  const err = document.getElementById('addSubjectErr');

  if (!name || !desc) {
    err.style.display = 'block';
    err.textContent = 'يرجى تعبئة اسم المادة والوصف على الأقل';
    return;
  }
  err.style.display = 'none';

  const btn = document.getElementById('addSubjectSubmit');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الإضافة...';

  try {
    const iconData = document.getElementById('sbjIconData').value || '';
    const iconUrl  = document.getElementById('sbjIconUrl').value.trim() || '';
    const colorVal = document.getElementById('sbjColorVal').value;
    await addDoc(collection(db, 'subjects'), {
      name, iconData, iconUrl, color: colorVal, desc, meetings, weeks, level,
      topics: topics.split('\n').filter(Boolean),
      inExams: document.getElementById('sbjFlagExams').checked,
      inAttendance: document.getElementById('sbjFlagAttendance').checked,
      inEnrollment: document.getElementById('sbjFlagEnrollment').checked,
      addedAt: Date.now(),
      addedBy: auth.currentUser.email,
    });
    ['sbjName','sbjIconData','sbjIconUrl','sbjDesc','sbjMeetings','sbjWeeks','sbjLevel','sbjTopics'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('sbjIconPreview').innerHTML = '<i class="ti ti-photo" style="font-size:24px;color:var(--text-mid);"></i>';
    document.getElementById('addSubjectModal').style.display = 'none';
    notifyAdded('تمت إضافة المادة');
  } catch(e) {
    err.style.display = 'block';
    err.textContent = 'حدث خطأ، حاولي مرة أخرى';
  }

  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-circle-plus"></i> إضافة المادة';
};

// Edit مادة رئيسية
window.openEditSubjectModal = (id) => {
  const s = allSubjects.find(x => x.id === id);
  if (!s) return;
  document.getElementById('editSbjId').value = id;
  document.getElementById('editSbjName').value = s.name;
  document.getElementById('editSbjIconUrl').value = s.iconUrl || '';
  document.getElementById('editSbjIconData').value = s.iconData || '';
  // Width/Display الImage الحالية
  const editPrev = document.getElementById('editSbjIconPreview');
  const imgSrc = s.iconData || s.iconUrl;
  editPrev.innerHTML = imgSrc
    ? `<img src="${optimizedImg(imgSrc, 200)}" style="width:100%;height:100%;object-fit:contain;background:transparent;">`
    : '<i class="ti ti-photo" style="font-size:24px;color:var(--text-mid);"></i>';
  // ضبط Colors
  const colorMatch = (s.color || '').match(/#[0-9a-fA-F]{6}/g);
  if (colorMatch && colorMatch.length >= 2) {
    document.getElementById('editSbjColor1').value = colorMatch[0];
    document.getElementById('editSbjColor2').value = colorMatch[1];
  }
  document.getElementById('editSbjColorVal').value = s.color || 'linear-gradient(135deg,#5c3d2e,#8a5e3c)';
  document.getElementById('editSbjColorPreview').style.background = s.color || 'linear-gradient(135deg,#5c3d2e,#8a5e3c)';
  document.getElementById('editSbjDesc').value = s.desc || '';
  document.getElementById('editSbjMeetings').value = s.meetings || '';
  document.getElementById('editSbjWeeks').value = s.weeks || '';
  document.getElementById('editSbjLevel').value = s.level || '';
  const topics = Array.isArray(s.topics) ? s.topics.join('\n') : (s.topics || '');
  document.getElementById('editSbjTopics').value = topics;
  document.getElementById('editSbjFlagExams').checked = s.inExams !== false;
  document.getElementById('editSbjFlagAttendance').checked = s.inAttendance !== false;
  document.getElementById('editSbjFlagEnrollment').checked = s.inEnrollment !== false;
  document.getElementById('editSubjectErr').style.display = 'none';
  document.getElementById('editSubjectModal').style.display = 'flex';
};

window.submitEditSubject = async () => {
  if (window._iconUploadInProgress) { alert('استني لحظة، الصورة لسه بترفع...'); return; }
  const id    = document.getElementById('editSbjId').value;
  const name  = document.getElementById('editSbjName').value.trim();
  const desc  = document.getElementById('editSbjDesc').value.trim();
  const meetings = document.getElementById('editSbjMeetings').value.trim();
  const weeks    = document.getElementById('editSbjWeeks').value.trim();
  const level    = document.getElementById('editSbjLevel').value.trim();
  const topics   = document.getElementById('editSbjTopics').value.trim();
  const err = document.getElementById('editSubjectErr');

  if (!name) { err.style.display='block'; err.textContent='اسم المادة مطلوب'; return; }
  err.style.display = 'none';

  const btn = document.getElementById('editSubjectSubmit');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحفظ...';

  try {
    const iconData = document.getElementById('editSbjIconData').value || '';
    const iconUrl  = document.getElementById('editSbjIconUrl').value.trim() || '';
    const colorVal = document.getElementById('editSbjColorVal').value;
    await updateDoc(doc(db, 'subjects', id), {
      name, iconData, iconUrl, color: colorVal, desc, meetings, weeks, level,
      topics: topics.split('\n').filter(Boolean),
      inExams: document.getElementById('editSbjFlagExams').checked,
      inAttendance: document.getElementById('editSbjFlagAttendance').checked,
      inEnrollment: document.getElementById('editSbjFlagEnrollment').checked,
    });
    document.getElementById('editSubjectModal').style.display = 'none';
  } catch(e) {
    err.style.display='block'; err.textContent='حدث خطأ، حاولي مرة أخرى';
  }
  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ التعديلات';
};

// Delete مادة رئيسية
window.confirmDeleteSubject = (id, name) => {
  document.getElementById('deleteSbjId').value = id;
  document.getElementById('deleteSbjTitle').textContent = name;
  document.getElementById('deleteSubjectModal').style.display = 'flex';
};

window.executeDeleteSubject = async () => {
  const id  = document.getElementById('deleteSbjId').value;
  const subjectName = document.getElementById('deleteSbjTitle').textContent;
  const btn = document.getElementById('deleteSbjConfirmBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحذف...';
  try {
    // 1. اDelete اWhenدة الرئيسية
    await deleteDoc(doc(db, 'subjects', id));

    // 2. اDelete كل Content المرتبط بها من materials collection (+ أي واجبات وتسليمات مرتبطة بيها)
    const matsSnap = await getDocs(query(
      collection(db, 'materials'),
      where('course', '==', subjectName)
    ));
    const deletePromises = matsSnap.docs.map(async d => {
      await deleteAssignmentsForMaterial(d.id);
      await deleteDoc(d.ref);
    });
    await Promise.all(deletePromises);
    console.log(`[حذف] تم حذف ${matsSnap.docs.length} ملف مرتبط بـ "${subjectName}"`);

    document.getElementById('deleteSubjectModal').style.display = 'none';
  } catch(e) {
    console.error(e);
    alert('حدث خطأ أثناء الحذف');
  }
  btn.disabled = false;
  btn.innerHTML = '<i class="ti ti-trash"></i> تأكيد الحذف';
};

// Load Subjects الرئيسية من Firebase
onSnapshot(query(collection(db, 'subjects'), orderBy('addedAt', 'asc')), snap => {
  allSubjects = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderSubjects();
});

// Show Buttons Admin
function showAdminBtns() {
  const btns = document.getElementById('adminBtns');
  if (btns && isAdmin()) btns.style.display = 'flex';
}

// ── Audio Player Functions ──────────────────────────────────────
const _audioSpeeds = [1, 1.25, 1.5, 1.75, 2];
const _audioSpeedIdx = {};

window.toggleAudio = (id) => {
  const audio = document.getElementById('audio-' + id);
  const icon  = document.getElementById('playIcon-' + id);
  if (!audio) return;
  if (audio.paused) {
    // أوقف أي تسجيل تاني شغال
    document.querySelectorAll('audio').forEach(a => { if (a !== audio) { a.pause(); } });
    document.querySelectorAll('[id^="playIcon-"]').forEach(i => { i.className = 'ti ti-player-play'; });
    audio.play();
    icon.className = 'ti ti-player-pause';
    audio.ontimeupdate = () => updateProgress(id);
    audio.onended = () => { icon.className = 'ti ti-player-play'; };
  } else {
    audio.pause();
    icon.className = 'ti ti-player-play';
  }
};

window.seekAudio = (id, event) => {
  const audio = document.getElementById('audio-' + id);
  if (!audio || !audio.duration) return;
  const bar = event.currentTarget;
  const ratio = event.offsetX / bar.offsetWidth;
  audio.currentTime = ratio * audio.duration;
  updateProgress(id);
};

window.changeSpeed = (id) => {
  const audio = document.getElementById('audio-' + id);
  const btn   = document.getElementById('speedBtn-' + id);
  if (!audio || !btn) return;
  _audioSpeedIdx[id] = ((_audioSpeedIdx[id] || 0) + 1) % _audioSpeeds.length;
  const speed = _audioSpeeds[_audioSpeedIdx[id]];
  audio.playbackRate = speed;
  btn.textContent = speed + 'x';
};

function updateProgress(id) {
  const audio    = document.getElementById('audio-' + id);
  const progress = document.getElementById('progress-' + id);
  const curTime  = document.getElementById('curTime-' + id);
  const durTime  = document.getElementById('durTime-' + id);
  if (!audio || !progress) return;
  const pct = audio.duration ? (audio.currentTime / audio.duration * 100) : 0;
  progress.style.width = pct + '%';
  curTime.textContent = formatTime(audio.currentTime);
  durTime.textContent = formatTime(audio.duration || 0);
}

function formatTime(sec) {
  if (isNaN(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return m + ':' + s;
}

// جهّز الـ duration لما تتحمل الـ metadata
document.addEventListener('click', () => {
  document.querySelectorAll('audio[id^="audio-"]').forEach(audio => {
    const id = audio.id.replace('audio-', '');
    audio.addEventListener('loadedmetadata', () => {
      const durTime = document.getElementById('durTime-' + id);
      if (durTime) durTime.textContent = formatTime(audio.duration);
    });
  });
}, { once: true });

// ── مصدر المحتوى: رابط أو رفع ملف مباشر ──────────────────────
// أي نوع محتوى (محاضرة، ملخص، مرجع، فيديو، تسجيل صوتي، أخرى) ممكن
// يتاخد إما برابط خارجي أو برفع الملف نفسه على Cloudinary.
let _uploadedContentUrl = null;
let _contentSourceMode = 'link'; // 'link' | 'upload'

window.setContentSourceMode = (mode) => {
  _contentSourceMode = mode;
  const urlWrap    = document.getElementById('urlFieldWrap');
  const uploadWrap = document.getElementById('fileUploadWrap');
  const linkBtn    = document.getElementById('sourceModeLinkBtn');
  const uploadBtn  = document.getElementById('sourceModeUploadBtn');
  const isUpload = mode === 'upload';

  if (urlWrap)    urlWrap.style.display    = isUpload ? 'none' : 'block';
  if (uploadWrap) uploadWrap.style.display = isUpload ? 'block' : 'none';
  if (linkBtn)    linkBtn.classList.toggle('active', !isUpload);
  if (uploadBtn)  uploadBtn.classList.toggle('active', isUpload);
  if (!isUpload) _uploadedContentUrl = null;
};

// لما يتغير نوع المحتوى لـ"تسجيل صوتي" نقترح وضع الرفع تلقائيًا (تسهيلًا فقط، تقدر تغيّريه)
window.onCourseTypeChange = (selectEl) => {
  if (selectEl.value === 'تسجيل صوتي' && _contentSourceMode === 'link') {
    setContentSourceMode('upload');
  }
};

window.handleContentFileUpload = async (input) => {
  const file = input.files[0];
  if (!file) return;
  const progressWrap = document.getElementById('fileUploadProgress');
  const progressBar  = document.getElementById('fileProgressBar');
  const doneMsg      = document.getElementById('fileUploadDone');
  const uploadBox    = document.getElementById('fileUploadBox');

  progressWrap.style.display = 'block';
  doneMsg.style.display = 'none';
  uploadBox.style.display = 'none';
  progressBar.style.width = '0%';

  try {
    // شريط تقدّم تقريبي (uploadToCloudinary بتستخدم fetch مش XHR)
    let pct = 0;
    const tick = setInterval(() => {
      pct = Math.min(pct + 8, 90);
      progressBar.style.width = pct + '%';
    }, 200);

    const url = await uploadToCloudinary(file);
    clearInterval(tick);
    progressBar.style.width = '100%';

    _uploadedContentUrl = url;
    progressWrap.style.display = 'none';
    doneMsg.style.display = 'block';
    doneMsg.textContent = '✅ تم الرفع — ' + file.name;

  } catch(e) {
    progressWrap.style.display = 'none';
    uploadBox.style.display = 'block';
    alert('فشل رفع الملف: ' + e.message);
  }
};

// ربط onchange للـ select بعد تحميل الـ module
document.addEventListener('DOMContentLoaded', () => {
  const typeSelect = document.getElementById('newCourseType');
  if (typeSelect) typeSelect.addEventListener('change', () => onCourseTypeChange(typeSelect));
});


// ═══════════ نسخ المحتوى الحالي لكل المستويات (للإدارة، مرة واحدة) ═══════════
window.copyMatsToAllLevels = async () => {
  if (currentUserRole !== 'admin') return;
  try {
    // نقرأ البيانات طازجة من Firestore حتى لا يتكرر النسخ لو ضُغط الزر مرتين
    const snap = await getDocs(collection(db, 'materials'));
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const legacy = all.filter(m => m.level == null && !m.copiedFrom);   // المحتوى القديم فقط (بدون مستوى)
    if (!legacy.length) { alert('لا يوجد محتوى قديم يحتاج نسخاً (كل المحتوى له مستوى بالفعل).'); return; }
    if (!confirm(`سيتم اعتبار ${legacy.length} عنصر قديم للمستوى الثاني، ونسخه للمستويات الأول والثالث والرابع. الواجبات المنفصلة لن تُنسخ. متابعة؟`)) return;
    let created = 0;
    for (const m of legacy) {
      const { id, ...data } = m;
      for (const L of [1, 3, 4]) {
        if (all.some(x => x.copiedFrom === id && Number(x.level) === L)) continue;
        await addDoc(collection(db, 'materials'), { ...data, level: L, copiedFrom: id, addedAt: Date.now() });
        created++;
      }
      await updateDoc(doc(db, 'materials', id), { level: 2 });   // آخر خطوة: لو انقطع الاتصال يمكن إعادة المحاولة
    }
    alert(`تم. أُنشئت ${created} نسخة.`);
  } catch (e) { alert('حدث خطأ أثناء النسخ، يمكنك إعادة المحاولة: ' + e.message); }
};
