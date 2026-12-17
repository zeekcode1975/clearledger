import {
  apiRequest,
  setUnauthorizedHandler,
  formatMoney,
  formatDate,
  formatMonthLabel,
  escapeHtml,
  todayStr,
  currentMonthStr,
  round2,
} from './api.js';
import { initTheme, toggleTheme } from './theme.js';
import { renderCashFlowChart, renderExpenseDonut } from './charts.js';
import { initTableSorting, createBulkController } from './table.js';
import { DEFAULT_AVATARS, resolveAvatar, avatarSVG, pickOtherRandomAvatar } from './avatars.js';
import * as chatView from './chat.js';
import { renderTimerView, destroyTimerView } from './timer.js';
import { renderGamesView, destroyGamesView } from './games.js';
import { syncQuickChat } from './quickchat.js';
import { syncNotifications } from './notifications.js';
import { initCustomPickers, enhancePickers, closeActivePicker } from './pickers.js';
import { AppLoader } from './loader.js';
import { withBusy } from './busy.js';

// ============================================================================
// 1. CONFIGURATION & CONSTANTS
// ============================================================================
const EXPENSE_CATEGORIES = [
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

const PAYMENT_METHODS = [
  'Bank Transfer',
  'Debit Card',
  'Credit Card',
  'E-Wallet',
  'Cash',
  'Payroll Deduction',
];

const CURRENCIES = ['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY'];
const PAY_FREQUENCIES = ['Semi-Monthly', 'Monthly', 'Bi-Weekly', 'Weekly'];
const SIDEBAR_COLLAPSED_KEY = 'cl_sidebar_collapsed';

// Keep the signed-in user's online status fresh, even outside the Chat page.
let presenceHeartbeatTimer = null;
function sendPresenceHeartbeat() {
  if (state.user && !document.hidden) {
    apiRequest('/api/chat/presence/heartbeat', { method: 'POST', body: {} }).catch(() => {});
  }
}
function startPresenceHeartbeat() {
  clearInterval(presenceHeartbeatTimer);
  sendPresenceHeartbeat();
  presenceHeartbeatTimer = setInterval(sendPresenceHeartbeat, 25000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sendPresenceHeartbeat();
});

const VIEW_META = {
  dashboard: ['Dashboard', 'Cash Flow Overview'],
  salary: ['Salary & Basic Pay', 'Payslip & Earnings Register'],
  expenses: ['Monthly Expenses', 'Cutoff Spending Ledger'],
  chat: ['Ledger Chat', 'Messages And Shared Records'],
  timer: ['Timer', 'Timed Work Sessions'],
  games: ['Games', 'Take A Break'],
  profile: ['Profile', 'Account & Security'],
  settings: ['Settings', 'Preferences & Data'],
};

const PAYSLIP_MARK = '[[PAYSLIP]]';

const PAYSLIP_FIELDS = {
  earnings: [
    { key: 'days', label: 'Days', count: true },
    { key: 'basicPay', label: 'Basic Pay', roll: 'basic_pay', required: true, multiply: true },
    { key: 'ndPayPrem', label: 'ND Pay Prem', roll: 'overtime_pay' },
    { key: 'riceAllowance', label: 'Rice Allowance', roll: 'allowances', multiply: true },
    { key: 'dailyMeal', label: 'Daily Meal for Graveyard Shift', roll: 'allowances' },
    { key: 'uniform', label: 'Uniform', roll: 'allowances' },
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

// ============================================================================
// 2. APPLICATION STATE & DOM REFERENCES
// ============================================================================
const state = {
  user: null,
  googleEnabled: false,
  activeView: 'dashboard',
  selectedMonth: currentMonthStr(),
  dashboard: null,
  salaries: [],
  expenses: [],
  filters: {
    expenseCategory: 'All',
    expenseScope: 'month',
    expenseSearch: '',
  },
  bulkDelete: { activeTab: null, selectedIds: new Set() },
  bulkCopy: { activeTab: null, selectedIds: new Set() },
  clipboard: { tab: null, label: '', items: [] },
};

const els = {
  authScreen: document.getElementById('auth-screen'),
  appShell: document.getElementById('app-shell'),
  authError: document.getElementById('auth-error'),
  loginForm: document.getElementById('login-form'),
  registerForm: document.getElementById('register-form'),
  demoLoginBtn: document.getElementById('demo-login-btn'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  sidebarBrandBtn: document.getElementById('sidebar-brand-btn'),
  sidebarCollapseBtn: document.getElementById('sidebar-collapse-btn'),
  mainContent: document.getElementById('main-content'),
  pageTitle: document.getElementById('page-title'),
  pageSubtitle: document.getElementById('page-subtitle'),
  userAvatar: document.getElementById('user-avatar'),
  profileMenuBtn: document.getElementById('profile-menu-btn'),
  profileMenu: document.getElementById('profile-menu'),
  profileMenuAvatar: document.getElementById('profile-menu-avatar'),
  userName: document.getElementById('user-display-name'),
  userEmail: document.getElementById('user-display-email'),
  quickAddBtn: document.getElementById('quick-add-btn'),
  quickAddMenu: document.getElementById('quick-add-menu'),
  modalOverlay: document.getElementById('modal-overlay'),
  modalBox: document.getElementById('modal-box'),
  modalTitle: document.getElementById('modal-title'),
  modalBody: document.getElementById('modal-body'),
  toastContainer: document.getElementById('toast-container'),
};

// ============================================================================
// 3. UI & DOMAIN HELPERS
// ============================================================================
const money = (v) => formatMoney(v, state.user?.currency || 'PHP');
const salaryFactor = (days) => (Number(days) > 0 ? Number(days) : 1);

function getInitials(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'CL';
}

// ---------------------------------------------------------------------------
// Toasts ("Pulse" notifications, bottom-left). Styles: styles.css, section 12.
// toast(message, 'success' | 'error' | 'info', optionalTitle)
// ---------------------------------------------------------------------------
const TOAST_LIMIT = 3;
const TOAST_TITLES = { success: 'Success', error: 'Something went wrong', info: 'Notification' };
const TOAST_SVG = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const TOAST_ICONS = {
  success: `<svg ${TOAST_SVG}><path class="toast-draw" pathLength="1" d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  error: `<svg ${TOAST_SVG}><path d="M12 7v6.5"/><path d="M12 17.2h.01"/></svg>`,
  info: `<svg ${TOAST_SVG}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>`,
};
const TOAST_CLOSE_ICON = `<svg ${TOAST_SVG}><path d="M6 6l12 12M18 6L6 18"/></svg>`;

// Smoothly slides the remaining toasts when one is added or removed.
function toastFlip(container, mutate) {
  const before = new Map([...container.children].map((n) => [n, n.getBoundingClientRect().top]));
  mutate();
  [...container.children].forEach((n) => {
    if (!before.has(n) || typeof n.animate !== 'function') return;
    const dy = before.get(n) - n.getBoundingClientRect().top;
    if (!dy) return;
    n.animate(
      [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
      { duration: 280, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)' }
    );
  });
}

function toast(msg, type = 'success', label = '') {
  const container = els.toastContainer;
  if (!container) return;

  const tone = type === 'error' ? 'error' : type === 'info' ? 'info' : 'success';
  const duration = tone === 'error' ? 5600 : tone === 'info' ? 5000 : 3600;
  const title = label || TOAST_TITLES[tone];
  const text = String(msg ?? '');
  const key = `${tone}|${title}|${text}`;
  const live = () => [...container.querySelectorAll('.toast:not(.is-leaving)')];

  // The exact same toast is already showing: bump its counter instead of stacking a copy.
  const twin = live().find((n) => n.dataset.key === key);
  if (twin) {
    twin._bump();
    return;
  }

  // Keep the stack tidy: the oldest one leaves when a 4th arrives.
  const showing = live();
  if (showing.length >= TOAST_LIMIT) showing[0]._dismiss();

  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.dataset.key = key;
  el.style.setProperty('--toast-ms', `${duration}ms`);
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="toast-orb" aria-hidden="true">
      <svg class="toast-ring" viewBox="0 0 44 44">
        <circle class="toast-ring-track" cx="22" cy="22" r="19"/>
        <circle class="toast-ring-bar" cx="22" cy="22" r="19" pathLength="1"/>
      </svg>
      <span class="toast-glyph">${TOAST_ICONS[tone]}</span>
    </span>
    <span class="toast-body">
      <span class="toast-title"><span class="toast-title-text">${escapeHtml(title)}</span><span class="toast-count" hidden></span></span>
      <span class="toast-msg">${escapeHtml(text)}</span>
    </span>
    <button type="button" class="toast-close" aria-label="Dismiss notification">${TOAST_CLOSE_ICON}</button>
  `;

  const ring = el.querySelector('.toast-ring-bar');
  const badge = el.querySelector('.toast-count');
  let timer = null;
  let remaining = duration;
  let startedAt = 0;
  let count = 1;

  const run = () => {
    clearTimeout(timer);
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
    el.classList.remove('is-paused');
  };
  const hold = () => {
    if (el.classList.contains('is-paused') || el.classList.contains('is-leaving')) return;
    clearTimeout(timer);
    remaining -= Date.now() - startedAt;
    el.classList.add('is-paused');
  };
  const release = () => {
    if (!el.classList.contains('is-paused') || el.classList.contains('is-leaving')) return;
    remaining = Math.max(remaining, 900);
    run();
  };
  function dismiss() {
    if (el.classList.contains('is-leaving')) return;
    clearTimeout(timer);
    el.classList.add('is-leaving');
    setTimeout(() => toastFlip(container, () => el.remove()), 220);
  }

  el._dismiss = dismiss;
  el._bump = () => {
    count += 1;
    badge.hidden = false;
    badge.textContent = `×${count}`;
    badge.classList.remove('is-bump');
    void badge.offsetWidth;
    badge.classList.add('is-bump');
    remaining = duration;
    ring.style.animation = 'none';
    void ring.offsetWidth;
    ring.style.animation = '';
    if (!el.classList.contains('is-paused')) run();
  };

  el.querySelector('.toast-close').addEventListener('click', dismiss);

  // Mouse hover or keyboard focus pauses the countdown.
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hold(); });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') release(); });
  el.addEventListener('focusin', hold);
  el.addEventListener('focusout', release);

  // Swipe left to dismiss (mouse drag or touch).
  let startX = 0;
  let dx = 0;
  let swiping = false;
  el.addEventListener('pointerdown', (e) => {
    if ((e.button !== undefined && e.button > 0) || e.target.closest('.toast-close')) return;
    startX = e.clientX;
    dx = 0;
    swiping = true;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!swiping) return;
    dx = Math.min(0, e.clientX - startX);
    if (dx < -4) {
      hold();
      el.classList.add('is-swiping');
    }
    el.style.transform = `translateX(${dx}px)`;
    el.style.opacity = String(1 - Math.min(1, Math.abs(dx) / 240));
  });
  const endSwipe = (e) => {
    if (!swiping) return;
    swiping = false;
    el.classList.remove('is-swiping');
    if (dx < -80) {
      el.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
      el.style.transform = 'translateX(-110%)';
      el.style.opacity = '0';
      dismiss();
      return;
    }
    el.style.transform = '';
    el.style.opacity = '';
    if (!(e.pointerType === 'mouse' && el.matches(':hover'))) release();
  };
  el.addEventListener('pointerup', endSwipe);
  el.addEventListener('pointercancel', endSwipe);

  toastFlip(container, () => container.appendChild(el));
  run();
}

function withBusyButton(btn, busyText, task) {
  return withBusy(btn, busyText, task);
}

let modalCloseTimer = null;
let modalReturnFocusEl = null;

function openModal(title, html, { wide = false } = {}) {
  closeActivePicker();
  // Cancel a close that is still animating so a follow-up modal opens cleanly.
  clearTimeout(modalCloseTimer);
  const wasOpen = !els.modalOverlay.classList.contains('hidden') && !els.modalOverlay.classList.contains('is-closing');
  if (!wasOpen && document.activeElement instanceof HTMLElement) {
    modalReturnFocusEl = document.activeElement;
  }
  els.modalOverlay.classList.remove('is-closing');
  els.modalTitle.textContent = title;
  els.modalBody.innerHTML = html;
  enhancePickers(els.modalBody);
  els.modalBox.classList.toggle('wide', wide);
  els.modalOverlay.classList.remove('hidden');
  if (wasOpen) {
    // Swapping content inside an open modal: soft cross-fade instead of a full re-entry.
    els.modalBody.classList.remove('is-swapping');
    void els.modalBody.offsetWidth;
    els.modalBody.classList.add('is-swapping');
  }
  document.body.classList.add('modal-open');
  const firstFocusable = els.modalBody.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
  (firstFocusable || document.getElementById('modal-close-btn'))?.focus({ preventScroll: true });
}

function closeModal() {
  closeActivePicker();
  if (els.modalOverlay.classList.contains('hidden') || els.modalOverlay.classList.contains('is-closing')) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const returnTo = modalReturnFocusEl;
  modalReturnFocusEl = null;
  els.modalOverlay.classList.add('is-closing');
  document.body.classList.remove('modal-open');
  modalCloseTimer = setTimeout(() => {
    els.modalOverlay.classList.add('hidden');
    els.modalOverlay.classList.remove('is-closing');
    els.modalBody.innerHTML = '';
    if (returnTo && returnTo.isConnected && !returnTo.disabled) {
      returnTo.focus({ preventScroll: true });
    }
  }, reduce ? 0 : 180);
}

// Last-input persistence (remembered per user across refreshes; reset only on logout)
function lastInputKey(kind) {
  return `cl_last_input_${state.user?.id || 'anon'}_${kind}`;
}

function loadLastInput(kind) {
  try {
    const raw = localStorage.getItem(lastInputKey(kind));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLastInput(kind, data) {
  try {
    localStorage.setItem(lastInputKey(kind), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function clearAllLastInputs() {
  try {
    const prefix = state.user?.id ? `cl_last_input_${state.user.id}_` : 'cl_last_input_';
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function shiftMonth(yyyyMm, delta) {
  const [y, m] = String(yyyyMm || currentMonthStr()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function getAvailableMonths() {
  return Array.from(
    new Set([
      state.selectedMonth,
      currentMonthStr(),
      ...state.salaries.map((s) => String(s.pay_date || '').slice(0, 7)).filter(Boolean),
      ...state.expenses.map((e) => String(e.expense_date || '').slice(0, 7)).filter(Boolean),
    ])
  ).sort((a, b) => b.localeCompare(a));
}

function getDatePeriods(yyyyMm) {
  const [y, m] = String(yyyyMm).split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const monthName = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long' });
  const pad = (n) => String(n).padStart(2, '0');
  const next = new Date(y, m, 15);
  const nextPay = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-15`;
  return [
    { value: 'first', label: `${monthName} 1-15`, start: `${yyyyMm}-01`, end: `${yyyyMm}-15`, pay: `${yyyyMm}-${pad(lastDay)}` },
    { value: 'second', label: `${monthName} 16-${lastDay}`, start: `${yyyyMm}-16`, end: `${yyyyMm}-${pad(lastDay)}`, pay: nextPay },
  ];
}

function getPeriodDates(yyyyMm, periodKey) {
  const periods = getDatePeriods(yyyyMm);
  const p = periods.find((x) => x.value === periodKey) || periods[0];
  const [y, m] = String(yyyyMm).split('-').map(Number);
  const from = Number(p.start.slice(8, 10));
  const to = Number(p.end.slice(8, 10));
  const out = [];
  for (let d = from; d <= to; d++) {
    out.push({ date: `${yyyyMm}-${String(d).padStart(2, '0')}`, day: d, dow: new Date(y, m - 1, d).getDay() });
  }
  return out;
}

function splitSalaryNotes(raw) {
  const s = String(raw || '');
  const idx = s.indexOf(PAYSLIP_MARK);
  if (idx === -1) return { text: s, details: null };
  let details = null;
  try {
    details = JSON.parse(s.slice(idx + PAYSLIP_MARK.length));
  } catch {
    details = null;
  }
  return { text: s.slice(0, idx).trim(), details };
}

function packSalaryNotes(text, details) {
  const t = String(text || '').trim();
  return `${t ? `${t}\n` : ''}${PAYSLIP_MARK}${JSON.stringify(details)}`;
}

// ============================================================================
// 4. AUTH, DATA SYNC & NAVIGATION
// ============================================================================
function avatarCacheKey(userId) {
  return `cl_avatar_${userId || 'anon'}`;
}

function hydrateUserAvatar(user) {
  if (!user) return user;
  const key = avatarCacheKey(user.id);
  const cached = localStorage.getItem(key);
  if (user.avatar) {
    try { localStorage.setItem(key, user.avatar); } catch {}
    return user;
  }
  const fallback = cached || resolveAvatar(null, user.id).id;
  return { ...user, avatar: fallback };
}

function updateUserUI() {
  if (!state.user) return;
  state.user = hydrateUserAvatar(state.user);
  const av = resolveAvatar(state.user.avatar, state.user.id);
  const svgHtml = avatarSVG(av.id, state.user.id, state.user.full_name);
  els.userName.textContent = state.user.full_name;
  els.userEmail.textContent = state.user.email;
  els.userAvatar.innerHTML = svgHtml;
  if (els.profileMenuAvatar) els.profileMenuAvatar.innerHTML = svgHtml;
}

function closeTopbarMenus() {
  els.quickAddMenu.classList.add('hidden');
  els.quickAddBtn.setAttribute('aria-expanded', 'false');
  els.profileMenu.classList.add('hidden');
  els.profileMenuBtn.setAttribute('aria-expanded', 'false');
  const mp = document.getElementById('dash-month-popover');
  const mt = document.getElementById('dash-month-trigger');
  if (mp) mp.classList.add('hidden');
  if (mt) mt.setAttribute('aria-expanded', 'false');
}

let chatHostEl = null;
let chatMountedUserId = null;

function detachChatHost() {
  if (chatHostEl && chatHostEl.parentNode === els.mainContent) {
    els.mainContent.removeChild(chatHostEl);
  }
  chatView.pauseChatView?.();
}

function resetChatHost() {
  detachChatHost();
  chatView.destroyChatView?.();
  chatHostEl = null;
  chatMountedUserId = null;
}

function mountOrResumeChatView(partnerId = null) {
  if (!state.user) return;
  const needsFreshMount = !chatHostEl || chatMountedUserId !== state.user.id;
  if (needsFreshMount) {
    resetChatHost();
    chatHostEl = document.createElement('div');
    chatHostEl.className = 'chat-view-host';
    chatMountedUserId = state.user.id;
    els.mainContent.replaceChildren(chatHostEl);
    chatView.renderChatView(chatHostEl, state.user, (msg) => toast(msg, 'error'));
  } else {
    if (chatHostEl.parentNode !== els.mainContent) {
      els.mainContent.replaceChildren(chatHostEl);
    }
    chatView.resumeChatView?.();
  }
  if (partnerId != null) {
    chatView.openChatPartner?.(partnerId);
  }
}

let refreshSeq = 0;

function renderAppLoadingSkeleton(preset = state.activeView || 'dashboard') {
  return AppLoader.show(els.mainContent, { preset, mode: 'skeleton' });
}

function renderAppLoadError(message, onRetry) {
  AppLoader.renderError(els.mainContent, {
    title: 'Unable to load your workspace',
    message,
    onRetry,
  });
}

function showAuth() {
  closeModal();
  resetChatHost();
  refreshSeq += 1;
  state.dashboard = null;
  state.salaries = [];
  state.expenses = [];
  state.bulkDelete.activeTab = null;
  state.bulkDelete.selectedIds.clear();
  state.bulkCopy.activeTab = null;
  state.bulkCopy.selectedIds.clear();
  els.appShell.classList.add('hidden');
  els.authScreen.classList.remove('hidden');
  syncQuickChat(null, '');
  syncNotifications(null, '');
  clearInterval(presenceHeartbeatTimer);
  document.title = 'Sign In — ClearLedger';
}

async function enterApp(user) {
  state.user = hydrateUserAvatar(user);
  startPresenceHeartbeat();
  updateUserUI();
  els.authScreen.classList.add('hidden');
  els.appShell.classList.remove('hidden');

  const loadWorkspace = async () => {
    const preset = state.activeView || 'dashboard';
    const res = await AppLoader.wrap(
      els.mainContent,
      async () => {
        await refreshAllData();
      },
      {
        preset,
        mode: 'skeleton',
        minMs: 220,
        errorTitle: 'Unable to load your workspace',
        onRetry: loadWorkspace,
        onError: (err) => {
          if (state.user) toast(err?.message || 'Could not load workspace data.', 'error');
        },
        reveal: true,
      },
    );
    if (res.ok && res.applied && state.user) {
      setView(state.activeView, { skipLoader: true });
    }
  };
  await loadWorkspace();
}

async function refreshAllData() {
  const seq = ++refreshSeq;
  const m = state.selectedMonth;
  const [dash, sal, exp] = await Promise.all([
    apiRequest(`/api/dashboard?month=${encodeURIComponent(m)}`),
    apiRequest('/api/salaries'),
    apiRequest('/api/expenses'),
  ]);
  if (seq !== refreshSeq) return false;
  state.dashboard = dash;
  state.salaries = sal.items || [];
  state.expenses = exp.items || [];
  window.dispatchEvent(new CustomEvent('cl:data', { detail: { salaries: state.salaries, expenses: state.expenses, currency: state.user?.currency || 'PHP' } }));
  return true;
}

let viewSwitchSeq = 0;

// Reflect shell: lets /js/reflect/ run an exit -> swap -> enter transition around every view change.
// Falls straight through to setViewNow() when the shell is absent, so behaviour is unchanged without it.
function setView(view, opts = {}) {
  if (!VIEW_META[view]) view = 'dashboard';
  const hook = window.__rfViewTransition;
  if (typeof hook === 'function' && state.activeView !== view) {
    hook(view, () => setViewNow(view, opts));
    return;
  }
  setViewNow(view, opts);
}

function setViewNow(view, { partnerId = null, skipLoader = false } = {}) {
  if (!VIEW_META[view]) view = 'dashboard';
  const prevView = state.activeView;
  state.activeView = view;
  const seq = ++viewSwitchSeq;

  if (state.bulkDelete.activeTab !== view) {
    state.bulkDelete.activeTab = null;
    state.bulkDelete.selectedIds.clear();
  }
  if (state.bulkCopy.activeTab !== view) {
    state.bulkCopy.activeTab = null;
    state.bulkCopy.selectedIds.clear();
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    const isActive = btn.dataset.view === view;
    btn.classList.toggle('active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  const [title, subtitle] = VIEW_META[view];
  els.pageTitle.textContent = title;
  els.pageSubtitle.textContent = subtitle;
  document.title = `${title} — ClearLedger`;
  closeSidebarMobile();

  syncQuickChat(state.user, view, toast, {
    onExpand: (id) => setView('chat', { partnerId: id }),
  }); // Keep Quick Chat available outside the full Ledger Chat page.
  syncNotifications(state.user, view, toast); // Sidebar badge + "new message / friend request" toasts.

  const selfManagedLoader = view === 'timer' || view === 'chat' || view === 'games';
  const sameView = prevView === view && Boolean(state.dashboard) && !els.mainContent.classList.contains('is-loading');
  if (skipLoader || selfManagedLoader || sameView) {
    renderCurrentView({ partnerId });
    if (!sameView) {
      els.mainContent.classList.remove('view-enter', 'cl-fade-in');
      void els.mainContent.offsetWidth;
      els.mainContent.classList.add('cl-fade-in');
    }
    return;
  }

  // Unified AppLoader transition across Dashboard, Salary, Expenses, Profile & Settings
  if (view !== 'timer') destroyTimerView();
  if (view !== 'games') destroyGamesView(); // release the 3D game (GPU, listeners) when leaving
  if (view !== 'chat') detachChatHost();
  const needsData = !state.dashboard;
  if (needsData) {
    AppLoader.wrap(
      els.mainContent,
      async () => { await refreshAllData(); },
      {
        preset: view,
        mode: 'skeleton',
        minMs: 220,
        errorTitle: `Unable to load ${title}`,
        onRetry: () => setView(view, { partnerId }),
        onError: (err) => toast(err?.message || `Could not load ${title}.`, 'error'),
        reveal: true,
      },
    ).then((res) => {
      if (res.ok && res.applied && seq === viewSwitchSeq && state.activeView === view) {
        renderCurrentView({ partnerId });
      }
    });
    return;
  }

  const token = AppLoader.show(els.mainContent, { preset: view, mode: 'skeleton', minMs: 220 });
  AppLoader.hide(els.mainContent, token, { reveal: true }).then((applied) => {
    if (!applied || seq !== viewSwitchSeq || state.activeView !== view) return;
    renderCurrentView({ partnerId });
  });
}

function closeSidebarMobile() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.classList.add('hidden');
}

function applySidebarCollapsed(collapsed) {
  const isCollapsed = Boolean(collapsed);
  const canCollapse = window.matchMedia('(min-width: 901px)').matches;
  els.appShell.classList.toggle('sidebar-collapsed', isCollapsed);
  if (els.sidebarCollapseBtn) {
    els.sidebarCollapseBtn.setAttribute('aria-expanded', String(!isCollapsed));
  }
  if (els.sidebarBrandBtn) {
    // When the rail is collapsed the logo is the only control that opens it back up.
    const expands = isCollapsed && canCollapse;
    els.sidebarBrandBtn.title = expands ? 'Expand sidebar' : 'Go to Dashboard';
    els.sidebarBrandBtn.setAttribute('aria-label', expands ? 'Expand sidebar' : 'ClearLedger — Go to Dashboard');
  }
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, isCollapsed ? '1' : '0');
  } catch {
    // Ignore storage errors in private browsing modes
  }
}

function initSidebarCollapse() {
  try {
    applySidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
  } catch {
    applySidebarCollapsed(false);
  }
}

function toggleSidebarCollapse() {
  applySidebarCollapsed(!els.appShell.classList.contains('sidebar-collapsed'));
}

function renderCurrentView({ partnerId = null } = {}) {
  if (state.activeView !== 'timer') destroyTimerView(); // stop the timer view's clock when it is hidden
  if (state.activeView !== 'games') destroyGamesView(); // fully unmount the 3D game when leaving Games
  if (state.activeView !== 'chat') detachChatHost();
  switch (state.activeView) {
    case 'dashboard': renderDashboardView(); break;
    case 'salary': renderSalaryView(); break;
    case 'expenses': renderExpensesView(); break;
    case 'chat': mountOrResumeChatView(partnerId); break;
    case 'timer': renderTimerView(els.mainContent, (msg, type = 'error') => toast(msg, type)); break;
    case 'games': renderGamesView(els.mainContent, (msg, type = 'error') => toast(msg, type)); break;
    case 'profile': renderProfileView(); break;
    case 'settings': renderSettingsView(); break;
    default: renderDashboardView();
  }
}

const bulk = createBulkController({
  state,
  container: els.mainContent,
  onRender: renderCurrentView,
  onRefresh: refreshAllData,
  onToast: toast,
});

// ============================================================================
// 5. VIEW 1 — DASHBOARD
// ============================================================================
function renderDashboardView() {
  const d = state.dashboard;
  if (!d) return;

  const m = state.selectedMonth;
  const currency = state.user.currency;
  const goalPct = Number(state.user.savings_goal_pct || 20);
  const availableMonths = getAvailableMonths();

  const monthSalaries = state.salaries.filter((s) => (s.pay_date || '').startsWith(m));
  const monthExpenses = state.expenses.filter((e) => (e.expense_date || '').startsWith(m));

  const netPay = round2(monthSalaries.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0));
  const grossPay = round2(monthSalaries.reduce((sum, s) => sum + (Number(s.gross_pay) || 0), 0));
  const totalExpenses = round2(monthExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0));
  const remainingCash = round2(netPay - totalExpenses);

  const spentPct = netPay > 0 ? Math.round((totalExpenses / netPay) * 100) : (totalExpenses > 0 ? 100 : 0);
  const savedPct = netPay > 0 ? Math.round((Math.max(0, remainingCash) / netPay) * 100) : 0;
  const barSpentPct = Math.min(100, Math.max(0, spentPct));
  const barSavedPct = netPay > 0 ? Math.max(0, 100 - barSpentPct) : 0;
  const goalMarkerLeft = Math.min(96, Math.max(4, 100 - goalPct));
  const statusTone = remainingCash < 0 ? 'crimson' : (savedPct >= goalPct ? 'emerald' : 'amber');
  const statusLabel = remainingCash < 0
    ? 'Over monthly net pay'
    : (netPay > 0 ? `${savedPct}% of net retained` : 'No payslips logged');

  const recentActivity = [
    ...monthSalaries.map((s) => ({
      date: s.pay_date,
      type: 'Salary',
      title: s.period_label,
      meta: s.employer || s.pay_frequency || 'Payslip',
      amount: Number(s.net_pay) || 0,
      direction: 'in',
    })),
    ...monthExpenses.map((e) => ({
      date: e.expense_date,
      type: 'Expense',
      title: e.description,
      meta: e.category,
      amount: Number(e.amount) || 0,
      direction: 'out',
    })),
  ]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 8);

  const monthsWithData = new Set([
    ...state.salaries.map((s) => String(s.pay_date || '').slice(0, 7)).filter(Boolean),
    ...state.expenses.map((e) => String(e.expense_date || '').slice(0, 7)).filter(Boolean),
  ]);

  els.mainContent.innerHTML = `
    <div class="dash-toolbar">
      <div class="month-picker-wrap">
        <div class="month-stepper" role="group" aria-label="Select month">
          <button type="button" id="dash-month-prev" class="month-step-btn" title="Previous month" aria-label="Previous month">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          <button type="button" id="dash-month-trigger" class="month-trigger" aria-haspopup="true" aria-expanded="false">
            <span>${escapeHtml(formatMonthLabel(m))}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          <button type="button" id="dash-month-next" class="month-step-btn" title="Next month" aria-label="Next month">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6" /></svg>
          </button>
        </div>
        <div id="dash-month-popover" class="month-popover hidden" role="dialog" aria-label="Choose month"></div>
      </div>
      <a href="/api/export/xlsx" class="btn btn-outline btn-sm">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
        <span>Export .xlsx</span>
      </a>
    </div>

    <!-- Unified Mercury-Style Financial Snapshot Banner -->
    <section class="verdict-panel" aria-label="Monthly cash flow summary">
      <div class="verdict-primary">
        <div class="verdict-eyebrow">
          <span class="verdict-kicker">Remaining Cash Flow</span>
          <span class="verdict-status">
            <span class="status-dot ${statusTone}"></span>
            <span>${escapeHtml(statusLabel)}</span>
          </span>
        </div>
        <div class="verdict-amount ${remainingCash < 0 ? 'text-crimson' : ''}">${escapeHtml(money(remainingCash))}</div>
        <div class="verdict-runway">
          <div class="runway-bar" title="Expenses (${spentPct}%) vs. Saved (${savedPct}%) · Goal: ${goalPct}% saved">
            <span class="runway-spent" style="width:${barSpentPct}%"></span>
            <span class="runway-saved" style="width:${barSavedPct}%"></span>
            <span class="runway-goal-tick" style="left:${goalMarkerLeft}%" title="Savings goal (${goalPct}%)"></span>
          </div>
          <div class="runway-meta">
            <span><i class="status-dot crimson"></i>${spentPct}% spent</span>
            <span><i class="status-dot emerald"></i>${savedPct}% saved</span>
            <span class="runway-goal-label">Goal ${goalPct}%</span>
          </div>
        </div>
      </div>

      <div class="verdict-metrics">
        <div class="verdict-metric">
          <span class="verdict-kicker">Monthly Net Pay</span>
          <div class="verdict-metric-val">${escapeHtml(money(netPay))}</div>
          <div class="verdict-metric-sub">${monthSalaries.length} payslip${monthSalaries.length === 1 ? '' : 's'} · Gross ${escapeHtml(money(grossPay))}</div>
        </div>
        <div class="verdict-metric">
          <span class="verdict-kicker">Monthly Expenses</span>
          <div class="verdict-metric-val">${escapeHtml(money(totalExpenses))}</div>
          <div class="verdict-metric-sub">${monthExpenses.length} ${monthExpenses.length === 1 ? 'entry' : 'entries'} · ${spentPct}% of net pay</div>
        </div>
      </div>
    </section>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">6-Month Cash Flow</h3>
          <button type="button" class="btn-inline-nav" data-goto="salary">Salary register &rarr;</button>
        </div>
        <div class="card-body">
          ${renderCashFlowChart(d.trend, currency)}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Spending by Category</h3>
          <button type="button" class="btn-inline-nav" data-goto="expenses">All expenses &rarr;</button>
        </div>
        <div class="card-body">
          ${renderExpenseDonut(d.expense_by_category, currency)}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Recent Ledger</h3>
        <span class="card-meta-mono">${escapeHtml(formatMonthLabel(m))}</span>
      </div>
      <div class="card-body card-body-flush">
        ${
          recentActivity.length
            ? `<div class="ledger-feed">
                ${recentActivity
                  .map((a) => {
                    const isIncome = a.direction === 'in';
                    return `
                    <div class="ledger-feed-row">
                      <span class="status-dot ${isIncome ? 'emerald' : 'crimson'}" aria-hidden="true"></span>
                      <div class="ledger-feed-main">
                        <strong>${escapeHtml(a.title)}</strong>
                        <span>${escapeHtml(a.meta)}</span>
                      </div>
                      <span class="ledger-feed-date">${escapeHtml(formatDate(a.date))}</span>
                      <div class="ledger-feed-amt ${isIncome ? 'text-emerald' : ''}">${isIncome ? '+' : '-'}${escapeHtml(money(a.amount))}</div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : '<div class="empty-state"><strong>No entries for this month</strong>Use "+ Quick Entry" above to record a payslip or expense.</div>'
        }
      </div>
    </div>
  `;

  async function selectDashboardMonth(nextMonth) {
    if (!nextMonth || nextMonth === state.selectedMonth) return;
    const prevMonth = state.selectedMonth;
    state.selectedMonth = nextMonth;
    const res = await AppLoader.wrap(
      els.mainContent,
      () => refreshAllData(),
      {
        preset: 'dashboard',
        mode: 'skeleton',
        minMs: 220,
        renderError: false,
        reveal: true,
        onError: (err) => {
          if (state.selectedMonth === nextMonth) state.selectedMonth = prevMonth;
          toast(err?.message || 'Could not switch month.', 'error');
        },
      },
    );
    if (state.activeView !== 'dashboard') return;
    // Success paints the new month; a failed switch puts the previous month back on screen.
    if ((res.ok && res.value) || (!res.ok && res.applied)) renderDashboardView();
  }

  const mpTrigger = document.getElementById('dash-month-trigger');
  const mpPopover = document.getElementById('dash-month-popover');
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nowMonthKey = currentMonthStr();
  let pickerYear = Number(String(m).slice(0, 4)) || new Date().getFullYear();

  function renderMonthPopover() {
    const cells = SHORT_MONTHS.map((label, idx) => {
      const key = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`;
      const isSelected = key === m;
      const isCurrent = key === nowMonthKey;
      const hasData = monthsWithData.has(key);
      return `
        <button type="button" class="mp-cell ${isSelected ? 'active' : ''} ${isCurrent ? 'is-current' : ''}" data-mp-month="${key}">
          <span>${label}</span>
          ${hasData ? '<i class="mp-dot" aria-hidden="true"></i>' : ''}
        </button>`;
    }).join('');

    mpPopover.innerHTML = `
      <div class="mp-head">
        <button type="button" class="mp-year-btn" data-mp-year="-1" aria-label="Previous year">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <span class="mp-year-label">${pickerYear}</span>
        <button type="button" class="mp-year-btn" data-mp-year="1" aria-label="Next year">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>
      <div class="mp-grid">${cells}</div>
      <div class="mp-footer">
        <span class="mp-legend"><i class="mp-dot"></i> Has entries</span>
        <button type="button" class="btn-inline-nav" id="mp-today-btn">This Month</button>
      </div>
    `;

    mpPopover.querySelectorAll('[data-mp-year]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pickerYear += Number(btn.dataset.mpYear);
        renderMonthPopover();
      });
    });

    mpPopover.querySelectorAll('[data-mp-month]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTopbarMenus();
        selectDashboardMonth(btn.dataset.mpMonth);
      });
    });

    const todayBtn = document.getElementById('mp-today-btn');
    if (todayBtn) {
      todayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTopbarMenus();
        selectDashboardMonth(nowMonthKey);
      });
    }
  }

  mpTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpening = mpPopover.classList.contains('hidden');
    closeTopbarMenus();
    if (isOpening) {
      pickerYear = Number(String(m).slice(0, 4)) || new Date().getFullYear();
      renderMonthPopover();
      mpPopover.classList.remove('hidden');
      mpTrigger.setAttribute('aria-expanded', 'true');
    }
  });
  mpPopover.addEventListener('click', (e) => e.stopPropagation());

  document.getElementById('dash-month-prev').addEventListener('click', () => {
    selectDashboardMonth(shiftMonth(m, -1));
  });
  document.getElementById('dash-month-next').addEventListener('click', () => {
    selectDashboardMonth(shiftMonth(m, 1));
  });

  els.mainContent.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.goto));
  });
}

