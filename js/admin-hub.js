// admin-hub.js — مركز الإدارة: روابط الأدوات + فحص حالة النظام + نسخة احتياطية + سجل التغييرات (أدمن فقط).
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('hubApp') || document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const TOOLS = [
  ['👥 الحسابات والطالبات', [
    ['admin.html', '🛠 لوحة الأدمن', 'الحسابات والطالبات والإعدادات'],
    ['levels-admin.html', '🎚 صلاحيات المستويات', 'لكل حساب: المستويات والمواد وكامل/مجدول'],
    ['student-levels.html', '🎓 مستوى الطالبة وسجلاتها', 'المستوى الحالي ومستوى كل سجل والتعيين بفترة'],
    ['stats.html', '📊 الإحصائيات', 'لكل مستوى + إجمالي']
  ]],
  ['📚 المحتوى', [
    ['courses.html', '🎓 المسارات والمواد', 'إضافة المواد العلمية والمحاضرات'],
    ['library.html', '📚 المكتبة', 'زرار حماية الجمهور أعلى الصفحة'],
    ['track.html', '🧭 المسار المسجّل', 'مواد مرتبة بالتتابع'],
    ['news.html', '📢 الأخبار', 'نشر وتعديل الأخبار والفعاليات'],
    ['schedules-admin.html', '🗓 جداول الإتاحة', 'مواعيد فتح المحاضرات وربطها بالحسابات']
  ]],
  ['🔒 الحماية والصلاحيات', [
    ['audience-admin.html', '🔒 حماية المواد/الواجبات', 'تجهيز وتفعيل جمهور أصدقاء/بنات متين'],
    ['news-audience-admin.html', '📰 حماية الأخبار', 'منع الزوّار وغير المستهدفين من قراءة الأخبار بالقواعد'],
    ['permissions-map.html', '🗺️ خريطة الصلاحيات', 'أي صفحة يفتحها كل دور (قابلة للتعديل)']
  ]]
];

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    render();
    runHealth(); loadLog();
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + esc(e.message) + '</div>'; }
});

function render() {
  const card = ([hr, t, d]) => `<a href="${hr}" class="lv-card" style="flex:1 1 230px;text-decoration:none;color:inherit;margin:0"><div class="lv-name">${t}</div><div class="lv-sub">${d}</div></a>`;
  $app.innerHTML = TOOLS.map(([g, items]) => `<div class="lv-card"><div class="lv-name">${g}</div>
      <div class="lv-grid" style="margin-top:10px">${items.map(card).join('')}</div></div>`).join('') + `
    <div class="lv-card"><div class="lv-top"><div class="lv-name">🩺 فحص الحالة</div><button class="lv-btn alt" id="rerun">إعادة الفحص</button></div><div id="health" class="lv-sub" style="margin-top:8px">جارٍ الفحص…</div></div>
    <div class="lv-card"><div class="lv-name">💾 نسخة احتياطية</div>
      <div class="lv-sub" style="margin:6px 0;line-height:1.9">تنزيل ملف JSON فيه الحسابات والطالبات وسجلاتهن والمحتوى والإعدادات (من غير الرسايل والإشعارات).<br>
      <b style="color:#b45309">الملف فيه بيانات شخصية: احفظيه في مكان خاص، وما ترفعيهوش على GitHub.</b></div>
      <button class="lv-btn" id="backup">تنزيل نسخة احتياطية</button> <span class="lv-sub" id="bmsg"></span></div>
    <div class="lv-card"><div class="lv-name">📜 آخر تغييرات الإدارة</div><div id="log" class="lv-sub" style="margin-top:8px">جارٍ التحميل…</div></div>`;
  document.getElementById('rerun').onclick = runHealth;
  document.getElementById('backup').onclick = backup;
}

