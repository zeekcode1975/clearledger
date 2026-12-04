import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase, seedSampleDataForUser } from './db.js';
import {
  hashPassword,
  verifyPassword,
  createSession,
  deleteSession,
  cleanupExpiredSessions,
  parseCookies,
  getAuthenticatedUser,
  buildSessionCookie,
  buildClearSessionCookie,
} from './auth.js';
import { generateFinancialWorkbook } from './xlsx.js';

// ============================================================================
// 1. CONFIGURATION & CONSTANTS
// ============================================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 3850;
const HOST = process.env.HOST || '127.0.0.1';

const ALLOWED_CURRENCIES = new Set(['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY']);
const MONTH_RX = /^\d{4}-\d{2}$/;
const ISO_DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const db = initDatabase();
cleanupExpiredSessions(db);

// ============================================================================
// 2. HTTP & VALIDATION HELPERS
// ============================================================================
function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON body');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const AVATAR_IDS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];
const ALLOWED_AVATARS = new Set(AVATAR_IDS);
const DEMO_EMAIL = 'demo@clearledger.app';
const OAUTH_STATE_COOKIE = 'cl_oauth_state';

function pickRandomAvatar() {
  return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)];
}

function getGoogleConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return { clientId, clientSecret, enabled: Boolean(clientId && clientSecret) };
}

function sendRedirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end();
}