// ============================================================================
// 6. VIEW 2 — SALARY & BASIC PAY
// ============================================================================
function renderSalaryView() {
  const sum = (arr, key) => arr.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const delMode = bulk.isBulkMode('salary');
  const copyMode = bulk.isBulkCopyMode('salary');
  const selecting = delMode || copyMode;
  const salaryIds = state.salaries.map((r) => r.id);

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Salary &amp; Payslip Register</h3>
          <p class="card-subtitle">Complete history of basic pay, allowances, bonuses, and payroll deductions</p>
        </div>
        <div class="header-actions">
          ${bulk.renderCopyControls('salary', salaryIds.length)}
          ${bulk.renderDeleteControls('salary', salaryIds.length)}
          <button type="button" class="btn btn-primary" id="add-salary-btn">+ Add Salary / Payslip</button>
        </div>
      </div>

      <div class="table-wrap">
        ${
          state.salaries.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${
                    delMode
                      ? '<th data-nosort class="col-check"><input type="checkbox" data-bulk-master="salary" aria-label="Select all salaries" /></th>'
                      : copyMode
                        ? '<th data-nosort class="col-check"><input type="checkbox" data-copy-master="salary" aria-label="Select all salaries to copy" /></th>'
                        : ''
                  }
                  <th>Pay Date</th>
                  <th>Period &amp; Employer</th>
                  <th class="num">Basic Pay</th>
                  <th class="num">Allowances</th>
                  <th class="num">Gross Pay</th>
                  <th class="num">Deductions</th>
                  <th class="num">Net Pay</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${state.salaries
                  .map((r) => {
                    const extras = Number(r.allowances) + Number(r.overtime_pay) + Number(r.bonuses) + Number(r.other_income);
                    return `
                    <tr>
                      ${
                        delMode
                          ? `<td><input type="checkbox" data-bulk-cb="salary" data-bulk-id="${r.id}" ${state.bulkDelete.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary" /></td>`
                          : copyMode
                            ? `<td><input type="checkbox" data-copy-cb="salary" data-copy-id="${r.id}" ${state.bulkCopy.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary to copy" /></td>`
                            : ''
                      }
                      <td><strong>${escapeHtml(formatDate(r.pay_date))}</strong><div class="cell-sub">${escapeHtml(r.pay_frequency)}</div></td>
                      <td><strong>${escapeHtml(r.period_label)}</strong><div class="cell-sub">${escapeHtml(r.employer || '—')}</div></td>
                      <td class="num">${escapeHtml(money(r.basic_pay))}</td>
                      <td class="num">${escapeHtml(money(extras))}</td>
                      <td class="num"><strong>${escapeHtml(money(r.gross_pay))}</strong></td>
                      <td class="num text-crimson">-${escapeHtml(money(r.total_deductions))}</td>
                      <td class="num text-emerald"><strong>${escapeHtml(money(r.net_pay))}</strong></td>
                      <td class="num">
                        <div class="row-actions">
                          <button type="button" class="btn btn-ghost btn-sm" data-slip="${r.id}">Payslip</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-salary="${r.id}">Edit</button>
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="${selecting ? 3 : 2}">All Recorded Payroll Totals (${state.salaries.length} entries)</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay') - sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay')))}</td>
                  <td class="num text-crimson">-${escapeHtml(money(sum(state.salaries, 'total_deductions')))}</td>
                  <td class="num text-emerald">${escapeHtml(money(sum(state.salaries, 'net_pay')))}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>`
            : '<div class="empty-state"><strong>No salary records yet</strong>Click "+ Add Salary / Payslip" to record your basic pay and deductions.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('add-salary-btn').addEventListener('click', () => openSalaryModal());
  bulk.bindCopyControls('salary', state.salaries);
  bulk.bindDeleteControls('salary', salaryIds);

  els.mainContent.querySelectorAll('[data-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(btn.dataset.slip));
      if (rec) openPayslipPreview(rec);
    });
  });

  els.mainContent.querySelectorAll('[data-edit-salary]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(btn.dataset.editSalary));
      if (rec) openSalaryModal(rec);
    });
  });
}

function openPayslipPreview(r) {
  const { text: noteText, details } = splitSalaryNotes(r.notes);
  const n = (v) => Number(v) || 0;

  let earnRows;
  let dedRows;
  let bonusRows;

  if (details) {
    const factor = salaryFactor(details.earnings?.days);
    const ver = details.v || 1;
    const amountOf = (f, v, group) => {
      const mult =
        ver >= 4 ? f.multiply
        : ver === 3 ? (group === 'earnings' && !f.count) || f.multiply
        : ver === 2 ? (group === 'earnings' && !f.count) || group === 'bonuses'
        : false;
      return mult ? round2(n(v) * factor) : n(v);
    };
    const pick = (group) =>
      PAYSLIP_FIELDS[group]
        .filter((f) => !f.count && n(details[group]?.[f.key]) !== 0)
        .map((f) => [f.label, amountOf(f, details[group][f.key], group)]);

    earnRows = pick('earnings');
    dedRows = pick('deductions');
    bonusRows = pick('bonuses');
  } else {
    earnRows = [
      ['Basic Pay', n(r.basic_pay)],
      ['Allowances', n(r.allowances)],
      ['Overtime Pay', n(r.overtime_pay)],
      ['Other Income', n(r.other_income)],
    ].filter(([, v]) => v !== 0);

    dedRows = [
      ['Withholding Tax', n(r.tax_deduction)],
      ['Statutory Contributions', n(r.statutory_deduction)],
      ['Loan Payroll Deduction', n(r.loan_deduction)],
      ['Other Deductions', n(r.other_deduction)],
    ].filter(([, v]) => v !== 0);

    bonusRows = [['Bonuses', n(r.bonuses)]].filter(([, v]) => v !== 0);
  }

  const totalBonus = n(r.bonuses);
  const totalEarnings = n(r.gross_pay) - totalBonus;
  const totalDed = n(r.total_deductions);
  const netPay = totalEarnings - totalDed;
  const finalPay = n(r.net_pay);

  const rowsHtml = (rows) =>
    rows.length
      ? rows.map(([label, v]) => `<div class="budget-row-top"><span>${escapeHtml(label)}</span><strong class="num">${escapeHtml(money(v))}</strong></div>`).join('')
      : '<div class="cell-sub">—</div>';

  const daysWorked = n(details?.earnings?.days);
  const absentCount = Array.isArray(details?.absent) ? details.absent.length : 0;
  const dutyCount = Array.isArray(details?.weekendDuty) ? details.weekendDuty.length : 0;

  openModal(
    `Payslip Statement — ${r.period_label}`,
    `
    <div class="payslip-sheet">
      <div class="payslip-head">
        <div>
          <strong class="payslip-employer">${escapeHtml(r.employer || state.user.full_name)}</strong>
          <div class="cell-sub">Employee: ${escapeHtml(state.user.full_name)} • ${escapeHtml(r.pay_frequency)}${daysWorked ? ` • Days: ${escapeHtml(String(daysWorked))}` : ''}${absentCount ? ` • Absent: ${absentCount}` : ''}${dutyCount ? ` • Weekend duty: ${dutyCount}` : ''}</div>
        </div>
        <div class="payslip-head-right">
          <div class="badge badge-emerald">Pay Date: ${escapeHtml(formatDate(r.pay_date))}</div>
          <div class="cell-sub">${escapeHtml(r.period_label)}</div>
        </div>
      </div>

      <div class="grid-equal-2 payslip-grid">
        <div>
          <div class="payslip-section-title text-emerald">Basic Pay + Other Income</div>
          ${rowsHtml(earnRows)}
          <div class="budget-row-top payslip-subtotal">
            <strong>Total Earnings</strong><strong class="num">${escapeHtml(money(totalEarnings))}</strong>
          </div>
        </div>
        <div>
          <div class="payslip-section-title text-crimson">Deductions</div>
          ${rowsHtml(dedRows)}
          <div class="budget-row-top payslip-subtotal">
            <strong>Total Deduction</strong><strong class="num text-crimson">-${escapeHtml(money(totalDed))}</strong>
          </div>
        </div>
      </div>

      <div class="payslip-bonuses">
        <div class="payslip-section-title text-indigo">Bonuses</div>
        ${rowsHtml(bonusRows)}
        <div class="budget-row-top payslip-subtotal">
          <strong>Total Bonus</strong><strong class="num">${escapeHtml(money(totalBonus))}</strong>
        </div>
      </div>

      <div class="budget-row-top payslip-net-row">
        <strong>NET PAY</strong><strong class="num text-emerald">${escapeHtml(money(netPay))}</strong>
      </div>

      <div class="payslip-total-bar">
        <span>FINAL PAY</span>
        <strong class="num">${escapeHtml(money(finalPay))}</strong>
      </div>
      ${noteText ? `<p class="cell-sub payslip-notes">Notes: ${escapeHtml(noteText)}</p>` : ''}
    </div>

    <div class="modal-footer no-print">
      <button type="button" class="btn btn-outline" id="print-slip-btn">Print Payslip</button>
      <button type="button" class="btn btn-primary" id="close-slip-ok">Done</button>
    </div>
    `,
    { wide: true }
  );

  document.getElementById('print-slip-btn').addEventListener('click', () => window.print());
  document.getElementById('close-slip-ok').addEventListener('click', closeModal);
}

function openSalaryModal(existing = null, { ignoreSaved = false } = {}) {
  const isEdit = Boolean(existing);
  const saved = !isEdit && !ignoreSaved ? loadLastInput('salary') : null;
  const parsed = existing ? splitSalaryNotes(existing.notes) : { text: '', details: null };

  const baseDate = existing?.pay_date || saved?.pay_date || todayStr();
  const startMonth = parsed.details?.month || saved?.month || (existing ? String(baseDate).slice(0, 7) : state.selectedMonth);
  const dayNum = Number(String(baseDate).slice(8, 10)) || new Date().getDate();
  const startPeriod = parsed.details?.period || saved?.period || (existing ? (dayNum <= 15 ? 'first' : 'second') : (new Date().getDate() <= 15 ? 'first' : 'second'));

  const vals = { earnings: {}, deductions: {}, bonuses: {} };
  if (parsed.details) {
    ['earnings', 'deductions', 'bonuses'].forEach((g) => Object.assign(vals[g], parsed.details[g] || {}));
    const savedVer = parsed.details.v || 1;
    if (savedVer === 2 || savedVer === 3) {
      const f2 = salaryFactor(parsed.details.earnings?.days);
      const toFull = (group) =>
        PAYSLIP_FIELDS[group].forEach((f) => {
          if (!f.count && !f.multiply && Number(vals[group][f.key])) {
            vals[group][f.key] = round2(Number(vals[group][f.key]) * f2);
          }
        });
      toFull('earnings');
      if (savedVer === 2) toFull('bonuses');
    }
    if (savedVer < 2) {
      const oldDays = Number(parsed.details.earnings?.days) || 0;
      if (oldDays > 0) {
        ['earnings', 'bonuses'].forEach((g) => {
          PAYSLIP_FIELDS[g].forEach((f) => {
            if (f.multiply && Number(vals[g][f.key])) {
              vals[g][f.key] = Math.round((Number(vals[g][f.key]) / oldDays) * 10000) / 10000;
            }
          });
        });
      }
    }
  } else if (existing) {
    Object.assign(vals.earnings, {
      basicPay: existing.basic_pay,
      riceAllowance: existing.allowances,
      otPay: existing.overtime_pay,
      adjustment: existing.other_income,
    });
    Object.assign(vals.deductions, {
      withholdingTax: existing.tax_deduction,
      statutory: existing.statutory_deduction,
      sssLoan: existing.loan_deduction,
      lateUtOb: existing.other_deduction,
    });
    Object.assign(vals.bonuses, { attendanceBonus: existing.bonuses });
  } else if (saved) {
    ['earnings', 'deductions', 'bonuses'].forEach((g) => Object.assign(vals[g], saved[g] || {}));
  }

  const d = {
    pay_date: existing?.pay_date || saved?.pay_date || '',
    pay_frequency: existing?.pay_frequency || saved?.pay_frequency || state.user.pay_frequency || 'Semi-Monthly',
    employer: existing?.employer || saved?.employer || '',
    notes: isEdit ? (parsed.text || '') : (saved?.notes || ''),
  };

  const periodOptionsHtml = (month, selected) =>
    getDatePeriods(month)
      .map((p) => `<option value="${p.value}" data-pay="${p.pay}" ${p.value === selected ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
      .join('');

  const initialPeriods = getDatePeriods(startMonth);
  const dutyDates = new Set(parsed.details?.weekendDuty || saved?.weekendDuty || []);
  const offSet = new Set(parsed.details?.absent || saved?.absent || []);
  getPeriodDates(startMonth, startPeriod).forEach((x) => {
    if ((x.dow === 0 || x.dow === 6) && !dutyDates.has(x.date)) offSet.add(x.date);
  });
  const initialPayDate = d.pay_date || (initialPeriods.find((p) => p.value === startPeriod) || initialPeriods[0]).pay;

  const fieldHtml = (group, f) => {
    const raw = vals[group][f.key];
    const v = Number(raw) ? raw : '';
    const attrs = f.count ? 'step="1" min="0"' : group === 'earnings' && f.key === 'adjustment' ? 'step="0.01"' : 'step="0.01" min="0"';
    const hint = f.multiply ? `<div class="hint-line" data-hint="${f.key}"></div>` : '';
    return `<div class="form-group"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label><input type="number" ${attrs} name="${f.key}" placeholder="${f.count ? '0' : '0.00'}" ${f.required ? 'required' : ''} value="${v}" />${hint}</div>`;
  };

  const groupHtml = (group) => {
    const list = PAYSLIP_FIELDS[group];
    let out = '';
    for (let i = 0; i < list.length; i += 3) {
      out += `<div class="form-row-3">${list.slice(i, i + 3).map((f) => fieldHtml(group, f)).join('')}</div>`;
    }
    return out;
  };

  openModal(
    isEdit ? 'Edit Salary Record' : 'Add Salary / Payslip',
    `
    <form id="salary-form">
      <div class="form-row-3">
        <div class="form-group"><label>Month</label><input type="month" id="sal-month" required value="${escapeHtml(startMonth)}" /></div>
        <div class="form-group"><label>Date Period</label>
          <select name="date_period" id="sal-period" required>${periodOptionsHtml(startMonth, startPeriod)}</select>
        </div>
        <div class="form-group"><label>Pay Date</label><input type="date" name="pay_date" required value="${escapeHtml(initialPayDate)}" /></div>
      </div>

      <div class="form-row-2">
        <div class="form-group"><label>Pay Frequency</label>
          <select name="pay_frequency">
            ${[...PAY_FREQUENCIES, 'Freelance / Project']
              .map((o) => `<option ${d.pay_frequency === o ? 'selected' : ''}>${o}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group"><label>Employer / Source</label><input type="text" name="employer" placeholder="Company or Client Name" value="${escapeHtml(d.employer)}" /></div>
      </div>

      <div class="form-section-title">Attendance <span>— a ticked day is not worked. Untick Sat/Sun for weekend duty; tick a weekday if absent.</span></div>
      <div id="sal-attendance"></div>
      <div id="sal-attendance-sum" class="cell-sub attendance-sum"></div>

      <div class="form-section-title text-emerald">Basic Pay + Other Income <span>— Basic Pay and Rice Allowance are multiplied by Days</span></div>
      ${groupHtml('earnings')}

      <div class="form-section-title text-crimson">Deductions</div>
      ${groupHtml('deductions')}

      <div class="form-section-title text-indigo">Bonuses <span>— Attendance Bonus is multiplied by Days</span></div>
      ${groupHtml('bonuses')}

      <div class="summary-strip">
        <div><span>Total Earnings</span><strong id="sal-prev-gross">${escapeHtml(money(0))}</strong></div>
        <div><span>Total Deduction</span><strong id="sal-prev-ded" class="text-crimson">${escapeHtml(money(0))}</strong></div>
        <div><span>Final Pay</span><strong id="sal-prev-final" class="text-emerald">${escapeHtml(money(0))}</strong></div>
      </div>

      <div class="form-group"><label>Notes</label><input type="text" name="notes" placeholder="Optional payroll remarks" value="${escapeHtml(d.notes)}" /></div>

      <div class="modal-footer">
        ${!isEdit && saved ? '<button type="button" class="btn btn-ghost btn-clear-left" id="sal-clear-last">Clear Fields</button>' : ''}
        <button type="button" class="btn btn-outline" id="sal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="sal-submit">${isEdit ? 'Save Changes' : 'Save Payslip'}</button>
      </div>
    </form>
    `,
    { wide: true }
  );

  const form = document.getElementById('salary-form');
  const monthEl = document.getElementById('sal-month');
  const periodEl = document.getElementById('sal-period');
  const isWeekend = (x) => x.dow === 0 || x.dow === 6;

  const syncPayDate = () => {
    const pay = periodEl.selectedOptions[0]?.dataset.pay;
    if (pay) form.elements.pay_date.value = pay;
  };

  const resetOffDays = () => {
    offSet.clear();
    getPeriodDates(monthEl.value, periodEl.value).forEach((x) => {
      if (isWeekend(x)) offSet.add(x.date);
    });
  };

  const recalc = () => {
    const fd = new FormData(form);
    const days = Number(form.elements.days.value) || 0;
    const factor = salaryFactor(days);
    const amt = (f) => (Number(fd.get(f.key)) || 0) * (f.multiply ? factor : 1);
    const sumGroup = (group) => PAYSLIP_FIELDS[group].filter((f) => !f.count).reduce((s, f) => s + amt(f), 0);

    const earnings = sumGroup('earnings');
    const deductions = sumGroup('deductions');
    const bonus = sumGroup('bonuses');

    form.querySelectorAll('[data-hint]').forEach((el) => {
      const rate = Number(form.elements[el.dataset.hint].value) || 0;
      el.textContent = rate ? `× ${factor} = ${money(rate * factor)}${days > 0 ? '' : ' (enter Days)'}` : '';
    });

    document.getElementById('sal-prev-gross').textContent = money(earnings + bonus);
    document.getElementById('sal-prev-ded').textContent = money(deductions);
    document.getElementById('sal-prev-final').textContent = money(earnings - deductions + bonus);
  };

  const updateAttendance = (setDays) => {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const weekdays = dates.filter((x) => !isWeekend(x)).length;
    const absent = dates.filter((x) => !isWeekend(x) && offSet.has(x.date)).length;
    const duty = dates.filter((x) => isWeekend(x) && !offSet.has(x.date)).length;
    const working = weekdays - absent + duty;
    if (setDays) form.elements.days.value = working;
    document.getElementById('sal-attendance-sum').textContent =
      `${weekdays} weekdays − ${absent} absent${duty ? ` + ${duty} weekend duty` : ''} = ${working} day(s)`;
    recalc();
  };

  const renderAttendance = () => {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const head = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      .map((name) => `<div class="attendance-head">${name}</div>`)
      .join('');
    const lead = '<div></div>'.repeat(dates[0]?.dow || 0);
    const cells = dates
      .map((x) => {
        const on = offSet.has(x.date);
        const weekend = isWeekend(x);
        let stateCls = '';
        let tag = '';
        if (weekend && on) { stateCls = 'is-off'; tag = 'Off'; }
        else if (weekend && !on) { stateCls = 'is-duty'; tag = 'Duty'; }
        else if (on) { stateCls = 'is-absent'; tag = 'Absent'; }
        return `<label class="attendance-day ${stateCls}">
          <span>${x.day}</span><input type="checkbox" data-off="${x.date}" ${on ? 'checked' : ''} /><span class="attendance-tag">${tag}</span>
        </label>`;
      })
      .join('');

    const box = document.getElementById('sal-attendance');
    box.innerHTML = `<div class="attendance-grid">${head}${lead}${cells}</div>`;
    box.querySelectorAll('[data-off]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) offSet.add(cb.dataset.off);
        else offSet.delete(cb.dataset.off);
        renderAttendance();
        updateAttendance(true);
      });
    });
  };

  monthEl.addEventListener('change', () => {
    if (!monthEl.value) return;
    periodEl.innerHTML = periodOptionsHtml(monthEl.value, periodEl.value || 'first');
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });

  periodEl.addEventListener('change', () => {
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });

  form.addEventListener('input', recalc);
  form.addEventListener('change', recalc);
  document.getElementById('sal-cancel').addEventListener('click', closeModal);
  const salClearBtn = document.getElementById('sal-clear-last');
  if (salClearBtn) salClearBtn.addEventListener('click', () => openSalaryModal(null, { ignoreSaved: true }));

  renderAttendance();
  updateAttendance(!(isEdit || Boolean(saved)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('sal-submit');
    await withBusyButton(submitBtn, 'Saving...', async () => {
      const fd = new FormData(form);
      const factor = salaryFactor(fd.get('days'));

      const periodDates = getPeriodDates(monthEl.value, periodEl.value);
      const details = {
        v: 4,
        month: monthEl.value,
        period: periodEl.value,
        absent: periodDates.filter((x) => !isWeekend(x) && offSet.has(x.date)).map((x) => x.date),
        weekendDuty: periodDates.filter((x) => isWeekend(x) && !offSet.has(x.date)).map((x) => x.date),
        earnings: {},
        deductions: {},
        bonuses: {},
      };

      const rolled = {
        basic_pay: 0, allowances: 0, overtime_pay: 0, bonuses: 0, other_income: 0,
        tax_deduction: 0, statutory_deduction: 0, loan_deduction: 0, other_deduction: 0,
      };

      Object.entries(PAYSLIP_FIELDS).forEach(([group, list]) => {
        list.forEach((f) => {
          const v = Number(fd.get(f.key)) || 0;
          if (v !== 0) details[group][f.key] = v;
          if (f.roll) rolled[f.roll] += f.multiply ? v * factor : v;
        });
      });
      Object.keys(rolled).forEach((k) => { rolled[k] = round2(rolled[k]); });

      const payload = {
        pay_date: fd.get('pay_date'),
        pay_frequency: fd.get('pay_frequency'),
        period_label: periodEl.selectedOptions[0]?.textContent?.trim() || '',
        employer: String(fd.get('employer') || '').trim(),
        ...rolled,
        notes: packSalaryNotes(fd.get('notes'), details),
      };

      try {
        if (isEdit) {
          await apiRequest(`/api/salaries/${existing.id}`, { method: 'PUT', body: payload });
          toast('Salary record updated');
        } else {
          await apiRequest('/api/salaries', { method: 'POST', body: payload });
          saveLastInput('salary', {
            month: monthEl.value,
            period: periodEl.value,
            pay_date: fd.get('pay_date'),
            pay_frequency: fd.get('pay_frequency'),
            employer: String(fd.get('employer') || '').trim(),
            absent: details.absent,
            weekendDuty: details.weekendDuty,
            earnings: details.earnings,
            deductions: details.deductions,
            bonuses: details.bonuses,
            notes: String(fd.get('notes') || '').trim(),
          });
          toast('Salary record added');
        }
        await refreshAllData();
        closeModal();
        renderCurrentView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ============================================================================
// 7. VIEW 3 — MONTHLY EXPENSES (FOCUS-SAFE SEARCH & FILTERING)
// ============================================================================
function getFilteredExpenses() {
  const m = state.selectedMonth;
  const f = state.filters;
  const scoped = f.expenseScope === 'month'
    ? state.expenses.filter((e) => (e.expense_date || '').startsWith(m))
    : state.expenses;

  return scoped.filter((e) => {
    if (f.expenseCategory !== 'All' && e.category !== f.expenseCategory) return false;
    if (f.expenseSearch) {
      const q = f.expenseSearch.toLowerCase();
      if (
        !(e.description || '').toLowerCase().includes(q) &&
        !(e.merchant || '').toLowerCase().includes(q) &&
        !(e.category || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });
}

function renderExpenseLedgerSection() {
  const filtered = getFilteredExpenses();
  const delMode = bulk.isBulkMode('expenses');
  const copyMode = bulk.isBulkCopyMode('expenses');

  const subtitleEl = document.getElementById('exp-ledger-subtitle');
  if (subtitleEl) {
    const total = filtered.reduce((s, e) => s + Number(e.amount), 0);
    subtitleEl.textContent = `Showing ${filtered.length} entries totaling ${money(total)}`;
  }

  const actionsEl = document.getElementById('exp-ledger-actions');
  if (actionsEl) {
    actionsEl.innerHTML = `
      ${bulk.renderCopyControls('expenses', filtered.length)}
      ${bulk.renderDeleteControls('expenses', filtered.length)}
      <button type="button" class="btn btn-primary" id="add-expense-btn">+ Log Expense</button>
    `;
    document.getElementById('add-expense-btn').addEventListener('click', () => openExpenseModal());
  }

  const wrapEl = document.getElementById('exp-table-wrap');
  if (!wrapEl) return;

  wrapEl.innerHTML = filtered.length
    ? `<table class="ledger-table">
        <thead>
          <tr>
            ${
              delMode
                ? '<th data-nosort class="col-check"><input type="checkbox" data-bulk-master="expenses" aria-label="Select all expenses" /></th>'
                : copyMode
                  ? '<th data-nosort class="col-check"><input type="checkbox" data-copy-master="expenses" aria-label="Select all expenses to copy" /></th>'
                  : ''
            }
            <th>Date</th>
            <th>Description &amp; Merchant</th>
            <th>Category</th>
            <th>Payment Method</th>
            <th class="num">Amount</th>
            <th class="num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map(
              (e) => `
            <tr>
              ${
                delMode
                  ? `<td><input type="checkbox" data-bulk-cb="expenses" data-bulk-id="${e.id}" ${state.bulkDelete.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense" /></td>`
                  : copyMode
                    ? `<td><input type="checkbox" data-copy-cb="expenses" data-copy-id="${e.id}" ${state.bulkCopy.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense to copy" /></td>`
                    : ''
              }
              <td class="col-date">${escapeHtml(formatDate(e.expense_date))}</td>
              <td>
                <strong>${escapeHtml(e.description)}</strong>
                ${e.is_recurring ? '<span class="badge badge-indigo badge-inline">Recurring</span>' : ''}
                <div class="cell-sub">${escapeHtml(e.merchant || e.notes || '—')}</div>
              </td>
              <td><span class="badge badge-neutral">${escapeHtml(e.category)}</span></td>
              <td>${escapeHtml(e.payment_method)}</td>
              <td class="num text-crimson"><strong>${escapeHtml(money(e.amount))}</strong></td>
              <td class="num">
                <div class="row-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-edit-exp="${e.id}">Edit</button>
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
    : '<div class="empty-state"><strong>No matching expenses</strong>Try changing your filters or click "+ Log Expense".</div>';

  bulk.bindCopyControls('expenses', filtered);
  bulk.bindDeleteControls('expenses', filtered.map((e) => e.id));

  wrapEl.querySelectorAll('[data-edit-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.expenses.find((x) => x.id === Number(btn.dataset.editExp));
      if (rec) openExpenseModal(rec);
    });
  });
}

