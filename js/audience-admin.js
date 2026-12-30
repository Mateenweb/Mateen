// audience-admin.js — للأدمن: تجهيز محتوى (المواد العلمية / المكتبة المسطّحة / الواجبات) بحقل audience ثم تفعيل الحماية.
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
    const f = await getDoc(doc(db, 'settings', 'audienceContent'));
    enforced = f.exists() && f.data().enforced === true;
    render('');
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + e.message + '</div>'; }
});

function render(msg) {
  $app.innerHTML = `<div class="lv-card">
    <div class="lv-name">حالة الحماية: <b style="color:${enforced ? '#1a7a3c' : '#b45309'}">${enforced ? 'شغّالة' : 'مقفولة'}</b></div>
    <div class="lv-sub" style="margin:8px 0;line-height:1.9">
      بتغطي: <b>المواد العلمية</b> و<b>الإثراء والبودكاست</b> و<b>الواجبات والاختبارات</b>.<br>
      (رياض متين والدورات ومحتواها لها زرارها الخاص داخل صفحة المكتبة، والأخبار لسه على الصفحة فقط.)<br>
      قبل التفعيل: انشري القواعد الجديدة من Firebase Console (ملف rules-audience-all.txt).<br>
      "التجهيز" بيحط <b>للكل</b> على كل المحتوى القديم، والواجب بيورّث جمهور محاضرته. اللي عليه جمهور بالفعل ما بيتغيرش.
    </div>
    <button class="lv-btn" id="go" style="background:${enforced ? '#c0392b' : '#2e7d4f'}">${enforced ? 'إيقاف الحماية' : 'تجهيز وتفعيل الحماية'}</button>
    <div class="lv-sub" id="msg" style="margin-top:8px">${msg}</div></div>`;
  document.getElementById('go').onclick = enforced ? disable : enable;
}

async function commitAll(items) {
  for (let i = 0; i < items.length; i += 400) {
    const b = writeBatch(db);
    items.slice(i, i + 400).forEach(x => b.update(x.ref, { audience: x.a }));
    await b.commit();
  }
}

async function enable() {
  if (!confirm('هيتم تجهيز المحتوى القديم (للكل) ثم تفعيل الحماية. تأكدي إنك نشرتي القواعد الجديدة الأول. متابعة؟')) return;
  const btn = document.getElementById('go'), msg = document.getElementById('msg');
  btn.disabled = true; msg.textContent = 'جارٍ التجهيز…';
  try {
    const mats = await getDocs(collection(db, 'materials'));
    const matAud = {}, todoM = [];
    mats.docs.forEach(d => { const a = d.data().audience; matAud[d.id] = a || 'all'; if (!a) todoM.push({ ref: d.ref, a: 'all' }); });
    await commitAll(todoM);
    const items = await getDocs(collection(db, 'libraryItems'));
    const todoI = []; items.docs.forEach(d => { if (!d.data().audience) todoI.push({ ref: d.ref, a: 'all' }); });
    await commitAll(todoI);
    const asg = await getDocs(collection(db, 'assignments'));
    const todoA = []; asg.docs.forEach(d => { const x = d.data(); if (!x.audience) todoA.push({ ref: d.ref, a: matAud[x.materialId] || 'all' }); });
    await commitAll(todoA);
    await setDoc(doc(db, 'settings', 'audienceContent'), { enforced: true, updatedAt: Date.now() }, { merge: true });
    enforced = true;
    await logAdmin(db, auth, 'audience-content-on', { materials: todoM.length, items: todoI.length, assignments: todoA.length });
    render(`تم ✅ جُهّز: ${todoM.length} مادة، ${todoI.length} عنصر مكتبة، ${todoA.length} واجب`);
  } catch (e) { console.error(e); msg.textContent = 'فشل: ' + (e.code || e.message); btn.disabled = false; }
}
async function disable() {
  if (!confirm('إيقاف الحماية؟')) return;
  try { await setDoc(doc(db, 'settings', 'audienceContent'), { enforced: false, updatedAt: Date.now() }, { merge: true }); enforced = false; await logAdmin(db, auth, 'audience-content-off', {}); render('اتوقفت'); }
  catch (e) { document.getElementById('msg').textContent = 'فشل: ' + (e.code || e.message); }
}
