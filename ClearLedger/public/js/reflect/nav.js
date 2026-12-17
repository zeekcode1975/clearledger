// ============================================================================
// Reflect navigation + view motion
//   • Top pill: sliding highlight (clip-path, spring)  — "layoutId" behaviour
//   • Dock list: sliding highlight (translateY, spring)
// ============================================================================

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

  const activeView = () => appState().activeView || $('#rf-vnav .nav-item.active')?.dataset.view || 'dashboard';

  function placePill() {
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
    pillGlider.style.clipPath = clip;
  }

  function placeV() {
    const view = activeView();
    const item = $(`#rf-vnav .nav-item[data-view="${view}"]`);
    // Profile / Settings live outside the six dock links: clear the previous highlight.
    $$('#rf-vnav .nav-item').forEach((el) => {
      const on = el === item;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    if (!item) {
      vGlider.style.opacity = '0';
      return;
    }
    vGlider.style.height = `${item.offsetHeight}px`;
    vGlider.style.transform = `translateY(${item.offsetTop}px)`;
    vGlider.style.opacity = '1';
  }

  function sync() {
    dock.dataset.view = activeView();
    placePill();
    placeV();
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
  window.addEventListener('resize', () => sync(), { passive: true });
  if (document.fonts?.ready) document.fonts.ready.then(() => sync());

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
  // Tabs switch instantly: no fade or slide between views.
  window.__rfViewTransition = (_view, run) => {
    run();
    window.scrollTo(0, 0);
  };
}
