// ============================================================================
// ClearLedger — Theme & 60-30-10 Color-Theory Appearance Engine
// ============================================================================
const THEME_KEY = 'cl_theme_v2';
const APPEARANCE_KEY = 'cl_appearance_v6';
const LEGACY_APPEARANCE_KEY = 'cl_appearance_v5';

export const BACKGROUND_STYLES = [
  { id: 'blackhole', name: 'Black hole' },
  { id: 'geometry',  name: 'Geometry' },
  { id: 'neon',      name: 'Neon city' },
];

// Small previews for the Settings picker (drawn with the active theme accent)
const BG_THUMBS = {"blackhole": "<svg viewBox=\"0 0 100 58\" preserveAspectRatio=\"xMidYMid slice\"><defs><radialGradient id=\"tbH\" cx=\".62\" cy=\".5\" r=\".6\"><stop offset=\"0\" style=\"stop-color:var(--accent);stop-opacity:.5\"/><stop offset=\"1\" style=\"stop-color:var(--accent);stop-opacity:0\"/></radialGradient></defs><rect width=\"100\" height=\"58\" fill=\"url(#tbH)\"/><ellipse cx=\"62\" cy=\"29\" rx=\"30\" ry=\"6\" fill=\"none\" style=\"stroke:var(--accent-hover)\" stroke-width=\"2.4\" transform=\"rotate(-14 62 29)\"/><circle cx=\"62\" cy=\"29\" r=\"11\" fill=\"#000\" style=\"stroke:var(--accent-hover)\" stroke-width=\"1.2\"/><path d=\"M32 29A30 6 0 0 0 92 29\" fill=\"none\" style=\"stroke:var(--accent-hover)\" stroke-width=\"2.4\" transform=\"rotate(-14 62 29)\"/><circle cx=\"14\" cy=\"12\" r=\".8\" fill=\"#fff\" opacity=\".6\"/><circle cx=\"30\" cy=\"46\" r=\".8\" fill=\"#fff\" opacity=\".5\"/><circle cx=\"88\" cy=\"9\" r=\".8\" fill=\"#fff\" opacity=\".6\"/></svg>", "geometry": "<svg viewBox=\"0 0 100 58\" preserveAspectRatio=\"xMidYMid slice\" fill=\"none\"><polygon points=\"62,6 90,52 34,52\" style=\"stroke:var(--accent);fill:var(--accent)\" fill-opacity=\".16\" stroke-width=\"1.6\"/><polygon points=\"62,20 76,44 48,44\" style=\"stroke:var(--accent-hover)\" stroke-width=\"1.2\"/><polygon points=\"22,8 34,15 34,29 22,36 10,29 10,15\" style=\"stroke:var(--accent)\" stroke-width=\"1.4\"/><circle cx=\"22\" cy=\"44\" r=\"8\" style=\"stroke:var(--accent-hover)\" stroke-width=\"1.2\"/><rect x=\"74\" y=\"8\" width=\"14\" height=\"14\" style=\"stroke:var(--accent)\" stroke-width=\"1.2\" transform=\"rotate(20 81 15)\"/></svg>", "neon": "<svg viewBox=\"0 0 100 58\" preserveAspectRatio=\"xMidYMax slice\" fill=\"none\"><defs><linearGradient id=\"tnS\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" style=\"stop-color:var(--accent);stop-opacity:0\"/><stop offset=\"1\" style=\"stop-color:var(--accent-hover);stop-opacity:.45\"/></linearGradient></defs><rect width=\"100\" height=\"58\" fill=\"url(#tnS)\"/><g style=\"stroke:var(--accent-hover);fill:var(--bg-canvas)\" stroke-width=\"1.2\"><rect x=\"4\" y=\"30\" width=\"14\" height=\"28\"/><rect x=\"20\" y=\"18\" width=\"12\" height=\"40\"/><rect x=\"34\" y=\"34\" width=\"14\" height=\"24\"/><rect x=\"50\" y=\"10\" width=\"13\" height=\"48\"/><rect x=\"65\" y=\"26\" width=\"14\" height=\"32\"/><rect x=\"81\" y=\"36\" width=\"15\" height=\"22\"/></g><g style=\"fill:var(--accent-hover)\"><rect x=\"8\" y=\"35\" width=\"3\" height=\"3\"/><rect x=\"24\" y=\"24\" width=\"3\" height=\"3\"/><rect x=\"24\" y=\"34\" width=\"3\" height=\"3\"/><rect x=\"54\" y=\"18\" width=\"3\" height=\"3\"/><rect x=\"54\" y=\"30\" width=\"3\" height=\"3\"/><rect x=\"69\" y=\"32\" width=\"3\" height=\"3\"/><rect x=\"85\" y=\"42\" width=\"3\" height=\"3\"/></g></svg>"};

