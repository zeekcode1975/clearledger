// ============================================================================
// ClearLedger — Ledger Chat
// A clean messenger between friends' accounts. Supports clipboard image paste
// (with auto-compression), drag & drop, in-app lightbox gallery, payslip /
// expense cards, files, reactions, quoted jump-to-message replies, inline
// formatting, and unsending.
//
// FILE MAP (read top to bottom):
//   1. Settings & data      — constants, allowed files, emoji list
//   2. Small helpers        — dates, text/formatting, image compression
//   3. Icons                — every icon the chat uses, in one place
//   4. HTML pieces          — small functions: data in -> HTML string out
//   5. In-app Lightbox      — Messenger/Discord-style image gallery viewer
//   6. createChat()         — one chat instance:
//        6a. state          6b. rendering         6c. talking to the server
//        6d. actions        6e. events            6f. start-up & polling
//   7. Full page entry point (called by app.js)
//
// All styling lives in /css/chat.css.
// ============================================================================
import { apiRequest, escapeHtml, formatMoney, formatDate, todayStr } from './api.js';
import { showUnreadMessages, showFriendRequests } from './notifications.js';
import { avatarSVG } from './avatars.js';

// ----------------------------------------------------------------------------
// 1. SETTINGS & DATA
// ----------------------------------------------------------------------------
const CHAT_VERSION = 'Chat version 9';     // shows when you rest the mouse on the word "Messages"
const POLL_MS = 4000;                      // how often an open chat checks for news
const FILE_MAX = 1000000;                  // 1 MB per file (server limit)
const IMAGE_COMPRESS_TARGET = 920000;      // safety margin under 1 MB for compressed pasted/dropped images
const GROUP_GAP_MS = 5 * 60 * 1000;        // messages from one person within 5 min share a group
const REACTIONS = ['👍', '❤️', '😂', '✓', '❗', '★'];

// File types people may attach (by extension)
const FILE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const MIME_TO_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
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

function dayLabel(day) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return 'Today';
  if (day === todayStr(yesterday)) return 'Yesterday';
  return formatDate(day);
}

