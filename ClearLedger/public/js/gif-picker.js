// ============================================================================
// ClearLedger — GIPHY GIF Picker Popover
// Calls /api/chat/gifs (server-proxied GIPHY Trending & Search API) with
// built-in curated GIPHY CDN fallback reactions + category chips.
// ============================================================================
import { escapeHtml } from './api.js';

const RECENT_GIF_KEY = 'cl_gif_recent_v1';
const MAX_RECENT_GIFS = 12;

const QUICK_CATEGORIES = [
  { id: 'trending', label: 'Trending', query: '' },
  { id: 'happy', label: 'Happy', query: 'happy celebrate' },
  { id: 'lol', label: 'LOL', query: 'laughing lol' },
  { id: 'thumbsup', label: 'Agree', query: 'thumbs up nod yes' },
  { id: 'money', label: 'Payday', query: 'money payday rich' },
  { id: 'wow', label: 'Shocked', query: 'mind blown shocked' },
  { id: 'love', label: 'Love', query: 'heart love thank you' },
  { id: 'sad', label: 'Sad', query: 'sad crying facepalm' },
];

const FALLBACK_GIFS = [
  { id: 'f1', title: 'Thumbs Up', tags: 'agree yes ok thumbsup approve', preview: 'https://media.giphy.com/media/111ebonMs90YLu/200w.gif', url: 'https://media.giphy.com/media/111ebonMs90YLu/giphy.gif' },
  { id: 'f2', title: 'Applause', tags: 'clap bravo happy celebrate', preview: 'https://media.giphy.com/media/l3q2XhfQ8oCkm1Ts4/200w.gif', url: 'https://media.giphy.com/media/l3q2XhfQ8oCkm1Ts4/giphy.gif' },
  { id: 'f3', title: 'Mind Blown', tags: 'wow shocked mind blown', preview: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/200w.gif', url: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif' },
  { id: 'f4', title: 'Make It Rain', tags: 'money payday rich cash', preview: 'https://media.giphy.com/media/3o6gDWzmAzrpi5DQU8/200w.gif', url: 'https://media.giphy.com/media/3o6gDWzmAzrpi5DQU8/giphy.gif' },
  { id: 'f5', title: 'Laughing', tags: 'lol haha funny laughing', preview: 'https://media.giphy.com/media/10JhviFuU2gWD6/200w.gif', url: 'https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif' },
  { id: 'f6', title: 'Celebration', tags: 'party happy celebrate yay', preview: 'https://media.giphy.com/media/artj92V8o75VPL7AeQ/200w.gif', url: 'https://media.giphy.com/media/artj92V8o75VPL7AeQ/giphy.gif' },
  { id: 'f7', title: 'Thank You', tags: 'love thanks grateful heart', preview: 'https://media.giphy.com/media/3oEdva9BUHPIs2SkGk/200w.gif', url: 'https://media.giphy.com/media/3oEdva9BUHPIs2SkGk/giphy.gif' },
  { id: 'f8', title: 'Facepalm', tags: 'sad smh facepalm sigh', preview: 'https://media.giphy.com/media/WrNfErHio7ZAc/200w.gif', url: 'https://media.giphy.com/media/WrNfErHio7ZAc/giphy.gif' },
  { id: 'f9', title: 'Nodding Yes', tags: 'agree yes nod ok', preview: 'https://media.giphy.com/media/NEvPzZ8bd1V4Y/200w.gif', url: 'https://media.giphy.com/media/NEvPzZ8bd1V4Y/giphy.gif' },
  { id: 'f10', title: 'Counting Cash', tags: 'money payday salary rich', preview: 'https://media.giphy.com/media/67ThRZlYBvibtdF9JH/200w.gif', url: 'https://media.giphy.com/media/67ThRZlYBvibtdF9JH/giphy.gif' },
  { id: 'f11', title: 'Excited Dance', tags: 'happy party dance yay', preview: 'https://media.giphy.com/media/blSTtZehjAZ8I/200w.gif', url: 'https://media.giphy.com/media/blSTtZehjAZ8I/giphy.gif' },
  { id: 'f12', title: 'Crying', tags: 'sad cry sob', preview: 'https://media.giphy.com/media/OPU6wzx8JrHna/200w.gif', url: 'https://media.giphy.com/media/OPU6wzx8JrHna/giphy.gif' },
];

let activeGifPopover = null;
let activeGifCleanup = null;

function readRecentGifs() {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_GIF_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(0, MAX_RECENT_GIFS) : [];
  } catch {
    return [];
  }
}

function saveRecentGif(gif) {
  try {
    const next = readRecentGifs().filter((g) => g.url !== gif.url);
    next.unshift({ id: gif.id, title: gif.title, preview: gif.preview, url: gif.url });
    localStorage.setItem(RECENT_GIF_KEY, JSON.stringify(next.slice(0, MAX_RECENT_GIFS)));
  } catch { /* ignore */ }
}

function positionPopover(popover, anchor) {
  const rect = anchor.getBoundingClientRect();
  const popW = popover.offsetWidth || 368;
  const popH = popover.offsetHeight || 430;
  const margin = 10;

  let top = rect.top - popH - 10;
  if (top < margin) top = rect.bottom + 10;
  if (top + popH > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - popH - margin);
  }

  let left = rect.left - 8;
  if (left + popW > window.innerWidth - margin) {
    left = window.innerWidth - popW - margin;
  }
  if (left < margin) left = margin;

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
}

export function isGifPickerOpen() {
  return Boolean(activeGifPopover && activeGifPopover.isConnected);
}