export const APPEARANCE_PRESETS = [
  {
    id: 'obsidian',
    name: 'Obsidian Studio',
    harmony: 'Black + Spectrum Teal',
    light: { canvas: '#f4f4f6', surface: '#ffffff', subtle: '#eeeef1', border: '#dcdce2', ink: '#0a0a0c', accent: '#0e9f88', accentHover: '#0b8673', accentSoft: '#e8f8f5', accentBorder: '#a6e6db' },
    dark: { canvas: '#000000', surface: '#08080a', subtle: '#101013', border: '#26262b', ink: '#ffffff', accent: '#2dd4bb', accentHover: '#5eead4', accentSoft: 'rgba(45,212,187,0.12)', accentBorder: 'rgba(45,212,187,0.32)' },
  },
  {
    id: 'mercury',
    name: 'Mercury Emerald',
    harmony: 'Neutral + Emerald',
    light: { canvas: '#f7f8fa', surface: '#ffffff', subtle: '#f1f3f6', border: '#e4e7ec', ink: '#18181b', accent: '#059669', accentHover: '#047857', accentSoft: '#ecfdf5', accentBorder: '#a7f3d0' },
    dark: { canvas: '#0d0f12', surface: '#14171c', subtle: '#1b1f26', border: '#252b36', ink: '#f4f5f7', accent: '#10b981', accentHover: '#34d399', accentSoft: 'rgba(16,185,129,0.14)', accentBorder: 'rgba(16,185,129,0.32)' },
  },
  {
    id: 'sapphire',
    name: 'Nordic Sapphire',
    harmony: 'Cool Monochromatic',
    light: { canvas: '#f6f8fb', surface: '#ffffff', subtle: '#eff3f8', border: '#e1e7ef', ink: '#0f172a', accent: '#2563eb', accentHover: '#1d4ed8', accentSoft: '#eff6ff', accentBorder: '#bfdbfe' },
    dark: { canvas: '#0b0f17', surface: '#121824', subtle: '#192130', border: '#253044', ink: '#f1f5f9', accent: '#3b82f6', accentHover: '#60a5fa', accentSoft: 'rgba(59,130,246,0.15)', accentBorder: 'rgba(59,130,246,0.34)' },
  },
  {
    id: 'indigo',
    name: 'Linear Indigo',
    harmony: 'Cool Analogous',
    light: { canvas: '#f7f7fb', surface: '#ffffff', subtle: '#f0f1f7', border: '#e3e5ef', ink: '#18181b', accent: '#4f46e5', accentHover: '#4338ca', accentSoft: '#eef2ff', accentBorder: '#c7d2fe' },
    dark: { canvas: '#0d0e14', surface: '#141620', subtle: '#1c1f2c', border: '#282c3d', ink: '#f4f5f7', accent: '#6366f1', accentHover: '#818cf8', accentSoft: 'rgba(99,102,241,0.15)', accentBorder: 'rgba(99,102,241,0.35)' },
  },
  {
    id: 'sage',
    name: 'Studio Sage',
    harmony: 'Warm Analogous',
    light: { canvas: '#f6f6f3', surface: '#ffffff', subtle: '#efefe9', border: '#e2e2d8', ink: '#1c1917', accent: '#2f6f5e', accentHover: '#24584a', accentSoft: '#edf5f2', accentBorder: '#bad8ce' },
    dark: { canvas: '#0f1110', surface: '#161917', subtle: '#1e2220', border: '#2b302d', ink: '#f5f5f4', accent: '#3d9980', accentHover: '#52b298', accentSoft: 'rgba(61,153,128,0.15)', accentBorder: 'rgba(61,153,128,0.34)' },
  },
  {
    id: 'amber',
    name: 'Warm Copper',
    harmony: 'Complementary Warm',
    light: { canvas: '#f8f6f3', surface: '#ffffff', subtle: '#f2eee9', border: '#e6dfd7', ink: '#1c1917', accent: '#c25e34', accentHover: '#a64d27', accentSoft: '#fdf2ed', accentBorder: '#f0cbb9' },
    dark: { canvas: '#110f0e', surface: '#191614', subtle: '#221e1b', border: '#312b27', ink: '#f5f5f4', accent: '#df7b50', accentHover: '#eb916a', accentSoft: 'rgba(223,123,80,0.15)', accentBorder: 'rgba(223,123,80,0.34)' },
  },
  {
    id: 'graphite',
    name: 'Pure Graphite',
    harmony: 'Achromatic Minimal',
    light: { canvas: '#f7f7f8', surface: '#ffffff', subtle: '#f0f0f2', border: '#e4e4e7', ink: '#18181b', accent: '#3f3f46', accentHover: '#27272a', accentSoft: '#f4f4f5', accentBorder: '#d4d4d8' },
    dark: { canvas: '#0c0c0e', surface: '#141417', subtle: '#1c1c21', border: '#27272e', ink: '#f4f4f5', accent: '#a1a1aa', accentHover: '#d4d4d8', accentSoft: 'rgba(161,161,170,0.14)', accentBorder: 'rgba(161,161,170,0.3)' },
  },
  {
    id: 'teal',
    name: 'Ocean Teal',
    harmony: 'Marine Analogous',
    light: { canvas: '#f5f9f9', surface: '#ffffff', subtle: '#edf4f4', border: '#dce7e7', ink: '#132024', accent: '#0f766e', accentHover: '#115e59', accentSoft: '#f0fdfa', accentBorder: '#99f6e4' },
    dark: { canvas: '#0b1011', surface: '#121a1c', subtle: '#192326', border: '#243338', ink: '#f0f7f7', accent: '#14b8a6', accentHover: '#2dd4bf', accentSoft: 'rgba(20,184,166,0.15)', accentBorder: 'rgba(20,184,166,0.34)' },
  },
  {
    id: 'burgundy',
    name: 'Burgundy Wine',
    harmony: 'Editorial Contrast',
    light: { canvas: '#f8f6f6', surface: '#ffffff', subtle: '#f2eeee', border: '#e6dede', ink: '#1f1619', accent: '#9f1239', accentHover: '#881337', accentSoft: '#fff1f2', accentBorder: '#fecdd3' },
    dark: { canvas: '#110d0f', surface: '#191316', subtle: '#231a1e', border: '#33262c', ink: '#f7f3f4', accent: '#e14968', accentHover: '#f06984', accentSoft: 'rgba(225,73,104,0.15)', accentBorder: 'rgba(225,73,104,0.34)' },
  },
  {
    id: 'cobalt',
    name: 'Cobalt Steel',
    harmony: 'Architectural Cool',
    light: { canvas: '#f5f8fa', surface: '#ffffff', subtle: '#edf2f6', border: '#dde6ee', ink: '#111b27', accent: '#0369a1', accentHover: '#075985', accentSoft: '#f0f9ff', accentBorder: '#bae6fd' },
    dark: { canvas: '#0b0f14', surface: '#121922', subtle: '#19222e', border: '#253243', ink: '#f0f5fa', accent: '#38bdf8', accentHover: '#7dd3fc', accentSoft: 'rgba(56,189,248,0.14)', accentBorder: 'rgba(56,189,248,0.32)' },
  },
  {
    id: 'ochre',
    name: 'Amber Ochre',
    harmony: 'Warm Earth Tonal',
    light: { canvas: '#f9f7f3', surface: '#ffffff', subtle: '#f3efe6', border: '#e7e0d2', ink: '#1f1a14', accent: '#b45309', accentHover: '#92400e', accentSoft: '#fffbeb', accentBorder: '#fde68a' },
    dark: { canvas: '#110f0c', surface: '#1a1712', subtle: '#231f18', border: '#332d23', ink: '#f7f4ee', accent: '#d99126', accentHover: '#eab04f', accentSoft: 'rgba(217,145,38,0.15)', accentBorder: 'rgba(217,145,38,0.34)' },
  },
  {
    id: 'rosewood',
    name: 'Rosewood Clay',
    harmony: 'Muted Split-Warm',
    light: { canvas: '#f8f5f6', surface: '#ffffff', subtle: '#f2ecee', border: '#e6dce0', ink: '#21181c', accent: '#9d435b', accentHover: '#823449', accentSoft: '#fdf2f5', accentBorder: '#efc8d3' },
    dark: { canvas: '#110d0f', surface: '#1a1417', subtle: '#241b20', border: '#34282f', ink: '#f7f2f4', accent: '#cf6b86', accentHover: '#df88a0', accentSoft: 'rgba(207,107,134,0.15)', accentBorder: 'rgba(207,107,134,0.34)' },
  },
  {
    id: 'pine',
    name: 'Midnight Pine',
    harmony: 'Deep Forest Tonal',
    light: { canvas: '#f5f7f5', surface: '#ffffff', subtle: '#edf1ed', border: '#dde4dd', ink: '#141e17', accent: '#166534', accentHover: '#14532d', accentSoft: '#f0fdf4', accentBorder: '#bbf7d0' },
    dark: { canvas: '#0b100d', surface: '#121915', subtle: '#19221d', border: '#25332b', ink: '#f1f6f3', accent: '#34a867', accentHover: '#52c182', accentSoft: 'rgba(52,168,103,0.15)', accentBorder: 'rgba(52,168,103,0.34)' },
  },
];

