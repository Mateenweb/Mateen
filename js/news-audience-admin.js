// news-audience-admin.js — للأدمن: تجهيز الأخبار القديمة (visibility) ثم تفعيل حماية "أخبار المسجّلات فقط" من الزوّار.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, getDocs, doc, getDoc, setDoc, writeBatch } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { logAdmin } from "./admin-log.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('app');
let enforced = false;

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    const f = await getDoc(doc(db, 'settings', 'audienceNews'));
    enforced = f.exists() && f.data().enforced === true;
    render('');
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + e.message + '</div>'; }
});

function render(msg) {
  $app.innerHTML = `<div class="lv-card">
    <div class="lv-name">حماية أخبار المسجّلات: <b style="color:${enforced ? '#1a7a3c' : '#b45309'}">${enforced ? 'شغّالة' : 'مقفولة'}</b></div>
    <div class="lv-sub" style="margin:8px 0;line-height:1.9">
      الخبر اللي ظهوره "للمسجّلات فقط" (members) بيبقى مقروء بالقواعد للحسابات المفعّلة فقط، والزائر مش هيقدر يجيبه حتى لو فتح الكونسول.<br>
      وكمان الخبر المحدد لأدوار معينة (targetRoles) بيتقرأ للأدوار دي بس (والإدارة/المعلمات يشوفوا الكل).<br>
      قبل التفعيل: انشري القواعد الجديدة من Firebase Console (ملف rules-news.txt).<br>
      "التجهيز" بيحط ظهور <b>للكل</b> وحقل الأدوار على الأخبار القديمة (غير كده كانت هتختفي).
    </div>
    <button class="lv-btn" id="go" style="background:${enforced ? '#c0392b' : '#2e7d4f'}">${enforced ? 'إيقاف الحماية' : 'تجهيز وتفعيل الحماية'}</button>
    <div class="lv-sub" id="msg" style="margin-top:8px">${msg}</div></div>`;
  document.getElementById('go').onclick = enforced ? disable : enable;
}

async function enable() {
  const btn = document.getElementById('go'), msg = document.getElementById('msg');
  btn.disabled = true; msg.textContent = 'جارٍ التجهيز…';
  try {
    const snap = await getDocs(collection(db, 'news'));
    const todo = snap.docs.filter(d => !['all', 'public', 'members'].includes(d.data().visibility) || !Array.isArray(d.data().roleKeys));
    for (let i = 0; i < todo.length; i += 400) {
      const b = writeBatch(db);
      todo.slice(i, i + 400).forEach(d => { const x = d.data(); b.update(d.ref, { visibility: ['all','public','members'].includes(x.visibility) ? x.visibility : 'all', roleKeys: (Array.isArray(x.targetRoles) && x.targetRoles.length) ? x.targetRoles : ['all'] }); });
      await b.commit();
    }
    await setDoc(doc(db, 'settings', 'audienceNews'), { enforced: true }, { merge: true });
    await logAdmin(db, auth, 'news-audience-on', { stamped: todo.length });
    enforced = true; render('تم. جهّزنا ' + todo.length + ' خبر وتفعّلت الحماية.');
  } catch (e) { btn.disabled = false; msg.textContent = 'فشل: ' + (e.code || e.message); }
}
async function disable() {
  try {
    await setDoc(doc(db, 'settings', 'audienceNews'), { enforced: false }, { merge: true });
    await logAdmin(db, auth, 'news-audience-off', {});
    enforced = false; render('اتقفلت الحماية.');
  } catch (e) { document.getElementById('msg').textContent = 'فشل: ' + (e.code || e.message); }
}
