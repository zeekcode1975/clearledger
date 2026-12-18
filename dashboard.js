import { AppLoader } from '../loader.js';
import { renderCashFlowChart, renderExpenseDonut } from '../charts.js';
import { round2, escapeHtml, formatMonthLabel, formatDate, currentMonthStr } from '../api.js';
import { getAvailableMonths, money, shiftMonth, toast } from './helpers.js';
import { closeTopbarMenus, refreshAllData, setView } from './navigation.js';
import { els, state } from './state.js';

// ---- Cash visibility (Dashboard overview only) ----
const CASH_HIDDEN_KEY = 'pf.cashHidden';
const CASH_MASK = '••••••';

function loadCashHidden() {
  try { return localStorage.getItem(CASH_HIDDEN_KEY) === '1'; } catch { return false; }
}
function setCashHidden(hidden) {
  state.cashHidden = !!hidden;
  try { localStorage.setItem(CASH_HIDDEN_KEY, state.cashHidden ? '1' : '0'); } catch { /* storage unavailable */ }
}
function maskMoney(value) {
  return state.cashHidden ? CASH_MASK : money(value);
}

const EYE_OPEN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>';
const EYE_OFF_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>';

// ============================================================================
// 5. VIEW 1 — DASHBOARD
// ============================================================================
export function renderDashboardView() {
  const d = state.dashboard;
  if (!d) return;

  if (typeof state.cashHidden !== 'boolean') state.cashHidden = loadCashHidden();
  const hidden = state.cashHidden;

  const m = state.selectedMonth;
  const currency = state.user.currency;
  const goalPct = Number(state.user.savings_goal_pct || 20);
  const availableMonths = getAvailableMonths();

  const monthSalaries = state.salaries.filter((s) => (s.pay_date || '').startsWith(m));
  const monthExpenses = state.expenses.filter((e) => (e.expense_date || '').startsWith(m));

  const netPay = round2(monthSalaries.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0));
  const grossPay = round2(monthSalaries.reduce((sum, s) => sum + (Number(s.gross_pay) || 0), 0));
  const totalExpenses = round2(monthExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0));
  const remainingCash = round2(netPay - totalExpenses);

  const spentPct = netPay > 0 ? Math.round((totalExpenses / netPay) * 100) : (totalExpenses > 0 ? 100 : 0);
  const savedPct = netPay > 0 ? Math.round((Math.max(0, remainingCash) / netPay) * 100) : 0;
  const barSpentPct = Math.min(100, Math.max(0, spentPct));
  const barSavedPct = netPay > 0 ? Math.max(0, 100 - barSpentPct) : 0;
  const goalMarkerLeft = Math.min(96, Math.max(4, 100 - goalPct));
  const statusTone = remainingCash < 0 ? 'crimson' : (savedPct >= goalPct ? 'emerald' : 'amber');
  const statusLabel = remainingCash < 0
    ? 'Over monthly net pay'
    : (netPay > 0 ? `${savedPct}% of net retained` : 'No payslips logged');

  const recentActivity = [
    ...monthSalaries.map((s) => ({
      date: s.pay_date,
      type: 'Salary',
      title: s.period_label,
      meta: s.employer || s.pay_frequency || 'Payslip',
      amount: Number(s.net_pay) || 0,
      direction: 'in',
    })),
    ...monthExpenses.map((e) => ({
      date: e.expense_date,
      type: 'Expense',
      title: e.description,
      meta: e.category,
      amount: Number(e.amount) || 0,
      direction: 'out',
    })),
  ]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 8);

  const monthsWithData = new Set([
    ...state.salaries.map((s) => String(s.pay_date || '').slice(0, 7)).filter(Boolean),
    ...state.expenses.map((e) => String(e.expense_date || '').slice(0, 7)).filter(Boolean),
  ]);

  els.mainContent.innerHTML = `
    <div class="dash-toolbar">
      <div class="month-picker-wrap">
        <div class="month-stepper" role="group" aria-label="Select month">
          <button type="button" id="dash-month-prev" class="month-step-btn" title="Previous month" aria-label="Previous month">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          <button type="button" id="dash-month-trigger" class="month-trigger" aria-haspopup="true" aria-expanded="false">
            <span>${escapeHtml(formatMonthLabel(m))}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          <button type="button" id="dash-month-next" class="month-step-btn" title="Next month" aria-label="Next month">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6" /></svg>
          </button>
        </div>
        <div id="dash-month-popover" class="month-popover hidden" role="dialog" aria-label="Choose month"></div>
      </div>
      <a href="/api/export/xlsx" class="btn btn-outline btn-sm">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
        <span>Export .xlsx</span>
      </a>
    </div>

    <!-- Unified Mercury-Style Financial Snapshot Banner -->
    <section class="verdict-panel" aria-label="Monthly cash flow summary">
      <div class="verdict-primary">
        <div class="verdict-eyebrow">
          <span class="verdict-eyebrow-lead">
            <button type="button" id="cash-eye-btn" class="cash-eye-btn"
              aria-pressed="${hidden}"
              aria-label="${hidden ? 'Show amounts' : 'Hide amounts'}"
              title="${hidden ? 'Show amounts' : 'Hide amounts'}">${hidden ? EYE_OFF_SVG : EYE_OPEN_SVG}</button>
            <span class="verdict-kicker">Remaining Cash Flow</span>
          </span>
          <span class="verdict-status">
            <span class="status-dot ${statusTone}"></span>
            <span>${escapeHtml(statusLabel)}</span>
          </span>
        </div>
        <div class="verdict-amount ${remainingCash < 0 && !hidden ? 'text-crimson' : ''} ${hidden ? 'is-masked' : ''}">${escapeHtml(maskMoney(remainingCash))}</div>
        <div class="verdict-runway">
          <div class="runway-bar" title="Expenses (${spentPct}%) vs. Saved (${savedPct}%) · Goal: ${goalPct}% saved">
            <span class="runway-spent" style="width:${barSpentPct}%"></span>
            <span class="runway-saved" style="width:${barSavedPct}%"></span>
            <span class="runway-goal-tick" style="left:${goalMarkerLeft}%" title="Savings goal (${goalPct}%)"></span>
          </div>
          <div class="runway-meta">
            <span><i class="status-dot crimson"></i>${spentPct}% spent</span>
            <span><i class="status-dot emerald"></i>${savedPct}% saved</span>
            <span class="runway-goal-label">Goal ${goalPct}%</span>
          </div>
        </div>
      </div>

      <div class="verdict-metrics">
        <div class="verdict-metric">
          <span class="verdict-kicker">Monthly Net Pay</span>
          <div class="verdict-metric-val">${escapeHtml(maskMoney(netPay))}</div>
          <div class="verdict-metric-sub">${monthSalaries.length} payslip${monthSalaries.length === 1 ? '' : 's'} · Gross ${escapeHtml(maskMoney(grossPay))}</div>
        </div>
        <div class="verdict-metric">
          <span class="verdict-kicker">Monthly Expenses</span>
          <div class="verdict-metric-val">${escapeHtml(maskMoney(totalExpenses))}</div>
          <div class="verdict-metric-sub">${monthExpenses.length} ${monthExpenses.length === 1 ? 'entry' : 'entries'} · ${spentPct}% of net pay</div>
        </div>
      </div>
    </section>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">6-Month Cash Flow</h3>
          <button type="button" class="btn-inline-nav" data-goto="salary">Salary register &rarr;</button>
        </div>
        <div class="card-body ${hidden ? 'is-masked' : ''}" ${hidden ? 'aria-hidden="true"' : ''}>
          ${renderCashFlowChart(d.trend, currency)}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Spending by Category</h3>
          <button type="button" class="btn-inline-nav" data-goto="expenses">All expenses &rarr;</button>
        </div>
        <div class="card-body ${hidden ? 'is-masked' : ''}" ${hidden ? 'aria-hidden="true"' : ''}>
          ${renderExpenseDonut(d.expense_by_category, currency)}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Recent Ledger</h3>
        <span class="card-meta-mono">${escapeHtml(formatMonthLabel(m))}</span>
      </div>
      <div class="card-body card-body-flush">
        ${
          recentActivity.length
            ? `<div class="ledger-feed">
                ${recentActivity
                  .map((a) => {
                    const isIncome = a.direction === 'in';
                    return `
                    <div class="ledger-feed-row">
                      <span class="status-dot ${isIncome ? 'emerald' : 'crimson'}" aria-hidden="true"></span>
                      <div class="ledger-feed-main">
                        <strong>${escapeHtml(a.title)}</strong>
                        <span>${escapeHtml(a.meta)}</span>
                      </div>
                      <span class="ledger-feed-date">${escapeHtml(formatDate(a.date))}</span>
                      <div class="ledger-feed-amt ${isIncome ? 'text-emerald' : ''}">${isIncome ? '+' : '-'}${escapeHtml(maskMoney(a.amount))}</div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : '<div class="empty-state"><strong>No entries for this month</strong>Use "+ Quick Entry" above to record a payslip or expense.</div>'
        }
      </div>
    </div>
  `;

  async function selectDashboardMonth(nextMonth) {
    if (!nextMonth || nextMonth === state.selectedMonth) return;
    const prevMonth = state.selectedMonth;
    state.selectedMonth = nextMonth;
    const res = await AppLoader.wrap(
      els.mainContent,
      () => refreshAllData(),
      {
        preset: 'dashboard',
        mode: 'skeleton',
        minMs: 220,
        renderError: false,
        reveal: true,
        onError: (err) => {
          if (state.selectedMonth === nextMonth) state.selectedMonth = prevMonth;
          toast(err?.message || 'Could not switch month.', 'error');
        },
      },
    );
    if (state.activeView !== 'dashboard') return;
    // Success paints the new month; a failed switch puts the previous month back on screen.
    if ((res.ok && res.value) || (!res.ok && res.applied)) renderDashboardView();
  }

  const mpTrigger = document.getElementById('dash-month-trigger');
  const mpPopover = document.getElementById('dash-month-popover');
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nowMonthKey = currentMonthStr();
  let pickerYear = Number(String(m).slice(0, 4)) || new Date().getFullYear();

  function renderMonthPopover() {
    const cells = SHORT_MONTHS.map((label, idx) => {
      const key = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`;
      const isSelected = key === m;
      const isCurrent = key === nowMonthKey;
      const hasData = monthsWithData.has(key);
      return `
        <button type="button" class="mp-cell ${isSelected ? 'active' : ''} ${isCurrent ? 'is-current' : ''}" data-mp-month="${key}">
          <span>${label}</span>
          ${hasData ? '<i class="mp-dot" aria-hidden="true"></i>' : ''}
        </button>`;
    }).join('');

    mpPopover.innerHTML = `
      <div class="mp-head">
        <button type="button" class="mp-year-btn" data-mp-year="-1" aria-label="Previous year">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <span class="mp-year-label">${pickerYear}</span>
        <button type="button" class="mp-year-btn" data-mp-year="1" aria-label="Next year">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>
      <div class="mp-grid">${cells}</div>
      <div class="mp-footer">
        <span class="mp-legend"><i class="mp-dot"></i> Has entries</span>
        <button type="button" class="btn-inline-nav" id="mp-today-btn">This Month</button>
      </div>
    `;

    mpPopover.querySelectorAll('[data-mp-year]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pickerYear += Number(btn.dataset.mpYear);
        renderMonthPopover();
      });
    });

    mpPopover.querySelectorAll('[data-mp-month]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTopbarMenus();
        selectDashboardMonth(btn.dataset.mpMonth);
      });
    });

    const todayBtn = document.getElementById('mp-today-btn');
    if (todayBtn) {
      todayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTopbarMenus();
        selectDashboardMonth(nowMonthKey);
      });
    }
  }

  mpTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpening = mpPopover.classList.contains('hidden');
    closeTopbarMenus();
    if (isOpening) {
      pickerYear = Number(String(m).slice(0, 4)) || new Date().getFullYear();
      renderMonthPopover();
      mpPopover.classList.remove('hidden');
      mpTrigger.setAttribute('aria-expanded', 'true');
    }
  });
  mpPopover.addEventListener('click', (e) => e.stopPropagation());

  document.getElementById('dash-month-prev').addEventListener('click', () => {
    selectDashboardMonth(shiftMonth(m, -1));
  });
  document.getElementById('dash-month-next').addEventListener('click', () => {
    selectDashboardMonth(shiftMonth(m, 1));
  });

  document.getElementById('cash-eye-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    setCashHidden(!state.cashHidden);
    renderDashboardView(); // instant: no fetch, no AppLoader
    document.getElementById('cash-eye-btn')?.focus(); // keep keyboard focus after re-render
  });

  els.mainContent.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.goto));
  });
}

