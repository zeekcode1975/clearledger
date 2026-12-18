// ============================================================================
// ClearLedger — Unified Workspace Loader (AppLoader)
// Copies ClearLedger's Dashboard & Focus Timer shimmer design (--well-bg ->
// --hover-bg-strong, 1.4s shimmer, 0.2s ease fade-in) across every view,
// with aria-busy semantics, anti-flash timing, timeout guard, and retry cards.
// ============================================================================
import { escapeHtml } from './api.js';

const DEFAULT_MIN_MS = 0;
const DEFAULT_TIMEOUT_MS = 15000;
const activeTokens = new WeakMap();

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dashboardSkeletonHTML() {
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading dashboard">
      <div class="cl-skel-bar">
        <span class="cl-skel cl-skel-pill"></span>
        <span class="cl-skel cl-skel-btn"></span>
      </div>
      <div class="card cl-skel-hero">
        <span class="cl-skel cl-skel-line sm"></span>
        <span class="cl-skel cl-skel-line lg"></span>
        <span class="cl-skel cl-skel-track"></span>
        <div class="cl-skel-metrics">
          <span class="cl-skel cl-skel-box"></span>
          <span class="cl-skel cl-skel-box"></span>
          <span class="cl-skel cl-skel-box"></span>
        </div>
      </div>
      <div class="cl-skel-grid">
        <div class="card cl-skel-card">
          <span class="cl-skel cl-skel-line md"></span>
          <span class="cl-skel cl-skel-chart"></span>
        </div>
        <div class="card cl-skel-card">
          <span class="cl-skel cl-skel-line md"></span>
          <span class="cl-skel cl-skel-chart"></span>
        </div>
      </div>
    </div>`;
}

function salarySkeletonHTML() {
  const widths = ['62%', '48%', '74%', '55%', '66%'];
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading salary ledger">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Salary &amp; Payslip Register</h3>
            <p class="card-subtitle">Complete history of basic pay, allowances, bonuses, and payroll deductions</p>
          </div>
          <span class="cl-skel cl-skel-btn" aria-hidden="true"></span>
        </div>
        <div class="table-wrap is-loading" aria-busy="true">
          <table class="ledger-table cl-skel-table" aria-label="Loading salary records">
            <thead>
              <tr>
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
              ${widths.map((w) => `
                <tr>
                  <td><span class="cl-skel cl-skel-line cl-skel-date"></span></td>
                  <td><span class="cl-skel cl-skel-line" style="width:${w}"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-act"></span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
}

