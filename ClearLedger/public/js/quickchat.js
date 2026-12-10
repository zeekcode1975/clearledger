// ============================================================================
// ClearLedger — Quick Chat
// Floating corner-snapping launcher that morphs into a compact chat card.
// All styles live in /css/chat.css. Unread badge updates come from
// notifications.js (no duplicate background polling).
// ============================================================================
import { createChat, setNextChatPartner } from './chat.js';
import { apiRequest } from './api.js';
import { showUnreadMessages, showFriendRequests, renderBadge } from './notifications.js';

const CORNER_KEY = 'cl_quickchat_corner';
const FAB = 54;
const MARGIN = 20;
const DRAG_THRESHOLD = 6;

const ICON_ATTRS = 'class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const CHAT_ICON = `<svg ${ICON_ATTRS}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></svg>`;
const CLOSE_ICON = `<svg ${ICON_ATTRS}><path d="M6 6l12 12M18 6L6 18" /></svg>`;
const EXPAND_ICON = `<svg ${ICON_ATTRS}><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>`;

let el = null;
let launch = null;
let panel = null;
let chat = null;
let me = null;
let notify = null;
let onExpandCb = null;
let isOpen = false;
let shouldShow = false;
let chatAllowed = null; // null = unknown, true/false = verified for current user
let checkSeq = 0;
let snapTimer = null;

function build() {
  // Remove legacy injected style block if an older script left one behind
  document.getElementById('qcx-styles')?.remove();

  el = document.createElement('div');
  el.className = 'qc qcx hidden';
  el.innerHTML = `
    <div class="qcx-card">
      <button type="button" class="qcx-launch" aria-label="Open messages" aria-expanded="false" aria-controls="qcx-panel">${CHAT_ICON}</button>
      <section id="qcx-panel" class="qcx-panel" role="dialog" aria-label="Messages" inert>
        <header class="qcx-bar">
          <strong>Messages</strong>
          <div class="qcx-bar-actions">
            <button type="button" class="chat-icon-btn qcx-expand" title="Open full Ledger Chat" aria-label="Open full Ledger Chat">${EXPAND_ICON}</button>
            <button type="button" class="chat-icon-btn qcx-close" title="Close messages" aria-label="Close messages">${CLOSE_ICON}</button>
          </div>
        </header>
        <div class="qcx-content"></div>
      </section>
    </div>
    <b class="qc-badge hidden"></b>`;
  document.body.appendChild(el);

  launch = el.querySelector('.qcx-launch');
  panel = el.querySelector('.qcx-panel');
  setCorner(readCorner());
  applyOpenState();
  renderBadge();

  el.querySelector('.qcx-close').addEventListener('click', () => {
    setOpen(false);
    launch.focus();
  });

  el.querySelector('.qcx-expand').addEventListener('click', () => {
    const activePartner = chat?.getActivePartner?.() || null;
    if (activePartner) setNextChatPartner(activePartner);
    setOpen(false);
    if (typeof onExpandCb === 'function') {
      onExpandCb(activePartner?.id ?? null);
    } else {
      document.querySelector('.nav-item[data-view="chat"]')?.click();
    }
  });

  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      if (document.querySelector('.chat-viewer') || document.querySelector('.chat-confirm-overlay')) return;
      e.stopPropagation();
      setOpen(false);
      launch.focus();
    }
  });

  enableDragging(launch);
}

