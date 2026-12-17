// Reflect shell bootstrap: portal, nav, right rail, command palette,
// boot hydration skeletons and delegated micro-interactions.
import { animate, stagger } from 'motion';
import { createPortal } from './portal.js';
import { initNav, initViewTransitions, initChatMotion, initViewPolish, SPRING } from './nav.js';
import { initRail } from './rail.js';
import { initPalette } from './palette.js';

const $ = (s, r = document) => r.querySelector(s);
const shell = $('#app-shell');
const dock = $('#rf-dock');
const main = $('#main-content');
const bootEl = $('#rf-boot');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Stale "collapsed sidebar" preference would make the brand button toggle instead of navigate.
shell.classList.remove('sidebar-collapsed');

const portal = createPortal($('#rf-stage'), { reducedMotion: reduced });
const nav = initNav(dock);
const rail = initRail();
initPalette();
initViewTransitions();
initChatMotion();
initViewPolish();

// ---------------------------------------------------------------------------
// Mobile nav drawer: the dock's backdrop-filter + overflow make it the
// containing block and stacking context for fixed children, which would trap
// the drawer below #sidebar-backdrop. Reparent it to the shell while open.
// ---------------------------------------------------------------------------
(function initMobileDrawerPortal() {
  const sidebar = $('#sidebar');
  const backdrop = $('#sidebar-backdrop');
  if (!sidebar || !backdrop || !dock) return;
  const mq = window.matchMedia('(max-width: 900px)');
  const homeNext = sidebar.nextElementSibling;
  let restoreTimer = 0;

  const home = () => {
    if (sidebar.parentElement !== dock) {
      dock.insertBefore(sidebar, homeNext && homeNext.parentElement === dock ? homeNext : dock.firstElementChild);
    }
    sidebar.style.removeProperty('transform');
  };

  const place = (animateIn) => {
    const open = sidebar.classList.contains('open');
    if (mq.matches && open) {
      window.clearTimeout(restoreTimer);
      if (sidebar.parentElement !== shell) {
        if (animateIn && !reduced) {
          sidebar.style.transform = 'translateX(-102%)';
          shell.insertBefore(sidebar, backdrop);
          requestAnimationFrame(() => requestAnimationFrame(() => sidebar.style.removeProperty('transform')));
        } else {
          shell.insertBefore(sidebar, backdrop);
          sidebar.style.removeProperty('transform');
        }
      }
      return;
    }
    if (sidebar.parentElement === shell) {
      window.clearTimeout(restoreTimer);
      restoreTimer = window.setTimeout(() => {
        if (mq.matches && sidebar.classList.contains('open')) return;
        home();
      }, mq.matches && !reduced ? 300 : 0);
    }
  };

  new MutationObserver(() => place(true)).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
  mq.addEventListener?.('change', () => place(false));
})();

// ---------------------------------------------------------------------------
// Ambient effects toggle (replaces the old theme toggle in the top bar)
// ---------------------------------------------------------------------------
const fxBtn = $('#theme-toggle-btn');
const fxOn = () => localStorage.getItem('cl_rf_fx') !== 'off';
function applyFx() {
  const on = fxOn();
  shell.dataset.fx = on ? 'on' : 'off';
  fxBtn.setAttribute('aria-pressed', String(on));
  portal.setEnabled(on);
}
fxBtn.addEventListener('click', () => { localStorage.setItem('cl_rf_fx', fxOn() ? 'off' : 'on'); applyFx(); });
applyFx();

// ---------------------------------------------------------------------------
// First name next to the avatar
// ---------------------------------------------------------------------------
const nameSrc = $('#user-display-name');
const syncName = () => { $('#rf-login-name').textContent = (nameSrc.textContent || 'Account').trim().split(/\s+/)[0]; };
new MutationObserver(syncName).observe(nameSrc, { childList: true, characterData: true, subtree: true });
syncName();

// ---------------------------------------------------------------------------
// Boot hydration skeleton (#rf-boot + rail calendar skeleton)
// ---------------------------------------------------------------------------
function dashboardSkeletonHTML() {
  const bars = [38, 66, 46, 82, 56, 100, 40, 70, 60, 94, 52, 76];
  return `<div class="rf-boot-kpis">
      ${[72, 58, 66].map((w) => `<div class="rf-boot-card">
        <span class="rf-skel" style="width:42%;height:11px"></span>
        <span class="rf-skel" style="width:${w}%;height:24px"></span>
      </div>`).join('')}
    </div>
    <div class="rf-boot-card" style="flex:1;min-height:0">
      <div class="rf-boot-row">
        <span class="rf-skel" style="width:140px;height:12px"></span>
        <span class="rf-skel" style="width:74px;height:11px;margin-left:auto"></span>
      </div>
      <div class="rf-boot-spark" style="height:auto;flex:1;min-height:120px">
        ${bars.map((h) => `<span class="rf-skel" style="height:${h}%"></span>`).join('')}
      </div>
    </div>`;
}

