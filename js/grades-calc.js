// ===========================
//  حسابات الدرجات والحضور — مصدر واحد مشترك بين صفحة الإحصائيات ونظام الشهادات
//  (الدوال هنا منقولة حرفياً من stats.js عشان الأرقام تطلع مطابقة لجدول الإحصائيات بالظبط)
// ===========================
import { totalDeduction } from './penalty-calc.js';

// قواعد خصم التأخير/الغياب المحفوظة (فاضية = الحساب القديم زي ما هو) — بتتحدد من برّه
let penaltyRules = [];
export function setPenaltyRules(r) { penaltyRules = Array.isArray(r) ? r : []; }

// المواد الرسمية اللي ليها عمود في جدول الدرجات
export const SUBJECTS = ['التفسير', 'الفقه', 'العقيدة', 'الحديث', 'مقرأة متين'];

// تنسيق رقم للعرض بس (مش تقريب في الحساب نفسه) — بيسيب لحد 3 أرقام عشرية، وبيشيل الأصفار الزيادة
export function fmtNum(n) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded);
}

// بترجع كل سجلات حضور الطالبة (تاريخ + مادة + حالة) بعد تطبيق قاعدة:
// أول 3 اعتذارات بس (إجمالي على كل موادها مع بعض، مش لكل مادة لوحدها) بيفضلوا اعتذار مايتحسبش ضدها،
// من الاعتذار الرابع فما فوق (بترتيب التاريخ) بيتحول لغياب فعلي في حساب النسب والدرجات
export function getEffectiveEntries(s) {
  if (s._effEntries) return s._effEntries;
  const entries = [];
  [...s.sessions]
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .forEach(sess => {
      Object.entries(sess.subjects || {}).forEach(([subject, status]) => {
        entries.push({ subject, status, date: sess.date || '' });
      });
    });
  let excusedSeen = 0;
  entries.forEach(e => {
    if (e.status === 'excused') {
      excusedSeen++;
      e.effective = excusedSeen <= 3 ? 'excused' : 'absent';
    } else {
      e.effective = e.status;
    }
  });
  s._effEntries = entries;
  return entries;
}

export function getAttPct(s) {
  let present = 0, total = 0;
  getEffectiveEntries(s).forEach(e => {
    if (e.effective === 'present' || e.effective === 'absent') {
      total++;
      if (e.effective === 'present') present++;
    }
  });
  return total > 0 ? Math.round(present / total * 100) : null;
}

export function getAttCounts(s) {
  let present = 0, absent = 0, excused = 0;
  getEffectiveEntries(s).forEach(e => {
    if (e.effective === 'present') present++;
    else if (e.effective === 'absent') absent++;
    else if (e.effective === 'excused') excused++;
  });
  return { present, absent, excused };
}

// نسبة حضور الطالبة في مادة واحدة بس (present/(present+absent) بعد تطبيق قاعدة الـ3 اعتذارات)
export function getSubjectAttPct(s, subject) {
  let present = 0, total = 0;
  getEffectiveEntries(s).filter(e => e.subject === subject).forEach(e => {
    if (e.effective === 'present' || e.effective === 'absent') {
      total++;
      if (e.effective === 'present') present++;
    }
  });
  return total > 0 ? present / total : null; // null = مفيش بيانات حضور للمادة دي
}

// مطابقة مرنة لاسم المادة — بتتجاهل بادئة "ال" واختلافات الألف/التاء المربوطة/الياء
// عشان درجات قديمة اتسجلت بأسماء مختلفة شوية (زي "تفسير" بدل "التفسير") تفضل تظهر صح في الفلتر
export function normalizeSubjectName(s) {
  return (s || '')
    .trim()
    .replace(/^ال/, '')
    .replace(/[أإآا]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/ى/g, 'ي');
}

// اختبار "مطفي مؤقتًا" (active: false) مايتحسبش في أي حساب، من غير ما يتحذف
export function isActive(g) { return g.active !== false; }

