// admin-log.js — سجل تغييرات الإدارة (adminLog): مين غيّر إيه ومتى. ما بيوقفش العملية لو فشل.
import { collection, addDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
export async function logAdmin(db, auth, action, details = {}) {
  try {
    await addDoc(collection(db, 'adminLog'), {
      action, details, by: auth.currentUser?.email || null, uid: auth.currentUser?.uid || null, at: Date.now()
    });
  } catch (e) { console.warn('adminLog:', e.code || e.message); }
}
