import { setBusy } from '../busy.js';
import { escapeHtml } from '../api.js';

// ----------------------------------------------------------------------------
// 5. SHARED ACCESSIBLE CONFIRMATION DIALOG (replaces window.confirm)
// ----------------------------------------------------------------------------
export function openConfirmDialog({ title, message, confirmText = 'Confirm', danger = false, opener = null, onConfirm = null, busyText = 'Working...' }) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('.chat-confirm-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'chat-confirm-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'chat-confirm-title');
    overlay.innerHTML = `
      <div class="chat-confirm-dialog">
        <h4 id="chat-confirm-title">${escapeHtml(title)}</h4>
        <p>${escapeHtml(message)}</p>
        <div class="chat-confirm-actions">
          <button type="button" class="chat-pill" data-confirm-choice="cancel">Cancel</button>
          <button type="button" class="chat-pill ${danger ? 'danger' : 'accept'}" data-confirm-choice="ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;

    let working = false;
    const focusables = () => Array.from(overlay.querySelectorAll('button:not([disabled])'));
    const close = (result) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!working) close(false);
        return;
      }
      if (e.key === 'Tab') {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    overlay.addEventListener('click', (e) => {
      if (working) return;
      const choice = e.target.closest('[data-confirm-choice]');
      if (choice) {
        const isOk = choice.dataset.confirmChoice === 'ok';
        if (!isOk || typeof onConfirm !== 'function') {
          close(isOk);
          return;
        }
        working = true;
        const cancelBtn = overlay.querySelector('[data-confirm-choice="cancel"]');
        if (cancelBtn) cancelBtn.disabled = true;
        setBusy(choice, busyText);
        Promise.resolve()
          .then(onConfirm)
          .then(() => close(true))
          .catch((err) => { close(false); reject(err); });
        return;
      }
      if (e.target === overlay) close(false);
    });

    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    overlay.querySelector('[data-confirm-choice="ok"]')?.focus({ preventScroll: true });
  });
}

