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
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"')
    .replace(/'/g, ''');
}

const STORAGE_KEY = 'clearledger_local_db_v1';

function createSampleTransactions() {
  const today = new Date().toISOString().slice(0, 10);
  return [
    { id: 'tx-1', type: 'income', category: 'Salary', description: 'Monthly Pay', amount: 25000, date: today },
    { id: 'tx-2', type: 'expense', category: 'Food', description: 'Groceries & Coffee', amount: 1850, date: today },
    { id: 'tx-3', type: 'expense', category: 'Utilities', description: 'Internet & Bills', amount: 1500, date: today },
  ];
}

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { users: [], currentUser: null, transactions: [] };
    }
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      currentUser: parsed.currentUser || null,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  } catch {
    return { users: [], currentUser: null, transactions: [] };
  }
}

function saveDb(db) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function createHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function handleLocalApi(url, method, body) {
  const cleanUrl = url.split('?')[0];
  const db = loadDb();

  if (cleanUrl === '/api/auth/register' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) {
      throw createHttpError('Email is required', 400);
    }
    if (db.users.some((u) => u.email === email)) {
      throw createHttpError('An account with that email already exists', 409);
    }

    const useSample = Boolean(body.sampleData ?? body.regSample ?? body.sample);
    const user = {
      id: `usr_${Date.now()}`,
      name: String(body.name || body.fullName || email.split('@')[0] || 'Personal User').trim(),
      email,
      currency: CURRENCY_SYMBOLS[body.currency] ? body.currency : 'PHP',
      createdAt: new Date().toISOString(),
    };

    db.users.push(user);
    db.currentUser = user;
    if (useSample && db.transactions.length === 0) {
      db.transactions = createSampleTransactions();
    }
    saveDb(db);

    return { ok: true, user, transactions: db.transactions };
  }

  if (cleanUrl === '/api/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === email) || {
      id: `usr_${Date.now()}`,
      name: email.split('@')[0] || 'Personal User',
      email,
      currency: 'PHP',
      createdAt: new Date().toISOString(),
    };
    if (!db.users.some((u) => u.email === email)) {
      db.users.push(user);
    }
    db.currentUser = user;
    saveDb(db);
    return { ok: true, user };
  }

  if (cleanUrl === '/api/auth/logout' && method === 'POST') {
    db.currentUser = null;
    saveDb(db);
    return { ok: true };
  }

  if (cleanUrl === '/api/auth/me' && method === 'GET') {
    return { user: db.currentUser, transactions: db.transactions };
  }

  if (cleanUrl === '/api/transactions' && method === 'GET') {
    return { transactions: db.transactions };
  }

  if (cleanUrl === '/api/transactions' && method === 'POST') {
    const item = {
      id: `tx_${Date.now()}`,
      type: body.type === 'income' ? 'income' : 'expense',
      category: String(body.category || 'General'),
      description: String(body.description || body.note || '').trim(),
      amount: Number(body.amount) || 0,
      date: String(body.date || new Date().toISOString().slice(0, 10)),
    };
    db.transactions.unshift(item);
    saveDb(db);
    return { ok: true, transaction: item, transactions: db.transactions };
  }

  if (cleanUrl.startsWith('/api/transactions/') && method === 'DELETE') {
    const id = cleanUrl.split('/').pop();
    db.transactions = db.transactions.filter((t) => t.id !== id);
    saveDb(db);
    return { ok: true, transactions: db.transactions };
  }

  return { ok: true, data: null };
}

export async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  let parsedBody = {};

  if (options.body) {
    if (typeof options.body === 'string') {
      try {
        parsedBody = JSON.parse(options.body);
      } catch {
        parsedBody = {};
      }
    } else {
      parsedBody = options.body;
    }
  }

  if (typeof url === 'string' && url.startsWith('/api/')) {
    return handleLocalApi(url, method, parsedBody);
  }

  const opts = {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
  }

  const res = await fetch(url, opts);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = (data && data.error) || `Request failed (${res.status})`;
    throw createHttpError(msg, res.status);
  }
  return data;
}
