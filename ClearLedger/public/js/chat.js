// ============================================================================
// ClearLedger — Ledger Chat
// Upgraded messenger engine (Phases 1–4):
//   - Race-safe polling & AbortController message loading
//   - Theme-matched skeleton loaders, error retry cards & zero stale-list flash
//   - Fullscreen accessible image lightbox (zoom, edit, download, focus trap)
//   - Drag-and-drop uploads, live image previews & auto <canvas> compression
//   - Safe URL linkification, Copy action, click-to-jump quotes, in-chat search
//   - Floating "Jump to latest" pill, custom confirm dialog, targeted DOM updates
//   - Customizable 5-slot quick reactions + full emoji picker (+)
// ============================================================================
import { apiRequest, escapeHtml, formatMoney, formatDate, todayStr } from './api.js';
import { setBusy, withBusy } from './busy.js';
import { showUnreadMessages, showFriendRequests } from './notifications.js';
import { avatarSVG } from './avatars.js';
import { openEmojiPicker, closeEmojiPicker, isEmojiPickerOpen, insertAtCursor } from './emoji-picker.js';
import { openGifPicker, closeGifPicker, isGifPickerOpen } from './gif-picker.js';
import { openImageViewer, closeImageViewer } from './image-viewer.js';
import { getAchievement, achievementIcon, loadAchievements } from './achievements.js';

// ----------------------------------------------------------------------------
// 1. SETTINGS & DATA
// ----------------------------------------------------------------------------
const CHAT_VERSION = 'Chat version 10';
const POLL_MS = 4000;
const FILE_MAX = 1000000;
const MAX_FILES = 8;
const MAX_MESSAGE_CHARS = 1000;
const GROUP_GAP_MS = 5 * 60 * 1000;
const QUICK_REACTIONS_KEY = 'cl_chat_quick_reactions_v1';
const DEFAULT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢'];

function readQuickReactions() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUICK_REACTIONS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length === 5 && saved.every((x) => typeof x === 'string' && x.trim())) {
      return saved;
    }
  } catch { /* storage blocked */ }
  return DEFAULT_REACTIONS.slice();
}

function saveQuickReactions(list) {
  try {
    localStorage.setItem(QUICK_REACTIONS_KEY, JSON.stringify(list.slice(0, 5)));
  } catch { /* storage blocked */ }
}

const FILE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Emoji catalog & popover are provided by ./emoji-picker.js

