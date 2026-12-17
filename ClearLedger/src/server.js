import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initDatabase,
  seedSampleDataForUser,
  getRunningTimerSession,
  listTimerSessions,
  startTimerSession,
  pauseTimerSession,
  resumeTimerSession,
  finishTimerSession,
  deleteTimerSession,
  updateTimerSession,
  createManualTimerSession,
  getTimerStats,
} from './db.js';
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
import { ACHIEVEMENTS, ACHIEVEMENT_IDS } from './achievements.js';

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

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const AVATAR_IDS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];
const ALLOWED_AVATARS = new Set(AVATAR_IDS);
const DEMO_EMAIL = 'demo@clearledger.app';
const OAUTH_STATE_COOKIE = 'cl_oauth_state';

let dbPromise = null;
function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const client = await initDatabase();
      await cleanupExpiredSessions(client);
      return client;
    })();
    // If the first connection fails, forget it so the next visit tries again
    // instead of every later visit failing until the server restarts.
    const attempt = dbPromise;
    attempt.catch(() => {
      if (dbPromise === attempt) dbPromise = null;
    });
  }
  return dbPromise;
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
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

// Stops with the database's own error instead of carrying on as if the step worked.
function must(result) {
  if (result && result.error) throw result.error;
  return result;
}

// For side steps that should not block the visitor: the failure is written to the server logs.
function soft(result, label) {
  if (result && result.error) console.error('[ClearLedger DB]', label, result.error.message || result.error);
  return result;
}

// Supabase hands back at most 1000 rows per request, so longer lists are read page by page.
async function fetchAll(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

// Removes everything that belongs to an account, then the account itself.
async function deleteAccount(supabase, userId) {
  for (;;) {
    const { data: msgs } = must(
      await supabase.from('chat_messages').select('id').or(`from_id.eq.${userId},to_id.eq.${userId}`).limit(200)
    );
    if (!msgs || !msgs.length) break;
    const ids = msgs.map((m) => m.id);
    must(await supabase.from('chat_reactions').delete().in('message_id', ids));
    must(await supabase.from('chat_messages').delete().in('id', ids));
  }
  must(await supabase.from('chat_reactions').delete().eq('user_id', userId));
  must(await supabase.from('chat_friend_requests').delete().or(`sender_id.eq.${userId},receiver_id.eq.${userId}`));
  must(await supabase.from('chat_presence').delete().eq('user_id', userId));
  must(await supabase.from('salary_records').delete().eq('user_id', userId));
  must(await supabase.from('expenses').delete().eq('user_id', userId));
  must(await supabase.from('sessions').delete().eq('user_id', userId));
  must(await supabase.from('users').delete().eq('id', userId));
}

// Supabase returns times like "2026-12-05T02:55:12.123+00:00". The pages expect
// the older "YYYY-MM-DD HH:MM:SS" (UTC) form, so convert before sending.
function chatTime(v) {
  if (!v) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toISOString().slice(0, 19).replace('T', ' ');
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

function pickRandomAvatar() {
  return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)];
}

function getGoogleConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return { clientId, clientSecret, enabled: Boolean(clientId && clientSecret) };
}

function sendRedirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...extraHeaders });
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

async function buildDashboardData(supabase, userId, selectedMonth) {
  const month = MONTH_RX.test(selectedMonth || '') ? selectedMonth : getMonthKey();
  const { start, end } = monthRange(month);

  const { data: salRows, error: salErr } = await supabase
    .from('salary_records')
    .select('*')
    .eq('user_id', userId)
    .gte('pay_date', start)
    .lte('pay_date', end)
    .order('pay_date', { ascending: false })
    .order('id', { ascending: false });
  if (salErr) throw salErr;

  const monthSalaries = salRows || [];
  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  const { data: expRows, error: expErr } = await supabase
    .from('expenses')
    .select('*')
    .eq('user_id', userId)
    .gte('expense_date', start)
    .lte('expense_date', end)
    .order('expense_date', { ascending: false })
    .order('id', { ascending: false });
  if (expErr) throw expErr;

  const monthExpenses = expRows || [];
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  const [selY, selM] = month.split('-').map(Number);
  const trendMonths = [];
  for (let i = -5; i <= 0; i++) {
    const d = new Date(selY, selM - 1 + i, 1);
    const key = getMonthKey(d);
    const label = d.toLocaleString('en-US', { month: 'short' });
    trendMonths.push({ key, label, range: monthRange(key) });
  }

  const rangeStart = trendMonths[0].range.start;
  const rangeEnd = trendMonths[trendMonths.length - 1].range.end;

  const [{ data: trendSalaries, error: tsErr }, { data: trendExpenses, error: teErr }] = await Promise.all([
    supabase
      .from('salary_records')
      .select('pay_date, net_pay')
      .eq('user_id', userId)
      .gte('pay_date', rangeStart)
      .lte('pay_date', rangeEnd),
    supabase
      .from('expenses')
      .select('expense_date, amount')
      .eq('user_id', userId)
      .gte('expense_date', rangeStart)
      .lte('expense_date', rangeEnd),
  ]);
  if (tsErr) throw tsErr;
  if (teErr) throw teErr;

  const trend = trendMonths.map(({ key, label, range }) => {
    const inc = (trendSalaries || [])
      .filter((r) => r.pay_date >= range.start && r.pay_date <= range.end)
      .reduce((sum, r) => sum + num(r.net_pay), 0);
    const exp = (trendExpenses || [])
      .filter((e) => e.expense_date >= range.start && e.expense_date <= range.end)
      .reduce((sum, e) => sum + num(e.amount), 0);
    return {
      month: key,
      label,
      income: round2(inc),
      expenses: round2(exp),
      net: round2(inc - exp),
    };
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

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  const insidePublic = resolved === PUBLIC_DIR || resolved.startsWith(PUBLIC_DIR + path.sep);
  if (!insidePublic) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }
  fs.readFile(resolved, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        // A missing file with an extension is a broken asset, not a deep link.
        const lastSegment = pathname.split('/').pop() || '';
        const accept = String(req.headers.accept || '');
        if (lastSegment.includes('.') || (accept && !accept.includes('text/html') && !accept.includes('*/*'))) {
          res.writeHead(404, SECURITY_HEADERS);
          res.end('Not Found');
          return;
        }
        fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => {
          if (err2) {
            res.writeHead(404, SECURITY_HEADERS);
            res.end('Not Found');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
          res.end(html);
        });
        return;
      }
      res.writeHead(500, SECURITY_HEADERS);
      res.end('Internal Server Error');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...SECURITY_HEADERS,
    });
    res.end(content);
  });
}

const CHAT_MAX_LENGTH = 1000;
const CHAT_FILE_MAX_BYTES = 1000000;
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
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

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

const CHAT_MAX_FILES = 8;

function chatEntry(r, fileRows = [], sender = null) {
  const base = {
    id: r.id,
    from_id: r.from_id,
    to_id: r.to_id,
    group_id: Number(r.group_id) || 0,
    created_at: chatTime(r.created_at),
    edited_at: r.edited_at ? chatTime(r.edited_at) : null,
  };
  if (sender) {
    base.sender_name = sender.full_name || '';
    base.sender_avatar = sender.avatar || '';
  }
  if (r.deleted) return { ...base, reply_to: null, deleted: 1, body: '', attachment: '', file: null, files: [] };
  const files = (fileRows || []).map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    size: f.size,
    url: `/api/chat/file?f=${f.id}`,
  }));
  // Old rows stored one file in chat_messages columns; new rows keep every file in chat_message_files.
  const legacyFile = !files.length && r.file_name
    ? { name: r.file_name, type: r.file_type, size: r.file_size, url: `/api/chat/file?id=${r.id}` }
    : null;
  return {
    ...base,
    reply_to: r.reply_to || null,
    deleted: 0,
    body: r.body,
    attachment: r.attachment,
    file: legacyFile,
    files,
  };
}

