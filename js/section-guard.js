// section-guard.js — لو الإدارة منعت قسم عن حساب (users.hiddenSections) يظهر "غير متاح لحسابك".
// الحماية الحقيقية في قواعد Firestore؛ ده بس عشان الصفحة ما تظهرش فاضية/بأخطاء.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const PAGE_SECTION = { 'library.html': 'library', 'news.html': 'news', 'courses.html': 'materials', 'track.html': 'track' };
const TAB_SECTION  = { courses: 'libCourses', rawdat: 'rawdat', enrichment: 'libExtra', podcast: 'libExtra' };
const STAFF = ['admin', 'supervisor', 'support', 'teacher'];

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
onAuthStateChanged(getAuth(app), async user => {
  if (!user) return;
  try {
    const s = await getDoc(doc(getFirestore(app), 'users', user.uid));
    if (!s.exists()) return;
    const d = s.data(), hidden = Array.isArray(d.hiddenSections) ? d.hiddenSections : [];
    if (!hidden.length || STAFF.includes(d.role)) return;
    const page = location.pathname.split('/').pop();
    // تابات المكتبة الممنوعة
    document.querySelectorAll('.lib-tab').forEach(b => {
      const m = (b.getAttribute('onclick') || '').match(/showSection\('([^']+)'/);
      if (m && TAB_SECTION[m[1]] && hidden.includes(TAB_SECTION[m[1]])) b.style.display = 'none';
    });
    const sec = PAGE_SECTION[page];
    if (sec && hidden.includes(sec)) {
      document.body.innerHTML = '<div style="max-width:420px;margin:18vh auto;padding:24px;text-align:center;font-family:inherit;direction:rtl;border:1px solid #e6e0d0;border-radius:16px;background:#fff">' +
        '<div style="font-size:40px">🔒</div><h3>هذا القسم غير متاح لحسابك</h3>' +
        '<p style="color:#6b7280">لو تظنين ده بالخطأ تواصلي مع الإدارة.</p><a href="home.html">العودة للرئيسية</a></div>';
    }
  } catch (e) { /* لا شيء: الصفحة تكمل عادي */ }
});
