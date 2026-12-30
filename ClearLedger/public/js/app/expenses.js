import { AppLoader } from '../loader.js';
import { escapeHtml, formatDate, formatMonthLabel, todayStr, apiRequest } from '../api.js';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from './config.js';
import { clearDraft, closeModal, getAvailableMonths, getDatePeriods, loadDraft, money, openModal, saveDraft, toast, withBusyButton } from './helpers.js';
import { bulk, refreshAllData, renderCurrentView } from './navigation.js';
import { els, state } from './state.js';

// ============================================================================
// 7. VIEW 3 — MONTHLY EXPENSES (FOCUS-SAFE SEARCH & FILTERING)
// ============================================================================
function getFilteredExpenses() {
  const m = state.selectedMonth;
  const f = state.filters;
  const scoped = f.expenseScope === 'month'
    ? state.expenses.filter((e) => (e.expense_date || '').startsWith(m))
    : state.expenses;

  return scoped.filter((e) => {
    if (f.expenseCategory !== 'All' && e.category !== f.expenseCategory) return false;
    if (f.expenseSearch) {
      const q = f.expenseSearch.toLowerCase();
      if (
        !(e.description || '').toLowerCase().includes(q) &&
        !(e.merchant || '').toLowerCase().includes(q) &&
        !(e.category || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });
}

function renderExpenseLedgerSection() {
  const filtered = getFilteredExpenses();
  const delMode = bulk.isBulkMode('expenses');
  const copyMode = bulk.isBulkCopyMode('expenses');

  const subtitleEl = document.getElementById('exp-ledger-subtitle');
  if (subtitleEl) {
    const total = filtered.reduce((s, e) => s + Number(e.amount), 0);
    subtitleEl.textContent = `Showing ${filtered.length} entries totaling ${money(total)}`;
  }

  const actionsEl = document.getElementById('exp-ledger-actions');
  if (actionsEl) {
    actionsEl.innerHTML = `
      ${bulk.renderCopyControls('expenses', filtered.length)}
      ${bulk.renderDeleteControls('expenses', filtered.length)}
      <button type="button" class="btn btn-primary" id="add-expense-btn">+ Log Expense</button>
    `;
    document.getElementById('add-expense-btn').addEventListener('click', () => openExpenseModal());
  }

  const wrapEl = document.getElementById('exp-table-wrap');
  if (!wrapEl) return;

  wrapEl.innerHTML = filtered.length
    ? `<table class="ledger-table">
        <thead>
          <tr>
            ${
              delMode
                ? '<th data-nosort class="col-check"><input type="checkbox" data-bulk-master="expenses" aria-label="Select all expenses" /></th>'
                : copyMode
                  ? '<th data-nosort class="col-check"><input type="checkbox" data-copy-master="expenses" aria-label="Select all expenses to copy" /></th>'
                  : ''
            }
            <th>Date</th>
            <th>Description &amp; Merchant</th>
            <th>Category</th>
            <th>Payment Method</th>
            <th class="num">Amount</th>
            <th class="num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map(
              (e) => `
            <tr>
              ${
                delMode
                  ? `<td><input type="checkbox" data-bulk-cb="expenses" data-bulk-id="${e.id}" ${state.bulkDelete.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense" /></td>`
                  : copyMode
                    ? `<td><input type="checkbox" data-copy-cb="expenses" data-copy-id="${e.id}" ${state.bulkCopy.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense to copy" /></td>`
                    : ''
              }
              <td class="col-date">${escapeHtml(formatDate(e.expense_date))}</td>
              <td>
                <strong>${escapeHtml(e.description)}</strong>
                ${e.is_recurring ? '<span class="badge badge-indigo badge-inline">Recurring</span>' : ''}
                <div class="cell-sub">${escapeHtml(e.merchant || e.notes || '—')}</div>
              </td>
              <td><span class="badge badge-neutral">${escapeHtml(e.category)}</span></td>
              <td>${escapeHtml(e.payment_method)}</td>
              <td class="num text-crimson"><strong>${escapeHtml(money(e.amount))}</strong></td>
              <td class="num">
                <div class="row-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-edit-exp="${e.id}">Edit</button>
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
    : '<div class="empty-state"><strong>No matching expenses</strong>Try changing your filters or click "+ Log Expense".</div>';

  bulk.bindCopyControls('expenses', filtered);
  bulk.bindDeleteControls('expenses', filtered.map((e) => e.id));

  wrapEl.querySelectorAll('[data-edit-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.expenses.find((x) => x.id === Number(btn.dataset.editExp));
      if (rec) openExpenseModal(rec);
    });
  });
}

