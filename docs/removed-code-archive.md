# أرشيف أجزاء كود من ملفات محذوفة

الملفات دي اتحذفت من المشروع لأنها غير مستخدمة (تنضيف ديسمبر 2026). الأجزاء التالية فقط كانت فيها فكرة مش موجودة في الملفات الشغالة، فاتحفظت هنا للرجوع لها. باقي محتوى الملفات المحذوفة موجود بالكامل في تاريخ Git.

الملف ده داخل `docs/` فمش بيتنشر على الموقع.

## 1) بطاقات سريعة لجدول المعلمة (من `js/teacher-schedule-shared.js`)

بتحسب عدد المواعيد وعدد الأيام وأقرب موعد. محتاجة عناصر في الصفحة بالمعرّفات: `qTotalSlots` و`qTotalDays` و`qNextDay` (مش موجودة حاليًا في أي صفحة)، ومتغيرات `scheduleSlots` و`DAYS_ORDER` ودالة `formatTime`.

```js
function updateQuickCards() {
  const totalEl = document.getElementById('qTotalSlots');
  const daysEl  = document.getElementById('qTotalDays');
  const nextEl  = document.getElementById('qNextDay');
  if (totalEl) totalEl.textContent = scheduleSlots.length;
  if (daysEl)  daysEl.textContent  = [...new Set(scheduleSlots.map(s => s.day))].length;

  // أقرب موعد
  if (nextEl) {
    const todayIdx = new Date().getDay();
    let nearest = null;
    let minDiff  = 8;
    scheduleSlots.forEach(s => {
      const idx = DAYS_ORDER.indexOf(s.day);
      let diff = (idx - todayIdx + 7) % 7;
      if (diff === 0) diff = 0; // نفس اليوم
      if (diff < minDiff) { minDiff = diff; nearest = s; }
    });
    nextEl.textContent = nearest ? `${nearest.day} ${formatTime(nearest.time)}` : '—';
  }
}
```

## 2) إشعار عند نشر خبر (من `js/admin-news.js`)

كانت بتكتب في مجموعة `notifications` على المستوى الأعلى، ومفيش قاعدة Firestore بتسمح بكده ولا حد بيقرأها. لو الفكرة اتحبّت، الأفضل Cloud Function بتبعت FCM وتحترم `targetRoles` وجمهور الخبر.

```js
async function sendNewsNotification(title, body) {
  try {
    // خزّن الNotification في notifications collection
    // كل مستخدم يشوفه When يفتح الموقع
    await addDoc(collection(db, 'notifications'), {
      type:      'news',
      title:     `📢 ${title}`,
      body:      body.slice(0, 80),
      url:       '/Mateen/html/news.html',
      createdAt: serverTimestamp(),
      readBy:    [],
    });
  } catch(e) {
    console.warn('notification error:', e.message);
  }
}
```

## 3) حذف حساب Auth بدالة callable (من `js/functions-index.js`)

اتستبدلت بـ trigger اسمه `deleteUserFromAuth` في `functions/index.js`. `js/delete-account.js` لسه بينادي `deleteAuthUser` (مش منشورة) فبتسجّل تحذير في الـ Console عند حذف حساب، والحذف نفسه شغّال.

```js
exports.deleteAuthUser = onCall(async (request) => {
  // 1. لازم يكون User مسجل دخول
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "يجب تسجيل الدخول أولاً");
  }

  // 2. تحقق إن صاحب Request admin فعلاً (من Firestore)
  const callerSnap = await db.doc(`users/${request.auth.uid}`).get();
  const callerRole = callerSnap.exists ? callerSnap.data().role : null;
  if (callerRole !== "admin" && callerRole !== "supervisor") {
    throw new HttpsError("permission-denied", "غير مصرح لكِ بحذف الحسابات");
  }

  // 3. تحقق من وجود uid المراد Deleteه
  const targetUid = request.data && request.data.uid;
  if (!targetUid || typeof targetUid !== "string") {
    throw new HttpsError("invalid-argument", "uid المستخدمة المطلوب حذفها غير موجود");
  }

  // 4. امنعي Delete Admin لsame style بالغلط
  if (targetUid === request.auth.uid) {
    throw new HttpsError("failed-precondition", "لا يمكنك حذف حسابك الخاص من هنا");
  }

  // 5. الDelete الفعلي من Firebase Authentication
  try {
    await getAuth().deleteUser(targetUid);
    return { success: true };
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      // الحساب أصلاً not/don't موجود في Auth (محذوف قبل Like this) — this not/don't Error
      return { success: true, note: "already-deleted" };
    }
    throw new HttpsError("internal", e.message);
  }
});
```
