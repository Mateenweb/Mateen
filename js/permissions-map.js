// permissions-map.js — خريطة الصلاحيات (للأدمن فقط)
// ملاحظة: الجداول دي مكتوبة يدويًا من كود الصفحات وقواعد Firestore وقت كتابتها (ديسمبر 2026)، وليست قراءة حيّة.
// لو غيّرتي صلاحية في الكود أو القواعد، حدّثي الجداول هنا.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('app');

// الأدوار بالترتيب: إدارة، مشرفة، دعم، معلمة، أصدقاء متين (student)، بنات متين (mateen)
const ROLES = ['الإدارة', 'المشرفة', 'الدعم', 'المعلمة', 'أصدقاء متين', 'بنات متين'];
const Y = '✅', N = '—', P = '◐';

// [الصفحة, الملف, [admin, supervisor, support, teacher, student, mateen], ملاحظة]
const PAGES = [
  ['الرئيسية', 'home.html', [Y, Y, Y, Y, Y, Y], 'مفتوحة للزوّار كمان'],
  ['تسجيل الدخول / التسجيل', 'login.html', [Y, Y, Y, Y, Y, Y], 'للزوّار'],
  ['عن البرنامج', 'about.html', [Y, Y, Y, Y, Y, Y], 'مفتوحة للزوّار'],
  ['الأخبار', 'news.html', [Y, Y, Y, Y, Y, Y], 'الزائر يشوف العام فقط. النشر والتعديل: الإدارة والمشرفة والمعلمة'],
  ['المواد والمحاضرات', 'courses.html', [Y, P, Y, P, Y, Y], 'المشرفة: إضافة فقط. المعلمة: مادتها. الطالبة: حسب المستوى والمواد المسجّلة'],
  ['المكتبة', 'library.html', [Y, P, Y, Y, Y, Y], 'المشرفة: إضافة فقط (ما تقراش المحتوى). الإضافة والحذف للإدارة. الجمهور يتحدد بالقواعد'],
  ['المسار المسجّل', 'track.html', [Y, Y, Y, Y, Y, Y], 'الإدارة والمشرفة والمعلمة: إدارة الدروس. الباقي: مشاهدة وتقدّم'],
  ['الرسائل', 'messages.html', [Y, Y, Y, Y, Y, Y], 'أصدقاء متين يراسلوا المعلمات والمشرفة والإدارة. بنات متين يراسلوا كل الطاقم. حذف المحادثة: الإدارة. البث: الإدارة والمشرفة والمعلمة والدعم'],
  ['ملفي (الطالبة)', 'student.html', [Y, Y, N, Y, Y, Y], 'الطالبة تشوف ملفها. الإدارة/المشرفة/المعلمة يفتحوا ملف أي طالبة. لوحة إعدادات الحساب: الإدارة فقط'],
  ['عرض ملف طالبة', 'student-view.html', [Y, Y, N, Y, N, N], 'تعديل: الإدارة والمشرفة والمعلمة'],
  ['الصفحة العامة للصديقة', 'student-general.html', [N, N, N, N, Y, N], 'أصدقاء متين فقط'],
  ['جدولي', 'schedule.html', [N, N, N, N, N, Y], 'بنات متين فقط (الحساب المفعّل)'],
  ['تقرير الطالبة', 'report.html', [Y, Y, Y, Y, P, P], 'ما فيهاش حارس في الصفحة؛ البيانات محمية بالقواعد: الطاقم أي طالبة، والطالبة ملفها فقط'],
  ['الإحصائيات', 'stats.html', [Y, Y, N, Y, N, N], 'الحضور والدرجات وتصدير التقارير'],
  ['لوحة الإدارة', 'admin.html', [Y, N, N, N, N, N], 'الإدارة فقط (الصفحة تحوّل غيرها للرئيسية)'],
  ['لوحة المشرفة', 'supervisor.html', [Y, Y, N, N, N, N], 'الحضور الجماعي والتأخير وتسجيل الطالبات'],
  ['لوحة الدعم الفني', 'support.html', [Y, N, Y, N, N, N], 'إدارة المستخدمين وفحص الموقع'],
  ['طالباتي', 'my-students.html', [Y, N, Y, Y, N, N], 'المعلمة ترى طالبات مادتها'],
  ['صفحات المعلمات (المواد)', 'teacher-quran1 / quran2 / tafseer / fiqh / aqeedah / hadeeth / ithraiyat .html', [Y, Y, N, Y, N, N], 'صفحة المادة لمعلمتها، والإدارة والمشرفة يفتحوا الكل'],
  ['مكتبة المعلمة / ملفها / جدولها', 'teacher-library / teacher-profile / teacher-schedule .html', [Y, Y, N, Y, N, N], ''],
  ['طالبات المعلمة', 'teacher-students.html', [N, N, N, Y, N, N], 'المعلمة فقط'],
  ['مركز الإدارة', 'admin-hub.html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['حماية الجمهور / الأخبار', 'audience-admin / news-audience-admin .html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['مستويات الطالبات وسجلاتها', 'levels-admin / student-levels .html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['جداول الإتاحة', 'schedules-admin.html', [Y, N, N, N, N, N], 'الإدارة فقط'],
  ['خريطة الصلاحيات', 'permissions-map.html', [Y, N, N, N, N, N], 'الإدارة فقط'],
];

// [البيانات, [admin, supervisor, support, teacher, student, mateen], ملاحظة]   R=قراءة، W=كتابة، R/W=الاتنين
const DATA = [
  ['الحسابات (users)', ['R/W', 'R + تفعيل/تعليق الطالبات', 'R + الثيم', 'R', 'R (ملفها + الطاقم)', 'R (ملفها + الطاقم)'], 'الحذف: الإدارة (والمشرفة للمرفوضة والمعلّقة من بنات متين)'],
  ['الطالبات والحضور والدرجات', ['R/W', 'R/W', 'R', 'R + تسجيل حضور ودرجات', 'R (ملفها)', 'R (ملفها)'], 'الشهادات والجوائز: الإدارة والمشرفة'],
  ['المواد العلمية (materials)', ['R/W', 'إضافة فقط', 'R', 'R + إضافة + تعديل مادتها', 'R (جمهورها)', 'R (جمهورها)'], 'المشرفة ما تقراش'],
  ['المكتبة (courses / رياض / مواد المكتبة)', ['R/W', 'إضافة فقط', 'R', 'R', 'R (جمهورها)', 'R (جمهورها)'], 'الحجب لحساب معين: من صفحة الطالبة'],
  ['الواجبات', ['R/W', 'R/W', 'R', 'R/W', 'R + تسليم', 'R + تسليم'], 'التسليمات: الطاقم والطالبة صاحبتها'],
  ['الأخبار', ['R/W', 'R/W', 'R', 'R/W', 'R (حسب دورها)', 'R (حسب دورها)'], 'الزائر يقرأ العام (لو الحماية مفعّلة)'],
  ['الرسائل والمحادثات', ['R/W + كل المحادثات', 'مشاركة', 'مشاركة + رسائل الدعم', 'مشاركة', 'مشاركة', 'مشاركة'], 'الإدارة ترى كل المحادثات'],
  ['المسار المسجّل', ['R/W', 'R/W', 'R', 'R/W', 'R + تقدّمها', 'R + تقدّمها'], ''],
  ['الإعدادات والجداول (settings / schedules)', ['R/W', 'R/W إعدادات', 'R', 'R + إعدادات المادة', 'R', 'R'], 'الجداول وإعداد الحضور: الإدارة فقط للتعديل'],
  ['سجل التغييرات (adminLog)', ['R/W (إضافة فقط)', N, N, N, N, N], 'ما بيتعدلش ولا بيتمسح'],
  ['طلبات الحذف', ['R/W', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء', 'إنشاء'], 'القراءة والتنفيذ: الإدارة'],
];

function table(head, rows) {
  return `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
    <thead><tr style="background:#f3efe2">${head.map(h => `<th style="padding:7px 8px;border:1px solid #e6e0d0;white-space:nowrap">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}
const td = (v, extra = '') => `<td style="padding:6px 8px;border:1px solid #eee;text-align:center;${extra}">${v}</td>`;

function render() {
  const pageRows = PAGES.map(([t, f, r, n]) => `<tr><td style="padding:6px 8px;border:1px solid #eee"><b>${t}</b><div style="font-size:10px;color:#6b7280;direction:ltr;text-align:right">${f}</div></td>${r.map(v => td(v)).join('')}<td style="padding:6px 8px;border:1px solid #eee;color:#6b7280">${n}</td></tr>`);
  const dataRows = DATA.map(([t, r, n]) => `<tr><td style="padding:6px 8px;border:1px solid #eee"><b>${t}</b></td>${r.map(v => td(v, 'font-size:11px')).join('')}<td style="padding:6px 8px;border:1px solid #eee;color:#6b7280">${n}</td></tr>`);
  $app.innerHTML = `
    <div class="lv-card"><div class="lv-name">كيف تقرئي الجداول</div>
      <div class="lv-sub" style="line-height:1.9;margin-top:6px">
        ${Y} مفتوحة للدور · ${P} مفتوحة بشروط (اقرئي الملاحظة) · ${N} غير مفتوحة.<br>
        الجداول دي مكتوبة يدويًا من كود الصفحات وقواعد Firestore (ديسمبر 2026) وليست قراءة حيّة من النظام. لو غيّرتي صلاحية، لازم يتحدّث الجدول.<br>
        <b>الحماية الحقيقية للبيانات هي قواعد Firestore</b>، ومنع الصفحة بالكود مجرد واجهة.
      </div></div>
    <div class="lv-card"><div class="lv-name">1) الصفحات: مين يفتح إيه</div><div class="lv-body">${table(['الصفحة', ...ROLES, 'ملاحظة'], pageRows)}</div></div>
    <div class="lv-card"><div class="lv-name">2) البيانات: مين يقرأ ويكتب إيه</div><div class="lv-body">${table(['البيانات', ...ROLES, 'ملاحظة'], dataRows)}</div>
      <div class="lv-sub" style="margin-top:8px">R = قراءة · W = كتابة. أصدقاء متين = student، بنات متين = mateen. الحساب لازم يكون مفعّل (status=active).</div></div>`;
}

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    render();
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + e.message + '</div>'; }
});
