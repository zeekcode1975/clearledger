import { createClient } from '@supabase/supabase-js';
import { hashPassword } from './auth.js';

const DEFAULT_AVATARS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];

let supabaseClient = null;

export function getSupabase() {
  if (supabaseClient) return supabaseClient;

  // Keep only the project address (https://xxxx.supabase.co): anything after it,
  // such as /rest/v1/ or a trailing slash, makes Supabase answer "Invalid path specified in request URL".
  let url = String(process.env.SUPABASE_URL || '').trim().replace(/^['"]|['"]$/g, '');
  try {
    url = new URL(url).origin;
  } catch {
    url = '';
  }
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
