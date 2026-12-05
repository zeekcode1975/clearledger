// ============================================================================
// ClearLedger — Notifications
// Keeps the red bubble on the "Ledger Chat" sidebar link and on the floating
// Quick Message button up to date, and shows a small toast when something new
// happens:
//   - a friend sends you a message
//   - someone sends you a friend request
//   - someone accepts a friend request you sent
//
// How it works: every few seconds we ask the server for your conversations,
// friends and friend requests, then compare them with what we saw last time.
//
//   1. Settings & state
//   2. The red bubbles
//   3. Checking the server for news
//   4. Start / stop (called by app.js)
// ============================================================================
import { apiRequest } from './api.js';

// ----------------------------------------------------------------------------
// 1. SETTINGS & STATE
// ----------------------------------------------------------------------------
const CHECK_EVERY_MS = 10000;

let me = null;          // signed-in user (null = signed out)
let currentView = '';   // page being shown, e.g. 'dashboard' or 'chat'
let toast = null;       // toast function from app.js
let timer = null;       // the repeating check
let lastSeen = null;    // what the previous check found (null = nothing checked yet)
const counts = { messages: 0, requests: 0 }; // the two numbers behind the badge

// ----------------------------------------------------------------------------
// 2. THE RED BUBBLES
//    Unread messages + waiting friend requests, shown as one number on:
//      - the "Ledger Chat" link in the sidebar
//      - the floating Quick Message button
//    (The Chats / Requests tabs inside the chat draw their own bubbles in chat.js.)
// ----------------------------------------------------------------------------
// Put a number on one bubble, or hide the bubble when there is nothing new
function setBubble(bubble, count) {
  if (!bubble) return; // e.g. the Quick Message button has not been built yet
  bubble.textContent = count > 99 ? '99+' : String(count);
  bubble.classList.toggle('hidden', !count);
}

function renderBadge() {
  const total = counts.messages + counts.requests;
  const label = total > 99 ? '99+' : String(total);
  const sidebarBubble = document.getElementById('nav-chat-badge');
  setBubble(sidebarBubble, total);
  setBubble(document.querySelector('.qc-badge'), total);
  if (sidebarBubble) sidebarBubble.parentElement.setAttribute('aria-label', total ? `Ledger Chat, ${total} new` : 'Ledger Chat');

  // Same number in the browser tab title, e.g. "(2) Dashboard — ClearLedger"
  const plainTitle = document.title.replace(/^\(\d+\+?\) /, '');
  document.title = total ? `(${label}) ${plainTitle}` : plainTitle;
}

// The chat windows already load this data, so they pass it on here.
// That way the badge drops the moment you read a message or answer a request.
export function showUnreadMessages(threads) {
  counts.messages = threads.reduce((sum, thread) => sum + thread.unread, 0);
  renderBadge();
}

export function showFriendRequests(incoming) {
  counts.requests = incoming.length;
  renderBadge();
}

// ----------------------------------------------------------------------------
// 3. CHECKING THE SERVER FOR NEWS
// ----------------------------------------------------------------------------
function announce(text, label) {
  if (toast) toast(text, 'info', label);
  // Tab in the background: also show a browser popup (if you allowed it)
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    new Notification('ClearLedger', { body: text, icon: '/favicon.svg' });
  }
}

// Compare this check with the previous one and announce what is new
function announceNews(now) {
  const before = lastSeen;

  // First check after signing in: only mention friend requests that are still waiting
  if (!before) {
    const waiting = now.incoming.length;
    if (waiting === 1) announce(`${now.incoming[0].full_name} sent you a friend request`, 'Friend request');
    if (waiting > 1) announce(`You have ${waiting} friend requests waiting`, 'Friend requests');
    return;
  }

  // New messages (the Chat page already shows them as they arrive)
  if (currentView !== 'chat') {
    now.threads
      .filter((thread) => thread.unread > (before.unread.get(thread.id) || 0))
      .forEach((thread) => announce(`New message from ${thread.full_name}`, 'New message'));
  }

  // New friend requests
  now.incoming
    .filter((person) => !before.incomingIds.has(person.request_id))
    .forEach((person) => announce(`${person.full_name} sent you a friend request`, 'Friend request'));

  // Requests you sent that were accepted
  now.friends
    .filter((person) => before.outgoingIds.has(person.id) && !before.friendIds.has(person.id))
    .forEach((person) => announce(`${person.full_name} accepted your friend request`, 'Accepted'));
}

async function checkForNews() {
  const user = me;
  if (!user) return;
  try {
    const [threads, friends, requests] = await Promise.all([
      apiRequest('/api/chat/threads'),
      apiRequest('/api/chat/friends'),
      apiRequest('/api/chat/friend-requests'),
    ]);
    if (me !== user) return; // signed out (or switched account) while we were waiting

    const now = { threads: threads.items, friends: friends.items, incoming: requests.incoming };
    announceNews(now);
    showUnreadMessages(now.threads);
    showFriendRequests(now.incoming);

    // Remember this check for next time
    lastSeen = {
      unread: new Map(now.threads.map((thread) => [thread.id, thread.unread])),
      incomingIds: new Set(now.incoming.map((person) => person.request_id)),
      outgoingIds: new Set(requests.outgoing.map((person) => person.id)),
      friendIds: new Set(now.friends.map((person) => person.id)),
    };
  } catch (err) {
    if (err.status === 403) clearInterval(timer); // e.g. demo account: chat is not available
  }
}

// ----------------------------------------------------------------------------
// 4. START / STOP (called by app.js on login, logout and every page change)
// ----------------------------------------------------------------------------
export function syncNotifications(user, view, toastFn) {
  currentView = view;
  toast = toastFn || null;

  // Signed out: stop checking and clear the badge
  if (!user) {
    clearInterval(timer);
    me = null;
    lastSeen = null;
    showUnreadMessages([]);
    showFriendRequests([]);
    return;
  }

  // Same person as before: checks are already running.
  // (Changing page resets the tab title, so put the number back on it.)
  if (me && me.id === user.id) { renderBadge(); return; }

  // Someone (new) signed in: start fresh
  me = user;
  lastSeen = null;
  clearInterval(timer);
  checkForNews();
  timer = setInterval(checkForNews, CHECK_EVERY_MS);
}

// Coming back to this browser tab: check straight away instead of waiting for the timer
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForNews(); });
