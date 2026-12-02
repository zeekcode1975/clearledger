import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'clearledger.sqlite');

export function initDatabase(customPath = process.env.CLEARLEDGER_DB_PATH || DB_PATH) {
  if (customPath !== ':memory:') {
    const dir = path.dirname(customPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const db = new DatabaseSync(customPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (customPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'PHP',
      pay_frequency TEXT NOT NULL DEFAULT 'Semi-Monthly',
      savings_goal_pct REAL NOT NULL DEFAULT 20,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS salary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      pay_date TEXT NOT NULL,
      period_label TEXT NOT NULL,
      pay_frequency TEXT NOT NULL DEFAULT 'Semi-Monthly',
      employer TEXT NOT NULL DEFAULT '',
      basic_pay REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      overtime_pay REAL NOT NULL DEFAULT 0,
      bonuses REAL NOT NULL DEFAULT 0,
      other_income REAL NOT NULL DEFAULT 0,
      tax_deduction REAL NOT NULL DEFAULT 0,
      statutory_deduction REAL NOT NULL DEFAULT 0,
      loan_deduction REAL NOT NULL DEFAULT 0,
      other_deduction REAL NOT NULL DEFAULT 0,
      gross_pay REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0,
      net_pay REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      merchant TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Debit Card',
      is_recurring INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      monthly_limit REAL NOT NULL,
      UNIQUE(user_id, category),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      direction TEXT NOT NULL DEFAULT 'Borrowed',
      title TEXT NOT NULL,
      counterparty TEXT NOT NULL,
      principal REAL NOT NULL,
      interest_rate REAL NOT NULL DEFAULT 0,
      interest_type TEXT NOT NULL DEFAULT 'Simple',
      term_months INTEGER NOT NULL DEFAULT 12,
      start_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      penalty_rate REAL NOT NULL DEFAULT 2,
      penalty_type TEXT NOT NULL DEFAULT 'Percent',
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS loan_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      loan_id INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      principal_part REAL NOT NULL DEFAULT 0,
      interest_part REAL NOT NULL DEFAULT 0,
      penalty_part REAL NOT NULL DEFAULT 0,
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contributions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      contribution_date TEXT NOT NULL,
      category TEXT NOT NULL,
      fund_name TEXT NOT NULL,
      amount REAL NOT NULL,
      employer_share REAL NOT NULL DEFAULT 0,
      target_goal REAL NOT NULL DEFAULT 0,
      frequency TEXT NOT NULL DEFAULT 'Monthly',
      status TEXT NOT NULL DEFAULT 'Paid',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS penalties_interest (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      entry_date TEXT NOT NULL,
      entry_type TEXT NOT NULL DEFAULT 'Penalty',
      source_type TEXT NOT NULL DEFAULT 'Loan',
      loan_id INTEGER,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Unpaid',
      due_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_salary_user_date ON salary_records(user_id, pay_date);
    CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, expense_date);
    CREATE INDEX IF NOT EXISTS idx_loans_user ON loans(user_id);
    CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON loan_payments(loan_id);
    CREATE INDEX IF NOT EXISTS idx_contributions_user_date ON contributions(user_id, contribution_date);
    CREATE INDEX IF NOT EXISTS idx_penalties_user_date ON penalties_interest(user_id, entry_date);
  `);

  ensureDemoAccount(db);
  return db;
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

export function ensureDemoAccount(db) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@clearledger.app');
  if (existing) return existing.id;

  const hash = hashPassword('Demo1234!');
  const res = db
    .prepare(
      `INSERT INTO users (full_name, email, password_hash, currency, pay_frequency, savings_goal_pct)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run('Alex Rivera', 'demo@clearledger.app', hash, 'PHP', 'Semi-Monthly', 25);

  const userId = Number(res.lastInsertRowid);
  seedSampleDataForUser(db, userId);
  return userId;
}

export function seedSampleDataForUser(db, userId) {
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
  const insertBudget = db.prepare(
    'INSERT OR REPLACE INTO budgets (user_id, category, monthly_limit) VALUES (?, ?, ?)'
  );
  for (const [cat, limit] of defaultBudgets) {
    insertBudget.run(userId, cat, limit);
  }

  // 6 months of Semi-Monthly Salary Records
  const insertSalary = db.prepare(`
    INSERT INTO salary_records (
      user_id, pay_date, period_label, pay_frequency, employer,
      basic_pay, allowances, overtime_pay, bonuses, other_income,
      tax_deduction, statutory_deduction, loan_deduction, other_deduction,
      gross_pay, total_deductions, net_pay, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let m = -5; m <= 0; m++) {
    const label = monthNameOffset(m);
    const basicHalf = 32500;
    const allowHalf = 3500;
    const ot1 = m % 2 === 0 ? 2400 : 1200;
    const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;

    // 15th Cutoff
    const g1 = basicHalf + allowHalf + ot1;
    const d1 = 4150 + 1850 + 0 + 250;
    insertSalary.run(
      userId,
      formatDateOffset(m, 15),
      `${label} (1st–15th)`,
      'Semi-Monthly',
      'Apex Meridian Solutions',
      basicHalf,
      allowHalf,
      ot1,
      0,
      0,
      4150,
      1850,
      0,
      250,
      g1,
      d1,
      g1 - d1,
      'Regular 15th payroll cutoff'
    );

    // 30th Cutoff
    const g2 = basicHalf + allowHalf + 900 + bonus2;
    const d2 = 4150 + 1850 + 2500 + 0;
    insertSalary.run(
      userId,
      formatDateOffset(m, 28),
      `${label} (16th–End)`,
      'Semi-Monthly',
      'Apex Meridian Solutions',
      basicHalf,
      allowHalf,
      900,
      bonus2,
      0,
      4150,
      1850,
      2500,
      0,
      g2,
      d2,
      g2 - d2,
      bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll'
    );
  }

  // 6 months of Expenses
  const insertExpense = db.prepare(`
    INSERT INTO expenses (
      user_id, expense_date, category, description, merchant, amount, payment_method, is_recurring, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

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
    for (const r of rows) {
      insertExpense.run(userId, ...r);
    }
  }

  // Loans (Borrowed & Lent)
  const insertLoan = db.prepare(`
    INSERT INTO loans (
      user_id, direction, title, counterparty, principal, interest_rate, interest_type,
      term_months, start_date, due_date, penalty_rate, penalty_type, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const l1 = Number(
    insertLoan.run(
      userId,
      'Borrowed',
      'Multi-Purpose Co-op Loan',
      'Meridian Credit Cooperative',
      120000,
      1.0,
      'Diminishing',
      18,
      formatDateOffset(-5, 1),
      formatDateOffset(13, 1),
      2.0,
      'Percent',
      'Active',
      '1% monthly diminishing interest; 2% late penalty on missed installment'
    ).lastInsertRowid
  );

  const l2 = Number(
    insertLoan.run(
      userId,
      'Borrowed',
      'Home Office Equipment Financing',
      'BPI Personal Finance',
      48000,
      1.25,
      'Flat Monthly',
      12,
      formatDateOffset(-4, 10),
      formatDateOffset(8, 10),
      500,
      'Flat',
      'Overdue',
      'Laptop & workstation upgrade — installment due on the 10th'
    ).lastInsertRowid
  );

  const l3 = Number(
    insertLoan.run(
      userId,
      'Lent',
      'Emergency Bridge Loan (Marco)',
      'Marco Santos',
      30000,
      0.5,
      'Simple',
      6,
      formatDateOffset(-2, 5),
      formatDateOffset(4, 5),
      1.5,
      'Percent',
      'Active',
      'Personal receivable; agreed monthly repayment of ₱5,150'
    ).lastInsertRowid
  );

  // Loan Payments
  const insertPayment = db.prepare(`
    INSERT INTO loan_payments (
      user_id, loan_id, payment_date, amount, principal_part, interest_part, penalty_part, reference, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let m = -4; m <= 0; m++) {
    insertPayment.run(
      userId,
      l1,
      formatDateOffset(m, 5),
      7450,
      6450,
      1000,
      0,
      `COOP-2026-${String(m + 10).padStart(2, '0')}`,
      'On-time monthly amortization'
    );
  }
  for (let m = -3; m <= -1; m++) {
    insertPayment.run(
      userId,
      l2,
      formatDateOffset(m, 12),
      4600,
      4000,
      600,
      0,
      `BPI-EQ-${String(m + 8).padStart(2, '0')}`,
      'Monthly equipment installment'
    );
  }
  insertPayment.run(userId, l3, formatDateOffset(-1, 6), 5150, 5000, 150, 0, 'GCASH-8821', '1st repayment received');
  insertPayment.run(userId, l3, formatDateOffset(0, 6), 5150, 5000, 150, 0, 'GCASH-9142', '2nd repayment received');

  // Contributions
  const insertContribution = db.prepare(`
    INSERT INTO contributions (
      user_id, contribution_date, category, fund_name, amount, employer_share, target_goal, frequency, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let m = -5; m <= 0; m++) {
    insertContribution.run(userId, formatDateOffset(m, 28), 'Statutory / Govt', 'SSS + PhilHealth + Pag-IBIG', 3700, 4150, 44400, 'Monthly', 'Paid', 'Mandatory monthly statutory remittances');
    insertContribution.run(userId, formatDateOffset(m, 16), 'Savings & Share Capital', 'Co-op Share Capital & MP2', 5000, 0, 60000, 'Monthly', 'Paid', 'Dividend-earning voluntary contribution');
    insertContribution.run(userId, formatDateOffset(m, 28), 'Emergency Fund', 'High-Yield Emergency Reserve', 4500, 0, 150000, 'Monthly', m === 0 ? 'Pending' : 'Paid', 'Target 6 months of core expenses');
  }

  // Penalties & Interest Ledger
  const insertPI = db.prepare(`
    INSERT INTO penalties_interest (
      user_id, entry_date, entry_type, source_type, loan_id, title, amount, status, due_date, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPI.run(userId, formatDateOffset(0, 12), 'Penalty', 'Loan', l2, 'Late Installment Fee — Equipment Financing', 500, 'Unpaid', formatDateOffset(0, 25), 'Triggered after 2-day grace period');
  insertPI.run(userId, formatDateOffset(0, 10), 'Interest', 'Loan', l2, 'Monthly Interest Charge — Equipment Financing', 600, 'Unpaid', formatDateOffset(0, 25), '1.25% flat monthly interest');
  insertPI.run(userId, formatDateOffset(0, 5), 'Interest', 'Loan', l1, 'Monthly Interest — Co-op Loan', 1000, 'Paid', formatDateOffset(0, 5), 'Settled with regular installment');
  insertPI.run(userId, formatDateOffset(-1, 22), 'Late Fee', 'Credit Card', null, 'Credit Card Minimum Delay Charge', 850, 'Waived', formatDateOffset(-1, 28), 'Fee reversal approved via bank support');
  insertPI.run(userId, formatDateOffset(-2, 18), 'Interest', 'Utility/Bill', null, 'Water Utility Past-Due Surcharge', 145, 'Paid', formatDateOffset(-2, 20), 'Settled immediately');
}