const OPACITY_MIN = 20;
const OPACITY_MAX = 100;
const BLUR_MIN = 0;
const BLUR_MAX = 28;

const DEFAULT_APPEARANCE = {
  preset: 'sapphire',
  showBackground: true,
  bgfx: 'blackhole',
  panelOpacity: 100,
  panelBlur: 0,
};

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return alpha >= 1 ? `#${clean}` : `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function mixHex(hexA, hexB, weight) {
  const a = String(hexA || '').replace('#', '');
  const b = String(hexB || '').replace('#', '');
  if (a.length !== 6 || b.length !== 6) return hexA;
  const t = Math.max(0, Math.min(1, weight));
  const ch = (i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return `#${[0, 2, 4].map((i) => ch(i).toString(16).padStart(2, '0')).join('')}`;
}

function sliderPercent(val, min, max) {
  return `${Math.round(((val - min) / (max - min)) * 100)}%`;
}

function loadAppearance() {
  try {
    let raw = JSON.parse(localStorage.getItem(APPEARANCE_KEY));
    let migrated = false;
    if (!raw) {
      // Carry the old colour/glass choices over; backgrounds are new, so start them on.
      raw = JSON.parse(localStorage.getItem(LEGACY_APPEARANCE_KEY));
      migrated = !!raw;
    }
    if (raw && typeof raw === 'object') {
      const preset = APPEARANCE_PRESETS.some((p) => p.id === raw.preset)
        ? raw.preset
        : DEFAULT_APPEARANCE.preset;
      const showBackground = migrated ? true : raw.showBackground !== false;
      const bgfx = BACKGROUND_STYLES.some((b) => b.id === raw.bgfx) ? raw.bgfx : DEFAULT_APPEARANCE.bgfx;
      const panelOpacity = clampInt(raw.panelOpacity, OPACITY_MIN, OPACITY_MAX, DEFAULT_APPEARANCE.panelOpacity);
      const panelBlur = clampInt(raw.panelBlur, BLUR_MIN, BLUR_MAX, DEFAULT_APPEARANCE.panelBlur);
      return { preset, showBackground, bgfx, panelOpacity, panelBlur };
    }
  } catch {
    // Ignore corrupted storage
  }
  return { ...DEFAULT_APPEARANCE };
}

