import http from 'node:http';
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
  getAuthenticatedUser,
  buildSessionCookie,
  buildClearSessionCookie,
} from './auth.js';
import { generateFinancialWorkbook } from './xlsx.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 3850;
const HOST = process.env.HOST || '127.0.0.1';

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

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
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
        reject(new Error('Invalid JSON body'));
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

/**
 * Compute loan interest, amortization estimate, paid amounts, unpaid penalties, and remaining balance.
 */
function enrichLoans(userId) {
  const loans = db
    .prepare('SELECT * FROM loans WHERE user_id = ? ORDER BY CASE status WHEN \'Overdue\' THEN 1 WHEN \'Active\' THEN 2 ELSE 3 END, due_date ASC')
    .all(userId);

  const payments = db
    .prepare('SELECT * FROM loan_payments WHERE user_id = ? ORDER BY payment_date DESC, id DESC')
    .all(userId);

  const penalties = db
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

function buildDashboardData(userId, selectedMonth) {
  const month = /^\d{4}-\d{2}$/.test(selectedMonth || '') ? selectedMonth : getMonthKey();

  // Monthly salary
  const monthSalaries = db
    .prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC")
    .all(userId, month);

  const monthBasicPay = round2(monthSalaries.reduce((s, r) => s + num(r.basic_pay), 0));
  const monthGrossPay = round2(monthSalaries.reduce((s, r) => s + num(r.gross_pay), 0));
  const monthDeductions = round2(monthSalaries.reduce((s, r) => s + num(r.total_deductions), 0));
  const monthNetPay = round2(monthSalaries.reduce((s, r) => s + num(r.net_pay), 0));

  // Monthly expenses
  const monthExpenses = db
    .prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC")
    .all(userId, month);
  const monthExpensesTotal = round2(monthExpenses.reduce((s, e) => s + num(e.amount), 0));

  // Expense by category
  const expenseByCategoryMap = new Map();
  for (const e of monthExpenses) {
    expenseByCategoryMap.set(e.category, round2((expenseByCategoryMap.get(e.category) || 0) + num(e.amount)));
  }

  // Budgets
  const budgets = db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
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
  const monthContribs = db
    .prepare("SELECT * FROM contributions WHERE user_id = ? AND substr(contribution_date, 1, 7) = ? ORDER BY contribution_date DESC")
    .all(userId, month);
  const monthContribPersonal = round2(monthContribs.reduce((s, c) => s + num(c.amount), 0));
  const monthContribEmployer = round2(monthContribs.reduce((s, c) => s + num(c.employer_share), 0));

  // Cumulative contributions by fund
  const allContribs = db.prepare('SELECT * FROM contributions WHERE user_id = ?').all(userId);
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
  const enrichedLoans = enrichLoans(userId);
  const totalBorrowedBalance = round2(
    enrichedLoans.filter((l) => l.direction === 'Borrowed' && l.status !== 'Paid').reduce((s, l) => s + num(l.remaining_balance), 0)
  );
  const totalLentBalance = round2(
    enrichedLoans.filter((l) => l.direction === 'Lent' && l.status !== 'Paid').reduce((s, l) => s + num(l.remaining_balance), 0)
  );
  const overdueLoansCount = enrichedLoans.filter((l) => l.status === 'Overdue').length;

  // Penalties & Interest summary
  const allPI = db.prepare('SELECT * FROM penalties_interest WHERE user_id = ? ORDER BY entry_date DESC').all(userId);
  const unpaidPenaltiesTotal = round2(
    allPI.filter((p) => p.status === 'Unpaid').reduce((s, p) => s + num(p.amount), 0)
  );
  const totalPenaltiesYtd = round2(
    allPI.filter((p) => p.status !== 'Waived' && (p.entry_type === 'Penalty' || p.entry_type === 'Late Fee')).reduce((s, p) => s + num(p.amount), 0)
  );
  const totalInterestYtd = round2(
    allPI.filter((p) => p.status !== 'Waived' && p.entry_type === 'Interest').reduce((s, p) => s + num(p.amount), 0)
  );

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
    const con = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM contributions WHERE user_id = ? AND substr(contribution_date, 1, 7) = ?")
      .get(userId, key).total;
    trend.push({
      month: key,
      label,
      income: round2(inc),
      expenses: round2(exp),
      contributions: round2(con),
      net: round2(inc - exp - con),
    });
  }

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

async function handleApi(req, res, urlObj) {
  const { pathname, searchParams } = urlObj;
  const method = req.method;

  // Public Auth Routes
  if (pathname === '/api/auth/me' && method === 'GET') {
    const auth = getAuthenticatedUser(db, req);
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

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const hash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO users (full_name, email, password_hash, currency) VALUES (?, ?, ?, ?)')
      .run(fullName, email, hash, currency);

    const userId = Number(result.lastInsertRowid);
    if (includeSample) {
      seedSampleDataForUser(db, userId);
    }

    const session = createSession(db, userId);
    const user = db
      .prepare('SELECT id, full_name, email, currency, pay_frequency, savings_goal_pct, created_at FROM users WHERE id = ?')
      .get(userId);

    return sendJson(res, 201, { user }, { 'Set-Cookie': buildSessionCookie(session.token) });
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
      { 'Set-Cookie': buildSessionCookie(session.token) }
    );
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    const demoUser = db.prepare('SELECT * FROM users WHERE email = ?').get('demo@clearledger.app');
    if (!demoUser) {
      return sendJson(res, 500, { error: 'Demo account unavailable.' });
    }
    const session = createSession(db, demoUser.id);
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
      { 'Set-Cookie': buildSessionCookie(session.token) }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const auth = getAuthenticatedUser(db, req);
    if (auth) deleteSession(db, auth.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  // All routes below require authentication
  const auth = getAuthenticatedUser(db, req);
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

    db.prepare(
      'UPDATE users SET full_name = ?, currency = ?, pay_frequency = ?, savings_goal_pct = ? WHERE id = ?'
    ).run(fullName, currency, payFrequency, savingsGoalPct, userId);

    if (body.new_password) {
      if (String(body.new_password).length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
      }
      const userRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
      if (!verifyPassword(String(body.current_password || ''), userRow.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(body.new_password)), userId);
    }

    const updated = db
      .prepare('SELECT id, full_name, email, currency, pay_frequency, savings_goal_pct, created_at FROM users WHERE id = ?')
      .get(userId);
    return sendJson(res, 200, { user: updated });
  }

  if (pathname === '/api/profile/seed-sample' && method === 'POST') {
    seedSampleDataForUser(db, userId);
    return sendJson(res, 200, { ok: true });
  }

  // Dashboard Summary
  if (pathname === '/api/dashboard' && method === 'GET') {
    const month = searchParams.get('month') || getMonthKey();
    return sendJson(res, 200, buildDashboardData(userId, month));
  }

  // ==================== SALARY & PAYROLL ====================
  if (pathname === '/api/salaries' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && /^\d{4}-\d{2}$/.test(month)
      ? db.prepare("SELECT * FROM salary_records WHERE user_id = ? AND substr(pay_date, 1, 7) = ? ORDER BY pay_date DESC, id DESC").all(userId, month)
      : db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC, id DESC').all(userId);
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
    const row = db.prepare('SELECT * FROM salary_records WHERE id = ?').get(resInsert.lastInsertRowid);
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

      db.prepare(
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
      const row = db.prepare('SELECT * FROM salary_records WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM salary_records WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== EXPENSES & BUDGETS ====================
  if (pathname === '/api/expenses' && method === 'GET') {
    const month = searchParams.get('month');
    const rows = month && /^\d{4}-\d{2}$/.test(month)
      ? db.prepare("SELECT * FROM expenses WHERE user_id = ? AND substr(expense_date, 1, 7) = ? ORDER BY expense_date DESC, id DESC").all(userId, month)
      : db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, id DESC').all(userId);
    const budgets = db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
    return sendJson(res, 200, { items: rows, budgets });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const b = await readJsonBody(req);
    const amount = num(b.amount);
    if (amount <= 0) return sendJson(res, 400, { error: 'Amount must be greater than zero.' });
    const resInsert = db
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
    const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const expMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (expMatch) {
    const id = Number(expMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      db.prepare(
        `UPDATE expenses SET expense_date=?, category=?, description=?, merchant=?, amount=?, payment_method=?, is_recurring=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.expense_date), String(b.category), String(b.description), String(b.merchant || ''),
        round2(num(b.amount)), String(b.payment_method || 'Debit Card'), b.is_recurring ? 1 : 0,
        String(b.notes || ''), id, userId
      );
      const row = db.prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/budgets' && method === 'PUT') {
    const b = await readJsonBody(req);
    const category = String(b.category || '').trim();
    const limit = Math.max(0, round2(num(b.monthly_limit)));
    if (!category) return sendJson(res, 400, { error: 'Category is required.' });
    db.prepare(
      'INSERT INTO budgets (user_id, category, monthly_limit) VALUES (?, ?, ?) ON CONFLICT(user_id, category) DO UPDATE SET monthly_limit = excluded.monthly_limit'
    ).run(userId, category, limit);
    const budgets = db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY category ASC').all(userId);
    return sendJson(res, 200, { budgets });
  }

  // ==================== LOANS & PAYMENTS ====================
  if (pathname === '/api/loans' && method === 'GET') {
    return sendJson(res, 200, { items: enrichLoans(userId) });
  }

  if (pathname === '/api/loans' && method === 'POST') {
    const b = await readJsonBody(req);
    const principal = num(b.principal);
    if (principal <= 0) return sendJson(res, 400, { error: 'Principal must be greater than zero.' });
    const resInsert = db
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
    const loans = enrichLoans(userId);
    const item = loans.find((x) => x.id === Number(resInsert.lastInsertRowid));
    return sendJson(res, 201, { item });
  }

  const loanMatch = pathname.match(/^\/api\/loans\/(\d+)$/);
  if (loanMatch) {
    const id = Number(loanMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      db.prepare(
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
      const item = enrichLoans(userId).find((x) => x.id === id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM loans WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  const loanPayMatch = pathname.match(/^\/api\/loans\/(\d+)\/payments$/);
  if (loanPayMatch && method === 'POST') {
    const loanId = Number(loanPayMatch[1]);
    const loan = db.prepare('SELECT * FROM loans WHERE id = ? AND user_id = ?').get(loanId, userId);
    if (!loan) return sendJson(res, 404, { error: 'Loan not found.' });

    const b = await readJsonBody(req);
    const principalPart = round2(num(b.principal_part));
    const interestPart = round2(num(b.interest_part));
    const penaltyPart = round2(num(b.penalty_part));
    const computedAmount = round2(principalPart + interestPart + penaltyPart);
    const amount = computedAmount > 0 ? computedAmount : round2(num(b.amount));
    if (amount <= 0) return sendJson(res, 400, { error: 'Payment amount must be greater than zero.' });

    db.prepare(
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
    const updatedLoan = enrichLoans(userId).find((x) => x.id === loanId);
    if (updatedLoan && updatedLoan.remaining_balance <= 0.01 && updatedLoan.status !== 'Paid') {
      db.prepare("UPDATE loans SET status = 'Paid' WHERE id = ? AND user_id = ?").run(loanId, userId);
    }

    return sendJson(res, 201, { item: enrichLoans(userId).find((x) => x.id === loanId) });
  }

  const loanPenaltyMatch = pathname.match(/^\/api\/loans\/(\d+)\/apply-penalty$/);
  if (loanPenaltyMatch && method === 'POST') {
    const loanId = Number(loanPenaltyMatch[1]);
    const loan = enrichLoans(userId).find((x) => x.id === loanId);
    if (!loan) return sendJson(res, 404, { error: 'Loan not found.' });

    const b = await readJsonBody(req);
    const defaultPenalty =
      loan.penalty_type === 'Flat'
        ? num(loan.penalty_rate)
        : round2((loan.monthly_installment * num(loan.penalty_rate)) / 100);
    const amount = round2(num(b.amount, defaultPenalty));
    const today = new Date().toISOString().slice(0, 10);

    db.prepare(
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
    db.prepare("UPDATE loans SET status = 'Overdue' WHERE id = ? AND user_id = ?").run(loanId, userId);
    return sendJson(res, 201, { item: enrichLoans(userId).find((x) => x.id === loanId) });
  }

  // ==================== CONTRIBUTIONS ====================
  if (pathname === '/api/contributions' && method === 'GET') {
    const rows = db
      .prepare('SELECT * FROM contributions WHERE user_id = ? ORDER BY contribution_date DESC, id DESC')
      .all(userId);
    return sendJson(res, 200, { items: rows });
  }

  if (pathname === '/api/contributions' && method === 'POST') {
    const b = await readJsonBody(req);
    const amount = num(b.amount);
    if (amount <= 0) return sendJson(res, 400, { error: 'Contribution amount must be greater than zero.' });
    const resInsert = db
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
    const row = db.prepare('SELECT * FROM contributions WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const contribMatch = pathname.match(/^\/api\/contributions\/(\d+)$/);
  if (contribMatch) {
    const id = Number(contribMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      db.prepare(
        `UPDATE contributions SET contribution_date=?, category=?, fund_name=?, amount=?, employer_share=?, target_goal=?, frequency=?, status=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.contribution_date), String(b.category), String(b.fund_name),
        round2(num(b.amount)), round2(num(b.employer_share)), round2(num(b.target_goal)),
        String(b.frequency || 'Monthly'), String(b.status || 'Paid'), String(b.notes || ''),
        id, userId
      );
      const row = db.prepare('SELECT * FROM contributions WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM contributions WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== PENALTIES & INTEREST ====================
  if (pathname === '/api/penalties' && method === 'GET') {
    const rows = db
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
    const resInsert = db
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
    const row = db.prepare('SELECT * FROM penalties_interest WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { item: row });
  }

  const penMatch = pathname.match(/^\/api\/penalties\/(\d+)$/);
  if (penMatch) {
    const id = Number(penMatch[1]);
    if (method === 'PUT') {
      const b = await readJsonBody(req);
      const loanId = b.loan_id ? Number(b.loan_id) : null;
      db.prepare(
        `UPDATE penalties_interest SET entry_date=?, entry_type=?, source_type=?, loan_id=?, title=?, amount=?, status=?, due_date=?, notes=?
         WHERE id=? AND user_id=?`
      ).run(
        String(b.entry_date), String(b.entry_type), String(b.source_type), loanId,
        String(b.title), round2(num(b.amount)), String(b.status),
        String(b.due_date || ''), String(b.notes || ''), id, userId
      );
      const row = db.prepare('SELECT * FROM penalties_interest WHERE id = ? AND user_id = ?').get(id, userId);
      return sendJson(res, 200, { item: row });
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM penalties_interest WHERE id = ? AND user_id = ?').run(id, userId);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== EXPORTS (EXCEL .XLSX & CSV) ====================
  if (pathname === '/api/export/xlsx' && method === 'GET') {
    const salaries = db.prepare('SELECT * FROM salary_records WHERE user_id = ? ORDER BY pay_date DESC').all(userId);
    const expenses = db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC').all(userId);
    const loans = enrichLoans(userId);
    const contributions = db.prepare('SELECT * FROM contributions WHERE user_id = ? ORDER BY contribution_date DESC').all(userId);
    const penalties = db.prepare('SELECT * FROM penalties_interest WHERE user_id = ? ORDER BY entry_date DESC').all(userId);

    const buffer = generateFinancialWorkbook({
      user: auth.user,
      salaries,
      expenses,
      loans,
      contributions,
      penalties,
    });

    const filename = `ClearLedger_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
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
      sendJson(res, 500, { error: err.message || 'Unexpected server error.' });
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = http.createServer(requestHandler);
  server.listen(PORT, HOST, () => {
    console.log(`ClearLedger Financial Suite running at http://${HOST}:${PORT}`);
  });
}
