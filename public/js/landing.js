// ============================================================================
// ClearLedger — Landing interactions
// Purely presentational. Auth itself is still handled by app.js: these helpers
// just click the existing tab / demo buttons so every original handler runs.
// ============================================================================
(function () {
  const screen = document.getElementById('auth-screen');
  if (!screen) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function scrollToEl(sel) {
    const el = document.querySelector(sel);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - (sel === '#lp-top' ? 0 : 20);
    window.scrollTo({ top: sel === '#lp-top' ? 0 : top, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  screen.addEventListener('click', (e) => {
    const scrollBtn = e.target.closest('[data-lp-scroll]');
    if (scrollBtn) {
      e.preventDefault();
      scrollToEl(scrollBtn.getAttribute('data-lp-scroll'));
      return;
    }

    const authBtn = e.target.closest('[data-lp-auth]');
    if (authBtn) {
      e.preventDefault();
      const mode = authBtn.getAttribute('data-lp-auth') === 'register' ? 'register' : 'login';
      scrollToEl('#get-started');
      // Reuse the original tab handler (swaps forms, titles, focuses first field)
      const tab = screen.querySelector(`.auth-tab[data-auth-tab="${mode}"]`);
      if (tab) setTimeout(() => tab.click(), reduceMotion ? 0 : 350);
      return;
    }

    if (e.target.closest('[data-lp-demo]')) {
      e.preventDefault();
      document.getElementById('demo-login-btn')?.click();
    }
  });

  // ---- Feature carousel ----------------------------------------------------
  const track = document.getElementById('lp-track');
  const prev = document.getElementById('lp-prev');
  const next = document.getElementById('lp-next');
  if (track && prev && next) {
    const step = () => {
      const card = track.querySelector('.lp-fcard');
      return card ? card.getBoundingClientRect().width : track.clientWidth * 0.8;
    };
    const sync = () => {
      const max = track.scrollWidth - track.clientWidth - 2;
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft >= max;
    };
    prev.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: reduceMotion ? 'auto' : 'smooth' }));
    next.addEventListener('click', () => track.scrollBy({ left: step(), behavior: reduceMotion ? 'auto' : 'smooth' }));
    track.addEventListener('scroll', sync, { passive: true });
    track.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') next.click();
      if (e.key === 'ArrowLeft') prev.click();
    });
    window.addEventListener('resize', sync);
    sync();
  }
})();
