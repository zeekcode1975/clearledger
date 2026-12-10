// ============================================================================
// ClearLedger — Ledger Chat
// A clean messenger between friends' accounts. Messages can carry a payslip or
// expense card, a file, reactions and a quoted reply, and can be unsent.
//
// FILE MAP (read top to bottom):
//   1. Settings & data      — constants, allowed files, emoji list
//   2. Small helpers        — dates, text, file reading
//   3. Icons                — every icon the chat uses, in one place
//   4. HTML pieces          — small functions: data in -> HTML string out
//   5. createChat()         — one chat instance:
//        5a. state          5b. rendering         5c. talking to the server
//        5d. actions        5e. events            5f. start-up & polling
//   6. Full page entry point (called by app.js)
//
// All styling lives in /css/chat.css.
// ============================================================================
import { apiRequest, escapeHtml, formatMoney, formatDate, todayStr } from './api.js';
import { showUnreadMessages, showFriendRequests } from './notifications.js';
import { avatarSVG } from './avatars.js';

// ----------------------------------------------------------------------------
// 1. SETTINGS & DATA
// ----------------------------------------------------------------------------
const CHAT_VERSION = 'Chat version 8';     // shows when you rest the mouse on the word "Messages"
const POLL_MS = 4000;                      // how often an open chat checks for news
const FILE_MAX = 1000000;                  // 1 MB per file
const GROUP_GAP_MS = 5 * 60 * 1000;        // messages from one person within 5 min share a group
const REACTIONS = ['👍', '❤️', '😂', '✓', '❗', '★'];

// File types people may attach (by extension)
const FILE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Emoji panel: each entry is "emoji keywords" — the keywords power the search box
const EMOJI = {
  Faces: ['😀 grin happy', '😂 laugh tears', '🙂 smile', '😉 wink', '😍 love eyes', '😎 cool', '🤔 think', '😅 sweat', '😢 sad cry', '😡 angry', '😴 sleep', '🥳 party', '🤯 mind blown', '🙏 please thanks pray'],
  Hands: ['👍 like yes', '👎 dislike no', '👏 clap', '🙌 praise', '🤝 deal handshake', '👋 wave hello', '✌️ peace', '💪 strong', '🫡 salute', '👀 eyes look'],
  Hearts: ['❤️ love heart', '🧡 orange heart', '💛 yellow heart', '💚 green heart', '💙 blue heart', '💜 purple heart', '🖤 black heart', '💔 broken heart', '✨ sparkle', '🔥 fire hot'],
  Money: ['💰 money bag', '💵 cash', '💳 card', '🏦 bank', '📈 growth up', '📉 down loss', '🧾 receipt', '🪙 coin', '💸 spending', '🎯 goal target', '✅ done check', '⚠️ warning', '❗ urgent', '📌 pin'],
  Food: ['🍕 pizza', '🍔 burger', '🍜 noodles', '🍚 rice', '☕ coffee', '🧋 milk tea', '🍰 cake', '🍎 apple', '🍺 beer', '🥗 salad'],
  Life: ['🏠 home', '🚌 bus commute', '🚗 car', '✈️ travel plane', '🎁 gift', '🎉 celebrate', '📱 phone', '💡 idea light', '🌧️ rain', '☀️ sun', '🌙 moon night', '🎵 music'],
};

