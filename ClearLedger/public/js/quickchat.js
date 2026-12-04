// ============================================================================
// ClearLedger — Quick Chat
// A small floating button (bottom corner) that opens a mini Ledger Chat panel.
// Drag it anywhere; when you let go it snaps to the bottom-LEFT or bottom-RIGHT
// corner (whichever is closer) and remembers that corner.
// ============================================================================
import { createChat } from './chat.js';
import { apiRequest } from './api.js';

const CORNER_KEY = 'cl_quickchat_corner';
const FAB = 54;           // button size (px)
const MARGIN = 20;        // distance from the screen edge (px)
const DRAG_THRESHOLD = 6; // movement below this counts as a click, not a drag

// Icons (same drawing style as chat.js)
const ICON_ATTRS = 'class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const CHAT_ICON = `<svg ${ICON_ATTRS}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></svg>`;
const CLOSE_ICON = `<svg ${ICON_ATTRS}><path d="M6 6l12 12M18 6L6 18" /></svg>`;

let el = null;            // the floating wrapper
let chat = null;          // the mini chat inside the panel
let me = null;            // signed-in user
let notify = null;        // error toast from app.js
let showToast = null;     // normal toast from app.js (used for "new message")
let lastUnread = null;    // unread count from the last check (null = not checked yet)
const BASE_TITLE = document.title;
let isOpen = false;
let badgeTimer = null;
let snapTimer = null;

// ----------------------------------------------------------------------------
// 1. BUILD THE WIDGET (once)
// ----------------------------------------------------------------------------
function build() {
  el = document.createElement('div');
  el.className = 'qc hidden';
  el.innerHTML = `
    <div class="qc-panel hidden" role="dialog" aria-label="Messages">
      <div class="qc-head"><strong>Messages</strong><button type="button" class="chat-icon-btn qc-close" aria-label="Close">${CLOSE_ICON}</button></div>
      <div class="qc-body"></div>
    </div>
    <button type="button" class="qc-fab" aria-label="Open messages">
      ${CHAT_ICON}
      <b class="qc-badge hidden"></b>
    </button>`;
  document.body.appendChild(el);
  setCorner(localStorage.getItem(CORNER_KEY) === 'left' ? 'left' : 'right');
  el.querySelector('.qc-close').addEventListener('click', () => setOpen(false));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) { setOpen(false); el.querySelector('.qc-fab').focus(); }
  });
  enableDragging(el.querySelector('.qc-fab'));
}

function setCorner(corner) {
  el.classList.toggle('left', corner === 'left');
  el.classList.toggle('right', corner !== 'left');
  try { localStorage.setItem(CORNER_KEY, corner); } catch { /* storage can be blocked */ }
}

function setBadge(count) {
  const badge = el.querySelector('.qc-badge');
  badge.textContent = count > 9 ? '9+' : String(count);
  badge.classList.toggle('hidden', !count);
}

// ----------------------------------------------------------------------------
// 1b. NEW MESSAGE NOTIFICATIONS
//     Called with the conversation list after every check. When the unread
//     count goes up, we show a toast, put the count in the tab title, and
//     (if the tab is in the background and you allowed it) a browser popup.
// ----------------------------------------------------------------------------
function updateUnread(threads) {
  const total = threads.reduce((n, t) => n + t.unread, 0);
  setBadge(total);
  document.title = total ? `(${total}) ${BASE_TITLE}` : BASE_TITLE;

  const isNew = lastUnread !== null && total > lastUnread;
  lastUnread = total;
  if (!isNew) return;

  const sender = threads.find((t) => t.unread && t.from_id !== me.id);
  const name = sender ? sender.full_name : 'a friend';
  if (showToast) showToast(`New message from ${name}`);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    new Notification('ClearLedger', { body: `New message from ${name}`, icon: '/favicon.svg' });
  }
}

// Ask once for browser popups (only allowed after a click)
function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

