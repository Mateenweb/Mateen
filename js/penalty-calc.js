// ===========================
//  Late / absence deduction rules — pure calculation (no DOM, no Firebase)
//
//  A rule = { id, from:'YYYY-MM-DD', to:'YYYY-MM-DD', latePerHour:number, absencePer:number,
//             lateAbsentAfter:number (minutes, 0 = off), freeExcuses:number (default 3),
//             excusedPer:number|null (grades per excuse beyond the free ones; null = same as absencePer),
//             studentIds: string[] | null (null/empty = everyone), createdAt:number }
//
//  Excused subjects follow the attendance-percentage rule already used by the site: a student's first
//  N excused subjects (counted over all her sessions, in date order, across every subject; N = the rule's
//  freeExcuses, 3 by default) are free; the next ones are charged when they fall inside a rule's period.
//
//  lateAbsentAfter: inside the rule's period, a subject the student arrived to this many minutes late
//  (or more) counts as an absence instead of a late arrival. It needs the per-subject lateness that is
//  recorded in session.subjectLate = { subject: minutes }; session-level lateness is never converted.
//
//  A session is charged by the LAST rule (newest) whose period contains the session date
//  and whose student scope includes the student. A session that no rule covers keeps the
//  original behaviour exactly: 0.2 grade per late hour and no absence deduction.
//  => with no rules saved, every total is identical to what the site computed before.
// ===========================

export const LEGACY_LATE_PER_MINUTE = 0.2 / 60;
// نفس قاعدة نسبة الحضور القديمة: أول 3 اعتذارات (إجمالي على كل المواد) مجانية، من الرابع فما فوق = غياب
export const FREE_EXCUSES = 3;

const blank = v => v === undefined || v === null || v === '' || !isFinite(Number(v));
/** عدد الاعتذارات المجانية في القاعدة (الافتراضي 3 زي نسبة الحضور) */
export function freeFor(r) { return blank(r?.freeExcuses) ? FREE_EXCUSES : Math.max(0, Math.floor(Number(r.freeExcuses))); }
/** خصم كل اعتذار زائد: لو متحددش بيبقى نفس خصم الغياب */
export function excusedRate(r) { return blank(r?.excusedPer) ? (Number(r?.absencePer) || 0) : Number(r.excusedPer); }

/** The rule that applies to this student on this date, or null (= original behaviour) */
export function ruleFor(rules, sid, date) {
  if (!date || !Array.isArray(rules)) return null;
  let found = null;
  for (const r of rules) {
    if (!r || !r.from || !r.to) continue;
    if (date < r.from || date > r.to) continue;
    if (Array.isArray(r.studentIds) && r.studentIds.length && !r.studentIds.includes(sid)) continue;
    found = r;                       // later rules in the list win over earlier ones
  }
  return found;
}

/** Number of subjects marked 'absent' in a session (excused is NOT counted) */
export function absentCount(session) {
  return Object.values(session?.subjects || {}).filter(v => v === 'absent').length;
}

/**
 * Total deduction for one student over a list of sessions.
 * Returns { late, absence, total, lateMinutes, absences, lateAbsences, excusedBeyond, ruled } where `ruled` is the number of
 * sessions that were charged by a rule (0 means everything used the original behaviour).
 */
export function totalDeduction(sessions, sid, rules, opts) {
  // opts.range = { from, to }: only sessions inside it are charged/counted, but the free-excuse counter
  // still runs over ALL the sessions given (so pass every session up to range.to).
  const range = opts?.range;
  const sorted = [...(sessions || [])].sort((a, b) => (a?.date || '').localeCompare(b?.date || ''));
  let excusedSeen = 0;
  let legacyMinutes = 0;             // summed first, then multiplied once -> bit-for-bit the old result
  let ruledLate = 0, absence = 0, lateMinutes = 0, absences = 0, ruled = 0, lateAbsences = 0, excusedBeyond = 0;
  for (const se of sorted) {
    const r = ruleFor(rules, sid, se?.date);
    const free = r ? freeFor(r) : FREE_EXCUSES;
    let beyond = 0;                  // excused subjects of this session after the free ones
    for (const v of Object.values(se?.subjects || {})) if (v === 'excused' && ++excusedSeen > free) beyond++;
    if (range && (se?.date < range.from || se?.date > range.to)) continue;
    excusedBeyond += beyond;
    const min = Number(se?.lateMinutes || 0);
    lateMinutes += min;
    const abs = absentCount(se);
    absences += abs;
    if (r) {
      ruled++;
      let chargedMin = min, convertedHere = 0;
      const T = Number(r.lateAbsentAfter) || 0;
      if (T > 0 && se?.subjectLate) {
        for (const [subj, m] of Object.entries(se.subjectLate)) {
          const mm = Number(m) || 0, st = se.subjects?.[subj];
          if (mm >= T && st !== 'absent' && st !== 'excused') { convertedHere++; chargedMin -= mm; }
        }
        chargedMin = Math.max(0, chargedMin);
      }
      lateAbsences += convertedHere;
      ruledLate += chargedMin * (Number(r.latePerHour) || 0) / 60;
      absence   += (abs + convertedHere) * (Number(r.absencePer) || 0) + beyond * excusedRate(r);
    } else {
      legacyMinutes += min;
    }
  }
  const late = legacyMinutes * LEGACY_LATE_PER_MINUTE + ruledLate;
  return { late, absence, total: late + absence, lateMinutes, absences, lateAbsences, excusedBeyond, ruled };
}

/** Basic validation for a rule being created. Returns an Arabic error message or '' */
export function validateRule(r) {
  if (!r.from || !r.to) return 'حددي تاريخ البداية والنهاية';
  if (r.from > r.to) return 'تاريخ البداية لازم يكون قبل تاريخ النهاية أو نفسه';
  for (const [k, label] of [['latePerHour', 'خصم التأخير'], ['absencePer', 'خصم الغياب']]) {
    const v = Number(r[k]);
    if (r[k] === '' || r[k] === null || r[k] === undefined || !isFinite(v)) return `اكتبي رقم صحيح في ${label}`;
    if (v < 0) return `${label} لا يمكن أن يكون سالباً`;
    if (v > 100) return `${label} كبير جداً (الحد الأقصى 100)`;
  }
  if (r.lateAbsentAfter !== undefined && r.lateAbsentAfter !== '' && r.lateAbsentAfter !== null) {
    const v = Number(r.lateAbsentAfter);
    if (!isFinite(v) || v < 0) return 'حد التأخير لازم يكون رقم صحيح (أو 0 لعدم التفعيل)';
    if (v > 600) return 'حد التأخير كبير جداً (الحد الأقصى 600 دقيقة)';
  }
  if (!blank(r.freeExcuses)) {
    const v = Number(r.freeExcuses);
    if (v < 0 || v > 50 || Math.floor(v) !== v) return 'عدد الاعتذارات المجانية لازم يكون رقم صحيح من 0 إلى 50';
  }
  if (!blank(r.excusedPer)) {
    const v = Number(r.excusedPer);
    if (v < 0) return 'خصم الاعتذار الزائد لا يمكن أن يكون سالباً';
    if (v > 100) return 'خصم الاعتذار الزائد كبير جداً (الحد الأقصى 100)';
  }
  if (Array.isArray(r.studentIds) && r.studentIds.length === 0 && r.scope === 'selected') return 'اختاري طالبة واحدة على الأقل';
  return '';
}