export function renderExpensesView() {
  const m = state.selectedMonth;
  const f = state.filters;

  const monthAll = state.expenses.filter((e) => (e.expense_date || '').startsWith(m));
  const monthSalaries = state.salaries.filter((s) => (s.pay_date || '').startsWith(m));
  const cutoffs = getDatePeriods(m).map((p) => {
    const recs = monthSalaries
      .filter((s) => {
        const d = String(s.pay_date || '').slice(0, 10);
        return d >= p.start && d <= p.end;
      })
      .sort((a, b) => String(a.pay_date).localeCompare(String(b.pay_date)));
    const net = recs.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0);
    const exps = monthAll.filter((e) => {
      const d = String(e.expense_date || '').slice(0, 10);
      return d >= p.start && d <= p.end;
    });
    const spent = exps.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const pct = net > 0 ? Math.round((spent / net) * 100) : (spent > 0 ? 100 : 0);
    return { ...p, recs, net, exps, spent, remaining: net - spent, pct };
  });

  const totalMonthSpend = monthAll.reduce((s, e) => s + Number(e.amount), 0);
  const monthNetIncome = cutoffs.reduce((sum, c) => sum + c.net, 0);
  const remainingBalance = monthNetIncome - totalMonthSpend;
  const spentPct = monthNetIncome > 0 ? Math.round((totalMonthSpend / monthNetIncome) * 100) : (totalMonthSpend > 0 ? 100 : 0);
  const deductionCls = remainingBalance < 0 || spentPct > 100 ? 'crimson' : spentPct >= 80 ? 'amber' : 'emerald';
  const availableMonths = getAvailableMonths();

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Monthly Cutoff Summary (${escapeHtml(formatMonthLabel(m))})</h3>
          <p class="card-subtitle">Net Pay by pay date minus expenses logged in the same half of the month</p>
        </div>
        <select id="exp-deduction-month" class="select-auto">
          ${availableMonths.map((mo) => `<option value="${escapeHtml(mo)}" ${mo === m ? 'selected' : ''}>${escapeHtml(formatMonthLabel(mo))}</option>`).join('')}
        </select>
      </div>
      <div class="card-body">
        <div class="summary-strip summary-strip-top">
          <div>
            <span>Net Pay (${monthSalaries.length} cutoff${monthSalaries.length === 1 ? '' : 's'})</span>
            <strong>${escapeHtml(money(monthNetIncome))}</strong>
          </div>
          <div>
            <span>Expenses Deducted (${monthAll.length})</span>
            <strong class="text-crimson">-${escapeHtml(money(totalMonthSpend))}</strong>
          </div>
          <div>
            <span>Remaining Balance</span>
            <strong class="${remainingBalance < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(remainingBalance))}</strong>
          </div>
        </div>

        <div class="grid-equal-2">
          ${cutoffs
            .map((c) => {
              const cCls = c.remaining < 0 || c.pct > 100 ? 'crimson' : c.pct >= 80 ? 'amber' : 'emerald';
              const payDates = c.recs.map((r) => formatDate(r.pay_date)).filter((v, i, a) => a.indexOf(v) === i).join(', ');
              const periods = c.recs.map((r) => r.period_label).filter(Boolean).join(', ');
              return `
              <div class="budget-item">
                <div class="budget-row-top">
                  <strong>${c.recs.length ? `Pay Date: ${escapeHtml(payDates)}` : escapeHtml(c.label)}</strong>
                  <span class="badge badge-${c.recs.length ? 'neutral' : 'amber'}">${c.recs.length ? escapeHtml(periods || 'Payslip') : 'No payslip'}</span>
                </div>
                <div class="cell-sub">Expenses dated ${escapeHtml(c.label)}</div>
                <div class="summary-strip">
                  <div><span>Net Pay</span><strong>${escapeHtml(money(c.net))}</strong></div>
                  <div><span>Expenses (${c.exps.length})</span><strong class="text-crimson">-${escapeHtml(money(c.spent))}</strong></div>
                  <div><span>Remaining</span><strong class="${c.remaining < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(c.remaining))}</strong></div>
                </div>
                <div class="progress-track" role="progressbar" aria-label="Expenses as a share of net pay" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, c.pct)}"><div class="progress-fill ${cCls}" style="width:${Math.min(100, c.pct)}%"></div></div>
                <div class="budget-meta">
                  <span class="is-${cCls}"><b>${c.pct}%</b> of net pay used</span>
                  <span>${c.remaining < 0 ? 'Over by' : 'Left'} ${escapeHtml(money(Math.abs(c.remaining)))}</span>
                </div>
              </div>`;
            })
            .join('')}
        </div>

        <div class="budget-item">
          <div class="budget-row-top">
            <strong>Overall Monthly Income Used</strong>
            <span class="budget-figure">
              <span class="budget-figure-amt"><b>${escapeHtml(money(totalMonthSpend))}</b> of ${escapeHtml(money(monthNetIncome))}</span>
              <span class="badge badge-${deductionCls}">${spentPct}%</span>
            </span>
          </div>
          <div class="progress-track" role="progressbar" aria-label="Overall monthly income used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, spentPct)}"><div class="progress-fill ${deductionCls}" style="width:${Math.min(100, spentPct)}%"></div></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Expense Ledger</h3>
          <p class="card-subtitle" id="exp-ledger-subtitle"></p>
        </div>
        <div class="header-actions" id="exp-ledger-actions"></div>
      </div>

      <div class="card-body toolbar-card-body">
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="exp-search" placeholder="Search merchant or item..." value="${escapeHtml(f.expenseSearch)}" />
            <select id="exp-cat-filter">
              <option value="All">All Categories</option>
              ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f.expenseCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
            <select id="exp-scope-filter">
              <option value="month" ${f.expenseScope === 'month' ? 'selected' : ''}>Selected Month (${escapeHtml(m)})</option>
              <option value="all" ${f.expenseScope === 'all' ? 'selected' : ''}>All Time</option>
            </select>
          </div>
        </div>
      </div>

      <div class="table-wrap" id="exp-table-wrap"></div>
    </div>
  `;

  renderExpenseLedgerSection();

  document.getElementById('exp-deduction-month').addEventListener('change', async (e) => {
    const nextMonth = e.target.value;
    if (!nextMonth || nextMonth === state.selectedMonth) return;
    const prevMonth = state.selectedMonth;
    state.selectedMonth = nextMonth;
    const res = await AppLoader.wrap(
      els.mainContent,
      () => refreshAllData(),
      {
        preset: 'expenses',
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
    if (state.activeView !== 'expenses') return;
    if ((res.ok && res.value) || (!res.ok && res.applied)) renderExpensesView();
  });

  // Only re-render the ledger table on search/filter so the search input never loses focus
  document.getElementById('exp-search').addEventListener('input', (e) => {
    state.filters.expenseSearch = e.target.value;
    renderExpenseLedgerSection();
  });
  document.getElementById('exp-cat-filter').addEventListener('change', (e) => {
    state.filters.expenseCategory = e.target.value;
    renderExpenseLedgerSection();
  });
  document.getElementById('exp-scope-filter').addEventListener('change', (e) => {
    state.filters.expenseScope = e.target.value;
    renderExpenseLedgerSection();
  });
}

export function openExpenseModal(existing = null, { ignoreSaved = false } = {}) {
  const isEdit = Boolean(existing);
  const saved = !isEdit && !ignoreSaved ? loadDraft('expenses') : null; // unsaved draft of a new expense
  const d = existing || {
    expense_date: saved?.expense_date || todayStr(),
    category: saved?.category || 'Groceries & Dining',
    description: saved?.description || '',
    merchant: saved?.merchant || '',
    amount: saved?.amount ?? '',
    payment_method: saved?.payment_method || 'Debit Card',
    is_recurring: saved?.is_recurring ? 1 : 0,
    notes: saved?.notes || '',
  };

  openModal(
    isEdit ? 'Edit Expense' : 'Log Monthly Expense',
    `
    <form id="expense-form">
      <div class="form-row-2">
        <div class="form-group"><label>Date</label><input type="date" name="expense_date" required value="${escapeHtml(d.expense_date)}" /></div>
        <div class="form-group"><label>Amount *</label><input type="number" step="0.01" min="0.01" name="amount" required value="${d.amount}" /></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Category</label>
          <select name="category">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${d.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Payment Method</label>
          <select name="payment_method">
            ${PAYMENT_METHODS.map((pm) => `<option value="${escapeHtml(pm)}" ${d.payment_method === pm ? 'selected' : ''}>${escapeHtml(pm)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Description *</label><input type="text" name="description" required placeholder="e.g. Monthly Rent, Grocery Run" value="${escapeHtml(d.description)}" /></div>
        <div class="form-group"><label>Merchant / Payee</label><input type="text" name="merchant" placeholder="Store, Landlord, Utility" value="${escapeHtml(d.merchant)}" /></div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" name="is_recurring" ${d.is_recurring ? 'checked' : ''} />
        <span>Mark as recurring monthly bill</span>
      </label>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" value="${escapeHtml(d.notes)}" /></div>
      <div class="modal-footer">
        ${!isEdit ? '<button type="button" class="btn btn-ghost btn-clear-left" id="exp-clear-last">Clear</button>' : ''}
        <button type="button" class="btn btn-outline" id="exp-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="exp-submit">${isEdit ? 'Update Expense' : 'Save Expense'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('exp-cancel').addEventListener('click', closeModal);

  // ---- Draft autosave (new expenses only): saved on every change and kept when the modal is closed ----
  const expenseForm = document.getElementById('expense-form');
  let draftActive = !isEdit;
  const persistDraft = () => {
    if (!draftActive) return;
    const fd = new FormData(expenseForm);
    saveDraft('expenses', {
      expense_date: String(fd.get('expense_date') || ''),
      amount: String(fd.get('amount') ?? ''),
      category: String(fd.get('category') || ''),
      payment_method: String(fd.get('payment_method') || ''),
      description: String(fd.get('description') || ''),
      merchant: String(fd.get('merchant') || ''),
      is_recurring: fd.get('is_recurring') === 'on',
      notes: String(fd.get('notes') || ''),
    });
  };
  if (!isEdit) {
    expenseForm.addEventListener('input', persistDraft);
    expenseForm.addEventListener('change', persistDraft);
  }
  const expClearBtn = document.getElementById('exp-clear-last');
  if (expClearBtn) {
    expClearBtn.addEventListener('click', () => {
      draftActive = false;
      clearDraft('expenses'); // wipe the saved draft, then reopen the form empty
      openExpenseModal(null, { ignoreSaved: true });
    });
  }
  if (saved) toast('Your unsaved entries were restored.', 'info', 'Draft restored');
  document.getElementById('expense-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('exp-submit');
    await withBusyButton(submitBtn, 'Saving...', async () => {
      const fd = new FormData(e.target);
      const payload = {
        ...Object.fromEntries(fd.entries()),
        is_recurring: fd.get('is_recurring') === 'on',
      };
      try {
        if (isEdit) {
          await apiRequest(`/api/expenses/${existing.id}`, { method: 'PUT', body: payload });
          toast('Expense updated');
        } else {
          await apiRequest('/api/expenses', { method: 'POST', body: payload });
          draftActive = false; // saved for real: the draft is no longer needed
          clearDraft('expenses');
          toast('Expense logged');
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

