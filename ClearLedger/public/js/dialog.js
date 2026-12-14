// ============================================================================
// ClearLedger — In-app confirmation dialog
// Replaces window.confirm() so prompts render with the app's own theme instead
// of the browser's "127.0.0.1:3850 says" popup.
//
// Usage:
//   const ok = await confirmDialog({ title, message, confirmText, danger });
//
// Optional: pass onConfirm (async) + busyText to keep the dialog open with a
// spinner on the confirm button while the work runs. The dialog closes when it
// finishes; if it throws, the dialog closes and the promise rejects.
//
// The dialog is appended to <body> and sits above the image viewer (z-index),
// traps Tab, closes on Esc / backdrop click, and restores focus to the element
// that opened it.
// ============================================================================

let active = null;

import { setBusy } from './busy.js';

export function confirmDialog({
  title = 'Are you sure?',
  message = '',
  confirmText = 'OK',
  cancelText = 'Cancel',
  danger = false,
  onConfirm = null,
  busyText = 'Working...',
} = {}) {
  // Only one dialog at a time: dismiss the previous one as "Cancel".
  if (active) active.cancel();

  return new Promise((resolve, reject) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'cl-confirm';
    overlay.innerHTML = `
      <div class="cl-confirm-backdrop" data-cl-backdrop></div>
      <div class="cl-confirm-box" role="alertdialog" aria-modal="true"
           aria-labelledby="cl-confirm-title" aria-describedby="cl-confirm-text">
        <h3 class="cl-confirm-title" id="cl-confirm-title"></h3>
        <p class="cl-confirm-text" id="cl-confirm-text"></p>
        <div class="cl-confirm-actions">
          <button type="button" class="btn btn-outline" data-cl-cancel></button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-cl-ok></button>
        </div>
      </div>`;

    const titleEl = overlay.querySelector('.cl-confirm-title');
    const textEl = overlay.querySelector('.cl-confirm-text');
    const cancelBtn = overlay.querySelector('[data-cl-cancel]');
    const okBtn = overlay.querySelector('[data-cl-ok]');

    // textContent (not innerHTML) so callers can pass user-controlled strings safely.
    titleEl.textContent = title;
    if (message) textEl.textContent = message;
    else textEl.remove();
    cancelBtn.textContent = cancelText;
    okBtn.textContent = confirmText;

    let settled = false;
    let working = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.classList.add('is-closing');
      setTimeout(() => overlay.remove(), 170);
      if (active && active.overlay === overlay) active = null;
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(value);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!working) finish(false);
      } else if (e.key === 'Tab') {
        // Keep focus inside the dialog (two buttons only).
        const order = working ? [okBtn] : [cancelBtn, okBtn];
        const index = order.indexOf(document.activeElement);
        e.preventDefault();
        const next = (index + (e.shiftKey ? order.length - 1 : 1)) % order.length;
        order[next].focus();
      }
    };

    overlay.querySelector('[data-cl-backdrop]').addEventListener('click', () => { if (!working) finish(false); });
    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', async () => {
      if (typeof onConfirm !== 'function') {
        finish(true);
        return;
      }
      if (working) return;
      working = true;
      cancelBtn.disabled = true;
      const restore = setBusy(okBtn, busyText);
      try {
        await onConfirm();
        finish(true);
      } catch (err) {
        restore();
        cancelBtn.disabled = false;
        working = false;
        finish(false);
        reject(err);
      }
    });
    document.addEventListener('keydown', onKey, true);

    active = { overlay, cancel: () => finish(false) };
    document.body.appendChild(overlay);
    // Destructive prompts default to the safe choice; everything else to OK.
    (danger ? cancelBtn : okBtn).focus({ preventScroll: true });
  });
}
