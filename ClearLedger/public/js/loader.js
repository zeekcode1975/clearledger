// ============================================================================
// ClearLedger — Unified Workspace Loader (AppLoader)
// Shared shimmer skeleton, aria-busy lifecycle, 220ms anti-flash threshold,
// smooth 0.2s reveal transition, and timeout/retry error recovery across views.
// ============================================================================
import { escapeHtml } from './api.js';

const DEFAULT_MIN_MS = 220;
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

function tableSkeletonHTML(label = 'Loading ledger') {
  const widths = ['62%', '48%', '74%', '55%', '66%'];
  return `
    <div class="cl-load-shell" role="status" aria-label="${escapeHtml(label)}">
      <div class="cl-skel-stats">
        ${Array.from({ length: 4 }, () => `
          <div class="card cl-skel-stat-card">
            <span class="cl-skel cl-skel-line xs"></span>
            <span class="cl-skel cl-skel-line md"></span>
          </div>`).join('')}
      </div>
      <div class="card cl-skel-table-card">
        <div class="cl-skel-bar">
          <span class="cl-skel cl-skel-line md"></span>
          <span class="cl-skel cl-skel-btn"></span>
        </div>
        <div class="cl-skel-rows">
          ${widths.map((w) => `
            <div class="cl-skel-row">
              <span class="cl-skel cl-skel-line" style="width:${w}"></span>
              <span class="cl-skel cl-skel-line cl-skel-date"></span>
              <span class="cl-skel cl-skel-badge"></span>
              <span class="cl-skel cl-skel-line cl-skel-num"></span>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}

function formSkeletonHTML(label = 'Loading settings') {
  return `
    <div class="cl-load-shell" role="status" aria-label="${escapeHtml(label)}">
      <div class="cl-skel-grid">
        ${Array.from({ length: 2 }, () => `
          <div class="card cl-skel-card">
            <span class="cl-skel cl-skel-line md"></span>
            <span class="cl-skel cl-skel-line sm"></span>
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-btn"></span>
          </div>`).join('')}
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
              <span class="cl-skel cl-skel-avatar"></span>
              <div class="cl-skel-chat-lines">
                <span class="cl-skel cl-skel-line sm"></span>
                <span class="cl-skel cl-skel-line md"></span>
              </div>
            </div>`).join('')}
        </div>
        <div class="cl-skel-chat-body">
          <span class="cl-skel cl-skel-bubble left"></span>
          <span class="cl-skel cl-skel-bubble right"></span>
          <span class="cl-skel cl-skel-bubble left short"></span>
          <span class="cl-skel cl-skel-bubble right"></span>
        </div>
      </div>
    </div>`;
}

function timerSkeletonHTML() {
  return `
    <div class="cl-load-shell" role="status" aria-label="Loading focus timer">
      <div class="cl-skel-timer">
        <div class="card cl-skel-card cl-skel-ring-card">
          <span class="cl-skel cl-skel-ring"></span>
          <span class="cl-skel cl-skel-line md"></span>
          <span class="cl-skel cl-skel-btn"></span>
        </div>
        <div class="cl-skel-timer-side">
          <div class="cl-skel-stats">
            ${Array.from({ length: 4 }, () => `
              <div class="card cl-skel-stat-card">
                <span class="cl-skel cl-skel-line xs"></span>
                <span class="cl-skel cl-skel-line md"></span>
              </div>`).join('')}
          </div>
          <div class="card cl-skel-table-card">
            <span class="cl-skel cl-skel-line md"></span>
            <span class="cl-skel cl-skel-field"></span>
            <span class="cl-skel cl-skel-field"></span>
          </div>
        </div>
      </div>
    </div>`;
}

export function getSkeletonHTML(preset = 'dashboard') {
  switch (preset) {
    case 'salary':
      return tableSkeletonHTML('Loading salary ledger');
    case 'expenses':
      return tableSkeletonHTML('Loading monthly expenses');
    case 'profile':
      return formSkeletonHTML('Loading profile');
    case 'settings':
      return formSkeletonHTML('Loading settings');
    case 'chat':
      return chatSkeletonHTML();
    case 'timer':
      return timerSkeletonHTML();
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
  /**
   * Show a unified skeleton or soft refresh state on a container.
   * Returns a token used by hide() so overlapping transitions stay race-safe.
   */
  show(container, { preset = 'dashboard', mode = 'skeleton', minMs = DEFAULT_MIN_MS } = {}) {
    if (!container) return null;
    const token = { startedAt: Date.now(), minMs, mode, preset, active: true };
    activeTokens.set(container, token);
    container.setAttribute('aria-busy', 'true');
    if (mode === 'refresh') {
      container.classList.add('is-refreshing');
    } else {
      container.classList.add('is-loading');
      container.innerHTML = getSkeletonHTML(preset);
    }
    return token;
  },

  /**
   * Wait out any remaining anti-flash threshold and clear the loading state.
   */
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
    if (reveal) {
      container.classList.remove('cl-fade-in');
      void container.offsetWidth;
      container.classList.add('cl-fade-in');
    }
    return true;
  },

  /**
   * Wrap an async task with unified skeleton/refresh state, timeout guard,
   * 220ms minimum anti-flash display, and optional error retry card.
   */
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
