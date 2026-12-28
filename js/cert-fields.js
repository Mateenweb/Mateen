// ===========================
//  شهادة متعددة الخانات — كتالوج الخانات وحساب قيمة كل خانة
//  القيم بتتحسب بنفس دوال جدول الدرجات في الإحصائيات (grades-calc.js)، فتطلع مطابقة له بالظبط.
//  Pure: no DOM, no Firebase.
// ===========================
import {
  SUBJECTS, fmtNum, gradesTableRow, getSubjectScore, getSubjectMaxPossible, getSubjectPct,
  getSubjectAttPct, getAttPct, getTotalLateMinutes, normalizeSubjectName,
} from './grades-calc.js';

export const MAX_FIELDS = 40;
export const EMPTY = '—';

// ── التقريب (بيتطبق على الأرقام بس: الاسم والتاريخ والنص الثابت ما بيتقرّبوش) ──
export const ROUND_MODES = [
  { value: 'none',    label: 'بدون تقريب (زي جدول الدرجات)' },
  { value: 'nearest', label: 'لأقرب رقم صحيح (4.5 ← 5)' },
  { value: 'up',      label: 'لأعلى دايماً (4.1 ← 5)' },
  { value: 'down',    label: 'لأسفل دايماً (4.9 ← 4)' },
  { value: 'half',    label: 'لأقرب نص درجة (4.3 ← 4.5)' },
  { value: 'dec1',    label: 'لأقرب رقم عشري واحد (4.26 ← 4.3)' },
  { value: 'dec2',    label: 'لأقرب رقمين عشريين (4.256 ← 4.26)' },
];
const ROUND_STEP = { nearest: 1, half: 2, dec1: 10, dec2: 100 };

/** تقريب رقم حسب النوع. المنتصف بيتقرّب لفوق (4.5 ← 5)، وفيه هامش صغير لأخطاء الفاصلة العشرية (2.675 ← 2.68) */
export function roundValue(n, mode) {
  if (typeof n !== 'number' || !isFinite(n)) return n;
  const E = 1e-9;
  if (mode === 'up') { const r = Math.ceil(n - E); return r === 0 ? 0 : r; }          // مفيش -0
  if (mode === 'down') { const r = Math.floor(n + E); return r === 0 ? 0 : r; }
  const scale = ROUND_STEP[mode];
  if (!scale) return n;
  const r = Math.sign(n) * Math.floor(Math.abs(n) * scale + 0.5 + E) / scale;
  return r === 0 ? 0 : r;                                        // مفيش -0
}

// ── الكتالوج: بيتعرض في قايمة "القيمة اللي تتحط في الخانة" ──
export function sourceGroups() {
  const groups = [
    { label: 'بيانات أساسية', options: [
      { value: 'name', label: 'اسم الطالبة' },
      { value: 'date', label: 'التاريخ (بتكتبيه وقت الإصدار)' },
      { value: 'text', label: 'نص ثابت (تكتبيه إنتِ)' },
    ] },
    { label: 'الإجمالي العام', options: [
      { value: 'total', label: 'الإجمالي (التوتال العام)' },
      { value: 'totalMax', label: 'الإجمالي ÷ أقصى درجة (مثال: 410 / 520)' },
      { value: 'pct', label: 'النسبة العامة %' },
      { value: 'total500', label: 'المجموع من 500' },
      { value: 'total500Full', label: 'المجموع من 500 (مثال: 410 / 500)' },
      { value: 'pct500', label: 'نسبة المجموع من 500 %' },
      { value: 'attTotal', label: 'توتال درجات الحضور' },
      { value: 'attPctAll', label: 'نسبة الحضور العامة %' },
      { value: 'bonus', label: 'بونص عام' },
      { value: 'deduction', label: 'خصم التأخير والغياب' },
      { value: 'lateMinutes', label: 'إجمالي دقائق التأخير' },
    ] },
  ];
  SUBJECTS.forEach(subj => groups.push({ label: 'مادة ' + subj, options: [
    { value: `subj|${subj}|score`,    label: `${subj}: الإجمالي` },
    { value: `subj|${subj}|scoreMax`, label: `${subj}: الإجمالي ÷ الأقصى` },
    { value: `subj|${subj}|pct`,      label: `${subj}: النسبة %` },
    { value: `subj|${subj}|norm100`,  label: `${subj}: الدرجة من 100` },
    { value: `subj|${subj}|att20`,    label: `${subj}: درجة الحضور` },
    { value: `subj|${subj}|att20Full`,label: `${subj}: درجة الحضور من 20` },
    { value: `subj|${subj}|attPct`,   label: `${subj}: نسبة الحضور %` },
  ] }));
  groups.push({ label: 'اختبار محدد', options: [{ value: 'exam', label: 'درجة اختبار محدد في مادة…' }] });
  return groups;
}

export function sourceLabel(field) {
  if (!field) return '';
  const s = field.source || '';
  for (const g of sourceGroups()) for (const o of g.options) if (o.value === s) {
    if (s === 'exam' && field.exam?.subject) return `${field.exam.subject}: ${field.exam.label || '؟'}`;
    if (s === 'text') return field.text ? `نص: ${field.text}` : o.label;
    return o.label;
  }
  return s;
}

