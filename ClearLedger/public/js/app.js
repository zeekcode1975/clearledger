import { initTableSorting } from './table.js';
import { closeActivePicker, initCustomPickers } from './pickers.js';
import { apiRequest, setUnauthorizedHandler } from './api.js';
import { toggleTheme, initTheme } from './theme.js';
import { clearAllDrafts, clearAllLastInputs, closeModal, toast, withBusyButton } from './app/helpers.js';
import { applySidebarCollapsed, bulk, closeSidebarMobile, closeTopbarMenus, enterApp, initSidebarCollapse, REMEMBER_EMAIL_KEY, revalidateData, setView, showAuth, toggleSidebarCollapse, tryEnterFromCache, updateUserUI } from './app/navigation.js';
import { els, state } from './app/state.js';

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
  // The app never stores an email or password itself: remembering credentials is left to the browser's own
  // password manager. (Set to true only if you want the old opt-in "remember my email" value in localStorage back.)
  const REMEMBER_EMAIL_ENABLED = false;
  if (!REMEMBER_EMAIL_ENABLED) {
    localStorage.removeItem(REMEMBER_EMAIL_KEY);
    document.getElementById('login-remember')?.closest('label')?.classList.add('hidden');
  }
  const savedEmail = REMEMBER_EMAIL_ENABLED ? localStorage.getItem(REMEMBER_EMAIL_KEY) : null;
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
        if (REMEMBER_EMAIL_ENABLED && loginRememberEl?.checked) localStorage.setItem(REMEMBER_EMAIL_KEY, emailVal);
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
    // Local state is cleared first, synchronously: saved route/tab state, snapshot, active view and URL are
    // reset to the dashboard and the login screen is shown before the server request even starts.
    closeTopbarMenus();
    clearAllLastInputs();
    clearAllDrafts(); // an explicit sign-out also erases unsaved form drafts (an expired session keeps them)
    state.user = null;
    showAuth({ reason: 'signout' });
    toast('Signed out');
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Local state is already cleared even if the network request fails
    }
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
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);

  // Quick Entry menu
  els.quickAddBtn.addEventListener('click', (e) => {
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
      if (btn.dataset.quick === 'salary') import('./app/salary.js').then((m) => m.openSalaryModal());
      if (btn.dataset.quick === 'expense') import('./app/expenses.js').then((m) => m.openExpenseModal());
    });
  });

  // Modal close
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  // Backdrop click closes the modal only if the press AND the release both happened on the backdrop.
  // Pressing inside the form (selecting text, dragging a slider/input) and letting go over the backdrop makes the
  // browser fire a "click" on the overlay, so the click alone can't be trusted.
  let pressedOnBackdrop = null; // null = unknown (keyboard / programmatic click)
  let releasedOnBackdrop = null;
  els.modalOverlay.addEventListener('pointerdown', (e) => {
    pressedOnBackdrop = e.target === els.modalOverlay;
    releasedOnBackdrop = null;
  });
  els.modalOverlay.addEventListener('pointerup', (e) => {
    releasedOnBackdrop = e.target === els.modalOverlay;
  });
  els.modalOverlay.addEventListener('pointercancel', () => {
    pressedOnBackdrop = null;
    releasedOnBackdrop = null;
  });
  els.modalOverlay.addEventListener('click', (e) => {
    const pressed = pressedOnBackdrop;
    const released = releasedOnBackdrop;
    pressedOnBackdrop = null;
    releasedOnBackdrop = null;
    if (e.target !== els.modalOverlay) return;
    if (pressed === false || released === false) return; // press or release was inside the form: keep it open
    closeModal();
  });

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

async function boot() {
  initTheme();
  initSidebarCollapse();
  initCustomPickers();
  setUnauthorizedHandler(() => {
    if (state.user) {
      clearAllLastInputs();
      state.user = null;
      showAuth({ reason: 'expired' });
      toast('Session expired. Please sign in again.', 'error');
    }
  });
  bindEvents();
  initTableSorting({
    mainContent: els.mainContent,
    modalBody: els.modalBody,
    getActiveView: () => state.activeView,
  });

  // Paint instantly from this tab's saved snapshot (if any), then revalidate in parallel with the session check.
  const cachedUser = tryEnterFromCache();
  const revalidating = cachedUser ? revalidateData() : null;

  try {
    const me = await apiRequest('/api/auth/me');
    state.googleEnabled = Boolean(me.google_enabled);
    if (me.authenticated && me.user) {
      if (cachedUser && cachedUser.id === me.user.id) {
        state.user = me.user;
        updateUserUI();
        await revalidating;
      } else {
        await enterApp(me.user, { restoreRoute: true });
      }
    } else {
      showAuth({ reason: cachedUser ? 'expired' : 'boot' });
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
    if (cachedUser) toast('Could not reach the server. Showing your last saved data.', 'error');
    else showAuth({ reason: 'boot' });
  }
}

boot();