function renderExpensesView() {
  const m = state.selectedMonth;
  const f = state.filters;

  const monthAll = state.expenses.filter((e) => (e.expense_date || '').startsWith(m));
  const monthSalaries = state.salaries.filter((s) => (s.pay_date || '').startsWith(m));
  const cutoffs = getDatePeriods(m).map((p) => {
    const recs = monthSalaries
      .filter((s) => {
        const d = String(s.pay_date || '').slice(0, 10);
        return d >= p.start && d <= p.end;
      })
      .sort((a, b) => String(a.pay_date).localeCompare(String(b.pay_date)));
    const net = recs.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0);
    const exps = monthAll.filter((e) => {
      const d = String(e.expense_date || '').slice(0, 10);
      return d >= p.start && d <= p.end;
    });
    const spent = exps.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const pct = net > 0 ? Math.round((spent / net) * 100) : (spent > 0 ? 100 : 0);
    return { ...p, recs, net, exps, spent, remaining: net - spent, pct };
  });

  const totalMonthSpend = monthAll.reduce((s, e) => s + Number(e.amount), 0);
  const monthNetIncome = cutoffs.reduce((sum, c) => sum + c.net, 0);
  const remainingBalance = monthNetIncome - totalMonthSpend;
  const spentPct = monthNetIncome > 0 ? Math.round((totalMonthSpend / monthNetIncome) * 100) : (totalMonthSpend > 0 ? 100 : 0);
  const deductionCls = remainingBalance < 0 || spentPct > 100 ? 'crimson' : spentPct >= 80 ? 'amber' : 'emerald';
  const availableMonths = getAvailableMonths();

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Monthly Cutoff Summary (${escapeHtml(formatMonthLabel(m))})</h3>
          <p class="card-subtitle">Net Pay by pay date minus expenses logged in the same half of the month</p>
        </div>
        <select id="exp-deduction-month" class="select-auto">
          ${availableMonths.map((mo) => `<option value="${escapeHtml(mo)}" ${mo === m ? 'selected' : ''}>${escapeHtml(formatMonthLabel(mo))}</option>`).join('')}
        </select>
      </div>
      <div class="card-body">
        <div class="summary-strip summary-strip-top">
          <div>
            <span>Net Pay (${monthSalaries.length} cutoff${monthSalaries.length === 1 ? '' : 's'})</span>
            <strong>${escapeHtml(money(monthNetIncome))}</strong>
          </div>
          <div>
            <span>Expenses Deducted (${monthAll.length})</span>
            <strong class="text-crimson">-${escapeHtml(money(totalMonthSpend))}</strong>
          </div>
          <div>
            <span>Remaining Balance</span>
            <strong class="${remainingBalance < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(remainingBalance))}</strong>
          </div>
        </div>

        <div class="grid-equal-2">
          ${cutoffs
            .map((c) => {
              const cCls = c.remaining < 0 || c.pct > 100 ? 'crimson' : c.pct >= 80 ? 'amber' : 'emerald';
              const payDates = c.recs.map((r) => formatDate(r.pay_date)).filter((v, i, a) => a.indexOf(v) === i).join(', ');
              const periods = c.recs.map((r) => r.period_label).filter(Boolean).join(', ');
              return `
              <div class="budget-item">
                <div class="budget-row-top">
                  <strong>${c.recs.length ? `Pay Date: ${escapeHtml(payDates)}` : escapeHtml(c.label)}</strong>
                  <span class="badge badge-${c.recs.length ? 'neutral' : 'amber'}">${c.recs.length ? escapeHtml(periods || 'Payslip') : 'No payslip'}</span>
                </div>
                <div class="cell-sub">Expenses dated ${escapeHtml(c.label)}</div>
                <div class="summary-strip">
                  <div><span>Net Pay</span><strong>${escapeHtml(money(c.net))}</strong></div>
                  <div><span>Expenses (${c.exps.length})</span><strong class="text-crimson">-${escapeHtml(money(c.spent))}</strong></div>
                  <div><span>Remaining</span><strong class="${c.remaining < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(c.remaining))}</strong></div>
                </div>
                <div class="progress-track" role="progressbar" aria-label="Expenses as a share of net pay" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, c.pct)}"><div class="progress-fill ${cCls}" style="width:${Math.min(100, c.pct)}%"></div></div>
                <div class="budget-meta">
                  <span class="is-${cCls}"><b>${c.pct}%</b> of net pay used</span>
                  <span>${c.remaining < 0 ? 'Over by' : 'Left'} ${escapeHtml(money(Math.abs(c.remaining)))}</span>
                </div>
              </div>`;
            })
            .join('')}
        </div>

        <div class="budget-item">
          <div class="budget-row-top">
            <strong>Overall Monthly Income Used</strong>
            <span class="budget-figure">
              <span class="budget-figure-amt"><b>${escapeHtml(money(totalMonthSpend))}</b> of ${escapeHtml(money(monthNetIncome))}</span>
              <span class="badge badge-${deductionCls}">${spentPct}%</span>
            </span>
          </div>
          <div class="progress-track" role="progressbar" aria-label="Overall monthly income used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, spentPct)}"><div class="progress-fill ${deductionCls}" style="width:${Math.min(100, spentPct)}%"></div></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Expense Ledger</h3>
          <p class="card-subtitle" id="exp-ledger-subtitle"></p>
        </div>
        <div class="header-actions" id="exp-ledger-actions"></div>
      </div>

      <div class="card-body toolbar-card-body">
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="exp-search" placeholder="Search merchant or item..." value="${escapeHtml(f.expenseSearch)}" />
            <select id="exp-cat-filter">
              <option value="All">All Categories</option>
              ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f.expenseCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
            <select id="exp-scope-filter">
              <option value="month" ${f.expenseScope === 'month' ? 'selected' : ''}>Selected Month (${escapeHtml(m)})</option>
              <option value="all" ${f.expenseScope === 'all' ? 'selected' : ''}>All Time</option>
            </select>
          </div>
        </div>
      </div>

      <div class="table-wrap" id="exp-table-wrap"></div>
    </div>
  `;

  renderExpenseLedgerSection();

  document.getElementById('exp-deduction-month').addEventListener('change', async (e) => {
    const nextMonth = e.target.value;
    if (!nextMonth || nextMonth === state.selectedMonth) return;
    const prevMonth = state.selectedMonth;
    state.selectedMonth = nextMonth;
    const res = await AppLoader.wrap(
      els.mainContent,
      () => refreshAllData(),
      {
        preset: 'expenses',
        mode: 'skeleton',
        minMs: 220,
        renderError: false,
        reveal: true,
        onError: (err) => {
          if (state.selectedMonth === nextMonth) state.selectedMonth = prevMonth;
          toast(err?.message || 'Could not switch month.', 'error');
        },
      },
    );
    if (state.activeView !== 'expenses') return;
    if ((res.ok && res.value) || (!res.ok && res.applied)) renderExpensesView();
  });

  // Only re-render the ledger table on search/filter so the search input never loses focus
  document.getElementById('exp-search').addEventListener('input', (e) => {
    state.filters.expenseSearch = e.target.value;
    renderExpenseLedgerSection();
  });
  document.getElementById('exp-cat-filter').addEventListener('change', (e) => {
    state.filters.expenseCategory = e.target.value;
    renderExpenseLedgerSection();
  });
  document.getElementById('exp-scope-filter').addEventListener('change', (e) => {
    state.filters.expenseScope = e.target.value;
    renderExpenseLedgerSection();
  });
}

function openExpenseModal(existing = null, { ignoreSaved = false } = {}) {
  const isEdit = Boolean(existing);
  const saved = !isEdit && !ignoreSaved ? loadLastInput('expenses') : null;
  const d = existing || {
    expense_date: saved?.expense_date || todayStr(),
    category: saved?.category || 'Groceries & Dining',
    description: saved?.description || '',
    merchant: saved?.merchant || '',
    amount: saved?.amount ?? '',
    payment_method: saved?.payment_method || 'Debit Card',
    is_recurring: saved?.is_recurring ? 1 : 0,
    notes: saved?.notes || '',
  };

  openModal(
    isEdit ? 'Edit Expense' : 'Log Monthly Expense',
    `
    <form id="expense-form">
      <div class="form-row-2">
        <div class="form-group"><label>Date</label><input type="date" name="expense_date" required value="${escapeHtml(d.expense_date)}" /></div>
        <div class="form-group"><label>Amount *</label><input type="number" step="0.01" min="0.01" name="amount" required value="${d.amount}" /></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Category</label>
          <select name="category">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${d.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Payment Method</label>
          <select name="payment_method">
            ${PAYMENT_METHODS.map((pm) => `<option value="${escapeHtml(pm)}" ${d.payment_method === pm ? 'selected' : ''}>${escapeHtml(pm)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Description *</label><input type="text" name="description" required placeholder="e.g. Monthly Rent, Grocery Run" value="${escapeHtml(d.description)}" /></div>
        <div class="form-group"><label>Merchant / Payee</label><input type="text" name="merchant" placeholder="Store, Landlord, Utility" value="${escapeHtml(d.merchant)}" /></div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" name="is_recurring" ${d.is_recurring ? 'checked' : ''} />
        <span>Mark as recurring monthly bill</span>
      </label>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" value="${escapeHtml(d.notes)}" /></div>
      <div class="modal-footer">
        ${!isEdit && saved ? '<button type="button" class="btn btn-ghost btn-clear-left" id="exp-clear-last">Clear Fields</button>' : ''}
        <button type="button" class="btn btn-outline" id="exp-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="exp-submit">${isEdit ? 'Update Expense' : 'Save Expense'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('exp-cancel').addEventListener('click', closeModal);
  const expClearBtn = document.getElementById('exp-clear-last');
  if (expClearBtn) expClearBtn.addEventListener('click', () => openExpenseModal(null, { ignoreSaved: true }));
  document.getElementById('expense-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('exp-submit');
    await withBusyButton(submitBtn, 'Saving...', async () => {
      const fd = new FormData(e.target);
      const payload = {
        ...Object.fromEntries(fd.entries()),
        is_recurring: fd.get('is_recurring') === 'on',
      };
      try {
        if (isEdit) {
          await apiRequest(`/api/expenses/${existing.id}`, { method: 'PUT', body: payload });
          toast('Expense updated');
        } else {
          await apiRequest('/api/expenses', { method: 'POST', body: payload });
          saveLastInput('expenses', {
            expense_date: payload.expense_date,
            amount: payload.amount,
            category: payload.category,
            payment_method: payload.payment_method,
            description: payload.description,
            merchant: payload.merchant,
            is_recurring: payload.is_recurring,
            notes: payload.notes,
          });
          toast('Expense logged');
        }
        await refreshAllData();
        closeModal();
        renderCurrentView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ============================================================================
// 8. VIEW 4 — PROFILE (IDENTITY, CARTOON AVATARS & SECURITY)
// ============================================================================
const EYE_TOGGLE_SVG = `
  <svg class="eye-open" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
  <svg class="eye-closed hidden" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
`;

function bindPasswordToggles(root) {
  root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.togglePassword);
      if (!input) return;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
      btn.setAttribute('title', reveal ? 'Hide password' : 'Show password');
      btn.querySelector('.eye-open')?.classList.toggle('hidden', reveal);
      btn.querySelector('.eye-closed')?.classList.toggle('hidden', !reveal);
    });
  });
}

function renderProfileView() {
  const u = state.user;
  const isDemo = u.email === 'demo@clearledger.app';
  const activeAvatar = resolveAvatar(u.avatar, u.id);
  const memberSince = u.created_at ? formatDate(u.created_at) : '—';

  const avatarOptionsHTML = DEFAULT_AVATARS.map((av) => {
    const selected = av.id === activeAvatar.id;
    return `
      <button type="button" class="avatar-choice ${selected ? 'active' : ''}" data-pick-avatar="${av.id}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="avatar-choice-frame">${avatarSVG(av.id, 0, av.name)}</span>
        <span class="avatar-choice-name">${escapeHtml(av.name)}</span>
      </button>`;
  }).join('');

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="profile-hero">
        <div class="profile-hero-main">
          <div class="profile-avatar-lg">${avatarSVG(activeAvatar.id, u.id, u.full_name)}</div>
          <div class="profile-hero-meta">
            <div class="profile-name-row">
              <h3>${escapeHtml(u.full_name)}</h3>
              ${u.google_linked ? '<span class="badge badge-indigo">Google Connected</span>' : ''}
              ${isDemo ? '<span class="badge badge-neutral">Demo Account</span>' : ''}
            </div>
            <p>${escapeHtml(u.email)} · Member since ${escapeHtml(memberSince)}</p>
          </div>
        </div>
        <div class="profile-stats">
          <div class="profile-stat">
            <span>Payslips</span>
            <strong>${state.salaries.length}</strong>
          </div>
          <div class="profile-stat">
            <span>Expenses</span>
            <strong>${state.expenses.length}</strong>
          </div>
          <div class="profile-stat">
            <span>Currency</span>
            <strong>${escapeHtml(u.currency || 'PHP')}</strong>
          </div>
          <div class="profile-stat">
            <span>Pay Cycle</span>
            <strong>${escapeHtml(u.pay_frequency || 'Semi-Monthly')}</strong>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Avatar</h3>
        <button type="button" class="btn btn-outline btn-sm" id="avatar-random-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 3 21 3 21 8" /><line x1="4" y1="20" x2="21" y2="3" /><polyline points="21 16 21 21 16 21" /><line x1="15" y1="15" x2="21" y2="21" /><line x1="4" y1="4" x2="9" y2="9" /></svg>
          <span>Randomize</span>
        </button>
      </div>
      <div class="card-body">
        <div class="avatar-grid">${avatarOptionsHTML}</div>
      </div>
    </div>

    <div class="grid-equal-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Account Details</h3>
        </div>
        <div class="card-body">
          <form id="profile-info-form">
            <div class="form-group">
              <label for="prof-name">Full Name</label>
              <input type="text" id="prof-name" name="full_name" required minlength="2" value="${escapeHtml(u.full_name)}" />
            </div>
            <div class="form-group">
              <label for="prof-email">Email Address</label>
              <input type="email" id="prof-email" name="email" required value="${escapeHtml(u.email)}" ${isDemo ? 'disabled' : ''} />
              ${isDemo ? '<div class="hint-line">Shared demo email is locked.</div>' : ''}
            </div>
            <button type="submit" class="btn btn-primary" id="prof-submit">Save Changes</button>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Security</h3>
        </div>
        <div class="card-body">
          <form id="password-form">
            <div class="form-group">
              <label for="cur-pass">Current Password</label>
              <div class="input-icon-wrap has-toggle input-no-lead">
                <input type="password" id="cur-pass" name="current_password" required autocomplete="current-password" ${isDemo ? 'disabled' : ''} placeholder="Enter current password" />
                <button type="button" class="password-toggle" data-toggle-password="cur-pass" aria-label="Show password" title="Show password">${EYE_TOGGLE_SVG}</button>
              </div>
            </div>
            <div class="form-group">
              <label for="new-pass">New Password</label>
              <div class="input-icon-wrap has-toggle input-no-lead">
                <input type="password" id="new-pass" name="new_password" minlength="6" required autocomplete="new-password" ${isDemo ? 'disabled' : ''} placeholder="At least 6 characters" />
                <button type="button" class="password-toggle" data-toggle-password="new-pass" aria-label="Show password" title="Show password">${EYE_TOGGLE_SVG}</button>
              </div>
              <div id="prof-pw-strength" class="pw-strength hidden">
                <div class="pw-strength-bars"><span></span><span></span><span></span><span></span></div>
                <small id="prof-pw-strength-label"></small>
              </div>
            </div>
            <div class="form-group">
              <label for="confirm-pass">Confirm New Password</label>
              <div class="input-icon-wrap has-toggle input-no-lead">
                <input type="password" id="confirm-pass" name="confirm_password" minlength="6" required autocomplete="new-password" ${isDemo ? 'disabled' : ''} placeholder="Re-enter new password" />
                <button type="button" class="password-toggle" data-toggle-password="confirm-pass" aria-label="Show password" title="Show password">${EYE_TOGGLE_SVG}</button>
              </div>
              <div id="prof-pw-match" class="pw-match-hint hidden"></div>
            </div>
            <button type="submit" class="btn btn-outline" id="pass-submit" ${isDemo ? 'disabled' : ''}>Update Password</button>
          </form>

          <div class="security-divider">
            <div>
              <strong>Other Sessions</strong>
              <span>Sign out on all browsers except this one</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="logout-others-btn">Sign Out Others</button>
          </div>
        </div>
      </div>
    </div>
  `;

  bindPasswordToggles(els.mainContent);

  async function saveAvatarSelection(avatarId) {
    if (!avatarId || avatarId === activeAvatar.id) return;
    const prevAvatar = state.user.avatar;
    // Optimistically apply & persist locally so it works immediately even if server hasn't restarted yet
    try { localStorage.setItem(avatarCacheKey(state.user.id), avatarId); } catch {}
    state.user = { ...state.user, avatar: avatarId };
    updateUserUI();
    renderProfileView();
    try {
      const res = await apiRequest('/api/profile', { method: 'PUT', body: { avatar: avatarId } });
      state.user = { ...res.user, avatar: res.user?.avatar || avatarId };
      updateUserUI();
      toast(`Avatar set to ${resolveAvatar(avatarId).name}`);
    } catch (err) {
      try { localStorage.setItem(avatarCacheKey(state.user.id), prevAvatar || ''); } catch {}
      state.user = { ...state.user, avatar: prevAvatar };
      updateUserUI();
      renderProfileView();
      toast(err.message, 'error');
    }
  }

  els.mainContent.querySelectorAll('[data-pick-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => saveAvatarSelection(btn.dataset.pickAvatar));
  });

  document.getElementById('avatar-random-btn').addEventListener('click', () => {
    saveAvatarSelection(pickOtherRandomAvatar(activeAvatar.id));
  });

  document.getElementById('profile-info-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const fullName = String(fd.get('full_name') || '').trim();
    const email = isDemo ? undefined : String(fd.get('email') || '').trim();
    if (fullName.length < 2) {
      toast('Full name must be at least 2 characters', 'error');
      return;
    }
    await withBusyButton(document.getElementById('prof-submit'), 'Saving...', async () => {
      try {
        const body = { full_name: fullName };
        if (email !== undefined) body.email = email;
        const res = await apiRequest('/api/profile', { method: 'PUT', body });
        state.user = hydrateUserAvatar(res.user);
        updateUserUI();
        toast('Profile saved');
        renderProfileView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  // Live password strength & match indicator
  const newPassEl = document.getElementById('new-pass');
  const confirmPassEl = document.getElementById('confirm-pass');
  const strengthBox = document.getElementById('prof-pw-strength');
  const strengthLabel = document.getElementById('prof-pw-strength-label');
  const matchHint = document.getElementById('prof-pw-match');

  const updateProfilePwUI = () => {
    const pw = newPassEl.value;
    const cf = confirmPassEl.value;
    if (!pw) {
      strengthBox.classList.add('hidden');
      strengthBox.classList.remove('level-1', 'level-2', 'level-3', 'level-4');
    } else {
      let score = 1;
      if (pw.length >= 6 && (/[0-9]/.test(pw) || /[A-Z]/.test(pw))) score = 2;
      if (pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw)) score = 3;
      if (pw.length >= 10 && /[^A-Za-z0-9]/.test(pw) && score >= 3) score = 4;
      const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
      strengthBox.classList.remove('hidden', 'level-1', 'level-2', 'level-3', 'level-4');
      strengthBox.classList.add(`level-${score}`);
      strengthLabel.textContent = labels[score];
    }
    if (!cf) {
      matchHint.classList.add('hidden');
      matchHint.classList.remove('ok', 'err');
    } else if (pw === cf) {
      matchHint.textContent = 'Passwords match';
      matchHint.classList.remove('hidden', 'err');
      matchHint.classList.add('ok');
    } else {
      matchHint.textContent = 'Passwords do not match';
      matchHint.classList.remove('hidden', 'ok');
      matchHint.classList.add('err');
    }
  };
  newPassEl.addEventListener('input', updateProfilePwUI);
  confirmPassEl.addEventListener('input', updateProfilePwUI);

  document.getElementById('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const currentPassword = String(fd.get('current_password') || '');
    const newPassword = String(fd.get('new_password') || '');
    const confirmPassword = String(fd.get('confirm_password') || '');

    if (newPassword !== confirmPassword) {
      toast('New passwords do not match', 'error');
      return;
    }

    await withBusyButton(document.getElementById('pass-submit'), 'Updating...', async () => {
      try {
        await apiRequest('/api/profile', {
          method: 'PUT',
          body: { current_password: currentPassword, new_password: newPassword },
        });
        e.target.reset();
        updateProfilePwUI();
        toast('Password updated');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  document.getElementById('logout-others-btn').addEventListener('click', async (e) => {
    await withBusyButton(e.currentTarget, 'Revoking...', async () => {
      try {
        const res = await apiRequest('/api/auth/logout-others', { method: 'POST' });
        toast(res.revoked > 0 ? `Signed out ${res.revoked} other session(s)` : 'No other active sessions found');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ============================================================================
// 9. VIEW 5 — SETTINGS (PREFERENCES, APPEARANCE, DATA & DANGER ZONE)
// ============================================================================
function downloadJsonBackup() {
  const payload = {
    app: 'ClearLedger',
    exported_at: new Date().toISOString(),
    account: {
      full_name: state.user.full_name,
      email: state.user.email,
      currency: state.user.currency,
      pay_frequency: state.user.pay_frequency,
      savings_goal_pct: state.user.savings_goal_pct,
    },
    salaries: state.salaries,
    expenses: state.expenses,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `clearledger-backup-${todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function openAccountConfirmModal({ title, description, confirmLabel, onConfirm }) {
  openModal(
    title,
    `
      <p class="confirm-desc">${escapeHtml(description)}</p>
      <form id="danger-confirm-form">
        <div class="form-group">
          <label for="danger-password">Confirm your password</label>
          <input type="password" id="danger-password" name="password" required autocomplete="current-password" placeholder="Enter your password" />
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" id="danger-cancel-btn">Cancel</button>
          <button type="submit" class="btn btn-danger" id="danger-submit-btn">${escapeHtml(confirmLabel)}</button>
        </div>
      </form>
    `
  );
  document.getElementById('danger-cancel-btn').addEventListener('click', closeModal);
  document.getElementById('danger-confirm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = String(new FormData(e.target).get('password') || '');
    await withBusyButton(document.getElementById('danger-submit-btn'), 'Working...', async () => {
      try {
        await onConfirm(password);
        closeModal();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function renderSettingsView() {
  const u = state.user;
  const isDemo = u.email === 'demo@clearledger.app';
  const goalPct = Math.max(0, Math.min(90, Math.round(Number(u.savings_goal_pct) || 0)));
  const goalSliderPct = `${Math.round((goalPct / 90) * 100)}%`;

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Financial Preferences</h3>
      </div>
      <div class="card-body">
        <form id="settings-prefs-form">
          <div class="form-row-2">
            <div class="form-group">
              <label for="set-currency">Display Currency</label>
              <select id="set-currency" name="currency">
                ${CURRENCIES.map((c) => `<option value="${c}" ${u.currency === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="set-freq">Default Pay Frequency</label>
              <select id="set-freq" name="pay_frequency">
                ${PAY_FREQUENCIES.map((p) => `<option ${u.pay_frequency === p ? 'selected' : ''}>${p}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="ap-slider-box settings-goal-box">
            <div class="ap-slider-head">
              <label class="ap-label" for="set-goal">Monthly Savings Goal</label>
              <span id="set-goal-val" class="ap-slider-val">${goalPct}%</span>
            </div>
            <input
              type="range"
              id="set-goal"
              name="savings_goal_pct"
              class="ap-range"
              min="0"
              max="90"
              step="1"
              value="${goalPct}"
              style="--slider-pct:${goalSliderPct}"
            />
            <div class="ap-slider-scale">
              <span>0%</span>
              <span>Target saved per month</span>
              <span>90%</span>
            </div>
          </div>

          <button type="submit" class="btn btn-primary" id="settings-submit">Save Preferences</button>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Data &amp; Backup</h3>
      </div>
      <div class="card-body card-body-flush">
        <div class="setting-row">
          <div class="setting-row-meta">
            <strong>Excel Report (.xlsx)</strong>
            <span>Download a formatted 3-sheet workbook with summary, salary, and expense records.</span>
          </div>
          <a href="/api/export/xlsx" class="btn btn-outline btn-sm">Download .xlsx</a>
        </div>
        <div class="setting-row">
          <div class="setting-row-meta">
            <strong>JSON Backup</strong>
            <span>Save a raw portable copy of your ${state.salaries.length} payslip(s) and ${state.expenses.length} expense(s).</span>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="export-json-btn">Export .json</button>
        </div>
        <div class="setting-row">
          <div class="setting-row-meta">
            <strong>Saved Form Defaults</strong>
            <span>Clear remembered last-entered salary and expense fields on this browser.</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="clear-form-cache-btn">Clear Defaults</button>
        </div>
      </div>
    </div>

    <div class="card card-danger">
      <div class="card-header">
        <h3 class="card-title text-crimson">Danger Zone</h3>
        ${isDemo ? '<span class="card-meta-mono">Locked on Demo</span>' : ''}
      </div>
      <div class="card-body card-body-flush">
        <div class="setting-row">
          <div class="setting-row-meta">
            <strong>Clear All Ledger Data</strong>
            <span>Permanently delete every salary and expense record while keeping your account.</span>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="reset-data-btn" ${isDemo ? 'disabled' : ''}>Clear Data</button>
        </div>
        <div class="setting-row">
          <div class="setting-row-meta">
            <strong>Delete Account</strong>
            <span>Permanently remove your ClearLedger profile and all stored financial records.</span>
          </div>
          <button type="button" class="btn btn-danger btn-sm" id="delete-account-btn" ${isDemo ? 'disabled' : ''}>Delete Account</button>
        </div>
      </div>
    </div>
  `;

  const goalSlider = document.getElementById('set-goal');
  const goalVal = document.getElementById('set-goal-val');
  if (goalSlider) {
    goalSlider.addEventListener('input', () => {
      const v = Math.max(0, Math.min(90, Math.round(Number(goalSlider.value) || 0)));
      if (goalVal) goalVal.textContent = `${v}%`;
      goalSlider.style.setProperty('--slider-pct', `${Math.round((v / 90) * 100)}%`);
    });
  }

  document.getElementById('settings-prefs-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusyButton(document.getElementById('settings-submit'), 'Saving...', async () => {
      const payload = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await apiRequest('/api/profile', { method: 'PUT', body: payload });
        state.user = hydrateUserAvatar(res.user);
        toast('Preferences saved');
        await refreshAllData();
        renderSettingsView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  document.getElementById('export-json-btn').addEventListener('click', () => {
    downloadJsonBackup();
    toast('JSON backup exported');
  });

  document.getElementById('clear-form-cache-btn').addEventListener('click', () => {
    clearAllLastInputs();
    toast('Saved form defaults cleared');
  });

  const resetDataBtn = document.getElementById('reset-data-btn');
  if (resetDataBtn && !isDemo) {
    resetDataBtn.addEventListener('click', () => {
      openAccountConfirmModal({
        title: 'Clear All Ledger Data',
        description: 'This permanently removes all salary records and monthly expenses from your account. This cannot be undone.',
        confirmLabel: 'Clear All Data',
        onConfirm: async (password) => {
          await apiRequest('/api/account/reset-data', { method: 'POST', body: { password } });
          clearAllLastInputs();
          await refreshAllData();
          toast('All ledger records cleared');
          renderSettingsView();
        },
      });
    });
  }

  const deleteAccountBtn = document.getElementById('delete-account-btn');
  if (deleteAccountBtn && !isDemo) {
    deleteAccountBtn.addEventListener('click', () => {
      openAccountConfirmModal({
        title: 'Delete Account',
        description: 'This permanently deletes your ClearLedger account and all financial data. This action cannot be reversed.',
        confirmLabel: 'Delete Permanently',
        onConfirm: async (password) => {
          await apiRequest('/api/account', { method: 'DELETE', body: { password } });
          clearAllLastInputs();
          state.user = null;
          showAuth();
          toast('Account permanently deleted');
        },
      });
    });
  }
}

// ============================================================================
// 10. GLOBAL EVENT LISTENERS & BOOT
// ============================================================================
function bindEvents() {
  // Auth tab switcher (shared by tabs & footer quick-switch links)
  const switchAuthTab = (mode) => {
    const isLogin = mode === 'login';
    document.querySelectorAll('[data-auth-tab]').forEach((t) => {
      t.classList.toggle('active', t.dataset.authTab === mode);
    });
    els.loginForm.classList.toggle('hidden', !isLogin);
    els.registerForm.classList.toggle('hidden', isLogin);
    els.authError.classList.add('hidden');

    // Reset any revealed passwords when switching tabs
    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      const inp = document.getElementById(btn.dataset.togglePassword);
      if (inp) inp.type = 'password';
      btn.setAttribute('aria-label', 'Show password');
      btn.setAttribute('title', 'Show password');
      btn.querySelector('.eye-open')?.classList.remove('hidden');
      btn.querySelector('.eye-closed')?.classList.add('hidden');
    });

    const titleEl = document.getElementById('auth-card-title');
    const subEl = document.getElementById('auth-card-subtitle');
    if (titleEl) titleEl.textContent = isLogin ? 'Welcome back' : 'Create your account';
    if (subEl) {
      subEl.textContent = isLogin
        ? 'Sign in to manage your salary and monthly expenses.'
        : 'Set up your personal salary & expense ledger in seconds.';
    }

    const focusTarget = document.getElementById(isLogin ? 'login-email' : 'reg-name');
    if (focusTarget) focusTarget.focus();
  };

  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => switchAuthTab(tab.dataset.authTab));
  });
  document.querySelectorAll('[data-switch-auth]').forEach((btn) => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.switchAuth));
  });

  // Load remembered email for Sign In
  const REMEMBER_EMAIL_KEY = 'cl_remember_email';
  const savedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY);
  const loginEmailEl = document.getElementById('login-email');
  const loginRememberEl = document.getElementById('login-remember');
  if (savedEmail && loginEmailEl && loginRememberEl) {
    loginEmailEl.value = savedEmail;
    loginRememberEl.checked = true;
  }

  // Live password strength & confirm-password feedback on Create Account
  const regPwEl = document.getElementById('reg-password');
  const regPwConfirmEl = document.getElementById('reg-password-confirm');
  const pwStrengthBox = document.getElementById('reg-pw-strength');
  const pwStrengthLabel = document.getElementById('reg-pw-strength-label');
  const pwMatchHint = document.getElementById('reg-pw-match');

  const updateRegPasswordUI = () => {
    const pw = regPwEl ? regPwEl.value : '';
    const confirmPw = regPwConfirmEl ? regPwConfirmEl.value : '';

    if (pwStrengthBox && pwStrengthLabel) {
      if (!pw) {
        pwStrengthBox.classList.add('hidden');
        pwStrengthBox.classList.remove('level-1', 'level-2', 'level-3', 'level-4');
      } else {
        let score = 1;
        if (pw.length >= 6 && (/[0-9]/.test(pw) || /[A-Z]/.test(pw))) score = 2;
        if (pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw)) score = 3;
        if (pw.length >= 10 && /[^A-Za-z0-9]/.test(pw) && score >= 3) score = 4;
        const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
        pwStrengthBox.classList.remove('hidden', 'level-1', 'level-2', 'level-3', 'level-4');
        pwStrengthBox.classList.add(`level-${score}`);
        pwStrengthLabel.textContent = labels[score];
      }
    }

    if (pwMatchHint) {
      if (!confirmPw) {
        pwMatchHint.classList.add('hidden');
        pwMatchHint.classList.remove('ok', 'err');
      } else if (pw === confirmPw) {
        pwMatchHint.textContent = 'Passwords match';
        pwMatchHint.classList.remove('hidden', 'err');
        pwMatchHint.classList.add('ok');
      } else {
        pwMatchHint.textContent = 'Passwords do not match';
        pwMatchHint.classList.remove('hidden', 'ok');
        pwMatchHint.classList.add('err');
      }
    }
  };

  if (regPwEl) regPwEl.addEventListener('input', updateRegPasswordUI);
  if (regPwConfirmEl) regPwConfirmEl.addEventListener('input', updateRegPasswordUI);

  // Show / Hide password buttons on Auth forms
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.togglePassword);
      if (!input) return;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
      btn.setAttribute('title', reveal ? 'Hide password' : 'Show password');
      btn.querySelector('.eye-open')?.classList.toggle('hidden', reveal);
      btn.querySelector('.eye-closed')?.classList.toggle('hidden', !reveal);
    });
  });

  // Theme toggle on Auth screen
  const authThemeBtn = document.getElementById('auth-theme-toggle-btn');
  if (authThemeBtn) authThemeBtn.addEventListener('click', toggleTheme);

  // Sign In
  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.classList.add('hidden');
    const btn = els.loginForm.querySelector('button[type="submit"]');
    await withBusyButton(btn, 'Signing in...', async () => {
      try {
        const emailVal = loginEmailEl.value.trim();
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: emailVal,
            password: document.getElementById('login-password').value,
          },
        });
        if (loginRememberEl?.checked) localStorage.setItem(REMEMBER_EMAIL_KEY, emailVal);
        else localStorage.removeItem(REMEMBER_EMAIL_KEY);
        await enterApp(res.user);
        toast(`Welcome back, ${res.user.full_name}`);
      } catch (err) {
        els.authError.textContent = err.message;
        els.authError.classList.remove('hidden');
      }
    });
  });

  // Create Account
  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.classList.add('hidden');
    const password = regPwEl.value;
    const confirmPassword = regPwConfirmEl.value;
    if (password !== confirmPassword) {
      els.authError.textContent = 'Passwords do not match. Please re-enter your password.';
      els.authError.classList.remove('hidden');
      regPwConfirmEl.focus();
      return;
    }
    const btn = els.registerForm.querySelector('button[type="submit"]');
    await withBusyButton(btn, 'Creating account...', async () => {
      try {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            full_name: document.getElementById('reg-name').value,
            email: document.getElementById('reg-email').value,
            password,
            currency: document.getElementById('reg-currency').value,
            include_sample: document.getElementById('reg-sample').checked,
          },
        });
        await enterApp(res.user);
        toast(`Account created! Welcome, ${res.user.full_name}`);
      } catch (err) {
        els.authError.textContent = err.message;
        els.authError.classList.remove('hidden');
      }
    });
  });

  // Continue with Google OAuth
  const googleAuthBtn = document.getElementById('google-auth-btn');
  if (googleAuthBtn) {
    googleAuthBtn.addEventListener('click', () => {
      els.authError.classList.add('hidden');
      if (!state.googleEnabled) {
        els.authError.textContent =
          `Google Sign-In isn't configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Cloudflare (or env) with redirect URI ${window.location.origin}/api/auth/google/callback`;
        els.authError.classList.remove('hidden');
        return;
      }
      window.location.href = '/api/auth/google';
    });
  }

  // Demo Sign In
  els.demoLoginBtn.addEventListener('click', async () => {
    els.authError.classList.add('hidden');
    await withBusyButton(els.demoLoginBtn, 'Loading demo...', async () => {
      try {
        const res = await apiRequest('/api/auth/demo', { method: 'POST' });
        await enterApp(res.user);
        toast('Signed in to demo workspace');
      } catch (err) {
        els.authError.textContent = err.message;
        els.authError.classList.remove('hidden');
      }
    });
  });

  // Sign Out (resets saved last inputs for this account)
  document.getElementById('logout-btn').addEventListener('click', async () => {
    const logoutBtn = document.getElementById('logout-btn');
    await withBusy(logoutBtn, 'Signing out...', async () => {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      } catch {
        // Clear local UI state even if network request fails
      }
    });
    closeTopbarMenus();
    clearAllLastInputs();
    state.user = null;
    showAuth();
    toast('Signed out');
  });

  // Sidebar navigation & clickable top-left brand title -> Dashboard
  // While the rail is collapsed, the same logo click re-opens the sidebar instead.
  if (els.sidebarBrandBtn) {
    els.sidebarBrandBtn.addEventListener('click', () => {
      const canCollapse = window.matchMedia('(min-width: 901px)').matches;
      if (canCollapse && els.appShell.classList.contains('sidebar-collapsed')) {
        applySidebarCollapsed(false);
        return;
      }
      setView('dashboard');
    });
  }
  if (els.sidebarCollapseBtn) {
    els.sidebarCollapseBtn.addEventListener('click', toggleSidebarCollapse);
  }
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  // Top-right Profile dropdown
  els.profileMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpening = els.profileMenu.classList.contains('hidden');
    closeTopbarMenus();
    if (isOpening) {
      els.profileMenu.classList.remove('hidden');
      els.profileMenuBtn.setAttribute('aria-expanded', 'true');
    }
  });
  els.profileMenu.addEventListener('click', (e) => e.stopPropagation());
  els.profileMenu.querySelectorAll('[data-profile-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeTopbarMenus();
      setView(btn.dataset.profileNav);
    });
  });

  // Mobile sidebar
  document.getElementById('menu-toggle-btn').addEventListener('click', () => {
    els.sidebar.classList.add('open');
    els.sidebarBackdrop.classList.remove('hidden');
  });
  document.getElementById('close-sidebar-btn').addEventListener('click', closeSidebarMobile);
  els.sidebarBackdrop.addEventListener('click', closeSidebarMobile);

  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn && !themeBtn.hasAttribute('data-rf-own')) themeBtn.addEventListener('click', toggleTheme);

  // Quick Entry menu
  if (!els.quickAddBtn.hasAttribute('data-rf-own')) els.quickAddBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpening = els.quickAddMenu.classList.contains('hidden');
    closeTopbarMenus();
    if (isOpening) {
      els.quickAddMenu.classList.remove('hidden');
      els.quickAddBtn.setAttribute('aria-expanded', 'true');
    }
  });
  document.addEventListener('click', closeTopbarMenus);
  els.quickAddMenu.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeTopbarMenus();
      if (btn.dataset.quick === 'salary') openSalaryModal();
      if (btn.dataset.quick === 'expense') openExpenseModal();
    });
  });

  // Modal close: entry forms only close from the explicit close button or Esc,
  // so a stray click on the backdrop never throws away a half-typed record.
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);

  // Keyboard shortcuts (Esc closes menus, Ctrl+V pastes in bulk mode). Number keys no longer switch pages.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.querySelector('.chat-viewer, .chat-confirm-overlay')) return;
      if (document.querySelector('.cl-popover')) {
        closeActivePicker();
        return;
      }
      closeTopbarMenus();
      closeModal();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
      if ((state.activeView === 'salary' || state.activeView === 'expenses') && bulk.isBulkCopyMode(state.activeView)) {
        e.preventDefault();
        bulk.pasteToTab(state.activeView);
      }
      return;
    }
  });
}