// ----------------------------------------------------------------------------
// 2. SMALL HELPERS
// ----------------------------------------------------------------------------
// The database stores UTC. Older times look like "2026-12-05 02:55:12" (no zone, so add Z);
// Supabase times look like "2026-12-05T02:55:12.123+00:00" (zone already included).
const toDate = (iso) => {
  const s = String(iso ?? '').trim();
  const hasZone = /T.*([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(s);
  return new Date(hasZone ? s : s.replace(' ', 'T') + 'Z');
};
const clock = (iso) => toDate(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const localDay = (iso) => todayStr(toDate(iso));

function parseJson(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

function niceSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// "Today", "Yesterday", or a date — for the dividers inside a conversation
function dayLabel(day) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return 'Today';
  if (day === todayStr(yesterday)) return 'Yesterday';
  return formatDate(day);
}

// Short time for the conversation list: "3:42 PM", "Yesterday" or "Dec 4"
function listTime(iso) {
  const day = localDay(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return clock(iso);
  if (day === todayStr(yesterday)) return 'Yesterday';
  return toDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

// ----------------------------------------------------------------------------
// 3. ICONS (24x24, drawn with a 1.8 stroke so they all look like one family)
// ----------------------------------------------------------------------------
const ICON_PATHS = {
  back: '<path d="M15 5l-7 7 7 7" />',
  search: '<circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />',
  smile: '<circle cx="12" cy="12" r="9" /><path d="M8.5 14.2c.9 1.1 2 1.6 3.5 1.6s2.6-.5 3.5-1.6" /><path d="M9 9.5h.01M15 9.5h.01" />',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.6-8.6a3.3 3.3 0 014.7 4.7l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9" />',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" />',
  wallet: '<path d="M4 7h14a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2z" /><path d="M4 7l11-3v3" /><path d="M16 14h.01" />',
  file: '<path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" />',
  send: '<path d="M21 3L10 14" /><path d="M21 3l-7 18-4-8-8-4z" />',
  reply: '<path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 016 6v2" />',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />',
  close: '<path d="M6 6l12 12M18 6L6 18" />',
  more: '<circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" />',
  chat: '<path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" />',
  people: '<circle cx="9" cy="8" r="3.2" /><path d="M3 20c.4-3.4 2.8-5.2 6-5.2s5.6 1.8 6 5.2" /><path d="M16 5.3a3 3 0 010 5.4M18.5 14.8c1.4.7 2.3 2.1 2.5 4.2" />',
};

function icon(name) {
  return `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

// ----------------------------------------------------------------------------
// 4. HTML PIECES (no state in here: give it data, get HTML back)
// ----------------------------------------------------------------------------
function avatarHTML(person) {
  const online = Number(person.online) === 1;
  return `<span class="chat-avatar-wrap">
    <span class="chat-avatar">${avatarSVG(person.avatar, person.id, person.full_name)}</span>
    <span class="chat-presence ${online ? 'online' : 'offline'}" title="${online ? 'Online' : 'Offline'}"></span>
  </span>`;
}

// A payslip or expense shared in the conversation, drawn like a small receipt
function recordCardHTML(record) {
  if (!record) return '';
  const isSalary = record.kind === 'salary';
  return `<div class="chat-record ${isSalary ? 'salary' : 'expense'}">
    <span class="chat-record-icon">${icon(isSalary ? 'wallet' : 'receipt')}</span>
    <span class="chat-record-text">
      <strong>${escapeHtml(record.title)}</strong>
      <small>${isSalary ? 'Payslip' : 'Expense'} · ${escapeHtml(record.date)}</small>
    </span>
    <span class="chat-record-amount">${escapeHtml(record.amount)}</span>
  </div>`;
}

// The inside of a file card (icon tile + name + size). Used for sent AND pending files.
function fileInnerHTML(file, hint) {
  const ext = file.name.split('.').pop().toUpperCase().slice(0, 4);
  return `<span class="chat-file-icon">${escapeHtml(ext)}</span>
    <span class="chat-file-text"><strong>${escapeHtml(file.name)}</strong><small>${niceSize(file.size)}${hint ? ` · ${hint}` : ''}</small></span>`;
}

// A file sent in the conversation: images show a preview, everything else is a download card
function fileHTML(file) {
  if (!file) return '';
  const url = escapeHtml(file.url);
  if (file.type.startsWith('image/')) {
    return `<a class="chat-img-link" href="${url}" target="_blank" rel="noopener"><img class="chat-img" src="${url}" alt="${escapeHtml(file.name)}" /></a>`;
  }
  return `<a class="chat-file" href="${url}" target="_blank" rel="noopener" download="${escapeHtml(file.name)}">${fileInnerHTML(file, 'Download')}</a>`;
}

function emptyHTML(title, hint) {
  return `<div class="chat-empty"><strong>${escapeHtml(title)}</strong>${hint ? `<p>${escapeHtml(hint)}</p>` : ''}</div>`;
}

// ----------------------------------------------------------------------------
// 5. THE CHAT (one instance per place it is shown)
//    opts.compact   -> small popup layout (Quick Chat)
//    opts.isActive  -> return false to pause polling (e.g. popup is closed)
//    opts.onThreads -> called with the conversation list (for unread badges)
//    opts.onRequests -> called with the friend requests you received (for badges)
//    opts.notify    -> shows an error message
// ----------------------------------------------------------------------------
// What the chat already knows, kept while the site stays open. A chat that is
// opened again (the page or the Quick Chat popup) shows this straight away and
// then quietly refreshes it, instead of starting empty and waiting on the server.
const remembered = new Map(); // user id -> { threads, friends, incoming, outgoing, loaded, conversations, lastPartner }
const KEEP_CONVERSATIONS = 20;

// Whether this person had chats / friends / requests the last time we looked,
// kept in the browser. It is used to double-check a suspiciously empty answer
// from a slow database before the real empty message is shown.
const hintKey = (userId) => `cl_chat_has_${userId}`;
function readHint(userId) {
  try { return JSON.parse(localStorage.getItem(hintKey(userId))) || {}; } catch { return {}; }
}
function saveHint(userId, part) {
  try { localStorage.setItem(hintKey(userId), JSON.stringify({ ...readHint(userId), ...part })); } catch { /* storage can be blocked */ }
}

// The lists (conversations, friends, requests) are also kept for this browser tab,
// so a page refresh shows them at once and then quietly brings them up to date.
// They are gone when the tab is closed.
const listsKey = (userId) => `cl_chat_lists_${userId}`;
function readLists(userId) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(listsKey(userId)));
    return saved && typeof saved === 'object' ? saved : {};
  } catch { return {}; }
}
function saveLists(userId, memory) {
  try {
    sessionStorage.setItem(listsKey(userId), JSON.stringify({
      threads: memory.threads, friends: memory.friends, incoming: memory.incoming, outgoing: memory.outgoing,
      loaded: memory.loaded, threadsLoaded: memory.threadsLoaded,
      // Remember which conversation was open, so a page refresh brings it back
      // instead of showing an empty conversation pane.
      lastPartner: memory.lastPartner,
    }));
  } catch { /* storage can be full or blocked */ }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memoryFor(userId) {
  if (!remembered.has(userId)) {
    const saved = readLists(userId);
    const list = (value) => (Array.isArray(value) ? value : []);
    const map = (value) => (value && typeof value === 'object' ? value : {});
    remembered.set(userId, {
      threads: list(saved.threads), friends: list(saved.friends), incoming: list(saved.incoming), outgoing: list(saved.outgoing),
      loaded: saved.loaded === true, threadsLoaded: saved.threadsLoaded === true,
      conversations: new Map(), lastPartner: map(saved.lastPartner),
    });
  }
  return remembered.get(userId);
}

export function createChat(root, user, opts = {}) {
  // ---- 5a. State -----------------------------------------------------------
  const memory = memoryFor(user.id);
  const layout = opts.compact ? 'popup' : 'page';
  const chat = {
    // lists on the left
    view: 'chats',                 // which tab: 'chats' | 'friends' | 'requests'
    threads: memory.threads, friends: memory.friends, incoming: memory.incoming, outgoing: memory.outgoing, results: [],
    loaded: memory.loaded,         // false until friends and requests have arrived at least once
    threadsLoaded: memory.threadsLoaded, // false until the conversation list has arrived at least once
    had: readHint(user.id),        // what this person had last time (used to double-check empty answers)
    // Every new chat starts by saying "Loading…" until its first answer arrives.
    // The cached lists below are shown straight away when there are any, so this
    // only ever replaces a wrong "No conversations yet" with an honest wait.
    loadingThreads: true,
    loadingFriends: true,
    loadingRequests: true,
    loadingMessages: false,        // true while a conversation's first messages are on their way
    // the open conversation
    partner: null, messages: [], lastId: 0, seenUpto: 0, seenShown: 0, sig: '',
    // what you are writing
    record: null, file: null, replyTo: null, drafts: {}, sending: false, pending: [], sendQueue: Promise.resolve(),
    // small UI bits
    activeId: null,                // message whose toolbar is open (tap on phones)
    pickerId: null,                // message whose reaction row is open
    headMenu: false,               // the "..." menu in the conversation header
    emojiCat: 'Faces', stick: true, timer: null,
  };

  const $ = (selector) => root.querySelector(selector);
  // True only while THIS chat is the one on screen. A chat that was closed (or
  // replaced by a newer one in the same spot) must never draw again, even when
  // one of its slow server answers arrives late.
  let frame = null;   // this chat's own outer element, set at start-up
  let closed = false; // set by destroy()
  const isMounted = () => !closed && root.isConnected && frame !== null && $('#chat-root') === frame;
  const notify = opts.notify || ((message) => window.alert(message));
  const nameOf = (m) => (m.from_id === user.id ? 'You' : chat.partner.full_name);
  const online = (person) => Number(person.online) === 1;
  const preview = (m) => (m.deleted ? 'Message removed' : m.body || (m.file ? m.file.name : 'Shared a record')).slice(0, 60);

  function autoGrow() {
    const box = $('#chat-input');
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
  }

  function closePanels() {
    $('#chat-emoji').classList.add('hidden');
    $('#chat-picker').classList.add('hidden');
    root.querySelectorAll('.chat-tool.on').forEach((button) => button.classList.remove('on'));
  }

  // ---- 5b. Rendering -------------------------------------------------------
  // The page skeleton. Drawn once; the pieces below fill it in.
  function renderFrame() {
    root.innerHTML = `
      <div id="chat-root" class="chat-shell${opts.compact ? ' is-popup' : ''}">

        <aside class="chat-rail">
          <div class="chat-rail-head">
            <h3 class="chat-rail-title" title="${CHAT_VERSION}">Messages</h3>
            <div class="chat-search">
              ${icon('search')}
              <input id="chat-search" type="text" autocomplete="off" placeholder="Find people by name or email" aria-label="Find people" />
              <div id="chat-results" class="chat-results hidden"></div>
            </div>
            <nav class="chat-tabs" aria-label="Chat sections">
              <button type="button" data-view="chats" class="on">Chats <span id="chat-unread-count" class="chat-count"></span></button>
              <button type="button" data-view="friends">Friends</button>
              <button type="button" data-view="requests">Requests <span id="chat-request-count" class="chat-count"></span></button>
            </nav>
          </div>
          <div id="chat-threads" class="chat-list"></div>
        </aside>

        <section class="chat-conversation">
          <header id="chat-head" class="chat-head"></header>
          <div id="chat-log" class="chat-log" role="log" aria-live="polite"></div>

          <div class="chat-composer">
            <div id="chat-emoji" class="chat-popover chat-emoji hidden"></div>
            <div id="chat-picker" class="chat-popover chat-picker hidden"></div>
            <div id="chat-reply-bar" class="chat-context hidden"></div>
            <div id="chat-attach-bar" class="chat-context hidden"></div>
            <div class="chat-composer-box">
              <div class="chat-tools">
                <button type="button" id="chat-attach-btn" class="chat-tool" title="Attach a payslip or expense" aria-label="Attach a payslip or expense">${icon('receipt')}</button>
                <button type="button" id="chat-file-btn" class="chat-tool" title="Attach a file (max 1 MB)" aria-label="Attach a file">${icon('clip')}</button>
                <button type="button" id="chat-emoji-btn" class="chat-tool" title="Emoji" aria-label="Emoji">${icon('smile')}</button>
                <input type="file" id="chat-file" class="hidden" accept="${Object.keys(FILE_TYPES).map((ext) => '.' + ext).join(',')}" />
              </div>
              <textarea id="chat-input" class="chat-input" rows="1" maxlength="1000" placeholder="Write a message" aria-label="Message"></textarea>
              <button type="button" id="chat-send" class="chat-send" title="Send" aria-label="Send message">${icon('send')}</button>
            </div>
          </div>
        </section>

      </div>`;
    frame = $('#chat-root');
    renderNavigation(); renderThreads(); renderHead(); renderMessages();
  }

  // --- Left side: tabs ---
  function renderNavigation() {
    if (!isMounted()) return;
    root.querySelectorAll('[data-view]').forEach((button) => button.classList.toggle('on', button.dataset.view === chat.view));
    renderTabBubbles();
  }

  // The small red bubbles on the tabs: unread messages on "Chats", waiting requests on "Requests"
  function renderTabBubbles() {
    if (!isMounted()) return;
    const unread = chat.threads.reduce((sum, thread) => sum + thread.unread, 0);
    $('#chat-unread-count').textContent = unread ? String(unread) : '';
    $('#chat-request-count').textContent = chat.incoming.length ? String(chat.incoming.length) : '';
  }

  // --- Left side: the list under the tabs (chooses one of three lists) ---
  function renderThreads() {
    if (!isMounted()) return;
    const box = $('#chat-threads');
    if (chat.view === 'friends') box.innerHTML = friendsListHTML();
    else if (chat.view === 'requests') box.innerHTML = requestsListHTML();
    else box.innerHTML = threadsListHTML();
  }

  function threadsListHTML() {
    // Never say "No conversations yet" before the first answer has arrived.
    // A cached list (if any) is already on screen, so this only shows when the
    // list really is still empty and we are still waiting on the server.
    if (!chat.threads.length && chat.loadingThreads) return emptyHTML('Loading conversations…', 'Fetching your latest chats.');
    if (!chat.threads.length) return emptyHTML('No conversations yet', 'Add a friend, then say hello.');
    return chat.threads.map((t) => {
      const text = t.deleted ? 'Message removed' : t.body || (t.file_name ? 'Sent a file' : 'Shared a record');
      const isActive = chat.partner && chat.partner.id === t.id;
      return `<button type="button" class="chat-thread${isActive ? ' active' : ''}${t.unread ? ' unread' : ''}" data-id="${t.id}">
        ${avatarHTML(t)}
        <span class="chat-thread-text">
          <span class="chat-thread-top"><strong>${escapeHtml(t.full_name)}</strong><time>${listTime(t.created_at)}</time></span>
          <span class="chat-thread-bottom"><small>${t.from_id === user.id ? 'You: ' : ''}${escapeHtml(text.slice(0, 60))}</small>${t.unread ? `<b class="chat-badge">${t.unread}</b>` : ''}</span>
        </span>
      </button>`;
    }).join('');
  }

  function friendsListHTML() {
    if (!chat.friends.length && chat.loadingFriends) return emptyHTML('Loading your friends…');
    if (!chat.friends.length) return emptyHTML('No friends yet', 'Search for someone above and send a friend request.');
    return chat.friends.map((person) => `<div class="chat-person">
      ${avatarHTML(person)}
      <button type="button" class="chat-person-main" data-person="${person.id}"><strong>${escapeHtml(person.full_name)}</strong><small>${online(person) ? 'Online' : 'Offline'}</small></button>
      <button type="button" class="chat-icon-btn danger" data-remove-friend="${person.id}" title="Remove friend" aria-label="Remove ${escapeHtml(person.full_name)} as a friend">${icon('close')}</button>
    </div>`).join('');
  }

  function requestsListHTML() {
    if (!chat.incoming.length && !chat.outgoing.length && chat.loadingRequests) return emptyHTML('Loading requests…');
    if (!chat.incoming.length && !chat.outgoing.length) return emptyHTML('No pending requests', 'Friend requests you send or receive show up here.');
    const received = chat.incoming.map((person) => `<div class="chat-person">
      ${avatarHTML(person)}
      <div class="chat-person-main"><strong>${escapeHtml(person.full_name)}</strong><small>Wants to connect</small></div>
      <button type="button" class="chat-pill accept" data-request-action="accept" data-request-id="${person.request_id}">Accept</button>
      <button type="button" class="chat-icon-btn danger" data-request-action="decline" data-request-id="${person.request_id}" title="Decline" aria-label="Decline request">${icon('close')}</button>
    </div>`).join('');
    const sent = chat.outgoing.map((person) => `<div class="chat-person">
      ${avatarHTML(person)}
      <div class="chat-person-main"><strong>${escapeHtml(person.full_name)}</strong><small>Request sent</small></div>
      <button type="button" class="chat-pill" data-cancel-request="${person.request_id}">Cancel</button>
    </div>`).join('');
    return `${received ? `<p class="chat-list-label">Received</p>${received}` : ''}${sent ? `<p class="chat-list-label">Sent</p>${sent}` : ''}`;
  }

  // --- Left side: the dropdown under the search box ---
  function renderSearchResults() {
    if (!isMounted()) return;
    const results = $('#chat-results');
    results.innerHTML = chat.results.length ? chat.results.map((person) => {
      let action;
      if (person.relationship === 'friend') action = `<button type="button" class="chat-pill" data-open-person="${person.id}">Message</button>`;
      else if (person.relationship === 'sent') action = '<span class="chat-status">Request sent</span>';
      else if (person.relationship === 'received') action = `<button type="button" class="chat-pill accept" data-search-action="accept" data-id="${person.id}">Accept</button>`;
      else action = `<button type="button" class="chat-pill" data-search-action="add" data-id="${person.id}">Add friend</button>`;
      return `<div class="chat-person">${avatarHTML(person)}<div class="chat-person-main"><strong>${escapeHtml(person.full_name)}</strong></div>${action}</div>`;
    }).join('') : emptyHTML('No account found', 'Check the spelling, or use their exact email.');
    results.classList.remove('hidden');
  }

  // --- Right side: conversation header ---
  function renderHead() {
    if (!isMounted()) return;
    const head = $('#chat-head');
    const partner = chat.partner;
    $('#chat-root').classList.toggle('has-partner', Boolean(partner));
    if (!partner) { head.innerHTML = ''; return; }

    head.innerHTML = `
      <button type="button" id="chat-back" class="chat-back" aria-label="Back to conversations" title="Back">${icon('back')}</button>
      ${avatarHTML(partner)}
      <div class="chat-head-text">
        <strong>${escapeHtml(partner.full_name)}</strong>
        <small><span class="chat-dot ${online(partner) ? 'online' : 'offline'}"></span>${online(partner) ? 'Online' : 'Offline'}</small>
      </div>
      <div class="chat-head-more">
        <button type="button" id="chat-more" class="chat-icon-btn" aria-label="More options" aria-haspopup="menu" aria-expanded="${chat.headMenu}">${icon('more')}</button>
        <div class="chat-menu${chat.headMenu ? '' : ' hidden'}" role="menu">
          <button type="button" role="menuitem" class="danger" data-remove-friend="${partner.id}">Remove friend</button>
        </div>
      </div>`;
  }

  // --- Right side: one message ---
  // Messages from the same person close together form a "group": the first one
  // gets a full top corner, the last one shows the time.
  function groupFlags(index) {
    const joins = (a, b) => a && b && a.from_id === b.from_id
      && localDay(a.created_at) === localDay(b.created_at)
      && toDate(b.created_at) - toDate(a.created_at) < GROUP_GAP_MS;
    const m = chat.messages[index];
    return { first: !joins(chat.messages[index - 1], m), last: !joins(m, chat.messages[index + 1]) };
  }

  function messageHTML(m, index) {
    const mine = m.from_id === user.id;
    const { first, last } = groupFlags(index);
    const seen = mine && m.id === chat.seenShown ? ' · Seen' : '';
    const meta = last ? `<span class="msg-meta">${clock(m.created_at)}${seen}</span>` : '';
    const rowClass = `msg ${mine ? 'mine' : 'theirs'}${first ? ' first' : ''}${last ? ' last' : ''}${chat.activeId === m.id ? ' active' : ''}`;

    if (m.deleted) {
      return `<div class="${rowClass}" data-id="${m.id}"><div class="msg-stack">
        <div class="msg-bubble removed">${icon('trash')}Message removed</div>${meta}</div></div>`;
    }

    // a quoted reply sits at the top of the bubble
    const quoted = m.reply_to ? chat.messages.find((x) => x.id === m.reply_to) : null;
    const quote = m.reply_to
      ? `<div class="msg-quote"><b>${quoted ? escapeHtml(nameOf(quoted)) : 'Earlier message'}</b><span>${quoted ? escapeHtml(preview(quoted)) : ''}</span></div>` : '';

    const record = parseJson(m.attachment);
    const bare = !m.body && !quote && (record || m.file); // cards and images need no bubble around them

    // reactions grouped as "👍 2" chips; the ones you added are highlighted
    const groups = {};
    (m.reactions || []).forEach((r) => { (groups[r.emoji] = groups[r.emoji] || []).push(r.user_id); });
    const chips = Object.entries(groups).map(([emoji, ids]) =>
      `<button type="button" class="chat-chip${ids.includes(user.id) ? ' mine' : ''}" data-act="pick" data-emoji="${emoji}">${emoji} ${ids.length}</button>`).join('');

    const toolbar = `<div class="msg-tools">
      <button type="button" data-act="react" title="React" aria-label="React">${icon('smile')}</button>
      <button type="button" data-act="reply" title="Reply" aria-label="Reply">${icon('reply')}</button>
      ${mine ? `<button type="button" data-act="unsend" title="Unsend" aria-label="Unsend">${icon('trash')}</button>` : ''}
    </div>`;

    const picker = chat.pickerId === m.id
      ? `<div class="msg-picker">${REACTIONS.map((e) => `<button type="button" data-act="pick" data-emoji="${e}">${e}</button>`).join('')}</div>` : '';

    return `<div class="${rowClass}" data-id="${m.id}"><div class="msg-stack">
      <div class="msg-line">
        <div class="msg-bubble${bare ? ' bare' : ''}">
          ${quote}
          ${m.body ? `<p class="msg-text">${escapeHtml(m.body)}</p>` : ''}
          ${recordCardHTML(record)}${fileHTML(m.file)}
        </div>
        ${chat.pickerId === m.id ? '' : toolbar}
      </div>
      ${picker}
      ${chips ? `<div class="msg-chips">${chips}</div>` : ''}
      ${meta}
    </div></div>`;
  }

  // --- Right side: the whole message list ---
  function renderMessages() {
    if (!isMounted()) return;
    const log = $('#chat-log');
    if (!chat.partner) { log.innerHTML = emptyHTML('Select a conversation', 'Pick someone from the list, or add a friend to start chatting.'); return; }
    const waiting = pendingHere();
    if (!chat.messages.length && !waiting.length && chat.loadingMessages) { log.innerHTML = emptyHTML('Loading messages…'); return; }
    if (!chat.messages.length && !waiting.length) { log.innerHTML = emptyHTML(`Say hello to ${chat.partner.full_name}`, 'Send a message, or share a payslip or expense.'); return; }

    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    // "Seen" goes on your latest message that is still visible and was already read
    chat.seenShown = Math.max(0, ...chat.messages.filter((x) => x.from_id === user.id && !x.deleted && x.id <= chat.seenUpto).map((x) => x.id));

    let lastDay = '';
    log.innerHTML = chat.messages.map((m, index) => {
      const day = localDay(m.created_at);
      const divider = day !== lastDay ? `<div class="chat-day">${escapeHtml(dayLabel(day))}</div>` : '';
      lastDay = day;
      return divider + messageHTML(m, index);
    }).join('') + waiting.map(pendingHTML).join('');
    if (nearBottom) log.scrollTop = log.scrollHeight;
  }

  // Messages you just sent that the server has not confirmed yet. They show at
  // once, and step aside as soon as the saved copy arrives.
  function isPendingSaved(p) {
    if (p.id) return chat.messages.some((m) => m.id === p.id);
    if (!p.body) return false; // an attachment-only bubble cannot be matched safely
    return chat.messages.some((m) => m.id > p.afterId && m.from_id === user.id && (m.body || '') === p.body);
  }

  function pendingHere() {
    if (!chat.partner) return [];
    return chat.pending.filter((p) => p.to_id === chat.partner.id && !isPendingSaved(p));
  }

  // The bubble shown while a message is on its way: same text, reply, record and
  // file as the real message, so nothing waits in the "Write a message" box.
  function pendingHTML(p) {
    const quote = p.replyTo
      ? `<div class="msg-quote"><b>${escapeHtml(nameOf(p.replyTo))}</b><span>${escapeHtml(preview(p.replyTo))}</span></div>` : '';
    const record = p.record ? recordCardHTML(p.record) : '';
    const file = p.file ? `<div class="chat-file">${fileInnerHTML(p.file)}</div>` : '';
    const bare = !p.body && !quote && (p.record || p.file);
    return `<div class="msg mine first last pending"><div class="msg-stack">
      <div class="msg-line"><div class="msg-bubble${bare ? ' bare' : ''}">${quote}${p.body ? `<p class="msg-text">${escapeHtml(p.body)}</p>` : ''}${record}${file}</div></div>
      <span class="msg-meta">${p.sent ? clock(new Date().toISOString()) : 'Sending…'}</span>
    </div></div>`;
  }

  // --- Right side: "Replying to…" and "pending attachment" bars above the composer ---
  function renderBars() {
    if (!isMounted()) return;
    const reply = $('#chat-reply-bar');
    reply.classList.toggle('hidden', !chat.replyTo);
    reply.innerHTML = chat.replyTo
      ? `<span class="chat-context-text"><b>Replying to ${escapeHtml(nameOf(chat.replyTo))}</b><span>${escapeHtml(preview(chat.replyTo))}</span></span>
         <button type="button" id="chat-reply-clear" class="chat-icon-btn" aria-label="Cancel reply">${icon('close')}</button>` : '';

    const attach = $('#chat-attach-bar');
    const pending = chat.record ? recordCardHTML(chat.record)
      : chat.file ? `<div class="chat-file">${fileInnerHTML(chat.file)}</div>` : '';
    attach.classList.toggle('hidden', !pending);
    attach.innerHTML = pending ? `${pending}<button type="button" id="chat-attach-clear" class="chat-icon-btn" aria-label="Remove attachment">${icon('close')}</button>` : '';
  }

  // --- Right side: emoji panel ---
  function renderEmoji() {
    $('#chat-emoji').innerHTML = `
      <input id="chat-emoji-search" type="text" placeholder="Search emoji (money, love, coffee)" autocomplete="off" aria-label="Search emoji" />
      <div class="chat-emoji-tabs">${Object.keys(EMOJI).map((c) => `<button type="button" class="${c === chat.emojiCat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>
      <div id="chat-emoji-grid" class="chat-emoji-grid"></div>`;
    renderEmojiGrid();
  }

  function renderEmojiGrid() {
    const q = ($('#chat-emoji-search') || { value: '' }).value.trim().toLowerCase();
    const list = q ? Object.values(EMOJI).flat().filter((e) => e.toLowerCase().includes(q)) : EMOJI[chat.emojiCat];
    $('#chat-emoji-grid').innerHTML = list.length
      ? list.map((e) => `<button type="button" data-emoji-insert="${e.split(' ')[0]}" title="${escapeHtml(e.split(' ').slice(1).join(' '))}">${e.split(' ')[0]}</button>`).join('')
      : '<p class="chat-status">No emoji found.</p>';
  }

  // ---- 5c. Talking to the server ---------------------------------------------
  // Someone who had chats and suddenly gets an empty answer is asked about once
  // more before the list is emptied: a slow or failing database can answer
  // "nothing" by mistake, and that must not flash "No conversations yet".
  // Only one list request runs at a time, so the poll, the first load and a
  // message send cannot pile up on the database together.
  let threadsJob = null;
  function loadThreads() {
    if (!threadsJob) {
      threadsJob = doLoadThreads().finally(() => { threadsJob = null; });
    }
    return threadsJob;
  }

  async function doLoadThreads() {
    let data = await apiRequest('/api/chat/threads');
    // A slow or busy database can answer "nothing" by mistake. When we already
    // show chats, had chats last time, or are still on the first load, ask a
    // couple more times before we let an empty answer replace them.
    const expected = chat.threads.length > 0 || chat.loadingThreads || chat.had.threads === true;
    for (let attempt = 0; !data.items.length && expected && attempt < 2; attempt += 1) {
      await wait(500 + attempt * 700);
      data = await apiRequest('/api/chat/threads');
    }
    chat.threads = memory.threads = data.items;
    chat.threadsLoaded = memory.threadsLoaded = true;
    chat.loadingThreads = false;
    chat.had.threads = data.items.length > 0;
    saveHint(user.id, { threads: chat.had.threads });
    saveLists(user.id, memory);
    if (isMounted()) { renderThreads(); renderTabBubbles(); }
    if (opts.onThreads) opts.onThreads(data.items);
  }

  let friendsJob = null;
  function loadFriendsAndRequests() {
    if (!friendsJob) {
      friendsJob = doLoadFriendsAndRequests().finally(() => { friendsJob = null; });
    }
    return friendsJob;
  }

  async function doLoadFriendsAndRequests() {
    let [friends, requests] = await Promise.all([
      apiRequest('/api/chat/friends'), apiRequest('/api/chat/friend-requests'),
    ]);
    const expected = chat.friends.length > 0 || chat.loadingFriends || chat.had.friends === true;
    for (let attempt = 0; !friends.items.length && expected && attempt < 2; attempt += 1) {
      await wait(500 + attempt * 700); // same double-check as the conversation list
      friends = await apiRequest('/api/chat/friends');
    }
    chat.friends = memory.friends = friends.items;
    chat.incoming = memory.incoming = requests.incoming;
    chat.outgoing = memory.outgoing = requests.outgoing;
    chat.loaded = memory.loaded = true;
    chat.loadingFriends = false;
    chat.loadingRequests = false;
    chat.had.friends = friends.items.length > 0;
    chat.had.requests = requests.incoming.length + requests.outgoing.length > 0;
    saveHint(user.id, { friends: chat.had.friends, requests: chat.had.requests });
    if (opts.onRequests) opts.onRequests(requests.incoming);
    if (chat.partner) {
      const updated = chat.friends.find((person) => person.id === chat.partner.id);
      if (updated) {
        chat.partner = { ...chat.partner, ...updated };
        memory.lastPartner[layout] = chat.partner; // keep the remembered copy fresh
      }
    }
    saveLists(user.id, memory);
    if (isMounted()) { renderThreads(); renderNavigation(); renderHead(); }
  }

  async function refreshPresence() {
    const people = [...chat.friends, ...chat.threads];
    if (chat.partner) people.push(chat.partner);
    const ids = [...new Set(people.map((person) => Number(person.id)).filter(Boolean))];
    if (!ids.length) return;
    const data = await apiRequest(`/api/chat/presence?ids=${ids.join(',')}`);
    const statuses = new Map(data.items.map((person) => [person.id, person]));
    for (const person of [...chat.friends, ...chat.threads]) Object.assign(person, statuses.get(person.id) || {});
    if (chat.partner) Object.assign(chat.partner, statuses.get(chat.partner.id) || {});
    if (isMounted()) { renderThreads(); renderHead(); }
  }

  async function loadSearchAgain() {
    const q = $('#chat-search').value.trim();
    if (q.length < 2) return;
    const data = await apiRequest(`/api/chat/search?q=${encodeURIComponent(q)}`);
    chat.results = data.items;
    renderSearchResults();
  }

  async function loadMessages(fromStart) {
    if (!chat.partner) return;
    const partnerId = chat.partner.id;
    const data = await apiRequest(`/api/chat/messages?with=${partnerId}&after=${fromStart ? 0 : chat.lastId}`);
    if (!isMounted()) return; // this chat was closed while the answer was on its way
    if (!chat.partner || chat.partner.id !== partnerId) return; // switched conversations meanwhile
    if (fromStart) { chat.messages = []; chat.lastId = 0; chat.sig = ''; }
    chat.loadingMessages = false;
    // never add the same message twice (a sent bubble may already be on screen)
    const fresh = data.items.filter((m) => m.id > chat.lastId && !chat.messages.some((x) => x.id === m.id));
    if (fresh.length) {
      chat.messages.push(...fresh);
      chat.lastId = fresh[fresh.length - 1].id;
    }
    // If the server copy of a "Sending…" bubble has arrived, drop the copy.
    chat.pending = chat.pending.filter((p) => !isPendingSaved(p));
    // fresh reactions / removals for the latest messages
    for (const update of data.updates) {
      const m = chat.messages.find((x) => x.id === update.id);
      if (!m) continue;
      m.reactions = update.reactions;
      if (update.deleted && !m.deleted) Object.assign(m, { deleted: 1, body: '', attachment: '', file: null });
    }
    chat.seenUpto = data.seen_upto;
    rememberConversation();
    // only redraw when something actually changed (keeps scrolling smooth)
    const sig = `${chat.lastId}|${chat.seenUpto}|${JSON.stringify(data.updates)}`;
    if (fromStart || sig !== chat.sig) { chat.sig = sig; renderMessages(); }
    if (fromStart) $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  }

  // Keep the open conversation so it can be shown instantly next time
  function rememberConversation() {
    if (!chat.partner) return;
    memory.conversations.delete(chat.partner.id); // re-adding moves it to the "most recent" end
    memory.conversations.set(chat.partner.id, { messages: chat.messages, lastId: chat.lastId, seenUpto: chat.seenUpto });
    while (memory.conversations.size > KEEP_CONVERSATIONS) memory.conversations.delete(memory.conversations.keys().next().value);
  }

  // Show what we already have for this person (or "Loading…"), before the server answers
  function showRemembered(person) {
    const saved = memory.conversations.get(person.id);
    chat.messages = saved ? saved.messages.slice() : []; // a copy, so the page and the popup never share one list
    chat.lastId = saved ? saved.lastId : 0;
    chat.seenUpto = saved ? saved.seenUpto : 0;
    chat.sig = '';
    chat.loadingMessages = !saved;
    renderMessages();
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
  }

  // ---- 5d. Actions -------------------------------------------------------------
  async function openConversation(person) {
    if (!person) return;
    if (chat.partner) chat.drafts[chat.partner.id] = $('#chat-input').value; // keep what you were typing for them
    Object.assign(chat, { partner: person, record: null, file: null, replyTo: null, activeId: null, pickerId: null, headMenu: false });
    $('#chat-results').classList.add('hidden');
    $('#chat-search').value = '';
    closePanels();
    $('#chat-input').value = chat.drafts[person.id] || '';
    autoGrow();
    $('#chat-root').classList.add('chat-open');
    renderThreads(); renderBars(); renderHead();
    memory.lastPartner[layout] = person;
    saveLists(user.id, memory);
    showRemembered(person);
    try {
      await loadMessages(true);
    } catch {
      // The list stays on "Loading messages…" and the next poll tries again.
      // Never replace a real conversation with "Say hello" because the server
      // was slow to answer.
    }
    loadThreads().catch(() => {});
  }

  // Put a conversation (back) on top of the list the moment a message is sent,
  // so a brand-new chat appears without waiting for the next server round-trip.
  function rememberSentThread(partner, body, file) {
    const existing = chat.threads.find((t) => t.id === partner.id);
    const entry = {
      ...(existing || {
        id: partner.id, full_name: partner.full_name, avatar: partner.avatar,
        online: partner.online, unread: 0,
      }),
      body,
      attachment: '',
      created_at: new Date().toISOString(),
      from_id: user.id,
      deleted: 0,
      file_name: file ? file.name : '',
    };
    chat.threads = memory.threads = [entry, ...chat.threads.filter((t) => t.id !== partner.id)];
    chat.had.threads = true;
    saveHint(user.id, { threads: true });
    saveLists(user.id, memory);
    if (isMounted()) { renderThreads(); renderTabBubbles(); }
  }

  // Turn the pending bubble into the real message as soon as the server hands
  // back its id. The next refresh quietly fills in the exact saved copy.
  function confirmPending(pending, id) {
    if (!id || chat.messages.some((m) => m.id === id)) return;
    chat.messages.push({
      id,
      from_id: user.id,
      to_id: pending.to_id,
      body: pending.body,
      attachment: pending.record ? JSON.stringify(pending.record) : '',
      reply_to: pending.replyTo ? pending.replyTo.id : null,
      created_at: new Date().toISOString(),
      deleted: 0,
      file: pending.file ? {
        name: pending.file.name, type: pending.file.type,
        size: pending.file.size, url: `/api/chat/file?id=${id}`,
      } : null,
    });
    chat.messages.sort((a, b) => a.id - b.id);
  }

  async function sendMessage() {
    const input = $('#chat-input');
    const body = input.value.trim();
    if (!chat.partner || (!body && !chat.record && !chat.file)) return;
    const partner = chat.partner;
    const partnerId = partner.id;
    const kept = { record: chat.record, file: chat.file, replyTo: chat.replyTo };
    const payload = { to: partnerId, body, attachment: kept.record, file: kept.file, reply_to: kept.replyTo ? kept.replyTo.id : null };
    const sameChat = () => Boolean(chat.partner) && chat.partner.id === partnerId;

    // Empty the composer and show the message in the conversation at once. The
    // "Write a message" box never waits for the server; the bubble says Sending…
    const pending = {
      to_id: partnerId, body, afterId: chat.lastId, id: null,
      record: kept.record, file: kept.file, replyTo: kept.replyTo,
    };
    chat.pending.push(pending);
    input.value = ''; autoGrow();
    chat.drafts[partnerId] = '';
    Object.assign(chat, { record: null, file: null, replyTo: null });
    renderBars(); closePanels();
    renderMessages();
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
    const dropPending = () => { chat.pending = chat.pending.filter((p) => p !== pending); };

    // one at a time, so messages arrive in the order you sent them
    const turn = chat.sendQueue.catch(() => {}).then(() => apiRequest('/api/chat/messages', { method: 'POST', body: payload }));
    chat.sendQueue = turn;
    let saved;
    try {
      saved = await turn;
    } catch (err) {
      // not sent: take the bubble away and give the text and attachment back
      dropPending();
      if (!isMounted()) throw err;
      if (sameChat()) {
        const box = $('#chat-input');
        if (box && !box.value) { box.value = body; autoGrow(); }
        if (!chat.record && !chat.file && !chat.replyTo) { Object.assign(chat, kept); renderBars(); }
        renderMessages();
      } else if (!chat.drafts[partnerId]) {
        chat.drafts[partnerId] = body;
      }
      throw err;
    }

    // The server saved it: swap "Sending…" for the real bubble now, then let the
    // normal refresh catch up with anything the other side sent meanwhile.
    pending.id = Number(saved && saved.id) || null;
    if (pending.id) {
      if (sameChat() && isMounted()) {
        confirmPending(pending, pending.id);
        rememberConversation();
        renderMessages();
        $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
      }
      dropPending();
    } else {
      // No id in the answer: keep the bubble until a refresh finds the saved copy.
      pending.sent = true;
      if (sameChat() && isMounted()) renderMessages();
    }
    rememberSentThread(partner, body, kept.file);
    if (sameChat()) loadMessages(false).catch(() => {});
    loadThreads().catch(() => {});
  }

  async function react(id, emoji) {
    chat.pickerId = null;
    await apiRequest('/api/chat/react', { method: 'POST', body: { id, emoji } });
    await loadMessages(false);
    renderMessages();
  }

  async function unsend(id) {
    if (!window.confirm('Unsend this message? It will show as "Message removed" for both of you.')) return;
    await apiRequest('/api/chat/delete', { method: 'POST', body: { id } });
    await loadMessages(false);
    renderMessages();
    loadThreads().catch(() => {});
  }

  async function removeFriend(friendId) {
    chat.headMenu = false; renderHead();
    if (!window.confirm('Remove this friend? You will no longer be able to message each other.')) return;
    await apiRequest('/api/chat/friend-remove', { method: 'POST', body: { friend_id: friendId } });
    if (chat.partner && chat.partner.id === friendId) {
      Object.assign(chat, { partner: null, messages: [], lastId: 0, headMenu: false });
      $('#chat-root').classList.remove('chat-open');
      renderHead(); renderMessages();
    }
    await Promise.all([loadFriendsAndRequests(), loadThreads()]);
  }

  // Open the list of recent payslips / expenses to attach to the next message
  async function togglePayslipPicker() {
    const picker = $('#chat-picker');
    const wasOpen = !picker.classList.contains('hidden');
    closePanels();
    if (wasOpen) return;
    const currency = user.currency || 'PHP';
    const [pay, exp] = await Promise.all([apiRequest('/api/salaries'), apiRequest('/api/expenses')]);
    const options = [
      ...pay.items.slice(0, 5).map((s) => ({ kind: 'salary', title: s.period_label, date: formatDate(s.pay_date), amount: formatMoney(s.net_pay, currency) })),
      ...exp.items.slice(0, 5).map((e) => ({ kind: 'expense', title: e.description || e.category, date: formatDate(e.expense_date), amount: formatMoney(e.amount, currency) })),
    ];
    picker.innerHTML = options.length
      ? options.map((o, i) => `<button type="button" class="chat-pick" data-i="${i}">${recordCardHTML(o)}</button>`).join('')
      : emptyHTML('Nothing to attach yet', 'Add a payslip or an expense first.');
    picker.options = options;
    picker.classList.remove('hidden');
    $('#chat-attach-btn').classList.add('on');
  }

  function toggleEmojiPanel() {
    const panel = $('#chat-emoji');
    const wasOpen = !panel.classList.contains('hidden');
    closePanels();
    if (wasOpen) return;
    renderEmoji();
    panel.classList.remove('hidden');
    // The emoji button keeps its original look while the panel is open
  }

  async function chooseFile(file) {
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!FILE_TYPES[ext]) throw new Error('That file type is not allowed. Use an image, PDF, TXT, DOCX or XLSX.');
    if (file.size > FILE_MAX) throw new Error('That file is too big. The limit is 1 MB.');
    chat.file = { name: file.name, type: FILE_TYPES[ext], size: file.size, data: await readFileAsBase64(file) };
    chat.record = null;
    renderBars();
  }

  // A screenshot pasted into the message box becomes the pending file, exactly as if
  // it had been picked with the paperclip. Returns false when the clipboard holds no
  // image (or holds text too), so ordinary pasting is left alone.
  function pastedImage(e) {
    const clip = e.clipboardData;
    if (!clip || !clip.items) return null;
    if (Array.from(clip.types || []).includes('text/plain')) return null; // text wins (Excel, Word…)
    const item = Array.from(clip.items).find((x) => x.kind === 'file' && x.type.startsWith('image/'));
    const blob = item && item.getAsFile();
    if (!blob) return null;
    const sub = blob.type.split('/')[1] || 'png';
    const ext = sub === 'jpeg' ? 'jpg' : sub.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
    return new File([blob], `screenshot-${stamp}.${ext}`, { type: blob.type });
  }

  // ---- Image preview layer: opens over the current page instead of a new tab -------
  let viewer = null;        // the layer while it is open
  let viewerOpener = null;  // what to give the keyboard focus back to
  const onViewerKey = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation(); // Escape closes the preview only, not what is behind it
    closeImageViewer();
  };
  function closeImageViewer() {
    if (!viewer) return;
    document.removeEventListener('keydown', onViewerKey, true);
    viewer.remove();
    viewer = null;
    if (viewerOpener && viewerOpener.isConnected) viewerOpener.focus({ preventScroll: true });
    viewerOpener = null;
  }
  function openImageViewer(url, name, opener) {
    closeImageViewer();
    viewerOpener = opener || null;
    viewer = document.createElement('div');
    viewer.className = 'chat-viewer';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', 'Image preview');
    viewer.innerHTML = `<button type="button" class="chat-viewer-close" aria-label="Close preview">${icon('close')}</button>
      <img class="chat-viewer-img" src="${escapeHtml(url)}" alt="${escapeHtml(name || 'Image')}" />`;
    // the close button, or anywhere that is not the picture itself, closes it
    viewer.addEventListener('click', (e) => {
      if (e.target.closest('.chat-viewer-close') || !e.target.closest('.chat-viewer-img')) closeImageViewer();
    });
    document.addEventListener('keydown', onViewerKey, true);
    document.body.appendChild(viewer);
    viewer.querySelector('.chat-viewer-close').focus({ preventScroll: true });
  }

  // ---- 5e. Events (all listeners are attached once, on the chat itself) ----------
  function bindEvents() {
    const box = $('#chat-root');
    const log = $('#chat-log');
    const fail = (err) => notify(err.message || 'Something went wrong.');
    let searchTimer = null;

    // keep the log pinned to the bottom unless you scrolled up to read
    log.addEventListener('scroll', () => { chat.stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80; });
    log.addEventListener('load', () => { if (chat.stick) log.scrollTop = log.scrollHeight; }, true); // images finishing loading

    box.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        // clicking elsewhere closes the search dropdown and the header menu
        if (!t.closest('.chat-search')) $('#chat-results').classList.add('hidden');
        if (chat.headMenu && !t.closest('.chat-head-more')) { chat.headMenu = false; renderHead(); }

        // a picture in a message opens in the preview layer (Ctrl/Cmd/Shift-click still opens a tab)
        const imageLink = t.closest('.chat-img-link');
        if (imageLink && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          const img = imageLink.querySelector('img');
          openImageViewer(imageLink.getAttribute('href'), img ? img.alt : '', imageLink);
          return;
        }

        // -- left side: tabs, lists, search --
        const viewButton = t.closest('[data-view]');
        if (viewButton) { chat.view = viewButton.dataset.view; renderNavigation(); renderThreads(); return; }

        const thread = t.closest('.chat-thread');
        if (thread) return await openConversation(chat.threads.find((x) => x.id === Number(thread.dataset.id)));

        const personButton = t.closest('[data-person]');
        if (personButton) return await openConversation(chat.friends.find((x) => x.id === Number(personButton.dataset.person)));

        const openPerson = t.closest('[data-open-person]');
        if (openPerson) {
          const id = Number(openPerson.dataset.openPerson);
          return await openConversation(chat.friends.find((x) => x.id === id) || chat.results.find((x) => x.id === id));
        }

        const searchAction = t.closest('[data-search-action]');
        if (searchAction) {
          const person = chat.results.find((x) => x.id === Number(searchAction.dataset.id));
          if (searchAction.dataset.searchAction === 'add') {
            await apiRequest('/api/chat/friend-request', { method: 'POST', body: { to: person.id } });
          } else { // 'accept': they already asked you
            const request = chat.incoming.find((x) => x.id === person.id);
            if (request) await apiRequest('/api/chat/friend-request/respond', { method: 'POST', body: { request_id: request.request_id, action: 'accept' } });
            else await apiRequest('/api/chat/friend-request', { method: 'POST', body: { to: person.id } });
          }
          await Promise.all([loadFriendsAndRequests(), loadSearchAgain()]);
          return;
        }

        const requestButton = t.closest('[data-request-action]');
        if (requestButton) {
          await apiRequest('/api/chat/friend-request/respond', { method: 'POST', body: { request_id: Number(requestButton.dataset.requestId), action: requestButton.dataset.requestAction } });
          await Promise.all([loadFriendsAndRequests(), loadThreads()]);
          return;
        }

        const cancelButton = t.closest('[data-cancel-request]');
        if (cancelButton) {
          await apiRequest('/api/chat/friend-request/cancel', { method: 'POST', body: { request_id: Number(cancelButton.dataset.cancelRequest) } });
          await loadFriendsAndRequests();
          return;
        }

        const removeButton = t.closest('[data-remove-friend]');
        if (removeButton) return await removeFriend(Number(removeButton.dataset.removeFriend));

        // -- right side: header --
        if (t.closest('#chat-back')) { box.classList.remove('chat-open'); memory.lastPartner[layout] = null; saveLists(user.id, memory); return; }
        if (t.closest('#chat-more')) { chat.headMenu = !chat.headMenu; renderHead(); return; }

        // -- right side: composer --
        if (t.closest('#chat-send')) return await sendMessage();
        if (t.closest('#chat-attach-btn')) return await togglePayslipPicker();
        if (t.closest('#chat-file-btn')) { $('#chat-file').click(); return; }
        if (t.closest('#chat-emoji-btn')) return toggleEmojiPanel();
        if (t.closest('#chat-attach-clear')) { chat.record = null; chat.file = null; return renderBars(); }
        if (t.closest('#chat-reply-clear')) { chat.replyTo = null; return renderBars(); }

        const cat = t.closest('[data-cat]');
        if (cat) { chat.emojiCat = cat.dataset.cat; return renderEmoji(); }

        const insert = t.closest('[data-emoji-insert]');
        if (insert) {
          const input = $('#chat-input');
          const at = input.selectionStart ?? input.value.length;
          input.setRangeText(insert.dataset.emojiInsert, at, input.selectionEnd ?? at, 'end');
          input.focus();
          return;
        }

        const pick = t.closest('.chat-pick');
        if (pick) {
          chat.record = $('#chat-picker').options[Number(pick.dataset.i)];
          chat.file = null;
          closePanels();
          return renderBars();
        }

        // -- right side: a message and its toolbar --
        const row = t.closest('.msg');
        if (!row) return;
        const id = Number(row.dataset.id);
        const message = chat.messages.find((x) => x.id === id);
        const action = t.closest('[data-act]');
        if (!action) { // tapping the message itself shows/hides its toolbar (phones)
          if (t.closest('a')) return; // let file links open normally
          chat.activeId = chat.activeId === id ? null : id;
          chat.pickerId = null;
          return renderMessages();
        }
        if (action.dataset.act === 'react') { chat.pickerId = chat.pickerId === id ? null : id; return renderMessages(); }
        if (action.dataset.act === 'pick') return await react(id, action.dataset.emoji);
        if (action.dataset.act === 'reply') { chat.replyTo = message; renderBars(); $('#chat-input').focus(); return; }
        if (action.dataset.act === 'unsend') return await unsend(id);
      } catch (err) { fail(err); }
    });

    box.addEventListener('keydown', (e) => {
      // Enter sends, Shift+Enter makes a new line
      if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage().catch(fail); }
      if (e.key === 'Escape') {
        closePanels();
        if (chat.pickerId || chat.headMenu) { chat.pickerId = null; chat.headMenu = false; renderMessages(); renderHead(); }
      }
    });

    // pasting a screenshot into the message box attaches it; text pastes as usual
    box.addEventListener('paste', (e) => {
      if (e.target.id !== 'chat-input') return;
      const file = pastedImage(e);
      if (!file) return;
      e.preventDefault();
      chooseFile(file).catch(fail);
    });

    box.addEventListener('change', (e) => {
      if (e.target.id !== 'chat-file') return;
      chooseFile(e.target.files[0]).catch(fail);
      e.target.value = '';
    });

    box.addEventListener('input', (e) => {
      if (e.target.id === 'chat-input') return autoGrow();
      if (e.target.id === 'chat-emoji-search') return renderEmojiGrid();
      if (e.target.id !== 'chat-search') return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        if (e.target.value.trim().length < 2) { $('#chat-results').classList.add('hidden'); return; }
        try { await loadSearchAgain(); } catch (err) { fail(err); }
      }, 250);
    });
  }

  // ---- 5f. Start-up & live updates ---------------------------------------------------
  renderFrame();
  bindEvents();

  // Pick up the conversation that was open last time (the page and the popup
  // each remember their own). The remembered messages show at once, with the
  // header and the message box, and the refresh below brings anything newer.
  const rememberedPartner = memory.lastPartner[layout];
  const lastPartner = rememberedPartner && typeof rememberedPartner === 'object' ? rememberedPartner : null;
  const knownFriend = Boolean(lastPartner) && chat.friends.some((person) => person.id === lastPartner.id);
  // Bring the conversation back after a refresh. Before the friends list has
  // arrived we trust the remembered person; once it is loaded we only reopen
  // people who are still friends.
  if (lastPartner && (knownFriend || !chat.loaded)) {
    chat.partner = lastPartner;
    $('#chat-root').classList.add('chat-open');
    renderThreads(); renderHead(); renderBars();
    showRemembered(lastPartner); // remembered messages, or "Loading messages…" when there are none yet
    loadMessages(!memory.conversations.has(lastPartner.id)).catch(() => {
      // Keep "Loading messages…" and let the poll retry instead of showing an
      // empty conversation that is not really empty.
    });
  }
  // First load. A slow start is tried again a few times while the list keeps
  // saying "Loading…"; the error only shows when there is nothing else to show.
  (async function firstLoad() {
    for (let attempt = 1; ; attempt += 1) {
      const results = await Promise.allSettled([loadThreads(), loadFriendsAndRequests()]);
      const failed = results.find((result) => result.status === 'rejected');
      if (!failed || !isMounted()) return;
      const err = failed.reason || {};
      const refused = err.status >= 400 && err.status < 500; // e.g. signed out, or the demo account
      if (refused || attempt >= 3) {
        if (!chat.threads.length && chat.loadingThreads) $('#chat-threads').innerHTML = emptyHTML('Could not load chats', err.message || 'Check your connection, then try again.');
        return; // the regular check below keeps trying in the background
      }
      await wait(1200 * attempt);
      if (!isMounted()) return;
    }
  })();

  // Poll while visible; stop on its own when the chat leaves the page. One
  // refresh runs at a time, so a slow database never gets overlapping polls.
  let refreshing = null;
  const refreshNow = () => {
    if (document.hidden || (opts.isActive && !opts.isActive())) return Promise.resolve();
    if (!refreshing) {
      refreshing = Promise.all([loadThreads(), loadMessages(false), loadFriendsAndRequests(), refreshPresence()])
        .catch(() => { /* ignore a failed poll */ })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  };
  const stop = () => { clearInterval(chat.timer); document.removeEventListener('visibilitychange', refreshNow); };
  chat.timer = setInterval(() => { if (!isMounted()) stop(); else refreshNow(); }, POLL_MS);
  document.addEventListener('visibilitychange', refreshNow); // catch up the moment you come back to the tab

  return {
    refresh: refreshNow,
    destroy() { closed = true; stop(); closeImageViewer(); root.innerHTML = ''; },
  };
}

// ----------------------------------------------------------------------------
// 6. FULL PAGE ENTRY POINT (called by app.js when the Chat page is shown)
// ----------------------------------------------------------------------------
let pageChat = null;
export function renderChatView(container, user, notify) {
  if (pageChat) pageChat.destroy();
  pageChat = createChat(container, user, {
    notify,
    onThreads: showUnreadMessages,   // keep the sidebar badge in step with this page
    onRequests: showFriendRequests,
  });
}
