// ===========================
//  Penalty rules storage: attendanceConfig/penaltyRules = { rules: [...], updatedAt, updatedBy }
//  Read: any active account (student pages need it to show their total).  Write: admin only.
// ===========================
import { doc, getDoc, setDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

let _cache = null, _cacheAt = 0;
const TTL_MS = 30000;

function clean(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(r => r && typeof r.from === 'string' && typeof r.to === 'string')
    .map(r => ({
      id: String(r.id || ''), from: r.from, to: r.to,
      latePerHour: Number(r.latePerHour) || 0, absencePer: Number(r.absencePer) || 0,
      lateAbsentAfter: Number(r.lateAbsentAfter) || 0,
      freeExcuses: (r.freeExcuses === undefined || r.freeExcuses === null || r.freeExcuses === '' || !isFinite(Number(r.freeExcuses))) ? 3 : Math.max(0, Math.floor(Number(r.freeExcuses))),
      excusedPer: (r.excusedPer === undefined || r.excusedPer === null || r.excusedPer === '' || !isFinite(Number(r.excusedPer))) ? null : Number(r.excusedPer),
      studentIds: Array.isArray(r.studentIds) && r.studentIds.length ? r.studentIds.map(String) : null,
      createdAt: Number(r.createdAt) || 0, createdBy: r.createdBy || null,
    }))
    .sort((a, b) => a.createdAt - b.createdAt);        // newest last -> newest wins
}

/** Always returns an array. If the document is missing or unreadable -> [] (original behaviour). */
export async function loadPenaltyRules(db, { force = false } = {}) {
  if (!force && _cache && Date.now() - _cacheAt < TTL_MS) return _cache;
  try {
    const snap = await getDoc(doc(db, 'attendanceConfig', 'penaltyRules'));
    _cache = snap.exists() ? clean(snap.data()?.rules) : [];
  } catch (e) {
    console.warn('loadPenaltyRules:', e?.code || e);
    _cache = [];
  }
  _cacheAt = Date.now();
  return _cache;
}

/** Replace the whole list (admin only; the Firestore rules enforce it) */
export async function savePenaltyRules(db, rules, uid) {
  const list = clean(rules);
  await setDoc(doc(db, 'attendanceConfig', 'penaltyRules'), {
    rules: list, updatedAt: serverTimestamp(), updatedBy: uid || null,
  });
  _cache = list; _cacheAt = Date.now();
  return list;
}
