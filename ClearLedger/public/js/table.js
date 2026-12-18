import { apiRequest, formatDate, escapeHtml } from './api.js';
import { confirmDialog } from './dialog.js';
import { setBusy } from './busy.js';

// ============================================================================
// 1. SORTABLE TABLE ENGINE (TRACKED BY HEADER LABEL — SAFE IN BULK MODE)
// ============================================================================
const SORT_ICON = '<span class="sort-arrows" aria-hidden="true"><svg class="up" width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 0 9 6H0z" fill="currentColor" /></svg><svg class="down" width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 6 0 0h9z" fill="currentColor" /></svg></span>';
const sortMemory = new Map(); // tableKey -> { label, dir }
const sortCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const MONTH_RX = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE_PATTERNS = [
  /^\d{4}-\d{2}-\d{2}/,
  new RegExp(`^${MONTH_RX}\\s+\\d{1,2},?\\s+\\d{4}`, 'i'),
  new RegExp(`^\\d{1,2}\\s+${MONTH_RX},?\\s+\\d{4}`, 'i'),
  /^\d{1,2}\/\d{1,2}\/\d{2,4}/,
];
const NUMBER_RX = /^([-−+])?\s*(?:[A-Za-z]{1,4}\.?|[$₱€£¥])?\s*([-−+])?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|[A-Za-z]{1,4})?$/;

function readSortValue(cell) {
  if (!cell) return { type: 'empty' };
  const lead = cell.querySelector('strong');
  const text = ((lead || cell).textContent || '').replace(/\s+/g, ' ').trim();
  if (!text || text === '—' || text === '-' || text === '–') return { type: 'empty' };

  if (DATE_PATTERNS.some((rx) => rx.test(text))) {
    const t = Date.parse(text);
    if (!Number.isNaN(t)) return { type: 'date', value: t };
  }
  const m = NUMBER_RX.exec(text);
  if (m) {
    const neg = m[1] === '-' || m[1] === '−' || m[2] === '-' || m[2] === '−';
    const n = parseFloat(`${m[3].replace(/,/g, '')}${m[4] || ''}`);
    if (!Number.isNaN(n)) return { type: 'number', value: neg ? -n : n };
  }
  return { type: 'text', value: text };
}

function applyTableSort(table, colIndex, dir) {
  const tbody = table.tBodies[0];
  if (!tbody) return;
  const rows = Array.from(tbody.rows);
  if (!rows.length || rows.some((r) => r.querySelector('td[colspan]'))) return;

  const keyed = rows.map((row) => ({ row, v: readSortValue(row.cells[colIndex]), i: Number(row.dataset.sortIdx) }));
  const sign = dir === 'desc' ? -1 : 1;

  keyed.sort((x, y) => {
    const xe = x.v.type === 'empty';
    const ye = y.v.type === 'empty';
    if (xe || ye) return xe === ye ? x.i - y.i : xe ? 1 : -1;
    const cmp = x.v.type === y.v.type && x.v.type !== 'text'
      ? x.v.value - y.v.value
      : sortCollator.compare(String(x.v.value), String(y.v.value));
    return cmp * sign || x.i - y.i;
  });

  keyed.forEach(({ row }) => tbody.appendChild(row));
  table.querySelectorAll('thead th.th-sortable').forEach((th) => {
    th.setAttribute('aria-sort', th.cellIndex === colIndex ? (dir === 'desc' ? 'descending' : 'ascending') : 'none');
  });
}

function enhanceSortableTable(table, mainContent, getActiveView) {
  if (table.dataset.sortReady) return;
  const headRow = table.tHead?.rows[0];
  const tbody = table.tBodies[0];
  if (!headRow || !tbody) return;

  table.dataset.sortReady = '1';
  Array.from(tbody.rows).forEach((r, i) => { r.dataset.sortIdx = i; });

  const allTables = Array.from(mainContent.querySelectorAll('table.ledger-table'));
  const tableKey = table.closest('#modal-body') ? null : `${getActiveView()}:${allTables.indexOf(table)}`;

  Array.from(headRow.cells).forEach((th) => {
    const label = th.textContent.trim();
    if (!label || /^actions?$/i.test(label) || th.hasAttribute('data-nosort')) return;

    th.dataset.sortLabel = label;
    th.innerHTML = `<span class="th-sort-inner"><span class="th-label">${th.innerHTML}</span>${SORT_ICON}</span>`;
    th.classList.add('th-sortable');
    th.setAttribute('aria-sort', 'none');
    th.setAttribute('tabindex', '0');
    th.setAttribute('title', `Sort by ${label}`);

    const toggle = () => {
      const dir = th.getAttribute('aria-sort') === 'ascending' ? 'desc' : 'asc';
      applyTableSort(table, th.cellIndex, dir);
      if (tableKey) sortMemory.set(tableKey, { label, dir });
    };

    th.addEventListener('click', toggle);
    th.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });
  });

  // Re-apply saved sort by matching column header label (survives checkbox column toggle)
  const saved = tableKey && sortMemory.get(tableKey);
  if (saved) {
    const match = Array.from(headRow.cells).find((th) => th.dataset.sortLabel === saved.label);
    if (match) applyTableSort(table, match.cellIndex, saved.dir);
  }
}