// ----------------------------------------------------------------------------
// 2. SMALL HELPERS
// ----------------------------------------------------------------------------
const toDate = (iso) => {
  const s = String(iso ?? '').trim();
  const hasZone = /T.*([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(s);
  return new Date(hasZone ? s : `${s.replace(' ', 'T')}Z`);
};
const clock = (iso) => toDate(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const localDay = (iso) => todayStr(toDate(iso));

function fullTimestamp(iso) {
  const d = toDate(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function parseJson(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

function niceSize(bytes) {
  return bytes >= 1048576
    ? `${(bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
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

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode image.')); };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Automatically compresses oversized JPEG/PNG/WebP photos client-side to fit <= 1 MB
async function compressImageIfNeeded(file, mimeType) {
  if (file.size <= FILE_MAX || mimeType === 'image/gif') {
    return { file, mimeType, compressed: false };
  }
  const img = await loadImageFromFile(file);
  const targetMime = mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const maxDims = [1920, 1440, 1080, 800];
  const qualities = [0.84, 0.72, 0.6, 0.48];

  for (const maxDim of maxDims) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const blob = await canvasToBlob(canvas, targetMime, q);
      if (blob && blob.size <= FILE_MAX) {
        const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
        const baseName = file.name.replace(/\.[^.]+$/, '');
        return {
          file: new File([blob], `${baseName}.${ext}`, { type: targetMime }),
          mimeType: targetMime,
          compressed: true,
        };
      }
    }
  }
  throw new Error('That image is still over 1 MB after compression. Try a smaller photo.');
}

// Safely linkifies http(s):// URLs inside plain text (escapes everything first)
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
function linkifyText(raw) {
  const text = String(raw ?? '');
  let out = '';
  let last = 0;
  URL_RE.lastIndex = 0;
  let match;
  while ((match = URL_RE.exec(text)) !== null) {
    out += escapeHtml(text.slice(last, match.index));
    let url = match[0];
    let trailing = '';
    while (/[.,!?;:)\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    const safeHref = escapeHtml(url);
    out += `<a class="msg-link" href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeHref}</a>${escapeHtml(trailing)}`;
    last = match.index + match[0].length;
  }
  out += escapeHtml(text.slice(last));
  return out;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ----------------------------------------------------------------------------
// 3. ICONS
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
  copy: '<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />',
  edit: '<path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />',
  check: '<polyline points="20 6 9 17 4 12" />',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />',
  close: '<path d="M6 6l12 12M18 6L6 18" />',
  more: '<circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" />',
  down: '<path d="M6 9l6 6 6-6" />',
  up: '<path d="M18 15l-6-6-6 6" />',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />',
  zoom: '<circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M11 8v6M8 11h6" />',
  retry: '<polyline points="23 4 23 10 17 10" /><path d="M20.5 15a9 9 0 11-2.1-9.36L23 10" />',
  users: '<path d="M16 20v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 18.5V20" /><circle cx="10" cy="8" r="3.2" /><path d="M20 20v-1.5a3.5 3.5 0 00-2.6-3.4" /><path d="M15.6 5.1a3.2 3.2 0 010 5.8" />',
  usersPlus: '<path d="M15 20v-1.5a3.5 3.5 0 00-3.5-3.5h-4A3.5 3.5 0 004 18.5V20" /><circle cx="9.5" cy="8" r="3.2" /><path d="M19 8v6M16 11h6" />',
  note: '<path d="M5 4h14v16H5z" /><path d="M8.5 9h7M8.5 13h7M8.5 17h4" />',
};

const isGroupPerson = (p) => Boolean(p && (p.is_group || Number(p.id) < 0));
const isSelfPerson = (p) => Boolean(p && p.is_self);
const groupIdOf = (p) => (isGroupPerson(p) ? Number(p.group_id) || Math.abs(Number(p.id)) : 0);
const filesOf = (m) => {
  if (!m) return [];
  if (Array.isArray(m.files) && m.files.length) return m.files;
  return m.file ? [m.file] : [];
};

function icon(name) {
  return `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

// ----------------------------------------------------------------------------
// 4. HTML PIECES
// ----------------------------------------------------------------------------
function avatarHTML(person) {
  const online = Number(person.online) === 1;
  return `<span class="chat-avatar-wrap">
    <span class="chat-avatar">${avatarSVG(person.avatar, person.id, person.full_name)}</span>
    <span class="chat-presence ${online ? 'online' : 'offline'}" title="${online ? 'Online' : 'Offline'}"></span>
  </span>`;
}

function groupInitials(name) {
  const parts = String(name || 'Group').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'G';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function groupAvatarHTML(name, sizeClass = '') {
  return `<span class="chat-avatar-wrap">
    <span class="chat-avatar chat-group-avatar${sizeClass ? ` ${sizeClass}` : ''}" aria-hidden="true">${escapeHtml(groupInitials(name))}</span>
  </span>`;
}

// Avatar for a conversation header or thread row: people, private notes, or a group.
function personAvatarHTML(person, me) {
  if (isGroupPerson(person)) return groupAvatarHTML(person.full_name);
  if (isSelfPerson(person)) return avatarHTML({ ...person, avatar: person.avatar || me.avatar, online: 1 });
  return avatarHTML(person);
}

function recordCardHTML(record) {
  if (!record) return '';
  if (record.kind === 'achievement') {
    const ach = getAchievement(record.id);
    const name = ach ? ach.name : 'Achievement';
    const game = ach ? ach.game : 'ClearLedger';
    const desc = ach ? ach.description : 'Unlocked in ClearLedger';
    return `<article class="chat-ach-card" aria-label="Shared achievement: ${escapeHtml(name)}">
      <span class="chat-ach-icon">${achievementIcon(record.id)}</span>
      <span class="chat-ach-text">
        <small>Achievement unlocked</small>
        <strong>${escapeHtml(name)}</strong>
        <em>${escapeHtml(game)} · ${escapeHtml(desc)}</em>
      </span>
    </article>`;
  }
  if (record.kind === 'gif' && record.url) {
    const safeUrl = escapeHtml(record.url);
    const safePreview = escapeHtml(record.preview || record.url);
    const title = escapeHtml(record.title || 'GIF');
    return `<div class="chat-gif-wrap">
      <a class="chat-img-link" href="${safeUrl}" target="_blank" rel="noopener">
        <img class="chat-img" src="${safePreview}" alt="${title}" loading="lazy" onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\'chat-media-fallback\'>GIF unavailable</div>';" />
      </a>
      <span class="chat-gif-badge">GIF</span>
    </div>`;
  }
  const isSalary = record.kind === 'salary';
  if (isSalary) {
    const entries = Number(record.entries) > 0 ? Number(record.entries) : 1;
    const period = record.period || record.title || '—';
    const freq = record.frequency || 'Semi-Monthly';
    const employer = record.employer ? `${record.employer} / ${freq}` : freq;
    return `<article class="rf-pay" aria-label="Shared payroll record">
      <header class="rf-pay-top">
        <span class="rf-pay-date"><small>PAY DATE</small> ${escapeHtml(record.date)}</span>
        <span class="rf-pay-badge">${entries} ${entries === 1 ? 'entry' : 'entries'}</span>
      </header>
      <dl class="rf-pay-grid">
        <div><dt>Period</dt><dd>${escapeHtml(period)}<em>${escapeHtml(freq)}</em></dd></div>
        <div><dt>Employer / Type</dt><dd>${escapeHtml(employer)}</dd></div>
        <div><dt>Payroll Total</dt><dd class="rf-pay-total">${escapeHtml(record.amount)}</dd></div>
        <div><dt>Status</dt><dd><i class="rf-pay-status"></i>${escapeHtml(record.status || 'Recorded')}</dd></div>
      </dl>
    </article>`;
  }
  return `<div class="chat-record expense">
    <span class="chat-record-icon">${icon('receipt')}</span>
    <span class="chat-record-text">
      <strong>${escapeHtml(record.title)}</strong>
      <small>Expense · ${escapeHtml(record.date)}</small>
    </span>
    <span class="chat-record-amount">${escapeHtml(record.amount)}</span>
  </div>`;
}

function fileInnerHTML(file, hint) {
  const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
  const thumb = file.previewUrl
    ? `<img class="chat-pending-thumb" src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" />`
    : `<span class="chat-file-icon">${escapeHtml(ext)}</span>`;
  return `${thumb}
    <span class="chat-file-text"><strong>${escapeHtml(file.name)}</strong><small>${niceSize(file.size)}${hint ? ` · ${hint}` : ''}</small></span>`;
}

function fileHTML(file) {
  if (!file || !file.url) return '';
  const url = escapeHtml(file.url);
  if (file.type && file.type.startsWith('image/')) {
    const editable = file.type !== 'image/svg+xml';
    const editBtn = editable
      ? `<button type="button" class="chat-img-edit" data-edit-image title="Edit image" aria-label="Edit image">${icon('edit')}</button>`
      : '';
    return `<span class="chat-img-wrap"><a class="chat-img-link" href="${url}" target="_blank" rel="noopener"><img class="chat-img" src="${url}" alt="${escapeHtml(file.name)}" loading="lazy" onerror="this.closest('.chat-img-wrap')?.querySelector('[data-edit-image]')?.remove(); this.style.display='none'; this.parentElement.innerHTML='<div class=\\'chat-media-fallback\\'>Image unavailable</div>';" /></a>${editBtn}</span>`;
  }
  return `<a class="chat-file" href="${url}" target="_blank" rel="noopener" download="${escapeHtml(file.name)}">${fileInnerHTML(file, 'Download')}</a>`;
}

// One file renders as before; several images become a compact gallery with document links below.
function mediaHTML(files) {
  const list = (files || []).filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return fileHTML(list[0]);
  const images = list.filter((f) => String(f.type || '').startsWith('image/'));
  const docs = list.filter((f) => !String(f.type || '').startsWith('image/'));
  const more = images.length > 4 ? `<span class="chat-gallery-more">+${images.length - 4}</span>` : '';
  const grid = images.length
    ? `<div class="chat-gallery n${Math.min(images.length, 4)}" data-count="${images.length}">${images.map((f) => fileHTML(f)).join('')}${more}</div>`
    : '';
  return `${grid}${docs.map((f) => fileHTML(f)).join('')}`;
}

function emptyHTML(title, hint) {
  return `<div class="chat-empty"><strong>${escapeHtml(title)}</strong>${hint ? `<p>${escapeHtml(hint)}</p>` : ''}</div>`;
}

function errorCardHTML(title, detail, actionAttr) {
  return `<div class="chat-error" role="alert">
    <strong>${escapeHtml(title)}</strong>
    <p>${escapeHtml(detail || 'Check your connection and try again.')}</p>
    <button type="button" class="chat-pill accept" ${actionAttr}>${icon('retry')}<span>Try again</span></button>
  </div>`;
}

function threadsSkeletonHTML(count = 5) {
  return `<div class="chat-skel-list" aria-busy="true" aria-label="Loading conversations">
    ${Array.from({ length: count }, (_, i) => `
      <div class="chat-skel-row">
        <span class="chat-skel chat-skel-avatar"></span>
        <span class="chat-skel-lines">
          <span class="chat-skel chat-skel-line" style="width:${62 + (i % 3) * 10}%"></span>
          <span class="chat-skel chat-skel-line short" style="width:${42 + (i % 2) * 24}%"></span>
        </span>
      </div>`).join('')}
  </div>`;
}

function messagesSkeletonHTML() {
  const shapes = [
    { side: 'theirs', w: '56%' },
    { side: 'theirs', w: '38%' },
    { side: 'mine', w: '48%' },
    { side: 'theirs', w: '64%' },
    { side: 'mine', w: '34%' },
  ];
  return `<div class="chat-skel-log" aria-busy="true" aria-label="Loading messages">
    ${shapes.map((s) => `<div class="chat-skel-msg ${s.side}"><span class="chat-skel chat-skel-bubble" style="width:${s.w}"></span></div>`).join('')}
  </div>`;
}

// ----------------------------------------------------------------------------
// 5. SHARED ACCESSIBLE CONFIRMATION DIALOG (replaces window.confirm)
// ----------------------------------------------------------------------------
function openConfirmDialog({ title, message, confirmText = 'Confirm', danger = false, opener = null, onConfirm = null, busyText = 'Working...' }) {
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

// Accessible form dialog for group creation, renaming and adding members.
function openFormDialog({ title, intro = '', fields = [], confirmText = 'Save', opener = null, validate = null, onSubmit }) {
  return new Promise((resolve) => {
    const existing = document.querySelector('.chat-confirm-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'chat-confirm-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'chat-form-title');
    const fieldHTML = fields.map((f) => {
      if (f.type === 'checkboxes') {
        const options = f.options || [];
        return `<fieldset class="chat-form-field chat-form-members">
          <legend>${escapeHtml(f.label)}</legend>
          <div class="chat-form-member-list">
            ${options.length ? options.map((o) => `<label class="chat-form-member">
              <input type="checkbox" name="${escapeHtml(f.name)}" value="${escapeHtml(String(o.value))}" ${o.checked ? 'checked' : ''} />
              <span class="chat-avatar chat-form-avatar">${avatarSVG(o.avatar, Number(o.value) || 0, o.label)}</span>
              <span class="chat-form-member-name">${escapeHtml(o.label)}</span>
            </label>`).join('') : `<p class="chat-form-empty">${escapeHtml(f.emptyText || 'No one to add yet.')}</p>`}
          </div>
        </fieldset>`;
      }
      return `<label class="chat-form-field">
        <span>${escapeHtml(f.label)}</span>
        <input type="text" name="${escapeHtml(f.name)}" value="${escapeHtml(f.value || '')}" placeholder="${escapeHtml(f.placeholder || '')}" maxlength="${Number(f.maxLength) || 60}" autocomplete="off" />
      </label>`;
    }).join('');
    overlay.innerHTML = `<form class="chat-confirm-dialog chat-form-dialog" novalidate>
      <h4 id="chat-form-title">${escapeHtml(title)}</h4>
      ${intro ? `<p>${escapeHtml(intro)}</p>` : ''}
      ${fieldHTML}
      <p class="chat-form-error hidden" role="alert"></p>
      <div class="chat-confirm-actions">
        <button type="button" class="chat-pill" data-form-choice="cancel">Cancel</button>
        <button type="submit" class="chat-pill accept">${escapeHtml(confirmText)}</button>
      </div>
    </form>`;
    const form = overlay.querySelector('form');
    const errorEl = overlay.querySelector('.chat-form-error');
    const submitBtn = overlay.querySelector('button[type="submit"]');
    const cancelBtn = overlay.querySelector('[data-form-choice="cancel"]');
    let working = false;

    const focusables = () => Array.from(overlay.querySelectorAll('input:not([disabled]), button:not([disabled])'));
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
      if (e.target === overlay && !working) close(false);
    });
    cancelBtn.addEventListener('click', () => { if (!working) close(false); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (working) return;
      errorEl.classList.add('hidden');
      const values = {};
      for (const f of fields) {
        if (f.type === 'checkboxes') {
          values[f.name] = Array.from(form.querySelectorAll(`input[name="${f.name}"]:checked`)).map((el) => Number(el.value));
        } else {
          values[f.name] = String(form.querySelector(`input[name="${f.name}"]`)?.value || '').trim();
        }
      }
      const invalid = typeof validate === 'function' ? validate(values) : '';
      if (invalid) {
        errorEl.textContent = invalid;
        errorEl.classList.remove('hidden');
        form.querySelector('input[type="text"]')?.focus();
        return;
      }
      working = true;
      cancelBtn.disabled = true;
      const restore = setBusy(submitBtn, 'Working...');
      try {
        const res = await onSubmit(values);
        if (res === false) {
          working = false;
          cancelBtn.disabled = false;
          restore();
          return;
        }
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        if (opener && opener.isConnected) opener.focus({ preventScroll: true });
        resolve(true);
      } catch (err) {
        working = false;
        cancelBtn.disabled = false;
        restore();
        errorEl.textContent = err?.message || 'Something went wrong.';
        errorEl.classList.remove('hidden');
      }
    });

    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    const firstInput = overlay.querySelector('input[type="text"], input[type="checkbox"]');
    firstInput?.focus({ preventScroll: true });
  });
}

// ----------------------------------------------------------------------------
// 6. IN-MEMORY SESSION CACHE (never paints unverified sessionStorage lists)
// ----------------------------------------------------------------------------
const remembered = new Map();
const KEEP_CONVERSATIONS = 20;

const hintKey = (userId) => `cl_chat_has_${userId}`;
function readHint(userId) {
  try { return JSON.parse(localStorage.getItem(hintKey(userId))) || {}; } catch { return {}; }
}
function saveHint(userId, part) {
  try { localStorage.setItem(hintKey(userId), JSON.stringify({ ...readHint(userId), ...part })); } catch { /* blocked */ }
}

const partnerKey = (userId) => `cl_chat_partner_${userId}`;
function readLastPartners(userId) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(partnerKey(userId)));
    return saved && typeof saved === 'object' ? saved : {};
  } catch { return {}; }
}
function saveLastPartners(userId, map) {
  try { sessionStorage.setItem(partnerKey(userId), JSON.stringify(map)); } catch { /* blocked */ }
}

function memoryFor(userId) {
  if (!remembered.has(userId)) {
    remembered.set(userId, {
      threads: [],
      friends: [],
      incoming: [],
      outgoing: [],
      loaded: false,
      threadsLoaded: false,
      conversations: new Map(),
      lastPartner: readLastPartners(userId),
    });
  }
  return remembered.get(userId);
}

// ----------------------------------------------------------------------------
// 7. createChat()
// ----------------------------------------------------------------------------
export function createChat(root, user, opts = {}) {
  const memory = memoryFor(user.id);
  const layout = opts.compact ? 'popup' : 'page';

  const chat = {
    view: 'chats',
    threads: memory.threads,
    friends: memory.friends,
    incoming: memory.incoming,
    outgoing: memory.outgoing,
    results: [],
    filterQuery: '',
    loaded: memory.loaded,
    threadsLoaded: memory.threadsLoaded,
    had: readHint(user.id),
    loadingThreads: !memory.threadsLoaded,
    loadingFriends: !memory.loaded,
    loadingRequests: !memory.loaded,
    loadingMessages: false,
    // Full page on desktop: while the chat list loads, the conversation pane shows the loading skeleton.
    startingUp: layout === 'page' && window.innerWidth > 820 && !memory.threads.length,
    threadsError: '',
    messagesError: '',
    partner: null,
    messages: [],
    lastId: 0,
    seenUpto: 0,
    seenShown: 0,
    sig: '',
    record: null,
    files: [],
    replyTo: null,
    drafts: {},
    pending: [],
    sendQueue: Promise.resolve(),
    activeId: null,
    pickerId: null,
    customizingReactions: false,
    headMenu: false,
    convoSearchOpen: false,
    convoSearchQuery: '',
    convoMatches: [],
    convoMatchIndex: 0,
    unreadBelow: 0,
    editingId: null,
    editSaving: false,
    stick: true,
    lastScrollTop: 0,
    timer: null,
  };

  const $ = (selector) => root.querySelector(selector);
  let frame = null;
  let closed = false;
  let paused = false;
  // Messages whose reaction is mid-flight: background polls must not overwrite the instant update.
  const reactLocks = new Map();
  let msgSeq = 0;
  let msgAbort = null;
  let searchSeq = 0;
  let searchTimer = null;
  let pendingSeq = 0;
  let dragDepth = 0;
  let restoringScroll = false; // true while the log is being put back after the page was away
  let autoOpenedId = null; // set while the open conversation was chosen automatically (the latest one)

  const isMounted = () => !closed && root.isConnected && frame !== null && $('#chat-root') === frame;
  const isActiveNow = () => !closed && !paused && root.isConnected && (!opts.isActive || opts.isActive());
  const notify = opts.notify || ((message) => console.error(message));
  const nameOf = (m) => {
    if (!m) return 'Friend';
    if (m.from_id === user.id) return 'You';
    if (chat.partner && isGroupPerson(chat.partner)) return m.sender_name || 'Member';
    if (chat.partner && isSelfPerson(chat.partner)) return 'You';
    return chat.partner ? nickOf(chat.partner) : 'Friend';
  };
  const online = (person) => Number(person.online) === 1;

  // Nicknames and pins are saved in this browser only, per account.
  const PREFS_KEY = `cl_chat_prefs_${user.id}`;
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { /* start empty */ }
  const nickOf = (p) => prefs[p.id]?.nick || p.full_name;
  const isPinned = (p) => Boolean(prefs[p.id]?.pin);
  function savePref(id, patch) {
    prefs[id] = { ...prefs[id], ...patch };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage blocked */ }
    renderThreads();
    renderHead();
  }
  const recordLabel = (raw) => {
    const rec = parseJson(raw);
    if (!rec) return 'Shared a record';
    if (rec.kind === 'gif') return 'Sent a GIF';
    if (rec.kind === 'achievement') {
      const ach = getAchievement(rec.id);
      return ach ? `Shared achievement: ${ach.name}` : 'Shared an achievement';
    }
    return 'Shared a record';
  };
  const preview = (m) => {
    if (!m) return '';
    if (m.deleted) return 'Message removed';
    if (m.body) return m.body.slice(0, 60);
    const files = filesOf(m);
    if (files.length) return (files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name).slice(0, 60);
    if (m.file) return m.file.name.slice(0, 60);
    return recordLabel(m.attachment).slice(0, 60);
  };

  function revokePendingPreview(fileOrList) {
    const list = Array.isArray(fileOrList) ? fileOrList : (fileOrList ? [fileOrList] : []);
    for (const fileObj of list) {
      if (fileObj && fileObj.previewUrl && fileObj.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(fileObj.previewUrl);
      }
    }
  }

  function updateComposerState() {
    if (!isMounted()) return;
    const input = $('#chat-input');
    const sendBtn = $('#chat-send');
    const counter = $('#chat-char-count');
    if (!input || !sendBtn) return;

    const len = input.value.length;
    const hasContent = Boolean(input.value.trim() || chat.record || chat.files.length);
    sendBtn.disabled = !chat.partner || !hasContent;

    if (counter) {
      const show = len >= 800;
      counter.classList.toggle('hidden', !show);
      counter.classList.toggle('warn', len >= 950);
      counter.textContent = show ? `${len}/${MAX_MESSAGE_CHARS}` : '';
    }
  }

  function autoGrow() {
    const box = $('#chat-input');
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
    updateComposerState();
  }

  function closePanels() {
    if (!isMounted()) return;
    closeEmojiPicker();
    closeGifPicker();
    $('#chat-picker')?.classList.add('hidden');
    root.querySelectorAll('.chat-tool.on').forEach((button) => button.classList.remove('on'));
  }

  function setHeadMenuOpen(open) {
    chat.headMenu = Boolean(open);
    const btn = $('#chat-more');
    const menu = root.querySelector('.chat-head-more .chat-menu');
    if (btn) btn.setAttribute('aria-expanded', String(chat.headMenu));
    if (menu) menu.classList.toggle('hidden', !chat.headMenu);
  }

  function setActiveMessage(id) {
    chat.activeId = id;
    root.querySelectorAll('#chat-log .msg.active').forEach((el) => {
      if (Number(el.dataset.id) !== id) el.classList.remove('active');
    });
    if (id != null) {
      root.querySelector(`#chat-log .msg[data-id="${id}"]`)?.classList.add('active');
    }
  }

  function reactionPickerInnerHTML() {
    const slots = readQuickReactions();
    if (chat.customizingReactions) {
      return `
        <span class="msg-picker-hint">Pick a slot:</span>
        ${slots.map((e, i) => `
          <button type="button" class="is-slot-edit" data-act="edit-react-slot" data-slot="${i}" title="Change slot ${i + 1}" aria-label="Change reaction slot ${i + 1} (${escapeHtml(e)})">${escapeHtml(e)}</button>
        `).join('')}
        <button type="button" class="msg-picker-util" data-act="reset-react-slots" title="Reset defaults" aria-label="Reset default reactions">↺</button>
        <button type="button" class="msg-picker-util is-done" data-act="toggle-react-customize" title="Done customizing" aria-label="Done customizing">✓</button>
      `;
    }
    return `
      ${slots.map((e) => `
        <button type="button" data-act="pick" data-emoji="${escapeHtml(e)}" aria-label="React with ${escapeHtml(e)}">${escapeHtml(e)}</button>
      `).join('')}
      <span class="msg-picker-sep" aria-hidden="true"></span>
      <button type="button" class="msg-picker-util" data-act="react-more" title="More reactions" aria-label="Choose any emoji reaction">+</button>
      <button type="button" class="msg-picker-util" data-act="toggle-react-customize" title="Customize quick reactions" aria-label="Customize quick reactions">✎</button>
    `;
  }

  function setReactionPicker(id) {
    chat.pickerId = id;
    if (id == null) chat.customizingReactions = false;
    root.querySelectorAll('#chat-log .msg-picker').forEach((el) => el.remove());
    root.querySelectorAll('#chat-log .msg.has-picker').forEach((el) => el.classList.remove('has-picker'));
    if (id == null) return;
    const row = root.querySelector(`#chat-log .msg[data-id="${id}"]`);
    const stack = row?.querySelector('.msg-stack');
    if (!row || !stack) return;
    row.classList.add('has-picker');
    const pickerEl = document.createElement('div');
    pickerEl.className = `msg-picker${chat.customizingReactions ? ' is-customizing' : ''}`;
    pickerEl.setAttribute('role', 'group');
    pickerEl.setAttribute('aria-label', chat.customizingReactions ? 'Customize quick reactions' : 'Add reaction');
    pickerEl.innerHTML = reactionPickerInnerHTML();
    const line = stack.querySelector('.msg-line');
    if (line && line.nextSibling) stack.insertBefore(pickerEl, line.nextSibling);
    else stack.appendChild(pickerEl);
  }

  function updateJumpPill() {
    if (!isMounted()) return;
    const pill = $('#chat-jump-latest');
    const log = $('#chat-log');
    if (!pill || !log) return;
    const distanceFromBottom = log.scrollHeight - log.scrollTop - log.clientHeight;
    const show = Boolean(chat.partner) && distanceFromBottom > 140;
    pill.classList.toggle('hidden', !show);
    if (!show) {
      chat.unreadBelow = 0;
    } else {
      const label = chat.unreadBelow > 0
        ? `${chat.unreadBelow} new message${chat.unreadBelow === 1 ? '' : 's'}`
        : 'Jump to latest';
      pill.querySelector('span').textContent = label;
    }
  }

  function scrollToMessage(id) {
    const target = root.querySelector(`#chat-log .msg[data-id="${id}"]`);
    if (!target) return false;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.remove('is-highlighted');
    void target.offsetWidth;
    target.classList.add('is-highlighted');
    setTimeout(() => target.classList.remove('is-highlighted'), 1600);
    return true;
  }

  // ---- Rendering -----------------------------------------------------------
  function renderFrame() {
    root.innerHTML = `
      <div id="chat-root" class="chat-shell${opts.compact ? ' is-popup' : ''}">

        <aside class="chat-rail">
          <div class="chat-rail-head">
            <div class="chat-rail-top">
              <h3 class="chat-rail-title" title="${CHAT_VERSION}">Messages</h3>
              <button type="button" id="chat-new-group" class="chat-icon-btn" title="New group" aria-label="New group">${icon('usersPlus')}</button>
            </div>
            <div class="chat-search">
              ${icon('search')}
              <input id="chat-search" type="text" autocomplete="off" placeholder="Filter or find people by name or email" aria-label="Filter conversations or find people" />
              <div id="chat-results" class="chat-results hidden"></div>
            </div>
            <nav class="chat-tabs" role="tablist" aria-label="Chat sections">
              <button type="button" role="tab" id="chat-tab-chats" data-view="chats" aria-selected="true" class="on">Chats <span id="chat-unread-count" class="chat-count"></span></button>
              <button type="button" role="tab" id="chat-tab-friends" data-view="friends" aria-selected="false">Friends</button>
              <button type="button" role="tab" id="chat-tab-requests" data-view="requests" aria-selected="false">Requests <span id="chat-request-count" class="chat-count"></span></button>
            </nav>
          </div>
          <div id="chat-threads" class="chat-list" role="tabpanel" aria-labelledby="chat-tab-chats"></div>
        </aside>

        <section class="chat-conversation">
          <header id="chat-head" class="chat-head"></header>
          <div id="chat-convo-search" class="chat-convo-search hidden">
            ${icon('search')}
            <input id="chat-convo-search-input" type="text" autocomplete="off" placeholder="Search in this conversation…" aria-label="Search messages in this conversation" />
            <span id="chat-convo-search-count" class="chat-convo-search-count"></span>
            <button type="button" id="chat-convo-prev" class="chat-icon-btn" title="Previous match" aria-label="Previous match">${icon('up')}</button>
            <button type="button" id="chat-convo-next" class="chat-icon-btn" title="Next match" aria-label="Next match">${icon('down')}</button>
            <button type="button" id="chat-convo-close" class="chat-icon-btn" title="Close search" aria-label="Close message search">${icon('close')}</button>
          </div>

          <div class="chat-log-wrap">
            <div id="chat-log" class="chat-log" role="log" aria-live="polite"></div>
            <button type="button" id="chat-jump-latest" class="chat-jump-latest hidden" aria-label="Jump to latest messages">
              ${icon('down')}<span>Jump to latest</span>
            </button>
          </div>

          <div id="chat-drop-overlay" class="chat-drop-overlay hidden" aria-hidden="true">
            <div class="chat-drop-box">
              ${icon('clip')}
              <strong>Drop files to attach</strong>
              <small>Up to ${MAX_FILES} files · images compressed automatically · PDF, TXT, DOCX, XLSX up to 1 MB</small>
            </div>
          </div>

          <div class="chat-composer">
            <div id="chat-picker" class="chat-popover chat-picker hidden"></div>
            <div id="chat-reply-bar" class="chat-context hidden"></div>
            <div id="chat-attach-bar" class="chat-context hidden"></div>
            <div class="chat-composer-box">
              <div class="chat-tools">
                <button type="button" id="chat-attach-btn" class="chat-tool" title="Attach a payslip or expense" aria-label="Attach a payslip or expense">${icon('receipt')}</button>
                <button type="button" id="chat-file-btn" class="chat-tool" title="Attach a file or image" aria-label="Attach a file">${icon('clip')}</button>
                <button type="button" id="chat-emoji-btn" class="chat-tool" title="Emoji" aria-label="Emoji">${icon('smile')}</button>
                <button type="button" id="chat-gif-btn" class="chat-tool chat-tool-gif" title="Send a GIF" aria-label="Send a GIF">GIF</button>
                <input type="file" id="chat-file" class="hidden" multiple accept="${Object.keys(FILE_TYPES).map((ext) => `.${ext}`).join(',')}" />
              </div>
              <textarea id="chat-input" class="chat-input" rows="1" maxlength="${MAX_MESSAGE_CHARS}" placeholder="Write a message" aria-label="Message"></textarea>
              <span id="chat-char-count" class="chat-char-count hidden" aria-live="polite"></span>
              <button type="button" id="chat-send" class="chat-send" title="Send" aria-label="Send message" disabled>${icon('send')}</button>
            </div>
          </div>
        </section>

      </div>`;
    frame = $('#chat-root');
    renderNavigation();
    renderThreads();
    renderHead();
    renderMessages();
    updateComposerState();
  }

  function renderNavigation() {
    if (!isMounted()) return;
    root.querySelectorAll('[data-view]').forEach((button) => {
      const selected = button.dataset.view === chat.view;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    const list = $('#chat-threads');
    if (list) list.setAttribute('aria-labelledby', `chat-tab-${chat.view}`);
    renderTabBubbles();
  }

  function renderTabBubbles() {
    if (!isMounted()) return;
    const unread = chat.threads.reduce((sum, thread) => sum + (Number(thread.unread) || 0), 0);
    const unreadEl = $('#chat-unread-count');
    const reqEl = $('#chat-request-count');
    if (unreadEl) unreadEl.textContent = unread ? (unread > 99 ? '99+' : String(unread)) : '';
    if (reqEl) reqEl.textContent = chat.incoming.length ? String(chat.incoming.length) : '';
  }

  // ---- In-place DOM updates -------------------------------------------------
  // Replacing innerHTML destroys the row under the pointer, which makes its
  // highlight flicker and can swallow a click. These helpers change only what
  // is different and keep every other element where it is.
  const rowKey = (node) => {
    if (node.nodeType !== 1) return '';
    const id = node.dataset.id || node.dataset.person || node.dataset.openPerson;
    return id ? `${node.nodeName}:${id}` : '';
  };

  function patchNode(current, wanted) {
    if (current.isEqualNode(wanted)) return;
    if (current.nodeType !== 1) {
      current.nodeValue = wanted.nodeValue;
      return;
    }
    for (const { name } of [...current.attributes]) {
      if (!wanted.hasAttribute(name)) current.removeAttribute(name);
    }
    for (const { name, value } of [...wanted.attributes]) {
      if (current.getAttribute(name) !== value) current.setAttribute(name, value);
    }
    patchChildren(current, wanted);
  }

  function patchChildren(current, wanted) {
    const keyed = new Map();
    for (const node of current.childNodes) {
      const key = rowKey(node);
      if (key) keyed.set(key, node);
    }
    let cursor = current.firstChild;
    for (const next of [...wanted.childNodes]) {
      const key = rowKey(next);
      let match = null;
      if (key) {
        match = keyed.get(key) || null;
        keyed.delete(key);
      } else if (cursor && !rowKey(cursor) && cursor.nodeName === next.nodeName) {
        match = cursor;
      }
      if (!match) {
        current.insertBefore(next, cursor);
        continue;
      }
      if (match === cursor) cursor = cursor.nextSibling;
      else current.insertBefore(match, cursor);
      patchNode(match, next);
    }
    while (cursor) {
      const following = cursor.nextSibling;
      cursor.remove();
      cursor = following;
    }
  }

  function patchHTML(box, html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    patchChildren(box, template.content);
  }

  function renderThreads() {
    if (!isMounted()) return;
    const box = $('#chat-threads');
    if (chat.view === 'friends') patchHTML(box, friendsListHTML());
    else if (chat.view === 'requests') patchHTML(box, requestsListHTML());
    else patchHTML(box, threadsListHTML());
  }

  function threadPreviewText(t) {
    if (t.deleted) return 'Message removed';
    if (t.body) return t.body;
    if (t.file_name) return 'Sent a file';
    return recordLabel(t.attachment);
  }

  function threadPrefix(t) {
    if (t.is_self || t.is_group) return '';
    return t.from_id === user.id ? 'You: ' : '';
  }

  function threadsListHTML() {
    if (!chat.threads.length && chat.loadingThreads) return threadsSkeletonHTML(5);
    if (!chat.threads.length && chat.threadsError) {
      return errorCardHTML('Could not load conversations', chat.threadsError, 'data-retry-threads="1"');
    }
    if (!chat.threads.length) return emptyHTML('No conversations yet', 'Add a friend, then say hello.');

    const q = chat.filterQuery.trim().toLowerCase();
    const list = q
      ? chat.threads.filter((t) => String(nickOf(t) || '').toLowerCase().includes(q) || String(t.full_name || '').toLowerCase().includes(q) || String(t.body || '').toLowerCase().includes(q))
      : chat.threads;
    if (!list.length) return emptyHTML('No matching chats', 'Check the search dropdown above to find new people.');

    const shown = q ? list : list.filter((t) => !isArchived(t));
    if (!shown.length) return emptyHTML('All chats archived', 'Type a name in the search box to find them.');
    return [...shown].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a))).map((t) => {
      const hasHistory = Boolean(t.created_at && (t.body || t.file_name || t.attachment || t.deleted));
      const text = threadPreviewText(t);
      const isActive = chat.partner && chat.partner.id === t.id;
      const time = hasHistory ? `<time>${listTime(t.created_at)}</time>` : '';
      const previewLine = t.is_group && !hasHistory ? `${Number(t.member_count) || 0} members · No messages yet` : `${threadPrefix(t)}${escapeHtml(text.slice(0, 60))}`;
      return `<button type="button" class="chat-thread${isActive ? ' active' : ''}${t.unread ? ' unread' : ''}${t.is_group ? ' is-group' : ''}" data-id="${t.id}"${isActive ? ' aria-current="true"' : ''}>
        ${personAvatarHTML(t, user)}
        <span class="chat-thread-text">
          <span class="chat-thread-top"><strong>${isPinned(t) ? '📌 ' : ''}${isMuted(t) ? '🔕 ' : ''}${escapeHtml(nickOf(t))}${t.is_group ? `<span class="chat-thread-members"> · ${Number(t.member_count) || 0}</span>` : ''}</strong>${time}</span>
          <span class="chat-thread-bottom"><small>${t.is_group && !hasHistory ? previewLine : `${threadPrefix(t)}${escapeHtml(text.slice(0, 60))}`}</small>${t.unread ? `<b class="chat-badge">${t.unread > 99 ? '99+' : t.unread}</b>` : ''}</span>
        </span>
      </button>`;
    }).join('');
  }

  function friendsListHTML() {
    if (!chat.friends.length && chat.loadingFriends) return threadsSkeletonHTML(4);
    if (!chat.friends.length && chat.threadsError) {
      return errorCardHTML('Could not load friends', chat.threadsError, 'data-retry-threads="1"');
    }
    if (!chat.friends.length) return emptyHTML('No friends yet', 'Search for someone above and send a friend request.');

    const q = chat.filterQuery.trim().toLowerCase();
    const list = q
      ? chat.friends.filter((person) => String(person.full_name || '').toLowerCase().includes(q))
      : chat.friends;
    if (!list.length) return emptyHTML('No matching friends', 'Use the search dropdown to find new people.');

    return list.map((person) => `<div class="chat-person">
      ${avatarHTML(person)}
      <button type="button" class="chat-person-main" data-person="${person.id}"><strong>${escapeHtml(person.full_name)}</strong><small>${online(person) ? 'Online' : 'Offline'}</small></button>
      <button type="button" class="chat-icon-btn danger" data-remove-friend="${person.id}" title="Remove friend" aria-label="Remove ${escapeHtml(person.full_name)} as a friend">${icon('close')}</button>
    </div>`).join('');
  }

  function requestsListHTML() {
    if (!chat.incoming.length && !chat.outgoing.length && chat.loadingRequests) return threadsSkeletonHTML(3);
    if (!chat.incoming.length && !chat.outgoing.length && chat.threadsError) {
      return errorCardHTML('Could not load requests', chat.threadsError, 'data-retry-threads="1"');
    }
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
    const input = $('#chat-input');
    if (!partner) {
      head.innerHTML = '';
      $('#chat-convo-search')?.classList.add('hidden');
      chat.convoSearchOpen = false;
      if (input) {
        input.placeholder = 'Write a message';
        input.setAttribute('aria-label', 'Message');
      }
      updateComposerState();
      return;
    }

    const group = isGroupPerson(partner);
    const self = isSelfPerson(partner);
    const avatar = personAvatarHTML(partner, user);
    let title = escapeHtml(partner.full_name);
    let sub = '';
    let menuInner = '';
    if (self) {
      sub = '<span class="chat-dot online"></span>Online';
    } else if (group) {
      const members = Array.isArray(partner.members) ? partner.members : [];
      const onlineCount = members.filter((m) => online(m) && Number(m.id) !== Number(user.id)).length;
      const count = Number(partner.member_count) || members.length;
      const names = members.map((m) => `${m.full_name}${Number(m.id) === Number(user.id) ? ' (you)' : ''}`).join(', ');
      sub = `<span class="chat-dot group"></span>${count} ${count === 1 ? 'member' : 'members'}${onlineCount ? ` · ${onlineCount} online` : ''}`;
      menuInner = `
        <button type="button" role="menuitem" data-group-add>Add members</button>
        <button type="button" role="menuitem" data-group-rename>Rename group</button>
        <button type="button" role="menuitem" class="danger" data-group-leave>Leave group</button>`;
      if (names) title = `${escapeHtml(partner.full_name)} — ${escapeHtml(names)}`;
    } else {
      sub = `<span class="chat-dot ${online(partner) ? 'online' : 'offline'}"></span>${online(partner) ? 'Online' : 'Offline'}`;
      menuInner = `<button type="button" role="menuitem" class="danger" data-remove-friend="${partner.id}">Remove friend</button>`;
    }
    if (input) {
      input.placeholder = group ? `Message ${partner.full_name}` : 'Write a message';
      input.setAttribute('aria-label', 'Message');
    }

    patchHTML(head, `
      <button type="button" id="chat-back" class="chat-back" aria-label="Back to conversations" title="Back">${icon('back')}</button>
      ${avatar}
      <div class="chat-head-text"${group ? ` title="${title}"` : ''}>
        <strong>${escapeHtml(nickOf(partner))}</strong>
        <small>${sub}</small>
      </div>
      <div class="chat-head-actions">
        <button type="button" id="chat-convo-search-btn" class="chat-icon-btn${chat.convoSearchOpen ? ' on' : ''}" title="Search in conversation" aria-label="Search in conversation" aria-expanded="${chat.convoSearchOpen}">${icon('search')}</button>
        <div class="chat-head-more">
          <button type="button" id="chat-more" class="chat-icon-btn" aria-label="More options" aria-haspopup="menu" aria-expanded="${chat.headMenu}">${icon('more')}</button>
          <div class="chat-menu${chat.headMenu ? '' : ' hidden'}" role="menu">
            <button type="button" role="menuitem" data-chat-opt="pin">${isPinned(partner) ? 'Unpin chat' : 'Pin chat'}</button>
            <button type="button" role="menuitem" data-chat-opt="nick">Set nickname</button>
            <button type="button" role="menuitem" data-chat-opt="media">Shared media, files &amp; links</button>
            <button type="button" role="menuitem" data-chat-opt="search">Search in conversation</button>
            ${group ? '<button type="button" role="menuitem" data-chat-opt="members">See chat members</button>' : '<button type="button" role="menuitem" data-chat-opt="profile">View profile</button>'}
            ${group || self ? '' : `<button type="button" role="menuitem" data-chat-opt="newgroup">Create group with ${escapeHtml(nickOf(partner))}</button>
            <button type="button" role="menuitem" data-chat-opt="addto">Add to group</button>`}
            <button type="button" role="menuitem" data-chat-opt="theme">Change theme</button>
            <button type="button" role="menuitem" data-chat-opt="mute">${isMuted(partner) ? 'Unmute notifications' : 'Mute notifications'}</button>
            <button type="button" role="menuitem" data-chat-opt="archive">${prefs[partner.id]?.archived ? 'Unarchive chat' : 'Archive chat'}</button>
            ${menuInner}</div>
        </div>
      </div>`);
    applyTheme();
    updateComposerState();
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
    const partnerGroup = isGroupPerson(chat.partner);
    const partnerSelf = isSelfPerson(chat.partner);
    const seen = mine && !partnerGroup && !partnerSelf && m.id === chat.seenShown ? ' · Seen' : '';
    const editedTag = !m.deleted && m.edited_at
      ? `<span class="msg-edited" title="${escapeHtml(`Edited ${fullTimestamp(m.edited_at)}`)}">(edited)</span>`
      : '';
    const meta = (last || editedTag)
      ? `<span class="msg-meta">${last ? `${clock(m.created_at)}${seen}` : ''}${editedTag}</span>`
      : '';
    const tooltip = escapeHtml(fullTimestamp(m.created_at));
    const hasPicker = chat.pickerId === m.id;
    const isEditing = mine && !m.deleted && chat.editingId === m.id;
    const canEdit = mine && !m.deleted && Boolean(m.body);
    const rowClass = `msg ${mine ? 'mine' : 'theirs'}${first ? ' first' : ''}${last ? ' last' : ''}${chat.activeId === m.id ? ' active' : ''}${hasPicker ? ' has-picker' : ''}${isEditing ? ' is-editing-row' : ''}`;

    if (m.deleted) {
      return `<div class="${rowClass}" data-id="${m.id}"><div class="msg-stack">
        <div class="msg-bubble removed" title="${tooltip}">${icon('trash')}Message removed</div>${meta}</div></div>`;
    }

    const quoted = m.reply_to ? chat.messages.find((x) => x.id === m.reply_to) : null;
    const quote = m.reply_to
      ? `<button type="button" class="msg-quote" data-jump-id="${m.reply_to}" title="Jump to original message"><b>${quoted ? escapeHtml(nameOf(quoted)) : 'Earlier message'}</b><span>${quoted ? escapeHtml(preview(quoted)) : ''}</span></button>`
      : '';

    const record = parseJson(m.attachment);
    const filesList = filesOf(m);
    const bare = !isEditing && !m.body && !quote && (record || filesList.length);
    const senderTag = !mine && first && partnerGroup
      ? `<span class="msg-sender">${escapeHtml(m.sender_name || 'Member')}</span>`
      : '';

    const groups = {};
    (m.reactions || []).forEach((r) => { (groups[r.emoji] = groups[r.emoji] || []).push(r.user_id); });
    const chips = Object.entries(groups).map(([emoji, ids]) =>
      `<button type="button" class="chat-chip${ids.includes(user.id) ? ' mine' : ''}" data-act="pick" data-emoji="${escapeHtml(emoji)}" aria-label="React with ${escapeHtml(emoji)}">${escapeHtml(emoji)} ${ids.length}</button>`).join('');

    const toolbar = isEditing ? '' : `<div class="msg-tools">
      <button type="button" data-act="react" title="React" aria-label="React">${icon('smile')}</button>
      <button type="button" data-act="reply" title="Reply" aria-label="Reply">${icon('reply')}</button>
      ${canEdit ? `<button type="button" data-act="edit" title="Edit message" aria-label="Edit message">${icon('edit')}</button>` : ''}
      ${m.body ? `<button type="button" data-act="copy" title="Copy text" aria-label="Copy message">${icon('copy')}</button>` : ''}
      ${mine ? `<button type="button" data-act="unsend" title="Unsend" aria-label="Unsend">${icon('trash')}</button>` : ''}
    </div>`;

    const picker = hasPicker && !isEditing
      ? `<div class="msg-picker${chat.customizingReactions ? ' is-customizing' : ''}" role="group" aria-label="Add reaction">${reactionPickerInnerHTML()}</div>`
      : '';

    const bodyContent = isEditing
      ? `<div class="msg-edit-box">
          <textarea class="msg-edit-input" data-edit-input="${m.id}" rows="1" maxlength="${MAX_MESSAGE_CHARS}" aria-label="Edit message" ${chat.editSaving ? 'disabled' : ''}>${escapeHtml(m.body || '')}</textarea>
          <div class="msg-edit-footer">
            <span class="msg-edit-hint">Enter to save · Esc to cancel</span>
            <div class="msg-edit-actions">
              <button type="button" class="msg-edit-btn cancel" data-act="edit-cancel" ${chat.editSaving ? 'disabled' : ''}>Cancel</button>
              <button type="button" class="msg-edit-btn save" data-act="edit-save" ${chat.editSaving ? 'disabled' : ''}>${chat.editSaving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>`
      : (m.body ? `<p class="msg-text">${linkifyText(m.body)}</p>` : '');

    return `<div class="${rowClass}" data-id="${m.id}"><div class="msg-stack">
      ${senderTag}
      <div class="msg-line">
        <div class="msg-bubble${bare ? ' bare' : ''}${isEditing ? ' is-editing' : ''}" title="${tooltip}">
          ${quote}
          ${bodyContent}
          ${recordCardHTML(record)}${mediaHTML(filesList)}
        </div>
        ${toolbar}
      </div>
      ${picker}
      ${chips ? `<div class="msg-chips">${chips}</div>` : ''}
      ${meta}
    </div></div>`;
  }

  function isPendingSaved(p) {
    if (p.failed) return false;
    if (p.id) return chat.messages.some((m) => m.id === p.id);
    return chat.messages.some((m) => {
      if (m.id <= p.afterId || m.from_id !== user.id) return false;
      if ((m.body || '') !== (p.body || '')) return false;
      if (p.files && p.files.length) {
        const mf = filesOf(m);
        return mf.length === p.files.length && Boolean(mf[0] && mf[0].name === p.files[0].name);
      }
      if (p.record) {
        const rec = parseJson(m.attachment);
        return Boolean(rec && rec.kind === p.record.kind && rec.title === p.record.title && Number(rec.amount) === Number(p.record.amount));
      }
      return Boolean(p.body);
    });
  }

  function pendingHere() {
    if (!chat.partner) return [];
    return chat.pending.filter((p) => p.to_id === chat.partner.id && !isPendingSaved(p));
  }

  function pendingFilesHTML(list) {
    if (!list || !list.length) return '';
    const isImg = (f) => f.previewUrl && String(f.type || '').startsWith('image/');
    if (list.length === 1) {
      const f = list[0];
      // An image that is still sending shows as the image itself, like it will once delivered.
      if (isImg(f)) return `<span class="chat-img-wrap"><img class="chat-img" src="${escapeHtml(f.previewUrl)}" alt="${escapeHtml(f.name)}" /></span>`;
      return `<div class="chat-file">${fileInnerHTML(f)}</div>`;
    }
    const images = list.filter(isImg);
    const docs = list.filter((f) => !isImg(f));
    const grid = images.length
      ? `<div class="chat-gallery n${Math.min(images.length, 4)}">${images.map((f) => `<span class="chat-img-wrap"><img class="chat-img" src="${escapeHtml(f.previewUrl)}" alt="${escapeHtml(f.name)}" /></span>`).join('')}</div>`
      : '';
    return grid + docs.map((f) => `<div class="chat-file">${fileInnerHTML(f)}</div>`).join('');
  }

  function pendingHTML(p) {
    const quote = p.replyTo
      ? `<div class="msg-quote"><b>${escapeHtml(nameOf(p.replyTo))}</b><span>${escapeHtml(preview(p.replyTo))}</span></div>` : '';
    const record = p.record ? recordCardHTML(p.record) : '';
    const pendingList = Array.isArray(p.files) ? p.files : (p.file ? [p.file] : []);
    const file = pendingFilesHTML(pendingList);
    const bare = !p.body && !quote && (p.record || pendingList.length);

    if (p.failed) {
      return `<div class="msg mine first last pending failed" data-pending-key="${p.key}"><div class="msg-stack">
        <div class="msg-line"><div class="msg-bubble${bare ? ' bare' : ''}">${quote}${p.body ? `<p class="msg-text">${linkifyText(p.body)}</p>` : ''}${record}${file}</div></div>
        <div class="msg-failed-actions">
          <span>Failed to send</span>
          <button type="button" data-retry-pending="${p.key}">Retry</button>
          <button type="button" class="danger" data-drop-pending="${p.key}">Remove</button>
        </div>
      </div></div>`;
    }

    return `<div class="msg mine first last pending" data-pending-key="${p.key}"><div class="msg-stack">
      <div class="msg-line"><div class="msg-bubble${bare ? ' bare' : ''}">${quote}${p.body ? `<p class="msg-text">${linkifyText(p.body)}</p>` : ''}${record}${file}</div></div>
      <span class="msg-meta">${p.sent ? clock(new Date().toISOString()) : 'Sending…'}</span>
    </div></div>`;
  }

  function renderMessages() {
    if (!isMounted()) return;
    const log = $('#chat-log');
    if (!chat.partner) {
      log.innerHTML = chat.startingUp
        ? messagesSkeletonHTML()
        : emptyHTML('Select a conversation', 'Pick someone from the list, start a group, or jot a note to yourself.');
      updateJumpPill();
      return;
    }
    const waiting = pendingHere();
    if (!chat.messages.length && !waiting.length && chat.loadingMessages) {
      log.innerHTML = messagesSkeletonHTML();
      updateJumpPill();
      return;
    }
    if (!chat.messages.length && !waiting.length && chat.messagesError) {
      log.innerHTML = errorCardHTML('Could not load messages', chat.messagesError, 'data-retry-messages="1"');
      updateJumpPill();
      return;
    }
    if (!chat.messages.length && !waiting.length) {
      const empty = isSelfPerson(chat.partner)
        ? emptyHTML('No messages yet', 'Say hello.')
        : isGroupPerson(chat.partner)
          ? emptyHTML(`Say hello to ${chat.partner.full_name}`, 'Send a message or share a payslip, expense or achievement.')
          : emptyHTML(`Say hello to ${chat.partner.full_name}`, 'Send a message, or share a payslip or expense.');
      log.innerHTML = empty;
      updateJumpPill();
      return;
    }

    const nearBottom = chat.stick || (log.scrollHeight - log.scrollTop - log.clientHeight < 90);
    chat.seenShown = Math.max(0, ...chat.messages.filter((x) => x.from_id === user.id && !x.deleted && x.id <= chat.seenUpto).map((x) => x.id));

    let lastDay = '';
    log.innerHTML = chat.messages.map((m, index) => {
      const day = localDay(m.created_at);
      const divider = day !== lastDay ? `<div class="chat-day">${escapeHtml(dayLabel(day))}</div>` : '';
      lastDay = day;
      return divider + messageHTML(m, index);
    }).join('') + waiting.map(pendingHTML).join('');

    if (nearBottom) {
      log.scrollTop = log.scrollHeight;
      chat.stick = true;
      chat.unreadBelow = 0;
    }
    updateJumpPill();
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
    } else if (chat.files.length) {
      pending = `<div class="chat-attach-files">${chat.files.map((f, i) => {
        const ext = (f.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
        const thumb = f.previewUrl
          ? `<img class="chat-pending-thumb" src="${escapeHtml(f.previewUrl)}" alt="" />`
          : `<span class="chat-file-icon">${escapeHtml(ext)}</span>`;
        return `<div class="chat-attach-item">${thumb}<span class="chat-file-text"><strong>${escapeHtml(f.name)}</strong><small>${niceSize(f.size)}${f.compressed ? ' · Compressed' : ''}</small></span><button type="button" class="chat-attach-x" data-remove-file="${i}" aria-label="Remove ${escapeHtml(f.name)}" title="Remove">${icon('close')}</button></div>`;
      }).join('')}</div>`;
    }
    attach.classList.toggle('hidden', !pending);
    attach.classList.toggle('is-files', !chat.record && chat.files.length > 0);
    attach.innerHTML = pending
      ? `${pending}<button type="button" id="chat-attach-clear" class="chat-icon-btn" aria-label="Remove all attachments" title="Remove all">${icon('close')}</button>` : '';
    updateComposerState();
  }

  function autoGrowEditInput(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(Math.max(ta.scrollHeight, 44), 180)}px`;
  }

  function startEdit(id) {
    const msg = chat.messages.find((x) => x.id === id);
    if (!msg || msg.from_id !== user.id || msg.deleted || !msg.body) return;
    closePanels();
    setReactionPicker(null);
    chat.editingId = id;
    chat.editSaving = false;
    chat.activeId = null;
    renderMessages();
    const ta = root.querySelector(`[data-edit-input="${id}"]`);
    if (ta) {
      autoGrowEditInput(ta);
      ta.focus();
      const end = ta.value.length;
      try { ta.setSelectionRange(end, end); } catch { /* ignore */ }
      ta.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function cancelEdit({ focusComposer = false } = {}) {
    if (chat.editingId == null) return;
    chat.editingId = null;
    chat.editSaving = false;
    renderMessages();
    if (focusComposer) $('#chat-input')?.focus();
  }

  async function saveEdit(id) {
    if (chat.editSaving) return;
    const msg = chat.messages.find((x) => x.id === id);
    if (!msg || msg.from_id !== user.id || msg.deleted) {
      cancelEdit();
      return;
    }
    const ta = root.querySelector(`[data-edit-input="${id}"]`);
    if (!ta) {
      cancelEdit();
      return;
    }
    const nextText = ta.value.trim();
    if (!nextText) {
      ta.classList.remove('is-invalid');
      void ta.offsetWidth;
      ta.classList.add('is-invalid');
      ta.focus();
      setTimeout(() => ta.classList.remove('is-invalid'), 320);
      return;
    }
    if (nextText.length > MAX_MESSAGE_CHARS) {
      notify(`Message cannot exceed ${MAX_MESSAGE_CHARS} characters.`, 'error');
      ta.focus();
      return;
    }
    if (nextText === (msg.body || '').trim()) {
      cancelEdit({ focusComposer: true });
      return;
    }

    const prevBody = msg.body;
    const prevEditedAt = msg.edited_at || null;
    chat.editSaving = true;
    // Optimistic update
    msg.body = nextText;
    msg.edited_at = prevEditedAt || new Date().toISOString();
    chat.editingId = null;
    chat.editSaving = false;
    rememberConversation();
    renderMessages();

    try {
      const res = await apiRequest(`/api/chat/messages/${id}`, {
        method: 'PATCH',
        body: { body: nextText },
      });
      if (!isMounted()) return;
      if (typeof res?.body === 'string') msg.body = res.body;
      if (res?.edited_at) msg.edited_at = res.edited_at;
      rememberConversation();
      renderMessages();
      loadThreads().catch(() => {});
    } catch (err) {
      msg.body = prevBody;
      msg.edited_at = prevEditedAt;
      if (isMounted()) {
        rememberConversation();
        renderMessages();
      }
      notify(err?.message || 'Could not save message edit.', 'error');
    }
  }

  // ---- In-conversation search ----------------------------------------------
  function runConvoSearch() {
    const q = chat.convoSearchQuery.trim().toLowerCase();
    const countEl = $('#chat-convo-search-count');
    if (!q) {
      chat.convoMatches = [];
      chat.convoMatchIndex = 0;
      if (countEl) countEl.textContent = '';
      return;
    }
    chat.convoMatches = chat.messages
      .filter((m) => !m.deleted && String(m.body || '').toLowerCase().includes(q))
      .map((m) => m.id);
    if (!chat.convoMatches.length) {
      chat.convoMatchIndex = 0;
      if (countEl) countEl.textContent = '0 matches';
      return;
    }
    chat.convoMatchIndex = chat.convoMatches.length - 1;
    if (countEl) countEl.textContent = `${chat.convoMatchIndex + 1} / ${chat.convoMatches.length}`;
    scrollToMessage(chat.convoMatches[chat.convoMatchIndex]);
  }

  function stepConvoSearch(delta) {
    if (!chat.convoMatches.length) return;
    chat.convoMatchIndex = (chat.convoMatchIndex + delta + chat.convoMatches.length) % chat.convoMatches.length;
    const countEl = $('#chat-convo-search-count');
    if (countEl) countEl.textContent = `${chat.convoMatchIndex + 1} / ${chat.convoMatches.length}`;
    scrollToMessage(chat.convoMatches[chat.convoMatchIndex]);
  }

  function setConvoSearchOpen(open) {
    chat.convoSearchOpen = Boolean(open) && Boolean(chat.partner);
    const bar = $('#chat-convo-search');
    const btn = $('#chat-convo-search-btn');
    if (bar) bar.classList.toggle('hidden', !chat.convoSearchOpen);
    if (btn) {
      btn.classList.toggle('on', chat.convoSearchOpen);
      btn.setAttribute('aria-expanded', String(chat.convoSearchOpen));
    }
    if (chat.convoSearchOpen) {
      const inp = $('#chat-convo-search-input');
      if (inp) { inp.focus(); inp.select(); }
    } else {
      chat.convoSearchQuery = '';
      chat.convoMatches = [];
      const inp = $('#chat-convo-search-input');
      if (inp) inp.value = '';
      const cnt = $('#chat-convo-search-count');
      if (cnt) cnt.textContent = '';
    }
  }

  // ---- Server Sync ---------------------------------------------------------
  let threadsJob = null;
  function loadThreads() {
    if (!threadsJob) {
      threadsJob = doLoadThreads().finally(() => { threadsJob = null; });
    }
    return threadsJob;
  }

  async function doLoadThreads() {
    let data = await apiRequest('/api/chat/threads');
    // Only retry empty answers if user ACTUALLY had threads before (eliminates 1.7s empty-account stall)
    const expected = chat.threads.length > 0 || chat.had.threads === true;
    for (let attempt = 0; !data.items.length && expected && attempt < 2; attempt += 1) {
      await wait(500 + attempt * 700);
      if (closed) return;
      data = await apiRequest('/api/chat/threads');
    }
    const items = Array.isArray(data?.items) ? data.items : [];
    chat.threads = memory.threads = items;
    chat.threadsLoaded = memory.threadsLoaded = true;
    chat.loadingThreads = false;
    chat.threadsError = '';
    chat.had.threads = items.length > 0;
    saveHint(user.id, { threads: chat.had.threads });
    if (isMounted()) { renderThreads(); renderTabBubbles(); }
    if (opts.onThreads) opts.onThreads(items);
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
      apiRequest('/api/chat/friends'),
      apiRequest('/api/chat/friend-requests'),
    ]);
    // Only retry empty answers if user ACTUALLY had friends before
    const expected = chat.friends.length > 0 || chat.had.friends === true;
    for (let attempt = 0; !friends.items.length && expected && attempt < 2; attempt += 1) {
      await wait(500 + attempt * 700);
      if (closed) return;
      friends = await apiRequest('/api/chat/friends');
    }
    const friendItems = Array.isArray(friends?.items) ? friends.items : [];
    const incomingItems = Array.isArray(requests?.incoming) ? requests.incoming : [];
    const outgoingItems = Array.isArray(requests?.outgoing) ? requests.outgoing : [];

    chat.friends = memory.friends = friendItems;
    chat.incoming = memory.incoming = incomingItems;
    chat.outgoing = memory.outgoing = outgoingItems;
    chat.loaded = memory.loaded = true;
    chat.loadingFriends = false;
    chat.loadingRequests = false;
    chat.had.friends = friendItems.length > 0;
    chat.had.requests = incomingItems.length + outgoingItems.length > 0;
    saveHint(user.id, { friends: chat.had.friends, requests: chat.had.requests });
    if (opts.onRequests) opts.onRequests(incomingItems);

    if (chat.partner) {
      const updated = chat.friends.find((person) => person.id === chat.partner.id);
      if (updated) {
        chat.partner = { ...chat.partner, ...updated };
        memory.lastPartner[layout] = chat.partner;
        saveLastPartners(user.id, memory.lastPartner);
      }
    }
    if (isMounted()) { renderThreads(); renderNavigation(); renderHead(); }
  }

  async function refreshPresence() {
    const people = [...chat.friends, ...chat.threads];
    if (chat.partner) people.push(chat.partner);
    const ids = [...new Set(people.map((person) => Number(person.id)).filter(Boolean))];
    if (!ids.length) return;
    const data = await apiRequest(`/api/chat/presence?ids=${ids.join(',')}`);
    const statuses = new Map((data.items || []).map((person) => [person.id, person]));
    for (const person of [...chat.friends, ...chat.threads]) Object.assign(person, statuses.get(person.id) || {});
    if (chat.partner) Object.assign(chat.partner, statuses.get(chat.partner.id) || {});
    if (isMounted()) { renderThreads(); renderHead(); }
  }

  async function loadSearchAgain() {
    const input = $('#chat-search');
    const q = input ? input.value.trim() : '';
    if (q.length < 2) return;
    const seq = ++searchSeq;
    const data = await apiRequest(`/api/chat/search?q=${encodeURIComponent(q)}`);
    if (!isMounted() || seq !== searchSeq) return;
    if (($('#chat-search')?.value.trim() || '') !== q) return;
    chat.results = data.items || [];
    renderSearchResults();
  }

  async function loadMessages(fromStart) {
    if (!chat.partner) return;
    const partnerId = chat.partner.id;
    const seq = ++msgSeq;
    if (fromStart && msgAbort) msgAbort.abort();
    const controller = new AbortController();
    if (fromStart) msgAbort = controller;

    let data;
    try {
      data = await apiRequest(
        `/api/chat/messages?with=${partnerId}&after=${fromStart ? 0 : chat.lastId}`,
        { signal: controller.signal }
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (seq === msgSeq && chat.partner && chat.partner.id === partnerId) {
        chat.loadingMessages = false;
        if (!chat.messages.length) {
          chat.messagesError = err?.message || 'Unable to fetch messages.';
          renderMessages();
        }
      }
      throw err;
    }

    if (!isMounted() || seq !== msgSeq) return;
    if (!chat.partner || chat.partner.id !== partnerId) return;

    if (fromStart) {
      chat.messages = [];
      chat.lastId = 0;
      chat.sig = '';
      chat.unreadBelow = 0;
    }
    chat.loadingMessages = false;
    chat.messagesError = '';

    const items = Array.isArray(data?.items) ? data.items : [];
    const fresh = items.filter((m) => m.id > chat.lastId && !chat.messages.some((x) => x.id === m.id));
    if (fresh.length) {
      chat.messages.push(...fresh);
      chat.lastId = fresh[fresh.length - 1].id;
      if (!fromStart && !chat.stick) {
        chat.unreadBelow += fresh.filter((m) => m.from_id !== user.id).length;
      }
    }

    chat.pending = chat.pending.filter((p) => !isPendingSaved(p));

    const updates = Array.isArray(data?.updates) ? data.updates : [];
    for (const update of updates) {
      const m = chat.messages.find((x) => x.id === update.id);
      if (!m) continue;
      if (!reactLocks.has(m.id)) m.reactions = update.reactions;
      if (update.deleted && !m.deleted) {
        Object.assign(m, { deleted: 1, body: '', attachment: '', file: null, edited_at: null });
        if (chat.editingId === m.id) {
          chat.editingId = null;
          chat.editSaving = false;
        }
      } else if (!update.deleted && typeof update.body === 'string') {
        if (chat.editingId !== m.id && update.body !== m.body) m.body = update.body;
        if (update.edited_at !== undefined) m.edited_at = update.edited_at;
      }
    }
    chat.seenUpto = Number(data?.seen_upto) || 0;
    rememberConversation();

    const sig = `${chat.lastId}|${chat.seenUpto}|${JSON.stringify(updates)}`;
    if (fromStart || (sig !== chat.sig && chat.editingId == null)) {
      chat.sig = sig;
      renderMessages();
    }
    if (fromStart) {
      const log = $('#chat-log');
      if (log) {
        log.scrollTop = log.scrollHeight;
        chat.stick = true;
      }
      updateJumpPill();
    }
  }

  function rememberConversation() {
    if (!chat.partner) return;
    memory.conversations.delete(chat.partner.id);
    memory.conversations.set(chat.partner.id, {
      messages: chat.messages.slice(),
      lastId: chat.lastId,
      seenUpto: chat.seenUpto,
    });
    while (memory.conversations.size > KEEP_CONVERSATIONS) {
      memory.conversations.delete(memory.conversations.keys().next().value);
    }
  }

  function showRemembered(person) {
    const saved = memory.conversations.get(person.id);
    chat.messages = saved ? saved.messages.slice() : [];
    chat.lastId = saved ? saved.lastId : 0;
    chat.seenUpto = saved ? saved.seenUpto : 0;
    chat.sig = '';
    chat.messagesError = '';
    chat.loadingMessages = !saved;
    chat.unreadBelow = 0;
    chat.stick = true;
    chat.lastScrollTop = 0;
    renderMessages();
    const log = $('#chat-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  // When you leave Ledger Chat the page is detached from the document, and the browser forgets
  // where the message list was scrolled to (it snaps back to the top). Coming back, put the
  // list where it belongs: the latest message, or the spot you had scrolled up to.
  function restoreScroll() {
    const log = $('#chat-log');
    if (!log || !isMounted()) return;
    restoringScroll = true;
    const apply = () => {
      if (!log.isConnected) return;
      log.scrollTop = chat.stick || !chat.partner ? log.scrollHeight : chat.lastScrollTop;
    };
    apply();
    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(() => {
        apply();
        restoringScroll = false;
        updateJumpPill();
      });
    });
  }

  // ---- Actions -------------------------------------------------------------
  async function openConversation(person, auto = false) {
    if (person && !isGroupPerson(person) && person.id === user.id) person = { ...person, is_self: 1 };
    if (!person) return;
    autoOpenedId = auto ? person.id : null;
    if (chat.partner) chat.drafts[chat.partner.id] = $('#chat-input').value;
    revokePendingPreview(chat.file);
    Object.assign(chat, {
      partner: person,
      record: null,
      file: null,
      replyTo: null,
      activeId: null,
      pickerId: null,
      customizingReactions: false,
      editingId: null,
      editSaving: false,
      headMenu: false,
      unreadBelow: 0,
      lastScrollTop: 0,
    });
    setConvoSearchOpen(false);
    $('#chat-results').classList.add('hidden');
    $('#chat-search').value = '';
    chat.filterQuery = '';
    closePanels();
    $('#chat-input').value = chat.drafts[person.id] || '';
    autoGrow();
    $('#chat-root').classList.add('chat-open');
    renderThreads();
    renderBars();
    renderHead();
    memory.lastPartner[layout] = person;
    saveLastPartners(user.id, memory.lastPartner);
    showRemembered(person);
    try {
      await loadMessages(true);
    } catch { /* error retry card rendered by loadMessages */ }
    loadThreads().catch(() => {});
  }

  function rememberSentThread(partner, body, file) {
    const existing = chat.threads.find((t) => t.id === partner.id);
    const entry = {
      ...(existing || {
        id: partner.id,
        full_name: partner.full_name,
        avatar: partner.avatar,
        online: partner.online,
        unread: 0,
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
        name: pending.file.name,
        type: pending.file.type,
        size: pending.file.size,
        url: `/api/chat/file?id=${id}`,
      } : null,
    });
    chat.messages.sort((a, b) => a.id - b.id);
  }

  function dispatchPending(pending, partner) {
    const partnerId = partner.id;
    const sameChat = () => Boolean(chat.partner) && chat.partner.id === partnerId;
    const payload = {
      to: partnerId,
      body: pending.body,
      attachment: pending.record,
      file: pending.file ? {
        name: pending.file.name,
        type: pending.file.type,
        size: pending.file.size,
        data: pending.file.data,
      } : null,
      reply_to: pending.replyTo ? pending.replyTo.id : null,
    };

    const sendTimeout = pending.file ? 35000 : 15000;
    const turn = chat.sendQueue.catch(() => {}).then(() => apiRequest('/api/chat/messages', {
      method: 'POST',
      body: payload,
      timeoutMs: sendTimeout,
    }));
    chat.sendQueue = turn;

    return turn.then((saved) => {
      pending.failed = false;
      pending.error = '';
      pending.id = Number(saved && saved.id) || null;
      if (pending.id) {
        if (sameChat() && isMounted()) {
          confirmPending(pending, pending.id);
          rememberConversation();
          renderMessages();
          const log = $('#chat-log');
          if (log) log.scrollTop = log.scrollHeight;
        }
        revokePendingPreview(pending.file);
        chat.pending = chat.pending.filter((p) => p !== pending);
      } else {
        pending.sent = true;
        if (sameChat() && isMounted()) renderMessages();
      }
      rememberSentThread(partner, pending.body, pending.file);
      if (sameChat()) loadMessages(false).catch(() => {});
      loadThreads().catch(() => {});
    }).catch((err) => {
      pending.failed = true;
      pending.error = err?.message || 'Send failed';
      if (sameChat() && isMounted()) renderMessages();
      throw err;
    });
  }

  async function sendMessage() {
    const input = $('#chat-input');
    const body = input.value.trim();
    if (!chat.partner || (!body && !chat.record && !chat.files.length)) return;
    const partner = chat.partner;
    const kept = { record: chat.record, files: chat.files.slice(), replyTo: chat.replyTo };

    const pending = {
      key: `p_${++pendingSeq}`,
      to_id: isGroupPerson(partner) ? 0 : partner.id,
      group_id: groupIdOf(partner),
      partner,
      body,
      afterId: chat.lastId,
      id: null,
      failed: false,
      error: '',
      record: kept.record,
      files: kept.files,
      replyTo: kept.replyTo,
    };
    chat.pending.push(pending);
    input.value = '';
    chat.drafts[partner.id] = '';
    Object.assign(chat, { record: null, files: [], replyTo: null });
    autoGrow();
    renderBars();
    closePanels();
    chat.stick = true;
    renderMessages();
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;

    await dispatchPending(pending, partner);
  }

  async function retryPending(key) {
    const pending = chat.pending.find((p) => p.key === key);
    if (!pending) return;
    pending.failed = false;
    pending.error = '';
    renderMessages();
    await dispatchPending(pending, pending.partner || chat.partner);
  }

  function dropPendingByKey(key) {
    const idx = chat.pending.findIndex((p) => p.key === key);
    if (idx === -1) return;
    revokePendingPreview(chat.pending[idx].file);
    chat.pending.splice(idx, 1);
    renderMessages();
  }

  async function react(id, emoji) {
    setReactionPicker(null);
    const m = chat.messages.find((x) => x.id === id);
    if (!m) {
      await apiRequest('/api/chat/react', { method: 'POST', body: { id, emoji } });
      return;
    }

    // Show the result immediately: same emoji again removes mine, a different one replaces it.
    const before = Array.isArray(m.reactions) ? m.reactions.slice() : [];
    const mineNow = before.find((r) => r.user_id === user.id);
    const others = before.filter((r) => r.user_id !== user.id);
    m.reactions = mineNow && mineNow.emoji === emoji ? others : [...others, { user_id: user.id, emoji }];
    reactLocks.set(id, (reactLocks.get(id) || 0) + 1);
    renderMessages();

    try {
      await apiRequest('/api/chat/react', { method: 'POST', body: { id, emoji } });
    } catch (err) {
      m.reactions = before;
      throw err;
    } finally {
      const left = (reactLocks.get(id) || 1) - 1;
      if (left <= 0) reactLocks.delete(id);
      else reactLocks.set(id, left);
      renderMessages();
    }
    // Quiet sync with the server (no waiting, no flicker if nothing changed).
    if (!reactLocks.has(id)) loadMessages(false).then(() => renderMessages()).catch(() => {});
  }

  async function unsend(id, opener) {
    const ok = await openConfirmDialog({
      title: 'Unsend message?',
      message: 'This will show as "Message removed" for both of you.',
      confirmText: 'Unsend',
      danger: true,
      opener,
      busyText: 'Unsending...',
      onConfirm: async () => {
        await apiRequest('/api/chat/delete', { method: 'POST', body: { id } });
        await loadMessages(false);
      },
    });
    if (!ok) return;
    renderMessages();
    loadThreads().catch(() => {});
  }

  // Group chats: create, add members, rename, leave -------------------------------
  const friendOptions = (skip = [], checked = 0) => chat.friends
    .filter((f) => f.id !== user.id && !skip.includes(f.id))
    .map((f) => ({ value: f.id, label: f.full_name, avatar: f.avatar, checked: f.id === checked }));
  const post = (path, body) => apiRequest(path, { method: 'POST', body });
  const pickOne = (v) => (v.member_ids.length ? '' : 'Pick at least one friend.');
  const needName = (v) => (v.name ? '' : 'Give the group a name.');

  async function newGroup(opener, preselect = 0) {
    await loadFriendsAndRequests();
    let groupId = 0;
    const ok = await openFormDialog({
      title: 'New group',
      fields: [
        { type: 'text', name: 'name', label: 'Group name', maxLength: 60 },
        { type: 'checkboxes', name: 'member_ids', label: 'Members', options: friendOptions([], preselect), emptyText: 'Add a friend first.' },
      ],
      confirmText: 'Create group',
      opener,
      validate: (v) => needName(v) || pickOne(v),
      onSubmit: async (v) => { groupId = (await post('/api/chat/groups', v)).id; },
    });
    if (!ok) return;
    await loadThreads();
    await loadThreads();
    const thread = chat.threads.find((t) => t.id === -groupId);
    if (thread) await openConversation(thread);
  }

  async function addGroupMembers(opener) {
    const group = chat.partner;
    setHeadMenuOpen(false);
    await loadFriendsAndRequests();
    const ok = await openFormDialog({
      title: 'Add members',
      fields: [{ type: 'checkboxes', name: 'member_ids', label: 'Friends', options: friendOptions((group.members || []).map((m) => m.id)), emptyText: 'All your friends are already here.' }],
      confirmText: 'Add',
      opener,
      validate: pickOne,
      onSubmit: async (v) => { await post('/api/chat/groups/add-members', { group_id: -group.id, ...v }); },
    });
    if (ok) await refreshGroup(group.id);
  }

  async function renameGroup(opener) {
    const group = chat.partner;
    setHeadMenuOpen(false);
    const ok = await openFormDialog({
      title: 'Rename group',
      fields: [{ type: 'text', name: 'name', label: 'Group name', value: group.full_name, maxLength: 60 }],
      opener,
      validate: needName,
      onSubmit: async (v) => { await post('/api/chat/groups/rename', { group_id: -group.id, ...v }); },
    });
    if (ok) await refreshGroup(group.id);
  }

  async function refreshGroup(id) {
    await loadThreads();
    await loadThreads();
    const fresh = chat.threads.find((t) => t.id === id);
    if (fresh && chat.partner && chat.partner.id === id) {
      Object.assign(chat.partner, fresh);
      renderHead();
    }
  }

  async function leaveGroup(opener) {
    const group = chat.partner;
    setHeadMenuOpen(false);
    const ok = await openConfirmDialog({
      title: 'Leave group?',
      message: 'You will stop receiving messages from this group.',
      confirmText: 'Leave group',
      danger: true,
      opener,
      busyText: 'Leaving...',
      onConfirm: () => post('/api/chat/groups/leave', { group_id: -group.id }),
    });
    if (!ok) return;
    delete chat.drafts[group.id];
    memory.conversations.delete(group.id);
    memory.lastPartner[layout] = null;
    saveLastPartners(user.id, memory.lastPartner);
    Object.assign(chat, { partner: null, messages: [], lastId: 0, headMenu: false, replyTo: null, record: null, file: null });
    $('#chat-input').value = '';
    renderBars();
    $('#chat-root').classList.remove('chat-open');
    renderHead();
    renderMessages();
    await loadThreads();
    await loadThreads();
  }

  // Chat options from the three-dot menu ------------------------------------------
  async function setNickname(opener) {
    const partner = chat.partner;
    await openFormDialog({
      title: 'Set nickname',
      intro: 'Only you see this, on this browser. Leave it blank to use the real name.',
      fields: [{ type: 'text', name: 'nick', label: 'Nickname', value: nickOf(partner), maxLength: 40 }],
      opener,
      onSubmit: async ({ nick }) => { savePref(partner.id, { nick: nick === partner.full_name ? '' : nick }); },
    });
  }

  // Messenger-style chat options --------------------------------------------------
  const THEMES = [['Default', ''], ['Blue', '#0a66ff'], ['Purple', '#7b3ff2'], ['Pink', '#e0368c'], ['Red', '#d93a3a'], ['Orange', '#d96a10'], ['Teal', '#0b8f8a']];
  const isMuted = (p) => Boolean(prefs[p.id]?.mute);
  const isArchived = (p) => Boolean(prefs[p.id]?.archived) && !p.unread;
  function applyTheme() {
    const root = $('#chat-root');
    if (!root) return;
    const color = (chat.partner && prefs[chat.partner.id]?.theme) || '';
    for (const [name, value] of [['--chat-mine', color], ['--chat-mine-text', color ? '#ffffff' : '']]) {
      if (value) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
  }

  function openSheet(title, body, onClick = () => {}) {
    const overlay = document.createElement('div');
    overlay.className = 'chat-confirm-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `<div class="chat-confirm-dialog chat-form-dialog">
      <h4>${escapeHtml(title)}</h4>${body}
      <div class="chat-confirm-actions"><button type="button" class="chat-pill" data-close>Close</button></div>
    </div>`;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    }
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-close]')) return close();
      onClick(e, close);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    overlay.querySelector('[data-close]').focus();
  }

  function viewProfile() {
    const p = chat.partner;
    openSheet('Profile', `<div class="chat-profile">${personAvatarHTML(p, user)}
      <strong>${escapeHtml(p.full_name)}</strong>
      ${nickOf(p) !== p.full_name ? `<small>Nickname: ${escapeHtml(nickOf(p))}</small>` : ''}</div>`);
  }

  function pickTheme() {
    const id = chat.partner.id;
    openSheet('Chat theme', `<div class="chat-themes">${THEMES.map(([name, color]) =>
      `<button type="button" class="chat-pill" data-theme-color="${color}"><i style="background:${color || 'var(--chat-mine)'}"></i>${name}</button>`).join('')}</div>`,
    (e, close) => {
      const button = e.target.closest('[data-theme-color]');
      if (!button) return;
      close();
      savePref(id, { theme: button.dataset.themeColor });
    });
  }

  function showMembers() {
    const group = chat.partner;
    const owner = Number(group.created_by) === user.id;
    openSheet('Chat members', (group.members || []).map((m) => `<div class="chat-form-member">
      <span class="chat-avatar chat-form-avatar">${avatarSVG(m.avatar, m.id, m.full_name)}</span>
      <span class="chat-form-member-name">${escapeHtml(m.full_name)}${m.id === user.id ? ' (you)' : ''}${m.id === group.created_by ? ' · Admin' : ''}</span>
      ${owner && m.id !== user.id ? `<button type="button" class="chat-pill" data-kick="${m.id}">Remove</button>` : ''}
    </div>`).join(''), async (e, close) => {
      const button = e.target.closest('[data-kick]');
      if (!button) return;
      button.disabled = true;
      try {
        await post('/api/chat/groups/remove-member', { group_id: -group.id, user_id: Number(button.dataset.kick) });
        close();
        await refreshGroup(group.id);
      } catch (err) {
        button.disabled = false;
        notify(err.message, 'error');
      }
    });
  }

  async function addToGroup(opener) {
    const person = chat.partner;
    await loadThreads();
    const options = chat.threads
      .filter((t) => t.is_group && !(t.members || []).some((m) => m.id === person.id))
      .map((t) => ({ value: -t.id, label: t.full_name, avatar: '' }));
    await openFormDialog({
      title: `Add ${nickOf(person)} to a group`,
      fields: [{ type: 'checkboxes', name: 'groups', label: 'Your groups', options, emptyText: 'No group to add them to. Use "Create group" instead.' }],
      confirmText: 'Add',
      opener,
      validate: (v) => (v.groups.length ? '' : 'Pick a group.'),
      onSubmit: async (v) => {
        for (const id of v.groups) await post('/api/chat/groups/add-members', { group_id: id, member_ids: [person.id] });
      },
    });
    await loadThreads();
  }

  function showShared() {
    const files = chat.messages.filter((m) => !m.deleted).flatMap(filesOf).filter((f) => f && f.url);
    const isImage = (f) => String(f.type || '').startsWith('image/');
    const links = chat.messages.filter((m) => !m.deleted)
      .flatMap((m) => String(m.body || '').match(/https?:\/\/[^\s<>"']+/g) || []);
    const link = (href, inner) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${inner}</a>`;
    const section = (title, items, cls) => `<h5>${title} (${items.length})</h5>
      <div class="${cls}">${items.join('') || '<p class="chat-form-empty">Nothing yet.</p>'}</div>`;
    openSheet('Shared in this chat', `
      ${section('Media', files.filter(isImage).map((f) => link(f.url, `<img src="${escapeHtml(f.url)}" alt="${escapeHtml(f.name)}" loading="lazy" />`)), 'chat-shared-grid')}
      ${section('Files', files.filter((f) => !isImage(f)).map((f) => link(f.url, escapeHtml(f.name))), 'chat-shared-list')}
      ${section('Links', links.map((l) => link(l, escapeHtml(l))), 'chat-shared-list')}`);
  }

  async function chatOption(button) {
    const option = button.dataset.chatOpt;
    setHeadMenuOpen(false);
    if (option === 'pin') savePref(chat.partner.id, { pin: !isPinned(chat.partner) });
    else if (option === 'nick') await setNickname(button);
    else if (option === 'media') showShared();
    else if (option === 'search') setConvoSearchOpen(true);
    else if (option === 'profile') viewProfile();
    else if (option === 'members') showMembers();
    else if (option === 'theme') pickTheme();
    else if (option === 'mute') savePref(chat.partner.id, { mute: !isMuted(chat.partner) });
    else if (option === 'archive') savePref(chat.partner.id, { archived: !prefs[chat.partner.id]?.archived });
    else if (option === 'addto') await addToGroup(button);
    else if (option === 'newgroup') await newGroup(button, chat.partner.id);
  }

  async function removeFriend(friendId, opener) {
    setHeadMenuOpen(false);
    const ok = await openConfirmDialog({
      title: 'Remove friend?',
      message: 'You will no longer be able to send messages to each other until you reconnect.',
      confirmText: 'Remove friend',
      danger: true,
      opener,
      busyText: 'Removing...',
      onConfirm: () => apiRequest('/api/chat/friend-remove', { method: 'POST', body: { friend_id: friendId } }),
    });
    if (!ok) return;
    delete chat.drafts[friendId];
    memory.conversations.delete(friendId);
    chat.pending = chat.pending.filter((p) => {
      if (p.to_id === friendId) {
        revokePendingPreview(p.file);
        return false;
      }
      return true;
    });
    if (chat.partner && chat.partner.id === friendId) {
      revokePendingPreview(chat.file);
      Object.assign(chat, {
        partner: null,
        messages: [],
        lastId: 0,
        headMenu: false,
        replyTo: null,
        record: null,
        file: null,
        editingId: null,
        editSaving: false,
      });
      const input = $('#chat-input');
      if (input) input.value = '';
      autoGrow();
      closePanels();
      renderBars();
      $('#chat-root').classList.remove('chat-open');
      memory.lastPartner[layout] = null;
      saveLastPartners(user.id, memory.lastPartner);
      renderHead();
      renderMessages();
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
      ...(pay.items || []).slice(0, 5).map((s) => ({ kind: 'salary', title: s.period_label, date: formatDate(s.pay_date), amount: formatMoney(s.net_pay, currency), period: s.period_label, frequency: s.pay_frequency, employer: s.employer, status: 'Recorded', entries: (pay.items || []).filter((x) => x.pay_date === s.pay_date).length })),
      ...(exp.items || []).slice(0, 5).map((e) => ({ kind: 'expense', title: e.description || e.category, date: formatDate(e.expense_date), amount: formatMoney(e.amount, currency) })),
    ];
    picker.innerHTML = options.length
      ? options.map((o, i) => `<button type="button" class="chat-pick" data-i="${i}">${recordCardHTML(o)}</button>`).join('')
      : emptyHTML('Nothing to attach yet', 'Add a payslip or an expense first.');
    picker.options = options;
    picker.classList.remove('hidden');
    $('#chat-attach-btn').classList.add('on');
  }

  function toggleEmojiPanel() {
    const btn = $('#chat-emoji-btn');
    if (!btn) return;
    closeGifPicker();
    $('#chat-gif-btn')?.classList.remove('on');
    $('#chat-picker')?.classList.add('hidden');
    $('#chat-attach-btn')?.classList.remove('on');
    const opened = openEmojiPicker({
      anchor: btn,
      onSelect: (emoji) => {
        const input = $('#chat-input');
        if (!input) return;
        insertAtCursor(input, emoji);
        autoGrow();
      },
      onClose: () => {
        $('#chat-emoji-btn')?.classList.remove('on');
      },
    });
    btn.classList.toggle('on', Boolean(opened));
  }

  async function sendGif(gif) {
    if (!chat.partner || !gif?.url) return;
    const partner = chat.partner;
    const keptReply = chat.replyTo;
    const pending = {
      key: `p_${++pendingSeq}`,
      to_id: partner.id,
      partner,
      body: '',
      afterId: chat.lastId,
      id: null,
      failed: false,
      error: '',
      record: {
        kind: 'gif',
        url: gif.url,
        preview: gif.preview || gif.url,
        title: gif.title || 'GIF',
      },
      file: null,
      replyTo: keptReply,
    };
    chat.pending.push(pending);
    chat.replyTo = null;
    renderBars();
    closePanels();
    chat.stick = true;
    renderMessages();
    $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
    await dispatchPending(pending, partner);
  }

  function toggleGifPanel() {
    const btn = $('#chat-gif-btn');
    if (!btn) return;
    closeEmojiPicker();
    $('#chat-emoji-btn')?.classList.remove('on');
    $('#chat-picker')?.classList.add('hidden');
    $('#chat-attach-btn')?.classList.remove('on');
    const opened = openGifPicker({
      anchor: btn,
      onSelect: (gif) => {
        $('#chat-gif-btn')?.classList.remove('on');
        sendGif(gif).catch((err) => notify(err?.message || 'Failed to send GIF.'));
      },
      onClose: () => {
        $('#chat-gif-btn')?.classList.remove('on');
      },
    });
    btn.classList.toggle('on', Boolean(opened));
  }

  async function chooseFile(rawFiles) {
    if (!rawFiles) return;
    const list = rawFiles instanceof FileList ? Array.from(rawFiles) : (Array.isArray(rawFiles) ? rawFiles : [rawFiles]);
    const remaining = MAX_FILES - chat.files.length;
    if (remaining <= 0) throw new Error(`You can attach up to ${MAX_FILES} files per message.`);
    if (list.length > remaining) throw new Error(`You can add ${remaining} more ${remaining === 1 ? 'file' : 'files'} to this message.`);

    const prepared = [];
    for (const rawFile of list.filter(Boolean)) {
      const ext = (rawFile.name.split('.').pop() || '').toLowerCase();
      const detectedMime = FILE_TYPES[ext] || (rawFile.type && rawFile.type.startsWith('image/') ? rawFile.type : '');
      if (!detectedMime) {
        revokePendingPreview(prepared);
        throw new Error('That file type is not allowed. Use an image, PDF, TXT, DOCX or XLSX.');
      }

      let finalFile = rawFile;
      let finalMime = detectedMime;
      let compressed = false;
      if (detectedMime.startsWith('image/') && rawFile.size > FILE_MAX && detectedMime !== 'image/gif') {
        const res = await compressImageIfNeeded(rawFile, detectedMime);
        finalFile = res.file;
        finalMime = res.mimeType;
        compressed = res.compressed;
      }
      if (finalFile.size > FILE_MAX) {
        revokePendingPreview(prepared);
        throw new Error(`${rawFile.name} is too big. The limit is 1 MB per file.`);
      }

      const base64 = await readFileAsBase64(finalFile);
      prepared.push({
        name: finalFile.name,
        type: finalMime,
        size: finalFile.size,
        data: base64,
        previewUrl: finalMime.startsWith('image/') ? URL.createObjectURL(finalFile) : '',
        compressed,
      });
    }

    chat.files = [...chat.files, ...prepared];
    chat.record = null;
    renderBars();
  }

  async function sendEditedImage(rawFile) {
    if (!chat.partner || !rawFile) throw new Error('No active conversation.');
    const partner = chat.partner;
    const ext = (rawFile.name.split('.').pop() || '').toLowerCase();
    const detectedMime = FILE_TYPES[ext] || (rawFile.type && rawFile.type.startsWith('image/') ? rawFile.type : 'image/png');

    let finalFile = rawFile;
    let finalMime = detectedMime;
    let compressed = false;

    if (detectedMime.startsWith('image/') && rawFile.size > FILE_MAX) {
      const res = await compressImageIfNeeded(rawFile, detectedMime);
      finalFile = res.file;
      finalMime = res.mimeType;
      compressed = res.compressed;
    }
    if (finalFile.size > FILE_MAX) {
      throw new Error('That image is too big. The limit is 1 MB.');
    }

    const base64 = await readFileAsBase64(finalFile);
    const previewUrl = URL.createObjectURL(finalFile);
    const pending = {
      key: `p_${++pendingSeq}`,
      to_id: partner.id,
      partner,
      body: '',
      afterId: chat.lastId,
      id: null,
      failed: false,
      error: '',
      record: null,
      file: {
        name: finalFile.name,
        type: finalMime,
        size: finalFile.size,
        data: base64,
        previewUrl,
        compressed,
      },
      replyTo: null,
    };

    chat.pending.push(pending);
    chat.stick = true;
    renderMessages();
    const log = $('#chat-log');
    if (log) log.scrollTop = log.scrollHeight;
    await dispatchPending(pending, partner);
  }

  function pastedImage(e) {
    const clip = e.clipboardData;
    if (!clip || !clip.items) return null;
    if (Array.from(clip.types || []).includes('text/plain')) return null;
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

  // The fullscreen image viewer (zoom, edit, save) lives in ./image-viewer.js

  // ---- Events --------------------------------------------------------------
  function bindEvents() {
    const box = $('#chat-root');
    const log = $('#chat-log');
    const convo = root.querySelector('.chat-conversation');
    const fail = (err) => notify(err?.message || 'Something went wrong.');

    log.addEventListener('scroll', () => {
      // A detached / hidden log reports scrollTop 0; that must never count as "scrolled to the top".
      if (restoringScroll || !log.isConnected || log.clientHeight === 0) return;
      chat.stick = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
      chat.lastScrollTop = log.scrollTop;
      if (chat.stick) chat.unreadBelow = 0;
      updateJumpPill();
    });

    log.addEventListener('load', () => {
      if (chat.stick) log.scrollTop = log.scrollHeight;
    }, true);

    if (convo) {
      const dropOverlay = $('#chat-drop-overlay');
      const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
      convo.addEventListener('dragenter', (e) => {
        if (!chat.partner || !hasFiles(e)) return;
        e.preventDefault();
        dragDepth += 1;
        dropOverlay?.classList.remove('hidden');
      });
      convo.addEventListener('dragover', (e) => {
        if (!chat.partner || !hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });
      convo.addEventListener('dragleave', (e) => {
        if (!hasFiles(e)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) dropOverlay?.classList.add('hidden');
      });
      convo.addEventListener('drop', (e) => {
        if (!chat.partner || !hasFiles(e)) return;
        e.preventDefault();
        dragDepth = 0;
        dropOverlay?.classList.add('hidden');
        const dropped = e.dataTransfer?.files?.[0];
        if (dropped) chooseFile(dropped).catch(fail);
      });
    }

    box.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (!t.closest('.chat-search')) $('#chat-results').classList.add('hidden');
        if (chat.headMenu && !t.closest('.chat-head-more')) setHeadMenuOpen(false);
        if (!t.closest('.cl-emoji-popover') && !t.closest('#chat-emoji-btn') && !t.closest('.cl-gif-popover') && !t.closest('#chat-gif-btn') && !t.closest('#chat-picker') && !t.closest('#chat-attach-btn') && !t.closest('.msg-picker')) {
          closePanels();
        }
        if (chat.pickerId != null && !t.closest('.msg-picker') && !t.closest('[data-act="react"]') && !t.closest('.cl-emoji-popover')) {
          setReactionPicker(null);
        }

        const editImageBtn = t.closest('[data-edit-image]');
        if (editImageBtn) {
          e.preventDefault();
          const link = editImageBtn.closest('.chat-img-wrap')?.querySelector('.chat-img-link');
          const linkImg = link?.querySelector('img');
          if (link) {
            openImageViewer(link.getAttribute('href'), linkImg ? linkImg.alt : '', editImageBtn, {
              startInEdit: true,
              onSend: (file) => sendEditedImage(file),
            });
          }
          return;
        }

        const imageLink = t.closest('.chat-img-link');
        if (imageLink && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          const img = imageLink.querySelector('img');
          openImageViewer(imageLink.getAttribute('href'), img ? img.alt : '', imageLink, {
            onSend: (file) => sendEditedImage(file),
          });
          return;
        }

        if (t.closest('[data-retry-threads]')) {
          chat.loadingThreads = true;
          chat.threadsError = '';
          renderThreads();
          await Promise.all([loadThreads(), loadFriendsAndRequests()]);
          return;
        }
        if (t.closest('[data-retry-messages]')) {
          chat.loadingMessages = true;
          chat.messagesError = '';
          renderMessages();
          await loadMessages(true);
          return;
        }

        const retryBtn = t.closest('[data-retry-pending]');
        if (retryBtn) return await retryPending(retryBtn.dataset.retryPending);
        const dropBtn = t.closest('[data-drop-pending]');
        if (dropBtn) return dropPendingByKey(dropBtn.dataset.dropPending);

        if (t.closest('#chat-jump-latest')) {
          log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
          chat.stick = true;
          chat.unreadBelow = 0;
          updateJumpPill();
          return;
        }

        const quoteBtn = t.closest('.msg-quote[data-jump-id]');
        if (quoteBtn) {
          const jumped = scrollToMessage(Number(quoteBtn.dataset.jumpId));
          if (!jumped) notify('Original message is outside the loaded history.');
          return;
        }

        // Role-qualified: the Reflect dock also carries a data-view attribute.
        const viewButton = t.closest('[role="tab"][data-view]');
        if (viewButton) {
          chat.view = viewButton.dataset.view;
          renderNavigation();
          renderThreads();
          return;
        }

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
          if (!person) return;
          const isAdd = searchAction.dataset.searchAction === 'add';
          await withBusy(searchAction, isAdd ? 'Adding...' : 'Working...', async () => {
            if (isAdd) {
              await apiRequest('/api/chat/friend-request', { method: 'POST', body: { to: person.id } });
            } else {
              const request = chat.incoming.find((x) => x.id === person.id);
              if (request) await apiRequest('/api/chat/friend-request/respond', { method: 'POST', body: { request_id: request.request_id, action: 'accept' } });
              else await apiRequest('/api/chat/friend-request', { method: 'POST', body: { to: person.id } });
            }
            await Promise.all([loadFriendsAndRequests(), loadSearchAgain()]);
          });
          return;
        }

        const requestButton = t.closest('[data-request-action]');
        if (requestButton) {
          await withBusy(requestButton, '', async () => {
            await apiRequest('/api/chat/friend-request/respond', {
              method: 'POST',
              body: { request_id: Number(requestButton.dataset.requestId), action: requestButton.dataset.requestAction },
            });
            await Promise.all([loadFriendsAndRequests(), loadThreads()]);
          });
          return;
        }

        const cancelButton = t.closest('[data-cancel-request]');
        if (cancelButton) {
          await withBusy(cancelButton, '', async () => {
            await apiRequest('/api/chat/friend-request/cancel', {
              method: 'POST',
              body: { request_id: Number(cancelButton.dataset.cancelRequest) },
            });
            await loadFriendsAndRequests();
          });
          return;
        }

        const removeButton = t.closest('[data-remove-friend]');
        if (removeButton) return await removeFriend(Number(removeButton.dataset.removeFriend), removeButton);

        if (t.closest('#chat-back')) {
          box.classList.remove('chat-open');
          memory.lastPartner[layout] = null;
          saveLastPartners(user.id, memory.lastPartner);
          return;
        }
        const newGroupButton = t.closest('#chat-new-group');
        if (newGroupButton) return await newGroup(newGroupButton);
        const addButton = t.closest('[data-group-add]');
        if (addButton) return await addGroupMembers(addButton);
        const renameButton = t.closest('[data-group-rename]');
        if (renameButton) return await renameGroup(renameButton);
        const leaveButton = t.closest('[data-group-leave]');
        if (leaveButton) return await leaveGroup(leaveButton);
        const optionButton = t.closest('[data-chat-opt]');
        if (optionButton) return await chatOption(optionButton);
        if (t.closest('#chat-more')) { setHeadMenuOpen(!chat.headMenu); return; }
        if (t.closest('#chat-convo-search-btn')) { setConvoSearchOpen(!chat.convoSearchOpen); return; }
        if (t.closest('#chat-convo-prev')) { stepConvoSearch(-1); return; }
        if (t.closest('#chat-convo-next')) { stepConvoSearch(1); return; }
        if (t.closest('#chat-convo-close')) { setConvoSearchOpen(false); return; }

        if (t.closest('#chat-send')) return await sendMessage();
        if (t.closest('#chat-attach-btn')) return await togglePayslipPicker();
        if (t.closest('#chat-file-btn')) { $('#chat-file').click(); return; }
        if (t.closest('#chat-emoji-btn')) return toggleEmojiPanel();
        if (t.closest('#chat-gif-btn')) return toggleGifPanel();
        if (t.closest('#chat-attach-clear')) {
          revokePendingPreview(chat.file);
          chat.record = null;
          chat.file = null;
          return renderBars();
        }
        if (t.closest('#chat-reply-clear')) { chat.replyTo = null; return renderBars(); }

        const pick = t.closest('.chat-pick');
        if (pick) {
          revokePendingPreview(chat.file);
          chat.record = $('#chat-picker').options[Number(pick.dataset.i)];
          chat.file = null;
          closePanels();
          return renderBars();
        }

        const row = t.closest('.msg[data-id]');
        if (!row) return;
        const id = Number(row.dataset.id);
        const message = chat.messages.find((x) => x.id === id);
        const action = t.closest('[data-act]');
        if (!action) {
          if (t.closest('a, button, textarea, .msg-edit-box')) return;
          setReactionPicker(null);
          setActiveMessage(chat.activeId === id ? null : id);
          return;
        }
        if (action.dataset.act === 'react') {
          setReactionPicker(chat.pickerId === id ? null : id);
          return;
        }
        if (action.dataset.act === 'pick') return await react(id, action.dataset.emoji);
        if (action.dataset.act === 'react-more') {
          openEmojiPicker({
            anchor: action,
            onSelect: (emoji) => {
              react(id, emoji).catch(fail);
            },
          });
          return;
        }
        if (action.dataset.act === 'toggle-react-customize') {
          chat.customizingReactions = !chat.customizingReactions;
          setReactionPicker(id);
          return;
        }
        if (action.dataset.act === 'reset-react-slots') {
          saveQuickReactions(DEFAULT_REACTIONS);
          setReactionPicker(id);
          return;
        }
        if (action.dataset.act === 'edit-react-slot') {
          const slotIdx = Number(action.dataset.slot);
          openEmojiPicker({
            anchor: action,
            onSelect: (emoji) => {
              const next = readQuickReactions();
              next[slotIdx] = emoji;
              saveQuickReactions(next);
              setReactionPicker(id);
            },
          });
          return;
        }
        if (action.dataset.act === 'reply') {
          chat.replyTo = message;
          renderBars();
          $('#chat-input').focus();
          return;
        }
        if (action.dataset.act === 'copy' && message?.body) {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(message.body);
          } else {
            const ta = document.createElement('textarea');
            ta.value = message.body;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          action.innerHTML = icon('check');
          setTimeout(() => { if (action.isConnected) action.innerHTML = icon('copy'); }, 1400);
          return;
        }
        if (action.dataset.act === 'edit') { startEdit(id); return; }
        if (action.dataset.act === 'edit-save') return await saveEdit(id);
        if (action.dataset.act === 'edit-cancel') { cancelEdit({ focusComposer: true }); return; }
        if (action.dataset.act === 'unsend') return await unsend(id, action);
      } catch (err) {
        fail(err);
      }
    });

    box.addEventListener('keydown', (e) => {
      const tab = e.target.closest('.chat-tabs [role="tab"]');
      if (tab && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const tabs = Array.from(root.querySelectorAll('.chat-tabs [role="tab"]'));
        const idx = tabs.indexOf(tab);
        const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        if (next) {
          e.preventDefault();
          chat.view = next.dataset.view;
          renderNavigation();
          renderThreads();
          next.focus();
        }
        return;
      }

      if (e.target.matches('[data-edit-input]')) {
        const editId = Number(e.target.dataset.editInput);
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          saveEdit(editId).catch(fail);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelEdit({ focusComposer: true });
          return;
        }
        return;
      }

      if (e.target.id === 'chat-input' && e.key === 'ArrowUp' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.value.trim() === '') {
        for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
          const m = chat.messages[i];
          if (m.from_id === user.id && !m.deleted && m.body) {
            e.preventDefault();
            startEdit(m.id);
            return;
          }
        }
      }

      if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage().catch(fail);
        return;
      }
      if (e.target.id === 'chat-convo-search-input' && e.key === 'Enter') {
        e.preventDefault();
        stepConvoSearch(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === 'Escape') {
        if (chat.editingId != null) {
          e.preventDefault();
          e.stopPropagation();
          cancelEdit({ focusComposer: true });
          return;
        }
        const emojiOpen = isEmojiPickerOpen();
        const gifOpen = isGifPickerOpen();
        const pickerOpen = !$('#chat-picker')?.classList.contains('hidden');
        const resultsOpen = !$('#chat-results')?.classList.contains('hidden');
        const hadOpenOverlay = emojiOpen || gifOpen || pickerOpen || resultsOpen || chat.pickerId != null || chat.headMenu || chat.convoSearchOpen;
        if (hadOpenOverlay) {
          e.stopPropagation();
          closePanels();
          if (resultsOpen) $('#chat-results').classList.add('hidden');
          if (chat.pickerId != null) setReactionPicker(null);
          if (chat.headMenu) setHeadMenuOpen(false);
          if (chat.convoSearchOpen) setConvoSearchOpen(false);
        }
      }
    });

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
      if (e.target.matches('[data-edit-input]')) return autoGrowEditInput(e.target);
      if (e.target.id === 'chat-convo-search-input') {
        chat.convoSearchQuery = e.target.value;
        runConvoSearch();
        return;
      }
      if (e.target.id !== 'chat-search') return;
      chat.filterQuery = e.target.value;
      renderThreads();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        if (e.target.value.trim().length < 2) {
          $('#chat-results').classList.add('hidden');
          return;
        }
        try { await loadSearchAgain(); } catch (err) { fail(err); }
      }, 250);
    });
  }

  // ---- Start-up, Polling & Lifecycle ---------------------------------------
  renderFrame();
  bindEvents();

  // The full Ledger Chat page always opens on the newest conversation (see openLatestConversation).
  // Only the small Quick Chat popup brings back the conversation it was last showing.
  const rememberedPartner = layout === 'page' ? null : memory.lastPartner[layout];
  const lastPartner = rememberedPartner && typeof rememberedPartner === 'object' ? rememberedPartner : null;
  const knownFriend = Boolean(lastPartner) && chat.friends.some((person) => person.id === lastPartner.id);
  if (lastPartner && (knownFriend || !chat.loaded)) {
    chat.partner = lastPartner;
    $('#chat-root').classList.add('chat-open');
    renderThreads();
    renderHead();
    renderBars();
    showRemembered(lastPartner);
    loadMessages(!memory.conversations.has(lastPartner.id)).catch(() => {});
  }

  // Threads arrive newest-first, so the first one holds the latest message.
  // Phones keep the list as the home screen. A conversation the person picked themselves is
  // never replaced; one opened automatically from older (cached) data is swapped for the real latest.
  function openLatestConversation() {
    chat.startingUp = false;
    if (layout !== 'page' || !isMounted()) return;
    const latest = chat.threads[0];
    if (window.innerWidth <= 820 || !latest) {
      if (!chat.partner) renderMessages();
      return;
    }
    if (chat.partner && chat.partner.id !== autoOpenedId) return;
    if (chat.partner && chat.partner.id === latest.id) return;
    openConversation(latest, true).catch(() => {});
  }

  // Chats already loaded earlier this visit: open the newest one instantly (refreshed below).
  if (layout === 'page' && window.innerWidth > 820 && !chat.partner && chat.threads.length) {
    openConversation(chat.threads[0], true).catch(() => {});
  }

  (async function firstLoad() {
    for (let attempt = 1; ; attempt += 1) {
      const results = await Promise.allSettled([loadThreads(), loadFriendsAndRequests()]);
      const failed = results.find((result) => result.status === 'rejected');
      if (!failed) { openLatestConversation(); return; }
      if (!isMounted()) return;
      const err = failed.reason || {};
      const refused = err.status >= 400 && err.status < 500;
      if (refused || attempt >= 3) {
        chat.loadingThreads = false;
        chat.loadingFriends = false;
        chat.loadingRequests = false;
        chat.threadsError = err.message || 'Check your connection and try again.';
        chat.startingUp = false;
        if (isMounted()) { renderThreads(); if (!chat.partner) renderMessages(); }
        return;
      }
      await wait(1000 * attempt);
      if (!isMounted()) return;
    }
  })();

  let refreshing = null;
  const refreshNow = () => {
    if (document.hidden || !isActiveNow()) return Promise.resolve();
    if (!refreshing) {
      refreshing = Promise.all([
        loadThreads(),
        loadMessages(false),
        loadFriendsAndRequests(),
        refreshPresence(),
      ])
        .catch(() => {})
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  };

  const onVisibility = () => {
    if (!document.hidden && isActiveNow()) refreshNow();
  };

  const stop = () => {
    clearInterval(chat.timer);
    chat.timer = null;
    clearTimeout(searchTimer);
    searchTimer = null;
    document.removeEventListener('visibilitychange', onVisibility);
  };

  const startPolling = () => {
    if (chat.timer || closed) return;
    chat.timer = setInterval(() => {
      if (closed) stop();
      else if (isActiveNow()) refreshNow();
    }, POLL_MS);
    document.addEventListener('visibilitychange', onVisibility);
  };

  startPolling();

  return {
    refresh: refreshNow,
    getPartnerId: () => (chat.partner ? chat.partner.id : null),
    async openPartner(partnerId) {
      const id = Number(partnerId);
      if (!id) return;
      const match = chat.friends.find((p) => p.id === id) || chat.threads.find((t) => t.id === id);
      if (match) {
        await openConversation(match);
      } else {
        await Promise.allSettled([loadFriendsAndRequests(), loadThreads()]);
        const late = chat.friends.find((p) => p.id === id) || chat.threads.find((t) => t.id === id);
        if (late) await openConversation(late);
      }
    },
    pause() {
      paused = true;
      closePanels();
      setHeadMenuOpen(false);
    },
    resume() {
      if (closed) return;
      paused = false;
      if (!chat.timer) startPolling();
      restoreScroll();
      refreshNow();
    },
    destroy() {
      closed = true;
      paused = true;
      stop();
      if (msgAbort) msgAbort.abort();
      revokePendingPreview(chat.file);
      chat.pending.forEach((p) => revokePendingPreview(p.file));
      closeEmojiPicker();
      closeGifPicker();
      closeImageViewer(true);
      root.innerHTML = '';
    },
  };
}

// ----------------------------------------------------------------------------
// 8. FULL PAGE LIFECYCLE ENTRY POINTS (called by app.js)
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

export function pauseChatView() {
  pageChat?.pause();
}

export function resumeChatView() {
  pageChat?.resume();
}

export function openChatPartner(partnerId) {
  return pageChat?.openPartner(partnerId);
}

export function destroyChatView() {
  if (pageChat) {
    pageChat.destroy();
    pageChat = null;
  }
}
