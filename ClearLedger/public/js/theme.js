// ============================================================================
// ClearLedger — Theme & 60-30-10 Color-Theory Appearance Engine
// ============================================================================
const THEME_KEY = 'cl_theme_v2';
const APPEARANCE_KEY = 'cl_appearance_v6';
const LEGACY_APPEARANCE_KEY = 'cl_appearance_v5';

export const BACKGROUND_STYLES = [
  { id: 'blackhole', name: 'Orbital Ring' },
  { id: 'geometry',  name: 'Silk Current' },
  { id: 'neon',      name: 'Glass Planes' },
  { id: 'aurora', name: 'Aurora Veil' },
  { id: 'topo', name: 'Contour Atlas' },
  { id: 'prism', name: 'Prism Fold' },
  { id: 'ripple', name: 'Stillwater' },
  { id: 'grid', name: 'Perspective Grid' },
  { id: 'eclipse', name: 'Eclipse Arc' },
  { id: 'ribbon', name: 'Ribbon Drift' },
  { id: 'mosaic', name: 'Facet Field' },
];

// Small previews for the Settings picker (drawn with the active theme accent)
const BG_THUMBS = {
  blackhole: '<i class="bgthumb bgthumb-blackhole"></i>',
  geometry: '<i class="bgthumb bgthumb-geometry"></i>',
  neon: '<i class="bgthumb bgthumb-neon"></i>',
  aurora: '<i class="bgthumb bgthumb-aurora"></i>',
  topo: '<i class="bgthumb bgthumb-topo"></i>',
  prism: '<i class="bgthumb bgthumb-prism"></i>',
  ripple: '<i class="bgthumb bgthumb-ripple"></i>',
  grid: '<i class="bgthumb bgthumb-grid"></i>',
  eclipse: '<i class="bgthumb bgthumb-eclipse"></i>',
  ribbon: '<i class="bgthumb bgthumb-ribbon"></i>',
  mosaic: '<i class="bgthumb bgthumb-mosaic"></i>',
};