export function initTableSorting({ mainContent, modalBody, getActiveView }) {
  let queued = false;
  const enhanceAll = () => {
    [mainContent, modalBody].forEach((host) => {
      if (host) host.querySelectorAll('table.ledger-table').forEach((t) => enhanceSortableTable(t, mainContent, getActiveView));
    });
  };
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      enhanceAll();
    });
  });
  [mainContent, modalBody].forEach((node) => node && observer.observe(node, { childList: true, subtree: true }));
  enhanceAll();
}

// ============================================================================
// 2. BULK COPY / PASTE / DELETE ENGINE (TAB-LOCKED & FILTER-SAFE)
// ============================================================================
export const BULK_CONFIG = {
  salary: { endpoint: '/api/salaries', tabLabel: 'Salary & Basic Pay', singular: 'salary record', plural: 'salary records' },
  expenses: { endpoint: '/api/expenses', tabLabel: 'Monthly Expenses', singular: 'expense', plural: 'expenses' },
};

export function createBulkController({ state, container, onRender, onRefresh, onToast }) {
  const isBulkMode = (tab) => state.bulkDelete.activeTab === tab;
  const isBulkCopyMode = (tab) => state.bulkCopy.activeTab === tab;

  function renderDeleteControls(tab, totalVisible) {
    if (!totalVisible || isBulkCopyMode(tab)) return '';
    if (!isBulkMode(tab)) {
      return `<button type="button" class="btn btn-outline btn-sm" data-bulk-enter="${tab}">Delete</button>`;
    }
    const count = state.bulkDelete.selectedIds.size;
    const allSelected = count >= totalVisible;
    return `
      <button type="button" class="btn btn-outline btn-sm" data-bulk-select-all="${tab}">${allSelected ? 'Deselect All' : 'Select All'}</button>
      <button type="button" class="btn btn-danger btn-sm" data-bulk-confirm="${tab}" ${count === 0 ? 'disabled' : ''}>Delete Selected (${count})</button>
      <button type="button" class="btn btn-ghost btn-sm" data-bulk-cancel="${tab}">Cancel</button>
    `;
  }

  function renderCopyControls(tab, totalVisible) {
    if (!totalVisible || isBulkMode(tab)) return '';
    if (!isBulkCopyMode(tab)) {
      return `<button type="button" class="btn btn-outline btn-sm" data-copy-enter="${tab}">Copy</button>`;
    }
    const count = state.bulkCopy.selectedIds.size;
    const allSelected = count >= totalVisible;
    const hasClipboard = state.clipboard.tab === tab && state.clipboard.items.length > 0;
    return `
      <button type="button" class="btn btn-outline btn-sm" data-copy-select-all="${tab}">${allSelected ? 'Deselect All' : 'Select All'}</button>
      <button type="button" class="btn btn-primary btn-sm" data-copy-confirm="${tab}" ${count === 0 ? 'disabled' : ''}>Copy Selected (${count})</button>
      <button type="button" class="btn btn-outline btn-sm" id="paste-${tab}-btn" ${hasClipboard ? '' : 'disabled'}>${hasClipboard ? `Paste (${escapeHtml(state.clipboard.label)})` : 'Paste'}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-copy-cancel="${tab}">Cancel</button>
    `;
  }

  function serializeRecord(tab, rec) {
    if (tab === 'salary') {
      return {
        label: rec.period_label || formatDate(rec.pay_date),
        payload: {
          pay_date: rec.pay_date,
          pay_frequency: rec.pay_frequency,
          period_label: rec.period_label,
          employer: rec.employer || '',
          basic_pay: Number(rec.basic_pay) || 0,
          allowances: Number(rec.allowances) || 0,
          overtime_pay: Number(rec.overtime_pay) || 0,
          bonuses: Number(rec.bonuses) || 0,
          other_income: Number(rec.other_income) || 0,
          tax_deduction: Number(rec.tax_deduction) || 0,
          statutory_deduction: Number(rec.statutory_deduction) || 0,
          loan_deduction: Number(rec.loan_deduction) || 0,
          other_deduction: Number(rec.other_deduction) || 0,
          notes: rec.notes || '',
        },
      };
    }
    if (tab === 'expenses') {
      return {
        label: rec.description || rec.category || 'Expense',
        payload: {
          expense_date: rec.expense_date,
          description: rec.description,
          category: rec.category,
          amount: Number(rec.amount) || 0,
          payment_method: rec.payment_method,
          merchant: rec.merchant || '',
          is_recurring: Boolean(rec.is_recurring),
          notes: rec.notes || '',
        },
      };
    }
    return null;
  }

  function copyRecords(tab, records) {
    const serialized = records.map((r) => serializeRecord(tab, r)).filter(Boolean);
    if (!serialized.length) return;
    const cfg = BULK_CONFIG[tab];
    const label = serialized.length === 1 ? serialized[0].label : `${serialized.length} ${cfg.plural}`;
    state.clipboard = { tab, label, items: serialized.map((s) => s.payload) };
    onToast(`Copied ${label} (${cfg.tabLabel})`);
    onRender();
  }

  function copySingle(tab, rec) {
    state.bulkDelete.activeTab = null;
    state.bulkDelete.selectedIds.clear();
    state.bulkCopy.activeTab = tab;
    state.bulkCopy.selectedIds.clear();
    copyRecords(tab, [rec]);
  }

  async function pasteToTab(tab) {
    if (!state.clipboard.items.length || state.clipboard.tab !== tab) {
      onToast('Nothing copied for this tab', 'error');
      return;
    }
    const pasteBtn = document.getElementById(`paste-${tab}-btn`);
    const restorePaste = setBusy(pasteBtn, 'Pasting...');
    try {
      const cfg = BULK_CONFIG[tab];
      for (const item of state.clipboard.items) {
        await apiRequest(cfg.endpoint, { method: 'POST', body: { ...item } });
      }
      onToast(`Pasted ${state.clipboard.label} to ${cfg.tabLabel}`);
      await onRefresh();
      onRender();
    } catch (err) {
      onToast(err.message || 'Paste failed', 'error');
      restorePaste();
      onRender();
    }
  }

  function bindDeleteControls(tab, visibleIds) {
    // Prune any previously selected IDs that are now hidden by filters
    const visibleSet = new Set(visibleIds);
    if (isBulkMode(tab)) {
      for (const id of Array.from(state.bulkDelete.selectedIds)) {
        if (!visibleSet.has(id)) state.bulkDelete.selectedIds.delete(id);
      }
    }

    const enterBtn = container.querySelector(`[data-bulk-enter="${tab}"]`);
    if (enterBtn) {
      enterBtn.addEventListener('click', () => {
        state.bulkCopy.activeTab = null;
        state.bulkCopy.selectedIds.clear();
        state.clipboard = { tab: null, label: '', items: [] };
        state.bulkDelete.activeTab = tab;
        state.bulkDelete.selectedIds.clear();
        onRender();
      });
    }

    const cancelBtn = container.querySelector(`[data-bulk-cancel="${tab}"]`);
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        state.bulkDelete.activeTab = null;
        state.bulkDelete.selectedIds.clear();
        onRender();
      });
    }

    const syncUI = () => {
      const count = state.bulkDelete.selectedIds.size;
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkDelete.selectedIds.has(id));
      const selAllBtn = container.querySelector(`[data-bulk-select-all="${tab}"]`);
      if (selAllBtn) selAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
      const masterCb = container.querySelector(`[data-bulk-master="${tab}"]`);
      if (masterCb) {
        masterCb.checked = allSelected;
        masterCb.indeterminate = count > 0 && !allSelected;
      }
      const confirmBtn = container.querySelector(`[data-bulk-confirm="${tab}"]`);
      if (confirmBtn) {
        confirmBtn.textContent = `Delete Selected (${count})`;
        confirmBtn.disabled = count === 0;
      }
    };

    const toggleAll = (selectAll) => {
      state.bulkDelete.selectedIds.clear();
      if (selectAll) visibleIds.forEach((id) => state.bulkDelete.selectedIds.add(id));
      container.querySelectorAll(`[data-bulk-cb="${tab}"]`).forEach((cb) => { cb.checked = selectAll; });
      syncUI();
    };

    const selAllBtn = container.querySelector(`[data-bulk-select-all="${tab}"]`);
    if (selAllBtn) {
      selAllBtn.addEventListener('click', () => {
        const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkDelete.selectedIds.has(id));
        toggleAll(!allSelected);
      });
    }

    const masterCb = container.querySelector(`[data-bulk-master="${tab}"]`);
    if (masterCb) masterCb.addEventListener('change', () => toggleAll(masterCb.checked));

    container.querySelectorAll(`[data-bulk-cb="${tab}"]`).forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.bulkId);
        if (cb.checked) state.bulkDelete.selectedIds.add(id);
        else state.bulkDelete.selectedIds.delete(id);
        syncUI();
      });
    });

    const confirmBtn = container.querySelector(`[data-bulk-confirm="${tab}"]`);
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        const ids = Array.from(state.bulkDelete.selectedIds);
        if (!ids.length) return;
        const cfg = BULK_CONFIG[tab];
        const label = ids.length === 1 ? cfg.singular : cfg.plural;
        try {
          await confirmDialog({
            title: `Delete ${ids.length} selected ${label}?`,
            message: 'This cannot be undone.',
            confirmText: 'Delete',
            danger: true,
            busyText: 'Deleting...',
            onConfirm: async () => {
              for (const id of ids) {
                await apiRequest(`${cfg.endpoint}/${id}`, { method: 'DELETE' });
              }
              state.bulkDelete.activeTab = null;
              state.bulkDelete.selectedIds.clear();
              onToast(`Deleted ${ids.length} ${label}`);
              await onRefresh();
              onRender();
            },
          });
        } catch (err) {
          onToast(err.message || 'Failed to delete selected items', 'error');
          onRender();
        }
      });
    }

    if (isBulkMode(tab)) syncUI();
  }

  function bindCopyControls(tab, visibleRecords) {
    const visibleIds = visibleRecords.map((r) => r.id);
    const visibleSet = new Set(visibleIds);
    if (isBulkCopyMode(tab)) {
      for (const id of Array.from(state.bulkCopy.selectedIds)) {
        if (!visibleSet.has(id)) state.bulkCopy.selectedIds.delete(id);
      }
    }

    const enterBtn = container.querySelector(`[data-copy-enter="${tab}"]`);
    if (enterBtn) {
      enterBtn.addEventListener('click', () => {
        state.bulkDelete.activeTab = null;
        state.bulkDelete.selectedIds.clear();
        state.bulkCopy.activeTab = tab;
        state.bulkCopy.selectedIds.clear();
        onRender();
      });
    }

    const cancelBtn = container.querySelector(`[data-copy-cancel="${tab}"]`);
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        state.bulkCopy.activeTab = null;
        state.bulkCopy.selectedIds.clear();
        state.clipboard = { tab: null, label: '', items: [] };
        onRender();
      });
    }

    const syncUI = () => {
      const count = state.bulkCopy.selectedIds.size;
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkCopy.selectedIds.has(id));
      const selAllBtn = container.querySelector(`[data-copy-select-all="${tab}"]`);
      if (selAllBtn) selAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
      const masterCb = container.querySelector(`[data-copy-master="${tab}"]`);
      if (masterCb) {
        masterCb.checked = allSelected;
        masterCb.indeterminate = count > 0 && !allSelected;
      }
      const confirmBtn = container.querySelector(`[data-copy-confirm="${tab}"]`);
      if (confirmBtn) {
        confirmBtn.textContent = `Copy Selected (${count})`;
        confirmBtn.disabled = count === 0;
      }
    };

    const toggleAll = (selectAll) => {
      state.bulkCopy.selectedIds.clear();
      if (selectAll) visibleIds.forEach((id) => state.bulkCopy.selectedIds.add(id));
      container.querySelectorAll(`[data-copy-cb="${tab}"]`).forEach((cb) => { cb.checked = selectAll; });
      syncUI();
    };

    const selAllBtn = container.querySelector(`[data-copy-select-all="${tab}"]`);
    if (selAllBtn) {
      selAllBtn.addEventListener('click', () => {
        const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkCopy.selectedIds.has(id));
        toggleAll(!allSelected);
      });
    }

    const masterCb = container.querySelector(`[data-copy-master="${tab}"]`);
    if (masterCb) masterCb.addEventListener('change', () => toggleAll(masterCb.checked));

    container.querySelectorAll(`[data-copy-cb="${tab}"]`).forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.copyId);
        if (cb.checked) state.bulkCopy.selectedIds.add(id);
        else state.bulkCopy.selectedIds.delete(id);
        syncUI();
      });
    });

    const confirmBtn = container.querySelector(`[data-copy-confirm="${tab}"]`);
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        const selected = visibleRecords.filter((r) => state.bulkCopy.selectedIds.has(r.id));
        if (!selected.length) return;
        state.bulkCopy.selectedIds.clear();
        copyRecords(tab, selected);
      });
    }

    const pasteBtn = document.getElementById(`paste-${tab}-btn`);
    if (pasteBtn) pasteBtn.addEventListener('click', () => pasteToTab(tab));

    if (isBulkCopyMode(tab)) syncUI();
  }

  return {
    isBulkMode,
    isBulkCopyMode,
    renderDeleteControls,
    renderCopyControls,
    bindDeleteControls,
    bindCopyControls,
    copySingle,
    pasteToTab,
  };
}
