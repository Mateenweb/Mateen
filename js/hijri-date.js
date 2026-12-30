// ===========================
//  Hijri <-> Gregorian helpers (Umm al-Qura via Intl)
//  Pure functions, no DOM and no Firebase.
// ===========================

export const HIJRI_MONTHS = [
  'محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'
];

const GREG_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

const HIJRI_FMT = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC'
});

const pad = n => String(n).padStart(2, '0');

/** "YYYY-MM-DD" -> { y, m, d } in the Hijri calendar (or null if invalid) */
export function isoToHijri(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return null;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(dt)) return null;
  const parts = HIJRI_FMT.formatToParts(dt);
  const get = t => parseInt(parts.find(p => p.type === t)?.value, 10);
  const y = get('year'), mo = get('month'), d = get('day');
  return (y && mo && d) ? { y, m: mo, d } : null;
}

/** Hijri (y, m, d) -> "YYYY-MM-DD", or null if that Hijri date does not exist */
export function hijriToIso(hy, hm, hd) {
  hy = parseInt(hy, 10); hm = parseInt(hm, 10); hd = parseInt(hd, 10);
  if (!hy || !hm || !hd || hm < 1 || hm > 12 || hd < 1 || hd > 30) return null;

  // Tabular estimate first, then fix it by checking the real Umm al-Qura calendar.
  const jdn = Math.floor((11 * hy + 3) / 30) + 354 * hy + 30 * hm
            - Math.floor((hm - 1) / 2) + hd + 1948440 - 385;
  const estimate = Date.UTC(1970, 0, 1) + (jdn - 2440588) * 86400000;

  for (let off = -4; off <= 4; off++) {
    const dt = new Date(estimate + off * 86400000);
    const iso = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    const h = isoToHijri(iso);
    if (h && h.y === hy && h.m === hm && h.d === hd) return iso;
  }
  return null;
}

/** Current Hijri year (used to build the year dropdown) */
export function currentHijriYear() {
  const now = new Date();
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return isoToHijri(iso)?.y || 1447;
}

/** "14 رجب 1448 هـ" */
export function formatHijri(iso) {
  const h = isoToHijri(iso);
  return h ? `${h.d} ${HIJRI_MONTHS[h.m - 1]} ${h.y} هـ` : '';
}

/** "4 ديسمبر 2026 م" */
export function formatGregorian(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${+m[3]} ${GREG_MONTHS[+m[2] - 1]} ${m[1]} م` : '';
}
