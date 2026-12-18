import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { hashPassword } from './auth.js';

// Load the project-root `.env` (Node 20.12+), regardless of the current working
// directory. Missing file is fine — hosts/CI can provide real environment variables.
const ENV_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
try {
  process.loadEnvFile?.(ENV_FILE);
} catch (err) {
  if (err?.code !== 'ENOENT') console.warn('[ClearLedger] Could not load .env:', err.message);
}

const DEFAULT_AVATARS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];

let supabaseClient = null;

export function getSupabase() {
  if (supabaseClient) return supabaseClient;

  const url = "https://lnrzkahoexsfkizjiwyb.supabase.co";
  const key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxucnprYWhvZXhzZmtpemppd3liIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NjM5MjE2OCwiZXhwIjoyMTExOTY4MTY4fQ.WhxO0AtzM6Qxs_GxmkNBd7f64bV0_GqwOw6iLlnkauE";

  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill it in.');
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
  return `${yyyy}-${mm}-${dd}`;
}

function monthNameOffset(monthsOffset) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + monthsOffset, 1);
  return d.toLocaleString('en-US', { month: 'long' });
}

export async function ensureDemoAccount(supabase = getSupabase()) {
  const { data: existing, error: selectErr } = await supabase
    .from('users')
    .select('id')
    .eq('email', 'demo@clearledger.app')
    .maybeSingle();

  if (selectErr) throw selectErr;
  if (existing) return existing.id;

  const hash = hashPassword('Demo1234!');
  const { data: created, error: insertErr } = await supabase
    .from('users')
    .insert({
      full_name: 'Alex Rivera',
      email: 'demo@clearledger.app',
      password_hash: hash,
      avatar: 'mochi',
      currency: 'PHP',
      pay_frequency: 'Semi-Monthly',
      savings_goal_pct: 25,
    })
    .select('id')
    .single();

  if (insertErr) throw insertErr;
  await seedSampleDataForUser(supabase, created.id);
  return created.id;
}

export async function seedSampleDataForUser(supabase, userId) {
  const salaries = [];
  const expenses = [];

  for (let m = -5; m <= 0; m++) {
    const monthName = monthNameOffset(m);
    const basicHalf = 32500;
    const allowHalf = 3500;
    const ot1 = m % 2 === 0 ? 2400 : 1200;
    const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;

    const g1 = basicHalf + allowHalf + ot1;
    const d1 = 4150 + 1850 + 250;
    salaries.push({
      user_id: userId,
      pay_date: formatDateOffset(m, 15),
      period_label: `${monthName} 1-15`,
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
      period_label: `${monthName} 16-30`,
      pay_frequency: 'Semi-Monthly',
      employer: 'Apex Meridian Solutions',
      basic_pay: basicHalf,
      allowances: allowHalf,
      overtime_pay: 900,
      bonuses: bonus2,
      other_income: 0,
      tax_deduction: 4150,
      statutory_deduction: 1850,
      loan_deduction: 2500,
      other_deduction: 0,
      gross_pay: g2,
      total_deductions: d2,
      net_pay: g2 - d2,
      notes: bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll',
    });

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

    for (const [expense_date, category, description, merchant, amount, payment_method, is_recurring, notes] of rows) {
      expenses.push({
        user_id: userId,
        expense_date,
        category,
        description,
        merchant,
        amount,
        payment_method,
        is_recurring,
        notes,
      });
    }
  }

  const { error: salErr } = await supabase.from('salary_records').insert(salaries);
  if (salErr) throw salErr;

  const { error: expErr } = await supabase.from('expenses').insert(expenses);
  if (expErr) throw expErr;
}

export { DEFAULT_AVATARS };

// ============================================================================
// Timer sessions
// ============================================================================
const TIMER_TABLE = 'timer_sessions';

