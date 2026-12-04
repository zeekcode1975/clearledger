import { createClient } from '@supabase/supabase-js';
import { hashPassword } from './auth.js';

const DEFAULT_AVATARS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];

let supabaseClient = null;

export function getSupabase() {
  if (supabaseClient) return supabaseClient;

  const url = String(process.env.SUPABASE_URL || '').trim();
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();

  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY in environment variables.');
  }

  supabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return supabaseClient;
}

export async function initDatabase() {
  const supabase = getSupabase();
  await ensureDemoAccount(supabase);
  return supabase;
}

function formatDateOffset(monthsOffset, day) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + monthsOffset, 1);
  const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(safeDay).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`; }  function monthNameOffset(monthsOffset) { const now = new Date(); const d = new Date(now.getFullYear(), now.getMonth() + monthsOffset, 1); return d.toLocaleString('en-US', { month: 'long' }); }  export async function ensureDemoAccount(supabase = getSupabase()) { const { data: existing, error: selectErr } = await supabase .from('users') .select('id') .eq('email', 'demo@clearledger.app') .maybeSingle();  if (selectErr) throw selectErr; if (existing) return existing.id;  const hash = hashPassword('Demo1234!'); const { data: created, error: insertErr } = await supabase .from('users') .insert({ full_name: 'Alex Rivera', email: 'demo@clearledger.app', password_hash: hash, avatar: 'mochi', currency: 'PHP', pay_frequency: 'Semi-Monthly', savings_goal_pct: 25, }) .select('id') .single();  if (insertErr) throw insertErr; await seedSampleDataForUser(supabase, created.id); return created.id; }  export async function seedSampleDataForUser(supabase, userId) { const salaries = []; const expenses = [];  for (let m = -5; m <= 0; m++) { const monthName = monthNameOffset(m); const basicHalf = 32500; const allowHalf = 3500; const ot1 = m \% 2 === 0 ? 2400 : 1200; const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;  const g1 = basicHalf + allowHalf + ot1; const d1 = 4150 + 1850 + 250; salaries.push({ user_id: userId, pay_date: formatDateOffset(m, 15), period_label: `${monthName} 1-15`,
      pay_frequency: 'Semi-Monthly',
      employer: 'Apex Meridian Solutions',
      basic_pay: basicHalf,
      allowances: allowHalf,
      overtime_pay: ot1,
      bonuses: 0,
      other_income: 0,
      tax_deduction: 4150,
      statutory_deduction: 1850,
      loan_deduction: 0,
      other_deduction: 250,
      gross_pay: g1,
      total_deductions: d1,
      net_pay: g1 - d1,
      notes: 'Regular 15th payroll cutoff',
    });

    const g2 = basicHalf + allowHalf + 900 + bonus2;
    const d2 = 4150 + 1850 + 2500;
    salaries.push({
      user_id: userId,
      pay_date: formatDateOffset(m, 28),
      period_label: `${monthName} 16-30`, pay_frequency: 'Semi-Monthly', employer: 'Apex Meridian Solutions', basic_pay: basicHalf, allowances: allowHalf, overtime_pay: 900, bonuses: bonus2, other_income: 0, tax_deduction: 4150, statutory_deduction: 1850, loan_deduction: 2500, other_deduction: 0, gross_pay: g2, total_deductions: d2, net_pay: g2 - d2, notes: bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll', });  const elecVar = 3100 + ((m + 6) \% 3) * 320; const grocVar = 4400 + ((m + 6) \% 4) * 350; const rows = [ [formatDateOffset(m, 2), 'Housing & Rent', 'Monthly Apartment Rent', 'Horizon Residences', 15000, 'Bank Transfer', 1, 'Due every 2nd of the month'], [formatDateOffset(m, 6), 'Utilities & Internet', 'Electricity & Fiber Internet', 'Meralco / Converge', elecVar + 1699, 'E-Wallet', 1, 'Combined utility billing'], [formatDateOffset(m, 9), 'Groceries & Dining', 'Bi-weekly Supermarket Run', 'Landers Superstore', grocVar, 'Credit Card', 0, 'Household pantry & groceries'], [formatDateOffset(m, 14), 'Transportation', 'Fuel & Toll RFID Reload', 'Shell / Autosweep', 3850, 'Debit Card', 0, 'Commute & errands'], [formatDateOffset(m, 18), 'Healthcare & Insurance', 'HMO & Term Life Policy', 'Sun Life / Maxicare', 3200, 'Bank Transfer', 1, 'Monthly protection plan'], [formatDateOffset(m, 21), 'Groceries & Dining', 'Mid-month Groceries & Dining', 'S&R / Local Bistro', 4850 + (m === 0 ? 1100 : 0), 'Credit Card', 0, ''], [formatDateOffset(m, 24), 'Subscriptions & Tech', 'Cloud Storage & Streaming', 'Microsoft / Spotify / iCloud', 1950, 'Credit Card', 1, 'Recurring digital subscriptions'], [formatDateOffset(m, 26), 'Lifestyle & Misc', 'Personal Care & Coffee', 'Various', 2650 + ((m + 5) \% 2) * 800, 'E-Wallet', 0, ''], ];  for (const [expense_date, category, description, merchant, amount, payment_method, is_recurring, notes] of rows) { expenses.push({ user_id: userId, expense_date, category, description, merchant, amount, payment_method, is_recurring, notes, }); } }  const { error: salErr } = await supabase.from('salary_records').insert(salaries); if (salErr) throw salErr;  const { error: expErr } = await supabase.from('expenses').insert(expenses); if (expErr) throw expErr; }  export { DEFAULT_AVATARS }; ```  ### 2. `ClearLedger/src/auth.js`  ```javascript import crypto from 'node:crypto';  const SESSION_COOKIE_NAME = 'cl_session'; const SESSION_TTL_DAYS = 14; const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;  export function hashPassword(password) { const salt = crypto.randomBytes(16).toString('hex'); const derived = crypto.scryptSync(password, salt, 64).toString('hex'); return `${salt}:${derived}`; }  export function verifyPassword(password, storedHash) { if (!storedHash \vert{}\vert{} !storedHash.includes(':')) return false; const [salt, keyHex] = storedHash.split(':'); if (!salt \vert{}\vert{} !keyHex) return false; try { const keyBuf = Buffer.from(keyHex, 'hex'); const derivedBuf = crypto.scryptSync(password, salt, 64); if (keyBuf.length !== derivedBuf.length) return false; return crypto.timingSafeEqual(keyBuf, derivedBuf); } catch { return false; } }  export async function createSession(supabase, userId) { const token = crypto.randomBytes(32).toString('hex'); const expires = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString(); const { error } = await supabase .from('sessions') .insert({ token, user_id: userId, expires_at: expires }); if (error) throw error; return { token, expires }; }  export async function deleteSession(supabase, token) { if (!token) return; await supabase.from('sessions').delete().eq('token', token); }  export async function cleanupExpiredSessions(supabase) { await supabase.from('sessions').delete().lt('expires_at', new Date().toISOString()); }  export function parseCookies(req) { const header = req.headers.cookie \vert{}\vert{} ''; const cookies = {}; for (const part of header.split(';')) { const idx = part.indexOf('='); if (idx === -1) continue; const key = part.slice(0, idx).trim(); if (!key) continue; let val = part.slice(idx + 1).trim(); try { val = decodeURIComponent(val); } catch { // Keep raw value if cookie contains malformed percent-encoding } cookies[key] = val; } return cookies; }  export async function getAuthenticatedUser(supabase, req) { const token = parseCookies(req)[SESSION_COOKIE_NAME]; if (!token) return null;  const { data: sessionRow, error: sessErr } = await supabase .from('sessions') .select('token, user_id, expires_at') .eq('token', token) .maybeSingle();  if (sessErr \vert{}\vert{} !sessionRow) return null;  if (new Date(sessionRow.expires_at).getTime() < Date.now()) { await deleteSession(supabase, token); return null; }  const { data: userRow, error: userErr } = await supabase .from('users') .select('id, full_name, email, avatar, google_id, currency, pay_frequency, savings_goal_pct, created_at') .eq('id', sessionRow.user_id) .maybeSingle();  if (userErr \vert{}\vert{} !userRow) return null;  return { token, user: { id: userRow.id, full_name: userRow.full_name, email: userRow.email, avatar: userRow.avatar \vert{}\vert{} 'mochi', google_linked: Boolean(userRow.google_id), currency: userRow.currency, pay_frequency: userRow.pay_frequency, savings_goal_pct: userRow.savings_goal_pct, created_at: userRow.created_at, }, }; }  export function buildSessionCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS) { return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`; } ```  ### 3. `ClearLedger/src/server.js`  ```javascript import http from 'node:http'; import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { initDatabase, seedSampleDataForUser } from './db.js'; import { hashPassword, verifyPassword, createSession, deleteSession, cleanupExpiredSessions, parseCookies, getAuthenticatedUser, buildSessionCookie, buildClearSessionCookie, } from './auth.js'; import { generateFinancialWorkbook } from './xlsx.js';  const __dirname = path.dirname(fileURLToPath(import.meta.url)); const PUBLIC_DIR = path.join(__dirname, '..', 'public'); const PORT = Number(process.env.PORT) \vert{}\vert{} 3850; const HOST = process.env.HOST \vert{}\vert{} '127.0.0.1';  const ALLOWED_CURRENCIES = new Set(['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY']); const MONTH_RX = /^\d{4}-\d{2}$/; const ISO_DATE_RX = /^\d{4}-\d{2}-\d{2}$/;  const MIME_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', };  const AVATAR_IDS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri']; const ALLOWED_AVATARS = new Set(AVATAR_IDS); const DEMO_EMAIL = 'demo@clearledger.app'; const OAUTH_STATE_COOKIE = 'cl_oauth_state';  let dbPromise = null; function getDb() { if (!dbPromise) { dbPromise = (async () => { const client = await initDatabase(); await cleanupExpiredSessions(client); return client; })(); } return dbPromise; }  function sendJson(res, status, data, extraHeaders = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders, }); res.end(JSON.stringify(data)); }  function readJsonBody(req) { return new Promise((resolve, reject) => { let raw = ''; let size = 0; req.on('data', (chunk) => { size += chunk.length; if (size > 2 * 1024 * 1024) { const err = new Error('Payload too large'); err.status = 413; reject(err); req.destroy(); return; } raw += chunk.toString('utf8'); }); req.on('end', () => { if (!raw.trim()) return resolve({}); try { resolve(JSON.parse(raw)); } catch { const err = new Error('Invalid JSON body'); err.status = 400; reject(err); } }); req.on('error', reject); }); }  function num(val, fallback = 0) { const n = Number(val); return Number.isFinite(n) ? n : fallback; }  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }  function localDateKey(date = new Date()) { const y = date.getFullYear(); const m = String(date.getMonth() + 1).padStart(2, '0'); const d = String(date.getDate()).padStart(2, '0'); return `${y}-${m}-${d}`;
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
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`; return { start, end }; }  function pickRandomAvatar() { return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]; }  function getGoogleConfig() { const clientId = String(process.env.GOOGLE_CLIENT_ID \vert{}\vert{} '').trim(); const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET \vert{}\vert{} '').trim(); return { clientId, clientSecret, enabled: Boolean(clientId && clientSecret) }; }  function sendRedirect(res, location, extraHeaders = {}) { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders }); res.end(); }  function getRequestOrigin(req, urlObj) { const proto = String(req.headers['x-forwarded-proto'] \vert{}\vert{} urlObj.protocol.replace(':', '') \vert{}\vert{} 'http').split(',')[0].trim(); const host = String(req.headers['x-forwarded-host'] \vert{}\vert{} req.headers.host \vert{}\vert{} urlObj.host \vert{}\vert{} `127.0.0.1:${PORT}`).split(',')[0].trim();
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
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`); if (!resolved.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; } fs.readFile(resolved, (err, content) => { if (err) { if (err.code === 'ENOENT') { fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => { if (err2) { res.writeHead(404); res.end('Not Found'); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); }); return; } res.writeHead(500); res.end('Internal Server Error'); return; } const ext = path.extname(resolved).toLowerCase(); res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] \vert{}\vert{} 'application/octet-stream' }); res.end(content); }); }  const CHAT_MAX_LENGTH = 1000; const CHAT_FILE_MAX_BYTES = 1000000; const CHAT_REACTIONS = ['✓', '★', '❗', '❤️', '😂', '👍']; const CHAT_FILE_TYPES = new Set([ 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ]);  function cleanChatAttachment(a) { if (!a \vert{}\vert{} typeof a !== 'object') return ''; const kind = a.kind === 'salary' ? 'salary' : a.kind === 'expense' ? 'expense' : null; if (!kind) return ''; const text = (v) => String(v ?? '').slice(0, 80); return JSON.stringify({ kind, title: text(a.title), date: text(a.date), amount: text(a.amount) }); }  function cleanChatFile(f) { if (!f \vert{}\vert{} typeof f !== 'object') return null; const type = String(f.type \vert{}\vert{} ''); const data = String(f.data \vert{}\vert{} ''); if (!CHAT_FILE_TYPES.has(type) \vert{}\vert{} !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null; const size = Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0); if (size <= 0 \vert{}\vert{} size > CHAT_FILE_MAX_BYTES) return null; const name = String(f.name \vert{}\vert{} 'file').replace(/[\\/:*?"<>\vert{}\r\n]/g, '_').slice(0, 80) \vert{}\vert{} 'file'; return { name, type, size, data }; }  function chatEntry(r) { const base = { id: r.id, from_id: r.from_id, to_id: r.to_id, created_at: r.created_at }; if (r.deleted) return { ...base, reply_to: null, deleted: 1, body: '', attachment: '', file: null }; return { ...base, reply_to: r.reply_to \vert{}\vert{} null, deleted: 0, body: r.body, attachment: r.attachment, file: r.file_name ? { name: r.file_name, type: r.file_type, size: r.file_size, url: `/api/chat/file?id=${r.id}` } : null,
  };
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
    const redirectUri = `${origin}/api/auth/google/callback`; const params = new URLSearchParams({ client_id: g.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account', }); const secureFlag = origin.startsWith('https://') ? '; Secure' : ''; const stateCookie = `${OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureFlag
