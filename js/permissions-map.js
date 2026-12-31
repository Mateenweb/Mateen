// permissions-map.js — خريطة الصلاحيات (للأدمن فقط) — قابلة للتعديل والتطبيق الفعلي
// الجداول الأصلية في access-config.js. عند الحفظ:
//  - settings/permissionsMap: الجداول كما عدّلتيها (للعرض)
//  - settings/accessConfig: قائمة الحجب الفعلية (blockPages للصفحات عبر nav.js، deny للبيانات عبر قواعد Firestore)
// الحجب فقط (إيقاف صلاحية موجودة). منح صلاحية جديدة محتاج تعديل كود/قواعد. الإدارة لا تُحجب أبدًا.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, getDoc, writeBatch } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { ROLE_LABELS as ROLES, Y, N, P, defaultState, mergeSaved, pageCellLocked, dataCellState, buildConfig, baseOfPage } from "./access-config.js";

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app), db = getFirestore(app);
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = x => JSON.parse(JSON.stringify(x));
const mapRef = () => doc(db, 'settings', 'permissionsMap'), cfgRef = () => doc(db, 'settings', 'accessConfig');

let state = defaultState(), edit = false, savedAt = null, saving = false, enforced = null, backup = null;

async function load() {
  try {
    const [m, c] = await Promise.all([getDoc(mapRef()), getDoc(cfgRef())]);
    if (m.exists()) { state = mergeSaved(m.data()); savedAt = m.data().updatedAt || null; }
    enforced = c.exists() ? c.data() : null;
  } catch (e) { console.warn('permissionsMap load', e); }
}