export const APPEARANCE_PRESETS = [
  {
    "id": "obsidian",
    "name": "Teal",
    "harmony": "Neutral + Teal",
    "light": {
      "canvas": "#eff3f5",
      "surface": "#ffffff",
      "subtle": "#e6ecee",
      "border": "#d3dce1",
      "ink": "#171c26",
      "accent": "#0f766e",
      "accentHover": "#0d645e",
      "accentSoft": "#ecf4f3",
      "accentBorder": "#b2d3d1"
    },
    "dark": {
      "canvas": "#0d171d",
      "surface": "#162128",
      "subtle": "#1d2b36",
      "border": "#2b3e4a",
      "ink": "#f1f5f9",
      "accent": "#2dd4bf",
      "accentHover": "#57ddcc",
      "accentSoft": "#183439",
      "accentBorder": "#1e615e"
    }
  },
  {
    "id": "mercury",
    "name": "Emerald Green",
    "harmony": "Neutral + Emerald Green",
    "light": {
      "canvas": "#eff3f4",
      "surface": "#ffffff",
      "subtle": "#e6ecee",
      "border": "#d2dddf",
      "ink": "#171c26",
      "accent": "#047857",
      "accentHover": "#03664a",
      "accentSoft": "#ebf4f2",
      "accentBorder": "#afd4c9"
    },
    "dark": {
      "canvas": "#0d171c",
      "surface": "#162027",
      "subtle": "#1d2b35",
      "border": "#2c3e47",
      "ink": "#f1f5f9",
      "accent": "#34d399",
      "accentHover": "#5ddcad",
      "accentSoft": "#193434",
      "accentBorder": "#216050"
    }
  },
  {
    "id": "sapphire",
    "name": "SaaS Blue",
    "harmony": "Neutral + SaaS Blue",
    "light": {
      "canvas": "#f0f2f8",
      "surface": "#ffffff",
      "subtle": "#e7ebf3",
      "border": "#d4dbe8",
      "ink": "#171c26",
      "accent": "#2563eb",
      "accentHover": "#1f54c8",
      "accentSoft": "#eef3fd",
      "accentBorder": "#b9cdf9"
    },
    "dark": {
      "canvas": "#0f151f",
      "surface": "#181f2b",
      "subtle": "#1f2939",
      "border": "#2e3b4d",
      "ink": "#f1f5f9",
      "accent": "#60a5fa",
      "accentHover": "#80b7fb",
      "accentSoft": "#202d41",
      "accentBorder": "#324f75"
    }
  },
  {
    "id": "indigo",
    "name": "Indigo",
    "harmony": "Neutral + Indigo",
    "light": {
      "canvas": "#f1f2f8",
      "surface": "#ffffff",
      "subtle": "#e8eaf3",
      "border": "#d6dae8",
      "ink": "#171c26",
      "accent": "#4f46e5",
      "accentHover": "#433cc3",
      "accentSoft": "#f1f0fd",
      "accentBorder": "#c7c4f7"
    },
    "dark": {
      "canvas": "#10141f",
      "surface": "#191e2a",
      "subtle": "#212839",
      "border": "#30394d",
      "ink": "#f1f5f9",
      "accent": "#818cf8",
      "accentHover": "#9aa3f9",
      "accentSoft": "#242a41",
      "accentBorder": "#3e4574"
    }
  },
  {
    "id": "sage",
    "name": "Sage Green",
    "harmony": "Neutral + Sage Green",
    "light": {
      "canvas": "#f0f3f4",
      "surface": "#ffffff",
      "subtle": "#e8ecee",
      "border": "#d5dce0",
      "ink": "#171c26",
      "accent": "#3f765b",
      "accentHover": "#36644d",
      "accentSoft": "#f0f4f2",
      "accentBorder": "#c2d3cb"
    },
    "dark": {
      "canvas": "#10161c",
      "surface": "#192027",
      "subtle": "#212a35",
      "border": "#303c47",
      "ink": "#f1f5f9",
      "accent": "#86b99a",
      "accentHover": "#9ec7ae",
      "accentSoft": "#253034",
      "accentBorder": "#405650"
    }
  },
  {
    "id": "amber",
    "name": "Orange",
    "harmony": "Neutral + Orange",
    "light": {
      "canvas": "#f4f1f2",
      "surface": "#ffffff",
      "subtle": "#eceaeb",
      "border": "#ddd9db",
      "ink": "#171c26",
      "accent": "#c2410c",
      "accentHover": "#a5370a",
      "accentSoft": "#faf0ec",
      "accentBorder": "#ebc2b1"
    },
    "dark": {
      "canvas": "#141518",
      "surface": "#1d1e24",
      "subtle": "#262831",
      "border": "#373a42",
      "ink": "#f1f5f9",
      "accent": "#fb923c",
      "accentHover": "#fca863",
      "accentSoft": "#352b26",
      "accentBorder": "#6c482c"
    }
  },
  {
    "id": "graphite",
    "name": "Graphite Grey",
    "harmony": "Neutral + Graphite Grey",
    "light": {
      "canvas": "#f1f2f4",
      "surface": "#ffffff",
      "subtle": "#e9eaee",
      "border": "#d7dae0",
      "ink": "#171c26",
      "accent": "#52525b",
      "accentHover": "#46464d",
      "accentSoft": "#f1f1f2",
      "accentBorder": "#c8c8cb"
    },
    "dark": {
      "canvas": "#11151c",
      "surface": "#1a1f28",
      "subtle": "#222935",
      "border": "#323b48",
      "ink": "#f1f5f9",
      "accent": "#a1a1aa",
      "accentHover": "#b4b4bb",
      "accentSoft": "#292d36",
      "accentBorder": "#4a4d56"
    }
  },
  {
    "id": "teal",
    "name": "Cyan",
    "harmony": "Neutral + Cyan",
    "light": {
      "canvas": "#eff3f5",
      "surface": "#ffffff",
      "subtle": "#e6ecf0",
      "border": "#d2dce3",
      "ink": "#171c26",
      "accent": "#0e7490",
      "accentHover": "#0c637a",
      "accentSoft": "#ecf4f6",
      "accentBorder": "#b2d3db"
    },
    "dark": {
      "canvas": "#0d171f",
      "surface": "#15202a",
      "subtle": "#1c2b39",
      "border": "#2a3e4c",
      "ink": "#f1f5f9",
      "accent": "#22d3ee",
      "accentHover": "#4edcf1",
      "accentSoft": "#17343f",
      "accentBorder": "#1a6070"
    }
  },
  {
    "id": "burgundy",
    "name": "Red",
    "harmony": "Neutral + Red",
    "light": {
      "canvas": "#f4f1f2",
      "surface": "#ffffff",
      "subtle": "#ece9eb",
      "border": "#ddd7dc",
      "ink": "#171c26",
      "accent": "#b91c1c",
      "accentHover": "#9d1818",
      "accentSoft": "#f9eded",
      "accentBorder": "#e9b6b6"
    },
    "dark": {
      "canvas": "#14131a",
      "surface": "#1d1d26",
      "subtle": "#262733",
      "border": "#373845",
      "ink": "#f1f5f9",
      "accent": "#f87171",
      "accentHover": "#f98d8d",
      "accentSoft": "#35262e",
      "accentBorder": "#6b3b41"
    }
  },
  {
    "id": "cobalt",
    "name": "Sky Blue",
    "harmony": "Neutral + Sky Blue",
    "light": {
      "canvas": "#eff2f6",
      "surface": "#ffffff",
      "subtle": "#e6ebf0",
      "border": "#d2dce4",
      "ink": "#171c26",
      "accent": "#0369a1",
      "accentHover": "#035989",
      "accentSoft": "#ebf3f7",
      "accentBorder": "#aecfe1"
    },
    "dark": {
      "canvas": "#0e161f",
      "surface": "#16202a",
      "subtle": "#1d2a39",
      "border": "#2c3c4d",
      "ink": "#f1f5f9",
      "accent": "#38bdf8",
      "accentHover": "#60caf9",
      "accentSoft": "#1a3141",
      "accentBorder": "#225874"
    }
  },
  {
    "id": "ochre",
    "name": "Amber",
    "harmony": "Neutral + Amber",
    "light": {
      "canvas": "#f3f2f2",
      "surface": "#ffffff",
      "subtle": "#ebebeb",
      "border": "#dbdbda",
      "ink": "#171c26",
      "accent": "#a16207",
      "accentHover": "#895306",
      "accentSoft": "#f7f2eb",
      "accentBorder": "#e1cdb0"
    },
    "dark": {
      "canvas": "#141617",
      "surface": "#1d2023",
      "subtle": "#262a2f",
      "border": "#373c40",
      "ink": "#f1f5f9",
      "accent": "#fbbf24",
      "accentHover": "#fccc50",
      "accentSoft": "#353123",
      "accentBorder": "#6c5923"
    }
  },
  {
    "id": "rosewood",
    "name": "Rose Pink",
    "harmony": "Neutral + Rose Pink",
    "light": {
      "canvas": "#f4f0f4",
      "surface": "#ffffff",
      "subtle": "#ece8ee",
      "border": "#ddd7e0",
      "ink": "#171c26",
      "accent": "#be185d",
      "accentHover": "#a2144f",
      "accentSoft": "#faedf2",
      "accentBorder": "#eab5cb"
    },
    "dark": {
      "canvas": "#14131d",
      "surface": "#1d1d28",
      "subtle": "#262736",
      "border": "#373849",
      "ink": "#f1f5f9",
      "accent": "#f472b6",
      "accentHover": "#f68ec5",
      "accentSoft": "#342638",
      "accentBorder": "#6a3b5b"
    }
  },
  {
    "id": "pine",
    "name": "Purple",
    "harmony": "Neutral + Purple",
    "light": {
      "canvas": "#f2f1f7",
      "surface": "#ffffff",
      "subtle": "#eae9f2",
      "border": "#d9d7e6",
      "ink": "#171c26",
      "accent": "#7e22ce",
      "accentHover": "#6b1daf",
      "accentSoft": "#f5edfb",
      "accentBorder": "#d6b8ef"
    },
    "dark": {
      "canvas": "#12141f",
      "surface": "#1b1e2b",
      "subtle": "#232739",
      "border": "#34394d",
      "ink": "#f1f5f9",
      "accent": "#c084fc",
      "accentHover": "#cd9dfd",
      "accentSoft": "#2d2941",
      "accentBorder": "#564275"
    }
  }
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

// Hue / saturation of a #hex colour, used to recolour the background pictures
function hexHueSat(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (!/^[0-9a-f]{6}$/i.test(h)) return { h: 220, s: 0.7 };
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d) {
    if (mx === r) hue = ((g - b) / d) % 6;
    else if (mx === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = Math.round(hue * 60);
    if (hue < 0) hue += 360;
  }
  const l = (mx + mn) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h: hue, s };
}