let appearance = loadAppearance();

function saveAppearance() {
  localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
}

export function applyAppearance() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const preset = APPEARANCE_PRESETS.find((p) => p.id === appearance.preset) || APPEARANCE_PRESETS[0];
  const pal = dark ? preset.dark : preset.light;
  const opacityPct = clampInt(appearance.panelOpacity, OPACITY_MIN, OPACITY_MAX, DEFAULT_APPEARANCE.panelOpacity);
  const blurPx = clampInt(appearance.panelBlur, BLUR_MIN, BLUR_MAX, DEFAULT_APPEARANCE.panelBlur);
  const solid = opacityPct >= 100;
  const ratio = opacityPct / 100;
  const sidebarAlpha = solid ? 1 : Math.max(0.16, ratio - 0.04);
  const topbarAlpha = solid ? 1 : ratio;
  const cardAlpha = solid ? 1 : ratio;
  const subtleAlpha = solid ? 1 : Math.max(0.14, ratio * 0.8);
  const menuAlpha = solid ? 1 : Math.max(0.86, ratio);
  const satPct = solid || blurPx <= 0 ? 100 : Math.round(115 + (blurPx / BLUR_MAX) * 55);
  const root = document.documentElement.style;

  document.documentElement.setAttribute('data-bg', appearance.showBackground ? 'on' : 'off');
  document.documentElement.setAttribute('data-glass', solid ? 'off' : 'on');
  document.querySelectorAll('[data-bgfx-auto]').forEach((el) => {
    if (appearance.showBackground) el.setAttribute('data-bgfx', appearance.bgfx);
    else el.removeAttribute('data-bgfx');
  });

  const mutedTone = mixHex(pal.subtle, pal.border, 0.55);
  const borderStrong = mixHex(pal.border, pal.ink, dark ? 0.14 : 0.12);
  const heroGrid = mixHex(pal.border, pal.ink, dark ? 0.06 : 0.08);

  const vars = {
    '--bg-canvas': pal.canvas,
    '--bg-surface': pal.surface,
    '--bg-subtle': pal.subtle,
    '--bg-muted': mutedTone,
    '--border': pal.border,
    '--border-strong': borderStrong,
    '--primary-border': borderStrong,
    '--text-primary': pal.ink,
    '--navy-900': dark ? pal.subtle : pal.ink,
    '--hero-grid': heroGrid,
    '--sidebar-glass': hexToRgba(pal.surface, sidebarAlpha),
    '--topbar-glass': hexToRgba(pal.surface, topbarAlpha),
    '--card-glass': hexToRgba(pal.surface, cardAlpha),
    '--subtle-glass': hexToRgba(pal.subtle, subtleAlpha),
    '--menu-glass': hexToRgba(pal.surface, menuAlpha),
    '--glass-blur': solid ? '0px' : `${blurPx}px`,
    '--glass-sat': `${satPct}%`,
    '--glass-edge': solid
      ? '0 0 0 transparent'
      : (dark ? 'inset 0 1px 0 rgba(255, 255, 255, 0.06)' : 'inset 0 1px 0 rgba(255, 255, 255, 0.65)'),
    '--hover-bg': dark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.10)',
    '--hover-bg-strong': dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)',
    '--hover-border': dark ? '#525b6b' : '#98a2b3',
    '--brand-bg': dark ? pal.accent : pal.ink,
    '--primary': pal.ink,
    '--primary-hover': dark ? '#e4e4e7' : '#3f3f46',
    '--primary-text': dark ? '#0a0a0c' : '#ffffff',
    '--accent': pal.accent,
    '--accent-hover': pal.accentHover,
    '--accent-soft': pal.accentSoft,
    '--accent-border': pal.accentBorder,
    '--hero-accent-cap': dark ? pal.accentHover : pal.accentBorder,
    '--hero-accent-deep': dark ? pal.accent : pal.accentHover,
    '--indigo': pal.accent,
    '--indigo-soft': pal.accentSoft,
    '--indigo-border': pal.accentBorder,
  };
  Object.entries(vars).forEach(([k, v]) => root.setProperty(k, v));
  root.setProperty('color-scheme', dark ? 'dark' : 'light');
  updateBrowserBranding(pal, dark);
}

