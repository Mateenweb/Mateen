// ===========================
//  Admin dialog: late / absence deduction rules
//  - lists the saved rules, lets the admin add / delete one
//  - "preview" only READS sessions; nothing is written until "save rule"
//  - the only thing ever written is attendanceConfig/penaltyRules (never sessions or grades)
// ===========================
import { collection, getDocs, query, where }
  from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { loadPenaltyRules, savePenaltyRules } from './penalty-store.js';
import { totalDeduction, validateRule } from './penalty-calc.js';
import { enhanceDateInput } from './dual-date-picker.js';
import { formatHijri, formatGregorian } from './hijri-date.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => String(Math.round((Number(n) || 0) * 100) / 100);
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const BTN = 'border:1px solid var(--border);background:var(--beige2);border-radius:8px;padding:6px 14px;font-family:inherit;font-size:12px;cursor:pointer';
const INP = 'width:100%;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-family:inherit;font-size:13px';

export function openPenaltyRules({ db, getStudents, uid, onChanged }) {
  document.getElementById('penaltyRulesModal')?.remove();
  const students = () => (getStudents() || [])
    .filter(s => s.name && s.name.trim() && s.name !== 'طالبة جديدة' && !s.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));
  const nameOf = id => (getStudents() || []).find(s => s.id === id)?.name || '—';

  let rules = [];
  let preview = null;             // { rule, rows, sessionsInRange }
  let armed = false;              // second click = confirm (save when old sessions are affected)
  let armedDelete = null;
  let editing = null;             // { id } while an existing rule is being edited

  const ov = document.createElement('div');
  ov.id = 'penaltyRulesModal';
  ov.className = 'modal-overlay';
  ov.style.cssText = 'display:flex;z-index:10000';
  ov.innerHTML = `
    <div class="modal-box" style="max-width:860px;width:96vw;max-height:92vh;overflow-y:auto">
      <div class="modal-head">
        <span class="m-title m-title-amber">⚖️ قواعد خصم التأخير والغياب</span>
        <button type="button" class="m-close" data-act="close">✕</button>
      </div>
      <div class="modal-body">
        <div style="font-size:12px;color:var(--text-mid);background:var(--beige2);border-radius:10px;padding:10px 14px;margin-bottom:14px;line-height:1.8">
          الحساب الحالي لأي جلسة <strong>خارج أي قاعدة</strong>: خصم <strong>0.2 درجة لكل ساعة تأخير</strong> ولا خصم للغياب.
          القاعدة بتتطبق على جلسات فترتها بس، وأي جلسة خارجها بتفضل زي ما هي.
        </div>

        <div style="font-weight:700;font-size:14px;margin-bottom:6px">القواعد المحفوظة</div>
        <div id="prList" style="margin-bottom:18px"></div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;border-top:1px solid var(--border);padding-top:14px">
          <div id="prFormTitle" style="font-weight:700;font-size:14px">قاعدة جديدة</div>
          <button type="button" id="prCancelEdit" data-act="cancel-edit" style="${BTN};display:none">إلغاء التعديل</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:10px">
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">من تاريخ *</label><input id="prFrom" type="date" style="${INP}"/></div>
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">إلى تاريخ *</label><input id="prTo" type="date" style="${INP}"/></div>
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">خصم التأخير (درجات لكل ساعة) *</label><input id="prLate" type="number" min="0" step="any" value="0.2" style="${INP}"/></div>
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">خصم الغياب (درجات لكل غياب بدون عذر) *</label><input id="prAbs" type="number" min="0" step="any" value="0" style="${INP}"/></div>
          <div style="grid-column:1/-1"><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">التأخير اللي بعده المحاضرة تتحسب غياب (بالدقائق — 0 = غير مفعّل)</label><input id="prLateAbs" type="number" min="0" step="1" value="0" style="${INP};max-width:260px"/></div>
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">عدد الاعتذارات المجانية (بعدها يتحسب غياب)</label><input id="prFree" type="number" min="0" step="1" value="3" style="${INP}"/></div>
          <div><label style="font-size:12px;color:var(--text-mid);display:block;margin-bottom:4px">خصم كل اعتذار زائد (درجات) — فاضي = نفس خصم الغياب</label><input id="prExPer" type="number" min="0" step="any" value="" placeholder="نفس خصم الغياب" style="${INP}"/></div>
        </div>
        <div style="font-size:11px;color:var(--text-mid);margin-bottom:10px;line-height:1.8">
          الغياب بيتحسب لكل مادة غايبة فيها الطالبة. والمعتذرة زي نسبة الحضور: أول عدد من الاعتذارات مجاني (العدد اللي تكتبيه فوق، على كل المواد، من أول جلسة للطالبة)، وبعده كل اعتذار بيتخصم لو وقع في الفترة. اكتبي 0 لو عايزة تعفي الفترة من الخصم.<br>
          حد التأخير بيتطبق على <strong>تأخير المادة</strong> المسجّل لمادة معينة (مش التأخير العام لليوم): المادة اللي التأخير فيها وصل للحد بتتحسب غياب بدل خصم التأخير.
        </div>

        <div style="margin-bottom:8px">
          <label style="margin-left:16px;cursor:pointer"><input type="radio" name="prScope" value="all" checked/> كل الطالبات</label>
          <label style="cursor:pointer"><input type="radio" name="prScope" value="selected"/> طالبات محددات</label>
        </div>
        <div id="prPick" style="display:none;margin-bottom:12px">
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap">
            <input id="prSearch" type="search" placeholder="بحث بالاسم" style="${INP};max-width:220px"/>
            <button type="button" data-act="pick-all" style="${BTN}">تحديد الكل</button>
            <button type="button" data-act="pick-none" style="${BTN}">إلغاء الكل</button>
            <span id="prPickCount" style="font-size:12px;color:var(--text-mid)"></span>
          </div>
          <div id="prPickList" style="max-height:180px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:6px 10px"></div>
        </div>

        <div id="prMsg" role="status" style="display:none;margin:10px 0;font-size:13px"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <button type="button" id="prPreviewBtn" data-act="preview" style="${BTN};background:rgba(201,162,39,0.14);font-weight:700">👁 معاينة الأثر</button>
          <button type="button" id="prSaveBtn" data-act="save" disabled style="background:linear-gradient(135deg,#2c1a0e,#5c3d2e);color:#e8c96a;border:none;border-radius:8px;padding:8px 22px;font-family:inherit;font-weight:700;cursor:pointer;opacity:.5">حفظ القاعدة</button>
        </div>
        <div id="prResult"></div>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const $ = id => ov.querySelector('#' + id);

  const today = new Date(); const plus30 = new Date(today.getTime() + 30 * 86400000);
  $('prFrom').value = isoOf(today); $('prTo').value = isoOf(plus30);
  enhanceDateInput($('prFrom')); enhanceDateInput($('prTo'));

  function say(msg, kind) {
    const el = $('prMsg'); el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
    el.style.color = kind === 'err' ? '#c0392b' : (kind === 'warn' ? '#a3552a' : '#1e8449');
  }
  function resetPreview() {
    preview = null; armed = false;
    $('prResult').innerHTML = '';
    const b = $('prSaveBtn'); b.disabled = true; b.style.opacity = '.5'; b.textContent = 'حفظ القاعدة';
  }
  const scope = () => ov.querySelector('input[name="prScope"]:checked').value;
  const pickedIds = () => [...ov.querySelectorAll('.pr-pick:checked')].map(c => c.value);
  const readRule = () => {
    const sc = scope();
    return {
      from: $('prFrom').value, to: $('prTo').value,
      latePerHour: $('prLate').value === '' ? '' : Number($('prLate').value),
      absencePer: $('prAbs').value === '' ? '' : Number($('prAbs').value),
      lateAbsentAfter: $('prLateAbs').value === '' ? 0 : Number($('prLateAbs').value),
      freeExcuses: $('prFree').value === '' ? 3 : Number($('prFree').value),
      excusedPer: $('prExPer').value === '' ? null : Number($('prExPer').value),
      studentIds: sc === 'selected' ? pickedIds() : null, scope: sc,
    };
  };

  function renderList() {
    const el = $('prList');
    if (!rules.length) { el.innerHTML = '<div style="font-size:12px;color:var(--text-mid);padding:8px 0">لا توجد قواعد محفوظة — الحساب القديم هو المطبّق على كل الجلسات.</div>'; return; }
    el.innerHTML = rules.map(r => {
      const who = r.studentIds ? `${r.studentIds.length} طالبة: ` + r.studentIds.slice(0, 3).map(nameOf).join('، ') + (r.studentIds.length > 3 ? '…' : '') : 'كل الطالبات';
      const confirming = armedDelete === r.id;
      return `<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <div style="flex:1;min-width:220px;font-size:13px">
          <div><strong>${esc(formatGregorian(r.from))}</strong> ← <strong>${esc(formatGregorian(r.to))}</strong>
            <span style="font-size:11px;color:var(--text-mid)">(${esc(formatHijri(r.from))} → ${esc(formatHijri(r.to))})</span></div>
          <div style="font-size:12px;color:var(--text-mid);margin-top:3px">تأخير: ${fmt(r.latePerHour)} درجة/ساعة · غياب: ${fmt(r.absencePer)} درجة${r.lateAbsentAfter ? ` · تأخير ${r.lateAbsentAfter} د في المادة = غياب` : ''} · ${r.freeExcuses ?? 3} اعتذار مجاني${r.excusedPer !== null && r.excusedPer !== undefined ? ` ثم ${fmt(r.excusedPer)} درجة لكل اعتذار` : ''} · ${esc(who)}</div>
        </div>
        <button type="button" data-act="edit" data-id="${esc(r.id)}" style="${BTN}${editing?.id === r.id ? ';background:rgba(201,162,39,0.25)' : ''}">تعديل</button>
        <button type="button" data-act="del" data-id="${esc(r.id)}" style="${BTN};${confirming ? 'background:#c0392b;color:#fff;border-color:#c0392b' : 'color:#c0392b'}">${confirming ? 'تأكيد الحذف' : 'حذف'}</button>
      </div>`;
    }).join('');
  }

  function renderPick() {
    const q = ($('prSearch').value || '').trim();
    const checked = new Set(pickedIds());
    const list = students().filter(s => !q || (s.name || '').includes(q));
    $('prPickList').innerHTML = list.map(s =>
      `<label style="display:flex;gap:8px;align-items:center;padding:4px 0;font-size:13px;cursor:pointer"><input type="checkbox" class="pr-pick" value="${esc(s.id)}" ${checked.has(s.id) ? 'checked' : ''}/> ${esc(s.name)}</label>`).join('')
      || '<div style="font-size:12px;color:var(--text-mid)">لا توجد نتائج</div>';
    updatePickCount();
  }
  function updatePickCount() { $('prPickCount').textContent = `المحدد: ${pickedIds().length}`; }

  // كل جلسات الطالبة لحد آخر الفترة (مش الفترة بس): عدّ الاعتذارات المجانية بيبدأ من أول جلسة
  async function fetchSessions(ids, to) {
    const out = new Map();
    for (let i = 0; i < ids.length; i += 10) {
      await Promise.all(ids.slice(i, i + 10).map(async id => {
        const snap = await getDocs(query(collection(db, 'students', id, 'sessions'), where('date', '<=', to)));
        out.set(id, snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }));
    }
    return out;
  }

  function resetForm() {
    editing = null;
    $('prFormTitle').textContent = 'قاعدة جديدة'; $('prCancelEdit').style.display = 'none';
    $('prFrom').value = isoOf(new Date()); $('prTo').value = isoOf(new Date(Date.now() + 30 * 86400000));
    $('prFrom')._dualPicker?.refresh(); $('prTo')._dualPicker?.refresh();
    $('prLate').value = '0.2'; $('prAbs').value = '0'; $('prLateAbs').value = '0'; $('prFree').value = '3'; $('prExPer').value = '';
    ov.querySelector('input[name="prScope"][value="all"]').checked = true; $('prPick').style.display = 'none';
  }
  function startEdit(id) {
    const r = rules.find(x => x.id === id); if (!r) return;
    editing = { id }; resetPreview(); say('');
    $('prFormTitle').textContent = 'تعديل قاعدة'; $('prCancelEdit').style.display = '';
    $('prFrom').value = r.from; $('prTo').value = r.to; $('prFrom')._dualPicker?.refresh(); $('prTo')._dualPicker?.refresh();
    $('prLate').value = r.latePerHour; $('prAbs').value = r.absencePer; $('prLateAbs').value = r.lateAbsentAfter || 0;
    $('prFree').value = r.freeExcuses ?? 3; $('prExPer').value = r.excusedPer ?? '';
    const sel = r.studentIds ? 'selected' : 'all';
    ov.querySelector(`input[name="prScope"][value="${sel}"]`).checked = true;
    $('prPick').style.display = sel === 'selected' ? 'block' : 'none';
    if (sel === 'selected') { renderPick(); ov.querySelectorAll('.pr-pick').forEach(c => { c.checked = r.studentIds.includes(c.value); }); updatePickCount(); }
    renderList();
    $('prFormTitle').scrollIntoView?.({ block: 'center' });
  }

  async function doPreview() {
    resetPreview(); say('');
    const rule = readRule();
    const err = validateRule(rule);
    if (err) { say(err, 'err'); return; }
    const btn = $('prPreviewBtn'); btn.disabled = true; btn.textContent = 'جارٍ الحساب...';
    try {
      // عند التعديل: الجلسات المتأثرة هي اللي في الفترة القديمة أو الجديدة، وطالبات النسخة القديمة أو الجديدة
      const old = editing ? rules.find(x => x.id === editing.id) : null;
      if (editing && !old) throw new Error('القاعدة دي اتحذفت — اضغطي إلغاء التعديل');
      const range = old ? { from: rule.from < old.from ? rule.from : old.from, to: rule.to > old.to ? rule.to : old.to } : { from: rule.from, to: rule.to };
      const affected = (!rule.studentIds || (old && !old.studentIds)) ? null : [...new Set([...rule.studentIds, ...((old && old.studentIds) || [])])];
      const targets = affected ? students().filter(s => affected.includes(s.id)) : students();
      const sess = await fetchSessions(targets.map(s => s.id), range.to);
      const candidate = { ...rule, id: old ? old.id : 'preview', createdAt: old ? old.createdAt : Date.now() + 1 };
      const afterRules = old ? rules.map(x => x.id === old.id ? candidate : x) : [...rules, candidate];
      const rows = []; let sessionsInRange = 0;
      targets.forEach(s => {
        const list = sess.get(s.id) || [];
        const inRange = list.filter(x => x.date >= range.from && x.date <= range.to);
        if (!inRange.length) return;
        sessionsInRange += inRange.length;
        const before = totalDeduction(list, s.id, rules, { range });
        const after  = totalDeduction(list, s.id, afterRules, { range });
        rows.push({ name: s.name, sessions: inRange.length, lateMinutes: after.lateMinutes, absences: after.absences, excusedBeyond: after.excusedBeyond, lateAbsences: after.lateAbsences, before: before.total, after: after.total });
      });
      preview = { rule, rows, sessionsInRange, editId: old ? old.id : null };
      const sumBefore = rows.reduce((a, r) => a + r.before, 0), sumAfter = rows.reduce((a, r) => a + r.after, 0);
      const future = rule.to > todayISO();
      $('prResult').innerHTML = `
        <div style="font-weight:700;font-size:13px;margin-bottom:6px">معاينة الأثر (للقراءة فقط — لم يُحفظ أي شيء)</div>
        ${rows.length ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
          <thead><tr style="background:var(--beige2)"><th style="text-align:right;padding:6px 8px">الطالبة</th><th>جلسات</th><th>دقائق تأخير</th><th>غيابات</th><th>اعتذار بعد الثالث</th><th>غياب بسبب التأخير</th><th>الخصم الحالي</th><th>بعد القاعدة</th><th>الفرق</th></tr></thead>
          <tbody>${rows.map(r => `<tr style="border-bottom:1px solid var(--border)"><td style="padding:5px 8px">${esc(r.name)}</td>
            <td style="text-align:center">${r.sessions}</td><td style="text-align:center">${r.lateMinutes}</td><td style="text-align:center">${r.absences}</td><td style="text-align:center">${r.excusedBeyond || 0}</td><td style="text-align:center">${r.lateAbsences || 0}</td>
            <td style="text-align:center">${fmt(r.before)}</td><td style="text-align:center">${fmt(r.after)}</td>
            <td style="text-align:center;font-weight:700;color:${r.after - r.before > 1e-9 ? '#c0392b' : (r.after - r.before < -1e-9 ? '#1e8449' : 'inherit')}">${r.after - r.before > 0 ? '+' : ''}${fmt(r.after - r.before)}</td></tr>`).join('')}
            <tr style="font-weight:700;background:var(--beige2)"><td style="padding:6px 8px">الإجمالي</td><td colspan="5"></td><td style="text-align:center">${fmt(sumBefore)}</td><td style="text-align:center">${fmt(sumAfter)}</td><td style="text-align:center">${fmt(sumAfter - sumBefore)}</td></tr></tbody></table></div>`
          : '<div style="font-size:13px;color:var(--text-mid)">لا توجد جلسات مسجلة في هذه الفترة حالياً — القاعدة هتتطبق على الجلسات اللي هتتسجل فيها بعد كده.</div>'}
        ${future ? '<div style="font-size:12px;color:var(--text-mid);margin-top:8px">الجلسات اللي هتتسجل في الفترة دي بعد كده هتتحسب بالقاعدة تلقائياً.</div>' : ''}`;
      if (sessionsInRange > 0) say(`⚠️ الفترة دي فيها ${sessionsInRange} جلسة مسجلة بالفعل، ودرجات الطالبات المذكورة فوق هتتغير بعد الحفظ. جلسات خارج الفترة ما بتتأثرش.`, 'warn');
      const b = $('prSaveBtn'); b.disabled = false; b.style.opacity = '1';
    } catch (e) {
      console.error(e); say('تعذّرت المعاينة: ' + (e?.message || e), 'err');
    } finally { btn.disabled = false; btn.textContent = '👁 معاينة الأثر'; }
  }

  async function doSave() {
    if (!preview) return;
    if (preview.sessionsInRange > 0 && !armed) {
      armed = true; $('prSaveBtn').textContent = `تأكيد الحفظ — هتتغير درجات جلسات موجودة (${preview.sessionsInRange})`; return;
    }
    const b = $('prSaveBtn'); b.disabled = true; b.textContent = 'جارٍ الحفظ...';
    try {
      const fresh = await loadPenaltyRules(db, { force: true });
      const r = preview.rule;
      const fields = { from: r.from, to: r.to, latePerHour: r.latePerHour, absencePer: r.absencePer, lateAbsentAfter: r.lateAbsentAfter || 0,
                       freeExcuses: r.freeExcuses, excusedPer: r.excusedPer, studentIds: r.studentIds };
      let next;
      if (preview.editId) {
        const idx = fresh.findIndex(x => x.id === preview.editId);
        if (idx < 0) throw new Error('القاعدة دي اتحذفت من جهاز تاني');
        next = fresh.map((x, i) => i === idx ? { ...x, ...fields } : x);       // نفس الـ id ونفس ترتيب الأولوية
      } else {
        next = [...fresh, { id: 'r' + Date.now().toString(36), ...fields, createdAt: Date.now(), createdBy: uid || null }];
      }
      const wasEdit = !!preview.editId;
      rules = await savePenaltyRules(db, next, uid);
      resetForm(); resetPreview(); renderList(); say(wasEdit ? '✅ تم تعديل القاعدة' : '✅ تم حفظ القاعدة');
      onChanged?.();
    } catch (e) {
      console.error(e);
      say('تعذّر الحفظ: ' + (e?.code === 'permission-denied' ? 'لا توجد صلاحية — انشري قواعد Firestore الجديدة أولاً.' : (e?.message || e)), 'err');
      b.disabled = false; b.textContent = 'حفظ القاعدة';
    }
  }

  async function doDelete(id) {
    if (armedDelete !== id) { armedDelete = id; renderList(); return; }
    armedDelete = null;
    try {
      const fresh = await loadPenaltyRules(db, { force: true });
      rules = await savePenaltyRules(db, fresh.filter(r => r.id !== id), uid);
      if (editing?.id === id) resetForm();
      renderList(); say('تم حذف القاعدة — الجلسات اللي كانت فيها رجعت للحساب القديم'); onChanged?.();
    } catch (e) { say('تعذّر الحذف: ' + (e?.code === 'permission-denied' ? 'لا توجد صلاحية' : (e?.message || e)), 'err'); renderList(); }
  }

  ov.addEventListener('click', e => {
    if (e.target === ov) { ov.remove(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') ov.remove();
    else if (act === 'preview') doPreview();
    else if (act === 'save') doSave();
    else if (act === 'del') doDelete(b.dataset.id);
    else if (act === 'edit') startEdit(b.dataset.id);
    else if (act === 'cancel-edit') { resetForm(); resetPreview(); say(''); renderList(); }
    else if (act === 'pick-all')  { ov.querySelectorAll('.pr-pick').forEach(c => { c.checked = true; }); updatePickCount(); resetPreview(); }
    else if (act === 'pick-none') { ov.querySelectorAll('.pr-pick').forEach(c => { c.checked = false; }); updatePickCount(); resetPreview(); }
  });
  ov.addEventListener('change', e => {
    if (e.target.name === 'prScope') { $('prPick').style.display = e.target.value === 'selected' ? 'block' : 'none'; if (e.target.value === 'selected') renderPick(); }
    if (e.target.classList.contains('pr-pick')) updatePickCount();
    if (e.target.closest('.dual-date') || ['prFrom', 'prTo', 'prLate', 'prAbs', 'prLateAbs', 'prFree', 'prExPer'].includes(e.target.id) || e.target.name === 'prScope' || e.target.classList.contains('pr-pick')) resetPreview();
  });
  ov.addEventListener('input', e => {
    if (e.target.id === 'prSearch') renderPick();
    else if (['prLate', 'prAbs', 'prLateAbs', 'prFree', 'prExPer'].includes(e.target.id)) resetPreview();
  });

  loadPenaltyRules(db, { force: true }).then(r => { rules = r; renderList(); });
  renderList();
  return ov;
}