export function closeGifPicker() {
  if (activeGifCleanup) {
    const fn = activeGifCleanup;
    activeGifCleanup = null;
    fn();
  }
  if (activeGifPopover) {
    activeGifPopover.remove();
    activeGifPopover = null;
  }
}

async function fetchGifs(query, signal) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  params.set('limit', '24');

  try {
    const res = await fetch(`/api/chat/gifs?${params.toString()}`, {
      credentials: 'same-origin',
      signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.items) && data.items.length) {
        return { items: data.items, live: Boolean(data.live) };
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') throw err;
  }

  const q = (query || '').trim().toLowerCase();
  const items = q
    ? FALLBACK_GIFS.filter((g) => g.title.toLowerCase().includes(q) || g.tags.includes(q))
    : FALLBACK_GIFS;
  return { items: items.length ? items : FALLBACK_GIFS, live: false };
}

export function openGifPicker({ anchor, onSelect, onClose } = {}) {
  if (!anchor) return false;
  if (activeGifPopover && activeGifPopover._anchor === anchor) {
    closeGifPicker();
    return false;
  }
  closeGifPicker();

  let abortCtrl = null;
  let debounceTimer = 0;

  const popover = document.createElement('div');
  popover.className = 'cl-gif-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'GIF picker');
  popover._anchor = anchor;

  popover.innerHTML = `
    <div class="cl-gp-header">
      <input type="search" class="cl-gp-search" placeholder="Search GIPHY..." aria-label="Search GIFs" autocomplete="off" />
    </div>
    <div class="cl-gp-cats" role="tablist" aria-label="GIF categories">
      ${QUICK_CATEGORIES.map((c, idx) => `
        <button type="button" class="cl-gp-cat${idx === 0 ? ' is-active' : ''}" data-cat="${c.id}" data-q="${escapeHtml(c.query)}" role="tab" aria-selected="${idx === 0}">${escapeHtml(c.label)}</button>
      `).join('')}
    </div>
    <div class="cl-gp-body"></div>
    <div class="cl-gp-footer">
      <span class="cl-gp-status">Powered by GIPHY</span>
    </div>
  `;

  document.body.appendChild(popover);
  activeGifPopover = popover;

  const searchEl = popover.querySelector('.cl-gp-search');
  const bodyEl = popover.querySelector('.cl-gp-body');
  const statusEl = popover.querySelector('.cl-gp-status');
  const catBtns = Array.from(popover.querySelectorAll('.cl-gp-cat'));

  function setCat(id) {
    catBtns.forEach((btn) => {
      const on = btn.dataset.cat === id;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }

  async function load(query) {
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = new AbortController();

    bodyEl.innerHTML = `
      <div class="cl-gp-grid">
        ${Array.from({ length: 8 }, () => '<div class="cl-gp-skeleton"></div>').join('')}
      </div>
    `;

    try {
      const { items, live } = await fetchGifs(query, abortCtrl.signal);
      statusEl.textContent = live
        ? 'Powered by GIPHY'
        : 'Starter Pack · Set GIPHY_API_KEY for millions of live GIFs';

      if (!items.length) {
        bodyEl.innerHTML = `<div class="cl-ep-empty">No GIFs found for "${escapeHtml(query)}"</div>`;
        return;
      }

      bodyEl.innerHTML = `
        <div class="cl-gp-grid">
          ${items.map((g) => `
            <button type="button" class="cl-gp-item" data-url="${escapeHtml(g.url)}" data-preview="${escapeHtml(g.preview)}" data-title="${escapeHtml(g.title || 'GIF')}" title="${escapeHtml(g.title || 'Send GIF')}">
              <img src="${escapeHtml(g.preview)}" alt="${escapeHtml(g.title || 'GIF')}" loading="lazy" decoding="async" onerror="this.style.opacity='0.2'; this.style.objectFit='contain';" />
            </button>
          `).join('')}
        </div>
      `;
    } catch (err) {
      if (err.name !== 'AbortError') {
        bodyEl.innerHTML = `<div class="cl-ep-empty">Couldn't load GIFs right now.</div>`;
      }
    }
  }

  positionPopover(popover, anchor);
  searchEl.focus({ preventScroll: true });
  load('');

  searchEl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    const val = searchEl.value.trim();
    debounceTimer = setTimeout(() => {
      if (val) setCat('');
      else setCat('trending');
      load(val);
    }, 260);
  });

  popover.addEventListener('click', (e) => {
    const cat = e.target.closest('.cl-gp-cat');
    if (cat) {
      setCat(cat.dataset.cat);
      searchEl.value = '';
      load(cat.dataset.q || '');
      return;
    }

    const item = e.target.closest('.cl-gp-item');
    if (item) {
      const gif = {
        id: item.dataset.url,
        url: item.dataset.url,
        preview: item.dataset.preview,
        title: item.dataset.title || 'GIF',
      };
      saveRecentGif(gif);
      onSelect?.(gif);
      closeGifPicker();
    }
  });

  const onOutside = (e) => {
    if (!popover.contains(e.target) && !anchor.contains(e.target)) closeGifPicker();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeGifPicker();
      anchor.focus();
    }
  };
  const onReposition = () => {
    if (!anchor.isConnected) {
      closeGifPicker();
      return;
    }
    positionPopover(popover, anchor);
  };

  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onReposition);
  window.addEventListener('scroll', onReposition, true);

  activeGifCleanup = () => {
    clearTimeout(debounceTimer);
    if (abortCtrl) abortCtrl.abort();
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    onClose?.();
  };

  return true;
}
