import { createBulkController } from '../table.js';
import { apiRequest, currentMonthStr } from '../api.js';
import { syncNotifications } from '../notifications.js';
import { syncQuickChat } from '../quickchat.js';
import { AppLoader } from '../loader.js';
import { resolveAvatar, avatarSVG } from '../avatars.js';
import { SIDEBAR_COLLAPSED_KEY, VIEW_META, presenceHeartbeatTimer, startPresenceHeartbeat } from './config.js';
import { closeModal, toast } from './helpers.js';
import { els, state, viewFromHash } from './state.js';

// ============================================================================
// 4. AUTH, DATA SYNC & NAVIGATION
// ============================================================================

export const REMEMBER_EMAIL_KEY = 'cl_remember_email';

/**
 * Empties every field on the sign-in / create-account screen (UI only) and puts the screen back in its default state.
 * It never touches the browser's saved-credentials memory, and the inputs keep their standard autocomplete attributes,
 * so the browser's normal sign-in suggestions still work when the user focuses a field.
 * forgetRemembered: also erases the legacy "remember my email" value from localStorage, if one exists.
 */
export function resetAuthForms({ forgetRemembered = false } = {}) {
  [els.loginForm, els.registerForm].forEach((form) => {
    if (!form) return;
    form.reset();
    form.querySelectorAll('input').forEach((input) => {
      if (input.type === 'checkbox' || input.type === 'radio') input.checked = false;
      else if (input.type !== 'hidden') input.value = '';
    });
  });
  if (forgetRemembered) {
    try { localStorage.removeItem(REMEMBER_EMAIL_KEY); } catch { /* ignore */ }
  }

  // Revealed passwords go back to hidden
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    const input = document.getElementById(btn.dataset.togglePassword);
    if (input) input.type = 'password';
    btn.setAttribute('aria-label', 'Show password');
    btn.setAttribute('title', 'Show password');
    btn.querySelector('.eye-open')?.classList.remove('hidden');
    btn.querySelector('.eye-closed')?.classList.add('hidden');
  });

  // Error banner, password-strength and match hints
  if (els.authError) {
    els.authError.textContent = '';
    els.authError.classList.add('hidden');
  }
  const strength = document.getElementById('reg-pw-strength');
  if (strength) strength.classList.add('hidden');
  strength?.classList.remove('level-1', 'level-2', 'level-3', 'level-4');
  const strengthLabel = document.getElementById('reg-pw-strength-label');
  if (strengthLabel) strengthLabel.textContent = '';
  const match = document.getElementById('reg-pw-match');
  if (match) {
    match.textContent = '';
    match.classList.add('hidden');
    match.classList.remove('ok', 'err');
  }

  // Back to the Sign In tab
  document.querySelectorAll('[data-auth-tab]').forEach((t) => t.classList.toggle('active', t.dataset.authTab === 'login'));
  els.loginForm?.classList.remove('hidden');
  els.registerForm?.classList.add('hidden');
  const titleEl = document.getElementById('auth-card-title');
  const subEl = document.getElementById('auth-card-subtitle');
  if (titleEl) titleEl.textContent = 'Welcome back';
  if (subEl) subEl.textContent = 'Sign in to manage your salary and monthly expenses.';

  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
}

// ---- Route-level code splitting: a view's code is only downloaded when it is first opened ----
const VIEW_LOADERS = {
  dashboard: () => import('./dashboard.js'),
  salary: () => import('./salary.js'),
  expenses: () => import('./expenses.js'),
  profile: () => import('./profile.js'),
  settings: () => import('./settings.js'),
  chat: () => import('../chat.js'),
  timer: () => import('../timer.js'),
  games: () => import('../games.js'),
};
const viewModules = {}; // view name -> loaded module

function loadViewModule(view) {
  if (viewModules[view]) return Promise.resolve(viewModules[view]);
  return VIEW_LOADERS[view]().then((mod) => {
    viewModules[view] = mod;
    return mod;
  });
}