function expensesSkeletonHTML() {
  const widths = ['58%', '72%', '46%', '64%', '52%'];
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading monthly expenses">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Monthly Cutoff Summary</h3>
            <p class="card-subtitle">Net Pay by pay date minus expenses logged in the same half of the month</p>
          </div>
          <span class="cl-skel cl-skel-btn" aria-hidden="true"></span>
        </div>
        <div class="card-body">
          <div class="cl-skel-metrics">
            <span class="cl-skel cl-skel-box"></span>
            <span class="cl-skel cl-skel-box"></span>
            <span class="cl-skel cl-skel-box"></span>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Expense Ledger</h3>
            <p class="card-subtitle">Loading logged expenses and category totals</p>
          </div>
          <span class="cl-skel cl-skel-btn" aria-hidden="true"></span>
        </div>
        <div class="table-wrap is-loading" aria-busy="true">
          <table class="ledger-table cl-skel-table" aria-label="Loading expenses">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Category</th>
                <th class="num">Amount</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${widths.map((w) => `
                <tr>
                  <td><span class="cl-skel cl-skel-line cl-skel-date"></span></td>
                  <td><span class="cl-skel cl-skel-line" style="width:${w}"></span></td>
                  <td><span class="cl-skel cl-skel-badge"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-dur"></span></td>
                  <td class="num"><span class="cl-skel cl-skel-line cl-skel-act"></span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
}

function profileSkeletonHTML() {
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading profile">
      <div class="card cl-skel-profile-hero">
        <div class="cl-skel-profile-main">
          <span class="cl-skel cl-skel-avatar" aria-hidden="true"></span>
          <div class="cl-skel-profile-meta">
            <span class="cl-skel cl-skel-line md"></span>
            <span class="cl-skel cl-skel-line sm"></span>
          </div>
        </div>
        <div class="cl-skel-metrics" style="min-width:260px;margin-top:0">
          <span class="cl-skel cl-skel-box"></span>
          <span class="cl-skel cl-skel-box"></span>
          <span class="cl-skel cl-skel-box"></span>
        </div>
      </div>
      <div class="cl-skel-grid">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Account Details</h3></div>
          <div class="card-body cl-skel-card" style="padding:20px">
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
            <span class="cl-skel cl-skel-btn"></span>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Security &amp; Avatar</h3></div>
          <div class="card-body cl-skel-card" style="padding:20px">
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
            <span class="cl-skel cl-skel-btn"></span>
          </div>
        </div>
      </div>
    </div>`;
}

function settingsSkeletonHTML() {
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading settings">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Financial Preferences</h3></div>
        <div class="card-body cl-skel-card" style="padding:20px">
          <div class="cl-skel-form-grid">
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
            <div class="cl-skel-field-group">
              <span class="cl-skel cl-skel-line xs"></span>
              <span class="cl-skel cl-skel-field"></span>
            </div>
          </div>
          <span class="cl-skel cl-skel-track"></span>
          <span class="cl-skel cl-skel-btn"></span>
        </div>
      </div>
      <div class="cl-skel-grid">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Appearance &amp; Theme</h3></div>
          <div class="card-body cl-skel-card" style="padding:20px">
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-field"></span>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Data &amp; Backup</h3></div>
          <div class="card-body cl-skel-card" style="padding:20px">
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-btn"></span>
          </div>
        </div>
      </div>
    </div>`;
}

function chatSkeletonHTML() {
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading messages">
      <div class="card cl-skel-chat">
        <div class="cl-skel-chat-rail">
          <span class="cl-skel cl-skel-field"></span>
          ${Array.from({ length: 5 }, () => `
            <div class="cl-skel-chat-row">
              <span class="cl-skel cl-skel-avatar-sm"></span>
              <div class="cl-skel-chat-lines">
                <span class="cl-skel cl-skel-line sm"></span>
                <span class="cl-skel cl-skel-line xs"></span>
              </div>
            </div>`).join('')}
        </div>
        <div class="cl-skel-chat-body">
          <span class="cl-skel cl-skel-bubble"></span>
          <span class="cl-skel cl-skel-bubble right"></span>
          <span class="cl-skel cl-skel-bubble short"></span>
          <span class="cl-skel cl-skel-bubble right"></span>
        </div>
      </div>
    </div>`;
}

export function getSkeletonHTML(preset = 'dashboard') {
  switch (preset) {
    case 'salary':
      return salarySkeletonHTML();
    case 'expenses':
      return expensesSkeletonHTML();
    case 'profile':
      return profileSkeletonHTML();
    case 'settings':
      return settingsSkeletonHTML();
    case 'chat':
      return chatSkeletonHTML();
    case 'dashboard':
    default:
      return dashboardSkeletonHTML();
  }
}

export function renderErrorCard(container, { title = 'Unable to load this section', message = '', onRetry = null } = {}) {
  if (!container) return;
  container.classList.remove('is-loading', 'is-refreshing');
  container.removeAttribute('aria-busy');
  container.innerHTML = `
    <div class="card cl-load-error cl-fade-in" role="alert">
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(message || 'Please check your connection and try again.')}</p>
      ${onRetry ? '<button type="button" class="btn btn-primary" data-cl-retry>Retry</button>' : ''}
    </div>
  `;
  if (onRetry) {
    container.querySelector('[data-cl-retry]')?.addEventListener('click', () => onRetry());
  }
}

export const AppLoader = {
  show(container, { preset = 'dashboard', mode = 'skeleton', minMs = DEFAULT_MIN_MS } = {}) {
    if (!container) return null;
    const token = { startedAt: Date.now(), minMs, mode, preset };
    activeTokens.set(container, token);
    container.setAttribute('aria-busy', 'true');
    if (mode === 'refresh') {
      container.classList.add('is-refreshing');
    } else {
      // Keep the current content visible until the next view is ready.
      // On first load the container is empty; never insert a skeleton.
      container.classList.remove('is-loading');
      container.classList.add('is-refreshing');
    }
    return token;
  },

  async hide(container, token = null, { reveal = true } = {}) {
    if (!container) return false;
    const current = activeTokens.get(container);
    if (token && current && current !== token) return false;

    const minMs = token?.minMs ?? current?.minMs ?? 0;
    const startedAt = token?.startedAt ?? current?.startedAt ?? 0;
    const remaining = minMs > 0 && startedAt > 0 ? minMs - (Date.now() - startedAt) : 0;
    if (remaining > 0) {
      await wait(remaining);
    }

    if (token && activeTokens.get(container) !== token) return false;
    activeTokens.delete(container);
    container.classList.remove('is-loading', 'is-refreshing');
    container.removeAttribute('aria-busy');
    // The caller renders the ready view immediately after hide().
    // Do not animate the previous content during the handoff.
    return true;
  },

  async wrap(container, task, options = {}) {
    const {
      preset = 'dashboard',
      mode = 'skeleton',
      minMs = DEFAULT_MIN_MS,
      timeoutMs = DEFAULT_TIMEOUT_MS,
      errorTitle = 'Unable to load your workspace',
      onRetry = null,
      onError = null,
      renderError = mode === 'skeleton',
      reveal = true,
    } = options;

    const token = this.show(container, { preset, mode, minMs });
    let timerId = null;

    const guarded = timeoutMs > 0
      ? Promise.race([
          Promise.resolve().then(task),
          new Promise((_, reject) => {
            timerId = setTimeout(() => {
              const err = new Error('The request timed out. Please try again.');
              err.code = 'ETIMEDOUT';
              reject(err);
            }, timeoutMs);
          }),
        ])
      : Promise.resolve().then(task);

    try {
      const result = await guarded;
      clearTimeout(timerId);
      const stillCurrent = await this.hide(container, token, { reveal });
      return { ok: true, applied: stillCurrent, value: result };
    } catch (err) {
      clearTimeout(timerId);
      if (token && activeTokens.get(container) !== token) {
        return { ok: false, applied: false, error: err };
      }
      activeTokens.delete(container);
      container?.classList.remove('is-loading', 'is-refreshing');
      container?.removeAttribute('aria-busy');
      if (renderError && container) {
        renderErrorCard(container, {
          title: errorTitle,
          message: err?.message,
          onRetry: onRetry || (() => this.wrap(container, task, options)),
        });
      }
      if (typeof onError === 'function') onError(err);
      return { ok: false, applied: true, error: err };
    }
  },

  renderError: renderErrorCard,
  getSkeletonHTML,
};
