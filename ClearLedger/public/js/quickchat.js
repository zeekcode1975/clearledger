// ============================================================================
// ClearLedger — Quick Chat
// A small floating button (bottom corner). Click it and the button itself
// expands into a chat box (the circle grows into a card, anchored to its
// corner). Drag the closed button anywhere; when you let go it snaps to the
// bottom-LEFT or bottom-RIGHT corner (whichever is closer) and remembers it.
// ============================================================================
import { createChat } from './chat.js';
import { apiRequest } from './api.js';
import { showUnreadMessages, showFriendRequests } from './notifications.js';

const CORNER_KEY = 'cl_quickchat_corner';
const FAB = 54;           // closed button size (px)
const MARGIN = 20;        // distance from the screen edge (px)
const DRAG_THRESHOLD = 6; // movement below this counts as a click, not a drag
const STYLE_ID = 'qcx-styles';

// Icons (same drawing style as chat.js)
const ICON_ATTRS = 'class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const CHAT_ICON = `<svg ${ICON_ATTRS}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></svg>`;
const CLOSE_ICON = `<svg ${ICON_ATTRS}><path d="M6 6l12 12M18 6L6 18" /></svg>`;

// All widget styles live here so the morph animation, sizes and corner logic
// stay in one place. Class names are prefixed "qcx-" so they cannot clash with
// older .qc-panel / .qc-fab / .qc-head rules (those are now unused).
const STYLES = `
.qc.qcx {
  --qcx-w: min(380px, calc(100vw - 40px));
  --qcx-h: min(560px, calc(100vh - 40px));
  --qcx-ease: cubic-bezier(0.22, 0.9, 0.3, 1);
  --qcx-z: 900;
  position: fixed; top: auto; bottom: ${MARGIN}px;
  width: ${FAB}px; height: ${FAB}px;
  margin: 0; padding: 0; display: block;
  background: none; border: 0; box-shadow: none;
  z-index: var(--qcx-z);
}
@supports (height: 100dvh) {
  .qc.qcx { --qcx-h: min(560px, calc(100dvh - 40px)); }
}
.qc.qcx.hidden { display: none; }
.qc.qcx.right { right: ${MARGIN}px; left: auto; }
.qc.qcx.left { left: ${MARGIN}px; right: auto; }
.qc.qcx.snapping { transition: left 0.26s var(--qcx-ease), top 0.26s var(--qcx-ease); }

/* The morphing surface: circle when closed, card when open */
.qcx .qcx-card {
  position: absolute; bottom: 0;
  width: ${FAB}px; height: ${FAB}px; border-radius: ${FAB / 2}px;
  overflow: hidden;
  background: var(--accent); color: #fff;
  border: 1px solid transparent;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.24);
  transition:
    width 0.32s var(--qcx-ease), height 0.32s var(--qcx-ease),
    border-radius 0.32s var(--qcx-ease), background-color 0.22s ease,
    border-color 0.22s ease, box-shadow 0.22s ease;
}
.qc.qcx.right .qcx-card { right: 0; }
.qc.qcx.left .qcx-card { left: 0; }
.qc.qcx.is-open .qcx-card {
  width: var(--qcx-w); height: var(--qcx-h); border-radius: 18px;
  /* Same glass as every other panel, so the Panel Opacity and Glass Blur
     sliders in Settings > Appearance control this box too */
  background: var(--card-glass); color: var(--text-primary);
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  border-color: var(--card-edge, var(--border-strong));
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.28), var(--glass-edge);
}
.qc.qcx.dragging .qcx-card { box-shadow: 0 14px 34px rgba(15, 23, 42, 0.34); cursor: grabbing; }

/* Closed state: the launcher button */
.qcx .qcx-launch {
  position: absolute; inset: 0; width: 100%; height: 100%;
  display: grid; place-items: center;
  margin: 0; padding: 0; border: 0; border-radius: inherit;
  background: transparent; color: inherit; cursor: pointer;
  touch-action: none; -webkit-tap-highlight-color: transparent;
  transition: opacity 0.16s ease, transform 0.22s var(--qcx-ease), background-color 0.15s ease;
}
.qcx .qcx-launch:hover { background: rgba(255, 255, 255, 0.12); }
.qcx .qcx-launch:focus-visible { outline: 2px solid #fff; outline-offset: -5px; }
.qcx .qcx-launch .chat-icon { width: 24px; height: 24px; }
.qc.qcx.is-open .qcx-launch { opacity: 0; transform: scale(0.7); pointer-events: none; }

/* Open state: the chat panel, always laid out at full size and clipped by the card */
.qcx .qcx-panel {
  position: absolute; bottom: 0;
  width: var(--qcx-w); height: var(--qcx-h);
  display: flex; flex-direction: column;
  opacity: 0; visibility: hidden;
  transition: opacity 0.1s ease, visibility 0s linear 0.32s;
}
.qc.qcx.right .qcx-panel { right: 0; }
.qc.qcx.left .qcx-panel { left: 0; }
.qc.qcx.is-open .qcx-panel {
  opacity: 1; visibility: visible;
  transition: opacity 0.2s ease 0.12s, visibility 0s;
}
.qcx .qcx-bar {
  flex: none; display: flex; align-items: center; justify-content: space-between;
  padding: 10px 10px 10px 16px; border-bottom: 1px solid var(--border);
  color: var(--text-primary);
}
.qcx .qcx-content { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.qcx .qcx-content > .chat-shell {
  flex: 1 1 auto; height: 100%; min-height: 0; max-height: none;
  /* The card already supplies the glass; the chat inside must not add a second layer */
  background: transparent; border: 0; border-radius: 0; box-shadow: none;
  backdrop-filter: none; -webkit-backdrop-filter: none;
}

/* Unread bubble: sits on the closed button, hidden while the chat is open */
.qc.qcx .qc-badge {
  position: absolute; top: -4px; right: -4px; z-index: 1;
  min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center;
  border-radius: 10px; border: 2px solid var(--bg-surface);
  background: var(--crimson, #be123c); color: #fff;
  font-size: 11px; font-weight: 700; line-height: 1; font-style: normal;
  pointer-events: none;
}
.qc.qcx .qc-badge.hidden, .qc.qcx.is-open .qc-badge { display: none; }

@media (prefers-reduced-motion: reduce) {
  .qcx .qcx-card, .qcx .qcx-launch, .qcx .qcx-panel,
  .qc.qcx.snapping { transition-duration: 0s !important; transition-delay: 0s !important; }
}
`;