// Warm the other main views while the browser is idle so later navigation is instant.
function prefetchViews() {
  const run = () => ['dashboard', 'salary', 'expenses', 'profile', 'settings'].forEach((v) => loadViewModule(v).catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}

// ---- Stale-while-revalidate snapshot (per browser tab, wiped on sign-out / session expiry) ----
// Set to false to disable all client-side caching of financial data.
const SWR_ENABLED = true;
const SWR_KEY = 'cl_swr_v1';
const SWR_MAX_AGE_MS = 30 * 60 * 1000;

function writeViewCache() {
  if (!SWR_ENABLED || !state.user) return;
  try {
    sessionStorage.setItem(SWR_KEY, JSON.stringify({
      ts: Date.now(),
      month: state.selectedMonth,
      user: state.user,
      dashboard: state.dashboard,
      salaries: state.salaries,
      expenses: state.expenses,
    }));
  } catch {
    // quota exceeded / storage unavailable: skip caching
  }
}

function readViewCache() {
  if (!SWR_ENABLED) return null;
  try {
    const raw = sessionStorage.getItem(SWR_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw);
    if (!cache || !cache.user || !cache.user.id || !cache.dashboard) return null;
    if (Date.now() - (cache.ts || 0) > SWR_MAX_AGE_MS) return null;
    return cache;
  } catch {
    return null;
  }
}

export function clearViewCache() {
  try { sessionStorage.removeItem(SWR_KEY); } catch { /* ignore */ }
}

// ---- "Return to" route: only for unauthenticated deep links and expired sessions ----
const RETURN_TO_KEY = 'cl_return_to';
const RETURN_TO_TTL_MS = 30 * 60 * 1000;

function saveReturnTo(view) {
  if (!view || view === 'dashboard' || !VIEW_META[view]) return;
  try { sessionStorage.setItem(RETURN_TO_KEY, JSON.stringify({ view, ts: Date.now() })); } catch { /* ignore */ }
}

export function clearReturnTo() {
  try { sessionStorage.removeItem(RETURN_TO_KEY); } catch { /* ignore */ }
}

// Reads and removes the saved route so it can only be used once.
function takeReturnTo() {
  try {
    const raw = sessionStorage.getItem(RETURN_TO_KEY);
    sessionStorage.removeItem(RETURN_TO_KEY);
    if (!raw) return null;
    const { view, ts } = JSON.parse(raw);
    if (!VIEW_META[view] || Date.now() - (ts || 0) > RETURN_TO_TTL_MS) return null;
    return view;
  } catch {
    return null;
  }
}

export function avatarCacheKey(userId) {
  return `cl_avatar_${userId || 'anon'}`;
}

export function hydrateUserAvatar(user) {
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

export function updateUserUI() {
  if (!state.user) return;
  state.user = hydrateUserAvatar(state.user);
  const av = resolveAvatar(state.user.avatar, state.user.id);
  const svgHtml = avatarSVG(av.id, state.user.id, state.user.full_name);
  els.userName.textContent = state.user.full_name;
  els.userEmail.textContent = state.user.email;
  els.userAvatar.innerHTML = svgHtml;
  if (els.profileMenuAvatar) els.profileMenuAvatar.innerHTML = svgHtml;
}

export function closeTopbarMenus() {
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
  viewModules.chat?.pauseChatView?.();
}

function resetChatHost() {
  detachChatHost();
  viewModules.chat?.destroyChatView?.();
  chatHostEl = null;
  chatMountedUserId = null;
}

// Sizes the chat host to exactly the space under the page header, so the page never grows taller than the screen
// and the only scrollbar is the message pane's. Uses visualViewport so the composer stays visible with a mobile keyboard.
function fitChatHost() {
  if (!chatHostEl || state.activeView !== 'chat' || chatHostEl.parentNode !== els.mainContent) return;
  if (window.scrollY) window.scrollTo(0, 0);
  for (let el = chatHostEl.parentElement; el; el = el.parentElement) {
    if (el.scrollTop) el.scrollTop = 0; // undo any scroll left over from the previous page
  }
  const viewportH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const top = chatHostEl.getBoundingClientRect().top;
  const bottomPad = parseFloat(getComputedStyle(els.mainContent).paddingBottom) || 0;
  chatHostEl.style.height = `${Math.max(0, Math.floor(viewportH - top - bottomPad))}px`;
}
window.addEventListener('resize', fitChatHost);
window.addEventListener('orientationchange', fitChatHost);
window.visualViewport?.addEventListener('resize', fitChatHost);

function mountOrResumeChatView(chatView, partnerId = null) {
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
  fitChatHost();
  requestAnimationFrame(fitChatHost); // once more after the first layout pass
  if (partnerId != null) {
    chatView.openChatPartner?.(partnerId);
  }
}

let refreshSeq = 0;
let authActive = false; // true while the sign-in screen is the active screen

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

/**
 * Shows the sign-in screen.
 * reason:
 *  - 'signout' (default): explicit sign-out. Wipes the cache and any saved route, so the next login starts on the dashboard.
 *  - 'expired': session expired mid-use. Remembers the current view so the user returns to it after signing in again.
 *  - 'boot': page opened while signed out. Remembers a deep link (#/salary) if there was one.
 */
export function showAuth({ reason = 'signout' } = {}) {
  closeModal();
  resetChatHost();
  refreshSeq += 1;

  const repeatedExpiry = reason === 'expired' && authActive; // several failing requests can report expiry at once
  if (!repeatedExpiry) {
    if (reason === 'expired') {
      clearReturnTo();
      saveReturnTo(state.activeView);
    } else if (reason === 'boot') {
      const deepLink = viewFromHash();
      if (deepLink) saveReturnTo(deepLink);
    } else {
      clearReturnTo();
      sweepRouteStorage(); // explicit sign-out: no saved route/tab state survives in localStorage or sessionStorage
    }
  }
  authActive = true;

  clearViewCache();
  state.activeView = 'dashboard';
  if (reason !== 'boot' || viewFromHash()) replaceRoute('dashboard'); // URL back to the default route before the login screen shows
  if (reason === 'signout') {
    state.selectedMonth = currentMonthStr();
    Object.assign(state.filters, { expenseCategory: 'All', expenseScope: 'month', expenseSearch: '' });
    state.clipboard.tab = null;
    state.clipboard.label = '';
    state.clipboard.items = [];
  }
  state.dashboard = null;
  state.salaries = [];
  state.expenses = [];
  state.bulkDelete.activeTab = null;
  state.bulkDelete.selectedIds.clear();
  state.bulkCopy.activeTab = null;
  state.bulkCopy.selectedIds.clear();
  resetShellForView('dashboard'); // drop the previous page's DOM so it can never be seen again
  // Fields start empty every time the sign-in screen appears (a fresh page load already has a pristine form).
  if (reason !== 'boot') resetAuthForms({ forgetRemembered: reason === 'signout' });
  els.appShell.classList.add('hidden');
  els.authScreen.classList.remove('hidden');
  syncQuickChat(null, '');
  syncNotifications(null, '');
  clearInterval(presenceHeartbeatTimer);
  document.title = 'Sign In — ClearLedger';
}

function showAppShell() {
  authActive = false;
  els.authScreen.classList.add('hidden');
  els.appShell.classList.remove('hidden');
}

/**
 * Instant paint after a refresh: if this tab has a recent snapshot, render the app from it right away.
 * Returns the cached user (so the caller can verify the session and revalidate), or null if there is no snapshot.
 */
export function tryEnterFromCache() {
  const cache = readViewCache();
  if (!cache) return null;
  state.user = hydrateUserAvatar(cache.user);
  state.selectedMonth = cache.month || state.selectedMonth;
  state.dashboard = cache.dashboard;
  state.salaries = cache.salaries || [];
  state.expenses = cache.expenses || [];
  state.activeView = viewFromHash() || takeReturnTo() || 'dashboard';
  replaceRoute(state.activeView);
  startPresenceHeartbeat();
  updateUserUI();
  showAppShell();
  setView(state.activeView, { skipLoader: true });
  prefetchViews();
  return state.user;
}

/**
 * Enters the app after a verified session.
 * restoreRoute: true on page load (keep the URL's view); false for a fresh sign-in (start on the dashboard,
 * unless a deep link / expired-session route was saved).
 */
export async function enterApp(user, { restoreRoute = false } = {}) {
  state.user = hydrateUserAvatar(user);
  state.dashboard = null;
  state.salaries = [];
  state.expenses = [];
  const savedRoute = takeReturnTo();
  const startView = (restoreRoute && viewFromHash()) || savedRoute || 'dashboard';
  // Everything the first frame needs is set up while the shell is still hidden:
  state.activeView = startView; // 1) view state
  replaceRoute(startView); // 2) URL (no extra history entry)
  resetShellForView(startView); // 3) nav highlight + title, previous page content removed
  startPresenceHeartbeat();
  updateUserUI();
  showAppShell(); // 4) only now flip to the authenticated screen

  const loadWorkspace = async () => {
    const preset = state.activeView || 'dashboard';
    loadViewModule(preset).catch(() => {}); // download the view's code in parallel with its data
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
      prefetchViews();
    }
  };
  await loadWorkspace();
}

export async function refreshAllData() {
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
  writeViewCache();
  return true;
}

function dataSignature() {
  return JSON.stringify([state.dashboard, state.salaries, state.expenses]);
}

function isUserBusy() {
  const ae = document.activeElement;
  const typing = Boolean(ae && /^(input|textarea|select)$/i.test(ae.tagName) && els.mainContent.contains(ae));
  const modalOpen = Boolean(els.modalOverlay && !els.modalOverlay.classList.contains('hidden'));
  return typing || modalOpen;
}

/** Re-fetches data in the background and only repaints if something changed and the user isn't mid-edit. */
export async function revalidateData() {
  const before = dataSignature();
  try {
    const ok = await refreshAllData();
    if (!ok || !state.user) return false;
    if (dataSignature() === before) return false;
    if (['dashboard', 'salary', 'expenses'].includes(state.activeView) && !isUserBusy()) renderCurrentView();
    return true;
  } catch {
    return false; // offline / server error: keep showing the saved data
  }
}

// ---- URL routing: the current view lives in the hash (#/salary) so a refresh keeps the user there ----
function syncUrl(view) {
  const target = `#/${view}`;
  if (window.location.hash === target) return;
  const url = `${window.location.pathname}${window.location.search}${target}`;
  try {
    if (viewFromHash()) window.history.pushState(null, '', url); // already on a route: new history entry (Back works)
    else window.history.replaceState(null, '', url); // first paint / no route yet: don't add an extra entry
  } catch {
    // history API unavailable: skip URL sync
  }
}

// Swaps the URL for a view route WITHOUT adding a history entry (used on sign-in / sign-out).
function replaceRoute(view) {
  const target = `#/${view}`;
  if (window.location.hash === target) return;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${target}`);
  } catch {
    // history API unavailable: skip URL sync
  }
}

// Removes any saved route / tab state (cl_* or pf_* keys that mention view, tab, route or return) from both storages.
function sweepRouteStorage() {
  const stale = /^(cl|pf)[_.].*(view|tab|route|return)/i;
  [window.localStorage, window.sessionStorage].forEach((store) => {
    try {
      Object.keys(store).filter((k) => stale.test(k)).forEach((k) => store.removeItem(k));
    } catch {
      // storage unavailable
    }
  });
}

// Sidebar highlight + page title/subtitle for a view.
function applyNavChrome(view) {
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
  // Full-page chat locks page scrolling (see base.css); every other view scrolls normally.
  const isChat = view === 'chat';
  document.documentElement.classList.toggle('chat-view-active', isChat);
  els.mainContent.classList.toggle('is-chat-view', isChat);
}

// Gets the shell ready for `view` while it is still hidden: right nav item/title and no leftover page content.
function resetShellForView(view) {
  applyNavChrome(view);
  releaseOtherViews(view);
  els.mainContent.classList.remove('is-loading', 'view-enter', 'cl-fade-in');
  els.mainContent.replaceChildren();
}

// Back/Forward buttons or a manually edited URL switch the view without a reload.
window.addEventListener('hashchange', () => {
  const view = viewFromHash();
  if (!view || !VIEW_META[view]) return;
  if (!state.user || els.appShell.classList.contains('hidden')) return;
  if (view !== state.activeView) setView(view);
});

let viewSwitchSeq = 0;

function releaseOtherViews(view) {
  if (view !== 'timer') viewModules.timer?.destroyTimerView?.(); // stop the timer view's clock when it is hidden
  if (view !== 'games') viewModules.games?.destroyGamesView?.(); // release the 3D game (GPU, listeners) when leaving
  if (view !== 'chat') detachChatHost();
}

export function setView(view, { partnerId = null, skipLoader = false } = {}) {
  if (!VIEW_META[view] || !VIEW_LOADERS[view]) view = 'dashboard';
  const prevView = state.activeView;
  state.activeView = view;
  syncUrl(view);
  const seq = ++viewSwitchSeq;
  loadViewModule(view).catch(() => {}); // start downloading the view's code immediately

  if (state.bulkDelete.activeTab !== view) {
    state.bulkDelete.activeTab = null;
    state.bulkDelete.selectedIds.clear();
  }
  if (state.bulkCopy.activeTab !== view) {
    state.bulkCopy.activeTab = null;
    state.bulkCopy.selectedIds.clear();
  }

  applyNavChrome(view);
  const [title] = VIEW_META[view];
  closeSidebarMobile();

  syncQuickChat(state.user, view, toast, {
    onExpand: (id) => setView('chat', { partnerId: id }),
  }); // Keep Quick Chat available outside the full Ledger Chat page.
  syncNotifications(state.user, view, toast); // Sidebar badge + "new message / friend request" toasts.

  const selfManagedLoader = view === 'timer' || view === 'chat' || view === 'games';
  const sameView = prevView === view && Boolean(state.dashboard) && !els.mainContent.classList.contains('is-loading');
  if (skipLoader || selfManagedLoader || sameView) {
    const painted = renderCurrentView({ partnerId });
    if (!sameView) {
      painted.then(() => {
        if (seq !== viewSwitchSeq) return;
        els.mainContent.classList.remove('view-enter', 'cl-fade-in');
        void els.mainContent.offsetWidth;
        els.mainContent.classList.add('cl-fade-in');
      });
    }
    return;
  }

  // Unified AppLoader transition across Dashboard, Salary, Expenses, Profile & Settings
  releaseOtherViews(view);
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

export function closeSidebarMobile() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.classList.add('hidden');
}

export function applySidebarCollapsed(collapsed) {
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

export function initSidebarCollapse() {
  try {
    applySidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
  } catch {
    applySidebarCollapsed(false);
  }
}

export function toggleSidebarCollapse() {
  applySidebarCollapsed(!els.appShell.classList.contains('sidebar-collapsed'));
}

function paintView(view, mod, partnerId) {
  switch (view) {
    case 'dashboard': mod.renderDashboardView(); break;
    case 'salary': mod.renderSalaryView(); break;
    case 'expenses': mod.renderExpensesView(); break;
    case 'chat': mountOrResumeChatView(mod, partnerId); break;
    case 'timer': mod.renderTimerView(els.mainContent, (msg, type = 'error') => toast(msg, type)); break;
    case 'games': mod.renderGamesView(els.mainContent, (msg, type = 'error') => toast(msg, type)); break;
    case 'profile': mod.renderProfileView(); break;
    case 'settings': mod.renderSettingsView(); break;
    default: break;
  }
}

// Renders the active view. Paints synchronously when the view's code is already loaded;
// otherwise shows a skeleton while it downloads. Always returns a promise.
export function renderCurrentView({ partnerId = null } = {}) {
  const view = VIEW_LOADERS[state.activeView] ? state.activeView : 'dashboard';
  releaseOtherViews(view);
  const mod = viewModules[view];
  if (mod) {
    paintView(view, mod, partnerId);
    return Promise.resolve();
  }
  const token = AppLoader.show(els.mainContent, { preset: view, mode: 'skeleton' });
  return loadViewModule(view).then(
    (loaded) => AppLoader.hide(els.mainContent, token, { reveal: true }).then((applied) => {
      if (!applied || state.activeView !== view) return;
      paintView(view, loaded, partnerId);
    }),
    () => AppLoader.hide(els.mainContent, token).then(() => {
      toast('Could not load this page. Please check your connection and reload.', 'error');
    }),
  );
}

export const bulk = createBulkController({
  state,
  container: els.mainContent,
  onRender: renderCurrentView,
  onRefresh: refreshAllData,
  onToast: toast,
});
