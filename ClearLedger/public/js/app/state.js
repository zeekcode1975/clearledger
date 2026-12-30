import { currentMonthStr } from '../api.js';

// ============================================================================
// 2. APPLICATION STATE & DOM REFERENCES
// ============================================================================
// Views that can be addressed by URL (#/salary, #/expenses, ...). Keep in sync with VIEW_META in config.js.
export const ROUTABLE_VIEWS = ['dashboard', 'salary', 'expenses', 'timer', 'games', 'chat', 'profile', 'settings'];

// Reads the current view from the URL hash ("#/salary" -> "salary"). Returns null if the hash is not a view route.
export function viewFromHash(hash = window.location.hash) {
  const match = /^#\/([a-z-]+)/i.exec(hash || '');
  const view = match ? match[1].toLowerCase() : null;
  return view && ROUTABLE_VIEWS.includes(view) ? view : null;
}

export const state = {
  user: null,
  googleEnabled: false,
  activeView: viewFromHash() || 'dashboard', // restores the view the user was on after a refresh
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

export const els = {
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

