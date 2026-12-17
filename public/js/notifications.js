// ============================================================================
// ClearLedger — Notifications
// Keeps #nav-chat-badge and .qc-badge in sync and announces new messages,
// incoming friend requests, and accepted requests.
// ============================================================================
import { apiRequest } from './api.js';

const CHECK_EVERY_MS = 10000;

let me = null;
let currentView = '';
let toast = null;
let timer = null;
let lastSeen = null;
let inFlight = false;
let activeCheckToken = 0;
const counts = { messages: 0, requests: 0 };

function setBubble(bubble, count) {
  if (!bubble) return;
  bubble.textContent = count > 99 ? '99+' : String(count);
  bubble.classList.toggle('hidden', !count);
}

export function getBadgeCounts() {
  return { ...counts, total: counts.messages + counts.requests };
}

export function renderBadge() {
  const total = counts.messages + counts.requests;
  const label = total > 99 ? '99+' : String(total);
  const sidebarBubble = document.getElementById('nav-chat-badge');
  setBubble(sidebarBubble, total);
  setBubble(document.querySelector('.qc-badge'), total);
  if (sidebarBubble?.parentElement) {
    sidebarBubble.parentElement.setAttribute(
      'aria-label',
      total ? `Ledger Chat, ${total} new` : 'Ledger Chat'
    );
  }

  const plainTitle = document.title.replace(/^\(\d+\+?\) /, '');
  document.title = total ? `(${label}) ${plainTitle}` : plainTitle;
}

function isMuted(thread) {
  try {
    return Boolean(JSON.parse(localStorage.getItem(`cl_chat_prefs_${me?.id}`))?.[thread.id]?.mute);
  } catch {
    return false;
  }
}

export function showUnreadMessages(threads) {
  const list = (Array.isArray(threads) ? threads : []).filter((thread) => !isMuted(thread));
  counts.messages = list.reduce((sum, thread) => sum + (Number(thread?.unread) || 0), 0);
  renderBadge();
}

export function showFriendRequests(incoming) {
  const list = Array.isArray(incoming) ? incoming : [];
  counts.requests = list.length;
  renderBadge();
}

function canShowDesktopNotification() {
  return 'Notification' in window && Notification.permission === 'granted';
}

function announce(text, label) {
  if (toast) toast(text, 'info', label);
  if (document.hidden && canShowDesktopNotification()) {
    try {
      const n = new Notification(label ? `ClearLedger — ${label}` : 'ClearLedger', {
        body: text,
        icon: '/favicon.svg',
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // Some mobile browsers expose window.Notification without allowing direct construction
    }
  }
}

function announceNews(now) {
  const before = lastSeen;

  if (!before) {
    const waiting = now.incoming.length;
    if (waiting === 1) announce(`${now.incoming[0].full_name} wants to be your friend`, 'Friend request');
    if (waiting > 1) announce(`${waiting} people are waiting for your reply`, 'Friend requests');
    return;
  }

  if (currentView !== 'chat') {
    now.threads
      .filter((thread) => !isMuted(thread) && (Number(thread.unread) || 0) > (before.unread.get(thread.id) || 0))
      .forEach((thread) => announce(`${thread.full_name} sent you a message`, 'New message'));
  }

  now.incoming
    .filter((person) => !before.incomingIds.has(person.request_id))
    .forEach((person) => announce(`${person.full_name} wants to be your friend`, 'Friend request'));

  now.friends
    .filter((person) => before.outgoingIds.has(person.id) && !before.friendIds.has(person.id))
    .forEach((person) => announce(`${person.full_name} accepted your friend request`, 'Accepted'));
}

async function checkForNews({ force = false } = {}) {
  const user = me;
  if (!user || inFlight) return;
  if (!force && document.hidden && !canShowDesktopNotification()) return;
  // Full Ledger Chat already polls threads & friend requests while active in a visible tab.
  if (!force && !document.hidden && currentView === 'chat') return;

  const token = ++activeCheckToken;
  inFlight = true;
  try {
    const [threads, friends, requests] = await Promise.all([
      apiRequest('/api/chat/threads', { timeoutMs: 10000 }),
      apiRequest('/api/chat/friends', { timeoutMs: 10000 }),
      apiRequest('/api/chat/friend-requests', { timeoutMs: 10000 }),
    ]);
    if (me !== user || token !== activeCheckToken) return;

    const now = {
      threads: Array.isArray(threads?.items) ? threads.items : [],
      friends: Array.isArray(friends?.items) ? friends.items : [],
      incoming: Array.isArray(requests?.incoming) ? requests.incoming : [],
    };
    const outgoing = Array.isArray(requests?.outgoing) ? requests.outgoing : [];

    announceNews(now);
    showUnreadMessages(now.threads);
    showFriendRequests(now.incoming);

    lastSeen = {
      unread: new Map(now.threads.map((thread) => [thread.id, Number(thread.unread) || 0])),
      incomingIds: new Set(now.incoming.map((person) => person.request_id)),
      outgoingIds: new Set(outgoing.map((person) => person.id)),
      friendIds: new Set(now.friends.map((person) => person.id)),
    };
  } catch (err) {
    if (err?.status === 403 && me === user) {
      clearInterval(timer);
      timer = null;
    }
  } finally {
    if (token === activeCheckToken) inFlight = false;
  }
}

export function syncNotifications(user, view, toastFn) {
  currentView = view;
  toast = toastFn || null;

  if (!user) {
    activeCheckToken += 1;
    inFlight = false;
    clearInterval(timer);
    timer = null;
    me = null;
    lastSeen = null;
    showUnreadMessages([]);
    showFriendRequests([]);
    return;
  }

  if (me && me.id === user.id) {
    renderBadge();
    return;
  }

  activeCheckToken += 1;
  inFlight = false;
  me = user;
  lastSeen = null;
  clearInterval(timer);
  checkForNews({ force: true });
  timer = setInterval(() => checkForNews(), CHECK_EVERY_MS);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && me) checkForNews({ force: true });
});
