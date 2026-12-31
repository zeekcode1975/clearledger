import { escapeHtml, formatDate, round2, todayStr, apiRequest } from '../api.js';
import { PAYSLIP_FIELDS, PAY_FREQUENCIES } from './config.js';
import { clearDraft, closeModal, getDatePeriods, getPeriodDates, loadDraft, money, openModal, packSalaryNotes, salaryFactor, saveDraft, splitSalaryNotes, toast, withBusyButton } from './helpers.js';
import { bulk, refreshAllData, renderCurrentView } from './navigation.js';
import { els, state } from './state.js';

// Temporary name of the optional "scan / import a payslip" button. Rename it here whenever you like.
const IMPORT_BUTTON_LABEL = 'Scan Payslip';

// ============================================================================
// 6. VIEW 2 — SALARY & BASIC PAY
// ============================================================================
export function renderSalaryView() {
  const sum = (arr, key) => arr.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const delMode = bulk.isBulkMode('salary');
  const copyMode = bulk.isBulkCopyMode('salary');
  const selecting = delMode || copyMode;
  const salaryIds = state.salaries.map((r) => r.id);

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Salary &amp; Payslip Register</h3>
          <p class="card-subtitle">Complete history of basic pay, allowances, bonuses, and payroll deductions</p>
        </div>
        <div class="header-actions">
          ${bulk.renderCopyControls('salary', salaryIds.length)}
          ${bulk.renderDeleteControls('salary', salaryIds.length)}
          <button type="button" class="btn btn-primary" id="add-salary-btn">+ Add Salary / Payslip</button>
        </div>
      </div>

      <div class="table-wrap">
        ${
          state.salaries.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${
                    delMode
                      ? '<th data-nosort class="col-check"><input type="checkbox" data-bulk-master="salary" aria-label="Select all salaries" /></th>'
                      : copyMode
                        ? '<th data-nosort class="col-check"><input type="checkbox" data-copy-master="salary" aria-label="Select all salaries to copy" /></th>'
                        : ''
                  }
                  <th>Pay Date</th>
                  <th>Date Period &amp; Employer</th>
                  <th class="num">Basic Pay</th>
                  <th class="num">Allow./OT/Bonus</th>
                  <th class="num">Gross Pay</th>
                  <th class="num">Deductions</th>
                  <th class="num">Net Pay</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${state.salaries
                  .map((r) => {
                    const extras = Number(r.allowances) + Number(r.overtime_pay) + Number(r.bonuses) + Number(r.other_income);
                    return `
                    <tr>
                      ${
                        delMode
                          ? `<td><input type="checkbox" data-bulk-cb="salary" data-bulk-id="${r.id}" ${state.bulkDelete.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary" /></td>`
                          : copyMode
                            ? `<td><input type="checkbox" data-copy-cb="salary" data-copy-id="${r.id}" ${state.bulkCopy.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary to copy" /></td>`
                            : ''
                      }
                      <td><strong>${escapeHtml(formatDate(r.pay_date))}</strong><div class="cell-sub">${escapeHtml(r.pay_frequency)}</div></td>
                      <td><strong>${escapeHtml(r.period_label)}</strong><div class="cell-sub">${escapeHtml(r.employer || '—')}</div></td>
                      <td class="num">${escapeHtml(money(r.basic_pay))}</td>
                      <td class="num">${escapeHtml(money(extras))}</td>
                      <td class="num"><strong>${escapeHtml(money(r.gross_pay))}</strong></td>
                      <td class="num text-crimson">-${escapeHtml(money(r.total_deductions))}</td>
                      <td class="num text-emerald"><strong>${escapeHtml(money(r.net_pay))}</strong></td>
                      <td class="num">
                        <div class="row-actions">
                          <button type="button" class="btn btn-ghost btn-sm" data-slip="${r.id}">Payslip</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-salary="${r.id}">Edit</button>
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="${selecting ? 3 : 2}">All Recorded Payroll Totals (${state.salaries.length} entries)</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay') - sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay')))}</td>
                  <td class="num text-crimson">-${escapeHtml(money(sum(state.salaries, 'total_deductions')))}</td>
                  <td class="num text-emerald">${escapeHtml(money(sum(state.salaries, 'net_pay')))}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>`
            : '<div class="empty-state"><strong>No salary records yet</strong>Click "+ Add Salary / Payslip" to record your basic pay and deductions.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('add-salary-btn').addEventListener('click', () => openSalaryModal());
  bulk.bindCopyControls('salary', state.salaries);
  bulk.bindDeleteControls('salary', salaryIds);

  els.mainContent.querySelectorAll('[data-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(btn.dataset.slip));
      if (rec) openPayslipPreview(rec);
    });
  });

  els.mainContent.querySelectorAll('[data-edit-salary]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(btn.dataset.editSalary));
      if (rec) openSalaryModal(rec);
    });
  });
}

function openPayslipPreview(r) {
  const { text: noteText, details } = splitSalaryNotes(r.notes);
  const n = (v) => Number(v) || 0;

  let earnRows;
  let dedRows;
  let bonusRows;

  if (details) {
    const factor = salaryFactor(details.earnings?.days);
    const ver = details.v || 1;
    const amountOf = (f, v, group) => {
      const mult =
        ver >= 4 ? f.multiply
        : ver === 3 ? (group === 'earnings' && !f.count) || f.multiply
        : ver === 2 ? (group === 'earnings' && !f.count) || group === 'bonuses'
        : false;
      return mult ? round2(n(v) * factor) : n(v);
    };
    const pick = (group) =>
      PAYSLIP_FIELDS[group]
        .filter((f) => !f.count && n(details[group]?.[f.key]) !== 0)
        .map((f) => [f.label, amountOf(f, details[group][f.key], group)]);

    earnRows = pick('earnings');
    dedRows = pick('deductions');
    bonusRows = pick('bonuses');
  } else {
    earnRows = [
      ['Basic Pay', n(r.basic_pay)],
      ['Allowances', n(r.allowances)],
      ['Overtime Pay', n(r.overtime_pay)],
      ['Other Income', n(r.other_income)],
    ].filter(([, v]) => v !== 0);

    dedRows = [
      ['Withholding Tax', n(r.tax_deduction)],
      ['Statutory Contributions', n(r.statutory_deduction)],
      ['Loan Payroll Deduction', n(r.loan_deduction)],
      ['Other Deductions', n(r.other_deduction)],
    ].filter(([, v]) => v !== 0);

    bonusRows = [['Bonuses', n(r.bonuses)]].filter(([, v]) => v !== 0);
  }

  const totalBonus = n(r.bonuses);
  const totalEarnings = n(r.gross_pay) - totalBonus;
  const totalDed = n(r.total_deductions);
  const netPay = totalEarnings - totalDed;
  const finalPay = n(r.net_pay);

  const rowsHtml = (rows) =>
    rows.length
      ? rows.map(([label, v]) => `<div class="budget-row-top"><span>${escapeHtml(label)}</span><strong class="num">${escapeHtml(money(v))}</strong></div>`).join('')
      : '<div class="cell-sub">—</div>';

  const daysWorked = n(details?.earnings?.days);
  const absentCount = Array.isArray(details?.absent) ? details.absent.length : 0;
  const dutyCount = Array.isArray(details?.weekendDuty) ? details.weekendDuty.length : 0;

  openModal(
    `Payslip Statement — ${r.period_label}`,
    `
    <div class="payslip-sheet">
      <div class="payslip-head">
        <div>
          <strong class="payslip-employer">${escapeHtml(r.employer || state.user.full_name)}</strong>
          <div class="cell-sub">Employee: ${escapeHtml(state.user.full_name)} • ${escapeHtml(r.pay_frequency)}${daysWorked ? ` • Days: ${escapeHtml(String(daysWorked))}` : ''}${absentCount ? ` • Absent: ${absentCount}` : ''}${dutyCount ? ` • Weekend duty: ${dutyCount}` : ''}</div>
        </div>
        <div class="payslip-head-right">
          <div class="badge badge-emerald">Pay Date: ${escapeHtml(formatDate(r.pay_date))}</div>
          <div class="cell-sub">${escapeHtml(r.period_label)}</div>
        </div>
      </div>

      <div class="grid-equal-2 payslip-grid">
        <div>
          <div class="payslip-section-title text-emerald">Basic Pay + Other Income</div>
          ${rowsHtml(earnRows)}
          <div class="budget-row-top payslip-subtotal">
            <strong>Total Earnings</strong><strong class="num">${escapeHtml(money(totalEarnings))}</strong>
          </div>
        </div>
        <div>
          <div class="payslip-section-title text-crimson">Deductions</div>
          ${rowsHtml(dedRows)}
          <div class="budget-row-top payslip-subtotal">
            <strong>Total Deduction</strong><strong class="num text-crimson">-${escapeHtml(money(totalDed))}</strong>
          </div>
        </div>
      </div>

      <div class="payslip-bonuses">
        <div class="payslip-section-title text-indigo">Bonuses</div>
        ${rowsHtml(bonusRows)}
        <div class="budget-row-top payslip-subtotal">
          <strong>Total Bonus</strong><strong class="num">${escapeHtml(money(totalBonus))}</strong>
        </div>
      </div>

      <div class="budget-row-top payslip-net-row">
        <strong>NET PAY</strong><strong class="num text-emerald">${escapeHtml(money(netPay))}</strong>
      </div>

      <div class="payslip-total-bar">
        <span>FINAL PAY</span>
        <strong class="num">${escapeHtml(money(finalPay))}</strong>
      </div>
      ${noteText ? `<p class="cell-sub payslip-notes">Notes: ${escapeHtml(noteText)}</p>` : ''}
    </div>

    <div class="modal-footer no-print">
      <button type="button" class="btn btn-outline" id="print-slip-btn">Print Payslip</button>
      <button type="button" class="btn btn-primary" id="close-slip-ok">Done</button>
    </div>
    `,
    { wide: true }
  );

  document.getElementById('print-slip-btn').addEventListener('click', () => window.print());
  document.getElementById('close-slip-ok').addEventListener('click', closeModal);
}

export function openSalaryModal(existing = null, { ignoreSaved = false, imported = null } = {}) {
  const isEdit = Boolean(existing);
  const saved = !isEdit && !ignoreSaved ? loadDraft('salary') : null; // unsaved draft of a new payslip
  const parsed = existing ? splitSalaryNotes(existing.notes) : { text: '', details: null };

  const baseDate = existing?.pay_date || saved?.pay_date || todayStr();
  const startMonth = parsed.details?.month || saved?.month || (existing ? String(baseDate).slice(0, 7) : state.selectedMonth);
  const dayNum = Number(String(baseDate).slice(8, 10)) || new Date().getDate();
  const startPeriod = parsed.details?.period || saved?.period || (existing ? (dayNum <= 15 ? 'first' : 'second') : (new Date().getDate() <= 15 ? 'first' : 'second'));

  const vals = { earnings: {}, deductions: {}, bonuses: {} };
  if (parsed.details) {
    ['earnings', 'deductions', 'bonuses'].forEach((g) => Object.assign(vals[g], parsed.details[g] || {}));
    const savedVer = parsed.details.v || 1;
    if (savedVer === 2 || savedVer === 3) {
      const f2 = salaryFactor(parsed.details.earnings?.days);
      const toFull = (group) =>
        PAYSLIP_FIELDS[group].forEach((f) => {
          if (!f.count && !f.multiply && Number(vals[group][f.key])) {
            vals[group][f.key] = round2(Number(vals[group][f.key]) * f2);
          }
        });
      toFull('earnings');
      if (savedVer === 2) toFull('bonuses');
    }
    if (savedVer < 2) {
      const oldDays = Number(parsed.details.earnings?.days) || 0;
      if (oldDays > 0) {
        ['earnings', 'bonuses'].forEach((g) => {
          PAYSLIP_FIELDS[g].forEach((f) => {
            if (f.multiply && Number(vals[g][f.key])) {
              vals[g][f.key] = Math.round((Number(vals[g][f.key]) / oldDays) * 10000) / 10000;
            }
          });
        });
      }
    }
  } else if (existing) {
    Object.assign(vals.earnings, {
      basicPay: existing.basic_pay,
      riceAllowance: existing.allowances,
      otPay: existing.overtime_pay,
      adjustment: existing.other_income,
    });
    Object.assign(vals.deductions, {
      withholdingTax: existing.tax_deduction,
      statutory: existing.statutory_deduction,
      sssLoan: existing.loan_deduction,
      lateUtOb: existing.other_deduction,
    });
    Object.assign(vals.bonuses, { attendanceBonus: existing.bonuses });
  } else if (saved) {
    ['earnings', 'deductions', 'bonuses'].forEach((g) => Object.assign(vals[g], saved[g] || {}));
  }

  const d = {
    pay_date: existing?.pay_date || saved?.pay_date || '',
    pay_frequency: existing?.pay_frequency || saved?.pay_frequency || state.user.pay_frequency || 'Semi-Monthly',
    employer: existing?.employer || saved?.employer || '',
    notes: isEdit ? (parsed.text || '') : (saved?.notes || ''),
  };

  const periodOptionsHtml = (month, selected) =>
    getDatePeriods(month)
      .map((p) => `<option value="${p.value}" data-pay="${p.pay}" ${p.value === selected ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
      .join('');

  const initialPeriods = getDatePeriods(startMonth);
  const dutyDates = new Set(parsed.details?.weekendDuty || saved?.weekendDuty || []);
  const offSet = new Set(parsed.details?.absent || saved?.absent || []);
  getPeriodDates(startMonth, startPeriod).forEach((x) => {
    if ((x.dow === 0 || x.dow === 6) && !dutyDates.has(x.date)) offSet.add(x.date);
  });
  const initialPayDate = d.pay_date || (initialPeriods.find((p) => p.value === startPeriod) || initialPeriods[0]).pay;

  const fieldHtml = (group, f) => {
    const raw = vals[group][f.key];
    const v = Number(raw) ? raw : '';
    const attrs = f.count ? 'step="1" min="0"' : group === 'earnings' && f.key === 'adjustment' ? 'step="0.01"' : 'step="0.01" min="0"';
    const hint = f.multiply ? `<div class="hint-line" data-hint="${f.key}"></div>` : '';
    return `<div class="form-group"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label><input type="number" ${attrs} name="${f.key}" placeholder="${f.count ? '0' : '0.00'}" ${f.required ? 'required' : ''} value="${v}" />${hint}</div>`;
  };

  const groupHtml = (group) => {
    const list = PAYSLIP_FIELDS[group];
    let out = '';
    for (let i = 0; i < list.length; i += 3) {
      out += `<div class="form-row-3">${list.slice(i, i + 3).map((f) => fieldHtml(group, f)).join('')}</div>`;
    }
    return out;
  };

  const importRowHtml = isEdit ? '' : `
      <div class="pi-import-row">
        <button type="button" class="btn btn-outline btn-sm" id="sal-import-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M4 12h16" /></svg>
          <span>${escapeHtml(IMPORT_BUTTON_LABEL)}</span>
        </button>
        <span class="pi-import-hint">Optional: fill this in from a photo, PDF or pasted text. Typing it yourself always works.</span>
      </div>`;
  const importBannerHtml = imported
    ? `
      <div class="pi-banner ${imported.summary?.tone === 'warn' ? 'is-warn' : ''}" id="sal-import-banner" role="status">
        <div>
          <strong>Filled in from your payslip.</strong> The highlighted fields came from the scan. Check them against your payslip before saving.
          ${(imported.summary?.messages || []).map((m) => `<div class="pi-banner-line">${escapeHtml(m)}</div>`).join('')}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="sal-import-dismiss">Dismiss highlights</button>
      </div>`
    : '';

  openModal(
    isEdit ? 'Edit Salary Record' : 'Add Salary / Payslip',
    `
    <form id="salary-form">
      ${importRowHtml}
      ${importBannerHtml}
      <div class="form-row-3">
        <div class="form-group"><label>Month</label><input type="month" id="sal-month" required value="${escapeHtml(startMonth)}" /></div>
        <div class="form-group"><label>Date Period</label>
          <select name="date_period" id="sal-period" required>${periodOptionsHtml(startMonth, startPeriod)}</select>
        </div>
        <div class="form-group"><label>Pay Date</label><input type="date" name="pay_date" required value="${escapeHtml(initialPayDate)}" /></div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label>Pay Frequency</label>
          <select name="pay_frequency">
            ${[...PAY_FREQUENCIES, 'Freelance / Project']
              .map((o) => `<option ${d.pay_frequency === o ? 'selected' : ''}>${o}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group"><label>Employer / Source</label><input type="text" name="employer" placeholder="Company or Client Name" value="${escapeHtml(d.employer)}" /></div>
      </div>

      <div class="form-section-title">Attendance <span>— a ticked day is not worked. Untick Sat/Sun for weekend duty; tick a weekday if absent.</span></div>
      <div id="sal-attendance"></div>
      <div id="sal-attendance-sum" class="cell-sub attendance-sum"></div>

      <div class="form-section-title text-emerald">Basic Pay + Other Income <span>— Basic Pay and Rice Allowance are multiplied by Days</span></div>
      ${groupHtml('earnings')}

      <div class="form-section-title text-crimson">Deductions</div>
      ${groupHtml('deductions')}

      <div class="form-section-title text-indigo">Bonuses <span>— Attendance Bonus is multiplied by Days</span></div>
      ${groupHtml('bonuses')}

      <div class="summary-strip">
        <div><span>Total Earnings</span><strong id="sal-prev-gross">${escapeHtml(money(0))}</strong></div>
        <div><span>Total Deduction</span><strong id="sal-prev-ded" class="text-crimson">${escapeHtml(money(0))}</strong></div>
        <div><span>Final Pay</span><strong id="sal-prev-final" class="text-emerald">${escapeHtml(money(0))}</strong></div>
      </div>

      <div class="form-group"><label>Notes</label><input type="text" name="notes" placeholder="Optional payroll remarks" value="${escapeHtml(d.notes)}" /></div>

      <div class="modal-footer">
        ${!isEdit ? '<button type="button" class="btn btn-ghost btn-clear-left" id="sal-clear-last">Clear</button>' : ''}
        <button type="button" class="btn btn-outline" id="sal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="sal-submit">${isEdit ? 'Save Changes' : 'Save Payslip'}</button>
      </div>
    </form>
    `,
    { wide: true }
  );

  const form = document.getElementById('salary-form');
  const monthEl = document.getElementById('sal-month');
  const periodEl = document.getElementById('sal-period');
  const isWeekend = (x) => x.dow === 0 || x.dow === 6;

  const syncPayDate = () => {
    const pay = periodEl.selectedOptions[0]?.dataset.pay;
    if (pay) form.elements.pay_date.value = pay;
  };

  const resetOffDays = () => {
    offSet.clear();
    getPeriodDates(monthEl.value, periodEl.value).forEach((x) => {
      if (isWeekend(x)) offSet.add(x.date);
    });
  };

  const recalc = () => {
    const fd = new FormData(form);
    const days = Number(form.elements.days.value) || 0;
    const factor = salaryFactor(days);
    const amt = (f) => (Number(fd.get(f.key)) || 0) * (f.multiply ? factor : 1);
    const sumGroup = (group) => PAYSLIP_FIELDS[group].filter((f) => !f.count).reduce((s, f) => s + amt(f), 0);

    const earnings = sumGroup('earnings');
    const deductions = sumGroup('deductions');
    const bonus = sumGroup('bonuses');

    form.querySelectorAll('[data-hint]').forEach((el) => {
      const rate = Number(form.elements[el.dataset.hint].value) || 0;
      el.textContent = rate ? `× ${factor} = ${money(rate * factor)}${days > 0 ? '' : ' (enter Days)'}` : '';
    });

    document.getElementById('sal-prev-gross').textContent = money(earnings + bonus);
    document.getElementById('sal-prev-ded').textContent = money(deductions);
    document.getElementById('sal-prev-final').textContent = money(earnings - deductions + bonus);
  };

  const updateAttendance = (setDays) => {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const weekdays = dates.filter((x) => !isWeekend(x)).length;
    const absent = dates.filter((x) => !isWeekend(x) && offSet.has(x.date)).length;
    const duty = dates.filter((x) => isWeekend(x) && !offSet.has(x.date)).length;
    const working = weekdays - absent + duty;
    if (setDays) form.elements.days.value = working;
    document.getElementById('sal-attendance-sum').textContent =
      `${weekdays} weekdays − ${absent} absent${duty ? ` + ${duty} weekend duty` : ''} = ${working} day(s)`;
    recalc();
  };

  const renderAttendance = () => {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const head = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      .map((name) => `<div class="attendance-head">${name}</div>`)
      .join('');
    const lead = '<div></div>'.repeat(dates[0]?.dow || 0);
    const cells = dates
      .map((x) => {
        const on = offSet.has(x.date);
        const weekend = isWeekend(x);
        let stateCls = '';
        let tag = '';
        if (weekend && on) { stateCls = 'is-off'; tag = 'Off'; }
        else if (weekend && !on) { stateCls = 'is-duty'; tag = 'Duty'; }
        else if (on) { stateCls = 'is-absent'; tag = 'Absent'; }
        return `<label class="attendance-day ${stateCls}">
          <span>${x.day}</span><input type="checkbox" data-off="${x.date}" ${on ? 'checked' : ''} /><span class="attendance-tag">${tag}</span>
        </label>`;
      })
      .join('');

    const box = document.getElementById('sal-attendance');
    box.innerHTML = `<div class="attendance-grid">${head}${lead}${cells}</div>`;
    box.querySelectorAll('[data-off]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) offSet.add(cb.dataset.off);
        else offSet.delete(cb.dataset.off);
        renderAttendance();
        updateAttendance(true);
      });
    });
  };

  monthEl.addEventListener('change', () => {
    if (!monthEl.value) return;
    periodEl.innerHTML = periodOptionsHtml(monthEl.value, periodEl.value || 'first');
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });

  periodEl.addEventListener('change', () => {
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });

  form.addEventListener('input', recalc);
  form.addEventListener('change', recalc);
  document.getElementById('sal-cancel').addEventListener('click', closeModal);

  // ---- Draft autosave (new payslips only): saved on every change and kept when the modal is closed ----
  let draftActive = !isEdit;
  const collectDraft = () => {
    const fd = new FormData(form);
    const periodDates = getPeriodDates(monthEl.value, periodEl.value);
    const draft = {
      month: monthEl.value,
      period: periodEl.value,
      pay_date: String(fd.get('pay_date') || ''),
      pay_frequency: String(fd.get('pay_frequency') || ''),
      employer: String(fd.get('employer') || ''),
      notes: String(fd.get('notes') || ''),
      absent: periodDates.filter((x) => !isWeekend(x) && offSet.has(x.date)).map((x) => x.date),
      weekendDuty: periodDates.filter((x) => isWeekend(x) && !offSet.has(x.date)).map((x) => x.date),
      earnings: {},
      deductions: {},
      bonuses: {},
    };
    Object.entries(PAYSLIP_FIELDS).forEach(([group, list]) => {
      list.forEach((f) => {
        const raw = String(fd.get(f.key) ?? '').trim();
        if (raw !== '') draft[group][f.key] = raw; // raw text, so half-typed numbers survive too
      });
    });
    return draft;
  };
  let touched = false; // true once the user (or an import) has changed something in this form
  const persistDraft = () => {
    touched = true;
    if (draftActive) saveDraft('salary', collectDraft());
  };
  if (!isEdit) {
    form.addEventListener('input', persistDraft);
    form.addEventListener('change', persistDraft);
  }
  const salClearBtn = document.getElementById('sal-clear-last');
  if (salClearBtn) {
    salClearBtn.addEventListener('click', () => {
      draftActive = false;
      clearDraft('salary'); // wipe the saved draft, then reopen the form empty
      openSalaryModal(null, { ignoreSaved: true });
    });
  }
  if (saved && !imported) toast('Your unsaved entries were restored.', 'info', 'Draft restored');

  // ---- Optional scan / import: hands the current form to the import dialog and merges the result into the draft ----
  const importBtn = document.getElementById('sal-import-btn');
  if (importBtn) {
    importBtn.addEventListener('click', async () => {
      let mod = null;
      try {
        mod = await import('./payslip-import.js');
      } catch {
        toast('The import tool could not be loaded. You can keep filling the form in by hand.', 'error');
        return;
      }
      if (touched) saveDraft('salary', collectDraft()); // never lose what is already typed
      mod.openPayslipImportModal({
        label: IMPORT_BUTTON_LABEL,
        current: collectDraft(),
        onApply: (mergedDraft, result) => {
          saveDraft('salary', mergedDraft); // merged into the draft, then the form reopens from it
          openSalaryModal(null, { imported: result });
        },
        onBack: () => openSalaryModal(null),
      });
    });
  }

  // ---- Highlight the fields that were filled from a scan; a highlight disappears as soon as the user edits that field ----
  if (imported) {
    const FLAGS = ['import-flag', 'import-high', 'import-check', 'import-low'];
    const flag = (el, level) => {
      const group = el?.closest('.form-group');
      if (group) group.classList.add('import-flag', `import-${level}`);
    };
    const marks = imported.marks || {};
    ['earnings', 'deductions', 'bonuses'].forEach((g) => {
      Object.entries(marks[g] || {}).forEach(([key, level]) => flag(form.elements[key], level));
    });
    if (marks.meta?.month) flag(monthEl, marks.meta.month);
    if (marks.meta?.period) flag(periodEl, marks.meta.period);
    if (marks.meta?.employer) flag(form.elements.employer, marks.meta.employer);
    const unflag = (e) => e.target.closest?.('.form-group')?.classList.remove(...FLAGS);
    form.addEventListener('input', unflag);
    form.addEventListener('change', unflag);
    document.getElementById('sal-import-dismiss')?.addEventListener('click', () => {
      form.querySelectorAll('.import-flag').forEach((g) => g.classList.remove(...FLAGS));
      document.getElementById('sal-import-banner')?.remove();
    });
  }

  renderAttendance();
  updateAttendance(!(isEdit || Boolean(saved)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('sal-submit');
    await withBusyButton(submitBtn, 'Saving...', async () => {
      const fd = new FormData(form);
      const factor = salaryFactor(fd.get('days'));

      const periodDates = getPeriodDates(monthEl.value, periodEl.value);
      const details = {
        v: 4,
        month: monthEl.value,
        period: periodEl.value,
        absent: periodDates.filter((x) => !isWeekend(x) && offSet.has(x.date)).map((x) => x.date),
        weekendDuty: periodDates.filter((x) => isWeekend(x) && !offSet.has(x.date)).map((x) => x.date),
        earnings: {},
        deductions: {},
        bonuses: {},
      };

      const rolled = {
        basic_pay: 0, allowances: 0, overtime_pay: 0, bonuses: 0, other_income: 0,
        tax_deduction: 0, statutory_deduction: 0, loan_deduction: 0, other_deduction: 0,
      };

      Object.entries(PAYSLIP_FIELDS).forEach(([group, list]) => {
        list.forEach((f) => {
          const v = Number(fd.get(f.key)) || 0;
          if (v !== 0) details[group][f.key] = v;
          if (f.roll) rolled[f.roll] += f.multiply ? v * factor : v;
        });
      });
      Object.keys(rolled).forEach((k) => { rolled[k] = round2(rolled[k]); });

      const payload = {
        pay_date: fd.get('pay_date'),
        pay_frequency: fd.get('pay_frequency'),
        period_label: periodEl.selectedOptions[0]?.textContent?.trim() || '',
        employer: String(fd.get('employer') || '').trim(),
        ...rolled,
        notes: packSalaryNotes(fd.get('notes'), details),
      };

      try {
        if (isEdit) {
          await apiRequest(`/api/salaries/${existing.id}`, { method: 'PUT', body: payload });
          toast('Salary record updated');
        } else {
          await apiRequest('/api/salaries', { method: 'POST', body: payload });
          draftActive = false; // saved for real: the draft is no longer needed
          clearDraft('salary');
          toast('Salary record added');
        }
        await refreshAllData();
        closeModal();
        renderCurrentView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}
