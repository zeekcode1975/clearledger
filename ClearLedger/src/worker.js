// ClearLedger — Cloudflare Worker backend (D1 database).
// Replaces src/server.js + src/db.js + src/auth.js when hosted on Cloudflare.
// The frontend in /public is unchanged: it still calls the same /api/... routes.

import { generateFinancialWorkbook } from './xlsx-worker.js';

// ---------------------------------------------------------------------------
// D1 adapter: keeps the familiar db.prepare(sql).get/all/run(...params) shape
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Auth (Web Crypto — scrypt/node:crypto are not available on Workers)
// ---------------------------------------------------------------------------
const SESSION_COOKIE_NAME = 'cl_session';
const SESSION_TTL_DAYS = 14;
// 100,000 is the maximum Cloudflare allows for PBKDF2. If sign-up or sign-in ever
// fails with "Worker exceeded CPU time limit" (error 1102) on the free plan,
// lower this number (e.g. 50000). Existing passwords keep working because the
// iteration count is stored inside each saved hash.
const PBKDF2_ITERATIONS = 100000;
const encoder = new TextEncoder();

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
  const expected = fromHex(parts[3]);
  const actual = await pbkdf2(password, fromHex(parts[2]), iterations);
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= expected[i] ^ actual[i];
  return diff === 0;
}

async function createSession(db, userId) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  return { token, expires };
}

async function deleteSession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

async function cleanupExpiredSessions(db) {
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}

function parseCookies(req) {
  const header = req.headers.get('cookie') || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    let val = part.slice(idx + 1).trim();
    try {
      val = decodeURIComponent(val);
    } catch {
      /* keep raw value */
    }
    cookies[key] = val;
  }
  return cookies;
}

async function getAuthenticatedUser(db, req) {
  const token = parseCookies(req)[SESSION_COOKIE_NAME];
  if (!token) return null;

  const row = await db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.currency, u.pay_frequency, u.savings_goal_pct, u.created_at, s.expires_at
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

  return {
    token,
    user: {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      currency: row.currency,
      pay_frequency: row.pay_frequency,
      savings_goal_pct: row.savings_goal_pct,
      created_at: row.created_at,
    },
  };
}

function buildSessionCookie(token, secure, maxAgeSeconds = SESSION_TTL_DAYS * 24 * 60 * 60) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