let el = null;            // the floating wrapper
let launch = null;        // the closed-state button (also the drag handle)
let panel = null;         // the open-state chat panel
let chat = null;          // the mini chat inside the panel
let me = null;            // signed-in user
let notify = null;        // error toast from app.js
let isOpen = false;
let shouldShow = false;   // false on the full Chat page and when signed out
let badgeTimer = null;
let snapTimer = null;

// ----------------------------------------------------------------------------
// 1. BUILD THE WIDGET (once)
// ----------------------------------------------------------------------------
function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function build() {
  injectStyles();
  el = document.createElement('div');
  el.className = 'qc qcx hidden';
  el.innerHTML = `
    <div class="qcx-card">
      <button type="button" class="qcx-launch" aria-label="Open messages" aria-expanded="false" aria-controls="qcx-panel">${CHAT_ICON}</button>
      <section id="qcx-panel" class="qcx-panel" role="dialog" aria-label="Messages" inert>
        <header class="qcx-bar">
          <strong>Messages</strong>
          <button type="button" class="chat-icon-btn qcx-close" aria-label="Close messages">${CLOSE_ICON}</button>
        </header>
        <div class="qcx-content"></div>
      </section>
    </div>
    <b class="qc-badge hidden"></b>`;
  document.body.appendChild(el);

  launch = el.querySelector('.qcx-launch');
  panel = el.querySelector('.qcx-panel');
  setCorner(localStorage.getItem(CORNER_KEY) === 'left' ? 'left' : 'right');
  applyOpenState();

  el.querySelector('.qcx-close').addEventListener('click', () => { setOpen(false); launch.focus(); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) { e.stopPropagation(); setOpen(false); launch.focus(); }
  });
  enableDragging(launch);
}