// ── حساب القيمة ──
// ctx = { s: { id, name, sessions, grades }, row: gradesTableRow(s) | null, dateText }
export function buildContext(s, dateText) {
  return { s, row: gradesTableRow(s), dateText: dateText || '' };
}

function raw(field, ctx, mode = 'none') {
  const { s, row } = ctx;
  const N = n => fmtNum(roundValue(n, mode));            // رقم بعد التقريب (لو مفيش تقريب بيطلع زي الجدول بالظبط)
  const src = field.source || '';
  switch (src) {
    case 'name': return s.name || '';
    case 'date': return ctx.dateText || '';
    case 'text': return field.text || '';
    case 'total':        return row ? N(row.total) : EMPTY;
    case 'totalMax':     return row ? (row.max ? `${N(row.total)} / ${N(row.max)}` : N(row.total)) : EMPTY;
    case 'pct':          return row ? `${N(row.pct)}%` : EMPTY;
    case 'total500':     return row ? N(row.total500) : EMPTY;
    case 'total500Full': return row ? `${N(row.total500)} / 500` : EMPTY;
    case 'pct500':       return row && row.pct500 !== null ? `${N(row.pct500)}%` : EMPTY;
    case 'attTotal':     return row ? N(row.totalAtt) : EMPTY;
    case 'bonus':        return row ? N(row.overallBonus) : EMPTY;
    case 'deduction':    return row ? N(row.lateDed) : EMPTY;
    case 'lateMinutes':  return N(getTotalLateMinutes(s));
    case 'attPctAll': { const p = getAttPct(s); return p !== null ? `${N(p)}%` : EMPTY; }
    case 'exam': {
      const e = field.exam || {};
      if (!e.subject || !e.label) return EMPTY;
      const norm = normalizeSubjectName(e.subject);
      // نفس بحث جدول الإحصائيات (بفلتر المادة): أول درجة بنفس المادة والتسمية
      const g = (s.grades || []).find(gr => normalizeSubjectName(gr.subject) === norm && (gr.label || 'اختبار') === e.label);
      if (!g) return EMPTY;
      // من غير تقريب بنطبع الدرجة زي ما هي في الجدول، ومع التقريب بنقرّب الدرجة (والكلي)
      const sc = mode === 'none' ? String(g.score) : N(Number(g.score)), tt = mode === 'none' ? String(g.total) : N(Number(g.total));
      if (g.addType === 'subjectBonus') return `+${sc}`;
      return e.mode === 'full' ? `${sc}/${tt}` : sc;
    }
  }
  const m = /^subj\|([^|]+)\|(\w+)$/.exec(src);
  if (m) {
    const [, subj, kind] = m;
    const total = getSubjectScore(s, subj), max = getSubjectMaxPossible(s, subj);
    const pct = getSubjectPct(s, subj), attPct = getSubjectAttPct(s, subj);
    switch (kind) {
      case 'score':     return total !== null ? N(total) : EMPTY;
      case 'scoreMax':  return total !== null ? (max ? `${N(total)} / ${N(max)}` : N(total)) : EMPTY;
      case 'pct':       return pct !== null ? `${N(pct)}%` : EMPTY;
      case 'norm100':   return pct !== null ? N(pct) : EMPTY;
      case 'att20':     return attPct !== null ? N(attPct * 20) : EMPTY;
      case 'att20Full': return attPct !== null ? `${N(attPct * 20)} / 20` : EMPTY;
      case 'attPct':    return attPct !== null ? `${N(attPct * 100)}%` : EMPTY;
    }
  }
  return EMPTY;
}

/** النص النهائي للخانة: القيمة + (بادئة/لاحقة اختيارية). بادئة/لاحقة ما بتتحطش على "—" */
export function fieldText(field, ctx, defaultMode) {
  const mode = (field.round && field.round !== 'default') ? field.round : (defaultMode || 'none');
  const v = raw(field, ctx, mode);
  if (v === EMPTY || v === '') return v;
  return `${field.prefix || ''}${v}${field.suffix || ''}`;
}

/** كل خانات القالب → [{ field, text }] بنفس ترتيبها */
export function buildValues(template, ctx) {
  return (template.fields || []).map(field => ({ field, text: fieldText(field, ctx, template.roundDefault) }));
}

/** اختبارات الطالبات بالمواد (لقايمة "اختبار محدد") — نفس تجميع جدول الإحصائيات بفلتر المادة */
export function examCatalog(students) {
  const out = new Map();          // subject -> Map(label -> { label, total, addType })
  students.forEach(s => (s.grades || []).forEach(g => {
    if (g.active === false || (g.addType || 'subjectTotal') === 'overallBonus') return;
    const subj = SUBJECTS.find(x => normalizeSubjectName(x) === normalizeSubjectName(g.subject)) || g.subject;
    if (!subj) return;
    if (!out.has(subj)) out.set(subj, new Map());
    const key = g.label || 'اختبار';
    const m = out.get(subj);
    if (!m.has(key)) m.set(key, { label: key, total: g.total || 0, addType: g.addType || 'subjectTotal' });
    else if ((g.total || 0) > m.get(key).total) m.get(key).total = g.total;
  }));
  return out;
}