function readCorner() {
  try {
    return localStorage.getItem(CORNER_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

function setCorner(corner) {
  el.classList.toggle('left', corner === 'left');
  el.classList.toggle('right', corner !== 'left');
  try {
    localStorage.setItem(CORNER_KEY, corner);
  } catch { /* storage can be blocked */ }
}

function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

function applyOpenState() {
  if (!el) return;
  el.classList.toggle('is-open', isOpen);
  launch.setAttribute('aria-expanded', String(isOpen));
  launch.setAttribute('aria-label', isOpen ? 'Messages open' : 'Open messages');
  launch.inert = isOpen;
  panel.inert = !isOpen;
}

function setOpen(open) {
  if (!el || open === isOpen) return;
  isOpen = open;
  if (open) askNotificationPermission();
  applyOpenState();

  if (open) {
    if (!chat) {
      chat = createChat(el.querySelector('.qcx-content'), me, {
        compact: true,
        notify,
        isActive: () => isOpen,
        onThreads: showUnreadMessages,
        onRequests: showFriendRequests,
      });
    } else {
      chat.refresh().catch(() => {});
    }
    el.querySelector('.qcx-close').focus({ preventScroll: true });
  }
}

function finishSnap(corner) {
  clearTimeout(snapTimer);
  snapTimer = null;
  el.classList.remove('snapping', 'dragging');
  el.removeAttribute('style');
  setCorner(corner);
}

function enableDragging(fab) {
  let start = null;

  fab.addEventListener('pointerdown', (e) => {
    if (isOpen) return;
    if (e.button !== undefined && e.button > 0) return;
    if (snapTimer) {
      clearTimeout(snapTimer);
      snapTimer = null;
      el.classList.remove('snapping');
    }
    const rect = el.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false };
    fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!start.moved) {
      start.moved = true;
      el.classList.add('dragging');
    }
    const left = Math.min(Math.max(start.left + dx, 0), window.innerWidth - FAB);
    const top = Math.min(Math.max(start.top + dy, 0), window.innerHeight - FAB);
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  });

  const finish = () => {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    if (!wasDrag) {
      setOpen(true);
      return;
    }
    const centerX = el.getBoundingClientRect().left + FAB / 2;
    const corner = centerX < window.innerWidth / 2 ? 'left' : 'right';
    el.classList.remove('dragging');
    el.classList.add('snapping');
    Object.assign(el.style, {
      left: `${corner === 'left' ? MARGIN : window.innerWidth - FAB - MARGIN}px`,
      top: `${window.innerHeight - FAB - MARGIN}px`,
    });
    snapTimer = setTimeout(() => {
      snapTimer = null;
      finishSnap(corner);
    }, 260);
  };

  fab.addEventListener('pointerup', finish);
  fab.addEventListener('pointercancel', finish);
  fab.addEventListener('click', (e) => {
    if (e.detail === 0) setOpen(true);
  });
}

async function verifyChatAccess(user) {
  const token = ++checkSeq;
  try {
    const data = await apiRequest('/api/chat/threads');
    if (token !== checkSeq || me?.id !== user.id) return;
    chatAllowed = true;
    showUnreadMessages(data?.items || []);
    if (shouldShow && el) el.classList.remove('hidden');
  } catch (err) {
    if (token !== checkSeq || me?.id !== user.id) return;
    if (err?.status === 403) {
      chatAllowed = false;
      if (el) el.classList.add('hidden');
    }
  }
}

export function syncQuickChat(user, view, toast, options = {}) {
  notify = toast ? (msg) => toast(msg, 'error') : null;
  onExpandCb = typeof options.onExpand === 'function' ? options.onExpand : null;

  const show = Boolean(user) && view !== 'chat';
  shouldShow = show;

  if (!show) {
    if (chat) {
      chat.destroy();
      chat = null;
    }
    isOpen = false;
    if (el) {
      el.classList.add('hidden');
      applyOpenState();
    }
    if (!user) {
      me = null;
      chatAllowed = null;
      checkSeq += 1;
    }
    return;
  }

  if (!el) build();

  const switchedUser = !me || me.id !== user.id;
  if (switchedUser) {
    if (chat) {
      chat.destroy();
      chat = null;
    }
    if (isOpen) {
      isOpen = false;
      applyOpenState();
    }
    me = user;
    chatAllowed = null;
  }

  if (chatAllowed === false) {
    el.classList.add('hidden');
    return;
  }

  if (chatAllowed === true) {
    el.classList.remove('hidden');
    renderBadge();
    return;
  }

  // First check for this user: optimistically show unless server returns 403
  if (user.email !== 'demo@clearledger.app') {
    el.classList.remove('hidden');
    renderBadge();
  }
  verifyChatAccess(user);
}