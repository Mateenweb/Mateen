// student-access.js — للإدارة فقط، داخل صفحة كل طالبة:
//   نوع الحساب (أصدقاء/بنات متين) + المستوى الحالي + الأقسام الممنوعة على حسابها.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, updateDoc, collection, query, where } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { LEVELS, studentLevel, forgetStudentLevel } from "./student-level.js";
import { logAdmin } from "./admin-log.js";

const SECTIONS = [
  ['materials', 'المواد العلمية'], ['library', 'المكتبة (كلها)'], ['libCourses', 'الدورات المتنوعة'],
  ['rawdat', 'رياض متين'], ['libExtra', 'الإثراء والبودكاست'], ['news', 'الأخبار والفعاليات'],
  ['assignments', 'الواجبات والاختبارات'], ['track', 'المسار المسجّل']
];
const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

onAuthStateChanged(auth, async user => {
  const sid = new URLSearchParams(location.search).get('id');
  if (!user || !sid) return;
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') return;
    const sSnap = await getDoc(doc(db, 'students', sid));
    if (!sSnap.exists()) return;
    const stu = sSnap.data();
    // الحساب المرتبط: students.uid أو users.linkedStudentId
    let uid = stu.uid || null;
    if (!uid) { const q = await getDocs(query(collection(db, 'users'), where('linkedStudentId', '==', sid))); if (!q.empty) uid = q.docs[0].id; }
    let u = null;
    if (uid) { const us = await getDoc(doc(db, 'users', uid)); if (us.exists()) u = us.data(); }
    render(sid, stu, uid, u);
  } catch (e) { console.warn('student-access:', e); }
});

function render(sid, stu, uid, u) {
  const anchor = document.querySelector('.stu-tabs-wrap'); if (!anchor) return;
  document.getElementById('accessPanel')?.remove();
  const hidden = Array.isArray(u?.hiddenSections) ? u.hiddenSections : [];
  const box = document.createElement('div');
  box.id = 'accessPanel';
  box.style.cssText = 'max-width:760px;margin:10px auto;padding:12px 16px;background:#fff;border:1.5px solid #c9a24b;border-radius:14px;direction:rtl;font-size:13px';
  box.innerHTML = `<div style="font-weight:700;margin-bottom:8px">⚙️ إعدادات الإدارة لهذه الطالبة</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      <label>نوع الحساب
        <select id="axRole" ${u ? '' : 'disabled'} style="padding:5px 8px;border-radius:8px;border:1px solid #d8d2c0;font-family:inherit">
          <option value="mateen" ${u?.role === 'mateen' ? 'selected' : ''}>بنات متين</option>
          <option value="student" ${u?.role === 'student' ? 'selected' : ''}>أصدقاء متين</option></select></label>
      <label>المستوى الحالي
        <select id="axLevel" style="padding:5px 8px;border-radius:8px;border:1px solid #d8d2c0;font-family:inherit">
          ${LEVELS.map(l => `<option value="${l.n}" ${studentLevel(stu) === l.n ? 'selected' : ''}>${l.name}</option>`).join('')}</select></label>
      <a href="levels-admin.html" style="color:#8a5e3c">صلاحيات المستويات والجداول ←</a>
      <a href="student-levels.html" style="color:#8a5e3c">مستوى السجلات ←</a>
      <a href="report.html?id=${encodeURIComponent(sid)}" target="_blank" style="color:#8a5e3c">📄 تقرير الطالبة (PDF) ←</a>
    </div>
    ${u ? `<div style="margin-top:10px"><div style="font-weight:700;margin-bottom:4px">🚫 أقسام ممنوعة على هذا الحساب (علّمي اللي تمنعيه):</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px 16px">${SECTIONS.map(([k, l]) => `<label style="cursor:pointer"><input type="checkbox" class="axSec" value="${k}" ${hidden.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <div style="color:#6b7280;margin-top:4px">المنع بيتطبّق بقواعد Firestore (بعد نشر القواعد الجديدة). المشرفات والمعلمات والإدارة مش بتتأثر.</div></div>`
      : '<div style="color:#b45309;margin-top:8px">لا يوجد حساب مرتبط بهذه الطالبة، فنوع الحساب والأقسام غير متاحين.</div>'}
    <div style="margin-top:10px"><button id="axSave" style="padding:7px 18px;border:0;border-radius:10px;background:#1a4a2e;color:#fff;cursor:pointer;font-family:inherit">حفظ</button> <span id="axMsg"></span></div>`;
  anchor.before(box);
  document.getElementById('axSave').onclick = async () => {
    const msg = document.getElementById('axMsg'); msg.textContent = '…';
    try {
      await updateDoc(doc(db, 'students', sid), { currentLevel: Number(document.getElementById('axLevel').value) });
      forgetStudentLevel(sid);
      if (u && uid) {
        await updateDoc(doc(db, 'users', uid), {
          role: document.getElementById('axRole').value,
          hiddenSections: [...document.querySelectorAll('.axSec:checked')].map(x => x.value)
        });
      }
      await logAdmin(db, auth, 'student-access', {
        student: sid, name: stu.name || '', level: Number(document.getElementById('axLevel').value),
        role: u ? document.getElementById('axRole').value : null,
        hidden: u ? [...document.querySelectorAll('.axSec:checked')].map(x => x.value) : null });
      msg.textContent = 'تم الحفظ ✅';
    } catch (e) { console.error(e); msg.textContent = 'فشل: ' + (e.code || e.message); }
  };
}