function listTime(iso) {
  const day = localDay(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return clock(iso);
  if (day === todayStr(yesterday)) return 'Yesterday';
  return toDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Safe inline formatting (Slack / Discord style) + auto-linkify URLs.
// Always escapes HTML first so no user text can inject markup or scripts.
function formatMessageBody(raw) {
  const codes = [];
  let html = escapeHtml(raw || '');

  // Protect `inline code` spans before formatting or linkifying
  html = html.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codes.push(`<code class="msg-code">${code}</code>`) - 1;
    return `\u0000C${idx}\u0000`;
  });

  // Auto-link http:// and https:// URLs while keeping trailing punctuation outside the link
  html = html.replace(/\bhttps?:\/\/[^\s<]+/g, (match) => {
    let url = match;
    let tail = '';
    while (/[.,!?:;'"\]]$/.test(url)) {
      tail = url.slice(-1) + tail;
      url = url.slice(0, -1);
    }
    while (url.endsWith(')') && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
      tail = ')' + tail;
      url = url.slice(0, -1);
    }
    return `<a class="msg-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
  });

  // **bold**, ~~strikethrough~~, *italic*
  html = html
    .replace(/\*\*([^\n*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/~~([^\n~]+?)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(])\*([^\s*][^\n*]*?)\*(?=$|[\s.,!?:;)])/g, '$1<em>$2</em>');

  return html.replace(/\u0000C(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

function readBlobAsBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode that image.')); };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

function stampImageName(originalName, ext) {
  const base = String(originalName || '').trim();
  const isGeneric = !base || /^image(\.[a-z0-9]+)?$/i.test(base);
  if (isGeneric) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    return `image-${stamp}.${ext}`;
  }
  const stem = base.replace(/\.[^.]+$/, '');
  return `${stem}.${ext}`;
}

// Automatically downscale & compress pasted/dropped images that exceed 1 MB
// (browsers usually put copied online images on the clipboard as huge PNGs).
async function prepareFileForUpload(file) {
  const rawExt = (file.name || '').includes('.') ? file.name.split('.').pop().toLowerCase() : '';
  let mime = MIME_TO_EXT[file.type] ? file.type : FILE_TYPES[rawExt] || '';
  if (!mime && file.type && file.type.startsWith('image/')) mime = 'image/png';
  if (!mime) throw new Error('That file type is not allowed. Use an image, PDF, TXT, DOCX or XLSX.');

  const isImage = mime.startsWith('image/');
  let blob = file;
  let finalMime = mime;
  let finalName = isImage ? stampImageName(file.name, MIME_TO_EXT[mime] || 'png') : (file.name || `file.${MIME_TO_EXT[mime] || 'bin'}`);

  // Keep animated GIFs intact unless oversized; compress all other oversized images via canvas
  if (isImage && mime !== 'image/gif' && blob.size > IMAGE_COMPRESS_TARGET) {
    const img = await loadImageElement(blob);
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    const maxDims = [1920, 1440, 1080, 800];
    const qualities = [0.85, 0.72, 0.58, 0.45];

    let best = null;
    outer: for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(origW, origH, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(origW * scale));
      canvas.height = Math.max(1, Math.round(origH * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const targetType of ['image/webp', 'image/jpeg']) {
        for (const q of qualities) {
          const candidate = await canvasToBlob(canvas, targetType, q);
          if (!candidate || candidate.type !== targetType) break; // browser doesn't encode this format
          if (!best || candidate.size < best.size) best = candidate;
          if (candidate.size <= IMAGE_COMPRESS_TARGET) {
            best = candidate;
            break outer;
          }
        }
      }
    }

    if (best && best.size <= FILE_MAX) {
      blob = best;
      finalMime = best.type;
      finalName = stampImageName(file.name, MIME_TO_EXT[finalMime] || 'jpg');
    }
  }

  if (blob.size > FILE_MAX) {
    throw new Error(mime === 'image/gif'
      ? 'That GIF is over the 1 MB limit.'
      : 'That file is too big. The limit is 1 MB.');
  }

  const data = await readBlobAsBase64(blob);
  const previewUrl = isImage ? `data:${finalMime};base64,${data}` : '';
  return { name: finalName, type: finalMime, size: blob.size, data, previewUrl };
}

// ----------------------------------------------------------------------------
// 3. ICONS (24x24, drawn with a 1.8 stroke so they all look like one family)
// ----------------------------------------------------------------------------
const ICON_PATHS = {
  back: '<path d="M15 5l-7 7 7 7" />',
  next: '<path d="M9 5l7 7-7 7" />',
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
  copy: '<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" />',
  download: '<path d="M12 4v11m0 0l-4-4m4 4l4-4" /><path d="M5 19h14" />',
  zoomIn: '<circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5M11 8v6M8 11h6" />',
  zoomOut: '<circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5M8 11h6" />',
  arrowDown: '<path d="M12 5v14m0 0l-5-5m5 5l5-5" />',
  image: '<rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="M21 15l-4.5-4.5L11 16l-2.5-2.5L3 19" />',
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

function fileInnerHTML(file, hint) {
  const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
  return `<span class="chat-file-icon">${escapeHtml(ext)}</span>
    <span class="chat-file-text"><strong>${escapeHtml(file.name)}</strong><small>${niceSize(file.size)}${hint ? ` · ${hint}` : ''}</small></span>`;
}

// Images open the in-app Messenger-style lightbox; non-images stay download cards
function fileHTML(file, messageId) {
  if (!file) return '';
  const url = escapeHtml(file.url);
  if (file.type.startsWith('image/')) {
    return `<button type="button" class="chat-img-btn" data-lightbox-id="${messageId}" aria-label="View image ${escapeHtml(file.name)}">
      <img class="chat-img" src="${url}" alt="${escapeHtml(file.name)}" loading="lazy" />
    </button>`;
  }
  return `<a class="chat-file" href="${url}" target="_blank" rel="noopener" download="${escapeHtml(file.name)}">${fileInnerHTML(file, 'Download')}</a>`;
}

function emptyHTML(title, hint) {
  return `<div class="chat-empty"><strong>${escapeHtml(title)}</strong>${hint ? `<p>${escapeHtml(hint)}</p>` : ''}</div>`;
}

// ----------------------------------------------------------------------------
// 5. IN-APP IMAGE LIGHTBOX (Messenger / Discord style — mounted on body)
// ----------------------------------------------------------------------------
const lightbox = (() => {
  let root = null;
  let items = [];
  let index = 0;
  let zoomed = false;
  let touchStartX = null;

  function ensureDOM() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'chat-lightbox';
    root.className = 'chat-lb hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Image viewer');
    root.innerHTML = `
      <div class="chat-lb-bar">
        <div class="chat-lb-meta">
          <strong class="chat-lb-sender"></strong>
          <small class="chat-lb-sub"></small>
        </div>
        <div class="chat-lb-actions">
          <span class="chat-lb-counter"></span>
          <button type="button" class="chat-lb-btn" data-lb="zoom" title="Zoom in / out" aria-label="Zoom">${icon('zoomIn')}</button>
          <button type="button" class="chat-lb-btn" data-lb="copy" title="Copy image" aria-label="Copy image">${icon('copy')}</button>
          <a class="chat-lb-btn" data-lb="download" title="Download image" aria-label="Download image" download>${icon('download')}</a>
          <button type="button" class="chat-lb-btn" data-lb="close" title="Close (Esc)" aria-label="Close viewer">${icon('close')}</button>
        </div>
      </div>
      <div class="chat-lb-stage">
        <button type="button" class="chat-lb-nav prev" data-lb="prev" aria-label="Previous image">${icon('back')}</button>
        <img class="chat-lb-img" alt="" />
        <button type="button" class="chat-lb-nav next" data-lb="next" aria-label="Next image">${icon('next')}</button>
      </div>
      <div class="chat-lb-toast hidden"></div>`;
    document.body.appendChild(root);

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lb]');
      if (btn) {
        const act = btn.dataset.lb;
        if (act === 'close') close();
        else if (act === 'prev') step(-1);
        else if (act === 'next') step(1);
        else if (act === 'zoom') toggleZoom();
        else if (act === 'copy') copyCurrentImage();
        return;
      }
      if (e.target.classList.contains('chat-lb-img')) {
        toggleZoom();
        return;
      }
      if (e.target === root || e.target.classList.contains('chat-lb-stage')) {
        close();
      }
    });

    // Mobile swipe left/right between photos
    root.addEventListener('touchstart', (e) => {
      if (zoomed || e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
    }, { passive: true });
    root.addEventListener('touchend', (e) => {
      if (touchStartX === null || zoomed) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      touchStartX = null;
      if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1);
    }, { passive: true });

    return root;
  }

  function flashToast(text) {
    const el = root.querySelector('.chat-lb-toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  async function copyCurrentImage() {
    const img = root.querySelector('.chat-lb-img');
    if (!img || !img.complete || !img.naturalWidth) return;
    if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
      flashToast('Copy not supported in this browser — use Download');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      flashToast('Image copied to clipboard');
    } catch {
      flashToast('Could not copy image — try Download');
    }
  }

  function applyZoom() {
    const img = root.querySelector('.chat-lb-img');
    const btn = root.querySelector('[data-lb="zoom"]');
    img.classList.toggle('is-zoomed', zoomed);
    root.classList.toggle('is-zoomed', zoomed);
    btn.innerHTML = icon(zoomed ? 'zoomOut' : 'zoomIn');
  }

  function toggleZoom(force) {
    zoomed = typeof force === 'boolean' ? force : !zoomed;
    applyZoom();
  }

  function render() {
    const current = items[index];
    if (!current) return;
    zoomed = false;
    applyZoom();

    const img = root.querySelector('.chat-lb-img');
    img.src = current.url;
    img.alt = current.name || 'Image';

    root.querySelector('.chat-lb-sender').textContent = current.sender || 'Image';
    root.querySelector('.chat-lb-sub').textContent = [current.time, current.name].filter(Boolean).join(' · ');

    const dl = root.querySelector('[data-lb="download"]');
    const dlUrl = current.url.startsWith('/api/chat/file?') ? `${current.url}&download=1` : current.url;
    dl.href = dlUrl;
    dl.setAttribute('download', current.name || 'image.png');

    const many = items.length > 1;
    root.querySelector('.chat-lb-counter').textContent = many ? `${index + 1} / ${items.length}` : '';
    root.querySelector('[data-lb="prev"]').classList.toggle('hidden', !many);
    root.querySelector('[data-lb="next"]').classList.toggle('hidden', !many);
  }

  function step(delta) {
    if (items.length < 2) return;
    index = (index + delta + items.length) % items.length;
    render();
  }

  function onKey(e) {
    if (!root || root.classList.contains('hidden')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); toggleZoom(true); }
    else if (e.key === '-' || e.key === '0') { e.preventDefault(); toggleZoom(false); }
  }

  function open(list, startIndex = 0) {
    if (!list || !list.length) return;
    ensureDOM();
    items = list;
    index = Math.max(0, Math.min(startIndex, list.length - 1));
    render();
    root.classList.remove('hidden');
    window.addEventListener('keydown', onKey, true);
    root.querySelector('[data-lb="close"]').focus({ preventScroll: true });
  }

  function close() {
    if (!root || root.classList.contains('hidden')) return;
    root.classList.add('hidden');
    window.removeEventListener('keydown', onKey, true);
  }

  return { open, close };
})();

// ----------------------------------------------------------------------------
// 6. THE CHAT (one instance per place it is shown)
// ----------------------------------------------------------------------------
const remembered = new Map();
const KEEP_CONVERSATIONS = 20;

const hintKey = (userId) => `cl_chat_has_${userId}`;
function readHint(userId) {
  try { return JSON.parse(localStorage.getItem(hintKey(userId))) || {}; } catch { return {}; }
}
function saveHint(userId, part) {
  try { localStorage.setItem(hintKey(userId), JSON.stringify({ ...readHint(userId), ...part })); } catch { /* storage blocked */ }
}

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
      lastPartner: memory.lastPartner,
    }));
  } catch { /* storage full or blocked */ }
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
  // ---- 6a. State -----------------------------------------------------------
  const memory = memoryFor(user.id);
  const layout = opts.compact ? 'popup' : 'page';
  const chat = {
    view: 'chats',
    threads: memory.threads, friends: memory.friends, incoming: memory.incoming, outgoing: memory.outgoing, results: [],
    loaded: memory.loaded,
    threadsLoaded: memory.threadsLoaded,
    had: readHint(user.id),
    loadingThreads: true,
    loadingFriends: true,
    loadingRequests: true,
    loadingMessages: false,
    partner: null, messages: [], lastId: 0, seenUpto: 0, seenShown: 0, sig: '',
    record: null, file: null, replyTo: null, drafts: {}, sending: false, pending: [], sendQueue: Promise.resolve(),
    activeId: null,
    pickerId: null,
    headMenu: false,
    emojiCat: 'Faces', stick: true, unseenWhileScrolled: 0, timer: null,
  };

  const $ = (selector) => root.querySelector(selector);
  let frame = null;
  let closed = false;
  const isMounted = () => !closed && root.isConnected && frame !== null && $('#chat-root') === frame;
  const notify = opts.notify || ((message) => window.alert(message));
  const nameOf = (m) => (m.from_id === user.id ? 'You' : chat.partner.full_name);
  const online = (person) => Number(person.online) === 1;
  const preview = (m) => (m.deleted ? 'Message removed' : m.body || (m.file ? (m.file.type?.startsWith('image/') ? 'Photo' : m.file.name) : 'Shared a record')).slice(0, 60);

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

  function updateJumpButton() {
    const btn = $('#chat-jump-bottom');
    const log = $('#chat-log');
    if (!btn || !log) return;
    const distance = log.scrollHeight - log.scrollTop - log.clientHeight;
    const show = Boolean(chat.partner) && distance > 160;
    if (!show) chat.unseenWhileScrolled = 0;
    btn.classList.toggle('hidden', !show);
    btn.classList.toggle('has-new', chat.unseenWhileScrolled > 0);
    btn.innerHTML = chat.unseenWhileScrolled > 0
      ? `${icon('arrowDown')}<span>${chat.unseenWhileScrolled === 1 ? 'New message' : `${chat.unseenWhileScrolled} new messages`}</span>`
      : icon('arrowDown');
  }

  // ---- 6b. Rendering -------------------------------------------------------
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
          <button type="button" id="chat-jump-bottom" class="chat-jump-bottom hidden" aria-label="Jump to latest messages">${icon('arrowDown')}</button>

          <div id="chat-dropzone" class="chat-dropzone hidden" aria-hidden="true">
            <div class="chat-dropzone-card">${icon('image')}<strong>Drop image or file to attach</strong><small>Images over 1 MB are compressed automatically</small></div>
          </div>

          <div class="chat-composer">
            <div id="chat-emoji" class="chat-popover chat-emoji hidden"></div>
            <div id="chat-picker" class="chat-popover chat-picker hidden"></div>
            <div id="chat-reply-bar" class="chat-context hidden"></div>
            <div id="chat-attach-bar" class="chat-context hidden"></div>
            <div class="chat-composer-box">
              <div class="chat-tools">
                <button type="button" id="chat-attach-btn" class="chat-tool" title="Attach a payslip or expense" aria-label="Attach a payslip or expense">${icon('receipt')}</button>
                <button type="button" id="chat-file-btn" class="chat-tool" title="Attach a file or paste an image (Ctrl+V)" aria-label="Attach a file">${icon('clip')}</button>
                <button type="button" id="chat-emoji-btn" class="chat-tool" title="Emoji" aria-label="Emoji">${icon('smile')}</button>
                <input type="file" id="chat-file" class="hidden" accept="${Object.keys(FILE_TYPES).map((ext) => '.' + ext).join(',')}" />
              </div>
              <textarea id="chat-input" class="chat-input" rows="1" maxlength="1000" placeholder="Write a message or paste an image" aria-label="Message"></textarea>
              <button type="button" id="chat-send" class="chat-send" title="Send (Enter)" aria-label="Send message">${icon('send')}</button>
            </div>
          </div>
        </section>

      </div>`;
    frame = $('#chat-root');
    renderNavigation(); renderThreads(); renderHead(); renderMessages();
  }

  function renderNavigation() {
    if (!isMounted()) return;
    root.querySelectorAll('[data-view]').forEach((button) => button.classList.toggle('on', button.dataset.view === chat.view));
    renderTabBubbles();
  }

  function renderTabBubbles() {
    if (!isMounted()) return;
    const unread = chat.threads.reduce((sum, thread) => sum + thread.unread, 0);
    $('#chat-unread-count').textContent = unread ? String(unread) : '';
    $('#chat-request-count').textContent = chat.incoming.length ? String(chat.incoming.length) : '';
  }

  function renderThreads() {
    if (!isMounted()) return;
    const box = $('#chat-threads');
    if (chat.view === 'friends') box.innerHTML = friendsListHTML();
    else if (chat.view === 'requests') box.innerHTML = requestsListHTML();
    else box.innerHTML = threadsListHTML();
  }

  function threadsListHTML() {
    if (!chat.threads.length && chat.loadingThreads) return emptyHTML('Loading conversations…', 'Fetching your latest chats.');
    if (!chat.threads.length) return emptyHTML('No conversations yet', 'Add a friend, then say hello.');
    return chat.threads.map((t) => {
      const isImg = /\.(png|jpe?g|gif|webp)$/i.test(t.file_name || '');
      const text = t.deleted ? 'Message removed' : t.body || (t.file_name ? (isImg ? 'Sent a photo' : 'Sent a file') : 'Shared a record');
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

    const quoted = m.reply_to ? chat.messages.find((x) => x.id === m.reply_to) : null;
    const quote = m.reply_to
      ? `<button type="button" class="msg-quote${quoted ? ' jumpable' : ''}" ${quoted ? `data-jump-id="${quoted.id}"` : 'disabled'}><b>${quoted ? escapeHtml(nameOf(quoted)) : 'Earlier message'}</b><span>${quoted ? escapeHtml(preview(quoted)) : ''}</span></button>` : '';

    const record = parseJson(m.attachment);
    const bare = !m.body && !quote && (record || m.file);

    const groups = {};
    (m.reactions || []).forEach((r) => { (groups[r.emoji] = groups[r.emoji] || []).push(r.user_id); });
    const chips = Object.entries(groups).map(([emoji, ids]) =>
      `<button type="button" class="chat-chip${ids.includes(user.id) ? ' mine' : ''}" data-act="pick" data-emoji="${emoji}">${emoji} ${ids.length}</button>`).join('');

    const toolbar = `<div class="msg-tools">
      <button type="button" data-act="react" title="React" aria-label="React">${icon('smile')}</button>
      <button type="button" data-act="reply" title="Reply" aria-label="Reply">${icon('reply')}</button>
      ${m.body ? `<button type="button" data-act="copy" title="Copy text" aria-label="Copy text">${icon('copy')}</button>` : ''}
      ${mine ? `<button type="button" data-act="unsend" title="Unsend" aria-label="Unsend">${icon('trash')}</button>` : ''}
    </div>`;

    const picker = chat.pickerId === m.id
      ? `<div class="msg-picker">${REACTIONS.map((e) => `<button type="button" data-act="pick" data-emoji="${e}">${e}</button>`).join('')}</div>` : '';

    return `<div class="${rowClass}" data-id="${m.id}"><div class="msg-stack">
      <div class="msg-line">
        <div class="msg-bubble${bare ? ' bare' : ''}">
          ${quote}
          ${m.body ? `<p class="msg-text">${formatMessageBody(m.body)}</p>` : ''}
          ${recordCardHTML(record)}${fileHTML(m.file, m.id)}
        </div>
        ${chat.pickerId === m.id ? '' : toolbar}
      </div>
      ${picker}
      ${chips ? `<div class="msg-chips">${chips}</div>` : ''}
      ${meta}
    </div></div>`;
  }

  function renderMessages() {
    if (!isMounted()) return;
    const log = $('#chat-log');
    if (!chat.partner) {
      log.innerHTML = emptyHTML('Select a conversation', 'Pick someone from the list, or add a friend to start chatting.');
      updateJumpButton();
      return;
    }
    const waiting = pendingHere();
    if (!chat.messages.length && !waiting.length && chat.loadingMessages) { log.innerHTML = emptyHTML('Loading messages…'); return; }
    if (!chat.messages.length && !waiting.length) {
      log.innerHTML = emptyHTML(`Say hello to ${chat.partner.full_name}`, 'Send a message, paste an image, or share a payslip or expense.');
      return;
    }

    const prevTop = log.scrollTop;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    chat.seenShown = Math.max(0, ...chat.messages.filter((x) => x.from_id === user.id && !x.deleted && x.id <= chat.seenUpto).map((x) => x.id));

    let lastDay = '';
    log.innerHTML = chat.messages.map((m, index) => {
      const day = localDay(m.created_at);
      const divider = day !== lastDay ? `<div class="chat-day">${escapeHtml(dayLabel(day))}</div>` : '';
      lastDay = day;
      return divider + messageHTML(m, index);
    }).join('') + waiting.map(pendingHTML).join('');

    if (nearBottom) log.scrollTop = log.scrollHeight;
    else log.scrollTop = prevTop;
    updateJumpButton();
  }

  function isPendingSaved(p) {
    if (p.id) return chat.messages.some((m) => m.id === p.id);
    if (!p.body) return false;
    return chat.messages.some((m) => m.id > p.afterId && m.from_id === user.id && (m.body || '') === p.body);
  }

  function pendingHere() {
    if (!chat.partner) return [];
    return chat.pending.filter((p) => p.to_id === chat.partner.id && !isPendingSaved(p));
  }

  function pendingHTML(p) {
    const quote = p.replyTo
      ? `<div class="msg-quote"><b>${escapeHtml(nameOf(p.replyTo))}</b><span>${escapeHtml(preview(p.replyTo))}</span></div>` : '';
    const record = p.record ? recordCardHTML(p.record) : '';
    const file = p.file
      ? (p.file.previewUrl
        ? `<img class="chat-img" src="${p.file.previewUrl}" alt="${escapeHtml(p.file.name)}" />`
        : `<div class="chat-file">${fileInnerHTML(p.file)}</div>`)
      : '';
    const bare = !p.body && !quote && (p.record || p.file);
    return `<div class="msg mine first last pending"><div class="msg-stack">
      <div class="msg-line"><div class="msg-bubble${bare ? ' bare' : ''}">${quote}${p.body ? `<p class="msg-text">${formatMessageBody(p.body)}</p>` : ''}${record}${file}</div></div>
      <span class="msg-meta">${p.sent ? clock(new Date().toISOString()) : 'Sending…'}</span>
    </div></div>`;
  }

  function renderBars() {
    if (!isMounted()) return;
    const reply = $('#chat-reply-bar');
    reply.classList.toggle('hidden', !chat.replyTo);
    reply.innerHTML = chat.replyTo
      ? `<span class="chat-context-text"><b>Replying to ${escapeHtml(nameOf(chat.replyTo))}</b><span>${escapeHtml(preview(chat.replyTo))}</span></span>
         <button type="button" id="chat-reply-clear" class="chat-icon-btn" aria-label="Cancel reply">${icon('close')}</button>` : '';

    const attach = $('#chat-attach-bar');
    let pending = '';
    if (chat.record) {
      pending = recordCardHTML(chat.record);
    } else if (chat.file && chat.file.previewUrl) {
      pending = `<div class="chat-attach-img">
        <img class="chat-attach-thumb" src="${chat.file.previewUrl}" alt="${escapeHtml(chat.file.name)}" />
        <span class="chat-context-text"><b>${escapeHtml(chat.file.name)}</b><span>${niceSize(chat.file.size)} · Ready to send</span></span>
      </div>`;
    } else if (chat.file) {
      pending = `<div class="chat-file">${fileInnerHTML(chat.file)}</div>`;
    }
    attach.classList.toggle('hidden', !pending);
    attach.innerHTML = pending ? `${pending}<button type="button" id="chat-attach-clear" class="chat-icon-btn" aria-label="Remove attachment">${icon('close')}</button>` : '';
  }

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

  // ---- 6c. Talking to the server -------------------------------------------
  let threadsJob = null;
  function loadThreads() {
    if (!threadsJob) {
      threadsJob = doLoadThreads().finally(() => { threadsJob = null; });
    }
    return threadsJob;
  }

  async function doLoadThreads() {
    let data = await apiRequest('/api/chat/threads');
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
      await wait(500 + attempt * 700);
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
        memory.lastPartner[layout] = chat.partner;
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
    if (!isMounted()) return;
    if (!chat.partner || chat.partner.id !== partnerId) return;
    if (fromStart) { chat.messages = []; chat.lastId = 0; chat.sig = ''; chat.unseenWhileScrolled = 0; }
    chat.loadingMessages = false;
    const fresh = data.items.filter((m) => m.id > chat.lastId && !chat.messages.some((x) => x.id === m.id));
    if (fresh.length) {
      chat.messages.push(...fresh);
      chat.lastId = fresh[fresh.length - 1].id;
      if (!fromStart && !chat.stick) {
        chat.unseenWhileScrolled += fresh.filter((m) => m.from_id !== user.id).length;
      }
    }
    chat.pending = chat.pending.filter((p) => !isPendingSaved(p));
    for (const update of data.updates) {
      const m = chat.messages.find((x) => x.id === update.id);
      if (!m) continue;
      m.reactions = update.reactions;
      if (update.deleted && !m.deleted) Object.assign(m, { deleted: 1, body: '', attachment: '', file: null });
    }
    chat.seenUpto = data.seen_upto;
    rememberConversation();
    const sig = `${chat.lastId}|${chat.seenUpto}|${JSON.stringify(data.updates)}`;
    if (fromStart || sig !== chat.sig) { chat.sig = sig; renderMessages(); }
    if (fromStart) { $('#chat-log').scrollTop = $('#chat-log').scrollHeight; updateJumpButton(); }
  }

  function rememberConversation() {
    if (!chat.partner) return;
    memory.conversations.delete(chat.partner.id);
    memory.conversations.set(chat.partner.id, { messages: chat.messages, lastId: chat.lastId, seenUpto: chat.seenUpto });
    while (memory.conversations.size > KEEP_CONVERSATIONS) memory.conversations.delete(memory.conversations.keys().next().value);
  }

  function showRemembered(person) {
    const saved = memory.conversations.get(person.id);
    chat.messages = saved ? saved.messages.slice() : [];
    chat.lastId = saved ? saved.lastId : 0;
    chat.seenUpto = saved ? saved.seenUpto : 0;
    chat.sig = '';
    chat.unseenWhileScrolled = 0;
    chat.loadingMessages = !saved;
    renderMessages();
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
    updateJumpButton();
  }

  // ---- 6d. Actions ---------------------------------------------------------
  async function openConversation(person) {
    if (!person) return;
    if (chat.partner) chat.drafts[chat.partner.id] = $('#chat-input').value;
    Object.assign(chat, { partner: person, record: null, file: null, replyTo: null, activeId: null, pickerId: null, headMenu: false, unseenWhileScrolled: 0 });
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
    } catch { /* next poll retries */ }
    loadThreads().catch(() => {});
  }

  function openLightboxForMessage(messageId) {
    const gallery = chat.messages
      .filter((m) => !m.deleted && m.file && m.file.type && m.file.type.startsWith('image/'))
      .map((m) => ({
        id: m.id,
        url: m.file.url,
        name: m.file.name,
        sender: nameOf(m),
        time: `${dayLabel(localDay(m.created_at))} at ${clock(m.created_at)}`,
      }));
    const idx = gallery.findIndex((item) => item.id === messageId);
    if (idx !== -1) lightbox.open(gallery, idx);
  }

  function jumpToMessage(messageId) {
    const target = root.querySelector(`.msg[data-id="${messageId}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.remove('msg-flash');
    void target.offsetWidth;
    target.classList.add('msg-flash');
    setTimeout(() => target.classList.remove('msg-flash'), 1400);
  }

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
    // Strip client-only previewUrl before posting so we never double the JSON payload size
    const uploadFile = kept.file
      ? { name: kept.file.name, type: kept.file.type, size: kept.file.size, data: kept.file.data }
      : null;
    const payload = { to: partnerId, body, attachment: kept.record, file: uploadFile, reply_to: kept.replyTo ? kept.replyTo.id : null };
    const sameChat = () => Boolean(chat.partner) && chat.partner.id === partnerId;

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

    const turn = chat.sendQueue.catch(() => {}).then(() => apiRequest('/api/chat/messages', { method: 'POST', body: payload }));
    chat.sendQueue = turn;
    let saved;
    try {
      saved = await turn;
    } catch (err) {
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
  }

  async function chooseFile(file) {
    if (!file || !chat.partner) return;
    chat.file = await prepareFileForUpload(file);
    chat.record = null;
    closePanels();
    renderBars();
    const input = $('#chat-input');
    if (input) input.focus({ preventScroll: true });
  }

  // ---- 6e. Events ----------------------------------------------------------
  function bindEvents() {
    const box = $('#chat-root');
    const log = $('#chat-log');
    const conv = $('.chat-conversation');
    const dropzone = $('#chat-dropzone');
    const fail = (err) => notify(err.message || 'Something went wrong.');
    let searchTimer = null;
    let dragDepth = 0;

    log.addEventListener('scroll', () => {
      chat.stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
      updateJumpButton();
    });
    log.addEventListener('load', () => { if (chat.stick) log.scrollTop = log.scrollHeight; }, true);

    // Paste image or file directly from clipboard (Ctrl+V / Cmd+V)
    box.addEventListener('paste', (e) => {
      if (!chat.partner) return;
      if (e.target && (e.target.id === 'chat-search' || e.target.id === 'chat-emoji-search')) return;
      const dt = e.clipboardData;
      if (!dt) return;

      // Read File synchronously inside the paste event before any await
      let pastedFile = null;
      if (dt.items && dt.items.length) {
        for (const item of dt.items) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) { pastedFile = f; break; }
          }
        }
      }
      if (!pastedFile && dt.files && dt.files.length) {
        pastedFile = dt.files[0];
      }
      if (!pastedFile) return; // normal text paste continues untouched

      e.preventDefault();
      chooseFile(pastedFile).catch(fail);
    });

    // Drag & drop images or files anywhere onto the conversation pane
    const hasFiles = (e) => Boolean(chat.partner && e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
    conv.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      dropzone.classList.remove('hidden');
    });
    conv.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    conv.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropzone.classList.add('hidden');
    });
    conv.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      dropzone.classList.add('hidden');
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) chooseFile(file).catch(fail);
    });

    // Double-click any message bubble to quick-react ❤️ (Messenger style)
    log.addEventListener('dblclick', (e) => {
      if (e.target.closest('a, button, .msg-quote, .msg-tools, .msg-picker, .msg-chips')) return;
      const bubble = e.target.closest('.msg-bubble');
      if (!bubble || bubble.classList.contains('removed')) return;
      const row = bubble.closest('.msg[data-id]');
      if (!row) return;
      react(Number(row.dataset.id), '❤️').catch(fail);
    });

    box.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (!t.closest('.chat-search')) $('#chat-results').classList.add('hidden');
        if (chat.headMenu && !t.closest('.chat-head-more')) { chat.headMenu = false; renderHead(); }

        // Floating jump-to-bottom pill
        if (t.closest('#chat-jump-bottom')) {
          chat.unseenWhileScrolled = 0;
          log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
          updateJumpButton();
          return;
        }

        // In-app lightbox on image click (never opens a new tab)
        const lbBtn = t.closest('[data-lightbox-id]');
        if (lbBtn) { openLightboxForMessage(Number(lbBtn.dataset.lightboxId)); return; }

        // Click quoted reply to jump to original message
        const jumpBtn = t.closest('[data-jump-id]');
        if (jumpBtn) { jumpToMessage(Number(jumpBtn.dataset.jumpId)); return; }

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
          } else {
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
        const row = t.closest('.msg[data-id]');
        if (!row) return;
        const id = Number(row.dataset.id);
        const message = chat.messages.find((x) => x.id === id);
        const action = t.closest('[data-act]');
        if (!action) {
          if (t.closest('a')) return;
          chat.activeId = chat.activeId === id ? null : id;
          chat.pickerId = null;
          return renderMessages();
        }
        if (action.dataset.act === 'react') { chat.pickerId = chat.pickerId === id ? null : id; return renderMessages(); }
        if (action.dataset.act === 'pick') return await react(id, action.dataset.emoji);
        if (action.dataset.act === 'reply') { chat.replyTo = message; renderBars(); $('#chat-input').focus(); return; }
        if (action.dataset.act === 'copy' && message && message.body) {
          await navigator.clipboard.writeText(message.body);
          action.innerHTML = icon('check');
          setTimeout(() => { if (action.isConnected) action.innerHTML = icon('copy'); }, 1200);
          return;
        }
        if (action.dataset.act === 'unsend') return await unsend(id);
      } catch (err) { fail(err); }
    });

    box.addEventListener('keydown', (e) => {
      if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage().catch(fail); }
      if (e.key === 'Escape') {
        const hadPanel = !$('#chat-emoji').classList.contains('hidden') || !$('#chat-picker').classList.contains('hidden');
        if (hadPanel) { e.stopPropagation(); closePanels(); return; }
        if (chat.pickerId || chat.headMenu) { e.stopPropagation(); chat.pickerId = null; chat.headMenu = false; renderMessages(); renderHead(); return; }
        if (chat.replyTo) { e.stopPropagation(); chat.replyTo = null; renderBars(); }
      }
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

  // ---- 6f. Start-up & live updates -----------------------------------------
  renderFrame();
  bindEvents();

  const rememberedPartner = memory.lastPartner[layout];
  const lastPartner = rememberedPartner && typeof rememberedPartner === 'object' ? rememberedPartner : null;
  const knownFriend = Boolean(lastPartner) && chat.friends.some((person) => person.id === lastPartner.id);
  if (lastPartner && (knownFriend || !chat.loaded)) {
    chat.partner = lastPartner;
    $('#chat-root').classList.add('chat-open');
    renderThreads(); renderHead(); renderBars();
    showRemembered(lastPartner);
    loadMessages(!memory.conversations.has(lastPartner.id)).catch(() => {});
  }

  (async function firstLoad() {
    for (let attempt = 1; ; attempt += 1) {
      const results = await Promise.allSettled([loadThreads(), loadFriendsAndRequests()]);
      const failed = results.find((result) => result.status === 'rejected');
      if (!failed || !isMounted()) return;
      const err = failed.reason || {};
      const refused = err.status >= 400 && err.status < 500;
      if (refused || attempt >= 3) {
        if (!chat.threads.length && chat.loadingThreads) $('#chat-threads').innerHTML = emptyHTML('Could not load chats', err.message || 'Check your connection, then try again.');
        return;
      }
      await wait(1200 * attempt);
      if (!isMounted()) return;
    }
  })();

  let refreshing = null;
  const refreshNow = () => {
    if (document.hidden || (opts.isActive && !opts.isActive())) return Promise.resolve();
    if (!refreshing) {
      refreshing = Promise.all([loadThreads(), loadMessages(false), loadFriendsAndRequests(), refreshPresence()])
        .catch(() => {})
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  };
  const stop = () => { clearInterval(chat.timer); document.removeEventListener('visibilitychange', refreshNow); };
  chat.timer = setInterval(() => { if (!isMounted()) stop(); else refreshNow(); }, POLL_MS);
  document.addEventListener('visibilitychange', refreshNow);

  return {
    refresh: refreshNow,
    destroy() { closed = true; stop(); root.innerHTML = ''; },
  };
}

// ----------------------------------------------------------------------------
// 7. FULL PAGE ENTRY POINT (called by app.js when the Chat page is shown)
// ----------------------------------------------------------------------------
let pageChat = null;
export function renderChatView(container, user, notify) {
  if (pageChat) pageChat.destroy();
  pageChat = createChat(container, user, {
    notify,
    onThreads: showUnreadMessages,
    onRequests: showFriendRequests,
  });
}