async function loadChatFilesByMessage(supabase, messageIds) {
  const map = new Map();
  if (!messageIds.length) return map;
  const { data, error } = await soft(
    supabase
      .from('chat_message_files')
      .select('id, message_id, name, type, size, sort')
      .in('message_id', messageIds),
    'load message files'
  );
  if (error || !Array.isArray(data)) return map;
  for (const f of data) {
    if (!map.has(f.message_id)) map.set(f.message_id, []);
    map.get(f.message_id).push(f);
  }
  for (const rows of map.values()) rows.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return map;
}

function sendChatFile(res, name, type, data) {
  const safeType = CHAT_FILE_TYPES.has(String(type || '')) ? type : 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': safeType,
    'Content-Disposition': `${safeType.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(String(name || 'file'))}`,
    ...SECURITY_HEADERS,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=3600',
  });
  return res.end(Buffer.from(String(data || ''), 'base64'));
}

async function handleApi(req, res, urlObj) {
  const supabase = await getDb();
  const { pathname, searchParams } = urlObj;
  const method = req.method;

  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(supabase, req);
    return sendJson(res, 200, {
      authenticated: Boolean(auth),
      user: auth ? auth.user : null,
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

      let { data: userRow } = must(await supabase.from('users').select('*').eq('google_id', googleId).maybeSingle());
      if (!userRow) {
        const { data: byEmail } = must(await supabase.from('users').select('*').eq('email', email).maybeSingle());
        if (byEmail) {
          const { data: linked, error: linkErr } = await supabase
            .from('users')
            .update({ google_id: googleId })
            .eq('id', byEmail.id)
            .select('*')
            .single();
          if (linkErr) throw linkErr;
          userRow = linked;
        } else {
          const randomSecret = crypto.randomBytes(32).toString('hex');
          const { data: inserted, error: googleInsErr } = await supabase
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
          if (googleInsErr) throw googleInsErr;
          userRow = inserted;
        }
      }

      const session = await createSession(supabase, userRow.id);
      return sendRedirect(res, '/', {
        'Set-Cookie': [clearStateCookie, buildSessionCookie(session.token)],
      });
    } catch (err) {
      console.error('[ClearLedger Google sign-in]', err);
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

    const { data: exists } = must(await supabase.from('users').select('id').eq('email', email).maybeSingle());
    if (exists) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const avatar = ALLOWED_AVATARS.has(String(body.avatar || '').trim())
      ? String(body.avatar).trim()
      : pickRandomAvatar();

    const { data: user, error: insErr } = await supabase
      .from('users')
      .insert({
        full_name: fullName,
        email,
        password_hash: hashPassword(password),
        avatar,
        currency,
      })
      .select('*')
      .single();

    if (insErr) {
      // Two sign-ups with the same email at the same moment: the database refuses the second one.
      if (insErr.code === '23505') {
        return sendJson(res, 409, { error: 'An account with this email already exists.' });
      }
      throw insErr;
    }

    if (includeSample) {
      await seedSampleDataForUser(supabase, user.id);
    }

    const session = await createSession(supabase, user.id);
    return sendJson(res, 201, { user: safeUser(user) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const { data: userRow } = must(await supabase.from('users').select('*').eq('email', email).maybeSingle());
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const session = await createSession(supabase, userRow.id);
    return sendJson(res, 200, { user: safeUser(userRow) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    const { data: demoUser } = must(await supabase.from('users').select('*').eq('email', DEMO_EMAIL).maybeSingle());
    if (!demoUser) return sendJson(res, 500, { error: 'Demo account unavailable.' });
    const session = await createSession(supabase, demoUser.id);
    return sendJson(res, 200, { user: safeUser(demoUser) }, { 'Set-Cookie': buildSessionCookie(session.token) });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const auth = await getAuthenticatedUser(supabase, req);
    if (auth) await deleteSession(supabase, auth.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  const auth = await getAuthenticatedUser(supabase, req);
  if (!auth) return sendJson(res, 401, { error: 'Authentication required.' });
  const userId = auth.user.id;

  if (pathname === '/api/achievements' && method === 'GET') {
    const { data: rows, error } = await supabase
      .from('user_achievements')
      .select('achievement_id, unlocked_at')
      .eq('user_id', userId);
    if (error) throw error;
    const unlocked = new Map((rows || []).map((r) => [r.achievement_id, chatTime(r.unlocked_at)]));
    const items = ACHIEVEMENTS.map((a) => ({
      ...a,
      unlocked: unlocked.has(a.id),
      unlocked_at: unlocked.get(a.id) || null,
    }));
    return sendJson(res, 200, { items, unlocked_count: items.filter((i) => i.unlocked).length, total: items.length });
  }

  if (pathname === '/api/achievements/unlock' && method === 'POST') {
    const data = await readJsonBody(req);
    const id = String(data.achievement_id || '').trim();
    const catalogItem = ACHIEVEMENTS.find((a) => a.id === id);
    if (!catalogItem) return sendJson(res, 400, { error: 'Unknown achievement.' });
    let newlyUnlocked = false;
    let unlockedAt = null;
    const { data: inserted, error } = await supabase
      .from('user_achievements')
      .insert({ user_id: userId, achievement_id: id })
      .select('unlocked_at')
      .single();
    if (error) {
      if (String(error.code || '') === '23505' || /duplicate key/i.test(String(error.message || ''))) {
        const { data: existing } = await supabase
          .from('user_achievements')
          .select('unlocked_at')
          .eq('user_id', userId)
          .eq('achievement_id', id)
          .maybeSingle();
        unlockedAt = chatTime(existing?.unlocked_at || null) || null;
      } else {
        throw error;
      }
    } else {
      newlyUnlocked = true;
      unlockedAt = chatTime(inserted?.unlocked_at || new Date().toISOString());
    }
    return sendJson(res, 200, {
      newly_unlocked: newlyUnlocked,
      unlocked_at: unlockedAt,
      achievement: { ...catalogItem, unlocked: true, unlocked_at: unlockedAt },
    });
  }

  if (pathname.startsWith('/api/chat/')) {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 403, { error: 'Chat is not available on the demo account.' });
    }

    const isOnline = (lastSeen) => lastSeen && Date.now() - new Date(lastSeen).getTime() <= 75000 ? 1 : 0;

    const friendshipAllowed = async (otherId) => {
      if (!otherId || otherId === userId) return false;
      const { data, error } = await supabase
        .from('chat_friend_requests')
        .select('id')
        .eq('status', 'accepted')
        .or(`and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`)
        .limit(1);
      if (error) throw error;
      return Boolean(data && data.length);
    };

    const isGroupMember = async (groupId) => {
      const gid = Number(groupId) || 0;
      if (!gid) return false;
      const { data, error } = await supabase
        .from('chat_group_members')
        .select('group_id')
        .eq('group_id', gid)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    };

    const loadGroupMembers = async (groupIds) => {
      const ids = [...new Set(groupIds)];
      if (!ids.length) return { byGroup: new Map(), users: new Map(), presence: new Map() };
      const { data: rows, error } = await supabase
        .from('chat_group_members')
        .select('group_id, user_id, joined_at')
        .in('group_id', ids)
        .order('joined_at', { ascending: true });
      if (error) throw error;
      const userIds = [...new Set((rows || []).map((r) => r.user_id))];
      const [{ data: users }, { data: pres }] = await Promise.all([
        userIds.length ? supabase.from('users').select('id, full_name, avatar').in('id', userIds) : Promise.resolve({ data: [] }),
        userIds.length ? supabase.from('chat_presence').select('user_id, last_seen').in('user_id', userIds) : Promise.resolve({ data: [] }),
      ]);
      const usersMap = new Map((users || []).map((u) => [u.id, u]));
      usersMap.set(userId, { id: userId, full_name: auth.user.full_name, avatar: auth.user.avatar || '' });
      const presMap = new Map((pres || []).map((p) => [p.user_id, p.last_seen]));
      const byGroup = new Map();
      for (const row of rows || []) {
        if (!byGroup.has(row.group_id)) byGroup.set(row.group_id, []);
        const u = usersMap.get(row.user_id) || { full_name: 'Member', avatar: '' };
        byGroup.get(row.group_id).push({
          id: row.user_id,
          full_name: u.full_name,
          avatar: u.avatar,
          online: isOnline(presMap.get(row.user_id) || null),
        });
      }
      return { byGroup, users: usersMap, presence: presMap };
    };

    // true when the signed-in user may open/react/edit/unsend/download this message
    const canOpenMessage = async (msg) => {
      if (!msg) return false;
      if (msg.group_id) return isGroupMember(msg.group_id);
      if (msg.from_id !== userId && msg.to_id !== userId) return false;
      if (msg.from_id === userId && msg.to_id === userId) return true; // Notes to self
      const other = msg.from_id === userId ? msg.to_id : msg.from_id;
      return friendshipAllowed(other);
    };

    const privateThreadFilter = (other) => (
      other === userId
        ? `and(from_id.eq.${userId},to_id.eq.${userId},group_id.eq.0)`
        : `and(from_id.eq.${userId},to_id.eq.${other},group_id.eq.0),and(from_id.eq.${other},to_id.eq.${userId},group_id.eq.0)`
    );

    if (pathname === '/api/chat/groups' && method === 'POST') {
      const data = await readJsonBody(req);
      const name = String(data.name || '').trim().slice(0, 60);
      if (!name) return sendJson(res, 400, { error: 'Give the group a name.' });
      const wanted = [...new Set((Array.isArray(data.member_ids) ? data.member_ids : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0 && id !== userId))];
      if (!wanted.length) return sendJson(res, 400, { error: 'Pick at least one friend for the group.' });
      const allowedIds = [];
      for (const id of wanted) {
        if (await friendshipAllowed(id)) allowedIds.push(id);
      }
      const { data: targetUsers } = allowedIds.length
        ? await supabase.from('users').select('id, email').in('id', allowedIds)
        : { data: [] };
      const memberIds = (targetUsers || []).filter((u) => u.email !== DEMO_EMAIL).map((u) => u.id);
      if (!memberIds.length) return sendJson(res, 400, { error: 'You can only add accepted friends to a group.' });
      const { data: group, error: groupErr } = await supabase
        .from('chat_groups')
        .insert({ name, created_by: userId })
        .select('id, name, created_by')
        .single();
      if (groupErr) throw groupErr;
      const { error: memberErr } = await supabase
        .from('chat_group_members')
        .insert([userId, ...memberIds].map((uid) => ({ group_id: group.id, user_id: uid })));
      if (memberErr) {
        soft(await supabase.from('chat_groups').delete().eq('id', group.id), 'rollback group');
        throw memberErr;
      }
      return sendJson(res, 201, { id: group.id, group: { id: group.id, name: group.name, created_by: group.created_by, is_group: 1 } });
    }

    if (pathname === '/api/chat/groups/rename' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      const name = String(data.name || '').trim().slice(0, 60);
      if (!name) return sendJson(res, 400, { error: 'Give the group a name.' });
      if (!(await isGroupMember(groupId))) return sendJson(res, 403, { error: 'You are no longer in this group.' });
      must(await supabase.from('chat_groups').update({ name, updated_at: new Date().toISOString() }).eq('id', groupId));
      return sendJson(res, 200, { ok: true, name });
    }

    if (pathname === '/api/chat/groups/add-members' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      if (!(await isGroupMember(groupId))) return sendJson(res, 403, { error: 'You are no longer in this group.' });
      const wanted = [...new Set((Array.isArray(data.member_ids) ? data.member_ids : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0 && id !== userId))];
      if (!wanted.length) return sendJson(res, 400, { error: 'Pick at least one friend to add.' });
      const { data: existingRows } = await supabase.from('chat_group_members').select('user_id').eq('group_id', groupId);
      const existing = new Set((existingRows || []).map((r) => r.user_id));
      const added = [];
      for (const id of wanted) {
        if (existing.has(id)) continue;
        if (!(await friendshipAllowed(id))) continue;
        const { data: target } = await supabase.from('users').select('id, email').eq('id', id).maybeSingle();
        if (!target || target.email === DEMO_EMAIL) continue;
        added.push(id);
      }
      if (!added.length) return sendJson(res, 400, { error: 'Those friends are already in the group or not accepted friends.' });
      must(await supabase.from('chat_group_members').insert(added.map((uid) => ({ group_id: groupId, user_id: uid }))));
      soft(await supabase.from('chat_groups').update({ updated_at: new Date().toISOString() }).eq('id', groupId), 'touch group');
      return sendJson(res, 200, { ok: true, added: added.length });
    }

    if (pathname === '/api/chat/groups/remove-member' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      const targetId = Number(data.user_id);
      if (!(await isGroupMember(groupId))) return sendJson(res, 403, { error: 'You are no longer in this group.' });
      const { data: group } = await supabase.from('chat_groups').select('id, created_by').eq('id', groupId).maybeSingle();
      if (!group) return sendJson(res, 404, { error: 'Group not found.' });
      if (targetId !== userId && group.created_by !== userId) {
        return sendJson(res, 403, { error: 'Only the group creator can remove members.' });
      }
      if (targetId === group.created_by && targetId !== userId) {
        return sendJson(res, 400, { error: 'The group creator cannot be removed.' });
      }
      must(await supabase.from('chat_group_members').delete().eq('group_id', groupId).eq('user_id', targetId));
      soft(await supabase.from('chat_group_reads').delete().eq('group_id', groupId).eq('user_id', targetId), 'clear group read');
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/groups/leave' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id);
      if (!(await isGroupMember(groupId))) return sendJson(res, 404, { error: 'Group not found.' });
      const { data: group } = await supabase.from('chat_groups').select('id, created_by').eq('id', groupId).maybeSingle();
      must(await supabase.from('chat_group_members').delete().eq('group_id', groupId).eq('user_id', userId));
      soft(await supabase.from('chat_group_reads').delete().eq('group_id', groupId).eq('user_id', userId), 'clear group read');
      const { data: remaining } = await supabase
        .from('chat_group_members')
        .select('user_id, joined_at')
        .eq('group_id', groupId)
        .order('joined_at', { ascending: true });
      if (!remaining || !remaining.length) {
        const { data: msgRows } = await supabase.from('chat_messages').select('id').eq('group_id', groupId);
        const msgIds = (msgRows || []).map((m) => m.id);
        if (msgIds.length) soft(await supabase.from('chat_message_files').delete().in('message_id', msgIds), 'clear group files');
        soft(await supabase.from('chat_messages').delete().eq('group_id', groupId), 'clear group messages');
        soft(await supabase.from('chat_groups').delete().eq('id', groupId), 'clear group');
      } else if (group && group.created_by === userId) {
        soft(await supabase.from('chat_groups').update({ created_by: remaining[0].user_id, updated_at: new Date().toISOString() }).eq('id', groupId), 'transfer group');
      }
      return sendJson(res, 200, { ok: true });
    }


    if (pathname === '/api/chat/gifs' && method === 'GET') {
      const apiKey = process.env.GIPHY_API_KEY || '';
      if (!apiKey) {
        return sendJson(res, 200, { items: [], live: false });
      }
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
      const limit = Math.min(36, Math.max(1, Number(url.searchParams.get('limit')) || 24));
      const endpoint = q
        ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}&limit=${limit}&rating=pg-13&lang=en`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(apiKey)}&limit=${limit}&rating=pg-13`;

      try {
        const gRes = await fetch(endpoint);
        if (!gRes.ok) return sendJson(res, 200, { items: [], live: false });
        const payload = await gRes.json();
        const items = (payload.data || []).map((g) => ({
          id: g.id,
          title: g.title || 'GIF',
          preview: g.images?.fixed_width_small?.url || g.images?.fixed_width?.url || g.images?.original?.url,
          url: g.images?.fixed_width?.url || g.images?.downsized_medium?.url || g.images?.original?.url,
        })).filter((g) => g.url && g.preview);
        return sendJson(res, 200, { items, live: true });
      } catch {
        return sendJson(res, 200, { items: [], live: false });
      }
    }

    if (pathname === '/api/chat/friends' && method === 'GET') {
      const { data: reqs, error } = await supabase
        .from('chat_friend_requests')
        .select('sender_id, receiver_id')
        .eq('status', 'accepted')
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`);
      if (error) throw error;

      const friendIds = (reqs || []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id));
      if (!friendIds.length) return sendJson(res, 200, { items: [] });

      const [{ data: users, error: usersErr }, { data: pres }] = await Promise.all([
        supabase.from('users').select('id, full_name, avatar').in('id', friendIds),
        supabase.from('chat_presence').select('user_id, last_seen').in('user_id', friendIds),
      ]);
      if (usersErr) throw usersErr;

      const presMap = new Map((pres || []).map((p) => [p.user_id, p.last_seen]));
      const items = (users || [])
        .map((u) => {
          const last_seen = presMap.get(u.id) || null;
          return { id: u.id, full_name: u.full_name, avatar: u.avatar, online: isOnline(last_seen), last_seen: chatTime(last_seen) };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' }));

      return sendJson(res, 200, { items });
    }

    if (pathname === '/api/chat/friend-requests' && method === 'GET') {
      const [{ data: incRows, error: incErr }, { data: outRows, error: outErr }] = await Promise.all([
        supabase.from('chat_friend_requests').select('id, sender_id, created_at').eq('receiver_id', userId).eq('status', 'pending').order('id', { ascending: false }),
        supabase.from('chat_friend_requests').select('id, receiver_id, created_at').eq('sender_id', userId).eq('status', 'pending').order('id', { ascending: false }),
      ]);

      if (incErr) throw incErr;
      if (outErr) throw outErr;

      const allIds = [...new Set([...(incRows || []).map((r) => r.sender_id), ...(outRows || []).map((r) => r.receiver_id)])];
      const { data: users } = allIds.length
        ? await supabase.from('users').select('id, full_name, avatar').in('id', allIds)
        : { data: [] };
      const uMap = new Map((users || []).map((u) => [u.id, u]));

      const incoming = (incRows || []).map((r) => {
        const u = uMap.get(r.sender_id) || {};
        return { request_id: r.id, id: r.sender_id, full_name: u.full_name || '', avatar: u.avatar || 'mochi', created_at: chatTime(r.created_at) };
      });
      const outgoing = (outRows || []).map((r) => {
        const u = uMap.get(r.receiver_id) || {};
        return { request_id: r.id, id: r.receiver_id, full_name: u.full_name || '', avatar: u.avatar || 'mochi', created_at: chatTime(r.created_at) };
      });

      return sendJson(res, 200, { incoming, outgoing });
    }

    if (pathname === '/api/chat/friend-request' && method === 'POST') {
      const data = await readJsonBody(req);
      const other = Number(data.to);
      if (!other || other === userId) return sendJson(res, 400, { error: 'Choose another account.' });

      const { data: target } = await supabase.from('users').select('id').eq('id', other).neq('email', DEMO_EMAIL).maybeSingle();
      if (!target) return sendJson(res, 404, { error: 'Account not found.' });

      const { data: existingRows, error: existingErr } = await supabase
        .from('chat_friend_requests')
        .select('id, sender_id, receiver_id, status')
        .or(`and(sender_id.eq.${userId},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${userId})`)
        .limit(1);
      if (existingErr) throw existingErr;

      const existing = existingRows && existingRows[0];
      if (existing?.status === 'accepted') return sendJson(res, 409, { error: 'You are already friends.' });
      if (existing?.status === 'pending') {
        if (existing.sender_id === other) {
          must(await supabase
            .from('chat_friend_requests')
            .update({ status: 'accepted', updated_at: new Date().toISOString() })
            .eq('id', existing.id));
          return sendJson(res, 200, { ok: true, accepted: true });
        }
        return sendJson(res, 409, { error: 'A friend request is already pending.' });
      }

      const { error } = await supabase.from('chat_friend_requests').insert({ sender_id: userId, receiver_id: other });
      if (error) throw error;
      return sendJson(res, 201, { ok: true });
    }

    if (pathname === '/api/chat/friend-request/respond' && method === 'POST') {
      const data = await readJsonBody(req);
      const requestId = Number(data.request_id);
      const action = String(data.action || '');
      const { data: request, error: requestErr } = await supabase
        .from('chat_friend_requests')
        .select('id')
        .eq('id', requestId)
        .eq('receiver_id', userId)
        .eq('status', 'pending')
        .maybeSingle();
      if (requestErr) throw requestErr;

      if (!request) return sendJson(res, 404, { error: 'That friend request is no longer available.' });
      if (action === 'accept') {
        must(await supabase
          .from('chat_friend_requests')
          .update({ status: 'accepted', updated_at: new Date().toISOString() })
          .eq('id', requestId));
      } else if (action === 'decline') {
        must(await supabase.from('chat_friend_requests').delete().eq('id', requestId));
      } else {
        return sendJson(res, 400, { error: 'Choose accept or decline.' });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/friend-request/cancel' && method === 'POST') {
      const data = await readJsonBody(req);
      const { data: deleted, error: cancelErr } = await supabase
        .from('chat_friend_requests')
        .delete()
        .eq('id', Number(data.request_id))
        .eq('sender_id', userId)
        .eq('status', 'pending')
        .select('id');
      if (cancelErr) throw cancelErr;
      if (!deleted || !deleted.length) return sendJson(res, 404, { error: 'That request is no longer available.' });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/friend-remove' && method === 'POST') {
      const data = await readJsonBody(req);
      const other = Number(data.friend_id);
      if (!other || other === userId) return sendJson(res, 400, { error: 'Choose another account.' });
      must(await supabase
        .from('chat_friend_requests')
        .delete()
        .eq('status', 'accepted')
        .or(`and(sender_id.eq.${userId},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${userId})`));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/presence/heartbeat' && method === 'POST') {
      soft(await supabase
        .from('chat_presence')
        .upsert({ user_id: userId, last_seen: new Date().toISOString() }, { onConflict: 'user_id' }), 'online status');
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/presence' && method === 'GET') {
      const ids = (searchParams.get('ids') || '')
        .split(',')
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0 && id !== userId)
        .slice(0, 50);
      if (!ids.length) return sendJson(res, 200, { items: [] });
      const { data: pres } = await supabase.from('chat_presence').select('user_id, last_seen').in('user_id', ids);
      const items = (pres || []).map((p) => ({
        id: p.user_id,
        online: isOnline(p.last_seen),
        last_seen: chatTime(p.last_seen),
      }));
      return sendJson(res, 200, { items });
    }

    if (pathname === '/api/chat/search' && method === 'GET') {
      const q = (searchParams.get('q') || '').trim().toLowerCase();
      if (q.length < 2) return sendJson(res, 200, { items: [] });

      // The database does the matching, so every account can be found, not only the first 100.
      const exact = q.replace(/[\\%_]/g, (c) => `\\${c}`);
      const people = () =>
        supabase.from('users').select('id, full_name, email, avatar').neq('email', DEMO_EMAIL);
      const [byEmail, byName] = await Promise.all([
        people().ilike('email', exact).limit(1),
        people().ilike('full_name', `%${exact}%`).order('full_name', { ascending: true }).limit(8),
      ]);
      if (byEmail.error) throw byEmail.error;
      if (byName.error) throw byName.error;

      const seenIds = new Set();
      const matched = [...(byEmail.data || []), ...(byName.data || [])]
        .filter((u) => (seenIds.has(u.id) ? false : seenIds.add(u.id)))
        .slice(0, 8);

      if (!matched.length) return sendJson(res, 200, { items: [] });
      const ids = matched.map((u) => u.id);

      const [{ data: reqs }, { data: pres }] = await Promise.all([
        supabase
          .from('chat_friend_requests')
          .select('sender_id, receiver_id, status')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
        supabase.from('chat_presence').select('user_id, last_seen').in('user_id', ids),
      ]);

      const presMap = new Map((pres || []).map((p) => [p.user_id, p.last_seen]));
      const items = matched.map((u) => {
        const relRow = (reqs || []).find(
          (r) => (r.sender_id === userId && r.receiver_id === u.id) || (r.sender_id === u.id && r.receiver_id === userId)
        );
        let relationship = u.id === userId ? 'friend' : 'none';
        if (relRow?.status === 'accepted') relationship = 'friend';
        else if (relRow?.status === 'pending' && relRow.sender_id === userId) relationship = 'sent';
        else if (relRow?.status === 'pending' && relRow.receiver_id === userId) relationship = 'received';
        const last_seen = presMap.get(u.id) || null;
        return { id: u.id, full_name: u.full_name, avatar: u.avatar, relationship, online: isOnline(last_seen) };
      });

      return sendJson(res, 200, { items });
    }

    if (pathname === '/api/chat/threads' && method === 'GET') {
      const [{ data: reqs, error: reqsErr }, { data: memRows, error: memErr }] = await Promise.all([
        supabase
          .from('chat_friend_requests')
          .select('sender_id, receiver_id')
          .eq('status', 'accepted')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
        supabase.from('chat_group_members').select('group_id').eq('user_id', userId),
      ]);
      if (reqsErr) throw reqsErr;
      if (memErr) throw memErr;

      const friendIds = [...new Set((reqs || []).map((r) => (r.sender_id === userId ? r.receiver_id : r.sender_id)))];
      const groupIds = [...new Set((memRows || []).map((r) => r.group_id))];

      const [
        { data: users, error: usersErr },
        { data: pres },
        { data: msgs, error: msgsErr },
        { data: groups },
        groupMembers,
        { data: groupReads },
        { data: groupMsgs },
      ] = await Promise.all([
        friendIds.length ? supabase.from('users').select('id, full_name, avatar').in('id', friendIds) : Promise.resolve({ data: [] }),
        friendIds.length ? supabase.from('chat_presence').select('user_id, last_seen').in('user_id', friendIds) : Promise.resolve({ data: [] }),
        supabase
          .from('chat_messages')
          .select('id, from_id, to_id, group_id, body, attachment, created_at, deleted, file_name, read_at')
          .eq('group_id', 0)
          .or(`from_id.eq.${userId},to_id.eq.${userId}`)
          .order('id', { ascending: false })
          .limit(500),
        groupIds.length ? supabase.from('chat_groups').select('id, name, created_by, created_at').in('id', groupIds) : Promise.resolve({ data: [] }),
        loadGroupMembers(groupIds),
        groupIds.length
          ? supabase.from('chat_group_reads').select('group_id, last_read_id').eq('user_id', userId).in('group_id', groupIds)
          : Promise.resolve({ data: [] }),
        groupIds.length
          ? supabase
            .from('chat_messages')
            .select('id, from_id, group_id, body, attachment, created_at, deleted, file_name')
            .in('group_id', groupIds)
            .order('id', { ascending: false })
            .limit(500)
          : Promise.resolve({ data: [] }),
      ]);
      if (usersErr) throw usersErr;
      if (msgsErr) throw msgsErr;

      const uMap = new Map((users || []).map((u) => [u.id, u]));
      const presMap = new Map((pres || []).map((p) => [p.user_id, p.last_seen]));
      const selfMsgs = (msgs || []).filter((m) => m.from_id === userId && m.to_id === userId);
      const selfLast = selfMsgs[0] || null;

      const items = [];
      if (selfLast) items.push({
        id: userId,
        is_self: 1,
        full_name: auth.user.full_name,
        avatar: auth.user.avatar || '',
        body: selfLast?.body || '',
        attachment: selfLast?.attachment || '',
        created_at: selfLast ? chatTime(selfLast.created_at) : null,
        from_id: userId,
        deleted: selfLast?.deleted || 0,
        file_name: selfLast?.file_name || '',
        online: 1,
        unread: 0,
        _lastId: selfLast?.id || 0,
      });

      for (const fid of friendIds) {
        const u = uMap.get(fid);
        if (!u) continue;
        const threadMsgs = (msgs || []).filter(
          (m) => (m.from_id === userId && m.to_id === fid) || (m.from_id === fid && m.to_id === userId)
        );
        if (!threadMsgs.length) continue;
        const lastMsg = threadMsgs[0];
        const unread = threadMsgs.filter((m) => m.from_id === fid && m.to_id === userId && !m.read_at).length;
        const last_seen = presMap.get(fid) || null;
        items.push({
          id: u.id,
          full_name: u.full_name,
          avatar: u.avatar,
          body: lastMsg.body,
          attachment: lastMsg.attachment,
          created_at: chatTime(lastMsg.created_at),
          from_id: lastMsg.from_id,
          deleted: lastMsg.deleted,
          file_name: lastMsg.file_name,
          online: isOnline(last_seen),
          unread,
          _lastId: lastMsg.id,
        });
      }

      const readMap = new Map((groupReads || []).map((r) => [r.group_id, Number(r.last_read_id) || 0]));
      for (const g of groups || []) {
        const gMsgs = (groupMsgs || []).filter((m) => m.group_id === g.id);
        const lastMsg = gMsgs[0] || null;
        const lastRead = readMap.get(g.id) || 0;
        const members = groupMembers.byGroup.get(g.id) || [];
        items.push({
          id: -g.id,
          is_group: 1,
          group_id: g.id,
          full_name: g.name,
          avatar: '',
          body: lastMsg?.body || '',
          attachment: lastMsg?.attachment || '',
          created_at: lastMsg ? chatTime(lastMsg.created_at) : chatTime(g.created_at),
          from_id: lastMsg?.from_id || 0,
          deleted: lastMsg?.deleted || 0,
          file_name: lastMsg?.file_name || '',
          sender_name: lastMsg ? (groupMembers.users.get(lastMsg.from_id)?.full_name || '') : '',
          online: 0,
          unread: gMsgs.filter((m) => m.id > lastRead && m.from_id !== userId).length,
          members: members.map((m) => ({ ...m, is_self: m.id === userId ? 1 : 0 })),
          member_count: members.length,
          created_by: g.created_by,
          _lastId: lastMsg?.id || 0,
          _createdSort: new Date(g.created_at || 0).getTime() || 0,
        });
      }

      items.sort((a, b) => {
        if (a._pinned || b._pinned) return (b._pinned || 0) - (a._pinned || 0);
        if (b._lastId !== a._lastId) return b._lastId - a._lastId;
        return (b._createdSort || 0) - (a._createdSort || 0);
      });
      return sendJson(res, 200, { items: items.map(({ _lastId, _pinned, _createdSort, ...rest }) => rest) });
    }

    if (pathname === '/api/chat/messages' && method === 'GET') {
      const groupParam = Number(searchParams.get('group')) || 0;
      const other = groupParam ? 0 : Number(searchParams.get('with'));
      const isSelf = !groupParam && other === userId;
      const after = Number(searchParams.get('after')) || 0;

      if (groupParam) {
        if (!(await isGroupMember(groupParam))) {
          return sendJson(res, 403, { error: 'You are no longer in this group.' });
        }
      } else if (isSelf) {
        // Notes to self is always available.
      } else if (!(await friendshipAllowed(other))) {
        return sendJson(res, 403, { error: 'Add this person as a friend before chatting.' });
      }
      if (!groupParam && !isSelf) {
        const { data: partner } = await supabase.from('users').select('id').eq('id', other).maybeSingle();
        if (!partner) return sendJson(res, 404, { error: 'Account not found.' });
      }

      const applyThread = (q) => (groupParam ? q.eq('group_id', groupParam) : q.or(privateThreadFilter(other)));

      let [
        { data: newRows, error: newErr },
        { data: recentRows, error: recentErr },
        { data: seenRows },
      ] = await Promise.all([
        applyThread(
          supabase
            .from('chat_messages')
            .select('id, from_id, to_id, group_id, body, attachment, created_at, edited_at, reply_to, deleted, file_name, file_type, file_size')
            .gt('id', after)
        )
          .order('id', { ascending: false })
          .limit(200),
        applyThread(supabase.from('chat_messages').select('id, deleted, body, edited_at'))
          .order('id', { ascending: false })
          .limit(30),
        groupParam || isSelf
          ? Promise.resolve({ data: [] })
          : supabase
            .from('chat_messages')
            .select('id')
            .eq('from_id', userId)
            .eq('to_id', other)
            .eq('group_id', 0)
            .not('read_at', 'is', null)
            .order('id', { ascending: false })
            .limit(1),
      ]);

      if ((newErr && String(newErr.message || '').includes('edited_at')) || (recentErr && String(recentErr.message || '').includes('edited_at'))) {
        const [fbNew, fbRecent] = await Promise.all([
          applyThread(
            supabase
              .from('chat_messages')
              .select('id, from_id, to_id, group_id, body, attachment, created_at, reply_to, deleted, file_name, file_type, file_size')
              .gt('id', after)
          )
            .order('id', { ascending: false })
            .limit(200),
          applyThread(supabase.from('chat_messages').select('id, deleted, body'))
            .order('id', { ascending: false })
            .limit(30),
        ]);
        newRows = fbNew.data;
        newErr = fbNew.error;
        recentRows = fbRecent.data;
      }

      if (newErr) throw newErr;
      const orderedNew = (newRows || []).sort((a, b) => a.id - b.id);
      const recent = recentRows || [];
      const [fileMap, reactionRes, senderRes] = await Promise.all([
        loadChatFilesByMessage(supabase, orderedNew.map((m) => m.id)),
        recent.length
          ? supabase.from('chat_reactions').select('message_id, user_id, emoji').in('message_id', recent.map((r) => r.id))
          : Promise.resolve({ data: [] }),
        groupParam
          ? (() => {
            const senderIds = [...new Set(orderedNew.map((m) => m.from_id))];
            return senderIds.length
              ? supabase.from('users').select('id, full_name, avatar').in('id', senderIds)
              : Promise.resolve({ data: [] });
          })()
          : Promise.resolve({ data: [] }),
      ]);
      const reactions = reactionRes.data || [];
      const senderMap = new Map((senderRes.data || []).map((u) => [u.id, u]));

      const updates = recent.map((r) => ({
        id: r.id,
        deleted: r.deleted,
        body: r.deleted ? '' : r.body,
        edited_at: r.edited_at ? chatTime(r.edited_at) : null,
        reactions: reactions.filter((x) => x.message_id === r.id).map((x) => ({ user_id: x.user_id, emoji: x.emoji })),
      }));

      let seenUpto = 0;
      if (groupParam) {
        const latestId = Math.max(0, recent[0]?.id || 0, ...orderedNew.map((m) => m.id));
        if (latestId) {
          soft(await supabase
            .from('chat_group_reads')
            .upsert({ group_id: groupParam, user_id: userId, last_read_id: latestId }, { onConflict: 'group_id,user_id' }), 'mark group read');
        }
      } else if (!isSelf) {
        soft(await supabase
          .from('chat_messages')
          .update({ read_at: new Date().toISOString() })
          .eq('from_id', other)
          .eq('to_id', userId)
          .eq('group_id', 0)
          .is('read_at', null), 'mark as read');
        seenUpto = (seenRows && seenRows[0]?.id) || 0;
      }

      const items = orderedNew.map((m) => {
        const sender = groupParam
          ? (m.from_id === userId
            ? { full_name: auth.user.full_name, avatar: auth.user.avatar || '' }
            : senderMap.get(m.from_id) || { full_name: 'Member', avatar: '' })
          : null;
        return chatEntry(m, fileMap.get(m.id) || [], sender);
      });
      return sendJson(res, 200, { items, updates, seen_upto: seenUpto });
    }

    if (pathname === '/api/chat/messages' && method === 'POST') {
      const data = await readJsonBody(req);
      const groupId = Number(data.group_id) || 0;
      const to = groupId ? 0 : Number(data.to);
      const isSelf = !groupId && to === userId;

      if (groupId) {
        if (!(await isGroupMember(groupId))) {
          return sendJson(res, 403, { error: 'You are no longer in this group.' });
        }
      } else if (isSelf) {
        // Notes to self is always available.
      } else if (!(await friendshipAllowed(to))) {
        return sendJson(res, 403, { error: 'You can only message accepted friends.' });
      }

      const oneMinAgo = new Date(Date.now() - 60 * 1000).toISOString();
      const [{ data: targetUser }, { count: minCount }] = await Promise.all([
        groupId || isSelf ? Promise.resolve({ data: null }) : supabase.from('users').select('id, email').eq('id', to).maybeSingle(),
        supabase
          .from('chat_messages')
          .select('id', { count: 'exact', head: true })
          .eq('from_id', userId)
          .gt('created_at', oneMinAgo),
      ]);
      if (!groupId && !isSelf) {
        if (!targetUser || targetUser.id === userId || targetUser.email === DEMO_EMAIL) {
          return sendJson(res, 400, { error: 'Choose another account to message.' });
        }
      }

      const text = String(data.body || '').trim().slice(0, CHAT_MAX_LENGTH);
      const attachment = cleanChatAttachment(data.attachment);
      let rawFiles = [];
      if (Array.isArray(data.files) && data.files.length) rawFiles = data.files;
      else if (data.file) rawFiles = [data.file];
      if (rawFiles.length > CHAT_MAX_FILES) {
        return sendJson(res, 400, { error: `You can attach up to ${CHAT_MAX_FILES} files at once.` });
      }
      const files = [];
      for (const raw of rawFiles) {
        const clean = cleanChatFile(raw);
        if (!clean) return sendJson(res, 400, { error: 'That file type or size is not allowed (max 1 MB).' });
        files.push(clean);
      }
      if (!text && !attachment && !files.length) {
        return sendJson(res, 400, { error: 'Write something or attach a record.' });
      }

      if ((minCount || 0) >= 30) {
        return sendJson(res, 429, { error: 'You are sending too fast. Wait a moment.' });
      }

      if (files.length) {
        const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const { data: recentOwn } = await supabase
          .from('chat_messages')
          .select('id')
          .eq('from_id', userId)
          .gt('created_at', tenMinAgo);
        const recentIds = (recentOwn || []).map((r) => r.id);
        const { count: fileCount } = recentIds.length
          ? await supabase
            .from('chat_message_files')
            .select('id', { count: 'exact', head: true })
            .in('message_id', recentIds)
          : { count: 0 };
        if ((fileCount || 0) + files.length > 10) {
          return sendJson(res, 429, { error: 'Too many files in a short time. Try again in a few minutes.' });
        }

        const { data: ownMsgs } = await supabase
          .from('chat_messages')
          .select('id, file_size')
          .eq('from_id', userId)
          .order('id', { ascending: false })
          .limit(2000);
        const ownIds = (ownMsgs || []).map((r) => r.id);
        let storedBytes = 0;
        const withFiles = new Set();
        for (let i = 0; i < ownIds.length; i += 100) {
          const { data: sizeRows } = await supabase
            .from('chat_message_files')
            .select('message_id, size')
            .in('message_id', ownIds.slice(i, i + 100));
          for (const row of sizeRows || []) {
            withFiles.add(row.message_id);
            storedBytes += num(row.size);
          }
        }
        for (const row of ownMsgs || []) {
          if (!withFiles.has(row.id)) storedBytes += num(row.file_size);
        }
        const incomingBytes = files.reduce((sum, f) => sum + f.size, 0);
        if (storedBytes + incomingBytes > 50000000) {
          return sendJson(res, 400, { error: 'File storage is full. Unsend some files first.' });
        }
      }

      let replyTo = null;
      if (Number(data.reply_to)) {
        let q = supabase.from('chat_messages').select('id').eq('id', Number(data.reply_to));
        q = groupId ? q.eq('group_id', groupId) : q.or(privateThreadFilter(to));
        const { data: quoted } = await q.maybeSingle();
        replyTo = quoted ? quoted.id : null;
      }

      const first = files[0] || null;
      const { data: inserted, error } = await supabase
        .from('chat_messages')
        .insert({
          from_id: userId,
          to_id: to,
          group_id: groupId,
          body: text,
          attachment,
          reply_to: replyTo,
          file_name: first ? first.name : '',
          file_type: first ? first.type : '',
          file_size: first ? first.size : 0,
          file_data: '',
        })
        .select('id')
        .single();

      if (error) throw error;
      if (files.length) {
        const { error: filesErr } = await supabase.from('chat_message_files').insert(
          files.map((f, i) => ({ message_id: inserted.id, name: f.name, type: f.type, size: f.size, data: f.data, sort: i }))
        );
        if (filesErr) {
          soft(await supabase.from('chat_messages').delete().eq('id', inserted.id), 'rollback message');
          throw filesErr;
        }
      }
      if (groupId) {
        soft(await supabase.from('chat_groups').update({ updated_at: new Date().toISOString() }).eq('id', groupId), 'touch group');
      }
      return sendJson(res, 201, { id: inserted.id });
    }

    const editMatch = method === 'PATCH' ? pathname.match(/^\/api\/chat\/messages\/(\d+)$/) : null;
    if (editMatch) {
      const id = Number(editMatch[1]);
      const data = await readJsonBody(req);
      const text = String(data.body || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Message cannot be empty.' });
      if (text.length > CHAT_MAX_LENGTH) {
        return sendJson(res, 400, { error: `Message cannot exceed ${CHAT_MAX_LENGTH} characters.` });
      }

      const { data: row, error: fetchErr } = await supabase
        .from('chat_messages')
        .select('id, from_id, to_id, group_id, body, deleted')
        .eq('id', id)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!row) return sendJson(res, 404, { error: 'Message not found.' });
      if (row.from_id !== userId) return sendJson(res, 403, { error: 'You can only edit your own messages.' });
      if (row.deleted) return sendJson(res, 400, { error: 'Removed messages cannot be edited.' });
      if (!(await canOpenMessage(row))) {
        return sendJson(res, 403, { error: row.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }

      if (row.body === text) {
        return sendJson(res, 200, { id: row.id, body: row.body, edited_at: null, unchanged: true });
      }

      const nowIso = new Date().toISOString();
      let editedAt = chatTime(nowIso);
      const { error: updErr } = await supabase
        .from('chat_messages')
        .update({ body: text, edited_at: nowIso })
        .eq('id', id)
        .eq('from_id', userId);

      if (updErr) {
        if (String(updErr.message || '').includes('edited_at')) {
          const { error: fallbackErr } = await supabase
            .from('chat_messages')
            .update({ body: text })
            .eq('id', id)
            .eq('from_id', userId);
          if (fallbackErr) throw fallbackErr;
          editedAt = null;
        } else {
          throw updErr;
        }
      }

      return sendJson(res, 200, { id, body: text, edited_at: editedAt });
    }

    if (pathname === '/api/chat/file' && method === 'GET') {
      const fileId = Number(searchParams.get('f'));
      if (fileId) {
        const { data: frow } = await supabase
          .from('chat_message_files')
          .select('message_id, name, type, data')
          .eq('id', fileId)
          .maybeSingle();
        if (!frow) return sendJson(res, 404, { error: 'File not found.' });
        const { data: msg } = await supabase
          .from('chat_messages')
          .select('id, from_id, to_id, group_id, deleted')
          .eq('id', frow.message_id)
          .maybeSingle();
        if (!msg || msg.deleted || !(await canOpenMessage(msg))) {
          return sendJson(res, 404, { error: 'File not found.' });
        }
        return sendChatFile(res, frow.name, frow.type, frow.data);
      }

      const id = Number(searchParams.get('id'));
      const { data: row } = await supabase
        .from('chat_messages')
        .select('id, from_id, to_id, group_id, deleted, file_name, file_type, file_data')
        .eq('id', id)
        .maybeSingle();

      if (!row || row.deleted || !row.file_name || !(await canOpenMessage(row))) {
        return sendJson(res, 404, { error: 'File not found.' });
      }
      if (!row.file_data) return sendJson(res, 404, { error: 'File not found.' });
      return sendChatFile(res, row.file_name, row.file_type, row.file_data);
    }

    if (pathname === '/api/chat/react' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const { data: message } = await supabase
        .from('chat_messages')
        .select('id, from_id, to_id, group_id, deleted')
        .eq('id', id)
        .maybeSingle();
      if (!message || message.deleted) return sendJson(res, 404, { error: 'Entry not found.' });
      if (!(await canOpenMessage(message))) {
        return sendJson(res, 403, { error: message.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }
      const emoji = cleanReaction(data.emoji);
      if (!emoji) return sendJson(res, 400, { error: 'Choose a valid emoji reaction.' });

      const { data: current } = await supabase
        .from('chat_reactions')
        .select('emoji')
        .eq('message_id', id)
        .eq('user_id', userId)
        .maybeSingle();

      if (current && current.emoji === emoji) {
        must(await supabase.from('chat_reactions').delete().eq('message_id', id).eq('user_id', userId));
      } else {
        must(await supabase.from('chat_reactions').upsert({ message_id: id, user_id: userId, emoji }, { onConflict: 'message_id,user_id' }));
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/chat/delete' && method === 'POST') {
      const data = await readJsonBody(req);
      const id = Number(data.id);
      const { data: message } = await supabase
        .from('chat_messages')
        .select('id, from_id, to_id, group_id')
        .eq('id', id)
        .maybeSingle();
      if (!message || !(await canOpenMessage(message))) {
        return sendJson(res, 403, { error: message?.group_id ? 'You are no longer in this group.' : 'You are no longer friends with this person.' });
      }

      const { data: done, error: doneErr } = await supabase
        .from('chat_messages')
        .update({ deleted: 1, body: '', attachment: '', file_name: '', file_type: '', file_size: 0, file_data: '' })
        .eq('id', id)
        .eq('from_id', userId)
        .select('id');

      if (doneErr) throw doneErr;
      if (!done || !done.length) return sendJson(res, 404, { error: 'Entry not found.' });
      soft(await supabase.from('chat_message_files').delete().eq('message_id', id), 'clear files');
      soft(await supabase.from('chat_reactions').delete().eq('message_id', id), 'clear reactions');
      return sendJson(res, 200, { ok: true });
    }
  }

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
        const { data: dup } = must(await supabase.from('users').select('id').eq('email', candidate).neq('id', userId).maybeSingle());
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
      const { data: userRow } = must(await supabase.from('users').select('password_hash').eq('id', userId).single());
      if (!verifyPassword(String(body.current_password || ''), userRow.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      must(await supabase
        .from('users')
        .update({ password_hash: hashPassword(String(body.new_password)) })
        .eq('id', userId));
    }

    const { data: updated, error } = await supabase
      .from('users')
      .update({
        full_name: fullName,
        email: nextEmail,
        avatar: nextAvatar,
        currency: rawCurrency,
        pay_frequency: payFrequency,
        savings_goal_pct: savingsGoalPct,
      })
      .eq('id', userId)
      .select('*')
      .single();

    if (error) throw error;
    return sendJson(res, 200, { user: safeUser(updated) });
  }

  if (pathname === '/api/auth/logout-others' && method === 'POST') {
    const { data: deleted } = must(await supabase
      .from('sessions')
      .delete()
      .eq('user_id', userId)
      .neq('token', auth.token)
      .select('token'));
    return sendJson(res, 200, { ok: true, revoked: (deleted || []).length });
  }

  if (pathname === '/api/account/reset-data' && method === 'POST') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 400, { error: 'Demo account data cannot be cleared.' });
    }
    const body = await readJsonBody(req);
    const { data: userRow } = must(await supabase.from('users').select('password_hash').eq('id', userId).single());
    if (!verifyPassword(String(body.password || ''), userRow.password_hash)) {
      return sendJson(res, 400, { error: 'Incorrect password.' });
    }
    must(await supabase.from('salary_records').delete().eq('user_id', userId));
    must(await supabase.from('expenses').delete().eq('user_id', userId));
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/account' && method === 'DELETE') {
    if (auth.user.email === DEMO_EMAIL) {
      return sendJson(res, 400, { error: 'Demo account cannot be deleted.' });
    }
    const body = await readJsonBody(req);
    const { data: userRow } = must(await supabase.from('users').select('password_hash').eq('id', userId).single());
    if (!verifyPassword(String(body.password || ''), userRow.password_hash)) {
      return sendJson(res, 400, { error: 'Incorrect password.' });
    }
    await deleteAccount(supabase, userId);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  // ---------------- Timer sessions (user id always comes from the cl_session cookie) ----------------
  if (pathname === '/api/timer/sessions' && method === 'GET') {
    const limit = Math.min(100, Math.max(1, Math.floor(num(searchParams.get('limit'), 20))));
    const offset = Math.max(0, Math.floor(num(searchParams.get('offset'), 0)));
    const tz = Math.max(-840, Math.min(840, Math.floor(num(searchParams.get('tzOffset'), 0))));
    const [items, running, stats] = await Promise.all([
      listTimerSessions(supabase, userId, { limit, offset }),
      getRunningTimerSession(supabase, userId),
      getTimerStats(supabase, userId, tz),
    ]);
    return sendJson(res, 200, { items, running, stats, serverNow: new Date().toISOString() });
  }

  if (pathname === '/api/timer/sessions' && method === 'POST') {
    const b = (await readJsonBody(req)) || {};
    const mode = b.mode === 'stopwatch' ? 'stopwatch' : b.mode === 'timer' ? 'timer' : null;
    if (!mode) return sendJson(res, 400, { error: 'Mode must be "timer" or "stopwatch".' });
    const plannedSeconds = Math.floor(num(b.plannedSeconds, 0));
    if (mode === 'timer' && (plannedSeconds < 1 || plannedSeconds > 24 * 3600)) {
      return sendJson(res, 400, { error: 'Timer length must be between 1 second and 24 hours.' });
    }
    const label = String(b.label ?? '').trim().slice(0, 120);
    const result = await startTimerSession(supabase, userId, { label, mode, plannedSeconds });
    if (result.conflict) return sendJson(res, 409, { error: 'You already have a session running.' });
    return sendJson(res, 201, { item: result.item, serverNow: new Date().toISOString() });
  }

  // Create an already-finished session (manual "+ Log session" or a copy).
  if (pathname === '/api/timer/sessions/manual' && method === 'POST') {
    const b = (await readJsonBody(req)) || {};
    const mode = b.mode === 'stopwatch' ? 'stopwatch' : 'timer';
    const durationSeconds = Math.floor(num(b.durationSeconds, 0));
    if (durationSeconds < 0 || durationSeconds > 24 * 3600) {
      return sendJson(res, 400, { error: 'Duration must be between 0 and 24 hours.' });
    }
    const plannedSeconds = Math.floor(num(b.plannedSeconds, durationSeconds));
    const label = String(b.label ?? '').trim().slice(0, 120);
    const laps = Array.isArray(b.laps) ? b.laps : [];
    const item = await createManualTimerSession(supabase, userId, {
      label, mode, durationSeconds, plannedSeconds, laps, startedAt: b.startedAt,
    });
    return sendJson(res, 201, { item, serverNow: new Date().toISOString() });
  }

  const timerMatch = pathname.match(/^\/api\/timer\/sessions\/([0-9a-f-]{36})(?:\/(pause|resume|complete|cancel))?$/i);
  if (timerMatch) {
    const [, id, action] = timerMatch;
    if (!action && method === 'PATCH') {
      const b = (await readJsonBody(req)) || {};
      const patch = {};
      if (b.label !== undefined) patch.label = String(b.label ?? '');
      if (b.durationSeconds !== undefined) {
        const duration = Math.floor(num(b.durationSeconds, -1));
        if (duration < 0 || duration > 24 * 3600) {
          return sendJson(res, 400, { error: 'Duration must be between 0 and 24 hours.' });
        }
        patch.actualDuration = duration;
      }
      if (b.laps !== undefined) {
        if (!Array.isArray(b.laps)) return sendJson(res, 400, { error: 'Laps must be a list of seconds.' });
        patch.laps = b.laps;
      }
      if (!Object.keys(patch).length) return sendJson(res, 400, { error: 'Nothing to update.' });
      const item = await updateTimerSession(supabase, userId, id, patch);
      if (!item) return sendJson(res, 404, { error: 'Timer session not found.' });
      return sendJson(res, 200, { item, serverNow: new Date().toISOString() });
    }
    if (!action && method === 'DELETE') {
      const ok = await deleteTimerSession(supabase, userId, id);
      if (!ok) return sendJson(res, 404, { error: 'Timer session not found.' });
      return sendJson(res, 200, { ok: true });
    }
    if (action && method === 'POST') {
      const body = action === 'complete' ? ((await readJsonBody(req).catch(() => ({}))) || {}) : {};
      const item = action === 'pause' ? await pauseTimerSession(supabase, userId, id)
        : action === 'resume' ? await resumeTimerSession(supabase, userId, id)
        : await finishTimerSession(supabase, userId, id, action === 'complete' ? 'completed' : 'cancelled', body.laps);
      if (!item) return sendJson(res, 404, { error: 'No running session with that id.' });
      return sendJson(res, 200, { item, serverNow: new Date().toISOString() });
    }
  }

  if (pathname === '/api/dashboard' && method === 'GET') {
    const month = searchParams.get('month') || getMonthKey();
    return sendJson(res, 200, await buildDashboardData(supabase, userId, month));
  }

  if (pathname === '/api/salaries' && method === 'GET') {
    const month = searchParams.get('month');
    const range = month && MONTH_RX.test(month) ? monthRange(month) : null;
    const rows = await fetchAll(() => {
      let query = supabase
        .from('salary_records')
        .select('*')
        .eq('user_id', userId)
        .order('pay_date', { ascending: false })
        .order('id', { ascending: false });
      if (range) query = query.gte('pay_date', range.start).lte('pay_date', range.end);
      return query;
    });
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/salaries' && method === 'POST') {
    const parsed = parseSalaryPayload(await readJsonBody(req));
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const { data: row, error } = await supabase
      .from('salary_records')
      .insert({ user_id: userId, ...parsed.data })
      .select('*')
      .single();
    if (error) throw error;
    return sendJson(res, 201, { item: row });
  }

  const salaryMatch = pathname.match(/^\/api\/salaries\/(\d+)$/);
  if (salaryMatch) {
    const id = Number(salaryMatch[1]);
    if (method === 'PUT') {
      const parsed = parseSalaryPayload(await readJsonBody(req));
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      const { data: row, error } = await supabase
        .from('salary_records')
        .update(parsed.data)
        .eq('id', id)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!row) return sendJson(res, 404, { error: 'Salary record not found.' });
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      const { data: deleted, error } = await supabase
        .from('salary_records')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
        .select('id');
      if (error) throw error;
      if (!deleted || !deleted.length) return sendJson(res, 404, { error: 'Salary record not found.' });
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/expenses' && method === 'GET') {
    const month = searchParams.get('month');
    const range = month && MONTH_RX.test(month) ? monthRange(month) : null;
    const rows = await fetchAll(() => {
      let query = supabase
        .from('expenses')
        .select('*')
        .eq('user_id', userId)
        .order('expense_date', { ascending: false })
        .order('id', { ascending: false });
      if (range) query = query.gte('expense_date', range.start).lte('expense_date', range.end);
      return query;
    });
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const parsed = parseExpensePayload(await readJsonBody(req));
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const { data: row, error } = await supabase
      .from('expenses')
      .insert({ user_id: userId, ...parsed.data })
      .select('*')
      .single();
    if (error) throw error;
    return sendJson(res, 201, { item: row });
  }

  const expMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (expMatch) {
    const id = Number(expMatch[1]);
    if (method === 'PUT') {
      const parsed = parseExpensePayload(await readJsonBody(req));
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      const { data: row, error } = await supabase
        .from('expenses')
        .update(parsed.data)
        .eq('id', id)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();
      if (error) throw error;
      if (!row) return sendJson(res, 404, { error: 'Expense record not found.' });
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      const { data: deleted, error } = await supabase
        .from('expenses')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
        .select('id');
      if (error) throw error;
      if (!deleted || !deleted.length) return sendJson(res, 404, { error: 'Expense record not found.' });
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/export/xlsx' && method === 'GET') {
    // A failed read stops here instead of producing an empty spreadsheet.
    const [salaries, expenses] = await Promise.all([
      fetchAll(() => supabase.from('salary_records').select('*').eq('user_id', userId).order('pay_date', { ascending: false }).order('id', { ascending: false })),
      fetchAll(() => supabase.from('expenses').select('*').eq('user_id', userId).order('expense_date', { ascending: false }).order('id', { ascending: false })),
    ]);

    const buffer = generateFinancialWorkbook({ user: auth.user, salaries, expenses });
    const filename = `ClearLedger_${localDateKey()}.xlsx`;
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    });
    res.end(buffer);
    return;
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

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

export default requestHandler;
