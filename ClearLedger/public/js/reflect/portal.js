// ============================================================================
// Reflect portal — greenish luminous arch, orbital rings, drifting dust,
// horizon flare and a spring-damped pointer parallax.
//
// Every moving layer is its own HTML element so the browser can promote it to a
// compositor layer: only transform / opacity are animated, never layout.
// ============================================================================
import { animate, motionValue } from 'motion';

const NS = 'http://www.w3.org/2000/svg';

// Deterministic PRNG so the sky looks the same on every load (no layout "jumps" between sessions).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARCH_PATH = 'M 40 322 A 560 300 0 0 1 1160 322';

const DEFS = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="rfArchStroke" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="1160" y2="0">
      <stop offset="0" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0" />
      <stop offset="0.07" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" />
      <stop offset="0.22" style="stop-color:hsl(calc(160 + var(--theme-shift, 0)) 84% 39%)" />
      <stop offset="0.38" style="stop-color:hsl(calc(147 + var(--theme-shift, 0)) 91% 58%)" />
      <stop offset="0.5" style="stop-color:hsl(calc(149 + var(--theme-shift, 0)) 100% 96%)" />
      <stop offset="0.62" style="stop-color:hsl(calc(147 + var(--theme-shift, 0)) 91% 58%)" />
      <stop offset="0.78" style="stop-color:hsl(calc(160 + var(--theme-shift, 0)) 84% 39%)" />
      <stop offset="0.93" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" />
      <stop offset="1" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="rfArchGlow" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="1160" y2="0">
      <stop offset="0" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0" />
      <stop offset="0.14" style="stop-color:hsl(calc(159 + var(--theme-shift, 0)) 85% 26%)" stop-opacity="0.7" />
      <stop offset="0.5" style="stop-color:hsl(calc(147 + var(--theme-shift, 0)) 91% 58%)" />
      <stop offset="0.86" style="stop-color:hsl(calc(159 + var(--theme-shift, 0)) 85% 26%)" stop-opacity="0.7" />
      <stop offset="1" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0" />
    </linearGradient>
    <radialGradient id="rfSky" gradientUnits="userSpaceOnUse" cx="600" cy="322" r="560" gradientTransform="translate(0 322) scale(1 0.56) translate(0 -322)">
      <stop offset="0" style="stop-color:hsl(calc(147 + var(--theme-shift, 0)) 91% 58%)" stop-opacity="0.3" />
      <stop offset="0.32" style="stop-color:hsl(calc(160 + var(--theme-shift, 0)) 84% 39%)" stop-opacity="0.13" />
      <stop offset="0.72" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0.07" />
      <stop offset="1" style="stop-color:hsl(calc(157 + var(--theme-shift, 0)) 84% 13%)" stop-opacity="0" />
    </radialGradient>
    <filter id="rfBlurXL" x="-20%" y="-90%" width="140%" height="260%"><feGaussianBlur stdDeviation="34" /></filter>
    <filter id="rfBlurM" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="12" /></filter>
    <filter id="rfBlurS" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="3.2" /></filter>
    <filter id="rfBlurXS" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="0.7" /></filter>
    <filter id="rfNode" x="-300%" y="-300%" width="700%" height="700%"><feGaussianBlur stdDeviation="3" /></filter>
  </defs>
</svg>`;

const ARCH_SKY = `<svg viewBox="0 0 1200 330" preserveAspectRatio="none"><path d="${ARCH_PATH} Z" fill="url(#rfSky)" /></svg>`;
const ARCH_BLOOM = `<svg viewBox="0 0 1200 330" preserveAspectRatio="none">
  <path d="${ARCH_PATH}" fill="none" stroke="url(#rfArchGlow)" stroke-width="86" stroke-linecap="round" filter="url(#rfBlurXL)" opacity="0.62" />
  <path d="${ARCH_PATH}" fill="none" stroke="url(#rfArchGlow)" stroke-width="30" stroke-linecap="round" filter="url(#rfBlurM)" opacity="0.8" />
</svg>`;
const ARCH_CORE = `<svg viewBox="0 0 1200 330" preserveAspectRatio="none">
  <path d="${ARCH_PATH}" fill="none" stroke="url(#rfArchStroke)" stroke-width="12" stroke-linecap="round" filter="url(#rfBlurS)" opacity="0.9" />
  <path d="${ARCH_PATH}" fill="none" stroke="url(#rfArchStroke)" stroke-width="4.5" stroke-linecap="round" filter="url(#rfBlurXS)" vector-effect="non-scaling-stroke" />
  <path d="M 56 322 A 544 286 0 0 1 1144 322" fill="none" stroke="#a7f3d0" stroke-width="1" opacity="0.22" vector-effect="non-scaling-stroke" />
  <path d="M 40 322 A 560 300 0 0 1 1160 322" fill="none" stroke="#eafff4" stroke-width="1.1" opacity="0.7" stroke-dasharray="1 0" vector-effect="non-scaling-stroke" />