export function timerElapsedSeconds(row, now = Date.now()) {
  const banked = Number(row.actual_duration_seconds) || 0;
  if (row.status !== 'running' || !row.resumed_at) return banked;
  return banked + Math.max(0, Math.floor((now - Date.parse(row.resumed_at)) / 1000));
}

function cappedSeconds(row, now) {
  const elapsed = timerElapsedSeconds(row, now);
  return row.mode === 'timer' && row.planned_duration_seconds
    ? Math.min(elapsed, row.planned_duration_seconds)
    : elapsed;
}

// Laps are stopwatch splits, stored as an array of whole seconds.
function normalizeLaps(value) {
  if (value == null) return [];
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((n) => Math.floor(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 24 * 3600)
    .slice(0, 200);
}

function withLaps(row) {
  if (!row) return row;
  return { ...row, laps: normalizeLaps(row.laps) };
}

// Older deployments may not have the `laps` column yet. Updates without laps
// still work; trying to save actual laps fails loudly instead of dropping them.
async function runWithLapsFallback(run, payload) {
  let result = await run(payload);
  if (result.error && Object.prototype.hasOwnProperty.call(payload, 'laps')
      && /laps/i.test(String(result.error.message || ''))) {
    if (Array.isArray(payload.laps) && payload.laps.length > 0) {
      throw new Error('Saving laps needs the timer_laps.sql migration. Run it in Supabase, then try again.');
    }
    const { laps, ...rest } = payload;
    result = await run(rest);
  }
  if (result.error) throw result.error;
  return result.data;
}

export async function getRunningTimerSession(supabase, userId) {
  const { data, error } = await supabase
    .from(TIMER_TABLE).select('*')
    .eq('user_id', userId).eq('status', 'running')
    .order('started_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return withLaps(data);
}

export async function listTimerSessions(supabase, userId, { limit = 20, offset = 0 } = {}) {
  const { data, error } = await supabase
    .from(TIMER_TABLE).select('*')
    .eq('user_id', userId).neq('status', 'running')
    .order('started_at', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  return (data || []).map(withLaps);
}

export async function startTimerSession(supabase, userId, { label, mode, plannedSeconds }) {
  // The Postgres partial unique index may be missing on an older deployment, so
  // enforce one running session per user in application code as well.
  const running = await getRunningTimerSession(supabase, userId);
  if (running) return { conflict: true };

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from(TIMER_TABLE)
    .insert({
      user_id: userId,
      label: label || 'Focus session',
      mode,
      planned_duration_seconds: mode === 'timer' ? plannedSeconds : null,
      actual_duration_seconds: 0,
      started_at: now,
      resumed_at: now,
      status: 'running',
    })
    .select('*').single();
  if (error && error.code === '23505') return { conflict: true };
  if (error) throw error;
  return { item: withLaps(data) };
}

async function updateRunning(supabase, userId, id, changes) {
  const data = await runWithLapsFallback(
    (payload) => supabase
      .from(TIMER_TABLE).update(payload)
      .eq('id', id).eq('user_id', userId).eq('status', 'running')
      .select('*').maybeSingle(),
    changes,
  );
  return withLaps(data);
}

async function findRunning(supabase, userId, id) {
  const { data, error } = await supabase
    .from(TIMER_TABLE).select('*')
    .eq('id', id).eq('user_id', userId).eq('status', 'running')
    .maybeSingle();
  if (error) throw error;
  return withLaps(data);
}

export async function pauseTimerSession(supabase, userId, id) {
  const row = await findRunning(supabase, userId, id);
  if (!row) return null;
  if (!row.resumed_at) return row;
  return updateRunning(supabase, userId, id, { actual_duration_seconds: cappedSeconds(row, Date.now()), resumed_at: null });
}

export async function resumeTimerSession(supabase, userId, id) {
  const row = await findRunning(supabase, userId, id);
  if (!row) return null;
  if (row.resumed_at) return row;
  return updateRunning(supabase, userId, id, { resumed_at: new Date().toISOString() });
}

export async function finishTimerSession(supabase, userId, id, status, laps = undefined) {
  const row = await findRunning(supabase, userId, id);
  if (!row) return null;
  const now = Date.now();
  const changes = {
    status,
    actual_duration_seconds: cappedSeconds(row, now),
    resumed_at: null,
    ended_at: new Date(now).toISOString(),
  };
  if (Array.isArray(laps) && laps.length) changes.laps = normalizeLaps(laps);
  return updateRunning(supabase, userId, id, changes);
}

export async function deleteTimerSession(supabase, userId, id) {
  const { data, error } = await supabase
    .from(TIMER_TABLE).delete()
    .eq('id', id).eq('user_id', userId)
    .select('id');
  if (error) throw error;
  return Boolean(data && data.length);
}

// Edit a finished session (duration / label / laps). Running sessions are edited
// through pause/resume/finish instead, so the status guard stays here.
export async function updateTimerSession(supabase, userId, id, { label, actualDuration, laps } = {}) {
  const changes = {};
  if (label !== undefined) changes.label = String(label).trim().slice(0, 120) || 'Focus session';
  if (actualDuration !== undefined) changes.actual_duration_seconds = Math.max(0, Math.floor(actualDuration));
  if (laps !== undefined) changes.laps = normalizeLaps(laps);
  if (!Object.keys(changes).length) return null;

  const data = await runWithLapsFallback(
    (payload) => supabase
      .from(TIMER_TABLE).update(payload)
      .eq('id', id).eq('user_id', userId).neq('status', 'running')
      .select('*').maybeSingle(),
    changes,
  );
  return withLaps(data);
}

// Create an already-finished session (manual log, or a copy of a past session).
export async function createManualTimerSession(supabase, userId, {
  label, mode = 'timer', durationSeconds = 0, plannedSeconds = null, laps = [], startedAt = null,
} = {}) {
  const duration = Math.max(0, Math.floor(durationSeconds));
  const now = Date.now();
  const start = startedAt && !Number.isNaN(Date.parse(startedAt))
    ? new Date(startedAt).toISOString()
    : new Date(now - duration * 1000).toISOString();
  const payload = {
    user_id: userId,
    label: String(label || '').trim().slice(0, 120) || 'Focus session',
    mode: mode === 'stopwatch' ? 'stopwatch' : 'timer',
    planned_duration_seconds: mode === 'timer' ? (plannedSeconds || duration || null) : null,
    actual_duration_seconds: duration,
    started_at: start,
    resumed_at: null,
    ended_at: new Date(now).toISOString(),
    status: 'completed',
  };
  const cleanLaps = normalizeLaps(laps);
  if (cleanLaps.length) payload.laps = cleanLaps;

  const data = await runWithLapsFallback(
    (body) => supabase.from(TIMER_TABLE).insert(body).select('*').single(),
    payload,
  );
  return withLaps(data);
}

export async function getTimerStats(supabase, userId, tzOffsetMinutes = 0, now = Date.now()) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from(TIMER_TABLE).select('actual_duration_seconds, ended_at, started_at')
      .eq('user_id', userId).eq('status', 'completed')
      .order('id', { ascending: true })
      .range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const shift = tzOffsetMinutes * 60000;
  const local = new Date(now - shift);
  local.setUTCHours(0, 0, 0, 0);
  const todayStart = local.getTime() + shift;
  const weekStart = todayStart - ((local.getUTCDay() + 6) % 7) * 86400000;
  return rows.reduce((s, r) => {
    const end = Date.parse(r.ended_at || r.started_at);
    const secs = Number(r.actual_duration_seconds) || 0;
    if (end >= todayStart) s.todaySeconds += secs;
    if (end >= weekStart) s.weekSeconds += secs;
    s.count += 1;
    s.longestSeconds = Math.max(s.longestSeconds, secs);
    return s;
  }, { todaySeconds: 0, weekSeconds: 0, count: 0, longestSeconds: 0 });
}
