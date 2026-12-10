// ============================================================================
// ClearLedger — API Client, Local Date Helpers & Formatters
// ============================================================================
export const CURRENCY_SYMBOLS = {
  PHP: '₱',
  USD: '$',
  EUR: '€',
  GBP: '£',
  SGD: 'S$',
  AUD: 'A$',
  CAD: 'C$',
  JPY: '¥',
};

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function round2(n) {
  return Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
}

// Local-timezone date helpers (avoids UTC date shift in early morning hours)
export function todayStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMoney(amount, currency = 'PHP') {
  const n = Number(amount) || 0;
  const sym = CURRENCY_SYMBOLS[currency] || `${currency} `;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: currency === 'JPY' ? 0 : 2,
    maximumFractionDigits: currency === 'JPY' ? 0 : 2,
  });
  return `${sign}${sym}${formatted}`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  const parts = String(iso).slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatMonthLabel(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const DEFAULT_TIMEOUT_MS = 15000;

export async function apiRequest(url, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: userSignal, ...rest } = options;
  const method = String(rest.method || 'GET').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(rest.headers || {}) };
  const opts = {
    credentials: 'same-origin',
    ...(method === 'GET' && rest.cache === undefined ? { cache: 'no-store' } : {}),
    ...rest,
    headers,
  };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
  }

  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  const onUserAbort = () => controller.abort(userSignal.reason);

  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort(userSignal.reason);
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
  }
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  opts.signal = controller.signal;

  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error('Request timed out. Please check your connection and try again.');
      timeoutErr.code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (userSignal) userSignal.removeEventListener('abort', onUserAbort);
  }

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (res.status !== 204) {
    const raw = await res.text();
    if (contentType.includes('application/json')) {
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        data = raw;
      }
    } else {
      data = raw;
    }
  }

  if (!res.ok) {
    if (
      res.status === 401
      && !url.startsWith('/api/auth/')
      && !controller.signal.aborted
      && typeof unauthorizedHandler === 'function'
    ) {
      unauthorizedHandler();
    }
    const msg = (data && typeof data === 'object' && data.error) || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}
