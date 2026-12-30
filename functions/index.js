// =========================================================
//  Firebase Cloud Functions — Mateen
// =========================================================
const { onDocumentCreated, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { initializeApp }  = require("firebase-admin/app");
const { getFirestore }   = require("firebase-admin/firestore");
const { getMessaging }   = require("firebase-admin/messaging");
const { getAuth }        = require("firebase-admin/auth");

initializeApp();
const db = getFirestore();

// =========================================================
//  1. deleteUserFromAuth
//  Firestore trigger: لما يتمسح users/{uid} يتمسح من Auth تلقائياً
// =========================================================
exports.deleteUserFromAuth = onDocumentDeleted("users/{uid}", async (event) => {
  const uid = event.params.uid;
  try {
    await getAuth().deleteUser(uid);
    console.log(`✅ حُذف ${uid} من Auth`);
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      console.log(`ℹ️ ${uid} مش موجود في Auth`);
    } else {
      console.error(`❌ خطأ في حذف ${uid}:`, e.message);
    }
  }
});

// =========================================================
//  2. sendMessageNotification
//  بيبعت إشعار FCM لما تيجي رسالة جديدة
// =========================================================
exports.sendMessageNotification = onDocumentCreated(
  "conversations/{convId}/messages/{msgId}",
  async (event) => {
    const msg    = event.data.data();
    const convId = event.params.convId;

    const convSnap = await db.doc(`conversations/${convId}`).get();
    if (!convSnap.exists) return;

    const participants = convSnap.data().participants || [];
    const senderId     = msg.senderId;
    const senderName   = msg.senderName || "متين";
    const text         = msg.text || "رسالة جديدة";
    const recipients   = participants.filter(uid => uid !== senderId);

    for (const uid of recipients) {
      const userSnap = await db.doc(`users/${uid}`).get();
      if (!userSnap.exists) continue;

      const tokens    = userSnap.data().fcmTokens || {};
      const tokenList = Object.keys(tokens);
      if (!tokenList.length) continue;

      const messages = tokenList.map(token => ({
        token,
        notification: {
          title: `💬 ${senderName}`,
          body:  text.length > 80 ? text.slice(0, 80) + "…" : text,
        },
        android: { notification: { sound: "default", priority: "high" } },
        apns:    { payload: { aps: { sound: "default" } } },
        webpush: {
          notification: {
            icon:     "https://mateenweb.github.io/Mateen/logo.png",
            badge:    "https://mateenweb.github.io/Mateen/favicon.ico",
            dir:      "rtl",
            lang:     "ar",
            tag:      "mateen-msg",
            renotify: true,
          },
          fcmOptions: { link: "https://mateenweb.github.io/Mateen/html/messages.html" },
        },
        data: { convId, senderId, url: "/html/messages.html" },
      }));

      const results = await getMessaging().sendEach(messages);

      // امسح التوكنات المنتهية
      const invalidTokens = [];
      results.responses.forEach((r, i) => {
        if (!r.success && (
          r.error?.code === "messaging/registration-token-not-registered" ||
          r.error?.code === "messaging/invalid-registration-token"
        )) invalidTokens.push(tokenList[i]);
      });

      if (invalidTokens.length) {
        const { FieldValue } = require("firebase-admin/firestore");
        const updates = {};
        invalidTokens.forEach(t => updates[`fcmTokens.${t}`] = FieldValue.delete());
        await db.doc(`users/${uid}`).update(updates);
      }
    }
  }
);
// =========================================================
//  3. sendNewsNotification
//  لما خبر جديد يتضاف في news/{id}: بيبعت إشعار FCM للحسابات المناسبة فقط
//  - الحساب لازم يكون مفعّل (status active) وعنده توكن إشعارات
//  - لو الخبر محدد لأدوار (targetRoles) بيوصل للأدوار دي بس (أصدقاء متين = student، بنات متين = mateen)
//  - الحساب اللي الإدارة مانعة عنه قسم الأخبار (hiddenSections) مش بيوصله
// =========================================================
exports.sendNewsNotification = onDocumentCreated("news/{newsId}", async (event) => {
  const n = event.data && event.data.data();
  if (!n) return;

  const roles = Array.isArray(n.targetRoles) ? n.targetRoles : [];
  const STAFF = ["admin", "supervisor", "support", "teacher"];
  const title = `📢 ${n.title || "خبر جديد"}`;
  const bodyText = (n.body || "").toString();
  const body = bodyText.length > 100 ? bodyText.slice(0, 100) + "…" : bodyText;

  const usersSnap = await db.collection("users").get();
  const targets = []; // { uid, token }
  usersSnap.forEach(doc => {
    const u = doc.data();
    if ((u.status || "active") !== "active") return;
    const role = u.role || "student";
    if (roles.length && !roles.includes(role)) return;
    if (!STAFF.includes(role) && Array.isArray(u.hiddenSections) && u.hiddenSections.includes("news")) return;
    Object.keys(u.fcmTokens || {}).forEach(token => targets.push({ uid: doc.id, token }));
  });
  if (!targets.length) { console.log("sendNewsNotification: no recipients"); return; }

  const invalid = {}; // uid -> [tokens]
  for (let i = 0; i < targets.length; i += 500) {
    const chunk = targets.slice(i, i + 500);
    const res = await getMessaging().sendEach(chunk.map(t => ({
      token: t.token,
      notification: { title, body },
      android: { notification: { sound: "default", priority: "high" } },
      apns:    { payload: { aps: { sound: "default" } } },
      webpush: { notification: { dir: "rtl", lang: "ar", tag: "mateen-news" } },
      data: { url: "html/news.html", type: "news" },
    })));
    res.responses.forEach((r, k) => {
      const code = r.error && r.error.code;
      if (!r.success && (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token")) {
        (invalid[chunk[k].uid] = invalid[chunk[k].uid] || []).push(chunk[k].token);
      }
    });
  }

  // امسح التوكنات المنتهية
  const { FieldValue } = require("firebase-admin/firestore");
  for (const uid of Object.keys(invalid)) {
    const updates = {};
    invalid[uid].forEach(tk => { updates[`fcmTokens.${tk}`] = FieldValue.delete(); });
    await db.doc(`users/${uid}`).update(updates).catch(() => {});
  }
  console.log(`sendNewsNotification: sent to ${targets.length} device(s)`);
});

// trigger deploy Sat Jun 20 11:31:31 UTC 2026
