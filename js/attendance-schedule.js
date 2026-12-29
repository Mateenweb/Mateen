// ===========================
//  Attendance schedule (which subjects belong to which weekday) + session saving
//  Stored in Firestore: attendanceConfig/weekly = { days: { 'الأحد': ['الفقه', ...] }, updatedAt, updatedBy }
//  Read: any active account. Write: admin only (see firestore.rules).
// ===========================
import { resolveLevel } from './student-level.js';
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
 * - lateMinutes  = general lateness of the day (not tied to a subject)
 * - subjectLate  = { subject: minutes } lateness of one specific subject; 0 clears that subject's lateness
 * session.lateMinutes always stays the TOTAL (general + every subject), so every existing total,
 * export and grade formula keeps working unchanged.
 * If that student already has a session on the same date, the new data is merged into it
 * (so several people can record the same day safely). Otherwise a new session is added.
 */
export async function saveAttendanceSession(db, sid, { day, date, subjects, lateMinutes, subjectLate }) {
  const col = collection(db, 'students', sid, 'sessions');
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const sl = {};                                              // entries typed now (0 allowed = clear)
  Object.entries(subjectLate || {}).forEach(([k, v]) => { const n = Math.round(Number(v)); if (isFinite(n) && n >= 0) sl[k] = n; });
  const general = Math.max(0, Number(lateMinutes) || 0);
  const existing = await getDocs(query(col, where('date', '==', date)));
  if (!existing.empty) {
    const ms = v => (typeof v === 'number' ? v : (v?.toMillis?.() ?? 0));   // createdAt قديم = Timestamp، وجديد = رقم
    const first = existing.docs.slice().sort((a, b) => ms(a.data().createdAt) - ms(b.data().createdAt))[0];
    const d = first.data();
    const oldSL = {};
    Object.entries(d.subjectLate || {}).forEach(([k, v]) => { const n = Number(v); if (n > 0) oldSL[k] = n; });
    const oldGeneral = Math.max(0, (Number(d.lateMinutes) || 0) - sum(oldSL));
    const merged = { ...oldSL, ...sl };
    Object.keys(merged).forEach(k => { if (!(merged[k] > 0)) delete merged[k]; });
    const patch = { day, date, subjects };
    const touchesLate = general > 0 || Object.keys(sl).length > 0;
    if (touchesLate) patch.lateMinutes = (general > 0 ? general : oldGeneral) + sum(merged);
    if (Object.keys(sl).length) patch.subjectLate = merged;
    await setDoc(first.ref, patch, { merge: true });
    // setDoc(merge) only adds map keys, it can't remove one: if a subject's lateness was cleared (0), rewrite that field
    if (Object.keys(sl).some(k => !(sl[k] > 0)) || Object.keys(oldSL).some(k => !(k in merged))) {
      await setDoc(first.ref, { subjectLate: merged }, { mergeFields: ['subjectLate'] });
    }
    return 'merged';
  }
  const fresh = {};
  Object.entries(sl).forEach(([k, v]) => { if (v > 0) fresh[k] = v; });
  await addDoc(col, { day, date, subjects, lateMinutes: general + sum(fresh), ...(Object.keys(fresh).length ? { subjectLate: fresh } : {}), level: await resolveLevel(db, sid), createdAt: Date.now() });
  return 'added';
}
