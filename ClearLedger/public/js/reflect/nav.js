// ============================================================================
// Reflect navigation + view motion
//   • Top pill: sliding highlight (clip-path, spring)  — "layoutId" behaviour
//   • Dock list: sliding highlight (translateY, spring)
//   • View transitions: exit -> swap -> spring enter (mode="wait")
//   • Chat: contact-row highlight morph, stream slide on contact change,
//           optimistic message spring-in
// ============================================================================
import { animate, stagger } from 'motion';

export const SPRING = { type: 'spring', stiffness: 320, damping: 30, mass: 0.8 };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const appState = () => window.ClearLedgerApp?.getState?.() || {};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// --------------------------------------------------------------------------
// Pill + vertical nav
// --------------------------------------------------------------------------
export function initNav(dock) {
  const pill = $('#rf-pill');
  const pillGlider = $('#rf-pill-glider');
  const items = $$('.rf-pill-item', pill);
  const vnav = $('#rf-vnav');
  const vGlider = $('#rf-vnav-glider');
  let placedPill = false;
  let placedV = false;

  const activeView = () => appState().activeView || $('#rf-vnav .nav-item.active')?.dataset.view || 'dashboard';

  function placePill(instant) {
    const view = activeView();
    const item = items.find((i) => i.dataset.group.split(' ').includes(view));
    items.forEach((i) => {
      const on = i === item;
      i.classList.toggle('is-active', on);
      if (on) i.setAttribute('aria-current', 'page'); else i.removeAttribute('aria-current');
    });
    const gw = pillGlider.offsetWidth;
    if (!gw) return;
    let clip;
    if (item) {
      const left = item.offsetLeft - 4;
      const right = gw - (left + item.offsetWidth);
      clip = `inset(0px ${right}px 0px ${left}px round 9999px)`;
    } else {
      clip = `inset(0px ${gw / 2}px 0px ${gw / 2}px round 9999px)`;
    }
    animate(pillGlider, { clipPath: clip }, instant || !placedPill || reduced() ? { duration: 0 } : SPRING);
    placedPill = true;
  }

  function placeV(instant) {
    const view = activeView();
    const item = $(`#rf-vnav .nav-item[data-view="${view}"]`);
    // Profile / Settings live outside the six dock links: clear the previous highlight.
    $$('#rf-vnav .nav-item').forEach((el) => {
      const on = el === item;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    if (!item) {
      animate(vGlider, { opacity: 0 }, { duration: instant ? 0 : 0.15 });
      return;
    }
    vGlider.style.height = `${item.offsetHeight}px`;
    const y = item.offsetTop;
    if (instant || !placedV || reduced()) {
      animate(vGlider, { y, opacity: 1 }, { duration: 0 });
    } else {
      animate(vGlider, { y, opacity: 1 }, SPRING);
    }
    placedV = true;
  }

  function sync(instant = false) {
    dock.dataset.view = activeView();
    placePill(instant);
    placeV(instant);
  }

  items.forEach((item) => {
    item.addEventListener('click', () => {
      const view = item.dataset.go;
      const btn = $(`#rf-vnav .nav-item[data-view="${view}"]`);
      if (btn) btn.click();
    });
  });

  new MutationObserver(() => sync()).observe(vnav, { subtree: true, attributes: true, attributeFilter: ['class'] });
  // profile / settings have no nav button; app.js changes the title in the same tick
  new MutationObserver(() => sync()).observe($('#page-title'), { childList: true, characterData: true, subtree: true });
  window.addEventListener('resize', () => sync(true), { passive: true });
  if (document.fonts?.ready) document.fonts.ready.then(() => sync(true));

  // chat badge mirrors onto the pill
  const badge = $('#nav-chat-badge');
  const dot = $('#rf-pill-dot');
  if (badge && dot) {
    const mirror = () => dot.classList.toggle('hidden', badge.classList.contains('hidden'));
    new MutationObserver(mirror).observe(badge, { attributes: true, attributeFilter: ['class'] });
    mirror();
  }

  return { sync };
}

// --------------------------------------------------------------------------
// View transition: exit (fast) -> run the real setView -> spring enter
// --------------------------------------------------------------------------
export function initViewTransitions() {
  const main = $('#main-content');
  let token = 0;

  window.__rfViewTransition = (_view, run) => {
    const mine = ++token;
    if (reduced() || $('#app-shell')?.classList.contains('hidden')) {
      run();
      return;
    }
    animate(main, { opacity: 0, y: -6, scale: 0.992 }, { duration: 0.11, ease: [0.4, 0, 1, 1] }).finished.then(() => {
      if (mine !== token) return;
      run();
      window.scrollTo(0, 0);
      animate(main, { opacity: [0, 1], y: [8, 0], scale: [0.99, 1] }, SPRING).finished.then(() => {
        if (mine === token) main.style.removeProperty('transform');
      });
    }).catch(() => { run(); });
  };
}

// --------------------------------------------------------------------------
// Chat motion
// --------------------------------------------------------------------------
export function initChatMotion() {
  const main = $('#main-content');
  let lastGliderY = null;
  let lastPartner = null;
  let busy = false;

  function syncThreadGlider() {
    const list = $('#chat-threads');
    if (!list) { lastGliderY = null; return; }
    const active = list.querySelector('.chat-thread.active');
    let g = list.querySelector(':scope > .rf-thread-glider');
    if (!active) { g?.remove(); lastGliderY = null; return; }
    busy = true;
    if (!g) {
      g = document.createElement('span');
      g.className = 'rf-thread-glider';
      g.setAttribute('aria-hidden', 'true');
      list.prepend(g);
    }
    const y = active.offsetTop;
    g.style.height = `${active.offsetHeight}px`;
    if (lastGliderY == null || reduced()) {
      animate(g, { y }, { duration: 0 });
    } else {
      animate(g, { y: [lastGliderY, y] }, SPRING);
    }
    lastGliderY = y;
    queueMicrotask(() => { busy = false; });

    const partner = active.dataset.id;
    if (partner !== lastPartner) {
      if (lastPartner != null && !reduced()) {
        const log = $('#chat-log');
        if (log) animate(log, { opacity: [0, 1], y: [10, 0] }, { type: 'spring', stiffness: 380, damping: 32, mass: 0.7 });
      }
      lastPartner = partner;
    }
  }

  // thread list: re-rendered with innerHTML by chat.js, so re-attach after each render
  const obs = new MutationObserver(() => { if (!busy) syncThreadGlider(); });
  const watchChat = () => {
    const list = $('#chat-threads');
    if (list && !list.__rfWatched) {
      list.__rfWatched = true;
      obs.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      syncThreadGlider();
    }
    const log = $('#chat-log');
    if (log && !log.__rfWatched) {
      log.__rfWatched = true;
      new MutationObserver((muts) => {
        if (reduced()) return;
        const fresh = [];
        muts.forEach((m) => m.addedNodes.forEach((n) => {
          if (n.nodeType === 1 && n.classList.contains('msg')) fresh.push(n);
        }));
        // bulk renders (opening a conversation) are skipped; single appends spring in
        if (fresh.length && fresh.length <= 3 && log.children.length > fresh.length) {
          animate(fresh, { opacity: [0, 1], y: [12, 0] }, SPRING);
        }
      }).observe(log, { childList: true });
    }
  };
  new MutationObserver(watchChat).observe(main, { childList: true, subtree: true });
  watchChat();
}

// --------------------------------------------------------------------------
// After a view paints: stagger its direct blocks in, count numbers up
// --------------------------------------------------------------------------
const COUNT_SELECTOR = '.verdict-primary, .verdict-metric-val, .budget-figure-amt, .payslip-total-bar strong, .profile-stat b';

function countUp(el) {
  if (el.dataset.rfCounted) return;
  const text = el.textContent.trim();
  const m = text.match(/^([^\d-]*?)(-?)([^\d-]*?)(\d[\d,]*(?:\.\d+)?)(.*)$/);
  if (!m) return;
  const [, pre, neg, pre2, num, post] = m;
  const target = Number(num.replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0) return;
  el.dataset.rfCounted = '1';
  el.setAttribute('data-rf-count', '');
  const decimals = (num.split('.')[1] || '').length;
  const fmt = (v) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  animate(0, target, {
    type: 'spring', stiffness: 90, damping: 20, mass: 0.9, restDelta: 0.01,
    onUpdate: (v) => { el.textContent = `${pre}${neg}${pre2}${fmt(Math.max(0, v))}${post}`; },
    onComplete: () => { el.textContent = text; },
  });
}

export function initViewPolish() {
  const main = $('#main-content');
  let pending = 0;
  new MutationObserver(() => {
    if (reduced()) return;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (main.classList.contains('is-loading')) return;
      const first = main.firstElementChild;
      if (!first || first.classList.contains('cl-load-shell') || first.dataset.rfStaggered) return;
      first.dataset.rfStaggered = '1';
      const blocks = [...first.children].filter((c) => c.nodeType === 1).slice(0, 10);
      if (blocks.length > 1 && !first.classList.contains('chat-shell')) {
        animate(blocks, { opacity: [0, 1], y: [8, 0] }, { ...SPRING, delay: stagger(0.045) });
      }
      $$(COUNT_SELECTOR, main).forEach(countUp);
    });
  }).observe(main, { childList: true });
}
