import { apiRequest } from '../api.js';
import { state } from './state.js';

// ============================================================================
// 1. CONFIGURATION & CONSTANTS
// ============================================================================
export const EXPENSE_CATEGORIES = [
  'Housing & Rent',
  'Utilities & Internet',
  'Groceries & Dining',
  'Transportation',
  'Healthcare & Insurance',
  'Debt & Loan Payments',
  'Subscriptions & Tech',
  'Education & Growth',
  'Lifestyle & Misc',
];

export const PAYMENT_METHODS = [
  'Bank Transfer',
  'Debit Card',
  'Credit Card',
  'E-Wallet',
  'Cash',
  'Payroll Deduction',
];

export const CURRENCIES = ['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY'];
export const PAY_FREQUENCIES = ['Semi-Monthly', 'Monthly', 'Bi-Weekly', 'Weekly'];
export const SIDEBAR_COLLAPSED_KEY = 'cl_sidebar_collapsed';

// Keep the signed-in user's online status fresh, even outside the Chat page.
export let presenceHeartbeatTimer = null;
function sendPresenceHeartbeat() {
  if (state.user && !document.hidden) {
    apiRequest('/api/chat/presence/heartbeat', { method: 'POST', body: {} }).catch(() => {});
  }
}
export function startPresenceHeartbeat() {
  clearInterval(presenceHeartbeatTimer);
  sendPresenceHeartbeat();
  presenceHeartbeatTimer = setInterval(sendPresenceHeartbeat, 25000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sendPresenceHeartbeat();
});

export const VIEW_META = {
  dashboard: ['Dashboard', 'Cash Flow Overview'],
  salary: ['Salary & Basic Pay', 'Payslip & Earnings Register'],
  expenses: ['Monthly Expenses', 'Cutoff Spending Ledger'],
  chat: ['Ledger Chat', 'Messages And Shared Records'],
  timer: ['Timer', 'Timed Work Sessions'],
  games: ['Games', 'Take A Break'],
  profile: ['Profile', 'Account & Security'],
  settings: ['Settings', 'Preferences & Appearance'],
};

export const PAYSLIP_MARK = '[[PAYSLIP]]';

export const PAYSLIP_FIELDS = {
  earnings: [
    { key: 'days', label: 'Days', count: true },
    { key: 'basicPay', label: 'Basic Pay', roll: 'basic_pay', required: true, multiply: true },
    { key: 'ndPayPrem', label: 'ND Pay Prem', roll: 'overtime_pay' },
    { key: 'riceAllowance', label: 'Rice Allowance', roll: 'allowances', multiply: true },
    { key: 'dailyMeal', label: 'Daily Meal for Graveyard Shift', roll: 'allowances' },
    { key: 'uniform', label: 'Uniform', roll: 'allowances' },
    { key: 'laundry', label: 'Laundry', roll: 'allowances' },
    { key: 'otPay', label: 'O.T. Pay', roll: 'overtime_pay' },
    { key: 'regHolPay', label: 'Reg. Hol. Pay', roll: 'other_income' },
    { key: 'spHolPay', label: 'SP. Hol. Pay', roll: 'other_income' },
    { key: 'leaveWithPay', label: 'Leave with Pay', roll: 'other_income' },
    { key: 'adjustment', label: 'Adjustment', roll: 'other_income' },
  ],
  deductions: [
    { key: 'absences', label: 'Absences', roll: 'other_deduction' },
    { key: 'lateUtOb', label: 'Late, UT + OB', roll: 'other_deduction' },
    { key: 'sssContribution', label: 'SSS Contribution', roll: 'statutory_deduction' },
    { key: 'philhealth', label: 'Philhealth', roll: 'statutory_deduction' },
    { key: 'hmdf', label: 'HMDF', roll: 'statutory_deduction' },
    { key: 'amps', label: 'AMPS', roll: 'other_deduction' },
    { key: 'sssLoan', label: 'SSS Loan', roll: 'loan_deduction' },
    { key: 'sssCalamity', label: 'SSS Calamity', roll: 'loan_deduction' },
    { key: 'hmdfLoan', label: 'HMDF Loan', roll: 'loan_deduction' },
    { key: 'pagibigCalamity', label: 'Pag-ibig Calamity', roll: 'loan_deduction' },
    { key: 'ca', label: 'CA', roll: 'loan_deduction' },
    { key: 'withholdingTax', label: 'Withholding Tax', roll: 'tax_deduction' },
    { key: 'statutory', label: 'Statutory (SSS/PhilHealth/Pag-IBIG)', roll: 'statutory_deduction' },
  ],
  bonuses: [
    { key: 'attendanceBonus', label: 'Attendance Bonus', roll: 'bonuses', multiply: true },
    { key: 'tenureBonus', label: 'Tenure Bonus', roll: 'bonuses' },
    { key: 'oic', label: 'OIC', roll: 'bonuses' },
    { key: 'internalInc', label: 'Internal Inc', roll: 'bonuses' },
    { key: 'external', label: 'External', roll: 'bonuses' },
  ],
};