export function applyAppearance() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const preset = APPEARANCE_PRESETS.find((p) => p.id === appearance.preset) || APPEARANCE_PRESETS[0];
  const pal = dark ? preset.dark : preset.light;
  const opacityPct = clampInt(appearance.panelOpacity, OPACITY_MIN, OPACITY_MAX, DEFAULT_APPEARANCE.panelOpacity);
  const blurPx = clampInt(appearance.panelBlur, BLUR_MIN, BLUR_MAX, DEFAULT_APPEARANCE.panelBlur);
  const solid = opacityPct >= 100;
  const ratio = opacityPct / 100;
  const sidebarAlpha = ratio;
  const topbarAlpha = solid ? 1 : ratio;
  const cardAlpha = solid ? 1 : ratio;
  const subtleAlpha = ratio;
  const menuAlpha = ratio;
  const satPct = solid || blurPx <= 0 ? 100 : Math.round(115 + (blurPx / BLUR_MAX) * 55);
  const root = document.documentElement.style;

  document.documentElement.setAttribute('data-bg', appearance.showBackground ? 'on' : 'off');
  document.documentElement.setAttribute('data-glass', 'on');
  document.querySelectorAll('[data-bgfx-auto]').forEach((el) => {
    // Additional artwork is mounted here so existing page templates need no changes.
    for (const { id } of BACKGROUND_STYLES) {
      if (!el.querySelector('.bgart-' + id)) {
        const art = document.createElement('div');
        art.className = 'bgart bgart-' + id;
        el.appendChild(art);
      }
    }
    if (appearance.showBackground) el.setAttribute('data-bgfx', appearance.bgfx);
    else el.removeAttribute('data-bgfx');
  });

  const acc = hexHueSat(pal.accent);
  root.setProperty('--accent-hue', String(acc.h));
  root.setProperty('--accent-sat', String(Math.min(1.2, Math.max(0.08, acc.s / 0.85)).toFixed(2)));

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
    '--glass-blur': '0px',
    '--glass-sat': '100%',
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


    </div>

    <div class="ap-section">
      <p class="ap-label">Color Theme (60-30-10)</p>
      <div class="ap-grid">${swatches}</div>
      <p class="ap-note">Panel opacity controls the sidebar, topbar, and cards together.</p>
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