const ok = (b, t, f) => `<div>${b ? '✅' : '⚠️'} ${b ? t : f}</div>`;
async function runHealth() {
  const box = document.getElementById('health'); if (!box) return; box.textContent = 'جارٍ الفحص…';
  try {
    const [users, students, mats, items, asg, lib, aud] = await Promise.all([
      getDocs(collection(db, 'users')), getDocs(collection(db, 'students')), getDocs(collection(db, 'materials')),
      getDocs(collection(db, 'libraryItems')), getDocs(collection(db, 'assignments')),
      getDoc(doc(db, 'settings', 'libraryAudience')), getDoc(doc(db, 'settings', 'audienceContent'))]);
    const U = users.docs.map(d => ({ id: d.id, ...d.data() })), S = students.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.archived);
    const linked = new Set(U.map(u => u.linkedStudentId).filter(Boolean)); S.forEach(s => { if (s.uid) linked.add(s.id); });
    const pending = U.filter(u => u.status === 'pending').length;
    const byRole = {}; U.forEach(u => { byRole[u.role || '—'] = (byRole[u.role || '—'] || 0) + 1; });
    const noLevel = S.filter(s => !s.currentLevel).length, unlinked = S.filter(s => !linked.has(s.id)).length;
    const missing = [mats, items, asg].map(s => s.docs.filter(d => !d.data().audience).length);
    const libOn = lib.exists() && lib.data().enforced === true, contentOn = aud.exists() && aud.data().enforced === true;
    box.innerHTML =
      `<div>👥 الحسابات: ${Object.entries(byRole).map(([r, n]) => `${esc(r)} ${n}`).join(' · ')} (الإجمالي ${U.length})</div>` +
      ok(pending === 0, 'لا توجد حسابات في الانتظار', `${pending} حساب في انتظار الموافقة (لوحة الأدمن)`) +
      ok(unlinked === 0, 'كل الطالبات مرتبطات بحسابات', `${unlinked} ملف طالبة بدون حساب مرتبط (طبيعي لو لسه ما سجّلوش)`) +
      ok(noLevel === 0, 'كل الطالبات ليها مستوى حالي', `${noLevel} طالبة بدون مستوى حالي (بتتحسب مستوى ثاني) ← student-levels.html`) +
      `<div>🔒 حماية المكتبة (رياض/دورات): <b>${libOn ? 'شغّالة' : 'مقفولة'}</b> · حماية المواد/الواجبات: <b>${contentOn ? 'شغّالة' : 'مقفولة'}</b></div>` +
      ok(!contentOn || missing.every(n => n === 0), 'كل المحتوى عليه جمهور', `محتوى بدون جمهور — مواد ${missing[0]}، مكتبة ${missing[1]}، واجبات ${missing[2]}: أعيدي "تجهيز وتفعيل" من audience-admin.html`) +
      `<div class="lv-sub" style="margin-top:6px">ملاحظة: نشر القواعد الجديدة ما ينفعش يتفحص من الصفحة؛ لو التسجيل بأصدقاء متين اترفض يبقى القواعد ما اتنشرتش.</div>`;
  } catch (e) { box.textContent = 'تعذّر الفحص: ' + (e.code || e.message); }
}

const jsonSafe = (k, v) => (v && typeof v === 'object' && typeof v.toMillis === 'function') ? { _ts: v.toMillis() } : v;
async function backup() {
  const btn = document.getElementById('backup'), msg = document.getElementById('bmsg');
  btn.disabled = true; const out = { exportedAt: new Date().toISOString(), data: {} };
  const TOP = ['users', 'students', 'materials', 'libraryMaterials', 'libraryItems', 'courses', 'rawdatGroups', 'news', 'events', 'subjects',
               'staticSubjects', 'schedules', 'tracks', 'assignments', 'settings', 'subjectSettings', 'attendanceConfig', 'materialProgress'];
  const SUB = { students: ['sessions', 'grades', 'certificates', 'awards'], tracks: ['lessons'] };
  try {
    for (const c of TOP) {
      msg.textContent = `جارٍ تصدير ${c}…`;
      const snap = await getDocs(collection(db, c)); out.data[c] = {};
      for (const d of snap.docs) {
        const rec = { ...d.data() };
        if (c === 'users') delete rec.fcmTokens;
        for (const s of (SUB[c] || [])) {
          try { rec['__' + s] = (await getDocs(collection(db, c, d.id, s))).docs.map(x => ({ id: x.id, ...x.data() })); } catch (e) { rec['__' + s] = 'تعذّر: ' + (e.code || e.message); }
        }
        out.data[c][d.id] = rec;
      }
    }
    const blob = new Blob([JSON.stringify(out, jsonSafe)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `mateen-backup-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    msg.textContent = 'تم التنزيل ✅';
  } catch (e) { console.error(e); msg.textContent = 'فشل عند ' + (e.code || e.message); }
  btn.disabled = false;
}

const ACTIONS = {
  'student-access': 'إعدادات طالبة', 'student-current-level': 'مستوى طالبة', 'students-current-level': 'مستوى جماعي',
  'records-level-range': 'مستوى سجلات بفترة', 'records-move-legacy': 'نقل سجلات قديمة', 'group-audience': 'جمهور قسم',
  'audience-library-on': 'تفعيل حماية المكتبة', 'audience-library-off': 'إيقاف حماية المكتبة',
  'audience-content-on': 'تفعيل حماية المحتوى', 'audience-content-off': 'إيقاف حماية المحتوى'
};
async function loadLog() {
  const box = document.getElementById('log'); if (!box) return;
  try {
    const snap = await getDocs(query(collection(db, 'adminLog'), orderBy('at', 'desc'), limit(40)));
    if (snap.empty) { box.textContent = 'لا توجد تغييرات مسجّلة بعد.'; return; }
    box.innerHTML = snap.docs.map(d => { const x = d.data();
      return `<div style="padding:5px 0;border-bottom:1px solid #eee"><b>${esc(ACTIONS[x.action] || x.action)}</b> — ${esc(x.by || '')} — ${new Date(x.at).toLocaleString('ar-EG')}
        <div style="color:#9ca3af;direction:ltr;text-align:left;font-size:11px">${esc(JSON.stringify(x.details || {})).slice(0, 220)}</div></div>`; }).join('');
  } catch (e) { box.textContent = 'تعذّر تحميل السجل (القواعد الجديدة لـ adminLog لازم تتنشر): ' + (e.code || e.message); }
}