// Bridge for the Reflect shell (palette, right rail, quick entry). Plain DOM events keep app.js free of shell imports.
window.addEventListener('cl:goto', (e) => {
  if (!state.user) return;
  const { view, partnerId = null } = e.detail || {};
  setView(view, { partnerId });
});
window.addEventListener('cl:quick', (e) => {
  if (!state.user) return;
  if (e.detail?.kind === 'salary') openSalaryModal();
  if (e.detail?.kind === 'expense') openExpenseModal();
});
window.addEventListener('cl:data-changed', async () => {
  if (!state.user) return;
  try {
    if (await refreshAllData()) renderCurrentView();
  } catch (err) {
    toast(err?.message || 'Could not refresh your data.', 'error');
  }
});
window.ClearLedgerApp = { getState: () => state };

async function boot() {
  initTheme();
  initSidebarCollapse();
  initCustomPickers();
  setUnauthorizedHandler(() => {
    if (state.user) {
      clearAllLastInputs();
      state.user = null;
      showAuth();
      toast('Session expired. Please sign in again.', 'error');
    }
  });
  bindEvents();
  initTableSorting({
    mainContent: els.mainContent,
    modalBody: els.modalBody,
    getActiveView: () => state.activeView,
  });

  try {
    const me = await apiRequest('/api/auth/me');
    state.googleEnabled = Boolean(me.google_enabled);
    if (me.authenticated && me.user) {
      await enterApp(me.user);
    } else {
      showAuth();
      const params = new URLSearchParams(window.location.search);
      const authErr = params.get('auth_error');
      if (authErr) {
        const messages = {
          google_not_configured: `Google Sign-In isn't configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET with redirect URI ${window.location.origin}/api/auth/google/callback`,
          google_cancelled: 'Google sign-in was cancelled.',
          google_state: 'Google sign-in session expired. Please try again.',
          google_token: 'Could not verify Google login. Check your Google Client ID, Client Secret, and Redirect URI.',
          google_profile: 'Google account email must be verified to sign in.',
          google_failed: 'Google sign-in failed. Please try again.',
        };
        els.authError.textContent = messages[authErr] || 'Google sign-in could not be completed.';
        els.authError.classList.remove('hidden');
        params.delete('auth_error');
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
  } catch {
    showAuth();
  }
}

boot();