</svg>`;

function buildOrbits() {
  const r = rng(7);
  const rings = [330, 410, 510, 630, 770];
  let svg = `<svg viewBox="0 0 1700 1700">`;
  rings.forEach((rad, i) => {
    svg += `<circle cx="850" cy="850" r="${rad}" fill="none" stroke="rgba(167,243,208,${(0.1 - i * 0.012).toFixed(3)})" stroke-width="1" vector-effect="non-scaling-stroke" />`;
    const nodes = 2 + (i % 2);
    for (let n = 0; n < nodes; n += 1) {
      const a = r() * Math.PI * 2;
      const x = 850 + Math.cos(a) * rad;
      const y = 850 + Math.sin(a) * rad;
      const big = r() > 0.55;
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${big ? 7 : 5}" fill="#34f58b" opacity="${big ? 0.55 : 0.35}" filter="url(#rfNode)" />`;
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${big ? 2.2 : 1.5}" fill="#eafff4" opacity="${big ? 0.95 : 0.7}" />`;
    }
  });
  return `${svg}</svg>`;
}

function buildStars() {
  const r = rng(23);
  let out = `<svg width="100%" height="100%" preserveAspectRatio="none">`;
  for (let i = 0; i < 72; i += 1) {
    const x = (r() * 100).toFixed(2);
    const y = (r() * 78).toFixed(2);
    const rad = r() > 0.9 ? 1.3 : r() > 0.5 ? 0.9 : 0.6;
    const op = (0.1 + r() * 0.34).toFixed(2);
    out += `<circle cx="${x}%" cy="${y}%" r="${rad}" fill="${r() > 0.7 ? '#a7f3d0' : '#cfe3d7'}" opacity="${op}" />`;
  }
  return `${out}</svg>`;
}

export function createPortal(stage, { reducedMotion = false } = {}) {
  stage.innerHTML = `
    ${DEFS}
    <div class="rf-px" data-depth="1.5" style="pointer-events:none">${buildStars().replace('<svg', '<svg style="position:absolute;inset:0"')}</div>
    <div class="rf-px" data-depth="3"><div class="rf-orbits">${buildOrbits()}</div></div>
    <div class="rf-arch-wrap">
      <div class="rf-px" data-depth="6">
        <div class="rf-layer rf-arch-sky">${ARCH_SKY}</div>
        <div class="rf-layer rf-arch-bloom">${ARCH_BLOOM}</div>
        <div class="rf-layer rf-arch-core">${ARCH_CORE}</div>
      </div>
    </div>
    <div class="rf-px" data-depth="4"><div class="rf-dust-field" id="rf-dust"></div></div>
    <div class="rf-horizon">
      <div class="rf-px" data-depth="8">
        <div class="rf-layer rf-horizon-bloom"></div>
        <div class="rf-layer rf-horizon-flare"></div>
        <div class="rf-layer rf-horizon-line"></div>
      </div>
    </div>`;

  // ---- dust rising along the arch curve (positions recomputed on resize) ------------------
  const dust = stage.querySelector('#rf-dust');
  const archWrap = stage.querySelector('.rf-arch-wrap');
  const specks = [];
  const r = rng(91);
  const COUNT = 26;
  for (let i = 0; i < COUNT; i += 1) {
    const el = document.createElement('i');
    el.className = 'rf-speck';
    const d = 7 + r() * 8;
    el.style.setProperty('--d', `${d.toFixed(2)}s`);
    el.style.setProperty('--delay', `${(-r() * d).toFixed(2)}s`);
    el.style.setProperty('--dx', `${((r() - 0.5) * 34).toFixed(1)}px`);
    el.style.setProperty('--dy', `${-(46 + r() * 110).toFixed(0)}px`);
    el.style.setProperty('--o', (0.35 + r() * 0.5).toFixed(2));
    if (r() > 0.7) { el.style.width = el.style.height = '3px'; }
    dust.appendChild(el);
    specks.push({ el, t: 0.04 + r() * 0.92 });
  }
  function layoutDust() {
    const w = archWrap.getBoundingClientRect().width || 1180;
    const rx = w * (560 / 1200);
    const ry = w * (300 / 1200);
    specks.forEach(({ el, t }) => {
      const a = Math.PI * (1 + t);
      el.style.left = `${(Math.cos(a) * rx).toFixed(1)}px`;
      el.style.top = `${(Math.sin(a) * ry).toFixed(1)}px`;
    });
  }
  layoutDust();
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(layoutDust);
  }, { passive: true });

  // ---- spring-damped pointer parallax (3–8px, depth-weighted) -----------------------------
  const layers = [...stage.querySelectorAll('.rf-px[data-depth]')].map((el) => ({ el, depth: Number(el.dataset.depth) }));
  const mx = motionValue(0);
  const my = motionValue(0);
  let enabled = !reducedMotion;
  let raf = 0;
  const paint = () => {
    raf = 0;
    const x = mx.get();
    const y = my.get();
    layers.forEach(({ el, depth }) => {
      el.style.transform = `translate3d(${(x * depth).toFixed(2)}px, ${(y * depth * 0.7).toFixed(2)}px, 0)`;
    });
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
  mx.on('change', schedule);
  my.on('change', schedule);

  const spring = { type: 'spring', stiffness: 70, damping: 15, mass: 0.8 };
  return {
    setEnabled(on) {
      enabled = on && !reducedMotion;
      if (!enabled) { animate(mx, 0, spring); animate(my, 0, spring); }
    },
  };
}