// أقصى درجة ممكنة حاليًا لمادة معينة = مجموع "توتال" كل اختبارات "جزء من توتال المادة" المسجلة + 20 (الحضور)
// (البونص مش داخل في أقصى درجة، لأنه زيادة برة الحساب الأساسي أصلاً)
export function getSubjectMaxPossible(s, subject) {
  const norm = normalizeSubjectName(subject);
  const baseGrades = s.grades.filter(g => isActive(g) && normalizeSubjectName(g.subject) === norm && (g.addType || 'subjectTotal') === 'subjectTotal' && g.total > 0);
  if (!baseGrades.length) return null;
  const examsMax = baseGrades.reduce((acc, g) => acc + Number(g.total || 0), 0);
  return examsMax + 20;
}

// إجمالي مادة واحدة — جمع حقيقي بالنقط الفعلية (مش نسبة مرجّحة):
// مجموع درجات الاختبارات الحالية (بالنقط الفعلية) + درجة الحضور (من 20) + أي بونص "إضافة فوق توتال المادة"
export function getSubjectScore(s, subject) {
  const norm = normalizeSubjectName(subject);
  const subjectGrades = s.grades.filter(g => isActive(g) && normalizeSubjectName(g.subject) === norm);

  const baseGrades  = subjectGrades.filter(g => (g.addType || 'subjectTotal') === 'subjectTotal' && g.total > 0);
  const bonusGrades = subjectGrades.filter(g => g.addType === 'subjectBonus');
  if (!baseGrades.length) return null;

  const examPoints  = baseGrades.reduce((acc, g) => acc + Number(g.score || 0), 0); // مجموع حقيقي، من غير تطبيع لـ80
  const bonusPoints = bonusGrades.reduce((acc, g) => acc + Number(g.score || 0), 0);

  const attPct        = getSubjectAttPct(s, subject);
  const attendancePts = attPct !== null ? attPct * 20 : 20; // مفيش بيانات حضور = بتاخد الـ20 كاملة مؤقتًا

  return examPoints + attendancePts + bonusPoints; // من غير تقريب — الدقة الكاملة محفوظة
}

// النسبة % لمادة واحدة = الإجمالي ÷ أقصى درجة ممكنة حاليًا (البونص بيزوّد فوق الـ100% عادي لو موجود)
export function getSubjectPct(s, subject) {
  const total = getSubjectScore(s, subject);
  const max   = getSubjectMaxPossible(s, subject);
  if (total === null || !max) return null;
  return (total / max) * 100; // من غير تقريب
}

// أقصى درجة ممكنة حاليًا على مستوى كل المواد مع بعض = مجموع أقصى درجة لكل مادة الطالبة مسجلة فيها
// إجمالي دقايق التأخير لطالبة على مستوى كل جلساتها (التأخير مسجل على مستوى الجلسة كلها، مش لكل مادة لوحدها)
export function getTotalLateMinutes(s) {
  return s.sessions.reduce((acc, se) => acc + Number(se.lateMinutes || 0), 0);
}

// خصم التأخير من التوتال العام: كل ساعة تأخير = 0.2 درجة تتخصم (على مستوى التوتال العام، مش مادة واحدة،
// لأن التأخير مسجل على مستوى الجلسة كلها مش لكل مادة لوحدها)
// معدل الخصم: 0.2 درجة لكل ساعة = 0.2/60 لكل دقيقة — محسوب بالدقيقة مباشرة، من غير تقريب لساعات كاملة
export const LATE_DEDUCTION_PER_MINUTE = 0.2 / 60;
// بتحسب بقواعد الخصم المحفوظة لو في (تأخير + غياب لفترة معينة)، وإلا بنفس الحساب القديم بالظبط
export function getDeduction(s) {
  return totalDeduction(s.sessions, s.id, penaltyRules);
}
export function getLateDeduction(s) {
  return getDeduction(s).total;
}

