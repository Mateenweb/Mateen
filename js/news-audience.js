// news-audience.js — حماية الأخبار بالقواعد (visibility + targetRoles). مقفولة افتراضيًا (settings/audienceNews).
// roleKeys: نسخة من targetRoles للاستعلام؛ فاضي = ['all'].
import { getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getDoc, doc, collection, query, where } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

export const roleKeysOf = roles => (Array.isArray(roles) && roles.length) ? roles : ['all'];
const STAFF = ['admin', 'supervisor', 'support', 'teacher'];

let _flag = null;
export function newsEnforced(db) {
  if (!_flag) _flag = getDoc(doc(db, 'settings', 'audienceNews')).then(s => s.exists() && s.data().enforced === true).catch(() => false);
  return _flag;
}
// publicOnly=true: الأخبار العامة للكل (الزائر والصفحة الرئيسية). false: حسب دور المستخدم الحقيقي.
export async function newsQuery(db, publicOnly) {
  const col = collection(db, 'news');
  if (!(await newsEnforced(db))) return col;
  if (publicOnly) return query(col, where('visibility', 'in', ['all', 'public']), where('roleKeys', 'array-contains', 'all'));
  const u = getAuth(getApps().length ? getApp() : undefined).currentUser;
  if (!u) return query(col, where('visibility', 'in', ['all', 'public']), where('roleKeys', 'array-contains', 'all'));
  let role = 'student';
  try { const s = await getDoc(doc(db, 'users', u.uid)); if (s.exists()) role = s.data().role || 'student'; } catch (e) {}
  if (STAFF.includes(role)) return col;
  return query(col, where('roleKeys', 'array-contains-any', ['all', role]));
}
export const sortNewsDocs = snap => [...snap.docs].sort((a, b) => ((b.data().createdAt?.seconds) || 0) - ((a.data().createdAt?.seconds) || 0));
