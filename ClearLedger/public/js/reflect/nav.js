// ============================================================================
// Sidebar navigation state
//   Keeps the active item, aria-current and the layout's data-view in sync with
//   the router in app.js. Profile / Settings have no nav item, so the active
//   highlight is simply cleared for them.
// ============================================================================

export const SPRING = { type: 'spring', stiffness: 320, damping: 30, mass: 0.8 };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const appState = () => window.ClearLedgerApp?.getState?.() || {};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function initNav(dock) {
  const vnav = $('#rf-vnav');

  const activeView = () => appState().activeView || $('#rf-vnav .nav-item.active')?.dataset.view || 'dashboard';

  function placeV() {
    const view = activeView();
    $$('#rf-vnav .nav-item').forEach((el) => {
      const on = el.dataset.view === view;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }

  function sync() {
    dock.dataset.view = activeView();
    placeV();
  }

  new MutationObserver(() => sync()).observe(vnav, { subtree: true, attributes: true, attributeFilter: ['class'] });
  // profile / settings have no nav button; app.js changes the title in the same tick
  new MutationObserver(() => sync()).observe($('#page-title'), { childList: true, characterData: true, subtree: true });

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