// ----------------------------------------------------------------------------
// 2. OPEN / CLOSE THE PANEL
// ----------------------------------------------------------------------------
function setOpen(open) {
  isOpen = open;
  if (open) askNotificationPermission();
  el.querySelector('.qc-panel').classList.toggle('hidden', !open);
  el.querySelector('.qc-fab').setAttribute('aria-expanded', String(open));
  if (open && !chat) {
    chat = createChat(el.querySelector('.qc-body'), me, {
      compact: true,
      notify,
      isActive: () => isOpen,
      onThreads: (threads) => updateUnread(threads),
    });
  } else if (open) {
    chat.refresh().catch(() => {});
  }
}

// ----------------------------------------------------------------------------
// 3. DRAG & SNAP TO A BOTTOM CORNER
// ----------------------------------------------------------------------------
function finishSnap(corner) {
  clearTimeout(snapTimer);
  el.classList.remove('snapping', 'dragging');
  el.removeAttribute('style'); // hand positioning back to the corner classes
  setCorner(corner);
}

function enableDragging(fab) {
  let start = null; // { x, y, left, top, moved }

  fab.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return; // left button / touch only
    if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; el.classList.remove('snapping'); } // grabbed mid-snap
    const rect = el.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false };
    fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!start.moved) { start.moved = true; setOpen(false); el.classList.add('dragging'); }
    // follow the finger/mouse, but stay inside the screen
    const left = Math.min(Math.max(start.left + dx, 0), window.innerWidth - FAB);
    const top = Math.min(Math.max(start.top + dy, 0), window.innerHeight - FAB);
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  });

  const finish = () => {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    if (!wasDrag) { setOpen(!isOpen); return; } // a plain click or tap
    // let go: snap to the nearer bottom corner
    const centerX = el.getBoundingClientRect().left + FAB / 2;
    const corner = centerX < window.innerWidth / 2 ? 'left' : 'right';
    el.classList.remove('dragging');
    el.classList.add('snapping');
    Object.assign(el.style, {
      left: `${corner === 'left' ? MARGIN : window.innerWidth - FAB - MARGIN}px`,
      top: `${window.innerHeight - FAB - MARGIN}px`,
    });
    snapTimer = setTimeout(() => { snapTimer = null; finishSnap(corner); }, 260);
  };
  fab.addEventListener('pointerup', finish);
  fab.addEventListener('pointercancel', finish);

  // Keyboard (Enter / Space) fires a click with no pointer — mouse and touch are handled above
  fab.addEventListener('click', (e) => { if (e.detail === 0) setOpen(!isOpen); });
}

// ----------------------------------------------------------------------------
// 4. SHOW / HIDE (called by app.js on login, logout and every page change)
// ----------------------------------------------------------------------------
async function refreshBadge() {
  if (isOpen || !me) return; // the open chat keeps its own badge up to date
  try {
    const data = await apiRequest('/api/chat/threads');
    updateUnread(data.items); // also runs in a background tab, so you still get notified
    el.classList.remove('hidden');
  } catch (err) {
    if (err.status === 403) { el.classList.add('hidden'); clearInterval(badgeTimer); } // e.g. demo account: chat is not available
  }
}

export function syncQuickChat(user, view, toast) {
  notify = toast ? (msg) => toast(msg, 'error') : null;
  showToast = toast ? (msg) => toast(msg, 'success') : null;
  const show = Boolean(user) && view !== 'chat'; // the full Chat page already shows everything
  if (!show) {
    clearInterval(badgeTimer);
    if (chat) { chat.destroy(); chat = null; }
    isOpen = false;
    if (el) { el.classList.add('hidden'); el.querySelector('.qc-panel').classList.add('hidden'); }
    if (!user) { me = null; lastUnread = null; document.title = BASE_TITLE; }
    return;
  }
  if (!el) build();
  if (me && me.id !== user.id) { // a different account signed in
    if (chat) { chat.destroy(); chat = null; }
    lastUnread = null;
  }
  me = user;
  clearInterval(badgeTimer);
  refreshBadge();
  badgeTimer = setInterval(refreshBadge, 10000);
}
