import { closeActivePicker, enhancePickers } from '../pickers.js';
import { withBusy } from '../busy.js';
import { formatMoney, escapeHtml, currentMonthStr } from '../api.js';
import { PAYSLIP_MARK } from './config.js';
import { els, state } from './state.js';

// ============================================================================
// 3. UI & DOMAIN HELPERS
// ============================================================================
export const money = (v) => formatMoney(v, state.user?.currency || 'PHP');
export const salaryFactor = (days) => (Number(days) > 0 ? Number(days) : 1);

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

export function toast(msg, type = 'success', label = '') {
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

export function withBusyButton(btn, busyText, task) {
  return withBusy(btn, busyText, task);
}

let modalCloseTimer = null;
let modalReturnFocusEl = null;
let modalTrapBound = false;

const MODAL_FOCUSABLE = 'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Keeps Tab / Shift+Tab inside the open modal (aria-modal alone does not do this).
function trapModalTab(e) {
  if (e.key !== 'Tab' || els.modalOverlay.classList.contains('hidden')) return;
  const active = document.activeElement;
  // Custom pickers and confirm dialogs render outside the modal box; leave their own keyboard handling alone.
  if (active?.closest?.('.cl-popover, .chat-confirm-overlay')) return;
  const nodes = [...els.modalBox.querySelectorAll(MODAL_FOCUSABLE)].filter((n) => n.getClientRects().length > 0);
  if (!nodes.length) {
    e.preventDefault();
    return;
  }
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (!els.modalBox.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export function openModal(title, html, { wide = false } = {}) {
  closeActivePicker();
  // Cancel a close that is still animating so a follow-up modal opens cleanly.
  clearTimeout(modalCloseTimer);
  const wasOpen = !els.modalOverlay.classList.contains('hidden') && !els.modalOverlay.classList.contains('is-closing');
  if (!wasOpen && document.activeElement instanceof HTMLElement) {
    modalReturnFocusEl = document.activeElement;
  }
  if (!modalTrapBound) {
    document.addEventListener('keydown', trapModalTab);
    modalTrapBound = true;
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

export function closeModal() {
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

export function loadLastInput(kind) {
  try {
    const raw = localStorage.getItem(lastInputKey(kind));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLastInput(kind, data) {
  try {
    localStorage.setItem(lastInputKey(kind), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAllLastInputs() {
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

// ---------------------------------------------------------------------------
// Form drafts: autosaved on every change, kept when the modal is closed (X, Cancel, backdrop, Esc),
// deleted only after a successful save, when the user presses Clear, or on explicit sign-out.
// Each form has its own key, so the payslip and expense drafts never overwrite each other.
// ---------------------------------------------------------------------------
function draftKey(kind) {
  return `cl_draft_${state.user?.id || 'anon'}_${kind}`;
}

export function loadDraft(kind) {
  try {
    const raw = localStorage.getItem(draftKey(kind));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.data === 'object' ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveDraft(kind, data) {
  try {
    localStorage.setItem(draftKey(kind), JSON.stringify({ v: 1, ts: Date.now(), data }));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDraft(kind) {
  try {
    localStorage.removeItem(draftKey(kind));
    localStorage.removeItem(lastInputKey(kind)); // old "remember last entry" value: never pre-fills a new form again
  } catch {
    // Ignore storage errors
  }
}

export function clearAllDrafts() {
  try {
    const prefix = state.user?.id ? `cl_draft_${state.user.id}_` : 'cl_draft_';
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function shiftMonth(yyyyMm, delta) {
  const [y, m] = String(yyyyMm || currentMonthStr()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function getAvailableMonths() {
  return Array.from(
    new Set([
      state.selectedMonth,
      currentMonthStr(),
      ...state.salaries.map((s) => String(s.pay_date || '').slice(0, 7)).filter(Boolean),
      ...state.expenses.map((e) => String(e.expense_date || '').slice(0, 7)).filter(Boolean),
    ])
  ).sort((a, b) => b.localeCompare(a));
}

export function getDatePeriods(yyyyMm) {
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

export function getPeriodDates(yyyyMm, periodKey) {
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

export function splitSalaryNotes(raw) {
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

export function packSalaryNotes(text, details) {
  const t = String(text || '').trim();
  return `${t ? `${t}\n` : ''}${PAYSLIP_MARK}${JSON.stringify(details)}`;
}

