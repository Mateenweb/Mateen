// ===========================
//  Attendance schedule (which subjects belong to which weekday) + session saving
//  Stored in Firestore: attendanceConfig/weekly = { days: { 'الأحد': ['الفقه', ...] }, updatedAt, updatedBy }
//  Read: any active account. Write: admin only (see firestore.rules).
// ===========================
import { doc, getDoc, setDoc, addDoc, getDocs, collection, query, where, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

export const WEEK_DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

export const DEFAULT_DAY_SUBJECTS = {
  'الأحد':    ['الفقه', 'التفسير', 'مقرأة متين'],
  'الاثنين':  ['التفسير', 'الفقه', 'مقرأة متين'],
  'الثلاثاء': ['العقيدة', 'الحديث', 'مقرأة متين'],
  'الأربعاء': ['الفقه', 'الحديث', 'مقرأة متين'],
  'الخميس':   ['التفسير', 'العقيدة', 'مقرأة متين'],
};

/** Returns the saved schedule object, or null (no config yet / not readable) */
export async function loadAttendanceSchedule(db) {
  try {
    const snap = await getDoc(doc(db, 'attendanceConfig', 'weekly'));
    if (!snap.exists()) return null;
    const raw = snap.data()?.days;
    if (!raw || typeof raw !== 'object') return null;
    const days = {};
    WEEK_DAYS.forEach(d => {
      if (Array.isArray(raw[d])) {
        const list = raw[d].filter(s => typeof s === 'string' && s.trim());
        if (list.length) days[d] = list;
      }
    });
    return days;
  } catch (e) {
    console.warn('loadAttendanceSchedule:', e?.code || e);
    return null;
  }
}

/** days = { 'الأحد': ['الفقه', ...] } — days without subjects are simply left out */
export async function saveAttendanceSchedule(db, days, uid) {
  const clean = {};
  WEEK_DAYS.forEach(d => {
    const list = Array.isArray(days[d]) ? days[d].filter(s => typeof s === 'string' && s.trim()) : [];
    if (list.length) clean[d] = list;
  });
  await setDoc(doc(db, 'attendanceConfig', 'weekly'), {
    days: clean, updatedAt: serverTimestamp(), updatedBy: uid || null
  });
  return clean;
}

/** Overwrite `target` (an existing object) with `days`, keeping the same object reference */
export function applyScheduleTo(target, days) {
  Object.keys(target).forEach(k => delete target[k]);
  Object.keys(days).forEach(k => { target[k] = days[k]; });
  return target;
}

/**
 * Save one attendance record for one student.
 * If that student already has a session on the same date, the new subject statuses are
 * merged into it (so two people recording the same day never create duplicates).
 * Otherwise a new session is added (same shape the rest of the site already reads).
 */
export async function saveAttendanceSession(db, sid, { day, date, subjects, lateMinutes }) {
  const col = collection(db, 'students', sid, 'sessions');
  const existing = await getDocs(query(col, where('date', '==', date)));
  if (!existing.empty) {
    const ms = v => (typeof v === 'number' ? v : (v?.toMillis?.() ?? 0));   // createdAt قديم = Timestamp، وجديد = رقم
    const first = existing.docs.slice().sort((a, b) => ms(a.data().createdAt) - ms(b.data().createdAt))[0];
    const patch = { day, date, subjects };
    if (lateMinutes > 0) patch.lateMinutes = lateMinutes;
    await setDoc(first.ref, patch, { merge: true });
    return 'merged';
  }
  await addDoc(col, { day, date, subjects, lateMinutes: lateMinutes || 0, createdAt: Date.now() });
  return 'added';
}
