// ============================================================================
// ClearLedger — Cloudflare Worker Backend (D1 Database + Web Crypto)
// ============================================================================
import { generateFinancialWorkbook } from './xlsx-worker.js';
import { ACHIEVEMENTS, ACHIEVEMENT_IDS } from './achievements.js';

// ============================================================================
// 1. CONSTANTS & D1 DATABASE ADAPTER
// ============================================================================
const SESSION_COOKIE_NAME = 'cl_session';
const SESSION_TTL_DAYS = 14;
const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;
const PBKDF2_ITERATIONS = 100000;

const ALLOWED_CURRENCIES = new Set(['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY']);
const AVATAR_IDS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];
const ALLOWED_AVATARS = new Set(AVATAR_IDS);
const DEMO_EMAIL = 'demo@clearledger.app';
const OAUTH_STATE_COOKIE = 'cl_oauth_state';
const MONTH_RX = /^\d{4}-\d{2}$/;
const ISO_DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

let userColumnsReady = false;

function pickRandomAvatar() {
  return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)];
}

async function ensureAvatarColumn(db) {
  if (userColumnsReady) return;
  try {
    const cols = await db.prepare('PRAGMA table_info(users)').all();
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('avatar')) {
      await db.prepare("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''").run();
    }
    if (!names.has('google_id')) {
      await db.prepare("ALTER TABLE users ADD COLUMN google_id TEXT NOT NULL DEFAULT ''").run();
    }
    userColumnsReady = true;
  } catch {
    userColumnsReady = true;
  }
}

function getGoogleConfig(env) {
  const clientId = String(env?.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env?.GOOGLE_CLIENT_SECRET || '').trim();
  return { clientId, clientSecret, enabled: Boolean(clientId && clientSecret) };
}

function sendRedirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of cookies) {
    if (c) headers.append('Set-Cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

const encoder = new TextEncoder();

function makeDb(d1) {
  return {
    prepare(sql) {
      const bound = (params) => {
        const stmt = d1.prepare(sql);
        const clean = params.map((v) => (v === undefined ? null : v));
        return clean.length ? stmt.bind(...clean) : stmt;
      };
      return {
        all: async (...p) => (await bound(p).all()).results || [],
        get: async (...p) => (await bound(p).first()) ?? undefined,
        run: async (...p) => {
          const r = await bound(p).run();
          return { lastInsertRowid: r.meta.last_row_id, changes: r.meta.changes };
        },
      };
    },
  };
}

// ============================================================================
// 2. AUTHENTICATION & COOKIES (WEB CRYPTO)
// ============================================================================
function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

async function verifyPassword(password, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100000) return false;
  try {
    const expected = fromHex(parts[3]);
    const actual = await pbkdf2(password, fromHex(parts[2]), iterations);
    if (expected.length !== actual.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= expected[i] ^ actual[i];
    return diff === 0;
  } catch {
    return false;
  }
}

async function createSession(db, userId) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  return { token, expires };
}

async function deleteSession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function parseCookies(req) {
  const header = req.headers.get('cookie') || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    let val = part.slice(idx + 1).trim();
    try {
      val = decodeURIComponent(val);
    } catch {
      // Keep raw value on malformed percent-encoding
    }
    cookies[key] = val;
  }
  return cookies;
}

async function getAuthenticatedUser(db, req) {
  const token = parseCookies(req)[SESSION_COOKIE_NAME];
  if (!token) return null;

  await ensureAvatarColumn(db);
  const row = await db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.avatar, u.google_id, u.currency, u.pay_frequency, u.savings_goal_pct, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await deleteSession(db, token);
    return null;
  }

  return { token, user: safeUser(row) };
}