function setCorner(corner) {
  el.classList.toggle('left', corner === 'left');
  el.classList.toggle('right', corner !== 'left');
  try { localStorage.setItem(CORNER_KEY, corner); } catch { /* storage can be blocked */ }
}

// Ask once for browser popups (only allowed after a click)
function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

// ----------------------------------------------------------------------------
// 2. OPEN / CLOSE (the button morphs into the chat box and back)
// ----------------------------------------------------------------------------
// Mirror `isOpen` onto the DOM. The side that is not showing is `inert`, so it
// cannot be focused or clicked while hidden.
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
        // Keep the bubbles fresh (notifications.js draws them on this button and the sidebar)
        onThreads: showUnreadMessages,
        onRequests: showFriendRequests,
      });
    } else {
      chat.refresh().catch(() => {});
    }
    el.querySelector('.qcx-close').focus({ preventScroll: true });
  }
}

// ----------------------------------------------------------------------------
// 3. DRAG & SNAP TO A BOTTOM CORNER (only while the button is closed)
// ----------------------------------------------------------------------------
function finishSnap(corner) {
  clearTimeout(snapTimer);
  snapTimer = null;
  el.classList.remove('snapping', 'dragging');
  el.removeAttribute('style'); // hand positioning back to the corner classes
  setCorner(corner);
}

function enableDragging(fab) {
  let start = null; // { x, y, left, top, moved }

  fab.addEventListener('pointerdown', (e) => {
    if (isOpen) return;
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
    if (!start.moved) { start.moved = true; el.classList.add('dragging'); }
    // follow the finger/mouse, but stay inside the screen
    const left = Math.min(Math.max(start.left + dx, 0), window.innerWidth - FAB);
    const top = Math.min(Math.max(start.top + dy, 0), window.innerHeight - FAB);
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  });

  const finish = () => {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    if (!wasDrag) { setOpen(true); return; } // a plain click or tap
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
  fab.addEventListener('click', (e) => { if (e.detail === 0) setOpen(true); });
}

// ----------------------------------------------------------------------------
// 4. SHOW / HIDE (called by app.js on login, logout and every page change)
// ----------------------------------------------------------------------------
async function refreshBadge() {
  if (isOpen || !me || !shouldShow) return; // the open chat keeps its own badge up to date
  const asked = me;
  try {
    const data = await apiRequest('/api/chat/threads');
    // The answer can arrive after the user moved to the Chat page, signed out or
    // switched account. In that case it must not bring the button back.
    if (!shouldShow || me !== asked) return;
    showUnreadMessages(data.items); // notifications.js puts the number on this button
    el.classList.remove('hidden');
  } catch (err) {
    if (!shouldShow || me !== asked) return;
    if (err.status === 403) { el.classList.add('hidden'); clearInterval(badgeTimer); } // e.g. demo account: chat is not available
  }
}

export function syncQuickChat(user, view, toast) {
  notify = toast ? (msg) => toast(msg, 'error') : null;
  const show = Boolean(user) && view !== 'chat'; // the full Chat page already shows everything
  shouldShow = show;
  if (!show) {
    clearInterval(badgeTimer);
    if (chat) { chat.destroy(); chat = null; }
    isOpen = false;
    if (el) { el.classList.add('hidden'); applyOpenState(); }
    if (!user) me = null;
    return;
  }
  if (!el) build();
  if (me && me.id !== user.id) { // a different account signed in
    if (chat) { chat.destroy(); chat = null; }
    if (isOpen) { isOpen = false; applyOpenState(); }
  }
  me = user;
  clearInterval(badgeTimer);
  // Show the launcher at once; the unread number catches up on its own. This
  // keeps Quick Chat available even when the first thread check is slow.
  if (user.email !== 'demo@clearledger.app') el.classList.remove('hidden');
  refreshBadge();
  badgeTimer = setInterval(refreshBadge, 10000);
}
