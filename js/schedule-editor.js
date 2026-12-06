// ===========================
//  Weekly schedule editor modal (DOM only). Used by the admin.
//  openScheduleEditor({ subjects, days, onSave })
//    subjects: all subject names;  days: { day: [subjects] };  onSave(days) -> Promise
// ===========================
const WEEK_DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

export function openScheduleEditor({ subjects, days, onSave }) {
  document.getElementById('scheduleEditorModal')?.remove();
  const list = [...new Set([...(subjects || []), ...Object.values(days || {}).flat()])];

  const ov = document.createElement('div');
  ov.id = 'scheduleEditorModal';
  ov.className = 'modal-overlay';
  ov.style.cssText = 'display:flex;z-index:10000';
  ov.innerHTML = `
    <div class="modal-box" style="max-width:640px;width:95vw">
      <div class="modal-head">
        <span class="m-title m-title-amber">⚙️ جدول مواد الأيام</span>
        <button type="button" class="m-close" data-act="close">✕</button>
      </div>
      <div class="modal-body">
        <p style="font-size:12px;color:var(--text-mid);margin:0 0 12px">
          حددي المواد المجدولة لكل يوم. المواد المجدولة تظهر أولاً ومعلّمة بـ 📅 في تسجيل الحضور،
          وباقي المواد تظل متاحة للتسجيل.
        </p>
        <div style="overflow-x:auto">
          <table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr>
              <th style="text-align:right;padding:6px 8px;border-bottom:1px solid var(--border)">اليوم</th>
              ${list.map(s => `<th style="padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap"></th>`).join('')}
            </tr></thead>
            <tbody>
              ${WEEK_DAYS.map(d => `<tr data-day="${d}">
                <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-weight:600">${d}</td>
                ${list.map(() => `<td style="text-align:center;padding:6px 8px;border-bottom:1px solid var(--border)"><input type="checkbox" style="width:16px;height:16px;cursor:pointer"/></td>`).join('')}
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div data-role="err" style="display:none;color:#c0392b;font-size:13px;margin-top:10px"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px">
          <button type="button" data-act="close" style="background:var(--beige2);border:1px solid var(--border);border-radius:8px;padding:9px 20px;font-family:inherit;cursor:pointer">إلغاء</button>
          <button type="button" data-act="save" style="background:linear-gradient(135deg,#2c1a0e,#5c3d2e);color:#e8c96a;border:none;border-radius:8px;padding:9px 24px;font-family:inherit;font-weight:700;cursor:pointer">حفظ الجدول</button>
        </div>
      </div>
    </div>`;

  // subject names go in via textContent / dataset so they can never inject markup
  const ths = ov.querySelectorAll('thead th');
  list.forEach((s, i) => { ths[i + 1].textContent = s; });
  ov.querySelectorAll('tbody tr').forEach(tr => {
    const checked = (days || {})[tr.dataset.day] || [];
    tr.querySelectorAll('input').forEach((cb, i) => { cb.dataset.subject = list[i]; cb.checked = checked.includes(list[i]); });
  });

  const close = () => ov.remove();
  ov.addEventListener('click', async e => {
    if (e.target === ov || e.target.closest('[data-act="close"]')) { close(); return; }
    const saveBtn = e.target.closest('[data-act="save"]');
    if (!saveBtn) return;
    const out = {};
    ov.querySelectorAll('tbody tr').forEach(tr => {
      const picked = [...tr.querySelectorAll('input:checked')].map(cb => cb.dataset.subject);
      if (picked.length) out[tr.dataset.day] = picked;
    });
    const err = ov.querySelector('[data-role="err"]');
    saveBtn.disabled = true; err.style.display = 'none';
    try { await onSave(out); close(); }
    catch (ex) {
      err.textContent = 'تعذّر الحفظ: ' + (ex?.code === 'permission-denied' ? 'لا توجد صلاحية (انشري قواعد Firestore الجديدة أولاً).' : (ex?.message || ex));
      err.style.display = 'block'; saveBtn.disabled = false;
    }
  });
  document.body.appendChild(ov);
  return ov;
}
