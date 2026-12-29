// ===========================
//  شهادة متعددة الخانات (قيم من جدول الدرجات)
//  - قالب صورة + خانات كتير (حتى 40)، لكل خانة: القيمة المطلوبة + مكانها على الصورة + الخط واللون
//  - القيم بتتحسب من grades-calc.js (نفس حساب جدول الإحصائيات)
//  - بتتحفظ في settings/gradesCertificateTemplate، والشهادة المصدرة في students/{id}/certificates
// ===========================
import { resolveLevel } from './student-level.js';
import { doc, getDoc, setDoc, collection, getDocs, addDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { loadPenaltyRules } from './penalty-store.js';
import { setPenaltyRules } from './grades-calc.js';
import { sourceGroups, sourceLabel, buildContext, buildValues, examCatalog, MAX_FIELDS, ROUND_MODES } from './cert-fields.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const INP = 'border:1px solid var(--border);border-radius:8px;padding:6px 8px;font-family:inherit;font-size:12px';
const BTN = 'border:1px solid var(--border);background:var(--beige2);border-radius:8px;padding:5px 12px;font-family:inherit;font-size:12px;cursor:pointer';
const FONT = "'Amiri', 'Noto Naskh Arabic', serif";

// ── الرسم على الـ canvas (بيتجرّب بـ ctx وهمي) ──
export function drawValues(ctx, w, h, values) {
  values.forEach(({ field, text }) => {
    if (!text || field.x === undefined) return;                      // خانة لسه ما اتحددش مكانها
    const boxW = w * (field.width || 25) / 100, boxH = h * (field.height || 7) / 100;
    let size = field.fontSize || 40;
    ctx.font = `${size}px ${FONT}`;
    while (ctx.measureText(text).width > boxW && size > 8) { size -= 2; ctx.font = `${size}px ${FONT}`; }
    ctx.fillStyle = field.color || '#000000';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
    ctx.fillText(text, w * field.x / 100 + boxW / 2, h * field.y / 100 + boxH / 2);
  });
}

const defaultLoadImage = url => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url; });
const defaultCreateCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export function mountMultiCert({ container, db, getStudents, uploadToCloudinary, toast, getEligibility, deps = {} }) {
  const loadImage = deps.loadImage || defaultLoadImage;
  const createCanvas = deps.createCanvas || defaultCreateCanvas;
  const say = m => (toast || console.log)(m);

  let tpl = { imageUrl: '', fields: [], roundDefault: 'none' };
  let activeId = null, dirty = false, counter = 0, busy = false;
  let examCat = null, examLoading = false;

  const students = () => (getStudents() || [])
    .filter(s => s.name && s.name.trim() && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));

  container.innerHTML = `
    <div class="mc-root">
      <div style="font-weight:800;font-size:15px;margin-bottom:4px">🏅 شهادة متعددة الخانات (قيم من جدول الدرجات)</div>
      <div style="font-size:12px;color:var(--text-mid);line-height:1.8;margin-bottom:12px">
        شهادة فيها خانات كتير (حتى ${MAX_FIELDS})، وتختاري لكل خانة القيمة اللي تتحط فيها: الاسم، أو درجة/نسبة أي مادة،
        أو الإجمالي، أو درجة اختبار معيّن… والأرقام بتتحسب بنفس طريقة جدول الدرجات في الإحصائيات بالظبط.
      </div>

      <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">1) ارفعي قالب الشهادة (صورة)</label>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
        <input type="file" id="mcFile" accept="image/*" style="font-size:12px">
        <button type="button" data-mc="upload" style="${BTN}">رفع القالب</button>
        <span id="mcDirty" style="font-size:11px;color:#a3552a"></span>
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <label style="font-size:12px;color:var(--text-mid)">التقريب الافتراضي للأرقام في كل الخانات</label>
        <select id="mcRoundDefault" style="${INP}">${ROUND_MODES.map(m => `<option value="${m.value}">${esc(m.label)}</option>`).join('')}</select>
        <span style="font-size:11px;color:var(--text-mid)">(تقدري تغيّريه لكل خانة لوحدها)</span>
      </div>
      <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">2) الخانات — اختاري القيمة لكل خانة، ثم دوسي "حددي مكانها" واسحبي مستطيل على الصورة</label>
      <div id="mcFields" style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px"></div>
      <button type="button" data-mc="add" style="${BTN}">＋ إضافة خانة</button>
      <span id="mcCount" style="font-size:11px;color:var(--text-mid);margin-right:8px"></span>

      <div id="mcImgWrap" style="margin:12px 0"></div>
      <button type="button" data-mc="save" style="${BTN};background:linear-gradient(135deg,#2c1a0e,#5c3d2e);color:#e8c96a;border:none;font-weight:700">حفظ القالب</button>

      <hr class="m-hr" style="margin:16px 0">
      <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">3أ) إصدار لطالبة واحدة (مع معاينة)</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <select id="mcStudent" style="${INP};min-width:180px"></select>
        <input type="text" id="mcTitle" value="شهادة درجات" placeholder="عنوان الشهادة (للأرشيف)" style="${INP}">
        <input type="text" id="mcDate" placeholder="التاريخ (اختياري)" style="${INP};width:130px">
        <button type="button" data-mc="preview" style="${BTN}">👁 معاينة</button>
        <button type="button" data-mc="issue" style="${BTN};font-weight:700">أصدري الشهادة</button>
      </div>
      <div id="mcPreview" style="margin-bottom:12px"></div>

      <label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">3ب) إصدار جماعي لكل المستحقات</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input type="text" id="mcBulkTitle" value="شهادة درجات" style="${INP}">
        <input type="text" id="mcBulkDate" placeholder="التاريخ (اختياري)" style="${INP};width:130px">
        <label style="font-size:12px;color:var(--text-mid)">أقل نسبة حضور %</label>
        <input type="number" id="mcMinAtt" value="0" min="0" max="100" style="${INP};width:64px">
        <label style="font-size:12px;color:var(--text-mid)">أقل نسبة درجات %</label>
        <input type="number" id="mcMinGrade" value="0" min="0" max="100" style="${INP};width:64px">
        <button type="button" data-mc="bulk" style="${BTN};font-weight:700">أصدري لكل المستحقات</button>
      </div>
      <div id="mcStatus" role="status" style="font-size:12px;color:var(--text-mid);margin-top:8px"></div>
    </div>`;
  const $ = id => container.querySelector('#' + id);
  const fieldById = id => tpl.fields.find(f => f.id === id);

  // ───────── القالب: تحميل وحفظ ─────────
  async function loadTemplate() {
    try {
      const snap = await getDoc(doc(db, 'settings', 'gradesCertificateTemplate'));
      if (snap.exists()) {
        const d = snap.data();
        tpl = { imageUrl: d.imageUrl || '', fields: Array.isArray(d.fields) ? d.fields.map(f => ({ ...f })) : [], roundDefault: d.roundDefault || 'none' };
        counter = Math.max(0, ...tpl.fields.map(f => parseInt(String(f.id).replace(/\D/g, ''), 10) || 0));
      }
    } catch (e) { console.warn('multi cert template:', e?.code || e); }
    dirty = false; renderAll();
  }
  async function saveTemplate() {
    if (!tpl.imageUrl) { say('ارفعي القالب الأول'); return; }
    const placed = tpl.fields.filter(f => f.x !== undefined);
    if (!placed.length) { say('حددي مكان خانة واحدة على الأقل'); return; }
    const bad = tpl.fields.find(f => f.source === 'text' && !f.text) || tpl.fields.find(f => f.source === 'exam' && !(f.exam?.subject && f.exam?.label));
    if (bad) { say('في خانة ناقصة بياناتها (النص الثابت أو الاختبار) — كمّليها الأول'); return; }
    try {
      await setDoc(doc(db, 'settings', 'gradesCertificateTemplate'), { imageUrl: tpl.imageUrl, fields: tpl.fields, roundDefault: tpl.roundDefault || 'none', updatedAt: serverTimestamp() });
      dirty = false; renderDirty(); say('✅ اتحفظ قالب الشهادة متعددة الخانات');
    } catch (e) { console.error(e); say('❌ خطأ في الحفظ' + (e?.code === 'permission-denied' ? ' (لا توجد صلاحية)' : '')); }
  }
  const markDirty = () => { dirty = true; renderDirty(); };

  // ───────── الواجهة ─────────
  function renderDirty() { $('mcDirty').textContent = dirty ? 'فيه تعديلات غير محفوظة' : ''; }
  function renderAll() { $('mcRoundDefault').value = tpl.roundDefault || 'none'; renderFields(); renderImage(); renderStudents(); renderDirty(); }

  function renderStudents() {
    const sel = $('mcStudent'), cur = sel.value;
    sel.innerHTML = '<option value="">— اختاري الطالبة —</option>' + students().map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    if (cur) sel.value = cur;
  }

  function sourceSelectHtml(f) {
    return `<select data-fld="source" style="${INP};min-width:200px;max-width:100%">` + sourceGroups().map(g =>
      `<optgroup label="${esc(g.label)}">${g.options.map(o => `<option value="${esc(o.value)}"${o.value === f.source ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`).join('') + '</select>';
  }
  function examPickerHtml(f) {
    if (examLoading) return '<span style="font-size:11px;color:var(--text-mid)">جاري تحميل الاختبارات…</span>';
    if (!examCat) return `<button type="button" data-mc="loadexams" style="${BTN}">تحميل قايمة الاختبارات</button>`;
    const subj = f.exam?.subject || '', labels = subj && examCat.get(subj) ? [...examCat.get(subj).values()] : [];
    return `<select data-fld="examSubject" style="${INP}"><option value="">— المادة —</option>${[...examCat.keys()].map(k => `<option${k === subj ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select>
      <select data-fld="examLabel" style="${INP}"><option value="">— الاختبار —</option>${labels.map(l => `<option value="${esc(l.label)}"${l.label === f.exam?.label ? ' selected' : ''}>${esc(l.label)}${l.addType === 'subjectBonus' ? ' (إضافية)' : (l.total ? ' / ' + l.total : '')}</option>`).join('')}</select>
      <select data-fld="examMode" style="${INP}"><option value="score"${f.exam?.mode !== 'full' ? ' selected' : ''}>الدرجة</option><option value="full"${f.exam?.mode === 'full' ? ' selected' : ''}>الدرجة / الكلي</option></select>`;
  }
  const isNumeric = f => !['name', 'date', 'text'].includes(f.source);
  function roundSelectHtml(f) {
    return `<select data-fld="round" title="تقريب الرقم في هذه الخانة" style="${INP}"><option value="default"${!f.round || f.round === 'default' ? ' selected' : ''}>التقريب: حسب الافتراضي</option>${ROUND_MODES.map(m => `<option value="${m.value}"${f.round === m.value ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>`;
  }
  function renderFields() {
    $('mcCount').textContent = `${tpl.fields.length} من ${MAX_FIELDS}`;
    const el = $('mcFields');
    if (!tpl.fields.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text-mid)">لسه مفيش خانات — دوسي "إضافة خانة".</div>'; return; }
    el.innerHTML = tpl.fields.map((f, i) => `
      <div data-fid="${esc(f.id)}" style="border:1px solid ${f.id === activeId ? '#c9a227' : 'var(--border)'};background:${f.id === activeId ? 'rgba(201,162,39,0.08)' : 'transparent'};border-radius:10px;padding:8px 10px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <strong style="font-size:12px;min-width:48px">خانة ${i + 1}</strong>
          ${sourceSelectHtml(f)}
          ${f.source === 'text' ? `<input type="text" data-fld="text" value="${esc(f.text || '')}" placeholder="النص" style="${INP};width:150px">` : ''}
          ${f.source === 'exam' ? examPickerHtml(f) : ''}
          <button type="button" data-mc="del" style="${BTN};color:#c0392b;margin-right:auto">حذف</button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">
          <input type="text" data-fld="prefix" value="${esc(f.prefix || '')}" placeholder="قبل القيمة" style="${INP};width:96px">
          <input type="text" data-fld="suffix" value="${esc(f.suffix || '')}" placeholder="بعد القيمة" style="${INP};width:96px">
          ${isNumeric(f) ? roundSelectHtml(f) : ''}
          <label style="font-size:11px;color:var(--text-mid)">الخط</label>
          <input type="number" data-fld="fontSize" value="${esc(f.fontSize || 40)}" min="8" max="300" style="${INP};width:60px">
          <input type="color" data-fld="color" value="${esc(f.color || '#000000')}" style="width:34px;height:28px;border:1px solid var(--border);border-radius:6px;padding:0">
          <button type="button" data-mc="place" style="${BTN};${f.id === activeId ? 'background:#c9a227;color:#fff;border-color:#c9a227' : ''}">${f.x !== undefined ? '✓ محدّدة — إعادة تحديد' : '📍 حددي مكانها'}</button>
        </div>
      </div>`).join('');
  }

  function renderImage() {
    const wrap = $('mcImgWrap');
    if (!tpl.imageUrl) { wrap.innerHTML = '<div style="font-size:12px;color:var(--text-mid)">لسه ما رفعتيش قالب.</div>'; return; }
    const boxes = tpl.fields.map((f, i) => f.x === undefined ? '' : `
      <div style="position:absolute;left:${f.x}%;top:${f.y}%;width:${f.width}%;height:${f.height}%;border:2px dashed ${f.id === activeId ? '#c9a227' : '#2266cc'};background:${f.id === activeId ? 'rgba(201,162,39,.22)' : 'rgba(34,102,204,.12)'};pointer-events:none;box-sizing:border-box">
        <span style="position:absolute;top:-17px;right:0;background:${f.id === activeId ? '#c9a227' : '#2266cc'};color:#fff;font-size:10px;padding:1px 6px;border-radius:8px;white-space:nowrap">${i + 1}: ${esc(sourceLabel(f)).slice(0, 28)}</span>
      </div>`).join('');
    wrap.innerHTML = `
      <div style="font-size:11px;color:var(--text-mid);margin-bottom:4px">${activeId ? '👆 اسحبي مستطيل على الصورة لتحديد مكان الخانة المختارة' : 'اختاري "حددي مكانها" من خانة عشان ترسمي مكانها'}</div>
      <div style="position:relative;display:inline-block;max-width:100%">
        <img id="mcImg" src="${esc(tpl.imageUrl)}" crossorigin="anonymous" style="max-width:100%;display:block;border-radius:8px;border:1px solid var(--border);${activeId ? 'cursor:crosshair;' : ''}user-select:none;touch-action:none" draggable="false">
        ${boxes}
      </div>`;
    const img = $('mcImg');
    let start = null;
    img.addEventListener('pointerdown', e => { if (!activeId) return; e.preventDefault(); const r = img.getBoundingClientRect(); start = { x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100 }; });
    img.addEventListener('pointerup', e => {
      if (!activeId || !start) return;
      const r = img.getBoundingClientRect();
      const ex = (e.clientX - r.left) / r.width * 100, ey = (e.clientY - r.top) / r.height * 100;
      const f = fieldById(activeId); if (!f) { start = null; return; }
      let width = Math.abs(ex - start.x), height = Math.abs(ey - start.y);
      if (width < 3) width = 20;          // مجرد دوسة من غير سحب — حجم افتراضي معقول
      if (height < 2) height = 6;
      Object.assign(f, { x: Math.max(0, Math.min(start.x, ex)), y: Math.max(0, Math.min(start.y, ey)), width, height });
      start = null; markDirty(); renderFields(); renderImage();
    });
  }

  // ───────── تحميل الاختبارات (مرة واحدة، عند الحاجة) ─────────
  async function ensureExamCatalog() {
    if (examCat || examLoading) return;
    examLoading = true; renderFields();
    try {
      const list = students();
      const withGrades = [];
      for (let i = 0; i < list.length; i += 10) {
        await Promise.all(list.slice(i, i + 10).map(async s => {
          const snap = await getDocs(collection(db, 'students', s.id, 'grades'));
          withGrades.push({ id: s.id, grades: snap.docs.map(d => d.data()) });
        }));
      }
      examCat = examCatalog(withGrades);
    } catch (e) { console.error(e); say('تعذّر تحميل الاختبارات'); examCat = new Map(); }
    examLoading = false; renderFields();
  }

  // ───────── الرسم والإصدار ─────────
  async function loadStudentData(s) {
    const [sess, grades] = await Promise.all([
      getDocs(collection(db, 'students', s.id, 'sessions')),
      getDocs(collection(db, 'students', s.id, 'grades')),
    ]);
    return { id: s.id, name: s.name || '', sessions: sess.docs.map(d => ({ id: d.id, ...d.data() })), grades: grades.docs.map(d => ({ id: d.id, ...d.data() })) };
  }
  async function renderCertificate(s, dateText) {
    setPenaltyRules(await loadPenaltyRules(db));                     // نفس قواعد الخصم اللي بيستخدمها جدول الإحصائيات
    const img = await loadImage(tpl.imageUrl);
    const canvas = createCanvas(img.naturalWidth, img.naturalHeight);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    drawValues(ctx, canvas.width, canvas.height, buildValues(tpl, buildContext(s, dateText)));
    return canvas;
  }
  const canvasToFile = canvas => new Promise((res, rej) => canvas.toBlob(b => b ? res(new File([b], 'certificate.png', { type: 'image/png' })) : rej(new Error('toBlob failed')), 'image/png'));
  function ready() {
    if (!tpl.imageUrl) { say('ارفعي قالب الشهادة الأول'); return false; }
    if (!tpl.fields.some(f => f.x !== undefined)) { say('حددي مكان خانة واحدة على الأقل'); return false; }
    return true;
  }
  const todayText = () => new Date().toLocaleDateString('ar-EG');
  function status(m) { $('mcStatus').textContent = m || ''; }

  async function preview() {
    if (!ready()) return;
    const sid = $('mcStudent').value; if (!sid) { say('اختاري الطالبة'); return; }
    status('جاري تجهيز المعاينة…');
    try {
      const s = await loadStudentData(students().find(x => x.id === sid));
      const canvas = await renderCertificate(s, $('mcDate').value.trim() || todayText());
      $('mcPreview').innerHTML = `<img src="${canvas.toDataURL('image/png')}" style="max-width:100%;border:1px solid var(--border);border-radius:8px" alt="معاينة الشهادة">`;
      status('');
    } catch (e) { console.error(e); status('تعذّرت المعاينة: ' + (e?.message || e)); }
  }
  async function issueOne(s, title, dateText) {
    const canvas = await renderCertificate(s, dateText);
    const url = await uploadToCloudinary(await canvasToFile(canvas));
    await addDoc(collection(db, 'students', s.id, 'certificates'), { title: title || 'شهادة درجات', fileUrl: url, kind: 'grades', level: await resolveLevel(db, s.id), createdAt: serverTimestamp() });
    return url;
  }
  async function issue() {
    if (!ready() || busy) return;
    const sid = $('mcStudent').value; if (!sid) { say('اختاري الطالبة'); return; }
    busy = true; status('جاري إصدار الشهادة…');
    try {
      const s = await loadStudentData(students().find(x => x.id === sid));
      await issueOne(s, $('mcTitle').value.trim(), $('mcDate').value.trim() || todayText());
      status(''); say('✅ اتصدرت الشهادة وحُطت في ملف الطالبة');
    } catch (e) { console.error(e); status('❌ حصل خطأ أثناء إصدار الشهادة'); }
    busy = false;
  }
  async function bulk() {
    if (!ready() || busy) return;
    const minAtt = Number($('mcMinAtt').value || 0), minGrade = Number($('mcMinGrade').value || 0);
    const list = students();
    if (!confirm(`هيتم فحص ${list.length} طالبة، وإصدار شهادة لكل واحدة مستوفية الشرط (حضور ≥ ${minAtt}% ودرجات ≥ ${minGrade}%) ولها درجات مسجلة. ده ممكن ياخد وقت. نكمل؟`)) return;
    busy = true;
    let checked = 0, issued = 0, failed = 0, noGrades = 0;
    const title = $('mcBulkTitle').value.trim(), dateText = $('mcBulkDate').value.trim() || todayText();
    for (const st of list) {
      checked++; status(`جاري الفحص والإصدار… ${checked}/${list.length}`);
      try {
        const { attPct, gradePct } = await getEligibility(st.id);
        const attOk = minAtt <= 0 || (attPct !== null && attPct >= minAtt);
        const gradeOk = minGrade <= 0 || (gradePct !== null && gradePct >= minGrade);
        if (!attOk || !gradeOk) continue;
        const s = await loadStudentData(st);
        setPenaltyRules(await loadPenaltyRules(db));
        if (!buildContext(s, dateText).row) { noGrades++; continue; }    // مفيش درجات خالص — مالهاش شهادة درجات
        await issueOne(s, title, dateText); issued++;
      } catch (e) { console.error('bulk multi cert', st.id, e); failed++; }
    }
    busy = false;
    status(`✅ اتفحصت ${checked} طالبة، واتصدرلها ${issued} شهادة${noGrades ? ` (${noGrades} بدون درجات)` : ''}${failed ? ` (فشل ${failed})` : ''}`);
  }

  // ───────── الأحداث ─────────
  container.addEventListener('click', async e => {
    const b = e.target.closest('[data-mc]'); if (!b) return;
    const act = b.dataset.mc, fid = b.closest('[data-fid]')?.dataset.fid;
    if (act === 'add') {
      if (tpl.fields.length >= MAX_FIELDS) { say(`الحد الأقصى ${MAX_FIELDS} خانة`); return; }
      const id = 'f' + (++counter); tpl.fields.push({ id, source: 'name', fontSize: 40, color: '#000000' }); activeId = id; markDirty(); renderFields(); renderImage();
    } else if (act === 'del') { tpl.fields = tpl.fields.filter(f => f.id !== fid); if (activeId === fid) activeId = null; markDirty(); renderFields(); renderImage(); }
    else if (act === 'place') { activeId = fid; renderFields(); renderImage(); }   // دايماً بتفعّل الخانة دي (الخانة الجديدة بتبقى مفعّلة أصلاً)
    else if (act === 'loadexams') ensureExamCatalog();
    else if (act === 'save') saveTemplate();
    else if (act === 'preview') preview();
    else if (act === 'issue') issue();
    else if (act === 'bulk') bulk();
    else if (act === 'upload') {
      const file = $('mcFile').files?.[0]; if (!file) { say('اختاري صورة القالب الأول'); return; }
      try { say('جاري رفع القالب…'); tpl.imageUrl = await uploadToCloudinary(file); markDirty(); renderImage(); say('✅ اترفع القالب — ضيفي الخانات وحددي أماكنها وبعدين احفظي'); }
      catch (err) { console.error(err); say('❌ حصل خطأ في رفع القالب'); }
    }
  });
  container.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'mcRoundDefault') { tpl.roundDefault = el.value; markDirty(); return; }
    const fld = el.dataset.fld, fid = el.closest('[data-fid]')?.dataset.fid;
    if (!fld || !fid) return;
    const f = fieldById(fid); if (!f) return;
    if (fld === 'source') { f.source = el.value; if (!isNumeric(f)) delete f.round; if (el.value !== 'exam') delete f.exam; if (el.value !== 'text') delete f.text; if (el.value === 'exam') ensureExamCatalog(); }
    else if (fld === 'examSubject') f.exam = { subject: el.value, label: '', mode: f.exam?.mode || 'score' };
    else if (fld === 'examLabel') f.exam = { ...(f.exam || {}), label: el.value };
    else if (fld === 'examMode') f.exam = { ...(f.exam || {}), mode: el.value };
    else if (fld === 'fontSize') f.fontSize = Math.max(8, Math.min(300, Number(el.value) || 40));
    else f[fld] = el.value;
    markDirty(); renderFields(); renderImage();
  });
  container.addEventListener('input', e => {                           // نص/بادئة/لاحقة/لون: نحدّث الحالة من غير ما نعيد رسم الحقل (عشان المؤشر ما يضيعش)
    const el = e.target, fld = el.dataset.fld, fid = el.closest('[data-fid]')?.dataset.fid;
    if (!fld || !fid || !['text', 'prefix', 'suffix', 'color'].includes(fld)) return;
    const f = fieldById(fid); if (f) { f[fld] = el.value; markDirty(); }
  });

  renderAll();
  loadTemplate();
  return { refresh: () => { renderStudents(); loadTemplate(); }, _state: () => tpl };
}