function chatSkeletonHTML() {
  return `<div class="rf-boot-chat">
    <div class="rf-boot-card">
      <span class="rf-skel" style="width:42%;height:14px"></span>
      <span class="rf-skel" style="width:100%;height:32px;border-radius:10px"></span>
      ${[0, 1, 2, 3].map((i) => `<div class="rf-boot-row" style="padding:4px 0">
        <span class="rf-skel round" style="width:34px;height:34px;flex:none"></span>
        <span class="rf-boot-lines">
          <span class="rf-skel" style="width:${54 + (i % 2) * 14}%;height:11px"></span>
          <span class="rf-skel" style="width:${38 + i * 6}%;height:9px"></span>
        </span>
      </div>`).join('')}
    </div>
    <div class="rf-boot-chat-col">
      <div class="rf-boot-card" style="flex:none;gap:10px">
        <div class="rf-boot-row"><span class="rf-skel" style="width:34%;height:12px"></span></div>
        <span class="rf-skel" style="width:62%;height:34px;border-radius:12px"></span>
        <span class="rf-skel" style="width:48%;height:34px;border-radius:12px;align-self:flex-end"></span>
      </div>
      <div class="rf-boot-card">
        <div class="rf-boot-row">
          <span class="rf-skel" style="width:42%;height:12px"></span>
          <span class="rf-skel" style="width:56px;height:20px;border-radius:9999px;margin-left:auto"></span>
        </div>
        <div class="rf-boot-pay-grid">
          ${[0, 1, 2, 3].map(() => `<div class="rf-boot-lines">
            <span class="rf-skel" style="width:46%;height:9px"></span>
            <span class="rf-skel" style="width:78%;height:11px"></span>
          </div>`).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

let hydrationToken = 0;
let hydrating = false;

function staggerCenter() {
  const first = main?.firstElementChild;
  if (!first) return;
  if (first.classList.contains('chat-shell')) return;
  const blocks = [...first.children].filter((c) => c.nodeType === 1).slice(0, 10);
  if (blocks.length) animate(blocks, { opacity: [0, 1], y: [8, 0] }, { ...SPRING, delay: stagger(0.045) });
}

function endHydrationVisual(token) {
  rail.endHydration();
  if (!bootEl || !bootEl.classList.contains('is-on')) return;
  const reveal = () => {
    if (token !== hydrationToken || hydrating) return;
    bootEl.classList.remove('is-on');
    bootEl.innerHTML = '';
    bootEl.style.opacity = '';
    if (!reduced) staggerCenter();
  };
  if (reduced) { reveal(); return; }
  animate(bootEl, { opacity: 0 }, { duration: 0.24, ease: 'easeOut' }).finished.then(reveal).catch(reveal);
}

function startHydration() {
  if (!bootEl) return;
  const view = window.ClearLedgerApp?.getState?.()?.activeView || 'dashboard';
  const token = ++hydrationToken;
  bootEl.innerHTML = view === 'chat' ? chatSkeletonHTML() : dashboardSkeletonHTML();
  bootEl.style.opacity = '1';
  bootEl.classList.add('is-on');
  rail.beginHydration();
  hydrating = true;

  const startedAt = performance.now();
  const minMs = 850;
  const maxMs = 1600;
  const tick = () => {
    if (token !== hydrationToken || !hydrating) return;
    const elapsed = performance.now() - startedAt;
    if (elapsed >= minMs && (rail.hasData() || elapsed >= maxMs)) {
      hydrating = false;
      endHydrationVisual(token);
      return;
    }
    window.setTimeout(tick, 70);
  };
  window.setTimeout(tick, 70);
}

// Dock entrance + hydration whenever the app shell is revealed (sign-in)
let wasHidden = shell.classList.contains('hidden');
new MutationObserver(() => {
  const hidden = shell.classList.contains('hidden');
  if (wasHidden && !hidden) {
    nav.sync(true);
    if (!reduced) animate(dock, { opacity: [0, 1], y: [24, 0] }, SPRING);
    startHydration();
  } else if (!wasHidden && hidden) {
    // Signing out: cancel a pending hydration fade so the next sign-in starts clean.
    hydrationToken += 1;
    hydrating = false;
    if (bootEl) {
      bootEl.classList.remove('is-on');
      bootEl.innerHTML = '';
      bootEl.style.opacity = '';
    }
  }
  wasHidden = hidden;
}).observe(shell, { attributes: true, attributeFilter: ['class'] });

// ---------------------------------------------------------------------------
// Micro-interactions: hover / tap springs on buttons, hover lift on payroll cards
// ---------------------------------------------------------------------------
(function initMicroInteractions() {
  if (reduced) return;

  const SCALE_SEL = '.btn, .rf-quick, .rf-icon-btn';
  const isDisabled = (el) => Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true' || el.dataset.clBusy === '1';
  const fromEl = (e, sel) => (e.target instanceof Element ? e.target.closest(sel) : null);
  const inside = (el, node) => node instanceof Node && el.contains(node);

  let hovered = null;
  let pressed = null;

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = fromEl(e, SCALE_SEL);
    if (!el || el === hovered || isDisabled(el) || inside(el, e.relatedTarget)) return;
    hovered = el;
    if (el !== pressed) animate(el, { scale: 1.02 }, SPRING);
  });

  document.addEventListener('pointerout', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const el = fromEl(e, SCALE_SEL);
    if (!el || el !== hovered || inside(el, e.relatedTarget)) return;
    hovered = null;
    if (el !== pressed) animate(el, { scale: 1 }, SPRING);
  });

  document.addEventListener('pointerdown', (e) => {
    const el = fromEl(e, SCALE_SEL);
    if (!el || isDisabled(el)) return;
    pressed = el;
    animate(el, { scale: 0.97 }, { ...SPRING, stiffness: 520, damping: 32 });
  });

  const release = (e) => {
    if (!pressed) return;
    const el = pressed;
    pressed = null;
    const stillHover = e?.pointerType === 'mouse' && hovered === el;
    animate(el, { scale: stillHover ? 1.02 : 1 }, SPRING);
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  // Payroll card hover lift (rail records + chat bubbles).
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const card = fromEl(e, '.rf-pay');
    if (!card || inside(card, e.relatedTarget)) return;
    animate(card, { y: -2 }, SPRING);
  });
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const card = fromEl(e, '.rf-pay');
    if (!card || inside(card, e.relatedTarget)) return;
    animate(card, { y: 0 }, SPRING);
  });
})();
