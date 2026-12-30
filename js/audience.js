// audience.js — سياق "جمهور المحتوى" (أصدقاء متين / بنات متين) للقراءة بالقواعد.
// لما الإدارة تفعّل الحماية (settings/audienceContent.enforced) الطالبة لازم تطلب بس المحتوى المسموح لها
// (where audience in [...]) وإلا قواعد Firestore ترفض الاستعلام. الطاقم (أدمن/مشرفة/معلمة/دعم) بدون فلتر.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc, where } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

export const AUDIENCES = { all: 'للكل', friends: 'أصدقاء متين فقط', girls: 'بنات متين فقط' };
export const audienceOptionsHTML = sel => Object.entries(AUDIENCES).map(([k, v]) => `<option value="${k}"${(sel || 'all') === k ? ' selected' : ''}>${v}</option>`).join('');

let _ctx = null;
export function getAudienceCtx() {
  if (_ctx) return _ctx;
  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app), db = getFirestore(app);
  _ctx = new Promise(resolve => {
    const off = onAuthStateChanged(auth, async user => {
      off();
      let role = null, enforced = false;
      if (user) {
        try { const u = await getDoc(doc(db, 'users', user.uid)); role = u.exists() ? (u.data().role || null) : null; } catch (e) { /* يتجاهل */ }
        try { const f = await getDoc(doc(db, 'settings', 'audienceContent')); enforced = f.exists() && f.data().enforced === true; } catch (e) { /* يتجاهل */ }
      }
      const allowed = role === 'student' ? ['all', 'friends'] : role === 'mateen' ? ['all', 'girls'] : null;
      resolve({ role, enforced, allowed });
    });
  });
  return _ctx;
}
export const audConstraint = ctx => (ctx && ctx.enforced && ctx.allowed) ? where('audience', 'in', ctx.allowed) : null;
export function resetAudienceCtx() { _ctx = null; }
