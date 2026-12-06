// ===========================
//  Dual date picker: Gregorian <input type="date"> + Hijri selects
//  enhanceDateInput(input) keeps input.value as Gregorian "YYYY-MM-DD"
//  (the format every other page expects) and fires a normal 'change' event.
// ===========================
import { HIJRI_MONTHS, isoToHijri, hijriToIso, currentHijriYear, formatHijri, formatGregorian } from './hijri-date.js';

const MODE_KEY = 'mateenDateMode';
const SEL_STYLE = 'border:1px solid var(--border,#ddd);border-radius:8px;padding:8px 6px;font-family:inherit;font-size:13px;min-width:0;flex:1';

function savedMode() { try { return localStorage.getItem(MODE_KEY) === 'hijri' ? 'hijri' : 'greg'; } catch (e) { return 'greg'; } }
function saveMode(m)  { try { localStorage.setItem(MODE_KEY, m); } catch (e) { /* ignore */ } }

export function enhanceDateInput(input) {
  if (!input || input._dualPicker) return input?._dualPicker;

  const wrap = document.createElement('div');
  wrap.className = 'dual-date';
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%';

  const toggle = document.createElement('div');
  toggle.style.cssText = 'display:flex;gap:4px';
  const btnG = document.createElement('button');
  const btnH = document.createElement('button');
  [[btnG, 'ميلادي'], [btnH, 'هجري']].forEach(([b, t]) => {
    b.type = 'button'; b.textContent = t;
    b.style.cssText = 'flex:1;font-size:12px;border-radius:6px;padding:4px 8px;cursor:pointer;font-family:inherit;border:1px solid var(--border,#ddd)';
  });
  toggle.append(btnG, btnH);

  const hijriRow = document.createElement('div');
  hijriRow.style.cssText = 'display:none;gap:4px';
  const selD = document.createElement('select');
  const selM = document.createElement('select');
  const selY = document.createElement('select');
  [selD, selM, selY].forEach(s => { s.style.cssText = SEL_STYLE; });
  selD.setAttribute('aria-label', 'اليوم الهجري');
  selM.setAttribute('aria-label', 'الشهر الهجري');
  selY.setAttribute('aria-label', 'السنة الهجرية');
  for (let d = 1; d <= 30; d++) selD.add(new Option(String(d), String(d)));
  HIJRI_MONTHS.forEach((n, i) => selM.add(new Option(n, String(i + 1))));
  const cy = currentHijriYear();
  for (let y = cy - 5; y <= cy + 2; y++) selY.add(new Option(String(y), String(y)));
  hijriRow.append(selD, selM, selY);

  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11px;color:var(--text-mid,#777);min-height:14px';
  hint.setAttribute('aria-live', 'polite');

  input.parentNode.insertBefore(wrap, input);
  wrap.append(toggle, input, hijriRow, hint);

  let mode = savedMode();

  function paintToggle() {
    [[btnG, 'greg'], [btnH, 'hijri']].forEach(([b, m]) => {
      const on = mode === m;
      b.style.background = on ? 'var(--green-dark,#2c5f2d)' : 'var(--beige2,#f4ede0)';
      b.style.color = on ? '#fff' : 'inherit';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    input.style.display = mode === 'greg' ? '' : 'none';
    hijriRow.style.display = mode === 'hijri' ? 'flex' : 'none';
  }

  function fillHijriFromInput() {
    const h = isoToHijri(input.value);
    if (!h) return;
    if (![...selY.options].some(o => +o.value === h.y)) selY.add(new Option(String(h.y), String(h.y)));
    selD.value = String(h.d); selM.value = String(h.m); selY.value = String(h.y);
  }

  function paintHint() {
    if (!input.value) { hint.textContent = ''; return; }
    hint.textContent = mode === 'greg'
      ? 'الموافق: ' + formatHijri(input.value)
      : 'الموافق: ' + formatGregorian(input.value);
  }

  function refresh() { fillHijriFromInput(); paintToggle(); paintHint(); }

  function onHijriChange() {
    let iso = hijriToIso(selY.value, selM.value, selD.value);
    if (!iso && +selD.value === 30) {            // this Hijri month has only 29 days
      selD.value = '29';
      iso = hijriToIso(selY.value, selM.value, 29);
    }
    if (!iso) return;
    input.value = iso;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    paintHint();
  }

  btnG.addEventListener('click', () => { mode = 'greg';  saveMode(mode); refresh(); });
  btnH.addEventListener('click', () => { mode = 'hijri'; saveMode(mode); refresh(); });
  [selD, selM, selY].forEach(s => s.addEventListener('change', onHijriChange));
  input.addEventListener('change', refresh);

  const api = { refresh, get mode() { return mode; } };
  input._dualPicker = api;
  refresh();
  return api;
}
