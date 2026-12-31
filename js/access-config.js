// access-config.js — الجداول الأصلية للصلاحيات + حساب إعدادات الحجب (دوال بدون اعتماد على المتصفح عشان تتجرّب)
// الأدوار بالترتيب: admin, supervisor, support, teacher, student (أصدقاء متين), mateen (بنات متين)
export const ROLE_KEYS = ['admin', 'supervisor', 'support', 'teacher', 'student', 'mateen'];
export const ROLE_LABELS = ['الإدارة', 'المشرفة', 'الدعم', 'المعلمة', 'أصدقاء متين', 'بنات متين'];
export const Y = '✅', N = '—', P = '◐';
const y = Y, n = N, p = P;

// الصفحات: k=مفتاح ثابت، ids=أسماء الملفات (من غير .html) اللي بيتحكم فيها الحجب، nb=لا يُحجب أبدًا
// [k, الصفحة, الملف, [6 أدوار], ملاحظة, ids, nb]
export const PAGE_DEFS = [
  ['home', 'الرئيسية', 'home.html', [y, y, y, y, y, y], 'مفتوحة للزوّار كمان', ['home'], true],
  ['login', 'تسجيل الدخول / التسجيل', 'login.html', [y, y, y, y, y, y], 'للزوّار', ['login'], true],
  ['about', 'عن البرنامج', 'about.html', [y, y, y, y, y, y], 'مفتوحة للزوّار كمان', ['about']],
  ['news', 'الأخبار', 'news.html', [y, y, y, y, y, y], 'الزائر يشوف العام فقط. النشر والتعديل: الإدارة والمشرفة والمعلمة', ['news']],
  ['courses', 'المواد والمحاضرات', 'courses.html', [y, p, y, p, y, y], 'المشرفة: إضافة فقط. المعلمة: مادتها. الطالبة: حسب المستوى والمواد المسجّلة', ['courses']],
  ['library', 'المكتبة', 'library.html', [y, p, y, y, y, y], 'المشرفة: إضافة فقط (ما تقراش المحتوى). الإضافة والحذف للإدارة. الجمهور يتحدد بالقواعد', ['library']],
  ['track', 'المسار المسجّل', 'track.html', [y, y, y, y, y, y], 'الإدارة والمشرفة والمعلمة: إدارة الدروس. الباقي: مشاهدة وتقدّم', ['track']],
  ['messages', 'الرسائل', 'messages.html', [y, y, y, y, y, y], 'أصدقاء متين يراسلوا المعلمات والمشرفة والإدارة. بنات متين يراسلوا كل الطاقم. حذف المحادثة: الإدارة. البث: الإدارة والمشرفة والمعلمة والدعم', ['messages']],
  ['student', 'ملفي (الطالبة)', 'student.html', [y, y, n, y, y, y], 'الطالبة تشوف ملفها. الإدارة/المشرفة/المعلمة يفتحوا ملف أي طالبة. لوحة إعدادات الحساب: الإدارة فقط', ['student']],
  ['student-view', 'عرض ملف طالبة', 'student-view.html', [y, y, n, y, n, n], 'تعديل: الإدارة والمشرفة والمعلمة', ['student-view']],
  ['student-general', 'الصفحة العامة للصديقة', 'student-general.html', [n, n, n, n, y, n], 'أصدقاء متين فقط', ['student-general']],
  ['schedule', 'جدولي', 'schedule.html', [n, n, n, n, n, y], 'بنات متين فقط (الحساب المفعّل)', ['schedule']],
  ['report', 'تقرير الطالبة', 'report.html', [y, y, y, y, p, p], 'ما فيهاش حارس في الصفحة؛ البيانات محمية بالقواعد: الطاقم أي طالبة، والطالبة ملفها فقط', ['report']],
  ['stats', 'الإحصائيات', 'stats.html', [y, y, n, y, n, n], 'الحضور والدرجات وتصدير التقارير', ['stats']],
  ['admin', 'لوحة الإدارة', 'admin.html', [y, n, n, n, n, n], 'الإدارة فقط (الصفحة تحوّل غيرها للرئيسية). فيها تبويب الأدوات (مركز الإدارة)', ['admin']],
  ['supervisor', 'لوحة المشرفة', 'supervisor.html', [y, y, n, n, n, n], 'الحضور الجماعي والتأخير وتسجيل الطالبات', ['supervisor']],
  ['support', 'لوحة الدعم الفني', 'support.html', [y, n, y, n, n, n], 'إدارة المستخدمين وفحص الموقع', ['support']],
  ['my-students', 'طالباتي', 'my-students.html', [y, n, y, y, n, n], 'المعلمة ترى طالبات مادتها', ['my-students']],
  ['teacher-subjects', 'صفحات المعلمات (المواد)', 'teacher-quran1 / quran2 / tafseer / fiqh / aqeedah / hadeeth / ithraiyat .html', [y, y, n, y, n, n], 'صفحة المادة لمعلمتها، والإدارة والمشرفة يفتحوا الكل',
    ['teacher-quran1', 'teacher-quran2', 'teacher-tafseer', 'teacher-fiqh', 'teacher-aqeedah', 'teacher-hadeeth', 'teacher-ithraiyat']],
  ['teacher-own', 'مكتبة المعلمة / ملفها / جدولها', 'teacher-library / teacher-profile / teacher-schedule .html', [y, y, n, y, n, n], '', ['teacher-library', 'teacher-profile', 'teacher-schedule']],
  ['teacher-students', 'طالبات المعلمة', 'teacher-students.html', [n, n, n, y, n, n], 'المعلمة فقط', ['teacher-students']],
  ['admin-hub', 'مركز الإدارة (تبويب الأدوات)', 'admin.html#tools', [y, n, n, n, n, n], 'الإدارة فقط. admin-hub.html بيحوّل له', ['admin-hub']],
  ['audience', 'حماية الجمهور / الأخبار', 'audience-admin / news-audience-admin .html', [y, n, n, n, n, n], 'الإدارة فقط', ['audience-admin', 'news-audience-admin']],
  ['levels', 'مستويات الطالبات وسجلاتها', 'levels-admin / student-levels .html', [y, n, n, n, n, n], 'الإدارة فقط', ['levels-admin', 'student-levels']],
  ['schedules-admin', 'جداول الإتاحة', 'schedules-admin.html', [y, n, n, n, n, n], 'الإدارة فقط', ['schedules-admin']],
  ['permissions-map', 'خريطة الصلاحيات', 'permissions-map.html', [y, n, n, n, n, n], 'الإدارة فقط', ['permissions-map']],
];

