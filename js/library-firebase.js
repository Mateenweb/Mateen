import { initializeApp, getApps, getApp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, onSnapshot, addDoc, updateDoc,
         deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch, where, orderBy, query, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { getAudienceCtx, audConstraint } from "./audience.js";
import { logAdmin } from "./admin-log.js";
import { renderAssignmentsSection } from "./assignments-ui.js";
import { deleteAssignmentsForMaterial } from "./assignments.js";
import { uploadToCloudinary } from "./cloud-upload.js";

const app  = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db   = getFirestore(app);

let currentRole = null;
let allLibMats  = [];   // Library متين (من libraryMaterials collection — منفصل تمامًا عن materials المواد العلمية)
let allLibExtra = {};   // الأقسام المسطّحة (كروت) { enrichment:[], podcast:[] }
// allGroups: حاويات (courses/rawdat) — كل حاوية عندها موادها في libraryMaterials عبر matsField، انظر GROUP_CONFIG تحت

const isAdmin = () => currentRole === 'admin' || currentRole === 'supervisor';
// المشرفة: تضيف محتوى فقط، ولا تشاهد المحتوى الموجود (القواعد بتمنع القراءة كمان)
const isSupervisor = () => currentRole === 'supervisor';
// تعديل وحذف المحتوى للإدارة فقط
const isFullAdmin = () => currentRole === 'admin';
// رسالة تأكيد للمشرفة بعد كل إضافة (هي لا ترى المحتوى، فبنأكد لها إن الإضافة اتحفظت)
function notifyAdded(msg) {
  if (!isSupervisor()) return;
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.textContent = '✅ ' + msg;
  el.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1e8449;color:#fff;padding:12px 22px;border-radius:12px;font-size:14px;font-weight:700;z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,.25)';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
const SUPERVISOR_NOTE = '<div class="lib-empty"><i class="ti ti-lock" style="font-size:28px;"></i><div>عرض المحتوى غير متاح لحساب المشرفة — يمكنك إضافة محتوى جديد فقط.</div></div>';
const onDenied = name => err => console.warn(name + ' listener:', err?.code || err);

window.refreshAssignmentsFor = (materialId, course) => {
  document.querySelectorAll(`[data-asg-container="${materialId}"]`).forEach(el => {
    renderAssignmentsSection(materialId, course, el.id);
  });
};

// ══ أيقونات اBecauseواع ══
const TYPE_ICONS = { 'فيديو':'🎬','ملف PDF':'📄','مقال':'📝','حلقة صوتية':'🎙️','دورة':'🎓','أخرى':'📎' };

// ترتيب ثابت لعناصر المحاضرة الواحدة: اختبار/واجب أولًا (لو موجودين)، ثم محاضرة، ثم ملخص، ثم الباقي
function libMatPriority(m) {
  if (m.exam?.title || m.assignment?.title) return 0;
  if (m.type === 'محاضرة') return 1;
  if (m.type === 'ملخص') return 2;
  return 3;
}
function sortLibMatsForLecture(mats) {
  return [...mats].sort((a, b) => libMatPriority(a) - libMatPriority(b));
}

// ── تجميع مواد حسب رقم المحاضرة (نفس فكرة courses.html) ─────────
function libMatsGroupedHTML(mats, section) {
  const withLecture = mats.filter(m => m.lectureNumber != null);
  const without = mats.filter(m => m.lectureNumber == null);
  const lectureNums = [...new Set(withLecture.map(m => m.lectureNumber))].sort((a, b) => a - b);

  let html = '';
  lectureNums.forEach(n => {
    const group = sortLibMatsForLecture(withLecture.filter(m => m.lectureNumber === n));
    html += `
      <div style="border:1px solid var(--border);border-radius:14px;overflow:hidden;margin-bottom:14px;grid-column:1/-1">
        <div onclick="const b=this.nextElementSibling;const open=b.style.display!=='none';b.style.display=open?'none':'flex';this.querySelector('.lec-chevron').style.transform=open?'rotate(-90deg)':'rotate(0deg)'"
          style="background:rgba(201,162,39,0.1);padding:10px 14px;font-size:13px;font-weight:700;color:var(--gold-dark,#b8860b);display:flex;align-items:center;justify-content:space-between;cursor:pointer">
          <span><i class="ti ti-bookmark"></i> المحاضرة ${n}</span>
          <i class="ti ti-chevron-down lec-chevron" style="transition:.2s"></i>
        </div>
        <div class="lib-cards-grid" style="padding:12px;background:var(--beige,#faf6ee)">${group.map(m => cardHTML(m, section)).join('')}</div>
      </div>`;
  });
  if (without.length) {
    const withoutHTML = `<div class="lib-cards-grid" style="padding:0">${sortLibMatsForLecture(without).map(m => cardHTML(m, section)).join('')}</div>`;
    html += lectureNums.length ? `
      <div style="margin-bottom:14px;grid-column:1/-1">
        <div style="font-size:12px;font-weight:600;color:var(--text-mid);margin:10px 0 8px">📎 مواد غير مرتبطة بمحاضرة</div>
        ${withoutHTML}
      </div>` : withoutHTML;
  }
  return html;
}

// ══ رسم كارد ══
function cardHTML(item, section) {
  const editBtns = isFullAdmin() ? `
    <div style="display:flex;gap:8px;margin-top:10px;border-top:1px solid var(--border);padding-top:10px;">
      <button onclick="openEditLib('${item.id}','${section}')"
        style="flex:1;padding:6px;border:1px solid var(--green-dark);background:transparent;color:var(--green-dark);border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-pencil"></i> تعديل
      </button>
      <button onclick="openDeleteLib('${item.id}','${item.title.replace(/'/g,"\\'")}','${section}')"
        style="flex:1;padding:6px;border:1px solid #c0392b;background:transparent;color:#c0392b;border-radius:8px;font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;">
        <i class="ti ti-trash"></i> حذف
      </button>
    </div>` : '';

  const asgContainer = section === 'mateen-lib'
    ? `<div id="asg-${item.id}" data-asg-container="${item.id}"></div>`
    : '';

  return `
    <div class="lib-card">
      <a href="${item.url}" target="_blank" rel="noopener" style="text-decoration:none;display:block;">
        <div class="lib-card-icon">${TYPE_ICONS[item.type] || '📎'}</div>
        <div class="lib-card-body">
          <div class="lib-card-title">${item.title}</div>
          <div class="lib-card-type">${item.type || ''} ${item.course ? '· ' + item.course : ''}</div>
          ${item.notes ? `<div class="lib-card-notes">${item.notes}</div>` : ''}
        </div>
      </a>
      ${asgContainer}
      ${editBtns}
    </div>`;
}

// ══ رسم تابات فلتر المواد — ديناميكي حسب المواد المُضافة فعليًا ══
function renderLibFilters() {
  const row = document.getElementById('libFiltersRow');
  if (!row) return;
  const filter = window.currentLibFilter || 'all';

  // أسماء المواد الفريدة الموجودة فعليًا في المحتوى المُضاف، بترتيب ظهورها
  const subjects = [...new Set(allLibMats.map(m => m.course).filter(Boolean))];

  // لو المادة النشطة اتشالت (اتمسح آخر محتوى ليها)، رجّعي الفلتر لـ"الكل"
  if (filter !== 'all' && !subjects.includes(filter)) {
    window.currentLibFilter = 'all';
  }
  const activeFilter = window.currentLibFilter || 'all';

  row.innerHTML = `<button class="lib-btn${activeFilter === 'all' ? ' active' : ''}" onclick="filterLibMats(this,'all')">الكل</button>` +
    subjects.map(s => `<button class="lib-btn${activeFilter === s ? ' active' : ''}" onclick="filterLibMats(this,'${s.replace(/'/g,"\\'")}')">${s}</button>`).join('');
}

// ══ رسم Library متين ══
window.renderLibMats = () => {
  const grid = document.getElementById('libMatsGrid');
  if (!grid) return;
  renderLibFilters();
  const filter = window.currentLibFilter || 'all';
  const mats = filter === 'all' ? allLibMats : allLibMats.filter(m => m.course === filter);

  if (!mats.length) {
    grid.innerHTML = isSupervisor() ? SUPERVISOR_NOTE : '<div class="lib-empty"><i class="ti ti-files-off" style="font-size:28px;"></i><div>لا يوجد محتوى</div></div>';
  } else if (filter === 'all') {
    // مافيش تجميع بالمحاضرة لما يكون العرض "الكل" (مواد من مواد مختلفة)
    grid.innerHTML = mats.map(m => cardHTML(m, 'mateen-lib')).join('');
  } else {
    grid.innerHTML = libMatsGroupedHTML(mats, 'mateen-lib');
  }

  const addBtn = document.getElementById('libAddBtn');
  if (addBtn) addBtn.style.display = isAdmin() ? 'block' : 'none';

  mats.forEach(m => renderAssignmentsSection(m.id, m.course, 'asg-' + m.id));
};

// ══ رسم الأقسام الأخرى ══
function renderSection(section) {
  if (GROUP_CONFIG[section]) { renderGroupsGrid(section); return; }
  const gridId  = { enrichment: 'enrichmentGrid', podcast: 'podcastGrid' }[section];
  const addBtnId = { enrichment: 'enrichmentAddBtn', podcast: 'podcastAddBtn' }[section];
  const grid   = document.getElementById(gridId);
  const addBtn = document.getElementById(addBtnId);
  if (!grid) return;

  const items = allLibExtra[section] || [];
  grid.innerHTML = items.length
    ? items.map(m => cardHTML(m, section)).join('')
    : (isSupervisor() ? SUPERVISOR_NOTE : '<div class="lib-empty"><i class="ti ti-files-off" style="font-size:28px;"></i><div>لا يوجد محتوى بعد</div></div>');

  if (addBtn) addBtn.style.display = isAdmin() ? 'block' : 'none';
}

// ── نظام الحاويات (الدورات / رياض متين): تايلات قابلة للنقر تفتح تفاصيلها ─────
// كل "kind" هنا (courses/rawdat) له collection خاص بالحاويات، وموادها في
// libraryMaterials مربوطة عن طريق matsField (courseId / rawdatGroupId).
const GROUP_CONFIG = {
  courses: {
    collection: 'courses', matsField: 'courseId',
    gridId: 'coursesGrid', addBtnId: 'coursesAddBtn', icon: 'ti-certificate',
    emptyMsg: 'لا توجد دورات مضافة بعد',
    modalTitle: '🎓 إضافة دورة جديدة', nameLabel: 'اسم الدورة',
    submitLabel: 'إضافة الدورة', addContentLabel: 'إضافة محتوى لهذه الدورة',
    deleteLabel: 'حذف الدورة بالكامل', deleteConfirm: n => `هل أنتِ متأكدة من حذف دورة "${n}"؟ هيتم حذف كل محتواها كمان.`,
  },
  rawdat: {
    collection: 'rawdatGroups', matsField: 'rawdatGroupId',
    gridId: 'rawdatGrid', addBtnId: 'rawdatAddBtn', icon: 'ti-flower',
    emptyMsg: 'لا توجد أقسام مضافة بعد',
    modalTitle: '🌸 إضافة قسم جديد', nameLabel: 'اسم القسم',
    submitLabel: 'إضافة القسم', addContentLabel: 'إضافة محتوى لهذا القسم',
    deleteLabel: 'حذف القسم بالكامل', deleteConfirm: n => `هل أنتِ متأكدة من حذف قسم "${n}"؟ هيتم حذف كل محتواه كمان.`,
  },
};
let allGroups = { courses: [], rawdat: [] };

function groupTileHTML(item, kind) {
  const cfg = GROUP_CONFIG[kind];
  const icon = item.iconData || item.iconUrl
    ? `<img src="${item.iconData || item.iconUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:12px;">`
    : `<i class="ti ${cfg.icon}" style="font-size:26px;color:white"></i>`;
  return `
    <div class="lib-card" onclick="openGroupDetailModal('${item.id}','${kind}')" style="cursor:pointer;padding:0;overflow:hidden">
      <div style="height:70px;background:${item.color || 'linear-gradient(135deg,#5c3d2e,#8a5e3c)'};display:flex;align-items:center;padding:0 14px;gap:10px">
        <div style="width:44px;height:44px;border-radius:10px;background:rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0">${icon}</div>
        <div style="color:white;font-weight:700;font-size:14px">${item.name}</div>
        ${(item.audience && item.audience !== 'all' && currentRole !== 'student' && currentRole !== 'mateen') ? `<span style="margin-right:auto;background:rgba(255,255,255,.25);color:#fff;font-size:10px;padding:2px 8px;border-radius:10px">${AUDIENCES[item.audience] || ''}</span>` : ''}
      </div>
      <div class="lib-card-body" style="padding:12px">
        <div class="lib-card-notes" style="margin:0">${item.desc || ''}</div>
        <div style="font-size:11px;color:var(--text-mid);margin-top:6px;display:flex;gap:10px">
          ${item.meetings ? `<span><i class="ti ti-calendar-event"></i> ${item.meetings}</span>` : ''}
          ${item.weeks ? `<span><i class="ti ti-hourglass"></i> ${item.weeks}</span>` : ''}
        </div>
      </div>
    </div>`;
}

function renderGroupsGrid(kind) {
  const cfg = GROUP_CONFIG[kind];
  const grid = document.getElementById(cfg.gridId);
  const addBtn = document.getElementById(cfg.addBtnId);
  if (!grid) return;
  const items = allGroups[kind] || [];
  grid.innerHTML = items.length
    ? items.map(it => groupTileHTML(it, kind)).join('')
    : (isSupervisor() ? SUPERVISOR_NOTE : `<div class="lib-empty"><i class="ti ti-files-off" style="font-size:28px;"></i><div>${cfg.emptyMsg}</div></div>`);
  if (addBtn) addBtn.style.display = isAdmin() ? 'block' : 'none';
}

// ══ مستمعات Firestore ══
//
// حماية الجمهور (أصدقاء متين / بنات متين): كل حاوية ومحتوى عليه حقل audience = all | friends | girls.
// الحماية الحقيقية في قواعد Firestore، وبتشتغل لما الإدارة تفعّلها من زر "حماية الجمهور" (settings/libraryAudience).
// بعد التفعيل: الطالبة بتطلب بس المحتوى المسموح لها (where audience in [...]) وإلا القاعدة ترفض الاستعلام.
const AUDIENCES = { all: 'للكل', friends: 'أصدقاء متين فقط', girls: 'بنات متين فقط' };
let audienceEnforced = false;
let _unsubs = [];
const allowedAudiences = () => currentRole === 'student' ? ['all', 'friends'] : currentRole === 'mateen' ? ['all', 'girls'] : null;
const byField = (f, dir) => (a, b) => dir === 'asc' ? (a[f] || 0) - (b[f] || 0) : (b[f] || 0) - (a[f] || 0);
// استعلام مع (أو بدون) فلتر الجمهور؛ لما الحماية شغّالة نرتّب في المتصفح عشان ما نحتاجش index مركّب
function audQuery(colName, dir) {
  const allowed = allowedAudiences();
  if (audienceEnforced && allowed) return { q: query(collection(db, colName), where('audience', 'in', allowed)), sortClient: true };
  return { q: query(collection(db, colName), orderBy('addedAt', dir)), sortClient: false };
}

function startListeners() {
  _unsubs.forEach(u => { try { u(); } catch (e) { /* يتجاهل */ } });
  _unsubs = [];

  // 1. Library متين — من libraryMaterials collection (منفصل تمامًا عن materials المواد العلمية)
  { const { q, sortClient } = audQuery('libraryMaterials', 'desc');
    _unsubs.push(onSnapshot(q, snap => {
      allLibMats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (sortClient) allLibMats.sort(byField('addedAt', 'desc'));
      window.renderLibMats();
      if (window._openGroupId) window.openGroupDetailModal(window._openGroupId, window._openGroupKind, true);
    }, onDenied('libraryMaterials'))); }

  // 2. الأقسام الأخرى — من libraryItems collection (غير مشمولة بحماية الجمهور)
  // الإثراء والبودكاست: حماية الجمهور بتاعتها من settings/audienceContent (صفحة audience-admin.html)
  getAudienceCtx().then(ctx => {
    const c = audConstraint(ctx);
    const q = c ? query(collection(db, 'libraryItems'), c) : query(collection(db, 'libraryItems'), orderBy('addedAt', 'desc'));
    _unsubs.push(onSnapshot(q, snap => {
      allLibExtra = { enrichment: [], podcast: [] };
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (c) docs.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      docs.forEach(data => { if (allLibExtra[data.section] !== undefined) allLibExtra[data.section].push(data); });
      ['enrichment', 'podcast'].forEach(renderSection);
    }, onDenied('libraryItems')));
  });

  // 3. حاويات الدورات ورياض متين
  Object.keys(GROUP_CONFIG).forEach(kind => {
    const { q, sortClient } = audQuery(GROUP_CONFIG[kind].collection, 'asc');
    _unsubs.push(onSnapshot(q, snap => {
      allGroups[kind] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (sortClient) allGroups[kind].sort(byField('addedAt', 'asc'));
      renderGroupsGrid(kind);
    }, onDenied(kind)));
  });
}

// ══ Auth ══
onAuthStateChanged(auth, async user => {
  if (!user) { currentRole = null; }
  else {
    const snap = await getDoc(doc(db, 'users', user.uid));
    currentRole = snap.exists() ? (snap.data().role || null) : null;
  }
  audienceEnforced = false;
  if (user) {
    try { const f = await getDoc(doc(db, 'settings', 'libraryAudience')); audienceEnforced = f.exists() && f.data().enforced === true; }
    catch (e) { /* لو ما قدرناش نقرأ العلم نتصرف كأن الحماية مقفولة */ }
  }
  startListeners();
  mountAudiencePanel();
  window.renderLibMats();
  ['enrichment', 'podcast'].forEach(renderSection);
  Object.keys(GROUP_CONFIG).forEach(renderGroupsGrid);
});

// ── رقم المحاضرة: تحديث القايمة حسب المادة/الحاوية المختارة ────
window.updateLibLectureOptions = () => {
  const section = document.getElementById('addLibSection')?.value;
  const sel = document.getElementById('addLibLecture');
  if (!sel) return;

  let relevantMats = [];
  if (section === 'mateen-lib') {
    const subj = document.getElementById('addLibSubject')?.value;
    relevantMats = allLibMats.filter(m => m.course === subj && m.lectureNumber != null);
  } else if (GROUP_CONFIG[section]) {
    const groupId = document.getElementById('addLibCourseId')?.value;
    const field = GROUP_CONFIG[section].matsField;
    relevantMats = allLibMats.filter(m => m[field] === groupId && m.lectureNumber != null);
  }
  const nums = [...new Set(relevantMats.map(m => m.lectureNumber))].sort((a, b) => a - b);

  sel.innerHTML = '<option value="">بدون محاضرة محددة</option>' +
    nums.map(n => `<option value="${n}">المحاضرة ${n}</option>`).join('') +
    `<option value="__new__">+ محاضرة جديدة</option>`;

  sel.onchange = () => {
    const wrap = document.getElementById('libLectureNumWrap');
    if (sel.value === '__new__') {
      wrap.style.display = 'block';
      document.getElementById('libLectureNumInput').value = (nums.length ? Math.max(...nums) : 0) + 1;
    } else {
      wrap.style.display = 'none';
    }
  };
};

// ── حاويات الدورات/رياض متين: إنشاء حاوية جديدة ────────────────
window.openAddCourseContainerModal = (kind = 'courses') => {
  const cfg = GROUP_CONFIG[kind];
  document.getElementById('crsKind').value = kind;
  document.getElementById('addCourseContainerTitle').textContent = cfg.modalTitle;
  document.getElementById('crsNameLabel').innerHTML = `${cfg.nameLabel} <span style="color:#c0392b">*</span>`;
  document.getElementById('addCourseContainerSubmitLabel').textContent = cfg.submitLabel;
  ['crsName','crsIconData','crsIconUrl','crsDesc','crsMeetings','crsWeeks','crsLevel'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  { const a = document.getElementById('crsAudience'); if (a) a.value = 'all'; }
  document.getElementById('crsIconPreview').innerHTML = '<i class="ti ti-photo" style="font-size:24px;color:var(--text-mid);"></i>';
  document.getElementById('addCourseContainerErr').style.display = 'none';
  document.getElementById('addCourseContainerModal').style.display = 'flex';
};

window.submitNewCourseContainer = async () => {
  const kind = document.getElementById('crsKind').value || 'courses';
  const cfg  = GROUP_CONFIG[kind];
  const name = document.getElementById('crsName').value.trim();
  const desc = document.getElementById('crsDesc').value.trim();
  const err  = document.getElementById('addCourseContainerErr');
  if (!name || !desc) {
    err.style.display = 'block'; err.textContent = `يرجى تعبئة ${cfg.nameLabel} والوصف على الأقل`;
    return;
  }
  err.style.display = 'none';
  const btn = document.getElementById('addCourseContainerSubmit');
  btn.disabled = true; btn.innerHTML = '<i class="ti ti-loader"></i> جاري الإضافة...';

  try {
    await addDoc(collection(db, cfg.collection), {
      name,
      desc,
      iconData: document.getElementById('crsIconData').value || '',
      iconUrl:  document.getElementById('crsIconUrl').value.trim() || '',
      color:    document.getElementById('crsColorVal').value,
      meetings: document.getElementById('crsMeetings').value.trim(),
      weeks:    document.getElementById('crsWeeks').value.trim(),
      level:    document.getElementById('crsLevel').value.trim(),
      audience: document.getElementById('crsAudience')?.value || 'all',
      addedAt: Date.now(),
      addedBy: auth.currentUser?.email || '',
    });
    document.getElementById('addCourseContainerModal').style.display = 'none';
    notifyAdded('تمت الإضافة');
  } catch (e) {
    err.style.display = 'block'; err.textContent = 'حدث خطأ، حاولي مرة أخرى';
  }
  btn.disabled = false; btn.innerHTML = `<i class="ti ti-plus"></i> <span id="addCourseContainerSubmitLabel">${cfg.submitLabel}</span>`;
};

// ── فتح تفاصيل حاوية معينة وموادها مقسّمة لمحاضرات ────
window.openGroupDetailModal = (groupId, kind = 'courses', keepOpenSilent) => {
  const cfg = GROUP_CONFIG[kind];
  const item = (allGroups[kind] || []).find(c => c.id === groupId);
  if (!item) return;
  window._openGroupId = groupId;
  window._openGroupKind = kind;

  const mats = allLibMats.filter(m => m[cfg.matsField] === groupId);
  const icon = item.iconData || item.iconUrl
    ? `<img src="${item.iconData || item.iconUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:12px;">`
    : `<i class="ti ${cfg.icon}" style="font-size:30px;color:white"></i>`;

  const matsHTML = mats.length
    ? libMatsGroupedHTML(mats, kind)
    : '<div class="lib-empty"><i class="ti ti-files-off" style="font-size:24px;"></i><div>لا يوجد محتوى هنا بعد</div></div>';

  document.getElementById('courseDetailModalBody').innerHTML = `
    <div style="background:${item.color || 'linear-gradient(135deg,#5c3d2e,#8a5e3c)'};padding:20px;border-radius:16px 16px 0 0;display:flex;align-items:center;gap:14px;position:relative">
      <button onclick="document.getElementById('courseDetailModal').style.display='none';window._openGroupId=null" style="position:absolute;top:12px;left:12px;background:rgba(255,255,255,0.2);border:none;color:white;width:28px;height:28px;border-radius:50%;cursor:pointer;font-size:16px">✕</button>
      <div style="width:56px;height:56px;border-radius:12px;background:rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0">${icon}</div>
      <div>
        <div style="color:white;font-weight:700;font-size:17px;font-family:Amiri,serif">${item.name}</div>
        <div style="color:rgba(255,255,255,0.85);font-size:12px;margin-top:2px">${item.desc || ''}</div>
      </div>
    </div>
    <div style="padding:18px">
      ${isAdmin() ? `
        <button onclick="openAddLibModal('${kind}','${groupId}')" class="btn-add-lib" style="margin-bottom:16px">
          <i class="ti ti-plus"></i> ${cfg.addContentLabel}
        </button>` : ''}
      ${isFullAdmin() ? `
        <div style="margin:0 0 14px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span style="font-size:13px;font-weight:700">🎯 مين يشوف هذا القسم:</span>
          <select onchange="setGroupAudience('${groupId}','${kind}',this.value)" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);font-family:inherit">
            ${Object.entries(AUDIENCES).map(([k, v]) => `<option value="${k}" ${(item.audience || 'all') === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>` : ''}
      ${matsHTML}
      ${isFullAdmin() ? `
        <button onclick="confirmDeleteGroup('${groupId}','${item.name.replace(/'/g,"\\'")}','${kind}')" style="margin-top:16px;width:100%;padding:8px;border:1px solid #c0392b;background:transparent;color:#c0392b;border-radius:8px;font-family:inherit;font-size:13px;cursor:pointer">
          <i class="ti ti-trash"></i> ${cfg.deleteLabel}
        </button>` : ''}
    </div>`;

  if (!keepOpenSilent) document.getElementById('courseDetailModal').style.display = 'flex';
};

// تغيير جمهور حاوية + تطبيقه على كل محتواها (الحماية بتقرا من المحتوى نفسه)
window.setGroupAudience = async (groupId, kind, value) => {
  if (!AUDIENCES[value]) return;
  const cfg = GROUP_CONFIG[kind];
  try {
    await updateDoc(doc(db, cfg.collection, groupId), { audience: value });
    const mats = allLibMats.filter(m => m[cfg.matsField] === groupId);
    for (let i = 0; i < mats.length; i += 400) {
      const b = writeBatch(db);
      mats.slice(i, i + 400).forEach(m => b.update(doc(db, 'libraryMaterials', m.id), { audience: value }));
      await b.commit();
    }
    await logAdmin(db, auth, 'group-audience', { kind, group: groupId, audience: value, materials: mats.length });
    notifyAdded('تم تغيير الجمهور');
  } catch (e) { alert('تعذّر تغيير الجمهور: ' + e.message); }
};

window.confirmDeleteGroup = async (groupId, name, kind = 'courses') => {
  const cfg = GROUP_CONFIG[kind];
  if (!confirm(cfg.deleteConfirm(name))) return;
  try {
    const mats = allLibMats.filter(m => m[cfg.matsField] === groupId);
    for (const m of mats) {
      await deleteAssignmentsForMaterial(m.id);
      await deleteDoc(doc(db, 'libraryMaterials', m.id));
    }
    await deleteDoc(doc(db, cfg.collection, groupId));
    document.getElementById('courseDetailModal').style.display = 'none';
    window._openGroupId = null;
  } catch (e) {
    alert('حدث خطأ أثناء الحذف: ' + e.message);
  }
};

// ══ Add Content ══
// مصدر المحتوى: رابط أو رفع ملف مباشر
let _libUploadedUrl = null;
let _libSourceMode = 'link';

window.setLibSourceMode = (mode) => {
  _libSourceMode = mode;
  const urlWrap    = document.getElementById('libUrlFieldWrap');
  const uploadWrap = document.getElementById('libFileUploadWrap');
  const linkBtn    = document.getElementById('libSourceModeLinkBtn');
  const uploadBtn  = document.getElementById('libSourceModeUploadBtn');
  const isUpload = mode === 'upload';

  if (urlWrap)    urlWrap.style.display    = isUpload ? 'none' : 'block';
  if (uploadWrap) uploadWrap.style.display = isUpload ? 'block' : 'none';
  if (linkBtn)    linkBtn.classList.toggle('active', !isUpload);
  if (uploadBtn)  uploadBtn.classList.toggle('active', isUpload);
  if (!isUpload) _libUploadedUrl = null;
};

window.handleLibFileUpload = async (input) => {
  const file = input.files[0];
  if (!file) return;
  const progressWrap = document.getElementById('libFileUploadProgress');
  const progressBar  = document.getElementById('libFileProgressBar');
  const doneMsg      = document.getElementById('libFileUploadDone');
  const uploadBox    = document.getElementById('libFileUploadBox');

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

    _libUploadedUrl = url;
    progressWrap.style.display = 'none';
    doneMsg.style.display = 'block';
    doneMsg.textContent = '✅ تم الرفع — ' + file.name;
  } catch (e) {
    progressWrap.style.display = 'none';
    uploadBox.style.display = 'block';
    alert('فشل رفع الملف: ' + e.message);
  }
};

window.submitAddLib = async () => {
  const section = document.getElementById('addLibSection').value;
  const title   = document.getElementById('addLibTitle').value.trim();
  const type    = document.getElementById('addLibType').value;
  const isUpload = _libSourceMode === 'upload';
  const url     = isUpload ? (_libUploadedUrl || '') : document.getElementById('addLibUrl').value.trim();
  const notes   = document.getElementById('addLibNotes').value.trim();
  const err     = document.getElementById('addLibErr');
  const btn     = document.getElementById('addLibSubmit');

  if (!title || !url) { err.style.display='block'; err.textContent = isUpload ? 'يرجى رفع الملف أولاً' : 'العنوان والرابط مطلوبان'; return; }
  if (section === 'mateen-lib' && !document.getElementById('addLibSubject').value) {
    err.style.display='block'; err.textContent='اختاري المادة'; return;
  }
  err.style.display = 'none';
  btn.disabled = true; btn.innerHTML = '<i class="ti ti-loader"></i> جاري الإضافة...';

  // رقم المحاضرة (لو الحقل ظاهر)
  let lectureNumber = null;
  const lecSel = document.getElementById('addLibLecture');
  if (lecSel && document.getElementById('libLectureWrap').style.display !== 'none') {
    if (lecSel.value === '__new__') {
      const n = parseInt(document.getElementById('libLectureNumInput')?.value, 10);
      lectureNumber = isNaN(n) ? null : n;
    } else if (lecSel.value) {
      lectureNumber = parseInt(lecSel.value, 10);
    }
  }

  try {
    if (section === 'mateen-lib') {
      await addDoc(collection(db, 'libraryMaterials'), {
        title, type, url, notes,
        course: document.getElementById('addLibSubject').value,
        audience: document.getElementById('addLibAudience')?.value || 'all',
        ...(lectureNumber != null ? { lectureNumber } : {}),
        addedAt: Date.now(),
      });
    } else if (GROUP_CONFIG[section]) {
      const groupId = document.getElementById('addLibCourseId').value;
      const field = GROUP_CONFIG[section].matsField;
      // المحتوى بيورّث جمهور الحاوية (الحماية بتتم على المحتوى نفسه)
      const grp = (allGroups[section] || []).find(g => g.id === groupId);
      await addDoc(collection(db, 'libraryMaterials'), {
        title, type, url, notes, [field]: groupId,
        audience: grp?.audience || 'all',
        ...(lectureNumber != null ? { lectureNumber } : {}),
        addedAt: Date.now(),
      });
    } else {
      await addDoc(collection(db, 'libraryItems'), { title, type, url, notes, section, audience: document.getElementById('addLibAudience')?.value || 'all', addedAt: Date.now() });
    }
    document.getElementById('addLibModal').style.display = 'none';
    notifyAdded('تمت إضافة المحتوى');
    _libUploadedUrl = null;
    setLibSourceMode('link');
    const fdone = document.getElementById('libFileUploadDone');
    const fbox  = document.getElementById('libFileUploadBox');
    const finput = document.getElementById('libContentFileInput');
    if (fdone) fdone.style.display = 'none';
    if (fbox)  fbox.style.display = 'block';
    if (finput) finput.value = '';
  } catch(e) {
    err.style.display = 'block'; err.textContent = 'خطأ: ' + e.message;
  }
  btn.disabled = false; btn.innerHTML = '<i class="ti ti-plus"></i> إضافة';
};

// ══ Edit ══
const editCache = {};
let _editLibUploadedUrl = null;
let _editLibSourceMode = 'link';

window.setEditLibSourceMode = (mode) => {
  _editLibSourceMode = mode;
  const urlWrap    = document.getElementById('editLibUrlFieldWrap');
  const uploadWrap = document.getElementById('editLibFileUploadWrap');
  const linkBtn    = document.getElementById('editLibSourceModeLinkBtn');
  const uploadBtn  = document.getElementById('editLibSourceModeUploadBtn');
  const isUpload = mode === 'upload';

  if (urlWrap)    urlWrap.style.display    = isUpload ? 'none' : 'block';
  if (uploadWrap) uploadWrap.style.display = isUpload ? 'block' : 'none';
  if (linkBtn)    linkBtn.classList.toggle('active', !isUpload);
  if (uploadBtn)  uploadBtn.classList.toggle('active', isUpload);
};

window.handleEditLibFileUpload = async (input) => {
  const file = input.files[0];
  if (!file) return;
  const progressWrap = document.getElementById('editLibFileUploadProgress');
  const progressBar  = document.getElementById('editLibFileProgressBar');
  const doneMsg      = document.getElementById('editLibFileUploadDone');
  const uploadBox    = document.getElementById('editLibFileUploadBox');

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

    _editLibUploadedUrl = url;
    progressWrap.style.display = 'none';
    doneMsg.style.display = 'block';
    doneMsg.textContent = '✅ تم الرفع — ' + file.name;
  } catch (e) {
    progressWrap.style.display = 'none';
    uploadBox.style.display = 'block';
    alert('فشل رفع الملف: ' + e.message);
  }
};

window.openEditLib = async (id, section) => {
  let item = [...allLibMats, ...(allLibExtra.enrichment||[]), ...(allLibExtra.podcast||[])].find(m => m.id === id);
  if (!item) return;
  editCache.section = section;
  document.getElementById('editLibId').value    = id;
  document.getElementById('editLibTitle').value = item.title || '';
  document.getElementById('editLibType').value  = item.type  || 'أخرى';
  document.getElementById('editLibUrl').value   = item.url   || '';
  document.getElementById('editLibNotes').value = item.notes || '';
  const _ea = document.getElementById('editLibAudience'); if (_ea) _ea.value = item.audience || 'all';
  document.getElementById('editLibErr').style.display = 'none';

  // إعادة الفورم لوضع "رابط" الافتراضي (اللينك الحالي بيتعرض جاهز للتعديل)
  _editLibUploadedUrl = null;
  const fileInput = document.getElementById('editLibContentFileInput');
  if (fileInput) fileInput.value = '';
  const doneMsg   = document.getElementById('editLibFileUploadDone');
  const uploadBox = document.getElementById('editLibFileUploadBox');
  if (doneMsg)   doneMsg.style.display = 'none';
  if (uploadBox) uploadBox.style.display = 'block';
  setEditLibSourceMode('link');

  document.getElementById('editLibModal').style.display = 'flex';
};

window.submitEditLib = async () => {
  const id    = document.getElementById('editLibId').value;
  const title = document.getElementById('editLibTitle').value.trim();
  const type  = document.getElementById('editLibType').value;
  const isUpload = _editLibSourceMode === 'upload';
  const url   = isUpload ? (_editLibUploadedUrl || document.getElementById('editLibUrl').value.trim())
                          : document.getElementById('editLibUrl').value.trim();
  const notes = document.getElementById('editLibNotes').value.trim();
  const audience = document.getElementById('editLibAudience')?.value || 'all';
  const err   = document.getElementById('editLibErr');
  const btn   = document.getElementById('editLibSubmit');

  if (!title || !url) { err.style.display='block'; err.textContent = isUpload ? 'يرجى رفع الملف أولاً' : 'العنوان والرابط مطلوبان'; return; }
  err.style.display = 'none';
  btn.disabled = true; btn.innerHTML = '<i class="ti ti-loader"></i> جاري الحفظ...';

  try {
    const colName = (editCache.section === 'mateen-lib' || GROUP_CONFIG[editCache.section]) ? 'libraryMaterials' : 'libraryItems';
    await updateDoc(doc(db, colName, id), { title, type, url, notes, audience });
    try { await logAdmin(db, auth, 'library-item-audience', { id, collection: colName, audience }); } catch (e) {}
    document.getElementById('editLibModal').style.display = 'none';
  } catch(e) {
    err.style.display = 'block'; err.textContent = 'خطأ: ' + e.message;
  }
  btn.disabled = false; btn.innerHTML = '<i class="ti ti-device-floppy"></i> حفظ';
};


// ══ Delete ══
const deleteCache = {};
window.openDeleteLib = (id, title, section) => {
  deleteCache.id      = id;
  deleteCache.section = section;
  document.getElementById('deleteLibId').value         = id;
  document.getElementById('deleteLibItemTitle').textContent = title;
  document.getElementById('deleteLibModal').style.display = 'flex';
};

window.executeDeleteLib = async () => {
  const id  = deleteCache.id;
  const col = (deleteCache.section === 'mateen-lib' || GROUP_CONFIG[deleteCache.section]) ? 'libraryMaterials' : 'libraryItems';
  const btn = document.getElementById('deleteLibConfirm');
  btn.disabled = true; btn.innerHTML = '<i class="ti ti-loader"></i>';
  try {
    await deleteAssignmentsForMaterial(id);
    await deleteDoc(doc(db, col, id));
    document.getElementById('deleteLibModal').style.display = 'none';
  } catch(e) { alert('خطأ في الحذف: ' + e.message); }
  btn.disabled = false; btn.innerHTML = '<i class="ti ti-trash"></i> حذف';
};


// ══ لوحة "حماية الجمهور" (للأدمن فقط) ══
function mountAudiencePanel() {
  document.getElementById('audPanel')?.remove();
  if (!isFullAdmin()) return;
  const host = document.querySelector('.lib-tabs') || document.querySelector('.lib-tab')?.parentElement;
  if (!host) return;
  const box = document.createElement('div');
  box.id = 'audPanel';
  box.style.cssText = 'margin:10px 0;padding:10px 14px;border:1px solid var(--border);border-radius:12px;background:#fff;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  box.innerHTML = `<span>🔒 حماية الجمهور (أصدقاء/بنات متين): <b>${audienceEnforced ? 'شغّالة' : 'مقفولة'}</b></span>
    <button id="audToggle" style="padding:6px 14px;border-radius:10px;border:0;cursor:pointer;font-family:inherit;color:#fff;background:${audienceEnforced ? '#c0392b' : '#2e7d4f'}">${audienceEnforced ? 'إيقاف الحماية' : 'تجهيز وتفعيل الحماية'}</button>
    <span id="audMsg" style="color:var(--text-mid)"></span>`;
  host.parentElement.insertBefore(box, host.nextSibling);
  document.getElementById('audToggle').onclick = audienceEnforced ? disableAudience : enableAudience;
}

async function enableAudience() {
  if (!confirm('هيتم تجهيز كل المحتوى القديم (للكل) ثم تفعيل الحماية. تأكدي إنك نشرتي قواعد Firestore الجديدة الأول. متابعة؟')) return;
  const msg = document.getElementById('audMsg'), btn = document.getElementById('audToggle');
  btn.disabled = true; msg.textContent = 'جارٍ التجهيز…';
  try {
    // 1) الحاويات اللي ما عليهاش audience → للكل
    const grpAud = {};
    for (const kind of Object.keys(GROUP_CONFIG)) {
      const snap = await getDocs(collection(db, GROUP_CONFIG[kind].collection));
      const todo = [];
      snap.docs.forEach(d => { const a = d.data().audience; grpAud[kind + ':' + d.id] = a || 'all'; if (!a) todo.push(d.ref); });
      for (let i = 0; i < todo.length; i += 400) { const b = writeBatch(db); todo.slice(i, i + 400).forEach(r => b.update(r, { audience: 'all' })); await b.commit(); }
    }
    // 2) المحتوى: يورّث جمهور حاويته، وإلا للكل
    const ms = await getDocs(collection(db, 'libraryMaterials'));
    const todoM = [];
    ms.docs.forEach(d => {
      const m = d.data(); if (m.audience) return;
      let a = 'all';
      for (const kind of Object.keys(GROUP_CONFIG)) { const gid = m[GROUP_CONFIG[kind].matsField]; if (gid) a = grpAud[kind + ':' + gid] || 'all'; }
      todoM.push({ ref: d.ref, a });
    });
    for (let i = 0; i < todoM.length; i += 400) { const b = writeBatch(db); todoM.slice(i, i + 400).forEach(x => b.update(x.ref, { audience: x.a })); await b.commit(); }
    // 3) تفعيل
    await setDoc(doc(db, 'settings', 'libraryAudience'), { enforced: true, updatedAt: Date.now() }, { merge: true });
    audienceEnforced = true; msg.textContent = `تم ✅ (جُهّز ${todoM.length} محتوى)`;
    await logAdmin(db, auth, 'audience-library-on', { materials: todoM.length });
    startListeners(); mountAudiencePanel();
  } catch (e) { console.error(e); msg.textContent = 'فشل: ' + (e.code || e.message); btn.disabled = false; }
}

async function disableAudience() {
  if (!confirm('إيقاف الحماية؟ كل المحتوى هيرجع يظهر حسب الصفحة فقط.')) return;
  try {
    await setDoc(doc(db, 'settings', 'libraryAudience'), { enforced: false, updatedAt: Date.now() }, { merge: true });
    audienceEnforced = false; startListeners(); mountAudiencePanel();
    await logAdmin(db, auth, 'audience-library-off', {});
  } catch (e) { alert('تعذّر الإيقاف: ' + e.message); }
}
