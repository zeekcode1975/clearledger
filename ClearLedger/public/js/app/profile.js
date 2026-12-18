import { formatDate, escapeHtml, apiRequest } from '../api.js';
import { resolveAvatar, DEFAULT_AVATARS, avatarSVG, pickOtherRandomAvatar } from '../avatars.js';
import { toast, withBusyButton } from './helpers.js';
import { avatarCacheKey, hydrateUserAvatar, updateUserUI } from './navigation.js';
import { els, state } from './state.js';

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

export function renderProfileView() {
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
                <input type="password" id="new-pass" name="new_password" minlength="8" required autocomplete="new-password" ${isDemo ? 'disabled' : ''} placeholder="At least 6 characters" />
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
                <input type="password" id="confirm-pass" name="confirm_password" minlength="8" required autocomplete="new-password" ${isDemo ? 'disabled' : ''} placeholder="Re-enter new password" />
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