// ---------- العرض ----------
const TH = 'padding:7px 8px;border:1px solid #e6e0d0;white-space:nowrap';
const TD = 'padding:6px 8px;border:1px solid #eee';
const IN = 'width:100%;padding:4px 6px;border:1px solid #d8d2c0;border-radius:6px;font-family:inherit;font-size:12px';
const tbl = (head, rows) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
  <thead><tr style="background:#f3efe2">${head.map(h => `<th style="${TH}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

const isDefault = (k, rows) => !!k;
function ctl(kind, i, n, canDel) {
  return `<td style="${TD};white-space:nowrap;text-align:center">
    <button class="lv-btn alt" data-act="up" data-k="${kind}" data-i="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
    <button class="lv-btn alt" data-act="down" data-k="${kind}" data-i="${i}" ${i === n - 1 ? 'disabled' : ''}>↓</button>
    ${canDel ? `<button class="lv-btn alt" data-act="del" data-k="${kind}" data-i="${i}" style="color:#b91c1c">🗑</button>` : ''}</td>`;
}
function pageCell(p, i, j, v) {
  const locked = pageCellLocked(p, j), base = baseOfPage(p.k);
  const blocked = base && base[3][j] !== N && v === N && !locked;
  if (!edit) return `<td style="${TD};text-align:center${blocked ? ';background:#fef2f2' : ''}">${esc(v)}${blocked ? '<div style="font-size:9px;color:#b91c1c">محجوبة</div>' : ''}</td>`;
  const opts = [Y, P, N]; if (!opts.includes(v)) opts.push(v);
  const onlyN = base && base[3][j] === N && j > 0;     // أساسها "—": ما ينفعش تتفتح من هنا
  return `<td style="${TD};text-align:center"><select data-k="pages" data-i="${i}" data-f="r${j}" style="${IN};width:auto" ${locked ? 'disabled title="مقفولة"' : ''}>${(onlyN ? [N] : opts).map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></td>`;
}
function pageRow(p, i, n) {
  const canDel = !baseOfPage(p.k);
  if (!edit) return `<tr><td style="${TD}"><b>${esc(p.t)}</b><div style="font-size:10px;color:#6b7280;direction:ltr;text-align:right">${esc(p.f)}</div></td>${p.r.map((v, j) => pageCell(p, i, j, v)).join('')}<td style="${TD};color:#6b7280">${esc(p.n)}</td></tr>`;
  return `<tr><td style="${TD};min-width:170px"><input data-k="pages" data-i="${i}" data-f="t" value="${esc(p.t)}" style="${IN};font-weight:700"/>
      <input data-k="pages" data-i="${i}" data-f="f" value="${esc(p.f)}" ${canDel ? '' : 'readonly'} style="${IN};direction:ltr;margin-top:4px;font-size:11px"/></td>
    ${p.r.map((v, j) => pageCell(p, i, j, v)).join('')}
    <td style="${TD};min-width:200px"><textarea data-k="pages" data-i="${i}" data-f="n" rows="2" style="${IN}">${esc(p.n)}</textarea></td>${ctl('pages', i, n, canDel)}</tr>`;
}
function dataCell(d, i, j, c) {
  const s = dataCellState(d, j);
  if (!edit) {
    const cut = [];
    if (!s.docOnly && s.baseR && s.canR && !c.r) cut.push('قراءة');
    if (!s.docOnly && s.baseW && s.canW && !c.w) cut.push('كتابة');
    return `<td style="${TD};text-align:center;font-size:11px${cut.length ? ';background:#fef2f2' : ''}">${esc(c.x)}${cut.length ? `<div style="font-size:9px;color:#b91c1c">محجوب: ${cut.join(' + ')}</div>` : ''}</td>`;
  }
  const cb = (f, lab, on, ok) => `<label style="font-size:10px;margin-left:6px;${ok ? '' : 'opacity:.4'}"><input type="checkbox" data-k="data" data-i="${i}" data-f="${f}${j}" ${on ? 'checked' : ''} ${ok ? '' : 'disabled'}/> ${lab}</label>`;
  return `<td style="${TD};min-width:110px"><input data-k="data" data-i="${i}" data-f="x${j}" value="${esc(c.x)}" style="${IN};font-size:11px"/>
    ${s.docOnly ? '' : `<div style="margin-top:3px;white-space:nowrap">${cb('c', 'قراءة', c.r, s.canR)}${cb('w', 'كتابة', c.w, s.canW)}</div>`}</td>`;
}
function dataRow(d, i, n) {
  const canDel = !d.k && !baseOfPage(d.k);
  const isCustom = !d.k;
  if (!edit) return `<tr><td style="${TD}"><b>${esc(d.t)}</b></td>${d.r.map((c, j) => dataCell(d, i, j, c)).join('')}<td style="${TD};color:#6b7280">${esc(d.n)}</td></tr>`;
  return `<tr><td style="${TD};min-width:150px"><input data-k="data" data-i="${i}" data-f="t" value="${esc(d.t)}" style="${IN};font-weight:700"/></td>
    ${d.r.map((c, j) => dataCell(d, i, j, c)).join('')}
    <td style="${TD};min-width:200px"><textarea data-k="data" data-i="${i}" data-f="n" rows="2" style="${IN}">${esc(d.n)}</textarea></td>${ctl('data', i, n, isCustom)}</tr>`;
}

function enforcedSummary() {
  if (!enforced) return 'لا يوجد حجب مفعّل حاليًا (كل شيء زي الأصل).';
  const bp = Object.entries(enforced.blockPages || {}), dn = Object.entries(enforced.deny || {});
  const pages = bp.map(([id, roles]) => `${esc(id)} ← ${roles.map(esc).join('، ')}`).join(' · ') || 'لا شيء';
  const data = dn.map(([k, o]) => `${esc(k)}: ${['read', 'write'].filter(x => (o[x] || []).length).map(x => (x === 'read' ? 'قراءة' : 'كتابة') + ' (' + o[x].map(esc).join('، ') + ')').join(' ')}`).join(' · ') || 'لا شيء';
  return `<b>صفحات محجوبة:</b> ${pages}<br><b>بيانات محجوبة:</b> ${data}`;
}

function render() {
  const ex = edit ? ['إجراء'] : [];
  const when = savedAt ? new Date(savedAt).toLocaleString('ar-EG') : null;
  $app.innerHTML = `
    <div class="lv-card"><div class="lv-top"><div class="lv-name">كيف تقرئي الجداول</div>
      <div>${edit
        ? `<button class="lv-btn" data-act="save" ${saving ? 'disabled' : ''}>💾 حفظ وتطبيق</button> <button class="lv-btn alt" data-act="cancel">إلغاء</button>`
        : `<button class="lv-btn" data-act="edit">✏️ تعديل الصلاحيات</button>`}</div></div>
      <div class="lv-sub" style="line-height:1.9;margin-top:6px">
        ${Y} مفتوحة · ${P} مفتوحة بشروط · ${N} غير مفتوحة. الخلايا المحجوبة بتظهر بخلفية حمرا.<br>
        <b style="color:#b45309">التعديل بيشتغل فعليًا في الاتجاه ده: تقدري توقفي صلاحية موجودة (تحجبيها). الإدارة ما بتتحجبش أبدًا. الخانات الباهتة/المقفولة معناها إنها مش مفتوحة أصلًا أو ما ينفعش تتحجب، ومنحها من هنا مش ممكن (محتاج تعديل في الكود أو القواعد).</b><br>
        صفحات الحجب تشتغل خلال دقايق. حجب البيانات يشتغل بعد نشر القواعد المحدّثة من Firebase Console.<br>
        ${when ? `آخر حفظ: ${esc(when)}` : 'النسخة الحالية هي الأصلية.'}
        ${edit ? '' : ` · <a href="#" data-act="reset">استرجاع الأصل وإلغاء كل الحجب</a>`}
      </div></div>
    <div class="lv-card"><div class="lv-name">المفعّل حاليًا</div><div class="lv-sub" style="margin-top:6px;line-height:1.9">${enforcedSummary()}</div></div>
    <div class="lv-card"><div class="lv-name">1) الصفحات: مين يفتح إيه</div>
      <div class="lv-body">${tbl(['الصفحة', ...ROLES, 'ملاحظة', ...ex], state.pages.map((p, i) => pageRow(p, i, state.pages.length)))}</div>
      ${edit ? '<div style="margin-top:8px"><button class="lv-btn alt" data-act="add" data-k="pages">+ صف توثيقي جديد</button></div>' : ''}</div>
    <div class="lv-card"><div class="lv-name">2) البيانات: مين يقرأ ويكتب إيه</div>
      <div class="lv-body">${tbl(['البيانات', ...ROLES, 'ملاحظة', ...ex], state.data.map((d, i) => dataRow(d, i, state.data.length)))}</div>
      ${edit ? '<div style="margin-top:8px"><button class="lv-btn alt" data-act="add" data-k="data">+ صف توثيقي جديد</button></div>' : ''}
      <div class="lv-sub" style="margin-top:8px">أصدقاء متين = student، بنات متين = mateen. الحساب لازم يكون مفعّل (status=active). الصفوف الجديدة توثيقية فقط (ما بتأثرش على النظام).</div></div>`;
}

// ---------- التفاعل ----------
$app.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k; if (!k) return;
  const row = state[k][+t.dataset.i], f = t.dataset.f;
  if (k === 'pages') { if (/^r\d$/.test(f)) row.r[+f[1]] = t.value; else row[f] = t.value; }
  else {
    if (f === 't' || f === 'n') row[f] = t.value;
    else { const j = +f[1], c = row.r[j]; if (f[0] === 'x') c.x = t.value; else if (f[0] === 'c') c.r = t.checked; else if (f[0] === 'w') c.w = t.checked; }
  }
});
const blank = k => k === 'pages' ? { k: '', t: '', f: '', r: ROLES.map(() => N), n: '' } : { k: '', t: '', n: '', r: ROLES.map(() => ({ r: false, w: false, x: N })) };
const countCfg = c => Object.values(c.blockPages).reduce((a, r) => a + r.length, 0) + Object.values(c.deny).reduce((a, o) => a + (o.read || []).length + (o.write || []).length, 0);

$app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, k = b.dataset.k, i = +b.dataset.i;
  if (act !== 'up' && act !== 'down' && b.tagName === 'A') e.preventDefault();
  if (act === 'edit') { backup = clone(state); edit = true; render(); }
  else if (act === 'cancel') { state = backup || state; edit = false; render(); }
  else if (act === 'add') { state[k].push(blank(k)); render(); }
  else if (act === 'del') { if (confirm('حذف الصف؟')) { state[k].splice(i, 1); render(); } }
  else if (act === 'up' && i > 0) { [state[k][i - 1], state[k][i]] = [state[k][i], state[k][i - 1]]; render(); }
  else if (act === 'down' && i < state[k].length - 1) { [state[k][i + 1], state[k][i]] = [state[k][i], state[k][i + 1]]; render(); }
  else if (act === 'save') {
    state.pages = state.pages.filter(p => p.t.trim()); state.data = state.data.filter(p => p.t.trim());
    const cfg = buildConfig(state), n = countCfg(cfg);
    if (!confirm(n ? `هيتفعّل حجب ${n} صلاحية (صفحات/بيانات). الإدارة مش هتتأثر. تكمّلي؟` : 'مفيش أي حجب في النسخة دي، وهيتم إلغاء أي حجب مفعّل قبل كده. تكمّلي؟')) return;
    saving = true; render();
    try {
      const at = Date.now(), by = auth.currentUser?.email || '';
      const batch = writeBatch(db);
      batch.set(cfgRef(), { blockPages: cfg.blockPages, deny: cfg.deny, updatedAt: at, by });
      batch.set(mapRef(), { v: 2, pages: state.pages, data: state.data, updatedAt: at, by });
      await batch.commit();
      savedAt = at; enforced = { ...cfg, updatedAt: at }; edit = false; backup = null;
    } catch (err) { alert('تعذّر الحفظ: ' + (err.code || err.message) + '\n(لو permission-denied: انشري القواعد المحدّثة من Firebase Console الأول)'); }
    saving = false; render();
  }
  else if (act === 'reset') {
    if (!confirm('هترجعي الجداول للأصل وتتلغي كل الحجب. متأكدة؟')) return;
    try {
      const batch = writeBatch(db); batch.delete(mapRef()); batch.delete(cfgRef()); await batch.commit();
      state = defaultState(); savedAt = null; enforced = null; render();
    } catch (err) { alert('تعذّر الاسترجاع: ' + (err.code || err.message)); }
  }
});

onAuthStateChanged(auth, async user => {
  if (!user) { $app.innerHTML = '<div class="lv-card" style="text-align:center">سجّلي الدخول أولاً.</div>'; return; }
  try {
    const me = await getDoc(doc(db, 'users', user.uid));
    if (!me.exists() || me.data().role !== 'admin') { $app.innerHTML = '<div class="lv-card" style="text-align:center">هذه الصفحة للإدارة فقط.</div>'; return; }
    await load(); render();
  } catch (e) { $app.innerHTML = '<div class="lv-card" style="text-align:center">تعذّر التحميل: ' + esc(e.message) + '</div>'; }
});
