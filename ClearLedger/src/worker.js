// ============================================================================
// ClearLedger — Cloudflare Worker Backend (D1 Database + Web Crypto)
// ============================================================================
import { generateFinancialWorkbook } from './xlsx-worker.js';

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