export function getOverallMaxPossible(s) {
  const subjectsWithGrades = [...new Set(
    s.grades.filter(g => isActive(g) && (g.addType || 'subjectTotal') === 'subjectTotal').map(g => g.subject)
  )];
  const maxes = subjectsWithGrades.map(subj => getSubjectMaxPossible(s, subj)).filter(v => v !== null);
  return maxes.length ? maxes.reduce((a, b) => a + b, 0) : null;
}

// "التوتال العام" لطالبة — جمع حقيقي (مش متوسط نسب): مجموع إجمالي كل مادة عندها فيها اختبارات
// + مجموع أي نقط "إضافة للتوتال العام" فوق كده (بونص عام، من غير سقف) — ناقص خصم التأخير (0.2 درجة/ساعة)
export function getOverallScore(s) {
  const subjectsWithGrades = [...new Set(
    s.grades.filter(g => isActive(g) && (g.addType || 'subjectTotal') === 'subjectTotal').map(g => g.subject)
  )];
  const perSubjectTotals = subjectsWithGrades.map(subj => getSubjectScore(s, subj)).filter(v => v !== null);
  if (!perSubjectTotals.length) return null;

  const sumTotal = perSubjectTotals.reduce((a, b) => a + b, 0);
  const overallBonusPoints = s.grades
    .filter(g => isActive(g) && g.addType === 'overallBonus')
    .reduce((acc, g) => acc + Number(g.score || 0), 0);
  const lateDeduction = getLateDeduction(s);

  return sumTotal + overallBonusPoints - lateDeduction; // من غير تقريب
}

// النسبة % العامة = التوتال العام ÷ أقصى درجة ممكنة على مستوى كل المواد
export function getOverallPct(s) {
  const total = getOverallScore(s);
  const max   = getOverallMaxPossible(s);
  if (total === null || !max) return null;
  return (total / max) * 100; // من غير تقريب
}

// getGradeAvg بيرجع نسبة % دايمًا (مش الإجمالي الخام) — عشان يفضل متوافق مع كل الأماكن
// اللي بتستخدمه كنسبة (شرائط المقارنة، الترتيب، متوسط الملخص العلوي)
export function getGradeAvg(s, subjectFilter = '') {
  return subjectFilter ? getSubjectPct(s, subjectFilter) : getOverallPct(s);
}

// صف واحد من جدول الدرجات الرئيسي (بدون فلتر مادة) — نفس اللي كان بيتحسب جوه stats.js
// بيرجع null لو مفيش أي درجات خالص للطالبة دي
export function gradesTableRow(s) {
    const subjScores = SUBJECTS.map(subj => {
      const total = getSubjectScore(s, subj);
      const max   = getSubjectMaxPossible(s, subj);
      const norm  = (total !== null && max > 0) ? total / max * 100 : null; // من 100
      return { subj, total, max, norm };
    });
    const total500 = subjScores.reduce((acc, sc) => acc + (sc.norm || 0), 0);
    const hasAnySubj = subjScores.some(sc => sc.norm !== null);
    const pct500 = hasAnySubj ? total500 / 500 * 100 : null;
    const attScores = SUBJECTS.map(subj => {
      const attPct = getSubjectAttPct(s, subj);
      return attPct !== null ? attPct * 20 : null; // من غير تقريب
    });
    const totalAtt = attScores.reduce((acc, v) => acc + (v || 0), 0);
    const overallBonus = s.grades
      .filter(g => isActive(g) && g.addType === 'overallBonus')
      .reduce((acc, g) => acc + Number(g.score || 0), 0);
    const lateMin  = getTotalLateMinutes(s);
    const lateDed  = getLateDeduction(s);
    const absDed   = getDeduction(s).absence;
    const total = getOverallScore(s);
    const max   = getOverallMaxPossible(s);
    const pct   = getOverallPct(s);
    if (pct === null) return null; // مفيش أي درجات خالص للطالبة دي
    return { s, subjScores, total500, pct500, attScores, totalAtt, overallBonus, lateMin, lateDed, absDed, total, max, pct };
}