function getRequestOrigin(req, urlObj) {
  const proto = String(req.headers['x-forwarded-proto'] || urlObj.protocol.replace(':', '') || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || urlObj.host || `127.0.0.1:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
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
  const payDate = String(b.pay_date || localDateKey()).slice(0, 10);
  if (!ISO_DATE_RX.test(payDate)) return { error: 'Valid pay date (YYYY-MM-DD) is required.' };

  const basic = round2(Math.max(0, num(b.basic_pay)));
  const allowances = round2(Math.max(0, num(b.allowances)));
  const ot = round2(Math.max(0, num(b.overtime_pay)));
  const bonuses = round2(Math.max(0, num(b.bonuses)));
  const otherInc = round2(num(b.other_income)); // adjustment may be negative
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
  const expenseDate = String(b.expense_date || localDateKey()).slice(0, 10);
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
// 3. DASHBOARD AGGREGATION (SALARY & EXPENSES)
// ============================================================================
function buildDashboardData(userId, selectedMonth) {
  const month = MONTH_RX.test(selectedMonth || '') ? selectedMonth : getMonthKey();

  const monthSalaries = db
    .prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC")
    .all(userId, month);

  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  const monthExpenses = db
    .prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC")
    .all(userId, month);
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  // 6-month trend ending at selectedMonth
  const [selY, selM] = month.split('-').map(Number);
  const trend = [];
  for (let i = -5; i <= 0; i++) {
    const d = new Date(selY, selM - 1 + i, 1);
    const key = getMonthKey(d);
    const label = d.toLocaleString('en-US', { month: 'short' });
    const inc = db
      .prepare("SELECT COALESCE(SUM(net_pay), 0) AS total FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ?")
      .get(userId, key).total;
    const exp = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ?")
      .get(userId, key).total;
    trend.push({
      month: key,
      label,
      income: round2(inc),
      expenses: round2(exp),
      net: round2(inc - exp),
    });
  }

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
// 4. STATIC FILE SERVER
// ============================================================================
function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(resolved, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => {
          if (err2) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
        });
        return;
      }
      res.writeHead(500);
      res.end('Internal Server Error');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

// ============================================================================
// 5. API ROUTER
// ============================================================================
// ============================================================================
// CHAT HELPERS (Ledger Chat: messages, files and reactions between accounts)
// ============================================================================
const CHAT_TABLE_SQL = `CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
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
};
const CHAT_MAX_LENGTH = 1000;
const CHAT_FILE_MAX_BYTES = 1000000; // 1 MB per file (stored in the database)
const CHAT_REACTIONS = ['✓', '★', '❗', '❤️', '😂', '👍'];
const CHAT_FILE_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const CHAT_COLUMNS = 'id, from_id, to_id, body, attachment, created_at, reply_to, deleted, file_name, file_type, file_size';

// Never trust the browser: keep only 4 short text fields of an attached record
function cleanChatAttachment(a) {
  if (!a || typeof a !== 'object') return '';
  const kind = a.kind === 'salary' ? 'salary' : a.kind === 'expense' ? 'expense' : null;
  if (!kind) return '';
  const text = (v) => String(v ?? '').slice(0, 80);
  return JSON.stringify({ kind, title: text(a.title), date: text(a.date), amount: text(a.amount) });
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
function chatEntry(r) {
  const base = { id: r.id, from_id: r.from_id, to_id: r.to_id, created_at: r.created_at };
  if (r.deleted) return { ...base, reply_to: null, deleted: 1, body: '', attachment: '', file: null };
  return {
    ...base, reply_to: r.reply_to || null, deleted: 0, body: r.body, attachment: r.attachment,
    file: r.file_name ? { name: r.file_name, type: r.file_type, size: r.file_size, url: `/api/chat/file?id=${r.id}` } : null,
  };
}

let chatTableReady = false;
function ensureChatTable() {
  if (chatTableReady) return;
  db.prepare(CHAT_TABLE_SQL).run();
  db.prepare(CHAT_REACTIONS_SQL).run();
  const have = (db.prepare('PRAGMA table_info(chat_messages)').all()).map((c) => c.name);
  for (const [name, type] of Object.entries(CHAT_NEW_COLUMNS)) {
    if (!have.includes(name)) db.prepare(`ALTER TABLE chat_messages ADD COLUMN ${name} ${type}`).run();
  }
  chatTableReady = true;
}

// Friend requests and short-lived presence records used by Ledger Chat.
const CHAT_SOCIAL_SQL = [
  `CREATE TABLE IF NOT EXISTS chat_friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, sender_id INTEGER NOT NULL, receiver_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(sender_id, receiver_id), CHECK(sender_id != receiver_id)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_presence (user_id INTEGER PRIMARY KEY, last_seen TEXT NOT NULL DEFAULT (datetime('now')))`
];
let chatSocialReady = false;
function ensureChatSocialTables() {
  if (chatSocialReady) return;
  for (const sql of CHAT_SOCIAL_SQL) db.prepare(sql).run();
  chatSocialReady = true;
}

async function handleApi(req, res, urlObj) {
  const { pathname, searchParams } = urlObj;
  const method = req.method;

  // --- Public Auth Routes ---
  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = getAuthenticatedUser(db, req);
    return sendJson(res, 200, {
      authenticated: Boolean(auth),
      user: auth ? auth.user : null,
      google_enabled: getGoogleConfig().enabled,
    });
  }

  // Google OAuth 2.0 — Start Redirect
  if (pathname === '/api/auth/google' && method === 'GET') {
    const g = getGoogleConfig();
    if (!g.enabled) {
      return sendRedirect(res, '/?auth_error=google_not_configured');
    }
    const state = crypto.randomBytes(24).toString('hex');
    const origin = getRequestOrigin(req, urlObj);
    const redirectUri = `${origin}/api/auth/google/callback`;
    const params = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    const secureFlag = origin.startsWith('https://') ? '; Secure' : '';
    const stateCookie = `${OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureFlag}`;
    return sendRedirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, {
      'Set-Cookie': stateCookie,
    });
  }

  // Google OAuth 2.0 — Callback
  if (pathname === '/api/auth/google/callback' && method === 'GET') {
    const g = getGoogleConfig();
    const origin = getRequestOrigin(req, urlObj);
    const secureFlag = origin.startsWith('https://') ? '; Secure' : '';
    const clearStateCookie = `${OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;

    if (!g.enabled) {
      return sendRedirect(res, '/?auth_error=google_not_configured', { 'Set-Cookie': clearStateCookie });
    }
    if (searchParams.get('error')) {
      return sendRedirect(res, '/?auth_error=google_cancelled', { 'Set-Cookie': clearStateCookie });
    }

    const code = String(searchParams.get('code') || '').trim();
    const state = String(searchParams.get('state') || '').trim();
    const cookieState = parseCookies(req)[OAUTH_STATE_COOKIE] || '';
    if (!code || !state || !cookieState || state !== cookieState) {
      return sendRedirect(res, '/?auth_error=google_state', { 'Set-Cookie': clearStateCookie });
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: g.clientId,
          client_secret: g.clientSecret,
          redirect_uri: `${origin}/api/auth/google/callback`,
          grant_type: 'authorization_code',
        }),
      });
      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.access_token) {
        return sendRedirect(res, '/?auth_error=google_token', { 'Set-Cookie': clearStateCookie });
      }

      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const profile = await infoRes.json();
      const googleId = String(profile.sub || '').trim();
      const email = String(profile.email || '').trim().toLowerCase();
      const verified = profile.email_verified !== false;
      if (!infoRes.ok || !googleId || !email || !verified) {
        return sendRedirect(res, '/?auth_error=google_profile', { 'Set-Cookie': clearStateCookie });
      }

      const rawName = String(profile.name || '').trim();
      const fullName = rawName.length >= 2 ? rawName : email.split('@')[0] || 'ClearLedger User';

      let userRow = db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId);
      if (!userRow) {
        userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (userRow) {
          db.prepare('UPDATE users SET google_id = ? WHERE id = ?').run(googleId, userRow.id);
        } else {
          const randomSecret = crypto.randomBytes(32).toString('hex');
          const ins = db
            .prepare('INSERT INTO users (full_name, email, password_hash, avatar, google_id, currency) VALUES (?, ?, ?, ?, ?, ?)')
            .run(fullName, email, hashPassword(randomSecret), pickRandomAvatar(), googleId, 'PHP');
          userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(ins.lastInsertRowid));
        }
      }

      const session = createSession(db, userRow.id);
      return sendRedirect(res, '/', {
        'Set-Cookie': [clearStateCookie, buildSessionCookie(session.token)],
      });
    } catch {
      return sendRedirect(res, '/?auth_error=google_failed', { 'Set-Cookie': clearStateCookie });
    }
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rawCurrency = String(body.currency || 'PHP').trim().toUpperCase();
    const currency = ALLOWED_CURRENCIES.has(rawCurrency) ? rawCurrency : 'PHP';
    const includeSample = Boolean(body.include_sample);

    if (fullName.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const avatar = ALLOWED_AVATARS.has(String(body.avatar || '').trim())
      ? String(body.avatar).trim()
      : pickRandomAvatar();

    const result = db
      .prepare('INSERT INTO users (full_name, email, password_hash, avatar, currency) VALUES (?, ?, ?, ?, ?)')
      .run(fullName, email, hashPassword(password), avatar, currency);

    const userId = Number(result.lastInsertRowid);
    if (includeSample) seedSampleDataForUser(db, userId);

    const session = createSession(db, userId);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return sendJson(res, 201, { user: safeUser(user) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const session = createSession(db, userRow.id);
    return sendJson(res, 200, { user: safeUser(userRow) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    const demoUser = db.prepare('SELECT * FROM users WHERE email = ?').get('demo@clearledger.app');
    if (!demoUser) return sendJson(res, 500, { error: 'Demo account unavailable.' });
    const session = createSession(db, demoUser.id);
    return sendJson(res, 200, { user: safeUser(demoUser) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const auth = getAuthenticatedUser(db, req);
    if (auth) deleteSession(db, auth.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  // --- Protected Routes ---
  const auth = getAuthenticatedUser(db, req);
  if (!auth) return sendJson(res, 401, { error: 'Authentication required.' });
  const userId = auth.user.id;

  // --------------------------------------------------------------------------
  // Chat: journal-style messages, files and reactions between accounts
  // --------------------------------------------------------------------------
  if (pathname.startsWith('/api/chat/')) {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 403, { error: 'Chat is not available on the demo account.' });
    }
    ensureChatTable();
    ensureChatSocialTables();
    const THREAD = '((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))';

    // Friends, friend requests, and online presence.
    if (pathname === '/api/chat/friends' && method === 'GET') {
      const items = db.prepare(`SELECT u.id, u.full_name, u.avatar,
        CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online, p.last_seen
        FROM chat_friend_requests f JOIN users u ON u.id = CASE WHEN f.sender_id = ? THEN f.receiver_id ELSE f.sender_id END
        LEFT JOIN chat_presence p ON p.user_id = u.id
        WHERE f.status = 'accepted' AND (f.sender_id = ? OR f.receiver_id = ?) ORDER BY lower(u.full_name)`
      ).all(userId, userId, userId);
      return sendJson(res, 200, { items });
    }
    if (pathname === '/api/chat/friend-requests' && method === 'GET') {
      const incoming = db.prepare(`SELECT f.id AS request_id, u.id, u.full_name, u.avatar, f.created_at
        FROM chat_friend_requests f JOIN users u ON u.id = f.sender_id WHERE f.receiver_id = ? AND f.status = 'pending' ORDER BY f.id DESC`).all(userId);
      const outgoing = db.prepare(`SELECT f.id AS request_id, u.id, u.full_name, u.avatar, f.created_at
        FROM chat_friend_requests f JOIN users u ON u.id = f.receiver_id WHERE f.sender_id = ? AND f.status = 'pending' ORDER BY f.id DESC`).all(userId);
      return sendJson(res, 200, { incoming, outgoing });
    }
    if (pathname === '/api/chat/friend-request' && method === 'POST') {
      const data = await readJsonBody(req); const other = Number(data.to);
      if (!other || other === userId) return sendJson(res, 400, { error: 'Choose another account.' });
      const target = db.prepare('SELECT id FROM users WHERE id = ? AND email != ?').get(other, DEMO_EMAIL);
      if (!target) return sendJson(res, 404, { error: 'Account not found.' });
      const existing = db.prepare(`SELECT id, sender_id, receiver_id, status FROM chat_friend_requests
        WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) LIMIT 1`).get(userId, other, other, userId);
      if (existing?.status === 'accepted') return sendJson(res, 409, { error: 'You are already friends.' });
      if (existing?.status === 'pending') {
        if (existing.sender_id === other) {
          db.prepare("UPDATE chat_friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(existing.id);
          return sendJson(res, 200, { ok: true, accepted: true });
        }
        return sendJson(res, 409, { error: 'A friend request is already pending.' });
      }
      db.prepare('INSERT INTO chat_friend_requests (sender_id, receiver_id) VALUES (?, ?)').run(userId, other);
      return sendJson(res, 201, { ok: true });
    }
    if (pathname === '/api/chat/friend-request/respond' && method === 'POST') {
      const data = await readJsonBody(req); const requestId = Number(data.request_id); const action = String(data.action || '');
      const request = db.prepare("SELECT id FROM chat_friend_requests WHERE id = ? AND receiver_id = ? AND status = 'pending'").get(requestId, userId);
      if (!request) return sendJson(res, 404, { error: 'That friend request is no longer available.' });
      if (action === 'accept') db.prepare("UPDATE chat_friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(requestId);
      else if (action === 'decline') db.prepare('DELETE FROM chat_friend_requests WHERE id = ?').run(requestId);
      else return sendJson(res, 400, { error: 'Choose accept or decline.' });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/chat/friend-request/cancel' && method === 'POST') {
      const data = await readJsonBody(req);
      const result = db.prepare("DELETE FROM chat_friend_requests WHERE id = ? AND sender_id = ? AND status = 'pending'").run(Number(data.request_id), userId);
      if (!result.changes) return sendJson(res, 404, { error: 'That request is no longer available.' });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/chat/friend-remove' && method === 'POST') {
      const data = await readJsonBody(req); const other = Number(data.friend_id);
      db.prepare("DELETE FROM chat_friend_requests WHERE status = 'accepted' AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))").run(userId, other, other, userId);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/chat/presence/heartbeat' && method === 'POST') {
      db.prepare("INSERT INTO chat_presence (user_id, last_seen) VALUES (?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET last_seen = datetime('now')").run(userId);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/chat/presence' && method === 'GET') {
      const ids = (searchParams.get('ids') || '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0 && id !== userId).slice(0, 50);
      if (!ids.length) return sendJson(res, 200, { items: [] });
      const items = db.prepare(`SELECT user_id AS id, CASE WHEN last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online, last_seen FROM chat_presence WHERE user_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      return sendJson(res, 200, { items });
    }

    // Find an account by name (partial) or email (exact — emails are never listed)
    if (pathname === '/api/chat/search' && method === 'GET') {
      const q = (searchParams.get('q') || '').trim().toLowerCase();
      if (q.length < 2) return sendJson(res, 200, { items: [] });
      const like = q.replace(/[\\%_]/g, '\\$&'); // a % or _ typed by the user is just a letter, not a wildcard
      const items = db.prepare(`SELECT u.id, u.full_name, u.avatar,
        CASE WHEN f.status = 'accepted' THEN 'friend' WHEN f.sender_id = ? AND f.status = 'pending' THEN 'sent'
             WHEN f.receiver_id = ? AND f.status = 'pending' THEN 'received' ELSE 'none' END AS relationship,
        CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online
        FROM users u LEFT JOIN chat_friend_requests f ON ((f.sender_id = ? AND f.receiver_id = u.id) OR (f.sender_id = u.id AND f.receiver_id = ?))
        LEFT JOIN chat_presence p ON p.user_id = u.id
        WHERE u.id != ? AND u.email != ? AND (lower(u.full_name) LIKE ? ESCAPE '\\' OR lower(u.email) = ?)
        ORDER BY u.full_name LIMIT 8`).all(userId, userId, userId, userId, userId, DEMO_EMAIL, `%${like}%`, q);
      return sendJson(res, 200, { items });
    }

    // Conversation list: last entry per account + unread count
    if (pathname === '/api/chat/threads' && method === 'GET') {
      const items = db.prepare(`SELECT u.id, u.full_name, u.avatar, m.body, m.attachment, m.created_at, m.from_id, m.deleted, m.file_name,
        CASE WHEN p.last_seen >= datetime('now', '-75 seconds') THEN 1 ELSE 0 END AS online,
        (SELECT COUNT(*) FROM chat_messages x WHERE x.from_id = u.id AND x.to_id = ? AND x.read_at IS NULL) AS unread
        FROM users u JOIN chat_friend_requests f ON f.status = 'accepted' AND ((f.sender_id = ? AND f.receiver_id = u.id) OR (f.sender_id = u.id AND f.receiver_id = ?))
        LEFT JOIN chat_presence p ON p.user_id = u.id
        JOIN chat_messages m ON m.id = (SELECT MAX(id) FROM chat_messages WHERE (from_id = ? AND to_id = u.id) OR (from_id = u.id AND to_id = ?))
        WHERE u.id != ? ORDER BY m.id DESC`).all(userId, userId, userId, userId, userId, userId);
      return sendJson(res, 200, { items });
    }

    const friendshipAllowed = (otherId) => Boolean(db.prepare(
      "SELECT id FROM chat_friend_requests WHERE status = 'accepted' AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)) LIMIT 1"
    ).get(userId, otherId, otherId, userId));

    // One folio: new entries after `after`, plus fresh reactions/removals of the latest 30 and the "seen" marker
    if (pathname === '/api/chat/messages' && method === 'GET') {
      const other = Number(searchParams.get('with'));
      if (!friendshipAllowed(other)) return sendJson(res, 403, { error: 'Add this person as a friend before chatting.' });
      const after = Number(searchParams.get('after')) || 0;
      const partner = db.prepare('SELECT id FROM users WHERE id = ?').get(other);
      if (!partner) return sendJson(res, 404, { error: 'Account not found.' });
      const rows = db.prepare(
        `SELECT * FROM (SELECT ${CHAT_COLUMNS} FROM chat_messages WHERE id > ? AND ${THREAD} ORDER BY id DESC LIMIT 200) ORDER BY id`
      ).all(after, userId, other, other, userId);
      const recent = db.prepare(`SELECT id, deleted FROM chat_messages WHERE ${THREAD} ORDER BY id DESC LIMIT 30`).all(userId, other, other, userId);
      let reactions = [];
      if (recent.length) {
        const ids = recent.map((r) => r.id);
        reactions = db.prepare(`SELECT message_id, user_id, emoji FROM chat_reactions WHERE message_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      }
      const updates = recent.map((r) => ({
        id: r.id, deleted: r.deleted,
        reactions: reactions.filter((x) => x.message_id === r.id).map((x) => ({ user_id: x.user_id, emoji: x.emoji })),
      }));
      const seen = db.prepare('SELECT MAX(id) AS id FROM chat_messages WHERE from_id = ? AND to_id = ? AND read_at IS NOT NULL').get(userId, other);
      db.prepare("UPDATE chat_messages SET read_at = datetime('now') WHERE from_id = ? AND to_id = ? AND read_at IS NULL").run(other, userId);
      return sendJson(res, 200, { items: rows.map(chatEntry), updates, seen_upto: (seen && seen.id) || 0 });
    }

    // Post a new entry (text, stamped record, file, reply)
    if (pathname === '/api/chat/messages' && method === 'POST') {
      const data = await readJsonBody(req);
      const to = Number(data.to);
      if (!friendshipAllowed(to)) return sendJson(res, 403, { error: 'You can only message accepted friends.' });
      const text = String(data.body || '').trim().slice(0, CHAT_MAX_LENGTH);
      const attachment = cleanChatAttachment(data.attachment);
      const file = cleanChatFile(data.file);
      if (data.file && !file) return sendJson(res, 400, { error: 'That file type or size is not allowed (max 1 MB).' });
      if (!text && !attachment && !file) return sendJson(res, 400, { error: 'Write something or attach a record.' });
      const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(to);
      if (!target || target.id === userId || target.email === DEMO_EMAIL) {
        return sendJson(res, 400, { error: 'Choose another account to message.' });
      }
      // Anti-spam: at most 30 entries a minute, 10 files per 10 minutes, 50 MB of files stored per person
      const lastMinute = db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE from_id = ? AND created_at > datetime('now', '-1 minute')").get(userId);
      if (lastMinute.n >= 30) return sendJson(res, 429, { error: 'You are sending too fast. Wait a moment.' });
      if (file) {
        const sentFiles = db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE from_id = ? AND file_name != '' AND created_at > datetime('now', '-10 minutes')").get(userId);
        const stored = db.prepare("SELECT COALESCE(SUM(file_size), 0) AS bytes FROM chat_messages WHERE from_id = ? AND file_name != ''").get(userId);
        if (sentFiles.n >= 10) return sendJson(res, 429, { error: 'Too many files in a short time. Try again in a few minutes.' });
        if (stored.bytes + file.size > 50000000) return sendJson(res, 400, { error: 'File storage is full. Unsend some files first.' });
      }
      let replyTo = null;
      if (Number(data.reply_to)) {
        const quoted = db.prepare(`SELECT id FROM chat_messages WHERE id = ? AND ${THREAD}`).get(Number(data.reply_to), userId, to, to, userId);
        replyTo = quoted ? quoted.id : null;
      }
      const inserted = db.prepare(
        'INSERT INTO chat_messages (from_id, to_id, body, attachment, reply_to, file_name, file_type, file_size, file_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(userId, to, text, attachment, replyTo, file ? file.name : '', file ? file.type : '', file ? file.size : 0, file ? file.data : '');
      return sendJson(res, 201, { id: Number(inserted.lastInsertRowid) });
    }

    // Download / show a shared file (only the two people in the folio can open it)
    if (pathname === '/api/chat/file' && method === 'GET') {
      const row = db.prepare('SELECT from_id, to_id, deleted, file_name, file_type, file_data FROM chat_messages WHERE id = ?').get(Number(searchParams.get('id')));
      if (!row || row.deleted || !row.file_name || (row.from_id !== userId && row.to_id !== userId)) {
        return sendJson(res, 404, { error: 'File not found.' });
      }
      if (!friendshipAllowed(row.from_id === userId ? row.to_id : row.from_id)) return sendJson(res, 403, { error: 'You are no longer friends with this person.' });
      const headers = {
        'Content-Type': row.file_type,
        'Content-Disposition': `${row.file_type.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, max-age=3600',
      };
      res.writeHead(200, headers);
      return res.end(Buffer.from(row.file_data, 'base64'));
    }

    // React to an entry (one reaction per person; same emoji again removes it)
    if (pathname === '/api/chat/react' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const message = db.prepare('SELECT from_id, to_id FROM chat_messages WHERE id = ?').get(id);
      if (!message || !friendshipAllowed(message.from_id === userId ? message.to_id : message.from_id)) return sendJson(res, 403, { error: 'You are no longer friends with this person.' });
      const emoji = String(data.emoji || '');
      if (!CHAT_REACTIONS.includes(emoji)) return sendJson(res, 400, { error: 'Unknown reaction.' });
      const entry = db.prepare('SELECT id FROM chat_messages WHERE id = ? AND deleted = 0 AND (from_id = ? OR to_id = ?)').get(id, userId, userId);
      if (!entry) return sendJson(res, 404, { error: 'Entry not found.' });
      const current = db.prepare('SELECT emoji FROM chat_reactions WHERE message_id = ? AND user_id = ?').get(id, userId);
      if (current && current.emoji === emoji) {
        db.prepare('DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ?').run(id, userId);
      } else {
        db.prepare('INSERT OR REPLACE INTO chat_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(id, userId, emoji);
      }
      return sendJson(res, 200, { ok: true });
    }

    // Unsend one of your own entries (it stays in the folio as "Entry removed")
    if (pathname === '/api/chat/delete' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const message = db.prepare('SELECT from_id, to_id FROM chat_messages WHERE id = ?').get(id);
      if (!message || !friendshipAllowed(message.from_id === userId ? message.to_id : message.from_id)) return sendJson(res, 403, { error: 'You are no longer friends with this person.' });
      const done = db.prepare(
        "UPDATE chat_messages SET deleted = 1, body = '', attachment = '', file_name = '', file_type = '', file_size = 0, file_data = '' WHERE id = ? AND from_id = ?"
      ).run(id, userId);
      if (!done.changes) return sendJson(res, 404, { error: 'Entry not found.' });
      db.prepare('DELETE FROM chat_reactions WHERE message_id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // Profile & Settings
  if (pathname === '/api/profile' && method === 'PUT') {
    const body = await readJsonBody(req);
    const fullName = body.full_name !== undefined ? String(body.full_name).trim() : auth.user.full_name;
    if (fullName.length < 2) {
      return sendJson(res, 400, { error: 'Full name must be at least 2 characters.' });
    }

    let nextEmail = auth.user.email;
    if (body.email !== undefined) {
      const candidate = String(body.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      }
      if (candidate !== auth.user.email) {
        if (auth.user.email === DEMO_EMAIL) {
          return sendJson(res, 400, { error: 'Demo account email cannot be changed.' });
        }
        const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(candidate, userId);
        if (dup) {
          return sendJson(res, 409, { error: 'That email address is already in use.' });
        }
        nextEmail = candidate;
      }
    }

    let nextAvatar = auth.user.avatar || AVATAR_IDS[userId % AVATAR_IDS.length];
    if (body.avatar !== undefined) {
      const av = String(body.avatar).trim();
      if (!ALLOWED_AVATARS.has(av)) {
        return sendJson(res, 400, { error: 'Invalid avatar selection.' });
      }
      nextAvatar = av;
    }

    const rawCurrency = body.currency !== undefined ? String(body.currency).trim().toUpperCase() : auth.user.currency;
    if (!ALLOWED_CURRENCIES.has(rawCurrency)) {
      return sendJson(res, 400, { error: 'Unsupported currency selected.' });
    }

    const payFrequency = body.pay_frequency !== undefined ? String(body.pay_frequency).trim() : auth.user.pay_frequency;
    const savingsGoalPct = Math.max(0, Math.min(90, num(body.savings_goal_pct, auth.user.savings_goal_pct)));

    if (body.new_password !== undefined && body.new_password !== '') {
      if (auth.user.email === DEMO_EMAIL) {
        return sendJson(res, 400, { error: 'Demo account password cannot be changed.' });
      }
      if (String(body.new_password).length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
      }
      const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
      if (!verifyPassword(String(body.current_password || ''), userRow.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(body.new_password)), userId);
    }

    db.prepare(
      'UPDATE users SET full_name = ?, email = ?, avatar = ?, currency = ?, pay_frequency = ?, savings_goal_pct = ? WHERE id = ?'
    ).run(fullName, nextEmail, nextAvatar, rawCurrency, payFrequency, savingsGoalPct, userId);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return sendJson(res, 200, { user: safeUser(updated) });
  }

  // Revoke other active sessions for this user
  if (pathname === '/api/auth/logout-others' && method === 'POST') {
    const info = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, auth.token);
    return sendJson(res, 200, { ok: true, revoked: Number(info.changes) || 0 });
  }

  // Reset all salary & expense records for this account
  if (pathname === '/api/account/reset-data' && method === 'POST') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 400, { error: 'Demo account data cannot be cleared.' });
    }
    const body = await readJsonBody(req);
    const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!verifyPassword(String(body.password || ''), userRow.password_hash)) {
      return sendJson(res, 400, { error: 'Incorrect password.' });
    }
    db.prepare('DELETE FROM salary_records WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM expenses WHERE user_id = ?').run(userId);
    return sendJson(res, 200, { ok: true });
  }

  // Permanently delete account
  if (pathname === '/api/account' && method === 'DELETE') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 400, { error: 'Demo account cannot be deleted.' });
    }
    const body = await readJsonBody(req);
    const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!verifyPassword(String(body.password || ''), userRow.password_hash)) {
      return sendJson(res, 400, { error: 'Incorrect password.' });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  // Dashboard
  if (pathname === '/api/dashboard' && method === 'GET') {
    const month = searchParams.get('month') || getMonthKey();
    return sendJson(res, 200, buildDashboardData(userId, month));
  }

  // Salaries
  if (pathname === '/api/salaries' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && MONTH_RX.test(month)
      ? db.prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC").all(userId, month)
      : db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/salaries' && method === 'POST') {
    const parsed = parseSalaryPayload(await readJsonBody(req));
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const d = parsed.data;

    const resInsert = db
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
    const row = db.prepare('SELECT * FROM salary_records WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const salaryMatch = pathname.match(/^\/api\/salaries\/(\d+)$/);
  if (salaryMatch) {
    const id = Number(salaryMatch[1]);
    if (method === 'PUT') {
      const parsed = parseSalaryPayload(await readJsonBody(req));
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      const d = parsed.data;

      const upd = db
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
      if (upd.changes === 0) return sendJson(res, 404, { error: 'Salary record not found.' });
      const row = db.prepare('SELECT * FROM salary_records WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      const del = db.prepare('DELETE FROM salary_records WHERE id = ? AND user_id = ?').run(id, userId);
      if (del.changes === 0) return sendJson(res, 404, { error: 'Salary record not found.' });
      return sendJson(res, 200, { ok: true });
    }
  }

  // Expenses
  if (pathname === '/api/expenses' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && MONTH_RX.test(month)
      ? db.prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC").all(userId, month)
      : db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const parsed = parseExpensePayload(await readJsonBody(req));
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const d = parsed.data;

    const resInsert = db
      .prepare(
        `INSERT INTO expenses (user_id, expense_date, category, description, merchant, amount, payment_method, is_recurring, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, d.expense_date, d.category, d.description, d.merchant, d.amount, d.payment_method, d.is_recurring, d.notes);
    const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const expMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (expMatch) {
    const id = Number(expMatch[1]);
    if (method === 'PUT') {
      const parsed = parseExpensePayload(await readJsonBody(req));
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      const d = parsed.data;

      const upd = db
        .prepare(
          `UPDATE expenses SET expense_date=?, category=?, description=?, merchant=?, amount=?, payment_method=?, is_recurring=?, notes=?
           WHERE id=? AND user_id=?`
        )
        .run(d.expense_date, d.category, d.description, d.merchant, d.amount, d.payment_method, d.is_recurring, d.notes, id, userId);
      if (upd.changes === 0) return sendJson(res, 404, { error: 'Expense record not found.' });
      const row = db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      const del = db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(id, userId);
      if (del.changes === 0) return sendJson(res, 404, { error: 'Expense record not found.' });
      return sendJson(res, 200, { ok: true });
    }
  }

  // Excel Export (.xlsx)
  if (pathname === '/api/export/xlsx' && method === 'GET') {
    const salaries = db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
    const expenses = db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);

    const buffer = generateFinancialWorkbook({ user: auth.user, salaries, expenses });
    const filename = `ClearLedger_${localDateKey()}.xlsx`;
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
    return;
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

// ============================================================================
// 6. SERVER ENTRY POINT
// ============================================================================
export async function requestHandler(req, res) {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    serveStatic(req, res, urlObj.pathname);
  } catch (err) {
    console.error('[ClearLedger Error]', err);
    if (!res.headersSent) {
      sendJson(res, err.status || 500, { error: err.message || 'Unexpected server error.' });
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = http.createServer(requestHandler);
  server.listen(PORT, HOST, () => {
    console.log(`ClearLedger running at http://${HOST}:${PORT}`);
  });
}
