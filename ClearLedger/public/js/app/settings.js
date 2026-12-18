import { appearanceCardHTML, bindAppearanceControls } from '../theme.js';
import { todayStr, escapeHtml, apiRequest } from '../api.js';
import { CURRENCIES, PAY_FREQUENCIES } from './config.js';
import { clearAllLastInputs, closeModal, openModal, toast, withBusyButton } from './helpers.js';
import { hydrateUserAvatar, refreshAllData, showAuth } from './navigation.js';
import { els, state } from './state.js';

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

export function renderSettingsView() {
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
        <h3 class="card-title">Appearance</h3>
      </div>
      <div class="card-body" id="appearance-card-body">
        ${appearanceCardHTML()}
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

  bindAppearanceControls(toast);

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