function updateBrowserBranding(pal, dark) {
  const meta = document.getElementById('app-theme-color');
  if (meta) meta.setAttribute('content', pal.canvas);

  const link = document.getElementById('app-favicon');
  if (!link) return;
  const bgTop = dark ? '#1f242d' : '#23272f';
  const bgBot = dark ? '#0d0f12' : '#111318';
  const rim = dark ? '#343c4a' : '#2e3440';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="g" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${bgTop}"/><stop offset="100%" stop-color="${bgBot}"/></linearGradient><linearGradient id="a" x1="32" y1="16" x2="32" y2="48" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${pal.accentHover}"/><stop offset="100%" stop-color="${pal.accent}"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="16" fill="url(#g)" stroke="${rim}" stroke-width="2"/><rect x="15" y="29" width="7.5" height="19" rx="3.75" fill="#e2e8f0"/><rect x="28.25" y="16" width="7.5" height="32" rx="3.75" fill="url(#a)"/><rect x="41.5" y="23" width="7.5" height="25" rx="3.75" fill="#e2e8f0"/></svg>`;
  link.setAttribute('href', `data:image/svg+xml,${encodeURIComponent(svg)}`);
}

export function applyTheme(theme) {
  const mode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', mode);
  localStorage.setItem(THEME_KEY, mode);
  const sun = document.getElementById('theme-icon-sun');
  const moon = document.getElementById('theme-icon-moon');
  if (sun) sun.classList.toggle('hidden', mode !== 'dark');
  if (moon) moon.classList.toggle('hidden', mode === 'dark');
  document.querySelectorAll('[data-theme-sun]').forEach((el) => el.classList.toggle('hidden', mode !== 'dark'));
  document.querySelectorAll('[data-theme-moon]').forEach((el) => el.classList.toggle('hidden', mode === 'dark'));
  applyAppearance();
  refreshAppearanceCard();
}

export function initTheme() {
  applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

export function appearanceCardHTML() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const bgOn = appearance.showBackground !== false;
  const opacityPct = clampInt(appearance.panelOpacity, OPACITY_MIN, OPACITY_MAX, DEFAULT_APPEARANCE.panelOpacity);
  const blurPx = clampInt(appearance.panelBlur, BLUR_MIN, BLUR_MAX, DEFAULT_APPEARANCE.panelBlur);
  const swatches = APPEARANCE_PRESETS.map((preset) => {
    const pal = dark ? preset.dark : preset.light;
    return `
      <button type="button" class="ap-swatch ${appearance.preset === preset.id ? 'active' : ''}" data-ap-preset="${preset.id}">
        <div class="ap-dots" title="60% Neutral Canvas • 30% Ink • 10% Accent">
          <span style="background:${pal.canvas}"></span>
          <span style="background:${pal.ink}"></span>
          <span style="background:${pal.accent}"></span>
        </div>
        <strong>${preset.name}</strong>
        <small>${preset.harmony}</small>
      </button>`;
  }).join('');

  const bgTiles = BACKGROUND_STYLES.map((b) => `
    <button type="button" class="ap-bg-tile ${bgOn && appearance.bgfx === b.id ? 'active' : ''}" data-ap-bgfx="${b.id}">
      <span class="ap-bg-prev" data-bgfx="${b.id}">${BG_THUMBS[b.id] || ''}</span>${b.name}
    </button>`).join('');

  return `
    <div class="ap-top-row">
      <div class="ap-section">
        <p class="ap-label">Theme Mode</p>
        <div class="ap-seg">
          <button type="button" data-ap-mode="light" class="${!dark ? 'active' : ''}">Light</button>
          <button type="button" data-ap-mode="dark" class="${dark ? 'active' : ''}">Dark</button>
        </div>
      </div>

    </div>

    <div class="ap-section">
      <p class="ap-label">Background</p>
      <div class="ap-bg-grid">
        <button type="button" class="ap-bg-tile ${!bgOn ? 'active' : ''}" data-ap-bgfx="off">
          <span class="ap-bg-prev ap-bg-prev-off">None</span>Plain
        </button>
        ${bgTiles}
      </div>
    </div>

    <div class="ap-sliders-grid">
      <div class="ap-slider-box">
        <div class="ap-slider-head">
          <label class="ap-label" for="ap-opacity-slider">Panel Opacity</label>
          <span id="ap-opacity-val" class="ap-slider-val">${opacityPct}%</span>
        </div>
        <input
          type="range"
          id="ap-opacity-slider"
          class="ap-range"
          min="${OPACITY_MIN}"
          max="${OPACITY_MAX}"
          step="1"
          value="${opacityPct}"
          style="--slider-pct:${sliderPercent(opacityPct, OPACITY_MIN, OPACITY_MAX)}"
        />
        <div class="ap-slider-scale">
          <span>See-through</span>
          <span>Solid</span>
        </div>
      </div>

      <div class="ap-slider-box">
        <div class="ap-slider-head">
          <label class="ap-label" for="ap-blur-slider">Glass Blur</label>
          <span id="ap-blur-val" class="ap-slider-val">${blurPx}px</span>
        </div>
        <input
          type="range"
          id="ap-blur-slider"
          class="ap-range"
          min="${BLUR_MIN}"
          max="${BLUR_MAX}"
          step="1"
          value="${blurPx}"
          style="--slider-pct:${sliderPercent(blurPx, BLUR_MIN, BLUR_MAX)}"
        />
        <div class="ap-slider-scale">
          <span>Clear (0px)</span>
          <span>Frosted (${BLUR_MAX}px)</span>
        </div>
      </div>
    </div>

    <div class="ap-section">
      <p class="ap-label">Color Theme (60-30-10)</p>
      <div class="ap-grid">${swatches}</div>
      <p class="ap-note">Adjust opacity and blur to control how clearly the background shows through the sidebar, topbar, and all cards.</p>
    </div>

    <button type="button" class="btn btn-outline btn-sm" id="ap-reset-btn">Reset to Default</button>
  `;
}

let toastFn = () => {};

export function bindAppearanceControls(onToast) {
  if (typeof onToast === 'function') toastFn = onToast;
  const host = document.getElementById('appearance-card-body');
  if (!host) return;

  host.querySelectorAll('[data-ap-mode]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.apMode));
  });

  host.querySelectorAll('[data-ap-bgfx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.apBgfx;
      if (id === 'off') {
        appearance.showBackground = false;
      } else {
        appearance.showBackground = true;
        appearance.bgfx = id;
      }
      saveAppearance();
      applyAppearance();
      refreshAppearanceCard();
    });
  });

  const opacitySlider = document.getElementById('ap-opacity-slider');
  const opacityVal = document.getElementById('ap-opacity-val');
  if (opacitySlider) {
    opacitySlider.addEventListener('input', () => {
      const val = clampInt(opacitySlider.value, OPACITY_MIN, OPACITY_MAX, DEFAULT_APPEARANCE.panelOpacity);
      appearance.panelOpacity = val;
      if (opacityVal) opacityVal.textContent = `${val}%`;
      opacitySlider.style.setProperty('--slider-pct', sliderPercent(val, OPACITY_MIN, OPACITY_MAX));
      applyAppearance();
    });
    opacitySlider.addEventListener('change', saveAppearance);
  }

  const blurSlider = document.getElementById('ap-blur-slider');
  const blurVal = document.getElementById('ap-blur-val');
  if (blurSlider) {
    blurSlider.addEventListener('input', () => {
      const val = clampInt(blurSlider.value, BLUR_MIN, BLUR_MAX, DEFAULT_APPEARANCE.panelBlur);
      appearance.panelBlur = val;
      if (blurVal) blurVal.textContent = `${val}px`;
      blurSlider.style.setProperty('--slider-pct', sliderPercent(val, BLUR_MIN, BLUR_MAX));
      applyAppearance();
    });
    blurSlider.addEventListener('change', saveAppearance);
  }

  host.querySelectorAll('[data-ap-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appearance.preset = btn.dataset.apPreset;
      saveAppearance();
      applyAppearance();
      refreshAppearanceCard();
    });
  });

  const resetBtn = document.getElementById('ap-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      appearance = { ...DEFAULT_APPEARANCE };
      saveAppearance();
      applyAppearance();
      refreshAppearanceCard();
      toastFn('Appearance reset to default');
    });
  }
}

export function refreshAppearanceCard() {
  const host = document.getElementById('appearance-card-body');
  if (!host) return;
  host.innerHTML = appearanceCardHTML();
  bindAppearanceControls();
}
