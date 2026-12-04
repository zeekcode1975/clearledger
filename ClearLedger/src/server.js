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
const HOST = process.env.HOST || '0.0.0.0';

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

const supabase = initDatabase();
await cleanupExpiredSessions(supabase);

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

function monthRange(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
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
async function buildDashboardData(userId, selectedMonth) {
  const month = MONTH_RX.test(selectedMonth || '') ? selectedMonth : getMonthKey();
  const { start, end } = monthRange(month);

  const { data: monthSalariesData, error: salErr } = await supabase
    .from('salary_records')
    .select('*')
    .eq('user_id', userId)
    .gte('pay_date', start)
    .lte('pay_date', end)
    .order('pay_date', { ascending: false })
    .order('id', { ascending: false });
  if (salErr) throw salErr;
  const monthSalaries = monthSalariesData || [];

  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  const { data: monthExpensesData, error: expErr } = await supabase
    .from('expenses')
    .select('*')
    .eq('user_id', userId)
    .gte('expense_date', start)
    .lte('expense_date', end)
    .order('expense_date', { ascending: false })
    .order('id', { ascending: false });
  if (expErr) throw expErr;
  const monthExpenses = monthExpensesData || [];
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  const [selY, selM] = month.split('-').map(Number);
  const trend = [];
  for (let i = -5; i <= 0; i++) {
    const d = new Date(selY, selM - 1 + i, 1);
    const key = getMonthKey(d);
    const label = d.toLocaleString('en-US', { month: 'short' });
    const range = monthRange(key);

    const { data: salSlice, error: sSliceErr } = await supabase
      .from('salary_records')
      .select('net_pay')
      .eq('user_id', userId)
      .gte('pay_date', range.start)
      .lte('pay_date', range.end);
    if (sSliceErr) throw sSliceErr;

    const { data: expSlice, error: eSliceErr } = await supabase
      .from('expenses')
      .select('amount')
      .eq('user_id', userId)
      .gte('expense_date', range.start)
      .lte('expense_date', range.end);
    if (eSliceErr) throw eSliceErr;

    const inc = (salSlice || []).reduce((acc, r) => acc + num(r.net_pay), 0);
    const exp = (expSlice || []).reduce((acc, r) => acc + num(r.amount), 0);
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
// 5. CHAT HELPERS (SUPABASE)
// ============================================================================
const CHAT_MAX_LENGTH = 1000;
const CHAT_FILE_MAX_BYTES = 1000000;
const CHAT_REACTIONS = ['✓', '★', '❗', '❤️', '😂', '👍'];
const CHAT_FILE_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const CHAT_COLUMNS = 'id, from_id, to_id, body, attachment, created_at, reply_to, deleted, file_name, file_type, file_size';

function cleanChatAttachment(a) {
  if (!a || typeof a !== 'object') return '';
  const kind = a.kind === 'salary' ? 'salary' : a.kind === 'expense' ? 'expense' : null;
  if (!kind) return '';
  const text = (v) => String(v ?? '').slice(0, 80);
  return JSON.stringify({ kind, title: text(a.title), date: text(a.date), amount: text(a.amount) });
}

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

function chatEntry(r) {
  const base = { id: r.id, from_id: r.from_id, to_id: r.to_id, created_at: r.created_at };
  if (r.deleted) return { ...base, reply_to: null, deleted: 1, body: '', attachment: '', file: null };
  return {
    ...base, reply_to: r.reply_to || null, deleted: 0, body: r.body, attachment: r.attachment,
    file: r.file_name ? { name: r.file_name, type: r.file_type, size: r.file_size, url: `/api/chat/file?id=${r.id}` } : null,
  };
}

function isOnline(lastSeen) {
  if (!lastSeen) return 0;
  return Date.now() - new Date(lastSeen).getTime() <= 75_000 ? 1 : 0;
}

async function friendshipAllowed(userId, otherId) {
  if (!userId || !otherId || userId === otherId) return false;
  const { data } = await supabase
    .from('chat_friend_requests')
    .select('id')
    .eq('status', 'accepted')
    .or(`and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`)
    .limit(1);
  return Boolean(data && data.length);
}

// ============================================================================
// 6. API ROUTER
// ============================================================================
async function handleApi(req, res, urlObj) {
  const { pathname, searchParams } = urlObj;
  const method = req.method;

  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(supabase, req);
    return sendJson(res, 200, {
      authenticated: Boolean(auth),
      user: auth ? safeUser(auth.user) : null,
      google_enabled: getGoogleConfig().enabled,
    });
  }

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

      let { data: userRow } = await supabase.from('users').select('*').eq('google_id', googleId).maybeSingle();
      if (!userRow) {
        const { data: byEmail } = await supabase.from('users').select('*').eq('email', email).maybeSingle();
        if (byEmail) {
          const { data: upd } = await supabase
            .from('users')
            .update({ google_id: googleId })
            .eq('id', byEmail.id)
            .select('*')
            .single();
          userRow = upd;
        } else {
          const randomSecret = crypto.randomBytes(32).toString('hex');
          const { data: ins, error: insErr } = await supabase
            .from('users')
            .insert({
              full_name: fullName,
              email,
              password_hash: hashPassword(randomSecret),
              avatar: pickRandomAvatar(),
              google_id: googleId,
              currency: 'PHP',
            })
            .select('*')
            .single();
          if (insErr) throw insErr;
          userRow = ins;
        }
      }

      const session = await createSession(supabase, userRow.id);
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
      return sendJson(res, 400, { error
