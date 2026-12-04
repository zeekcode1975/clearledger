import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.js';

// ============================================================================
// DATABASE INITIALIZATION
// ============================================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'clearledger.sqlite');

const DEFAULT_AVATARS = ['mochi', 'koda', 'pebble', 'pip', 'boba', 'nori', 'taro', 'milo', 'sora', 'zuri'];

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
      avatar TEXT NOT NULL DEFAULT '',
      google_id TEXT NOT NULL DEFAULT '',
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

    CREATE INDEX IF NOT EXISTS idx_salary_user_date ON salary_records(user_id, pay_date);
    CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, expense_date);
  `);

  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('avatar')) {
    db.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.includes('google_id')) {
    db.exec("ALTER TABLE users ADD COLUMN google_id TEXT NOT NULL DEFAULT '';");
  }

  // Assign deterministic default cartoon avatars to any legacy users without one
  const missingAvatars = db.prepare("SELECT id FROM users WHERE avatar IS NULL OR avatar = ''").all();
  if (missingAvatars.length) {
    const updAvatar = db.prepare('UPDATE users SET avatar = ? WHERE id = ?');
    for (const row of missingAvatars) {
      updAvatar.run(DEFAULT_AVATARS[row.id % DEFAULT_AVATARS.length], row.id);
    }
  }

  ensureDemoAccount(db);
  return db;
}

// ============================================================================
// DEMO ACCOUNT & SAMPLE DATA SEEDER
// ============================================================================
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

export function ensureDemoAccount(db) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@clearledger.app');
  if (existing) return existing.id;

  const hash = hashPassword('Demo1234!');
  const res = db
    .prepare(
      `INSERT INTO users (full_name, email, password_hash, avatar, currency, pay_frequency, savings_goal_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('Alex Rivera', 'demo@clearledger.app', hash, 'mochi', 'PHP', 'Semi-Monthly', 25);

  const userId = Number(res.lastInsertRowid);
  seedSampleDataForUser(db, userId);
  return userId;
}

export function seedSampleDataForUser(db, userId) {
  const insertSalary = db.prepare(`
    INSERT INTO salary_records (
      user_id, pay_date, period_label, pay_frequency, employer,
      basic_pay, allowances, overtime_pay, bonuses, other_income,
      tax_deduction, statutory_deduction, loan_deduction, other_deduction,
      gross_pay, total_deductions, net_pay, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let m = -5; m <= 0; m++) {
    const monthName = monthNameOffset(m);
    const basicHalf = 32500;
    const allowHalf = 3500;
    const ot1 = m % 2 === 0 ? 2400 : 1200;
    const bonus2 = m === 0 ? 8500 : m === -3 ? 5000 : 0;

    // 1st–15th cutoff
    const g1 = basicHalf + allowHalf + ot1;
    const d1 = 4150 + 1850 + 250;
    insertSalary.run(
      userId,
      formatDateOffset(m, 15),
      `${monthName} 1-15`,
      'Semi-Monthly',
      'Apex Meridian Solutions',
      basicHalf, allowHalf, ot1, 0, 0,
      4150, 1850, 0, 250,
      g1, d1, g1 - d1,
      'Regular 15th payroll cutoff'
    );

    // 16th–End cutoff
    const g2 = basicHalf + allowHalf + 900 + bonus2;
    const d2 = 4150 + 1850 + 2500;
    insertSalary.run(
      userId,
      formatDateOffset(m, 28),
      `${monthName} 16-30`,
      'Semi-Monthly',
      'Apex Meridian Solutions',
      basicHalf, allowHalf, 900, bonus2, 0,
      4150, 1850, 2500, 0,
      g2, d2, g2 - d2,
      bonus2 > 0 ? 'Includes performance bonus' : 'Regular month-end payroll'
    );
  }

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
      [formatDateOffset(m, 9), 'Groceries & Dining', 'Bi-weekly Supermarket Run', 'Landers Superstore', grocVar, 'Credit Card', 0, 'Household pantry & groceries'],
      [formatDateOffset(m, 14), 'Transportation', 'Fuel & Toll RFID Reload', 'Shell / Autosweep', 3850, 'Debit Card', 0, 'Commute & errands'],
      [formatDateOffset(m, 18), 'Healthcare & Insurance', 'HMO & Term Life Policy', 'Sun Life / Maxicare', 3200, 'Bank Transfer', 1, 'Monthly protection plan'],
      [formatDateOffset(m, 21), 'Groceries & Dining', 'Mid-month Groceries & Dining', 'S&R / Local Bistro', 4850 + (m === 0 ? 1100 : 0), 'Credit Card', 0, ''],
      [formatDateOffset(m, 24), 'Subscriptions & Tech', 'Cloud Storage & Streaming', 'Microsoft / Spotify / iCloud', 1950, 'Credit Card', 1, 'Recurring digital subscriptions'],
      [formatDateOffset(m, 26), 'Lifestyle & Misc', 'Personal Care & Coffee', 'Various', 2650 + ((m + 5) % 2) * 800, 'E-Wallet', 0, ''],
    ];
    for (const row of rows) {
      insertExpense.run(userId, ...row);
    }
  }
}