// البيانات: [k=مفتاح المجموعة في القواعد (أو '' لو غير قابلة للحجب), البيانات, bits(أساس القراءة/الكتابة لكل دور), نصوص الخلايا, ملاحظة, lockR=القراءة لا تُحجب]
// bits: 'rw' قراءة وكتابة، 'r' قراءة، 'w' كتابة فقط، '' لا شيء
export const DATA_DEFS = [
  ['users', 'الحسابات (users)', ['rw', 'rw', 'rw', 'r', 'r', 'r'], ['R/W', 'R + تفعيل/تعليق الطالبات', 'R + الثيم', 'R', 'R (ملفها + الطاقم)', 'R (ملفها + الطاقم)'], 'الحذف: الإدارة (والمشرفة للمرفوضة والمعلّقة من بنات متين). القراءة لا تُحجب لأن تسجيل الدخول يعتمد عليها', true],
  ['students', 'الطالبات والحضور والدرجات', ['rw', 'rw', 'r', 'rw', 'r', 'r'], ['R/W', 'R/W', 'R', 'R + تسجيل حضور ودرجات', 'R (ملفها)', 'R (ملفها)'], 'الشهادات والجوائز: الإدارة والمشرفة'],
  ['materials', 'المواد العلمية (materials)', ['rw', 'w', 'r', 'rw', 'r', 'r'], ['R/W', 'إضافة فقط', 'R', 'R + إضافة + تعديل مادتها', 'R (جمهورها)', 'R (جمهورها)'], 'المشرفة ما تقراش'],
  ['library', 'المكتبة (courses / رياض / مواد المكتبة)', ['rw', 'w', 'r', 'r', 'r', 'r'], ['R/W', 'إضافة فقط', 'R', 'R', 'R (جمهورها)', 'R (جمهورها)'], 'الحجب لحساب معين: من صفحة الطالبة'],
  ['assignments', 'الواجبات', ['rw', 'rw', 'r', 'rw', 'r', 'r'], ['R/W', 'R/W', 'R', 'R/W', 'R + تسليم', 'R + تسليم'], 'التسليمات: الطاقم والطالبة صاحبتها'],
  ['news', 'الأخبار', ['rw', 'rw', 'r', 'rw', 'r', 'r'], ['R/W', 'R/W', 'R', 'R/W', 'R (حسب دورها)', 'R (حسب دورها)'], 'الزائر يقرأ العام (لو الحماية مفعّلة)'],
  ['conversations', 'الرسائل والمحادثات', ['rw', 'rw', 'rw', 'rw', 'rw', 'rw'], ['R/W + كل المحادثات', 'مشاركة', 'مشاركة + رسائل الدعم', 'مشاركة', 'مشاركة', 'مشاركة'], 'الإدارة ترى كل المحادثات'],
  ['tracks', 'المسار المسجّل', ['rw', 'rw', 'r', 'rw', 'r', 'r'], ['R/W', 'R/W', 'R', 'R/W', 'R + تقدّمها', 'R + تقدّمها'], ''],
  ['settings', 'الإعدادات والجداول (settings / schedules)', ['rw', 'rw', 'r', 'rw', 'r', 'r'], ['R/W', 'R/W إعدادات', 'R', 'R + إعدادات المادة', 'R', 'R'], 'الجداول وإعداد الحضور: الإدارة فقط للتعديل. القراءة لا تُحجب لأن الموقع كله يعتمد عليها', true],
  ['', 'سجل التغييرات (adminLog)', ['rw', '', '', '', '', ''], ['R/W (إضافة فقط)', N, N, N, N, N], 'ما بيتعدلش ولا بيتمسح'],
  ['', 'طلبات الحذف', ['rw', 'w', 'w', 'w', 'w', 'w'], ['R/W', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء'], 'القراءة والتنفيذ: الإدارة'],
];

export const baseOfPage = k => PAGE_DEFS.find(d => d[0] === k);
export const baseOfData = k => DATA_DEFS.find(d => d[0] === k && k);

// الحالة الأولية (الأصلية)
export function defaultState() {
  return {
    pages: PAGE_DEFS.map(([k, t, f, r, n]) => ({ k, t, f, r: [...r], n })),
    data: DATA_DEFS.map(([k, t, bits, x, n]) => ({ k, t, n, r: bits.map((b, j) => ({ r: b.includes('r'), w: b.includes('w'), x: x[j] })) }))
  };
}

const sameShape = (rows, len) => Array.isArray(rows) && rows.every(x => x && typeof x.t === 'string' && Array.isArray(x.r) && x.r.length === len);
// دمج النسخة المحفوظة مع الأصلية: الأساس (baseline) دايمًا من الكود، والمحفوظ يغيّر القيم الحالية
export function mergeSaved(saved) {
  const st = defaultState();
  if (!saved || saved.v !== 2 || !sameShape(saved.pages, 6) || !sameShape(saved.data, 6)) return st;
  const pages = saved.pages.map(p => ({ k: p.k || '', t: p.t, f: p.f || '', n: p.n || '', r: p.r.map(String) }));
  const data = saved.data.map(d => ({ k: d.k || '', t: d.t, n: d.n || '', r: d.r.map(c => ({ r: !!c.r, w: !!c.w, x: String(c.x ?? '') })) }));
  for (const d of st.pages) if (d.k && !pages.some(p => p.k === d.k)) pages.push(d);
  for (const d of st.data) if (d.k && !data.some(p => p.k === d.k)) data.push(d);
  return { pages, data };
}

// خلية الصفحة مقفولة؟ (الإدارة، أو الأساس "—"، أو صفحة لا تُحجب، أو صف مخصص بدون أساس)
export function pageCellLocked(row, j) {
  if (j === 0) return true;
  const b = baseOfPage(row.k); if (!b) return false;   // صف مخصص: وثيقة فقط
  return b[6] === true || b[3][j] === N;
}
export function dataCellState(row, j) {
  const b = baseOfData(row.k);
  if (!b) return { docOnly: true, canR: false, canW: false };
  const bits = b[2][j];
  return { docOnly: false, canR: bits.includes('r') && j !== 0 && b[5] !== true, canW: bits.includes('w') && j !== 0, baseR: bits.includes('r'), baseW: bits.includes('w') };
}

// حساب إعدادات الحجب الفعلية من الجداول الحالية
export function buildConfig(state) {
  const blockPages = {}, deny = {};
  for (const row of state.pages) {
    const b = baseOfPage(row.k); if (!b || b[6]) continue;
    ROLE_KEYS.forEach((role, j) => {
      if (j === 0) return;
      if (b[3][j] !== N && row.r[j] === N) for (const id of b[5]) (blockPages[id] = blockPages[id] || []).push(role);
    });
  }
  for (const row of state.data) {
    const b = baseOfData(row.k); if (!b) continue;
    ROLE_KEYS.forEach((role, j) => {
      if (j === 0) return;
      const s = dataCellState(row, j), c = row.r[j];
      const rd = s.baseR && s.canR && !c.r, wr = s.baseW && s.canW && !c.w;
      if (rd) ((deny[row.k] = deny[row.k] || {}).read = deny[row.k].read || []).push(role);
      if (wr) ((deny[row.k] = deny[row.k] || {}).write = deny[row.k].write || []).push(role);
    });
  }
  return { blockPages, deny };
}