function buildClearSessionCookie(secure) {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
function sendJson(_res, status, data, extraHeaders = {}) {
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

// ---------------------------------------------------------------------------
// Sample data (D1 allows only 50 queries per request on the free plan, so each
// table is filled with ONE multi-row INSERT instead of many single inserts)
// ---------------------------------------------------------------------------
function sqlLit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function insertMany(db, table, cols, rows, verb = 'INSERT') {
  if (!rows.length) return;
  const values = rows.map((r) => `(${r.map(sqlLit).join(', ')})`).join(',\n');
  await db.prepare(`${verb} INTO ${table} (${cols.join(', ')}) VALUES\n${values}`).run();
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
  return d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

async function ensureDemoAccount(db) {
  const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get('demo@clearledger.app');
  if (existing) return existing.id;

  const hash = await hashPassword('Demo1234!');
  const res = await db
    .prepare(
      `INSERT INTO users (full_name, email, password_hash, currency, pay_frequency, savings_goal_pct)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run('Alex Rivera', 'demo@clearledger.app', hash, 'PHP', 'Semi-Monthly', 25);

  const userId = Number(res.lastInsertRowid);
  await seedSampleDataForUser(db, userId);
  return userId;
}

async function seedSampleDataForUser(db, userId) {
  // Default monthly budgets
  const defaultBudgets = [
    ['Housing & Rent', 16000],
    ['Utilities & Internet', 5500],
    ['Groceries & Dining', 11000],
    ['Transportation', 4500],
    ['Healthcare & Insurance', 3500],
    ['Debt & Loan Payments', 12000],
    ['Subscriptions & Tech', 2500],
    ['Lifestyle & Misc', 4500],
  ];
  await insertMany(
    db,
    'budgets',
    ['user_id', 'category', 'monthly_limit'],
    defaultBudgets.map(([cat, limit]) => [userId, cat, limit]),
    'INSERT OR REPLACE'
  );

  // 6 months of Semi-Monthly Salary Records
  const salaryCols = [
    'user_id', 'pay_date', 'period_label', 'pay_frequency', 'employer',
    'basic_pay', 'allowances', 'overtime_pay', 'bonuses', 'other_income',
    'tax_deduction', 'statutory_deduction', 'loan_deduction', 'other_deduction',
    'gross_pay', 'total_deductions', 'net_pay', 'notes',
  ];
  const salaryRows = [];
  for (let m = -5; m <= 0; m++) {
    const label = monthNameOffset(m);
    const basicHalf = 32500;
    const allowHalf = 3500;
    const ot1 = m % 2 === 0 ? 2400 : 1200;
    const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;

    const g1 = basicHalf + allowHalf + ot1;
    const d1 = 4150 + 1850 + 0 + 250;
    salaryRows.push([
      userId, formatDateOffset(m, 15), `${label} (1st–15th)`, 'Semi-Monthly', 'Apex Meridian Solutions',
      basicHalf, allowHalf, ot1, 0, 0,
      4150, 1850, 0, 250,
      g1, d1, g1 - d1, 'Regular 15th payroll cutoff',
    ]);

    const g2 = basicHalf + allowHalf + 900 + bonus2;
    const d2 = 4150 + 1850 + 2500 + 0;
    salaryRows.push([
      userId, formatDateOffset(m, 28), `${label} (16th–End)`, 'Semi-Monthly', 'Apex Meridian Solutions',
      basicHalf, allowHalf, 900, bonus2, 0,
      4150, 1850, 2500, 0,
      g2, d2, g2 - d2, bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll',
    ]);
  }
  await insertMany(db, 'salary_records', salaryCols, salaryRows);

  // 6 months of Expenses
  const expenseRows = [];
  for (let m = -5; m <= 0; m++) {
    const elecVar = 3100 + ((m + 6) % 3) * 320;
    const grocVar = 4400 + ((m + 6) % 4) * 350;
    const rows = [
      [formatDateOffset(m, 2), 'Housing & Rent', 'Monthly Apartment Rent', 'Horizon Residences', 15000, 'Bank Transfer', 1, 'Due every 2nd of the month'],
      [formatDateOffset(m, 6), 'Utilities & Internet', 'Electricity & Fiber Internet', 'Meralco / Converge', elecVar + 1699, 'E-Wallet', 1, 'Combined utility billing'],
      [formatDateOffset(m, 9), 'Groceries & Dining', 'Bi-weekly Supermarket Run', 'Landers Superstore', grocVar, 'Credit Card', 0, 'Household pantry & fresh produce'],
      [formatDateOffset(m, 14), 'Transportation', 'Fuel & Toll RFID Reload', 'Shell / Autosweep', 3850, 'Debit Card', 0, 'Commute & weekend errands'],
      [formatDateOffset(m, 18), 'Healthcare & Insurance', 'HMO & Term Life Policy', 'Sun Life / Maxicare', 3200, 'Bank Transfer', 1, 'Monthly protection plan'],
      [formatDateOffset(m, 21), 'Groceries & Dining', 'Mid-month Groceries & Team Lunch', 'S&R / Local Bistro', 4850 + (m === 0 ? 1100 : 0), 'Credit Card', 0, ''],
      [formatDateOffset(m, 24), 'Subscriptions & Tech', 'Cloud Storage, Productivity & Streaming', 'Microsoft / Spotify / iCloud', 1950, 'Credit Card', 1, 'Recurring digital subscriptions'],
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

  // Loans (Borrowed & Lent) — inserted together, then read back for their ids
  await insertMany(
    db,
    'loans',
    [
      'user_id', 'direction', 'title', 'counterparty', 'principal', 'interest_rate', 'interest_type',
      'term_months', 'start_date', 'due_date', 'penalty_rate', 'penalty_type', 'status', 'notes',
    ],
    [
      [userId, 'Borrowed', 'Multi-Purpose Co-op Loan', 'Meridian Credit Cooperative', 120000, 1.0, 'Diminishing', 18,
        formatDateOffset(-5, 1), formatDateOffset(13, 1), 2.0, 'Percent', 'Active',
        '1% monthly diminishing interest; 2% late penalty on missed installment'],
      [userId, 'Borrowed', 'Home Office Equipment Financing', 'BPI Personal Finance', 48000, 1.25, 'Flat Monthly', 12,
        formatDateOffset(-4, 10), formatDateOffset(8, 10), 500, 'Flat', 'Overdue',
        'Laptop & workstation upgrade — installment due on the 10th'],
      [userId, 'Lent', 'Emergency Bridge Loan (Marco)', 'Marco Santos', 30000, 0.5, 'Simple', 6,
        formatDateOffset(-2, 5), formatDateOffset(4, 5), 1.5, 'Percent', 'Active',
        'Personal receivable; agreed monthly repayment of ₱5,150'],
    ]
  );
  const idRows = await db.prepare('SELECT id FROM loans WHERE user_id = ? ORDER BY id DESC LIMIT 3').all(userId);
  const [l1, l2, l3] = idRows.map((r) => r.id).reverse();

  // Loan Payments
  const paymentRows = [];
  for (let m = -4; m <= 0; m++) {
    paymentRows.push([userId, l1, formatDateOffset(m, 5), 7450, 6450, 1000, 0, `COOP-2026-${String(m + 10).padStart(2, '0')}`, 'On-time monthly amortization']);
  }
  for (let m = -3; m <= -1; m++) {
    paymentRows.push([userId, l2, formatDateOffset(m, 12), 4600, 4000, 600, 0, `BPI-EQ-${String(m + 8).padStart(2, '0')}`, 'Monthly equipment installment']);
  }
  paymentRows.push([userId, l3, formatDateOffset(-1, 6), 5150, 5000, 150, 0, 'GCASH-8821', '1st repayment received']);
  paymentRows.push([userId, l3, formatDateOffset(0, 6), 5150, 5000, 150, 0, 'GCASH-9142', '2nd repayment received']);
  await insertMany(
    db,
    'loan_payments',
    ['user_id', 'loan_id', 'payment_date', 'amount', 'principal_part', 'interest_part', 'penalty_part', 'reference', 'notes'],
    paymentRows
  );

  // Contributions
  const contribRows = [];
  for (let m = -5; m <= 0; m++) {
    contribRows.push([userId, formatDateOffset(m, 28), 'Statutory / Govt', 'SSS + PhilHealth + Pag-IBIG', 3700, 4150, 44400, 'Monthly', 'Paid', 'Mandatory monthly statutory remittances']);
    contribRows.push([userId, formatDateOffset(m, 16), 'Savings & Share Capital', 'Co-op Share Capital & MP2', 5000, 0, 60000, 'Monthly', 'Paid', 'Dividend-earning voluntary contribution']);
    contribRows.push([userId, formatDateOffset(m, 28), 'Emergency Fund', 'High-Yield Emergency Reserve', 4500, 0, 150000, 'Monthly', m === 0 ? 'Pending' : 'Paid', 'Target 6 months of core expenses']);
  }
  await insertMany(
    db,
    'contributions',
    ['user_id', 'contribution_date', 'category', 'fund_name', 'amount', 'employer_share', 'target_goal', 'frequency', 'status', 'notes'],
    contribRows
  );

  // Penalties & Interest Ledger
  await insertMany(
    db,
    'penalties_interest',
    ['user_id', 'entry_date', 'entry_type', 'source_type', 'loan_id', 'title', 'amount', 'status', 'due_date', 'notes'],
    [
      [userId, formatDateOffset(0, 12), 'Penalty', 'Loan', l2, 'Late Installment Fee — Equipment Financing', 500, 'Unpaid', formatDateOffset(0, 25), 'Triggered after 2-day grace period'],
      [userId, formatDateOffset(0, 10), 'Interest', 'Loan', l2, 'Monthly Interest Charge — Equipment Financing', 600, 'Unpaid', formatDateOffset(0, 25), '1.25% flat monthly interest'],
      [userId, formatDateOffset(0, 5), 'Interest', 'Loan', l1, 'Monthly Interest — Co-op Loan', 1000, 'Paid', formatDateOffset(0, 5), 'Settled with regular installment'],
      [userId, formatDateOffset(-1, 22), 'Late Fee', 'Credit Card', null, 'Credit Card Minimum Delay Charge', 850, 'Waived', formatDateOffset(-1, 28), 'Fee reversal approved via bank support'],
      [userId, formatDateOffset(-2, 18), 'Interest', 'Utility/Bill', null, 'Water Utility Past-Due Surcharge', 145, 'Paid', formatDateOffset(-2, 20), 'Settled immediately'],
    ]
  );
}


// ---------------------------------------------------------------------------
// Business logic (ported from server.js)
// ---------------------------------------------------------------------------
function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Compute loan interest, amortization estimate, paid amounts, unpaid penalties, and remaining balance.
 */
async function enrichLoans(db, userId) {
  const loans = await db
    .prepare('SELECT * FROM loans WHERE user_id = ? ORDER BY CASE status WHEN \'Overdue\' THEN 1 WHEN \'Active\' THEN 2 ELSE 3 END, due_date ASC')
    .all(userId);

  const payments = await db
    .prepare('SELECT * FROM loan_payments WHERE user_id = ? ORDER BY payment_date DESC, id DESC')
    .all(userId);

  const penalties = await db
    .prepare('SELECT * FROM penalties_interest WHERE user_id = ? AND loan_id IS NOT NULL')
    .all(userId);

  const paymentsByLoan = new Map();
  for (const p of payments) {
    if (!paymentsByLoan.has(p.loan_id)) paymentsByLoan.set(p.loan_id, []);
    paymentsByLoan.get(p.loan_id).push(p);
  }

  const penaltiesByLoan = new Map();
  for (const pen of penalties) {
    if (!penaltiesByLoan.has(pen.loan_id)) penaltiesByLoan.set(pen.loan_id, []);
    penaltiesByLoan.get(pen.loan_id).push(pen);
  }

  return loans.map((l) => {
    const lPayments = paymentsByLoan.get(l.id) || [];
    const lPenalties = penaltiesByLoan.get(l.id) || [];

    const principal = num(l.principal);
    const rate = num(l.interest_rate) / 100; // monthly rate %
    const term = Math.max(1, Math.round(num(l.term_months, 1)));

    let estimatedInterest = 0;
    let monthlyInstallment = 0;

    if (l.interest_type === 'Diminishing') {
      if (rate > 0) {
        monthlyInstallment = (principal * rate * Math.pow(1 + rate, term)) / (Math.pow(1 + rate, term) - 1);
        estimatedInterest = monthlyInstallment * term - principal;
      } else {
        monthlyInstallment = principal / term;
        estimatedInterest = 0;
      }
    } else if (l.interest_type === 'Compound') {
      const total = principal * Math.pow(1 + rate, term);
      estimatedInterest = total - principal;
      monthlyInstallment = total / term;
    } else {
      // Simple or Flat Monthly
      estimatedInterest = principal * rate * term;
      monthlyInstallment = (principal + estimatedInterest) / term;
    }

    const totalPaid = lPayments.reduce((s, p) => s + num(p.amount), 0);
    const principalPaid = lPayments.reduce((s, p) => s + num(p.principal_part), 0);
    const interestPaid = lPayments.reduce((s, p) => s + num(p.interest_part), 0);
    const penaltyPaid = lPayments.reduce((s, p) => s + num(p.penalty_part), 0);

    const unpaidPenalties = lPenalties
      .filter((x) => x.status === 'Unpaid' && (x.entry_type === 'Penalty' || x.entry_type === 'Late Fee'))
      .reduce((s, x) => s + num(x.amount), 0);

    const totalContract = principal + estimatedInterest + unpaidPenalties;
    const remainingBalance = Math.max(0, round2(totalContract - totalPaid));
    const progressPct = totalContract > 0 ? Math.min(100, round2((totalPaid / totalContract) * 100)) : 100;

    return {
      ...l,
      estimated_interest: round2(estimatedInterest),
      monthly_installment: round2(monthlyInstallment),
      total_contract: round2(totalContract),
      total_paid: round2(totalPaid),
      principal_paid: round2(principalPaid),
      interest_paid: round2(interestPaid),
      penalty_paid: round2(penaltyPaid),
      unpaid_penalties: round2(unpaidPenalties),
      remaining_balance: l.status === 'Paid' ? 0 : remainingBalance,
      progress_pct: l.status === 'Paid' ? 100 : progressPct,
      payments: lPayments,
    };
  });
}

function getMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

async function buildDashboardData(db, userId, selectedMonth) {
  const month = /^\d{4}-\d{2}$/.test(selectedMonth || '') ? selectedMonth : getMonthKey();

  // Monthly salary
  const monthSalaries = await db
    .prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC")
    .all(userId, month);

  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  // Monthly expenses
  const monthExpenses = await db
    .prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC")
    .all(userId, month);
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  // Expense by category
  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  // Budgets
  const budgets = await db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
  const budgetStatus = budgets.map((b) => {
    const spent = expenseByCategoryMap.get(b.category) || 0;
    const pct = b.monthly_limit > 0 ? round2((spent / b.monthly_limit) * 100) : 0;
    return {
      ...b,
      spent,
      remaining: round2(b.monthly_limit - spent),
      pct,
    };
  });

  // Monthly contributions
  const monthContribs = await db
    .prepare("SELECT * FROM contributions WHERE user_id = ? AND substr(contribution_date, 1, 7) = ? ORDER BY contribution_date DESC")
    .all(userId, month);
  const monthContribPersonal = round2(monthContribs.reduce((s, c) => s + num(c.amount), 0));
  const monthContribEmployer = round2(monthContribs.reduce((s, c) => s + num(c.employer_share), 0));

  // Cumulative contributions by fund
  const allContribs = await db.prepare('SELECT * FROM contributions WHERE user_id = ?').all(userId);
  const fundMap = new Map();
  for (const c of allContribs) {
    const key = `${c.category}||${c.fund_name}`;
    const cur = fundMap.get(key) || {
      category: c.category,
      fund_name: c.fund_name,
      personal_total: 0,
      employer_total: 0,
      combined_total: 0,
      target_goal: num(c.target_goal),
    };
    if (c.status === 'Paid') {
      cur.personal_total = round2(cur.personal_total + num(c.amount));
      cur.employer_total = round2(cur.employer_total + num(c.employer_share));
      cur.combined_total = round2(cur.personal_total + cur.employer_total);
    }
    if (num(c.target_goal) > cur.target_goal) cur.target_goal = num(c.target_goal);
    fundMap.set(key, cur);
  }
  const contributionFunds = Array.from(fundMap.values());

  // Loans summary
  const enrichedLoans = await enrichLoans(db, userId);
  const totalBorrowedBalance = round2(
    enrichedLoans.filter((l) => l.direction === 'Borrowed' && l.status !== 'Paid').reduce((s, l) => s + num(l.remaining_balance), 0)
  );
  const totalLentBalance = round2(
    enrichedLoans.filter((l) => l.direction === 'Lent' && l.status !== 'Paid').reduce((s, l) => s + num(l.remaining_balance), 0)
  );
  const overdueLoansCount = enrichedLoans.filter((l) => l.status === 'Overdue').length;

  // Penalties & Interest summary
  const allPI = await db.prepare('SELECT * FROM penalties_interest WHERE user_id = ? ORDER BY entry_date DESC').all(userId);
  const unpaidPenaltiesTotal = round2(
    allPI.filter((p) => p.status === 'Unpaid').reduce((s, p) => s + num(p.amount), 0)
  );
  const totalPenaltiesYtd = round2(
    allPI.filter((p) => p.status !== 'Waived' && (p.entry_type === 'Penalty' || p.entry_type === 'Late Fee')).reduce((s, p) => s + num(p.amount), 0)
  );
  const totalInterestYtd = round2(
    allPI.filter((p) => p.status !== 'Waived' && p.entry_type === 'Interest').reduce((s, p) => s + num(p.amount), 0)
  );

  // 6-month trend ending at selectedMonth (3 grouped queries, not 18)
  const [selY, selM] = month.split('-').map(Number);
  const trendKeys = [];
  for (let i = -5; i <= 0; i++) {
    const d = new Date(selY, selM - 1 + i, 1);
    trendKeys.push({ key: getMonthKey(d), label: d.toLocaleString('en-US', { month: 'short' }) });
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
  const contribByMonth = await sumByMonth('contributions', 'contribution_date', 'amount');
  const trend = trendKeys.map(({ key, label }) => {
    const inc = incomeByMonth.get(key) || 0;
    const exp = expenseByMonth.get(key) || 0;
    const con = contribByMonth.get(key) || 0;
    return {
      month: key,
      label,
      income: round2(inc),
      expenses: round2(exp),
      contributions: round2(con),
      net: round2(inc - exp - con),
    };
  });

  const netCashflow = round2(monthNetPay - monthExpensesTotal - monthContribPersonal);
  const savingsRate = monthNetPay > 0 ? round2(((monthContribPersonal + Math.max(0, netCashflow)) / monthNetPay) * 100) : 0;

  // Recent activity feed
  const recentActivity = [
    ...monthSalaries.slice(0, 4).map((s) => ({
      date: s.pay_date,
      type: 'Salary',
      title: `${s.period_label} — ${s.employer || 'Payroll'}`,
      amount: num(s.net_pay),
      direction: 'in',
    })),
    ...monthExpenses.slice(0, 6).map((e) => ({
      date: e.expense_date,
      type: 'Expense',
      title: `${e.description} (${e.category})`,
      amount: num(e.amount),
      direction: 'out',
    })),
    ...monthContribs.slice(0, 4).map((c) => ({
      date: c.contribution_date,
      type: 'Contribution',
      title: `${c.fund_name} (${c.status})`,
      amount: num(c.amount),
      direction: 'contrib',
    })),
    ...allPI.slice(0, 4).map((p) => ({
      date: p.entry_date,
      type: p.entry_type,
      title: `${p.title} (${p.status})`,
      amount: num(p.amount),
      direction: 'alert',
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
      month_contributions: monthContribPersonal,
      month_employer_contributions: monthContribEmployer,
      net_cashflow: netCashflow,
      savings_rate: savingsRate,
      total_borrowed_balance: totalBorrowedBalance,
      total_lent_balance: totalLentBalance,
      overdue_loans_count: overdueLoansCount,
      unpaid_penalties_total: unpaidPenaltiesTotal,
      total_penalties_ytd: totalPenaltiesYtd,
      total_interest_ytd: totalInterestYtd,
    },
    expense_by_category: Array.from(expenseByCategoryMap.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
    budgets: budgetStatus,
    contribution_funds: contributionFunds,
    loans: enrichedLoans,
    trend,
    recent_activity: recentActivity,
  };
}

async function handleApi(req, res, urlObj, db) {
  const { pathname, searchParams } = urlObj;
  const method = req.method;
  const secure = urlObj.protocol === 'https:';

  // Public Auth Routes
  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(db, req);
    return sendJson(res, 200, { authenticated: Boolean(auth), user: auth ? auth.user : null });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const currency = String(body.currency || 'PHP').trim().toUpperCase();
    const includeSample = Boolean(body.include_sample);

    if (!fullName || fullName.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    }

    const exists = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const hash = await hashPassword(password);
    const result = await db
      .prepare('INSERT INTO users (full_name, email, password_hash, currency) VALUES (?, ?, ?, ?)')
      .run(fullName, email, hash, currency);

    const userId = Number(result.lastInsertRowid);
    if (includeSample) {
      await seedSampleDataForUser(db, userId);
    }

    const session = await createSession(db, userId);
    const user = await db
      .prepare('SELECT id, full_name, email, currency, pay_frequency, savings_goal_pct, created_at FROM users WHERE id = ?')
      .get(userId);

    return sendJson(res, 201, { user }, { 'Set-Cookie': buildSessionCookie(session.token, secure) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    await cleanupExpiredSessions(db);
    const userRow = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !await verifyPassword(password, userRow.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const session = await createSession(db, userRow.id);
    return sendJson(
      res,
      200,
      {
        user: {
          id: userRow.id,
          full_name: userRow.full_name,
          email: userRow.email,
          currency: userRow.currency,
          pay_frequency: userRow.pay_frequency,
          savings_goal_pct: userRow.savings_goal_pct,
          created_at: userRow.created_at,
        },
      },
      { 'Set-Cookie': buildSessionCookie(session.token, secure) }
    );
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    await ensureDemoAccount(db);
    const demoUser = await db.prepare('SELECT * FROM users WHERE email = ?').get('demo@clearledger.app');
    if (!demoUser) {
      return sendJson(res, 500, { error: 'Demo account unavailable.' });
    }
    const session = await createSession(db, demoUser.id);
    return sendJson(
      res,
      200,
      {
        user: {
          id: demoUser.id,
          full_name: demoUser.full_name,
          email: demoUser.email,
          currency: demoUser.currency,
          pay_frequency: demoUser.pay_frequency,
          savings_goal_pct: demoUser.savings_goal_pct,
          created_at: demoUser.created_at,
        },
      },
      { 'Set-Cookie': buildSessionCookie(session.token, secure) }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const auth = await getAuthenticatedUser(db, req);
    if (auth) await deleteSession(db, auth.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie(secure) });
  }

  // All routes below require authentication
  const auth = await getAuthenticatedUser(db, req);
  if (!auth) {
    return sendJson(res, 401, { error: 'Authentication required.' });
  }
  const userId = auth.user.id;

  // Profile / Settings
  if (pathname === '/api/profile' && method === 'PUT') {
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || auth.user.full_name).trim();
    const currency = String(body.currency || auth.user.currency).trim().toUpperCase();
    const payFrequency = String(body.pay_frequency || auth.user.pay_frequency).trim();
    const savingsGoalPct = Math.max(0, Math.min(90, num(body.savings_goal_pct, auth.user.savings_goal_pct)));

    await db.prepare(
      'UPDATE users SET full_name = ?, currency = ?, pay_frequency = ?, savings_goal_pct = ? WHERE id = ?'
    ).run(fullName, currency, payFrequency, savingsGoalPct, userId);

    if (body.new_password) {
      if (String(body.new_password).length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
      }
      const userRow = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
      if (!await verifyPassword(String(body.current_password || ''), userRow.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(String(body.new_password)), userId);
    }

    const updated = await db
      .prepare('SELECT id, full_name, email, currency, pay_frequency, savings_goal_pct, created_at FROM users WHERE id = ?')
      .get(userId);
    return sendJson(res, 200, { user: updated });
  }

  if (pathname === '/api/profile/seed-sample' && method === 'POST') {
    await seedSampleDataForUser(db, userId);
    return sendJson(res, 200, { ok: true });
  }

  // Dashboard Summary
  if (pathname === '/api/dashboard' && method === 'GET') {
    const month = searchParams.get('month') || getMonthKey();
    return sendJson(res, 200, await buildDashboardData(db, userId, month));
  }

  // ==================== SALARY & PAYROLL ====================
  if (pathname === '/api/salaries' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && /^\d{4}-\d{2}$/.test(month)
      ? await db.prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC").all(userId, month)
      : await db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/salaries' && method === 'POST') {
    const b = await readJsonBody(req);
    const basic = num(b.basic_pay);
    const allowances = num(b.allowances);
    const ot = num(b.overtime_pay);
    const bonuses = num(b.bonuses);
    const otherInc = num(b.other_income);
    const tax = num(b.tax_deduction);
    const stat = num(b.statutory_deduction);
    const loanDed = num(b.loan_deduction);
    const otherDed = num(b.other_deduction);
    const gross = round2(basic + allowances + ot + bonuses + otherInc);
    const totalDed = round2(tax + stat + loanDed + otherDed);
    const net = round2(gross - totalDed);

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
        userId,
        String(b.pay_date || new Date().toISOString().slice(0, 10)),
        String(b.period_label || 'Regular Cutoff').trim(),
        String(b.pay_frequency || 'Semi-Monthly').trim(),
        String(b.employer || '').trim(),
        basic, allowances, ot, bonuses, otherInc,
        tax, stat, loanDed, otherDed,
        gross, totalDed, net,
        String(b.notes || '').trim()
      );
    const row = await db.prepare('SELECT * FROM salary_records WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const salaryMatch = pathname.match(/^\/api\/salaries\/(\d+)$/);
  if (salaryMatch) {
    const id = Number(salaryMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      const basic = num(b.basic_pay);
      const allowances = num(b.allowances);
      const ot = num(b.overtime_pay);
      const bonuses = num(b.bonuses);
      const otherInc = num(b.other_income);
      const tax = num(b.tax_deduction);
      const stat = num(b.statutory_deduction);
      const loanDed = num(b.loan_deduction);
      const otherDed = num(b.other_deduction);
      const gross = round2(basic + allowances + ot + bonuses + otherInc);
      const totalDed = round2(tax + stat + loanDed + otherDed);
      const net = round2(gross - totalDed);

      await db.prepare(
        `UPDATE salary_records SET
          pay_date=?, period_label=?, pay_frequency=?, employer=?,
          basic_pay=?, allowances=?, overtime_pay=?, bonuses=?, other_income=?,
          tax_deduction=?, statutory_deduction=?, loan_deduction=?, other_deduction=?,
          gross_pay=?, total_deductions=?, net_pay=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.pay_date), String(b.period_label || '').trim(), String(b.pay_frequency || 'Semi-Monthly'),
        String(b.employer || '').trim(),
        basic, allowances, ot, bonuses, otherInc,
        tax, stat, loanDed, otherDed,
        gross, totalDed, net, String(b.notes || '').trim(),
        id, userId
      );
      const row = await db.prepare('SELECT * FROM salary_records WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM salary_records WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== EXPENSES & BUDGETS ====================
  if (pathname === '/api/expenses' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && /^\d{4}-\d{2}$/.test(month)
      ? await db.prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC").all(userId, month)
      : await db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);
    const budgets = await db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
    return sendJson(res, 200, { items: rows, budgets });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const b = await readJsonBody(req);
    const amount = num(b.amount);
    if (amount <= 0) return sendJson(res, 400, { error: 'Amount must be greater than zero.' });
    const resInsert = await db
      .prepare(
        `INSERT INTO expenses (user_id, expense_date, category, description, merchant, amount, payment_method, is_recurring, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        String(b.expense_date || new Date().toISOString().slice(0, 10)),
        String(b.category || 'Lifestyle & Misc').trim(),
        String(b.description || 'Expense').trim(),
        String(b.merchant || '').trim(),
        round2(amount),
        String(b.payment_method || 'Debit Card').trim(),
        b.is_recurring ? 1 : 0,
        String(b.notes || '').trim()
      );
    const row = await db.prepare('SELECT * FROM expenses WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const expMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (expMatch) {
    const id = Number(expMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      await db.prepare(
        `UPDATE expenses SET expense_date=?, category=?, description=?, merchant=?, amount=?, payment_method=?, is_recurring=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.expense_date), String(b.category), String(b.description), String(b.merchant || ''),
        round2(num(b.amount)), String(b.payment_method || 'Debit Card'), b.is_recurring ? 1 : 0,
        String(b.notes || ''), id, userId
      );
      const row = await db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/budgets' && method === 'PUT') {
    const b = await readJsonBody(req);
    const category = String(b.category || '').trim();
    const limit = Math.max(0, round2(num(b.monthly_limit)));
    if (!category) return sendJson(res, 400, { error: 'Category is required.' });
    await db.prepare(
      'INSERT INTO budgets (user_id, category, monthly_limit) VALUES (?, ?, ?) ON CONFLICT(user_id, category) DO UPDATE SET monthly_limit = excluded.monthly_limit'
    ).run(userId, category, limit);
    const budgets = await db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
    return sendJson(res, 200, { budgets });
  }

  // ==================== LOANS & PAYMENTS ====================
  if (pathname === '/api/loans' && method === 'GET') {
    return sendJson(res, 200, { items: await enrichLoans(db, userId) });
  }

  if (pathname === '/api/loans' && method === 'POST') {
    const b = await readJsonBody(req);
    const principal = num(b.principal);
    if (principal <= 0) return sendJson(res, 400, { error: 'Principal must be greater than zero.' });
    const resInsert = await db
      .prepare(
        `INSERT INTO loans (
          user_id, direction, title, counterparty, principal, interest_rate, interest_type,
          term_months, start_date, due_date, penalty_rate, penalty_type, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        String(b.direction || 'Borrowed'),
        String(b.title || 'Personal Loan').trim(),
        String(b.counterparty || 'Lender').trim(),
        round2(principal),
        num(b.interest_rate),
        String(b.interest_type || 'Simple'),
        Math.max(1, Math.round(num(b.term_months, 12))),
        String(b.start_date || new Date().toISOString().slice(0, 10)),
        String(b.due_date || new Date().toISOString().slice(0, 10)),
        num(b.penalty_rate, 2),
        String(b.penalty_type || 'Percent'),
        String(b.status || 'Active'),
        String(b.notes || '').trim()
      );
    const loans = await enrichLoans(db, userId);
    const item = loans.find((x) => x.id === Number(resInsert.lastInsertRowid));
    return sendJson(res, 201, { item });
  }

  const loanMatch = pathname.match(/^\/api\/loans\/(\d+)$/);
  if (loanMatch) {
    const id = Number(loanMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      await db.prepare(
        `UPDATE loans SET direction=?, title=?, counterparty=?, principal=?, interest_rate=?, interest_type=?,
          term_months=?, start_date=?, due_date=?, penalty_rate=?, penalty_type=?, status=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.direction || 'Borrowed'), String(b.title), String(b.counterparty),
        round2(num(b.principal)), num(b.interest_rate), String(b.interest_type || 'Simple'),
        Math.max(1, Math.round(num(b.term_months, 12))),
        String(b.start_date), String(b.due_date), num(b.penalty_rate),
        String(b.penalty_type || 'Percent'), String(b.status || 'Active'),
        String(b.notes || ''), id, userId
      );
      const item = (await enrichLoans(db, userId)).find((x) => x.id === id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM loans WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  const loanPayMatch = pathname.match(/^\/api\/loans\/(\d+)\/payments$/);
  if (loanPayMatch && method === 'POST') {
    const loanId = Number(loanPayMatch[1]);
    const loan = await db.prepare('SELECT * FROM loans WHERE id = ? AND user_id = ?').get(loanId, userId);
    if (!loan) return sendJson(res, 404, { error: 'Loan not found.' });

    const b = await readJsonBody(req);
    const principalPart = round2(num(b.principal_part));
    const interestPart = round2(num(b.interest_part));
    const penaltyPart = round2(num(b.penalty_part));
    const computedAmount = round2(principalPart + interestPart + penaltyPart);
    const amount = computedAmount > 0 ? computedAmount : round2(num(b.amount));
    if (amount <= 0) return sendJson(res, 400, { error: 'Payment amount must be greater than zero.' });

    await db.prepare(
      `INSERT INTO loan_payments (user_id, loan_id, payment_date, amount, principal_part, interest_part, penalty_part, reference, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId, loanId,
      String(b.payment_date || new Date().toISOString().slice(0, 10)),
      amount,
      computedAmount > 0 ? principalPart : amount,
      interestPart,
      penaltyPart,
      String(b.reference || '').trim(),
      String(b.notes || '').trim()
    );

    // Auto-mark loan Paid if remaining balance reaches 0
    const updatedLoan = (await enrichLoans(db, userId)).find((x) => x.id === loanId);
    if (updatedLoan && updatedLoan.remaining_balance <= 0.01 && updatedLoan.status !== 'Paid') {
      await db.prepare("UPDATE loans SET status = 'Paid' WHERE id = ? AND user_id = ?").run(loanId, userId);
    }

    return sendJson(res, 201, { item: (await enrichLoans(db, userId)).find((x) => x.id === loanId) });
  }

  const loanPenaltyMatch = pathname.match(/^\/api\/loans\/(\d+)\/apply-penalty$/);
  if (loanPenaltyMatch && method === 'POST') {
    const loanId = Number(loanPenaltyMatch[1]);
    const loan = (await enrichLoans(db, userId)).find((x) => x.id === loanId);
    if (!loan) return sendJson(res, 404, { error: 'Loan not found.' });

    const b = await readJsonBody(req);
    const defaultPenalty =
      loan.penalty_type === 'Flat'
        ? num(loan.penalty_rate)
        : round2((loan.monthly_installment * num(loan.penalty_rate)) / 100);
    const amount = round2(num(b.amount, defaultPenalty));
    const today = new Date().toISOString().slice(0, 10);

    await db.prepare(
      `INSERT INTO penalties_interest (user_id, entry_date, entry_type, source_type, loan_id, title, amount, status, due_date, notes)
       VALUES (?, ?, 'Penalty', 'Loan', ?, ?, ?, 'Unpaid', ?, ?)`
    ).run(
      userId,
      today,
      loanId,
      String(b.title || `Late Penalty — ${loan.title}`),
      amount,
      String(b.due_date || today),
      String(b.notes || `Applied (${loan.penalty_rate}${loan.penalty_type === 'Percent' ? '%' : ' flat'})`)
    );
    await db.prepare("UPDATE loans SET status = 'Overdue' WHERE id = ? AND user_id = ?").run(loanId, userId);
    return sendJson(res, 201, { item: (await enrichLoans(db, userId)).find((x) => x.id === loanId) });
  }

  // ==================== CONTRIBUTIONS ====================
  if (pathname === '/api/contributions' && method === 'GET') {
    const rows = await db
      .prepare('SELECT * FROM contributions WHERE user_id = ? ORDER BY contribution_date DESC, id DESC')
      .all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/contributions' && method === 'POST') {
    const b = await readJsonBody(req);
    const amount = num(b.amount);
    if (amount <= 0) return sendJson(res, 400, { error: 'Contribution amount must be greater than zero.' });
    const resInsert = await db
      .prepare(
        `INSERT INTO contributions (user_id, contribution_date, category, fund_name, amount, employer_share, target_goal, frequency, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        String(b.contribution_date || new Date().toISOString().slice(0, 10)),
        String(b.category || 'Savings & Share Capital').trim(),
        String(b.fund_name || 'Personal Contribution').trim(),
        round2(amount),
        round2(num(b.employer_share)),
        round2(num(b.target_goal)),
        String(b.frequency || 'Monthly').trim(),
        String(b.status || 'Paid').trim(),
        String(b.notes || '').trim()
      );
    const row = await db.prepare('SELECT * FROM contributions WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const contribMatch = pathname.match(/^\/api\/contributions\/(\d+)$/);
  if (contribMatch) {
    const id = Number(contribMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      await db.prepare(
        `UPDATE contributions SET contribution_date=?, category=?, fund_name=?, amount=?, employer_share=?, target_goal=?, frequency=?, status=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.contribution_date), String(b.category), String(b.fund_name),
        round2(num(b.amount)), round2(num(b.employer_share)), round2(num(b.target_goal)),
        String(b.frequency || 'Monthly'), String(b.status || 'Paid'), String(b.notes || ''),
        id, userId
      );
      const row = await db.prepare('SELECT * FROM contributions WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM contributions WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== PENALTIES & INTEREST ====================
  if (pathname === '/api/penalties' && method === 'GET') {
    const rows = await db
      .prepare(
        `SELECT p.*, l.title AS loan_title
         FROM penalties_interest p
         LEFT JOIN loans l ON l.id = p.loan_id
         WHERE p.user_id = ?
         ORDER BY CASE p.status WHEN 'Unpaid' THEN 1 WHEN 'Paid' THEN 2 ELSE 3 END, p.entry_date DESC, p.id DESC`
      )
      .all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/penalties' && method === 'POST') {
    const b = await readJsonBody(req);
    const amount = num(b.amount);
    if (amount <= 0) return sendJson(res, 400, { error: 'Amount must be greater than zero.' });
    const loanId = b.loan_id ? Number(b.loan_id) : null;
    const resInsert = await db
      .prepare(
        `INSERT INTO penalties_interest (user_id, entry_date, entry_type, source_type, loan_id, title, amount, status, due_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        String(b.entry_date || new Date().toISOString().slice(0, 10)),
        String(b.entry_type || 'Penalty'),
        String(b.source_type || 'Loan'),
        loanId,
        String(b.title || 'Penalty / Interest Entry').trim(),
        round2(amount),
        String(b.status || 'Unpaid'),
        String(b.due_date || ''),
        String(b.notes || '').trim()
      );
    const row = await db.prepare('SELECT * FROM penalties_interest WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const penMatch = pathname.match(/^\/api\/penalties\/(\d+)$/);
  if (penMatch) {
    const id = Number(penMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      const loanId = b.loan_id ? Number(b.loan_id) : null;
      await db.prepare(
        `UPDATE penalties_interest SET entry_date=?, entry_type=?, source_type=?, loan_id=?, title=?, amount=?, status=?, due_date=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.entry_date), String(b.entry_type), String(b.source_type), loanId,
        String(b.title), round2(num(b.amount)), String(b.status),
        String(b.due_date || ''), String(b.notes || ''), id, userId
      );
      const row = await db.prepare('SELECT * FROM penalties_interest WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM penalties_interest WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== EXPORTS (EXCEL .XLSX & CSV) ====================
  if (pathname === '/api/export/xlsx' && method === 'GET') {
    const salaries = await db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC').all(userId);
    const expenses = await db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC').all(userId);
    const loans = await enrichLoans(db, userId);
    const contributions = await db.prepare('SELECT * FROM contributions WHERE user_id = ? ORDER BY contribution_date DESC').all(userId);
    const penalties = await db.prepare('SELECT * FROM penalties_interest WHERE user_id = ? ORDER BY entry_date DESC').all(userId);

    const buffer = generateFinancialWorkbook({
      user: auth.user,
      salaries,
      expenses,
      loans,
      contributions,
      penalties,
    });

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

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

// ---------------------------------------------------------------------------
// Worker entry point
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        if (!env.DB) {
          return sendJson(null, 500, {
            error: 'Database not connected: the D1 binding named "DB" is missing. Check wrangler.jsonc.',
          });
        }
        return await handleApi(request, null, url, makeDb(env.DB));
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    } catch (err) {
      console.error('[ClearLedger Error]', err);
      return sendJson(null, err.status || 500, { error: err.message || 'Unexpected server error.' });
    }
  },
};