function buildSessionCookie(token, secure, maxAgeSeconds = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

function buildClearSessionCookie(secure) {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

// ============================================================================
// 3. HTTP & VALIDATION HELPERS
// ============================================================================
function sendJson(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function readJsonBody(req) {
  const raw = await req.text();
  if (raw.length > 2 * 1024 * 1024) {
    const err = new Error('Payload too large');
    err.status = 413;
    throw err;
  }
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function getMonthKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function safeUser(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    avatar: ALLOWED_AVATARS.has(row.avatar) ? row.avatar : AVATAR_IDS[(Number(row.id) || 0) % AVATAR_IDS.length],
    google_linked: Boolean(row.google_id),
    currency: row.currency,
    pay_frequency: row.pay_frequency,
    savings_goal_pct: row.savings_goal_pct,
    created_at: row.created_at,
  };
}

function parseSalaryPayload(b) {
  const payDate = String(b.pay_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  if (!ISO_DATE_RX.test(payDate)) return { error: 'Valid pay date (YYYY-MM-DD) is required.' };

  const basic = round2(Math.max(0, num(b.basic_pay)));
  const allowances = round2(Math.max(0, num(b.allowances)));
  const ot = round2(Math.max(0, num(b.overtime_pay)));
  const bonuses = round2(Math.max(0, num(b.bonuses)));
  const otherInc = round2(num(b.other_income));
  const tax = round2(Math.max(0, num(b.tax_deduction)));
  const stat = round2(Math.max(0, num(b.statutory_deduction)));
  const loanDed = round2(Math.max(0, num(b.loan_deduction)));
  const otherDed = round2(Math.max(0, num(b.other_deduction)));

  const gross = round2(basic + allowances + ot + bonuses + otherInc);
  const totalDed = round2(tax + stat + loanDed + otherDed);
  const net = round2(gross - totalDed);

  return {
    data: {
      pay_date: payDate,
      period_label: String(b.period_label || 'Regular Cutoff').trim(),
      pay_frequency: String(b.pay_frequency || 'Semi-Monthly').trim(),
      employer: String(b.employer || '').trim(),
      basic_pay: basic,
      allowances,
      overtime_pay: ot,
      bonuses,
      other_income: otherInc,
      tax_deduction: tax,
      statutory_deduction: stat,
      loan_deduction: loanDed,
      other_deduction: otherDed,
      gross_pay: gross,
      total_deductions: totalDed,
      net_pay: net,
      notes: String(b.notes || '').trim(),
    },
  };
}

function parseExpensePayload(b) {
  const expenseDate = String(b.expense_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  if (!ISO_DATE_RX.test(expenseDate)) return { error: 'Valid expense date (YYYY-MM-DD) is required.' };

  const amount = round2(num(b.amount));
  if (amount <= 0) return { error: 'Amount must be greater than zero.' };

  const description = String(b.description || '').trim();
  if (!description) return { error: 'Description is required.' };

  return {
    data: {
      expense_date: expenseDate,
      category: String(b.category || 'Lifestyle & Misc').trim(),
      description,
      merchant: String(b.merchant || '').trim(),
      amount,
      payment_method: String(b.payment_method || 'Debit Card').trim(),
      is_recurring: b.is_recurring ? 1 : 0,
      notes: String(b.notes || '').trim(),
    },
  };
}

// ============================================================================
// 4. DEMO ACCOUNT & SAMPLE DATA SEEDER (BATCHED FOR D1 LIMITS)
// ============================================================================
function sqlLit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function insertMany(db, table, cols, rows) {
  if (!rows.length) return;
  const values = rows.map((r) => `(${r.map(sqlLit).join(', ')})`).join(',\n');
  await db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES\n${values}`).run();
}

function formatDateOffset(monthsOffset, day) {
  const now = new Date();
  const d = new Date(now.getUTCFullYear(), now.getUTCMonth() + monthsOffset, 1);
  const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(safeDay).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function monthNameOffset(monthsOffset) {
  const now = new Date();
  const d = new Date(now.getUTCFullYear(), now.getUTCMonth() + monthsOffset, 1);
  return d.toLocaleString('en-US', { month: 'long' });
}

async function ensureDemoAccount(db) {
  await ensureAvatarColumn(db);
  const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get('demo@clearledger.app');
  if (existing) return existing.id;

  const hash = await hashPassword('Demo1234!');
  const res = await db
    .prepare(
      `INSERT INTO users (full_name, email, password_hash, avatar, currency, pay_frequency, savings_goal_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('Alex Rivera', 'demo@clearledger.app', hash, 'mochi', 'PHP', 'Semi-Monthly', 25);

  const userId = Number(res.lastInsertRowid);
  await seedSampleDataForUser(db, userId);
  return userId;
}

async function seedSampleDataForUser(db, userId) {
  const salaryRows = [];
  for (let m = -5; m <= 0; m++) {
    const monthName = monthNameOffset(m);
    const basicHalf = 32500;
    const allowHalf = 3500;
    const ot1 = m % 2 === 0 ? 2400 : 1200;
    const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;

    const g1 = basicHalf + allowHalf + ot1;
    const d1 = 4150 + 1850 + 250;
    salaryRows.push([
      userId, formatDateOffset(m, 15), `${monthName} 1-15`, 'Semi-Monthly', 'Apex Meridian Solutions',
      basicHalf, allowHalf, ot1, 0, 0, 4150, 1850, 0, 250, g1, d1, g1 - d1, 'Regular 15th payroll cutoff',
    ]);

    const g2 = basicHalf + allowHalf + 900 + bonus2;
    const d2 = 4150 + 1850 + 2500;
    salaryRows.push([
      userId, formatDateOffset(m, 28), `${monthName} 16-30`, 'Semi-Monthly', 'Apex Meridian Solutions',
      basicHalf, allowHalf, 900, bonus2, 0, 4150, 1850, 2500, 0, g2, d2, g2 - d2,
      bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll',
    ]);
  }
  await insertMany(
    db,
    'salary_records',
    [
      'user_id', 'pay_date', 'period_label', 'pay_frequency', 'employer',
      'basic_pay', 'allowances', 'overtime_pay', 'bonuses', 'other_income',
      'tax_deduction', 'statutory_deduction', 'loan_deduction', 'other_deduction',
      'gross_pay', 'total_deductions', 'net_pay', 'notes',
    ],
    salaryRows
  );

  const expenseRows = [];
  for (let m = -5; m <= 0; m++) {
    const elecVar = 3100 + ((m + 6) % 3) * 320;
    const grocVar = 4400 + ((m + 6) % 4) * 350;
    const rows = [
      [formatDateOffset(m, 2), 'Housing & Rent', 'Monthly Apartment Rent', 'Horizon Residences', 15000, 'Bank Transfer', 1, 'Due every 2nd of the month'],
      [formatDateOffset(m, 6), 'Utilities & Internet', 'Electricity & Fiber Internet', 'Meralco / Converge', elecVar + 1699, 'E-Wallet', 1, 'Combined utility billing'],
      [formatDateOffset(m, 9), 'Groceries & Dining', 'Bi-weekly Supermarket Run', 'Landers Superstore', grocVar, 'Credit Card', 0, 'Household pantry & groceries'],
      [formatDateOffset(m, 14), 'Transportation', 'Fuel & Toll RFID Reload', 'Shell / Autosweep', 3850, 'Debit Card', 0, 'Commute & errands'],
      [formatDateOffset(m, 18), 'Healthcare & Insurance', 'HMO & Term Life Policy', 'Sun Life / Maxicare', 3200, 'Bank Transfer', 1, 'Monthly protection plan'],
      [formatDateOffset(m, 21), 'Groceries & Dining', 'Mid-month Groceries & Dining', 'S&R / Local Bistro', 4850 + (m === 0 ? 1100 : 0), 'Credit Card', 0, ''],
      [formatDateOffset(m, 24), 'Subscriptions & Tech', 'Cloud Storage & Streaming', 'Microsoft / Spotify / iCloud', 1950, 'Credit Card', 1, 'Recurring digital subscriptions'],
      [formatDateOffset(m, 26), 'Lifestyle & Misc', 'Personal Care & Coffee', 'Various', 2650 + ((m + 5) % 2) * 800, 'E-Wallet', 0, ''],
    ];
    for (const r of rows) expenseRows.push([userId, ...r]);
  }
  await insertMany(
    db,
    'expenses',
    ['user_id', 'expense_date', 'category', 'description', 'merchant', 'amount', 'payment_method', 'is_recurring', 'notes'],
    expenseRows
  );
}

// ============================================================================
// 5. DASHBOARD AGGREGATION (GROUPED QUERIES FOR D1 EFFICIENCY)
// ============================================================================
async function buildDashboardData(db, userId, selectedMonth) {
  const month = MONTH_RX.test(selectedMonth || '') ? selectedMonth : getMonthKey();

  const monthSalaries = await db
    .prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC")
    .all(userId, month);

  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  const monthExpenses = await db
    .prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC")
    .all(userId, month);
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  // 6-month trend using 2 grouped SQL queries
  const [selY, selM] = month.split('-').map(Number);
  const trendKeys = [];
  for (let i = -5; i <= 0; i++) {
    const d = new Date(Date.UTC(selY, selM - 1 + i, 1));
    trendKeys.push({ key: getMonthKey(d), label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) });
  }
  const firstKey = trendKeys[0].key;
  const lastKey = trendKeys[trendKeys.length - 1].key;

  const sumByMonth = async (table, dateCol, amountCol) => {
    const rows = await db
      .prepare(
        `SELECT substr(${dateCol}, 1, 7) AS ym, COALESCE(SUM(${amountCol}), 0) AS total
         FROM ${table}
         WHERE user_id = ? AND substr(${dateCol}, 1, 7) BETWEEN ? AND ?
         GROUP BY ym`
      )
      .all(userId, firstKey, lastKey);
    return new Map(rows.map((r) => [r.ym, num(r.total)]));
  };

  const incomeByMonth = await sumByMonth('salary_records', 'pay_date', 'net_pay');
  const expenseByMonth = await sumByMonth('expenses', 'expense_date', 'amount');

  const trend = trendKeys.map(({ key, label }) => {
    const inc = incomeByMonth.get(key) || 0;
    const exp = expenseByMonth.get(key) || 0;
    return { month: key, label, income: round2(inc), expenses: round2(exp), net: round2(inc - exp) };
  });

  const netCashflow = round2(monthNetPay - monthExpensesTotal);
  const savingsRate = monthNetPay > 0 ? round2((Math.max(0, netCashflow) / monthNetPay) * 100) : 0;

  const recentActivity = [
    ...monthSalaries.slice(0, 6).map((s) => ({
      date: s.pay_date,
      type: 'Salary',
      title: `${s.period_label}${s.employer ? ` — ${s.employer}` : ''}`,
      amount: num(s.net_pay),
      direction: 'in',
    })),
    ...monthExpenses.slice(0, 8).map((e) => ({
      date: e.expense_date,
      type: 'Expense',
      title: `${e.description} (${e.category})`,
      amount: num(e.amount),
      direction: 'out',
    })),
  ]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 10);

  return {
    month,
    kpis: {
      month_basic_pay: monthBasicPay,
      month_gross_pay: monthGrossPay,
      month_deductions: monthDeductions,
      month_net_pay: monthNetPay,
      month_expenses: monthExpensesTotal,
      net_cashflow: netCashflow,
      savings_rate: savingsRate,
    },
    expense_by_category: Array.from(expenseByCategoryMap.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
    trend,
    recent_activity: recentActivity,
  };
}

// ============================================================================
// CHAT HELPERS (Ledger Chat: messages, files and reactions between accounts)
// ============================================================================
const CHAT_TABLE_SQL = `CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL DEFAULT 0,
  group_id INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  attachment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
)`;
const CHAT_REACTIONS_SQL = `CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
)`;
// Columns added after the first chat version (added automatically if missing)
const CHAT_NEW_COLUMNS = {
  reply_to: 'INTEGER',
  deleted: 'INTEGER NOT NULL DEFAULT 0',
  file_name: "TEXT NOT NULL DEFAULT ''",
  file_type: "TEXT NOT NULL DEFAULT ''",
  file_size: 'INTEGER NOT NULL DEFAULT 0',
  file_data: "TEXT NOT NULL DEFAULT ''",
  edited_at: 'TEXT',
  group_id: 'INTEGER NOT NULL DEFAULT 0',
};
const CHAT_MAX_LENGTH = 1000;
const CHAT_MAX_FILES = 8;
const CHAT_FILE_MAX_BYTES = 1000000; // 1 MB per file (stored in the database)
const CHAT_REACTIONS = new Set(['✓', '★', '❗', '❤️', '😂', '👍']);
const EMOJI_REACTION_RE = /^(?:\p{Emoji}|\uFE0F|\u200D|\u20E3)+$/u;
const EMOJI_REACTION_ANCHOR_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3\u2713\u2605]/u;

// Accept any real emoji (plus the legacy default set) instead of a tiny fixed
// allowlist, so the "More reactions" picker and custom quick slots work.
function cleanReaction(value) {
  const s = String(value ?? '').trim();
  if (!s || s.length > 24) return '';
  if (CHAT_REACTIONS.has(s)) return s;
  if (!/[^\x00-\x7F]/.test(s)) return '';
  if (!EMOJI_REACTION_ANCHOR_RE.test(s)) return '';
  if (!EMOJI_REACTION_RE.test(s)) return '';
  return s;
}
const CHAT_FILE_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const CHAT_COLUMNS = 'id, from_id, to_id, group_id, body, attachment, created_at, edited_at, reply_to, deleted, file_name, file_type, file_size';

// Never trust the browser: keep only 4 short text fields of an attached record
function cleanChatAttachment(a) {
  if (!a || typeof a !== 'object') return '';
  if (a.kind === 'gif') {
    const rawUrl = String(a.url ?? '').trim();
    const rawPreview = String(a.preview ?? rawUrl).trim();
    const safeHttps = (u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'https:' && parsed.href.length <= 400 ? parsed.href : '';
      } catch {
        return '';
      }
    };
    const url = safeHttps(rawUrl);
    if (!url) return '';
    const preview = safeHttps(rawPreview) || url;
    const title = String(a.title ?? 'GIF').slice(0, 80);
    return JSON.stringify({ kind: 'gif', url, preview, title });
  }
  if (a.kind === 'achievement') {
    const id = String(a.id ?? '').trim();
    return ACHIEVEMENT_IDS.has(id) ? JSON.stringify({ kind: 'achievement', id }) : '';
  }
  const kind = a.kind === 'salary' ? 'salary' : a.kind === 'expense' ? 'expense' : null;
  if (!kind) return '';
  const text = (v) => String(v ?? '').slice(0, 80);
  const out = { kind, title: text(a.title), date: text(a.date), amount: text(a.amount) };
  // Optional payroll-card details (older clients omit them; the card falls back gracefully).
  for (const key of ['period', 'frequency', 'employer', 'status']) {
    const v = text(a[key]).trim();
    if (v) out[key] = v;
  }
  const entries = Math.floor(Number(a.entries));
  if (Number.isFinite(entries) && entries > 0 && entries < 1000) out.entries = entries;
  return JSON.stringify(out);
}

// Validate an uploaded file: allowed type, base64 only, max 1 MB
function cleanChatFile(f) {
  if (!f || typeof f !== 'object') return null;
  const type = String(f.type || '');
  const data = String(f.data || '');
  if (!CHAT_FILE_TYPES.has(type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const size = Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  if (size <= 0 || size > CHAT_FILE_MAX_BYTES) return null;
  const name = String(f.name || 'file').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80) || 'file';
  return { name, type, size, data };
}

// What the browser receives for one entry (removed entries are blanked, file bytes are never listed)
function chatEntry(r, fileRows = [], sender = null) {
  const base = {
    id: r.id, from_id: r.from_id, to_id: r.to_id, group_id: Number(r.group_id) || 0,
    created_at: r.created_at, edited_at: r.edited_at || null,
  };
  if (sender) {
    base.sender_name = sender.full_name || '';
    base.sender_avatar = sender.avatar || '';
  }
  if (r.deleted) return { ...base, reply_to: null, deleted: 1, body: '', attachment: '', file: null, files: [] };
  const files = (fileRows || []).map((f) => ({
    id: f.id, name: f.name, type: f.type, size: f.size, url: `/api/chat/file?f=${f.id}`,
  }));
  const legacyFile = !files.length && r.file_name
    ? { name: r.file_name, type: r.file_type, size: r.file_size, url: `/api/chat/file?id=${r.id}` }
    : null;
  return {
    ...base, reply_to: r.reply_to || null, deleted: 0, body: r.body, attachment: r.attachment,
    file: legacyFile, files,
  };
}

async function loadChatFiles(db, messageIds) {
  const map = new Map();
  const ids = [...new Set(messageIds)].filter((id) => Number.isInteger(id) && id > 0);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const rows = await db.prepare(
      `SELECT id, message_id, name, type, size, sort FROM chat_message_files WHERE message_id IN (${chunk.map(() => '?').join(',')}) ORDER BY sort, id`
    ).all(...chunk);
    for (const f of rows) {
      if (!map.has(f.message_id)) map.set(f.message_id, []);
      map.get(f.message_id).push(f);
    }
  }
  return map;
}

let chatTableReady = false;
async function ensureChatTable(db) {
  if (chatTableReady) return;
  await db.prepare(CHAT_TABLE_SQL).run();
  await db.prepare(CHAT_REACTIONS_SQL).run();
  const have = (await db.prepare('PRAGMA table_info(chat_messages)').all()).map((c) => c.name);
  for (const [name, type] of Object.entries(CHAT_NEW_COLUMNS)) {
    if (!have.includes(name)) await db.prepare(`ALTER TABLE chat_messages ADD COLUMN ${name} ${type}`).run();
  }
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_messages_group ON chat_messages (group_id, id)').run();
  } catch { /* older SQLite builds may reject indexes on missing tables until created above */ }
  chatTableReady = true;
}

// Friend requests and short-lived presence records used by Ledger Chat.
const CHAT_SOCIAL_SQL = [
  `CREATE TABLE IF NOT EXISTS chat_friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(sender_id, receiver_id), CHECK(sender_id != receiver_id)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_presence (user_id INTEGER PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS chat_message_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_message_files_msg ON chat_message_files (message_id, sort)`,
  `CREATE TABLE IF NOT EXISTS chat_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS chat_group_members (
    group_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (group_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_group_members_user ON chat_group_members (user_id)`,
  `CREATE TABLE IF NOT EXISTS chat_group_reads (
    group_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    last_read_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS user_achievements (
    user_id INTEGER NOT NULL,
    achievement_id TEXT NOT NULL,
    unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, achievement_id)
  )`,
];
let chatSocialReady = false;
async function ensureChatSocialTables(db) {
  if (chatSocialReady) return;
  for (const sql of CHAT_SOCIAL_SQL) await db.prepare(sql).run();
  chatSocialReady = true;
}

// ============================================================================
// 6. API ROUTER
// ============================================================================
async function handleApi(req, urlObj, db, env) {
  const { pathname, searchParams } = urlObj;
  const method = req.method;
  const secure = urlObj.protocol === 'https:';

  // --- Public Auth Routes ---
  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(db, req);
    return sendJson(200, {
      authenticated: Boolean(auth),
      user: auth ? auth.user : null,
      google_enabled: getGoogleConfig(env).enabled,
    });
  }

  // Google OAuth 2.0 — Start Redirect
  if (pathname === '/api/auth/google' && method === 'GET') {
    const g = getGoogleConfig(env);
    if (!g.enabled) return sendRedirect('/?auth_error=google_not_configured');
    const state = toHex(crypto.getRandomValues(new Uint8Array(24)));
    const redirectUri = `${urlObj.origin}/api/auth/google/callback`;
    const params = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    const stateCookie = `${OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`;
    return sendRedirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, [stateCookie]);
  }

  // Google OAuth 2.0 — Callback
  if (pathname === '/api/auth/google/callback' && method === 'GET') {
    await ensureAvatarColumn(db);
    const g = getGoogleConfig(env);
    const clearStateCookie = `${OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;

    if (!g.enabled) return sendRedirect('/?auth_error=google_not_configured', [clearStateCookie]);
    if (searchParams.get('error')) return sendRedirect('/?auth_error=google_cancelled', [clearStateCookie]);

    const code = String(searchParams.get('code') || '').trim();
    const state = String(searchParams.get('state') || '').trim();
    const cookieState = parseCookies(req)[OAUTH_STATE_COOKIE] || '';
    if (!code || !state || !cookieState || state !== cookieState) {
      return sendRedirect('/?auth_error=google_state', [clearStateCookie]);
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: g.clientId,
          client_secret: g.clientSecret,
          redirect_uri: `${urlObj.origin}/api/auth/google/callback`,
          grant_type: 'authorization_code',
        }),
      });
      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.access_token) {
        return sendRedirect('/?auth_error=google_token', [clearStateCookie]);
      }

      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const profile = await infoRes.json();
      const googleId = String(profile.sub || '').trim();
      const email = String(profile.email || '').trim().toLowerCase();
      const verified = profile.email_verified !== false;
      if (!infoRes.ok || !googleId || !email || !verified) {
        return sendRedirect('/?auth_error=google_profile', [clearStateCookie]);
      }

      const rawName = String(profile.name || '').trim();
      const fullName = rawName.length >= 2 ? rawName : email.split('@')[0] || 'ClearLedger User';

      let userRow = await db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId);
      if (!userRow) {
        userRow = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (userRow) {
          await db.prepare('UPDATE users SET google_id = ? WHERE id = ?').run(googleId, userRow.id);
        } else {
          const randomSecret = toHex(crypto.getRandomValues(new Uint8Array(32)));
          const ins = await db
            .prepare('INSERT INTO users (full_name, email, password_hash, avatar, google_id, currency) VALUES (?, ?, ?, ?, ?, ?)')
            .run(fullName, email, await hashPassword(randomSecret), pickRandomAvatar(), googleId, 'PHP');
          userRow = await db.prepare('SELECT * FROM users WHERE id = ?').get(Number(ins.lastInsertRowid));
        }
      }

      const session = await createSession(db, userRow.id);
      return sendRedirect('/', [clearStateCookie, buildSessionCookie(session.token, secure)]);
    } catch {
      return sendRedirect('/?auth_error=google_failed', [clearStateCookie]);
    }
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    await ensureAvatarColumn(db);
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rawCurrency = String(body.currency || 'PHP').trim().toUpperCase();
    const currency = ALLOWED_CURRENCIES.has(rawCurrency) ? rawCurrency : 'PHP';
    const includeSample = Boolean(body.include_sample);

    if (fullName.length < 2) return sendJson(400, { error: 'Please enter your full name (at least 2 characters).' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(400, { error: 'Please enter a valid email address.' });
    if (password.length < 6) return sendJson(400, { error: 'Password must be at least 6 characters.' });

    const exists = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) return sendJson(409, { error: 'An account with this email already exists.' });

    const avatar = ALLOWED_AVATARS.has(String(body.avatar || '').trim())
      ? String(body.avatar).trim()
      : pickRandomAvatar();

    const result = await db
      .prepare('INSERT INTO users (full_name, email, password_hash, avatar, currency) VALUES (?, ?, ?, ?, ?)')
      .run(fullName, email, await hashPassword(password), avatar, currency);

    const userId = Number(result.lastInsertRowid);
    if (includeSample) await seedSampleDataForUser(db, userId);

    const session = await createSession(db, userId);
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return sendJson(201, { user: safeUser(user) }, { 'Set-Cookie': buildSessionCookie(session.token, secure) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const userRow = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !(await verifyPassword(password, userRow.password_hash))) {
      return sendJson(401, { error: 'Invalid email or password.' });
    }

    const session = await createSession(db, userRow.id);
    return sendJson(200, { user: safeUser(userRow) }, { 'Set-Cookie': buildSessionCookie(session.token, secure) });
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    await ensureDemoAccount(db);
    const demoUser = await db.prepare('SELECT * FROM users WHERE email = ?').get('demo@clearledger.app');
    if (!demoUser) return sendJson(500, { error: 'Demo account unavailable.' });
    const session = await createSession(db, demoUser.id);
    return sendJson(200, { user: safeUser(demoUser) }, { 'Set-Cookie': buildSessionCookie(session.token, secure) });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const auth = await getAuthenticatedUser(db, req);
    if (auth) await deleteSession(db, auth.token);
    return sendJson(200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(secure) });
  }

  // --- Protected Routes ---
  const auth = await getAuthenticatedUser(db, req);
  if (!auth) return sendJson(401, { error: 'Authentication required.' });
  const userId = auth.user.id;

  // Achievements (games hub badges, profile badges, chat shares)
  if (pathname === '/api/achievements' && method === 'GET') {
    await ensureChatSocialTables(db);
    const rows = await db.prepare('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?').all(userId);
    const unlocked = new Map(rows.map((r) => [r.achievement_id, r.unlocked_at]));
    const items = ACHIEVEMENTS.map((a) => ({ ...a, unlocked: unlocked.has(a.id), unlocked_at: unlocked.get(a.id) || null }));
    return sendJson(200, { items, unlocked_count: items.filter((i) => i.unlocked).length, total: items.length });
  }

  if (pathname === '/api/achievements/unlock' && method === 'POST') {
    await ensureChatSocialTables(db);
    const body = await readJsonBody(req);
    const id = String(body.achievement_id || '').trim();
    const catalogItem = ACHIEVEMENTS.find((a) => a.id === id);
    if (!catalogItem) return sendJson(400, { error: 'Unknown achievement.' });
    const existing = await db.prepare('SELECT unlocked_at FROM user_achievements WHERE user_id = ? AND achievement_id = ?').get(userId, id);
    let newlyUnlocked = false;
    let unlockedAt = existing ? existing.unlocked_at : null;
    if (!existing) {
      const inserted = await db.prepare('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id) VALUES (?, ?)').run(userId, id);
      if (inserted.changes) {
        newlyUnlocked = true;
        const row = await db.prepare('SELECT unlocked_at FROM user_achievements WHERE user_id = ? AND achievement_id = ?').get(userId, id);
        unlockedAt = row ? row.unlocked_at : null;
      }
    }
    return sendJson(200, {
      newly_unlocked: newlyUnlocked,
      unlocked_at: unlockedAt,
      achievement: { ...catalogItem, unlocked: true, unlocked_at: unlockedAt },
    });
  }

  // Profile & Settings
  if (pathname === '/api/profile' && method === 'PUT') {
    const body = await readJsonBody(req);
    const fullName = body.full_name !== undefined ? String(body.full_name).trim() : auth.user.full_name;
    if (fullName.length < 2) return sendJson(400, { error: 'Full name must be at least 2 characters.' });

    let nextEmail = auth.user.email;
    if (body.email !== undefined) {
      const candidate = String(body.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
        return sendJson(400, { error: 'Please enter a valid email address.' });
      }
      if (candidate !== auth.user.email) {
        if (auth.user.email === DEMO_EMAIL) {
          return sendJson(400, { error: 'Demo account email cannot be changed.' });
        }
        const dup = await db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(candidate, userId);
        if (dup) return sendJson(409, { error: 'That email address is already in use.' });
        nextEmail = candidate;
      }
    }

    let nextAvatar = auth.user.avatar || AVATAR_IDS[userId % AVATAR_IDS.length];
    if (body.avatar !== undefined) {
      const av = String(body.avatar).trim();
      if (!ALLOWED_AVATARS.has(av)) return sendJson(400, { error: 'Invalid avatar selection.' });
      nextAvatar = av;
    }

    const rawCurrency = body.currency !== undefined ? String(body.currency).trim().toUpperCase() : auth.user.currency;
    if (!ALLOWED_CURRENCIES.has(rawCurrency)) return sendJson(400, { error: 'Unsupported currency selected.' });

    const payFrequency = body.pay_frequency !== undefined ? String(body.pay_frequency).trim() : auth.user.pay_frequency;
    const savingsGoalPct = Math.max(0, Math.min(90, num(body.savings_goal_pct, auth.user.savings_goal_pct)));

    if (body.new_password !== undefined && body.new_password !== '') {
      if (auth.user.email === DEMO_EMAIL) {
        return sendJson(400, { error: 'Demo account password cannot be changed.' });
      }
      if (String(body.new_password).length < 6) {
        return sendJson(400, { error: 'New password must be at least 6 characters.' });
      }
      const userRow = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
      if (!(await verifyPassword(String(body.current_password || ''), userRow.password_hash))) {
        return sendJson(400, { error: 'Current password is incorrect.' });
      }
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(String(body.new_password)), userId);
    }

    await db
      .prepare('UPDATE users SET full_name = ?, email = ?, avatar = ?, currency = ?, pay_frequency = ?, savings_goal_pct = ? WHERE id = ?')
      .run(fullName, nextEmail, nextAvatar, rawCurrency, payFrequency, savingsGoalPct, userId);

    const updated = await db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return sendJson(200, { user: safeUser(updated) });
  }

  // Revoke other active sessions
  if (pathname === '/api/auth/logout-others' && method === 'POST') {
    const info = await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, auth.token);
    return sendJson(200, { ok: true, revoked: Number(info.changes) || 0 });
  }

  // Clear all salary & expense records
  if (pathname === '/api/account/reset-data' && method === 'POST') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(400, { error: 'Demo account data cannot be cleared.' });
    }
    const body = await readJsonBody(req);
    const userRow = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!(await verifyPassword(String(body.password || ''), userRow.password_hash))) {
      return sendJson(400, { error: 'Incorrect password.' });
    }
    await db.prepare('DELETE FROM salary_records WHERE user_id = ?').run(userId);
    await db.prepare('DELETE FROM expenses WHERE user_id = ?').run(userId);
    return sendJson(200, { ok: true });
  }

  // Permanently delete account
  if (pathname === '/api/account' && method === 'DELETE') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(400, { error: 'Demo account cannot be deleted.' });
    }
    const body = await readJsonBody(req);
    const userRow = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!(await verifyPassword(String(body.password || ''), userRow.password_hash))) {
      return sendJson(400, { error: 'Incorrect password.' });
    }
    await db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return sendJson(200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(secure) });
  }

  // --------------------------------------------------------------------------
  // Chat: journal-style messages, files and reactions between accounts
  // --------------------------------------------------------------------------
  if (pathname.startsWith('/api/chat/')) {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(403, { error: 'Chat is not available on the demo account.' });
    }
    await ensureChatTable(db);
    await ensureChatSocialTables(db);
    const PRIVATE_THREAD = '(group_id = 0 AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)))';

    const friendshipAllowed = async (otherId) => Boolean(await db.prepare(
      "SELECT id FROM chat_friend_requests WHERE status = 'accepted' AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)) LIMIT 1"
    ).get(userId, otherId, otherId, userId));

    const isGroupMember = async (groupId) => {
      const gid = Number(groupId) || 0;
      if (!gid) return false;
      return Boolean(await db.prepare('SELECT group_id FROM chat_group_members WHERE group_id = ? AND user_id = ?').get(gid, userId));
    };

    // true when the signed-in user may open/react/edit/unsend/download this message
    const canOpenMessage = async (msg) => {
      if (!msg) return false;
      if (msg.group_id) return isGroupMember(msg.group_id);
      if (msg.from_id !== userId && msg.to_id !== userId) return false;
      if (msg.from_id === userId && msg.to_id === userId) return true; // Notes to self
      return friendshipAllowed(msg.from_id === userId ? msg.to_id : msg.from_id);
    };

    // Group chats -----------------------------------------------------------------
    if (pathname === '/api/chat/groups' && method === 'POST') {
      const data = await readJsonBody(req);
      const name = String(data.name || '').trim().slice(0, 60);
      if (!name) return sendJson(400, { error: 'Give the group a name.' });
      const wanted = [...new Set((Array.isArray(data.member_ids) ? data.member_ids : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0 && id !== userId))];
      if (!wanted.length) return sendJson(400, { error: 'Pick at least one friend for the group.' });
      const memberIds = [];
      for (const id of wanted) {
        if (!(await friendshipAllowed(id))) continue;
        const target = await db.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
        if (!target || target.email === DEMO_EMAIL) continue;
        memberIds.push(id);
      }
      if (!memberIds.length) return sendJson(400, { error: 'You can only add accepted friends to a group.' });
      const inserted = await db.prepare("INSERT INTO chat_groups (name, created_by) VALUES (?, ?)").run(name, userId);
      const groupId = Number(inserted.lastInsertRowid);
      for (const uid of [userId, ...memberIds]) {
        await db.prepare('INSERT OR IGNORE INTO chat_group_members (group_id, user_id) VALUES (?, ?)').run(groupId, uid);
      }
      return sendJson(201, { id: groupId, group: { id: groupId, name, created_by: userId, is_group: 1 } });
    }

    if (pathname === '/api/chat/groups/rename' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      const name = String(data.name || '').trim().slice(0, 60);
      if (!name) return sendJson(400, { error: 'Give the group a name.' });
      if (!(await isGroupMember(groupId))) return sendJson(403, { error: 'You are no longer in this group.' });
      await db.prepare("UPDATE chat_groups SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, groupId);
      return sendJson(200, { ok: true, name });
    }

    if (pathname === '/api/chat/groups/add-members' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      if (!(await isGroupMember(groupId))) return sendJson(403, { error: 'You are no longer in this group.' });
      const wanted = [...new Set((Array.isArray(data.member_ids) ? data.member_ids : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0 && id !== userId))];
      if (!wanted.length) return sendJson(400, { error: 'Pick at least one friend to add.' });
      const existing = new Set((await db.prepare('SELECT user_id FROM chat_group_members WHERE group_id = ?').all(groupId)).map((r) => r.user_id));
      let added = 0;
      for (const id of wanted) {
        if (existing.has(id)) continue;
        if (!(await friendshipAllowed(id))) continue;
        const target = await db.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
        if (!target || target.email === DEMO_EMAIL) continue;
        await db.prepare('INSERT OR IGNORE INTO chat_group_members (group_id, user_id) VALUES (?, ?)').run(groupId, id);
        added += 1;
      }
      if (!added) return sendJson(400, { error: 'Those friends are already in the group or not accepted friends.' });
      await db.prepare("UPDATE chat_groups SET updated_at = datetime('now') WHERE id = ?").run(groupId);
      return sendJson(200, { ok: true, added });
    }

    if (pathname === '/api/chat/groups/remove-member' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      const targetId = Number(data.user_id);
      if (!(await isGroupMember(groupId))) return sendJson(403, { error: 'You are no longer in this group.' });
      const group = await db.prepare('SELECT id, created_by FROM chat_groups WHERE id = ?').get(groupId);
      if (!group) return sendJson(404, { error: 'Group not found.' });
      if (targetId !== userId && group.created_by !== userId) {
        return sendJson(403, { error: 'Only the group creator can remove members.' });
      }
      if (targetId === group.created_by && targetId !== userId) {
        return sendJson(400, { error: 'The group creator cannot be removed.' });
      }
      await db.prepare('DELETE FROM chat_group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetId);
      await db.prepare('DELETE FROM chat_group_reads WHERE group_id = ? AND user_id = ?').run(groupId, targetId);
      return sendJson(200, { ok: true });
    }

    if (pathname === '/api/chat/groups/leave' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      if (!(await isGroupMember(groupId))) return sendJson(404, { error: 'Group not found.' });
      const group = await db.prepare('SELECT id, created_by FROM chat_groups WHERE id = ?').get(groupId);
      await db.prepare('DELETE FROM chat_group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
      await db.prepare('DELETE FROM chat_group_reads WHERE group_id = ? AND user_id = ?').run(groupId, userId);
      const remaining = await db.prepare('SELECT user_id FROM chat_group_members WHERE group_id = ? ORDER BY joined_at, user_id').all(groupId);
      if (!remaining.length) {
        await db.prepare('DELETE FROM chat_message_files WHERE message_id IN (SELECT id FROM chat_messages WHERE group_id = ?)').run(groupId);
        await db.prepare('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE group_id = ?)').run(groupId);
        await db.prepare('DELETE FROM chat_messages WHERE group_id = ?').run(groupId);
        await db.prepare('DELETE FROM chat_group_reads WHERE group_id = ?').run(groupId);
        await db.prepare('DELETE FROM chat_groups WHERE id = ?').run(groupId);
      } else if (group && group.created_by === userId) {
        await db.prepare("UPDATE chat_groups SET created_by = ?, updated_at = datetime('now') WHERE id = ?").run(remaining[0].user_id, groupId);
      }
      return sendJson(200, { ok: true });
    }

    // Friends, friend requests, and online presence.

    if (pathname === '/api/chat/gifs' && method === 'GET') {
      const apiKey = env.GIPHY_API_KEY || '';
      if (!apiKey) {
        return sendJson(200, { items: [], live: false });
      }
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
      const limit = Math.min(36, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      const endpoint = q
        ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}&limit=${limit}&rating=pg-13&lang=en`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(apiKey)}&limit=${limit}&rating=pg-13`;

      try {
        const gRes = await fetch(endpoint);
        if (!gRes.ok) return sendJson(200, { items: [], live: false });
        const payload = await gRes.json();
        const items = (payload.data || []).map((g) => ({
          id: g.id,
          title: g.title || 'GIF',
          preview: g.images?.fixed_width_small?.url || g.images?.fixed_width?.url || g.images?.original?.url,
          url: g.images?.fixed_width?.url || g.images?.downsized_medium?.url || g.images?.original?.url,
        })).filter((g) => g.url && g.preview);
        return sendJson(200, { items, live: true });
      } catch {
        return sendJson(200, { items: [], live: false });
      }
    }

    if (pathname === '/api/chat/friends' && method === 'GET') {
      const items = await db.prepare(`SELECT u.id, u.full_name, u.avatar,
        CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online, p.last_seen
        FROM chat_friend_requests f JOIN users u ON u.id = CASE WHEN f.sender_id = ? THEN f.receiver_id ELSE f.sender_id END
        LEFT JOIN chat_presence p ON p.user_id = u.id
        WHERE f.status = 'accepted' AND (f.sender_id = ? OR f.receiver_id = ?) ORDER BY lower(u.full_name)`
      ).all(userId, userId, userId);
      return sendJson(200, { items });
    }
    if (pathname === '/api/chat/friend-requests' && method === 'GET') {
      const incoming = await db.prepare(`SELECT f.id AS request_id, u.id, u.full_name, u.avatar, f.created_at
        FROM chat_friend_requests f JOIN users u ON u.id = f.sender_id WHERE f.receiver_id = ? AND f.status = 'pending' ORDER BY f.id DESC`).all(userId);
      const outgoing = await db.prepare(`SELECT f.id AS request_id, u.id, u.full_name, u.avatar, f.created_at
        FROM chat_friend_requests f JOIN users u ON u.id = f.receiver_id WHERE f.sender_id = ? AND f.status = 'pending' ORDER BY f.id DESC`).all(userId);
      return sendJson(200, { incoming, outgoing });
    }
    if (pathname === '/api/chat/friend-request' && method === 'POST') {
      const data = await readJsonBody(req); const other = Number(data.to);
      if (!other || other === userId) return sendJson(400, { error: 'Choose another account.' });
      const target = await db.prepare('SELECT id FROM users WHERE id = ? AND email != ?').get(other, DEMO_EMAIL);
      if (!target) return sendJson(404, { error: 'Account not found.' });
      const existing = await db.prepare(`SELECT id, sender_id, receiver_id, status FROM chat_friend_requests
        WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) LIMIT 1`).get(userId, other, other, userId);
      if (existing?.status === 'accepted') return sendJson(409, { error: 'You are already friends.' });
      if (existing?.status === 'pending') {
        if (existing.sender_id === other) {
          await db.prepare("UPDATE chat_friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(existing.id);
          return sendJson(200, { ok: true, accepted: true });
        }
        return sendJson(409, { error: 'A friend request is already pending.' });
      }
      await db.prepare('INSERT INTO chat_friend_requests (sender_id, receiver_id) VALUES (?, ?)').run(userId, other);
      return sendJson(201, { ok: true });
    }
    if (pathname === '/api/chat/friend-request/respond' && method === 'POST') {
      const data = await readJsonBody(req); const requestId = Number(data.request_id); const action = String(data.action || '');
      const request = await db.prepare("SELECT id FROM chat_friend_requests WHERE id = ? AND receiver_id = ? AND status = 'pending'").get(requestId, userId);
      if (!request) return sendJson(404, { error: 'That friend request is no longer available.' });
      if (action === 'accept') await db.prepare("UPDATE chat_friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(requestId);
      else if (action === 'decline') await db.prepare('DELETE FROM chat_friend_requests WHERE id = ?').run(requestId);
      else return sendJson(400, { error: 'Choose accept or decline.' });
      return sendJson(200, { ok: true });
    }
    if (pathname === '/api/chat/friend-request/cancel' && method === 'POST') {
      const data = await readJsonBody(req);
      const result = await db.prepare("DELETE FROM chat_friend_requests WHERE id = ? AND sender_id = ? AND status = 'pending'").run(Number(data.request_id), userId);
      if (!result.changes) return sendJson(404, { error: 'That request is no longer available.' });
      return sendJson(200, { ok: true });
    }
    if (pathname === '/api/chat/friend-remove' && method === 'POST') {
      const data = await readJsonBody(req); const other = Number(data.friend_id);
      await db.prepare("DELETE FROM chat_friend_requests WHERE status = 'accepted' AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))").run(userId, other, other, userId);
      return sendJson(200, { ok: true });
    }
    if (pathname === '/api/chat/presence/heartbeat' && method === 'POST') {
      await db.prepare("INSERT INTO chat_presence (user_id, last_seen) VALUES (?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET last_seen = datetime('now')").run(userId);
      return sendJson(200, { ok: true });
    }
    if (pathname === '/api/chat/presence' && method === 'GET') {
      const ids = (searchParams.get('ids') || '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0 && id !== userId).slice(0, 50);
      if (!ids.length) return sendJson(200, { items: [] });
      const items = await db.prepare(`SELECT user_id AS id, CASE WHEN last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online, last_seen FROM chat_presence WHERE user_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      return sendJson(200, { items });
    }

    // Find an account by name (partial) or email (exact — emails are never listed)
    if (pathname === '/api/chat/search' && method === 'GET') {
      const q = (searchParams.get('q') || '').trim().toLowerCase();
      if (q.length < 2) return sendJson(200, { items: [] });
      const like = q.replace(/[\\%_]/g, '\\$&'); // a % or _ typed by the user is just a letter, not a wildcard
      const items = await db.prepare(`SELECT u.id, u.full_name, u.avatar,
        CASE WHEN u.id = ? OR f.status = 'accepted' THEN 'friend'
             WHEN f.sender_id = ? AND f.status = 'pending' THEN 'sent'
             WHEN f.receiver_id = ? AND f.status = 'pending' THEN 'received' ELSE 'none' END AS relationship,
        CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online
        FROM users u
        LEFT JOIN chat_friend_requests f ON ((f.sender_id = ? AND f.receiver_id = u.id) OR (f.sender_id = u.id AND f.receiver_id = ?))
        LEFT JOIN chat_presence p ON p.user_id = u.id
        WHERE u.email != ? AND (lower(u.full_name) LIKE ? ESCAPE '\\' OR lower(u.email) = ?)
        ORDER BY u.full_name LIMIT 8`).all(userId, userId, userId, userId, userId, DEMO_EMAIL, `%${like}%`, q);
      return sendJson(200, { items });
    }

    // Conversation list: pinned Notes to self, last entry per account, group chats + unread counts
    if (pathname === '/api/chat/threads' && method === 'GET') {
      const items = [];
      const selfLast = await db.prepare(
        'SELECT id, body, attachment, created_at, deleted, file_name FROM chat_messages WHERE group_id = 0 AND from_id = ? AND to_id = ? ORDER BY id DESC LIMIT 1'
      ).get(userId, userId);
      if (selfLast) items.push({
        id: userId, is_self: 1, full_name: auth.user.full_name, avatar: auth.user.avatar || '',
        body: selfLast?.body || '', attachment: selfLast?.attachment || '',
        created_at: selfLast ? selfLast.created_at : null, from_id: userId,
        deleted: selfLast?.deleted || 0, file_name: selfLast?.file_name || '',
        online: 1, unread: 0, _lastId: selfLast?.id || 0,
      });

      const friends = await db.prepare(`SELECT u.id, u.full_name, u.avatar, m.body, m.attachment, m.created_at, m.from_id, m.deleted, m.file_name, m.id AS _lastId,
          CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online,
          (SELECT COUNT(*) FROM chat_messages x WHERE x.group_id = 0 AND x.from_id = u.id AND x.to_id = ? AND x.read_at IS NULL) AS unread
        FROM users u
        JOIN chat_friend_requests f ON f.status = 'accepted' AND ((f.sender_id = ? AND f.receiver_id = u.id) OR (f.sender_id = u.id AND f.receiver_id = ?))
        LEFT JOIN chat_presence p ON p.user_id = u.id
        JOIN chat_messages m ON m.id = (SELECT MAX(id) FROM chat_messages WHERE group_id = 0 AND ((from_id = ? AND to_id = u.id) OR (from_id = u.id AND to_id = ?)))
        WHERE u.id != ? ORDER BY m.id DESC`).all(userId, userId, userId, userId, userId, userId);
      for (const f of friends) items.push(f);

      const groups = await db.prepare(
        'SELECT g.id, g.name, g.created_by, g.created_at FROM chat_groups g JOIN chat_group_members gm ON gm.group_id = g.id AND gm.user_id = ?'
      ).all(userId);
      if (groups.length) {
        const gids = groups.map((g) => g.id);
        const ph = gids.map(() => '?').join(',');
        const members = await db.prepare(`SELECT gm.group_id, u.id, u.full_name, u.avatar,
            CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online
          FROM chat_group_members gm JOIN users u ON u.id = gm.user_id
          LEFT JOIN chat_presence p ON p.user_id = u.id
          WHERE gm.group_id IN (${ph}) ORDER BY gm.joined_at, u.id`).all(...gids);
        const lastMsgs = await db.prepare(`SELECT m.id, m.group_id, m.from_id, m.body, m.attachment, m.created_at, m.deleted, m.file_name, u.full_name AS sender_name
          FROM chat_messages m LEFT JOIN users u ON u.id = m.from_id
          WHERE m.id IN (SELECT MAX(id) FROM chat_messages WHERE group_id IN (${ph}) GROUP BY group_id)`).all(...gids);
        const unreadRows = await db.prepare(`SELECT m.group_id, COUNT(*) AS n FROM chat_messages m
          WHERE m.group_id IN (${ph}) AND m.from_id != ? AND m.id > COALESCE((SELECT r.last_read_id FROM chat_group_reads r WHERE r.group_id = m.group_id AND r.user_id = ?), 0)
          GROUP BY m.group_id`).all(...gids, userId, userId);
        const unreadMap = new Map(unreadRows.map((r) => [r.group_id, r.n]));
        for (const g of groups) {
          const last = lastMsgs.find((m) => m.group_id === g.id) || null;
          const gMembers = members.filter((m) => m.group_id === g.id).map((m) => ({
            id: m.id, full_name: m.full_name, avatar: m.avatar, online: m.online, is_self: m.id === userId ? 1 : 0,
          }));
          items.push({
            id: -g.id, is_group: 1, group_id: g.id, full_name: g.name, avatar: '',
            body: last?.body || '', attachment: last?.attachment || '',
            created_at: last ? last.created_at : g.created_at, from_id: last?.from_id || 0,
            deleted: last?.deleted || 0, file_name: last?.file_name || '', sender_name: last?.sender_name || '',
            online: 0, unread: unreadMap.get(g.id) || 0, members: gMembers, member_count: gMembers.length,
            created_by: g.created_by, _lastId: last?.id || 0, _createdSort: String(g.created_at || ''),
          });
        }
      }

      items.sort((a, b) => {
        if (a._pinned || b._pinned) return (b._pinned || 0) - (a._pinned || 0);
        if (b._lastId !== a._lastId) return b._lastId - a._lastId;
        return String(b._createdSort || '').localeCompare(String(a._createdSort || ''));
      });
      return sendJson(200, { items: items.map(({ _lastId, _pinned, _createdSort, ...rest }) => rest) });
    }

    // One folio: new entries after `after`, plus fresh reactions/removals of the latest 30 and the "seen" marker
    if (pathname === '/api/chat/messages' && method === 'GET') {
      const groupParam = Number(searchParams.get('group')) || 0;
      const other = groupParam ? 0 : Number(searchParams.get('with'));
      const isSelf = !groupParam && other === userId;
      const after = Number(searchParams.get('after')) || 0;
      if (groupParam) {
        if (!(await isGroupMember(groupParam))) return sendJson(403, { error: 'You are no longer in this group.' });
      } else if (!isSelf) {
        if (!(await friendshipAllowed(other))) return sendJson(403, { error: 'Add this person as a friend before chatting.' });
        const partner = await db.prepare('SELECT id FROM users WHERE id = ?').get(other);
        if (!partner) return sendJson(404, { error: 'Account not found.' });
      }

      let rows;
      let recent;
      let seen;
      if (groupParam) {
        rows = await db.prepare(
          `SELECT * FROM (SELECT ${CHAT_COLUMNS} FROM chat_messages WHERE id > ? AND group_id = ? ORDER BY id DESC LIMIT 200) ORDER BY id`
        ).all(after, groupParam);
        recent = await db.prepare('SELECT id, deleted, body, edited_at FROM chat_messages WHERE group_id = ? ORDER BY id DESC LIMIT 30').all(groupParam);
        seen = { id: 0 };
      } else {
        rows = await db.prepare(
          `SELECT * FROM (SELECT ${CHAT_COLUMNS} FROM chat_messages WHERE id > ? AND ${PRIVATE_THREAD} ORDER BY id DESC LIMIT 200) ORDER BY id`
        ).all(after, userId, other, other, userId);
        recent = await db.prepare(`SELECT id, deleted, body, edited_at FROM chat_messages WHERE ${PRIVATE_THREAD} ORDER BY id DESC LIMIT 30`).all(userId, other, other, userId);
        seen = isSelf
          ? { id: 0 }
          : await db.prepare('SELECT MAX(id) AS id FROM chat_messages WHERE group_id = 0 AND from_id = ? AND to_id = ? AND read_at IS NOT NULL').get(userId, other);
      }
      let reactions = [];
      if (recent.length) {
        const ids = recent.map((r) => r.id);
        reactions = await db.prepare(`SELECT message_id, user_id, emoji FROM chat_reactions WHERE message_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      }
      const updates = recent.map((r) => ({
        id: r.id,
        deleted: r.deleted,
        body: r.deleted ? '' : r.body,
        edited_at: r.edited_at || null,
        reactions: reactions.filter((x) => x.message_id === r.id).map((x) => ({ user_id: x.user_id, emoji: x.emoji })),
      }));

      const fileMap = await loadChatFiles(db, rows.map((r) => r.id));
      let senderMap = new Map();
      if (groupParam) {
        const senderIds = [...new Set(rows.map((r) => r.from_id))];
        if (senderIds.length) {
          const srows = await db.prepare(`SELECT id, full_name, avatar FROM users WHERE id IN (${senderIds.map(() => '?').join(',')})`).all(...senderIds);
          senderMap = new Map(srows.map((u) => [u.id, u]));
        }
      }
      const items = rows.map((r) => {
        const sender = groupParam
          ? (r.from_id === userId ? { full_name: auth.user.full_name, avatar: auth.user.avatar || '' } : senderMap.get(r.from_id) || { full_name: 'Member', avatar: '' })
          : null;
        return chatEntry(r, fileMap.get(r.id) || [], sender);
      });

      let seenUpto = (seen && seen.id) || 0;
      if (groupParam) {
        const latestId = Math.max(0, recent[0]?.id || 0, ...rows.map((r) => r.id));
        if (latestId) {
          await db.prepare(`INSERT INTO chat_group_reads (group_id, user_id, last_read_id) VALUES (?, ?, ?)
            ON CONFLICT(group_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`).run(groupParam, userId, latestId);
        }
        seenUpto = 0;
      } else if (!isSelf) {
        await db.prepare("UPDATE chat_messages SET read_at = datetime('now') WHERE group_id = 0 AND from_id = ? AND to_id = ? AND read_at IS NULL").run(other, userId);
      } else {
        seenUpto = 0;
      }
      return sendJson(200, { items, updates, seen_upto: seenUpto });
    }

    // Post a new entry (text, stamped record, files, reply)
    if (pathname === '/api/chat/messages' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id) || 0;
      const to = groupId ? 0 : Number(data.to);
      const isSelf = !groupId && to === userId;
      if (groupId) {
        if (!(await isGroupMember(groupId))) return sendJson(403, { error: 'You are no longer in this group.' });
      } else if (isSelf) {
        // Notes to self is always available.
      } else if (!(await friendshipAllowed(to))) {
        return sendJson(403, { error: 'You can only message accepted friends.' });
      }
      if (!groupId && !isSelf) {
        const target = await db.prepare('SELECT id, email FROM users WHERE id = ?').get(to);
        if (!target || target.id === userId || target.email === DEMO_EMAIL) {
          return sendJson(400, { error: 'Choose another account to message.' });
        }
      }
      const text = String(data.body || '').trim().slice(0, CHAT_MAX_LENGTH);
      const attachment = cleanChatAttachment(data.attachment);
      let rawFiles = [];
      if (Array.isArray(data.files) && data.files.length) rawFiles = data.files;
      else if (data.file) rawFiles = [data.file];
      if (rawFiles.length > CHAT_MAX_FILES) return sendJson(400, { error: `You can attach up to ${CHAT_MAX_FILES} files at once.` });
      const files = [];
      for (const raw of rawFiles) {
        const clean = cleanChatFile(raw);
        if (!clean) return sendJson(400, { error: 'That file type or size is not allowed (max 1 MB).' });
        files.push(clean);
      }
      if (!text && !attachment && !files.length) return sendJson(400, { error: 'Write something or attach a record.' });

      // Anti-spam: at most 30 entries a minute, 10 files per 10 minutes, 50 MB of files stored per person
      const lastMinute = await db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE from_id = ? AND created_at > datetime('now', '-1 minute')").get(userId);
      if (lastMinute.n >= 30) return sendJson(429, { error: 'You are sending too fast. Wait a moment.' });
      if (files.length) {
        const sentFiles = await db.prepare(
          "SELECT COUNT(*) AS n FROM chat_message_files f JOIN chat_messages m ON m.id = f.message_id WHERE m.from_id = ? AND m.created_at > datetime('now', '-10 minutes')"
        ).get(userId);
        const stored = await db.prepare(
          'SELECT COALESCE(SUM(f.size), 0) AS bytes FROM chat_message_files f JOIN chat_messages m ON m.id = f.message_id WHERE m.from_id = ?'
        ).get(userId);
        const legacyStored = await db.prepare(
          "SELECT COALESCE(SUM(m.file_size), 0) AS bytes FROM chat_messages m WHERE m.from_id = ? AND m.file_name != '' AND NOT EXISTS (SELECT 1 FROM chat_message_files f WHERE f.message_id = m.id)"
        ).get(userId);
        if (sentFiles.n + files.length > 10) return sendJson(429, { error: 'Too many files in a short time. Try again in a few minutes.' });
        const incoming = files.reduce((sum, f) => sum + f.size, 0);
        if (stored.bytes + legacyStored.bytes + incoming > 50000000) return sendJson(400, { error: 'File storage is full. Unsend some files first.' });
      }
      let replyTo = null;
      if (Number(data.reply_to)) {
        const quoted = groupId
          ? await db.prepare('SELECT id FROM chat_messages WHERE id = ? AND group_id = ?').get(Number(data.reply_to), groupId)
          : await db.prepare(`SELECT id FROM chat_messages WHERE id = ? AND ${PRIVATE_THREAD}`).get(Number(data.reply_to), userId, to, to, userId);
        replyTo = quoted ? quoted.id : null;
      }
      const first = files[0] || null;
      const inserted = await db.prepare(
        'INSERT INTO chat_messages (from_id, to_id, group_id, body, attachment, reply_to, file_name, file_type, file_size, file_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(userId, to, groupId, text, attachment, replyTo, first ? first.name : '', first ? first.type : '', first ? first.size : 0, '');
      const messageId = Number(inserted.lastInsertRowid);
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        await db.prepare('INSERT INTO chat_message_files (message_id, name, type, size, data, sort) VALUES (?, ?, ?, ?, ?, ?)').run(messageId, f.name, f.type, f.size, f.data, i);
      }
      if (groupId) await db.prepare("UPDATE chat_groups SET updated_at = datetime('now') WHERE id = ?").run(groupId);
      return sendJson(201, { id: messageId });
    }

    // Download / show a shared file (only people who can open the message may fetch it)
    if (pathname === '/api/chat/file' && method === 'GET') {
      let name = '';
      let type = '';
      let data = '';
      const fileId = Number(searchParams.get('f'));
      if (fileId) {
        const frow = await db.prepare('SELECT message_id, name, type, data FROM chat_message_files WHERE id = ?').get(fileId);
        if (!frow) return sendJson(404, { error: 'File not found.' });
        const msg = await db.prepare('SELECT id, from_id, to_id, group_id, deleted FROM chat_messages WHERE id = ?').get(frow.message_id);
        if (!msg || msg.deleted || !(await canOpenMessage(msg))) return sendJson(404, { error: 'File not found.' });
        name = frow.name;
        type = frow.type;
        data = frow.data;
      } else {
        const row = await db.prepare('SELECT id, from_id, to_id, group_id, deleted, file_name, file_type, file_data FROM chat_messages WHERE id = ?').get(Number(searchParams.get('id')));
        if (!row || row.deleted || !row.file_name || !row.file_data || !(await canOpenMessage(row))) {
          return sendJson(404, { error: 'File not found.' });
        }
        name = row.file_name;
        type = row.file_type;
        data = row.file_data;
      }
      const safeType = CHAT_FILE_TYPES.has(String(type || '')) ? type : 'application/octet-stream';
      const headers = {
        'Content-Type': safeType,
        'Content-Disposition': `${safeType.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, max-age=3600',
      };
      return new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { status: 200, headers });
    }

    // React to an entry (one reaction per person; same emoji again removes it)
    if (pathname === '/api/chat/react' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const message = await db.prepare('SELECT id, from_id, to_id, group_id, deleted FROM chat_messages WHERE id = ?').get(id);
      if (!message || message.deleted) return sendJson(404, { error: 'Entry not found.' });
      if (!(await canOpenMessage(message))) {
        return sendJson(403, { error: message.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }
      const emoji = cleanReaction(data.emoji);
      if (!emoji) return sendJson(400, { error: 'Choose a valid emoji reaction.' });
      const current = await db.prepare('SELECT emoji FROM chat_reactions WHERE message_id = ? AND user_id = ?').get(id, userId);
      if (current && current.emoji === emoji) {
        await db.prepare('DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ?').run(id, userId);
      } else {
        await db.prepare('INSERT OR REPLACE INTO chat_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(id, userId, emoji);
      }
      return sendJson(200, { ok: true });
    }

    // Edit one of your own entries
    const editMatch = method === 'PATCH' ? pathname.match(/^\/api\/chat\/messages\/(\d+)$/) : null;
    if (editMatch) {
      const id = Number(editMatch[1]);
      const data = await readJsonBody(req);
      const text = String(data.body || '').trim();
      if (!text) return sendJson(400, { error: 'Message cannot be empty.' });
      if (text.length > CHAT_MAX_LENGTH) {
        return sendJson(400, { error: `Message cannot exceed ${CHAT_MAX_LENGTH} characters.` });
      }
      const row = await db
        .prepare('SELECT id, from_id, to_id, group_id, body, deleted, edited_at FROM chat_messages WHERE id = ?')
        .get(id);
      if (!row) return sendJson(404, { error: 'Message not found.' });
      if (row.from_id !== userId) return sendJson(403, { error: 'You can only edit your own messages.' });
      if (row.deleted) return sendJson(400, { error: 'Removed messages cannot be edited.' });
      if (!(await canOpenMessage(row))) {
        return sendJson(403, { error: row.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }
      if (row.body === text) {
        return sendJson(200, { id: row.id, body: row.body, edited_at: row.edited_at || null, unchanged: true });
      }
      await db
        .prepare("UPDATE chat_messages SET body = ?, edited_at = datetime('now') WHERE id = ? AND from_id = ?")
        .run(text, id, userId);
      const updated = await db.prepare('SELECT edited_at FROM chat_messages WHERE id = ?').get(id);
      return sendJson(200, { id, body: text, edited_at: updated ? updated.edited_at : null });
    }

    // Unsend one of your own entries (it stays in the folio as "Entry removed")
    if (pathname === '/api/chat/delete' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const message = await db.prepare('SELECT id, from_id, to_id, group_id FROM chat_messages WHERE id = ?').get(id);
      if (!message || !(await canOpenMessage(message))) {
        return sendJson(403, { error: message?.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }
      const done = await db.prepare(
        "UPDATE chat_messages SET deleted = 1, body = '', attachment = '', file_name = '', file_type = '', file_size = 0, file_data = '' WHERE id = ? AND from_id = ?"
      ).run(id, userId);
      if (!done.changes) return sendJson(404, { error: 'Entry not found.' });
      await db.prepare('DELETE FROM chat_message_files WHERE message_id = ?').run(id);
      await db.prepare('DELETE FROM chat_reactions WHERE message_id = ?').run(id);
      return sendJson(200, { ok: true });
    }
  }

  // Dashboard
  if (pathname === '/api/dashboard' && method === 'GET') {
    const month = searchParams.get('month') || getMonthKey();
    return sendJson(200, await buildDashboardData(db, userId, month));
  }

  // Salaries
  if (pathname === '/api/salaries' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && MONTH_RX.test(month)
      ? await db.prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC").all(userId, month)
      : await db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
    return sendJson(200, { items: rows });
  }

  if (pathname === '/api/salaries' && method === 'POST') {
    const parsed = parseSalaryPayload(await readJsonBody(req));
    if (parsed.error) return sendJson(400, { error: parsed.error });
    const d = parsed.data;

    const resInsert = await db
      .prepare(
        `INSERT INTO salary_records (
          user_id, pay_date, period_label, pay_frequency, employer,
          basic_pay, allowances, overtime_pay, bonuses, other_income,
          tax_deduction, statutory_deduction, loan_deduction, other_deduction,
          gross_pay, total_deductions, net_pay, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId, d.pay_date, d.period_label, d.pay_frequency, d.employer,
        d.basic_pay, d.allowances, d.overtime_pay, d.bonuses, d.other_income,
        d.tax_deduction, d.statutory_deduction, d.loan_deduction, d.other_deduction,
        d.gross_pay, d.total_deductions, d.net_pay, d.notes
      );
    const row = await db.prepare('SELECT * FROM salary_records WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(201, { item: row });
  }

  const salaryMatch = pathname.match(/^\/api\/salaries\/(\d+)$/);
  if (salaryMatch) {
    const id = Number(salaryMatch[1]);
    if (method === 'PUT') {
      const parsed = parseSalaryPayload(await readJsonBody(req));
      if (parsed.error) return sendJson(400, { error: parsed.error });
      const d = parsed.data;

      const upd = await db
        .prepare(
          `UPDATE salary_records SET
            pay_date=?, period_label=?, pay_frequency=?, employer=?,
            basic_pay=?, allowances=?, overtime_pay=?, bonuses=?, other_income=?,
            tax_deduction=?, statutory_deduction=?, loan_deduction=?, other_deduction=?,
            gross_pay=?, total_deductions=?, net_pay=?, notes=?
           WHERE id=? AND user_id=?`
        )
        .run(
          d.pay_date, d.period_label, d.pay_frequency, d.employer,
          d.basic_pay, d.allowances, d.overtime_pay, d.bonuses, d.other_income,
          d.tax_deduction, d.statutory_deduction, d.loan_deduction, d.other_deduction,
          d.gross_pay, d.total_deductions, d.net_pay, d.notes, id, userId
        );
      if (upd.changes === 0) return sendJson(404, { error: 'Salary record not found.' });
      const row = await db.prepare('SELECT * FROM salary_records WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(200, { item: row });
    }
    if (method === 'DELETE') {
      const del = await db.prepare('DELETE FROM salary_records WHERE id = ? AND user_id = ?').run(id, userId);
      if (del.changes === 0) return sendJson(404, { error: 'Salary record not found.' });
      return sendJson(200, { ok: true });
    }
  }

  // Expenses
  if (pathname === '/api/expenses' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && MONTH_RX.test(month)
      ? await db.prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC").all(userId, month)
      : await db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);
    return sendJson(200, { items: rows });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const parsed = parseExpensePayload(await readJsonBody(req));
    if (parsed.error) return sendJson(400, { error: parsed.error });
    const d = parsed.data;

    const resInsert = await db
      .prepare(
        `INSERT INTO expenses (user_id, expense_date, category, description, merchant, amount, payment_method, is_recurring, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, d.expense_date, d.category, d.description, d.merchant, d.amount, d.payment_method, d.is_recurring, d.notes);
    const row = await db.prepare('SELECT * FROM expenses WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(201, { item: row });
  }

  const expMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (expMatch) {
    const id = Number(expMatch[1]);
    if (method === 'PUT') {
      const parsed = parseExpensePayload(await readJsonBody(req));
      if (parsed.error) return sendJson(400, { error: parsed.error });
      const d = parsed.data;

      const upd = await db
        .prepare(
          `UPDATE expenses SET expense_date=?, category=?, description=?, merchant=?, amount=?, payment_method=?, is_recurring=?, notes=?
           WHERE id=? AND user_id=?`
        )
        .run(d.expense_date, d.category, d.description, d.merchant, d.amount, d.payment_method, d.is_recurring, d.notes, id, userId);
      if (upd.changes === 0) return sendJson(404, { error: 'Expense record not found.' });
      const row = await db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(200, { item: row });
    }
    if (method === 'DELETE') {
      const del = await db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(id, userId);
      if (del.changes === 0) return sendJson(404, { error: 'Expense record not found.' });
      return sendJson(200, { ok: true });
    }
  }

  // Excel Export (.xlsx)
  if (pathname === '/api/export/xlsx' && method === 'GET') {
    const salaries = await db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
    const expenses = await db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);

    const buffer = generateFinancialWorkbook({ user: auth.user, salaries, expenses });
    const filename = `ClearLedger_${new Date().toISOString().slice(0, 10)}.xlsx`;
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return sendJson(404, { error: 'API endpoint not found.' });
}

// ============================================================================
// 7. WORKER ENTRY POINT
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        if (!env.DB) {
          return sendJson(500, { error: 'Database not connected: missing D1 binding "DB".' });
        }
        return await handleApi(request, url, makeDb(env.DB), env);
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    } catch (err) {
      console.error('[ClearLedger Error]', err);
      return sendJson(err.status || 500, { error: err.message || 'Unexpected server error.' });
    }
  },
};
