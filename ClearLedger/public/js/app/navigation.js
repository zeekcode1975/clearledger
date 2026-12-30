import * as chatView from '../chat.js';
import { createBulkController } from '../table.js';
import { destroyGamesView, renderGamesView } from '../games.js';
import { destroyTimerView, renderTimerView } from '../timer.js';
import { apiRequest } from '../api.js';
import { syncNotifications } from '../notifications.js';
import { syncQuickChat } from '../quickchat.js';
import { AppLoader } from '../loader.js';
import { resolveAvatar, avatarSVG } from '../avatars.js';
import { SIDEBAR_COLLAPSED_KEY, VIEW_META, presenceHeartbeatTimer, startPresenceHeartbeat } from './config.js';
import { renderDashboardView } from './dashboard.js';
import { renderExpensesView } from './expenses.js';
import { closeModal, toast } from './helpers.js';
import { renderProfileView } from './profile.js';
import { renderSalaryView } from './salary.js';
import { renderSettingsView } from './settings.js';
import { els, state, viewFromHash } from './state.js';

// ============================================================================
// 4. AUTH, DATA SYNC & NAVIGATION
// ============================================================================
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

export function showAuth() {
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
  clearRouteHash();
  els.appShell.classList.add('hidden');
  els.authScreen.classList.remove('hidden');
  syncQuickChat(null, '');
  syncNotifications(null, '');
  clearInterval(presenceHeartbeatTimer);
  document.title = 'Sign In — ClearLedger';
}

export async function enterApp(user) {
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
  return true;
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

function clearRouteHash() {
  if (!viewFromHash()) return;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  } catch {
    // ignore
  }
}

// Back/Forward buttons or a manually edited URL switch the view without a reload.
window.addEventListener('hashchange', () => {
  const view = viewFromHash();
  if (!view || !VIEW_META[view]) return;
  if (!state.user || els.appShell.classList.contains('hidden')) return;
  if (view !== state.activeView) setView(view);
});

let viewSwitchSeq = 0;

export function setView(view, { partnerId = null, skipLoader = false } = {}) {
  if (!VIEW_META[view]) view = 'dashboard';
  const prevView = state.activeView;
  state.activeView = view;
  syncUrl(view);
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

export function renderCurrentView({ partnerId = null } = {}) {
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

export const bulk = createBulkController({
  state,
  container: els.mainContent,
  onRender: renderCurrentView,
  onRefresh: refreshAllData,
  onToast: toast,
});

