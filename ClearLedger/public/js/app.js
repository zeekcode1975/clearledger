import { apiRequest, formatMoney, formatDate, formatMonthLabel, escapeHtml } from './api.js';
import { renderCashFlowChart, renderExpenseDonut } from './charts.js';

const EXPENSE_CATEGORIES = [
  'Housing & Rent',
  'Utilities & Internet',
  'Groceries & Dining',
  'Transportation',
  'Healthcare & Insurance',
  'Debt & Loan Payments',
  'Subscriptions & Tech',
  'Education & Growth',
  'Lifestyle & Misc',
];

const PAYMENT_METHODS = ['Bank Transfer', 'Debit Card', 'Credit Card', 'E-Wallet', 'Cash', 'Payroll Deduction'];

const CONTRIBUTION_CATEGORIES = [
  'Statutory / Govt',
  'Savings & Share Capital',
  'Emergency Fund',
  'Retirement / Pension',
  'Investment / MP2',
  'Co-op / Club Fund',
  'Sinking Fund',
];

const VIEW_META = {
  dashboard: ['Financial Dashboard', 'Real-time executive view of your cash flow, loans & contributions'],
  salary: ['Salary & Basic Pay', 'Track basic pay, allowances, overtime, bonuses, deductions & net take-home'],
  expenses: ['Monthly Expenses & Budgets', 'Control category spending with visual budget thresholds and recurring flags'],
  loans: ['Loans & Amortization', 'Manage borrowed & lent funds, interest schedules, repayments & late penalties'],
  contributions: ['Contributions & Wealth Funds', 'Track statutory remittances, share capital, savings & goal milestones'],
  penalties: ['Penalties & Interest Ledger', 'Unified register of all penalties, late fees, and interest charges'],
  reports: ['Excel, Docs & Presentation Deck', 'Export live multi-sheet Excel workbooks, executive reports & briefings'],
  settings: ['Settings & Profile', 'Configure your currency, payroll frequency, savings goal, security & appearance'],
};

const state = {
  user: null,
  activeView: 'dashboard',
  selectedMonth: new Date().toISOString().slice(0, 7),
  dashboard: null,
  salaries: [],
  expenses: [],
  budgets: [],
  loans: [],
  contributions: [],
  penalties: [],
  filters: {
    expenseCategory: 'All',
    expenseScope: 'month',
    expenseSearch: '',
    loanFilter: 'All',
    loanSort: 'default',
    loanSortDir: 'asc',
    contribFilter: 'All',
    penaltyStatus: 'All',
    penaltyType: 'All',
  },
  deckSlide: 0,
  bulkDelete: {
    activeTab: null,
    selectedIds: new Set(),
  },
  bulkCopy: {
    activeTab: null,
    selectedIds: new Set(),
  },
  clipboard: {
    tab: null,
    items: [],
    label: '',
  },
};

// ==================== DOM ELEMENTS ====================
const els = {
  authScreen: document.getElementById('auth-screen'),
  appShell: document.getElementById('app-shell'),
  authError: document.getElementById('auth-error'),
  loginForm: document.getElementById('login-form'),
  registerForm: document.getElementById('register-form'),
  demoLoginBtn: document.getElementById('demo-login-btn'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  mainContent: document.getElementById('main-content'),
  pageTitle: document.getElementById('page-title'),
  pageSubtitle: document.getElementById('page-subtitle'),
  userAvatar: document.getElementById('user-avatar'),
  userName: document.getElementById('user-display-name'),
  userEmail: document.getElementById('user-display-email'),
  navOverdueBadge: document.getElementById('nav-overdue-badge'),
  navUnpaidBadge: document.getElementById('nav-unpaid-badge'),
  quickAddBtn: document.getElementById('quick-add-btn'),
  quickAddMenu: document.getElementById('quick-add-menu'),
  modalOverlay: document.getElementById('modal-overlay'),
  modalBox: document.getElementById('modal-box'),
  modalTitle: document.getElementById('modal-title'),
  modalBody: document.getElementById('modal-body'),
  deckOverlay: document.getElementById('deck-overlay'),
  deckStage: document.getElementById('deck-stage'),
  deckCounter: document.getElementById('deck-counter'),
  toastContainer: document.getElementById('toast-container'),
};

const money = (v) => formatMoney(v, state.user?.currency || 'PHP');
const todayStr = () => new Date().toISOString().slice(0, 10);

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.textContent = msg;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

// ==================== MODAL HELPERS ====================
function openModal(title, html, { wide = false } = {}) {
  els.modalTitle.textContent = title;
  els.modalBody.innerHTML = html;
  els.modalBox.classList.toggle('wide', wide);
  els.modalOverlay.classList.remove('hidden');
}

function closeModal() {
  els.modalOverlay.classList.add('hidden');
  els.modalBody.innerHTML = '';
}

// ==================== THEME & APPEARANCE ====================
// Color-theory driven theming. Every palette is built from ONE base hue plus a
// harmony rule (monochromatic, analogous, complementary, split-complementary,
// triadic). Semantic colors (emerald = income, crimson = expense) are never
// touched so money meaning stays consistent in every palette.
const APPEARANCE_KEY = 'cl_appearance';

const SCHEMES = {
  monochromatic: { label: 'Monochromatic', offset: 0, note: 'One hue, varied lightness. Calm and cohesive.' },
  analogous: { label: 'Analogous', offset: 30, note: 'Neighbouring hues. Smooth, natural gradients.' },
  complementary: { label: 'Complementary', offset: 180, note: 'Opposite hues. Maximum contrast and energy.' },
  'split-complementary': { label: 'Split-Complementary', offset: 150, note: 'Contrast with less tension than a direct opposite.' },
  triadic: { label: 'Triadic', offset: 120, note: 'Three evenly spaced hues. Vibrant and balanced.' },
};

const APPEARANCE_PRESETS = [
  { id: 'indigo', name: 'Indigo Night', scheme: 'monochromatic', h: 239, s: 78 },
  { id: 'ocean', name: 'Ocean Breeze', scheme: 'analogous', h: 200, s: 80 },
  { id: 'forest', name: 'Emerald Forest', scheme: 'analogous', h: 158, s: 70 },
  { id: 'sunset', name: 'Sunset Glow', scheme: 'analogous', h: 16, s: 85 },
  { id: 'rose', name: 'Rose Quartz', scheme: 'complementary', h: 338, s: 75 },
  { id: 'violet', name: 'Violet Dusk', scheme: 'split-complementary', h: 266, s: 72 },
  { id: 'gold', name: 'Golden Hour', scheme: 'triadic', h: 42, s: 88 },
  { id: 'slate', name: 'Slate Steel', scheme: 'monochromatic', h: 215, s: 30 },
];

const DEFAULT_APPEARANCE = {
  preset: 'indigo',
  customHue: 262,
  customSat: 72,
  scheme: 'analogous',
  scrollbar: 'slim',
};

function loadAppearance() {
  try {
    const raw = JSON.parse(localStorage.getItem(APPEARANCE_KEY));
    if (raw && typeof raw === 'object') return { ...DEFAULT_APPEARANCE, ...raw };
  } catch { /* ignore corrupted storage */ }
  return { ...DEFAULT_APPEARANCE };
}

let appearance = loadAppearance();

function saveAppearance() {
  localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
}

const wrapHue = (h) => ((h % 360) + 360) % 360;
const hsl = (h, s, l, a) => `hsl(${Math.round(wrapHue(h))} ${Math.round(s)}% ${Math.round(l)}%${a != null ? ` / ${a}` : ''})`;

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return { h: 262, s: 72, l: 55 };
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h: wrapHue(h), s: s * 100, l: l * 100 };
}

function getBaseColor() {
  if (appearance.preset === 'custom') {
    return { h: appearance.customHue, s: appearance.customSat, scheme: appearance.scheme };
  }
  return APPEARANCE_PRESETS.find((p) => p.id === appearance.preset) || APPEARANCE_PRESETS[0];
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function relLuminance([r, g, b]) {
  const c = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

// Darkens a color just enough that white text stays readable on it (WCAG contrast).
function fitOnWhite(h, s, l, min = 3.8, floor = 30) {
  let L = l;
  while (L > floor && 1.05 / (relLuminance(hslToRgb(wrapHue(h), s, L)) + 0.05) < min) L -= 1;
  return L;
}

function buildPalette(base, dark) {
  const { h, s, scheme } = base;
  const sat = clamp(s, 18, 92);
  const softSat = clamp(sat, 30, 90);
  const nsat = clamp(sat * 0.45, 12, 36); // neutrals carry a whisper of the base hue
  const mono = scheme === 'monochromatic';
  const aH = mono ? h : h + (SCHEMES[scheme]?.offset ?? 30);
  const aSat = mono ? Math.max(18, sat - 12) : sat;

  const pL = fitOnWhite(h, sat, dark ? 62 : 50);
  const accL = mono ? (dark ? 80 : 62) : (dark ? 70 : 48);

  return {
    h,
    primary: hsl(h, sat, pL),
    primaryHover: hsl(h, sat, Math.max(24, pL - 8)),
    primarySoft: dark ? hsl(h, sat, 62, 0.16) : hsl(h, softSat, 95),
    primaryBorder: dark ? hsl(h, sat, 62, 0.38) : hsl(h, softSat, 84),
    accent: hsl(aH, aSat, accL),
    accentHover: hsl(aH, aSat, Math.min(92, accL + 8)),
    accentDeep: hsl(aH, aSat, fitOnWhite(aH, aSat, mono ? 46 : 50, 3.2)),
    accentSoft: dark ? hsl(aH, aSat, 70, 0.16) : hsl(aH, clamp(aSat, 30, 90), 95),
    accentBorder: dark ? hsl(aH, aSat, 70, 0.36) : hsl(aH, clamp(aSat, 30, 90), 84),

    // 60% tinted neutral canvas
    canvas: dark ? hsl(h, nsat, 7) : hsl(h, clamp(nsat + 24, 34, 60), 93.5),
    surface: dark ? hsl(h, nsat, 10.5) : hsl(h, 55, 99.4),
    subtle: dark ? hsl(h, nsat, 14) : hsl(h, clamp(nsat + 20, 30, 56), 95.5),
    muted: dark ? hsl(h, nsat, 18) : hsl(h, clamp(nsat + 18, 28, 52), 91),
    border: dark ? hsl(h, nsat - 2, 21) : hsl(h, clamp(nsat + 12, 26, 46), 85.5),
    borderStrong: dark ? hsl(h, nsat - 2, 29) : hsl(h, clamp(nsat + 8, 22, 40), 75),
    text: dark ? hsl(h, 25, 95) : hsl(h, 46, 11),
    text2: dark ? hsl(h, 18, 80) : hsl(h, 22, 32),
    textMuted: dark ? hsl(h, 13, 65) : hsl(h, 13, 38),

    // Sidebar / deck surfaces (always deep, tinted by the base hue)
    navy950: hsl(h, clamp(nsat + 6, 20, 44), 5.5),
    navy900: hsl(h, clamp(nsat + 4, 20, 42), 9),
    navy800: hsl(h, clamp(nsat + 2, 18, 38), 15),
    navLabel: hsl(h, 16, 58),

    // Ambient glows (10% accent energy on the 60% canvas)
    glowA: hsl(h, sat, dark ? 55 : 58, dark ? 0.1 : 0.17),
    glowB: hsl(aH, aSat, dark ? 55 : 58, dark ? 0.08 : 0.13),
    glowA2: hsl(h, sat, 55, 0.3),
    glowB2: hsl(aH, aSat, 50, 0.24),

    // Scrollbar
    track: hsl(h, 30, dark ? 13 : 93),
    trackEdge: hsl(h, 26, dark ? 22 : 84),
    swatchTint: dark ? hsl(h, nsat, 16) : hsl(h, clamp(nsat + 24, 34, 60), 93.5),
  };
}

function buildAppearanceCSS(p, dark) {
  const size = appearance.scrollbar === 'regular' ? 12 : 8;
  return `
/* ---- Scrollbars (generated from the active palette) ---- */
/* NOTE: scrollbar-width / scrollbar-color are only used for Firefox. Setting them in Chrome
   disables the custom ::-webkit-scrollbar styling below. */
@supports not selector(::-webkit-scrollbar) {
  * { scrollbar-width: ${appearance.scrollbar === 'regular' ? 'auto' : 'thin'}; scrollbar-color: ${p.primary} ${p.track}; }
}
::-webkit-scrollbar { width: ${size + 4}px; height: ${size + 4}px; background: transparent; }
::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
::-webkit-scrollbar-track {
  background: ${p.track};
  border-radius: 999px;
  box-shadow: inset 0 0 0 1px ${p.trackEdge};
}
::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb {
  border-radius: 999px;
  border: 2px solid ${p.track};
  background-clip: padding-box;
  background-color: ${p.primary};
  transition: background-color .2s ease;
}
::-webkit-scrollbar-thumb:horizontal { background-image: linear-gradient(90deg, ${p.primary}, ${p.accent}); }
::-webkit-scrollbar-thumb:vertical { background-image: linear-gradient(180deg, ${p.primary}, ${p.accent}); }
::-webkit-scrollbar-thumb:hover { background-color: ${p.primaryHover}; background-image: linear-gradient(90deg, ${p.primaryHover}, ${p.accentHover}); }
::-webkit-scrollbar-thumb:vertical:hover { background-image: linear-gradient(180deg, ${p.primaryHover}, ${p.accentHover}); }
::-webkit-scrollbar-thumb:active { background-color: ${p.accentHover}; }
.sidebar ::-webkit-scrollbar-track, .deck-stage::-webkit-scrollbar-track { background: rgba(255,255,255,.05); box-shadow: none; }
.sidebar ::-webkit-scrollbar-thumb, .deck-stage::-webkit-scrollbar-thumb { border-color: transparent; }

/* ---- Whole-page palette: surfaces that your stylesheet hardcodes ---- */
html, body { background-color: var(--bg-canvas); }
body {
  background-image:
    radial-gradient(900px 520px at 100% 0%, ${p.glowA}, transparent 70%),
    radial-gradient(800px 520px at 14% 100%, ${p.glowB}, transparent 70%);
  background-attachment: fixed;
  background-repeat: no-repeat;
}
.nav-item.active {
  background: linear-gradient(90deg, ${p.primary}, ${p.accentDeep});
  box-shadow: 0 6px 18px -6px ${p.primary};
}
.nav-section-label { color: ${p.navLabel}; }
.user-avatar { background: linear-gradient(135deg, ${p.primary}, ${p.accentDeep}); }
.auth-hero {
  background:
    radial-gradient(circle at 12% 15%, ${p.glowA2}, transparent 45%),
    radial-gradient(circle at 88% 85%, ${p.glowB2}, transparent 48%),
    linear-gradient(155deg, var(--navy-950) 0%, var(--navy-900) 55%, var(--navy-800) 100%);
}
.deck-overlay { background: var(--navy-950); }
.deck-topbar { background: ${hsl(p.h, 40, 9, 0.92)}; }
.deck-slide { background: linear-gradient(145deg, var(--navy-900) 0%, var(--navy-800) 100%); }
.deck-slide-tag { color: ${p.accent}; }

/* ---- Appearance settings UI ---- */
.ap-section { margin-bottom: 26px; }
.ap-section:last-child { margin-bottom: 0; }
.ap-label { font-size: .74rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted, #64748b); margin: 0 0 10px; }
.ap-seg { display: inline-flex; gap: 4px; padding: 4px; border: 1px solid var(--border, #334155); border-radius: 12px; background: var(--bg-subtle, transparent); }
.ap-seg button { border: 0; background: transparent; color: var(--text-muted, #64748b); font: inherit; font-weight: 600; font-size: .85rem; padding: 8px 16px; border-radius: 9px; cursor: pointer; transition: all .15s ease; }
.ap-seg button:hover { color: var(--text-primary, inherit); }
.ap-seg button.active { background: ${p.primary}; color: #fff; box-shadow: 0 4px 14px -4px ${p.primary}; }
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 12px; }
.ap-swatch { text-align: left; font: inherit; color: var(--text-primary, inherit); background: var(--bg-subtle, transparent); border: 1.5px solid var(--border, #334155); border-radius: 14px; padding: 12px; cursor: pointer; transition: transform .15s ease, border-color .15s ease, box-shadow .15s ease; }
.ap-swatch:hover { transform: translateY(-2px); border-color: ${p.accent}; }
.ap-swatch.active { border-color: ${p.primary}; box-shadow: 0 0 0 3px ${p.primarySoft}; }
.ap-dots { display: flex; height: 34px; border-radius: 9px; overflow: hidden; margin-bottom: 10px; }
.ap-dots span { flex: 1; }
.ap-dots span:nth-child(1) { flex: 3; }
.ap-dots span:nth-child(2) { flex: 2; }
.ap-swatch strong { display: block; font-size: .86rem; }
.ap-swatch small { color: var(--text-muted, #64748b); font-size: .72rem; }
.ap-custom { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-end; padding: 16px; border: 1.5px dashed var(--border, #334155); border-radius: 14px; }
.ap-custom.active { border-style: solid; border-color: ${p.primary}; }
.ap-custom input[type=color] { width: 56px; height: 42px; padding: 3px; border-radius: 10px; border: 1px solid var(--border, #334155); background: transparent; cursor: pointer; }
.ap-harmony-dots { display: flex; gap: 6px; align-items: center; }
.ap-harmony-dots i { width: 22px; height: 22px; border-radius: 50%; display: inline-block; box-shadow: inset 0 0 0 2px rgba(255,255,255,.18); }
.ap-note { color: var(--text-muted, #64748b); font-size: .8rem; margin: 8px 0 0; }
.ap-scroll-demo { overflow-x: auto; padding-bottom: 6px; border-radius: 10px; }
.ap-scroll-demo > div { display: flex; gap: 10px; width: 1100px; padding: 4px 0 10px; }
.ap-chip { padding: 10px 16px; border-radius: 10px; font-size: .82rem; font-weight: 600; white-space: nowrap; border: 1px solid var(--border, #334155); background: var(--bg-subtle, transparent); }
.ap-chip.p { background: ${p.primarySoft}; border-color: ${p.primary}; color: ${p.primary}; }
.ap-chip.a { border-color: ${p.accent}; color: ${p.accent}; }
`;
}

function applyAppearance() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const p = buildPalette(getBaseColor(), dark);
  const root = document.documentElement.style;
  const vars = {
    '--bg-canvas': p.canvas,
    '--bg-surface': p.surface,
    '--bg-subtle': p.subtle,
    '--bg-muted': p.muted,
    '--border': p.border,
    '--border-strong': p.borderStrong,
    '--text-primary': p.text,
    '--text-secondary': p.text2,
    '--text-muted': p.textMuted,
    '--navy-950': p.navy950,
    '--navy-900': p.navy900,
    '--navy-800': p.navy800,
    '--primary': p.primary,
    '--primary-hover': p.primaryHover,
    '--primary-soft': p.primarySoft,
    '--primary-border': p.primaryBorder,
    '--indigo': p.accent,
    '--indigo-soft': p.accentSoft,
    '--indigo-border': p.accentBorder,
    '--accent': p.accent,
  };
  Object.entries(vars).forEach(([k, v]) => root.setProperty(k, v));
  root.setProperty('color-scheme', dark ? 'dark' : 'light');

  let tag = document.getElementById('cl-appearance-style');
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'cl-appearance-style';
    document.head.appendChild(tag);
  }
  tag.textContent = buildAppearanceCSS(p, dark);
}

function initTheme() {
  const saved = localStorage.getItem('cl_theme') || 'light';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('cl_theme', theme);
  document.getElementById('theme-icon-sun').classList.toggle('hidden', theme !== 'dark');
  document.getElementById('theme-icon-moon').classList.toggle('hidden', theme === 'dark');
  applyAppearance();
  refreshAppearanceCard();
}

// ---------- Appearance card (Settings) ----------
function appearanceCardHTML() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const isCustom = appearance.preset === 'custom';
  const customBase = { h: appearance.customHue, s: appearance.customSat, scheme: appearance.scheme };
  const cp = buildPalette(customBase, dark);
  const customHex = hslToHex(appearance.customHue, appearance.customSat, dark ? 62 : 52);

  const swatches = APPEARANCE_PRESETS.map((preset) => {
    const pal = buildPalette(preset, dark);
    return `
      <button type="button" class="ap-swatch ${appearance.preset === preset.id ? 'active' : ''}" data-ap-preset="${preset.id}">
        <div class="ap-dots"><span style="background:${pal.primary}"></span><span style="background:${pal.accent}"></span><span style="background:${pal.swatchTint}"></span></div>
        <strong>${preset.name}</strong>
        <small>${SCHEMES[preset.scheme].label}</small>
      </button>`;
  }).join('');

  const base = getBaseColor();

  return `
    <div class="ap-section">
      <p class="ap-label">Mode</p>
      <div class="ap-seg">
        <button type="button" data-ap-mode="light" class="${!dark ? 'active' : ''}">Light</button>
        <button type="button" data-ap-mode="dark" class="${dark ? 'active' : ''}">Dark</button>
      </div>
    </div>

    <div class="ap-section">
      <p class="ap-label">Color Palettes</p>
      <div class="ap-grid">${swatches}</div>
      <p class="ap-note">Income (green) and expense (red) colors stay fixed in every palette so your numbers always read the same way.</p>
    </div>

    <div class="ap-section">
      <p class="ap-label">Build Your Own</p>
      <div class="ap-custom ${isCustom ? 'active' : ''}">
        <div class="form-group" style="margin:0;"><label>Base Color</label>
          <input type="color" id="ap-custom-color" value="${customHex}"/>
        </div>
        <div class="form-group" style="margin:0;min-width:210px;"><label>Color Harmony</label>
          <select id="ap-scheme">
            ${Object.entries(SCHEMES).map(([key, s]) => `<option value="${key}" ${appearance.scheme === key ? 'selected' : ''}>${s.label}</option>`).join('')}
          </select>
        </div>
        <div>
          <label style="display:block;font-size:.8rem;margin-bottom:8px;">Resulting Palette</label>
          <div class="ap-harmony-dots">
            <i style="background:${cp.primary}" title="Primary"></i>
            <i style="background:${cp.accent}" title="Accent"></i>
            <i style="background:${cp.swatchTint}" title="Neutral tint"></i>
          </div>
        </div>
      </div>
      <p class="ap-note">${SCHEMES[appearance.scheme].note}</p>
    </div>

    <div class="ap-section">
      <p class="ap-label">Scrollbar Style</p>
      <div class="ap-seg">
        <button type="button" data-ap-sb="slim" class="${appearance.scrollbar === 'slim' ? 'active' : ''}">Slim</button>
        <button type="button" data-ap-sb="regular" class="${appearance.scrollbar === 'regular' ? 'active' : ''}">Regular</button>
      </div>
      <div class="ap-scroll-demo" style="margin-top:14px;">
        <div>
          <span class="ap-chip p">Primary</span><span class="ap-chip a">Accent</span>
          <span class="ap-chip">Neutral</span><span class="ap-chip p">Scroll sideways to preview your scrollbar</span>
          <span class="ap-chip a">Gradient follows your palette</span><span class="ap-chip">Track is tinted with the base hue</span>
          <span class="ap-chip p">Hover the thumb for a lighter glow</span>
        </div>
      </div>
    </div>

    <button type="button" class="btn btn-outline" id="ap-reset-btn">Reset to Default</button>
    <span class="ap-note" style="margin-left:12px;">Active: ${isCustom ? 'Custom' : (APPEARANCE_PRESETS.find((x) => x.id === appearance.preset)?.name || '')} · ${SCHEMES[base.scheme].label}</span>
  `;
}

function refreshAppearanceCard() {
  const host = document.getElementById('appearance-card-body');
  if (!host) return;
  host.innerHTML = appearanceCardHTML();
  bindAppearanceControls();
}

function bindAppearanceControls() {
  const host = document.getElementById('appearance-card-body');
  if (!host) return;
  const commit = () => { saveAppearance(); applyAppearance(); refreshAppearanceCard(); };

  host.querySelectorAll('[data-ap-preset]').forEach((b) => b.addEventListener('click', () => {
    appearance.preset = b.dataset.apPreset;
    commit();
  }));
  host.querySelectorAll('[data-ap-mode]').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.apMode)));
  host.querySelectorAll('[data-ap-sb]').forEach((b) => b.addEventListener('click', () => {
    appearance.scrollbar = b.dataset.apSb;
    commit();
  }));

  const color = document.getElementById('ap-custom-color');
  color.addEventListener('input', (e) => {
    const { h, s } = hexToHsl(e.target.value);
    appearance.preset = 'custom';
    appearance.customHue = Math.round(h);
    appearance.customSat = Math.round(Math.max(30, Math.min(90, s)));
    applyAppearance(); // live preview while dragging (no re-render so the picker stays open)
  });
  color.addEventListener('change', commit);

  document.getElementById('ap-scheme').addEventListener('change', (e) => {
    appearance.scheme = e.target.value;
    appearance.preset = 'custom';
    commit();
  });

  document.getElementById('ap-reset-btn').addEventListener('click', () => {
    appearance = { ...DEFAULT_APPEARANCE };
    commit();
    toast('Appearance reset to default');
  });
}

// ==================== AUTH & BOOTSTRAP ====================
function updateUserUI() {
  if (!state.user) return;
  els.userName.textContent = state.user.full_name;
  els.userEmail.textContent = state.user.email;
  const initials = state.user.full_name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  els.userAvatar.textContent = initials || 'CL';
}

function showAuth() {
  els.appShell.classList.add('hidden');
  els.authScreen.classList.remove('hidden');
}

async function enterApp(user) {
  state.user = user;
  updateUserUI();
  els.authScreen.classList.add('hidden');
  els.appShell.classList.remove('hidden');
  await refreshAllData();
  renderCurrentView();
}

async function refreshAllData() {
  const m = state.selectedMonth;
  const [dash, sal, exp, loans, cont, pen] = await Promise.all([
    apiRequest(`/api/dashboard?month=${encodeURIComponent(m)}`),
    apiRequest('/api/salaries'),
    apiRequest('/api/expenses'),
    apiRequest('/api/loans'),
    apiRequest('/api/contributions'),
    apiRequest('/api/penalties'),
  ]);
  state.dashboard = dash;
  state.salaries = sal.items || [];
  state.expenses = exp.items || [];
  state.budgets = exp.budgets || [];
  state.loans = loans.items || [];
  state.contributions = cont.items || [];
  state.penalties = pen.items || [];

  // Sidebar alert badges
  const overdueCount = state.loans.filter((l) => l.status === 'Overdue').length;
  if (els.navOverdueBadge) {
    els.navOverdueBadge.textContent = String(overdueCount);
    els.navOverdueBadge.classList.toggle('hidden', overdueCount === 0);
  }

  // The Penalties & Interest sidebar item (and its badge) was removed; keep this safe if the badge is missing
  if (els.navUnpaidBadge) {
    const unpaidCount = state.penalties.filter((p) => p.status === 'Unpaid').length;
    els.navUnpaidBadge.textContent = String(unpaidCount);
    els.navUnpaidBadge.classList.toggle('hidden', unpaidCount === 0);
  }
}

function setView(view) {
  state.activeView = view;
  if (state.bulkDelete.activeTab !== view) {
    state.bulkDelete.activeTab = null;
    state.bulkDelete.selectedIds.clear();
  }
  if (state.bulkCopy.activeTab !== view) {
    state.bulkCopy.activeTab = null;
    state.bulkCopy.selectedIds.clear();
  }
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  const [title, subtitle] = VIEW_META[view] || VIEW_META.dashboard;
  els.pageTitle.textContent = title;
  els.pageSubtitle.textContent = subtitle;
  closeSidebarMobile();
  renderCurrentView();
}

function closeSidebarMobile() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.classList.add('hidden');
}

function renderCurrentView() {
  switch (state.activeView) {
    case 'dashboard': renderDashboardView(); break;
    case 'salary': renderSalaryView(); break;
    case 'expenses': renderExpensesView(); break;
    case 'loans': renderLoansView(); break;
    case 'contributions': renderContributionsView(); break;
    case 'penalties': renderPenaltiesView(); break;
    case 'reports': renderReportsView(); break;
    case 'settings': renderSettingsView(); break;
    default: renderDashboardView();
  }
}

// ==================== 1. DASHBOARD VIEW ====================
function renderDashboardView() {
  const d = state.dashboard;
  if (!d) return;
  const k = d.kpis;
  const currency = state.user.currency;
  const goalPct = Number(state.user.savings_goal_pct || 20);
  const netTone = k.net_cashflow >= 0 ? 'emerald' : 'crimson';

  els.mainContent.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">6-Month Cash Flow Performance</h3>
            <p class="card-subtitle">Net Salary vs. Monthly Expenses vs. Personal Contributions</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="dash-open-deck">Launch Deck</button>
        </div>
        <div class="card-body">
          ${renderCashFlowChart(d.trend, currency)}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Expense Allocation</h3>
            <p class="card-subtitle">${escapeHtml(formatMonthLabel(d.month))} spending by category</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-goto="expenses">Manage</button>
        </div>
        <div class="card-body">
          ${renderExpenseDonut(d.expense_by_category, currency)}
        </div>
      </div>
    </div>

    <div class="grid-equal-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Budget Utilization</h3>
            <p class="card-subtitle">Color-coded monthly category limits</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-goto="expenses">Edit Budgets</button>
        </div>
        <div class="card-body">
          ${
            d.budgets.length
              ? d.budgets
                  .slice(0, 6)
                  .map((b) => {
                    const cls = b.pct > 100 ? 'crimson' : b.pct >= 80 ? 'amber' : 'emerald';
                    return `
                    <div class="budget-item">
                      <div class="budget-row-top">
                        <strong>${escapeHtml(b.category)}</strong>
                        <span class="num">${escapeHtml(money(b.spent))} <span class="text-muted">/ ${escapeHtml(money(b.monthly_limit))} (${b.pct}%)</span></span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill ${cls}" style="width:${Math.min(100, b.pct)}%"></div>
                      </div>
                    </div>`;
                  })
                  .join('')
              : '<div class="empty-state"><strong>No budgets configured</strong>Set monthly limits in the Expenses module.</div>'
          }
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Recent Financial Activity</h3>
            <p class="card-subtitle">Latest salary, expenses, contributions &amp; charges</p>
          </div>
          <a href="/api/export/xlsx" class="btn btn-emerald btn-sm">Export Excel (.xlsx)</a>
        </div>
        <div class="card-body">
          ${
            d.recent_activity.length
              ? `<div class="activity-list">
                ${d.recent_activity
                  .map((a) => {
                    const badgeCls =
                      a.direction === 'in'
                        ? 'badge-emerald'
                        : a.direction === 'contrib'
                        ? 'badge-indigo'
                        : a.direction === 'alert'
                        ? 'badge-amber'
                        : 'badge-crimson';
                    const sign = a.direction === 'in' ? '+' : '-';
                    const amtCls = a.direction === 'in' ? 'text-emerald' : a.direction === 'contrib' ? 'text-indigo' : 'text-crimson';
                    return `
                    <div class="activity-row">
                      <div class="activity-meta">
                        <strong>${escapeHtml(a.title)}</strong>
                        <span>${escapeHtml(formatDate(a.date))} • <span class="badge ${badgeCls}">${escapeHtml(a.type)}</span></span>
                      </div>
                      <div class="num ${amtCls}">${sign}${escapeHtml(money(a.amount))}</div>
                    </div>`;
                  })
                  .join('')}
              </div>`
              : '<div class="empty-state"><strong>No transactions recorded yet</strong>Use "+ Quick Entry" above to log your first salary, expense, or loan.</div>'
          }
        </div>
      </div>
    </div>
  `;

  els.mainContent.querySelectorAll('[data-goto]').forEach((b) => {
    b.addEventListener('click', () => setView(b.dataset.goto));
  });
  const deckBtn = document.getElementById('dash-open-deck');
  if (deckBtn) deckBtn.addEventListener('click', openDeck);
}

// ==================== 2. SALARY & BASIC PAY VIEW ====================
// ==================== BULK DELETE & TAB-LOCKED COPY/PASTE ====================
const BULK_DELETE_CONFIG = {
  salary: { endpoint: '/api/salaries', singular: 'salary record', plural: 'salary records' },
  expenses: { endpoint: '/api/expenses', singular: 'expense', plural: 'expenses' },
  loans: { endpoint: '/api/loans', singular: 'loan', plural: 'loans' },
  contributions: { endpoint: '/api/contributions', singular: 'contribution', plural: 'contributions' },
  penalties: { endpoint: '/api/penalties', singular: 'penalty/interest entry', plural: 'penalty/interest entries' },
};

const CLIPBOARD_TAB_LABEL = {
  salary: 'Salary & Basic Pay',
  expenses: 'Monthly Expenses',
};

function isBulkMode(tab) {
  return state.bulkDelete.activeTab === tab;
}

function isBulkCopyMode(tab) {
  return state.bulkCopy.activeTab === tab;
}

function isSelectionMode(tab) {
  return isBulkMode(tab) || isBulkCopyMode(tab);
}

function renderBulkControlsHTML(tab, totalVisible) {
  if (!totalVisible || isBulkCopyMode(tab)) return '';
  if (!isBulkMode(tab)) {
    return `<button type="button" class="btn btn-outline btn-sm" data-bulk-enter="${tab}">Delete</button>`;
  }
  const count = state.bulkDelete.selectedIds.size;
  const allSelected = totalVisible > 0 && count >= totalVisible;
  return `
    <button type="button" class="btn btn-outline btn-sm" data-bulk-select-all="${tab}">${allSelected ? 'Deselect All' : 'Select All'}</button>
    <button type="button" class="btn btn-sm" data-bulk-confirm="${tab}" ${count === 0 ? 'disabled' : ''} style="background:var(--crimson,#dc2626);color:#fff;border:1px solid var(--crimson,#dc2626);opacity:${count === 0 ? '0.5' : '1'};">Delete Selected (${count})</button>
    <button type="button" class="btn btn-ghost btn-sm" data-bulk-cancel="${tab}">Cancel</button>
  `;
}

function renderBulkCopyControlsHTML(tab, totalVisible) {
  if (!totalVisible || isBulkMode(tab)) return '';
  if (!isBulkCopyMode(tab)) {
    return `<button type="button" class="btn btn-outline btn-sm" data-copy-enter="${tab}">Copy</button>`;
  }
  const count = state.bulkCopy.selectedIds.size;
  const allSelected = totalVisible > 0 && count >= totalVisible;
  const hasClipboard = state.clipboard.tab === tab && state.clipboard.items.length > 0;
  return `
    <button type="button" class="btn btn-outline btn-sm" data-copy-select-all="${tab}">${allSelected ? 'Deselect All' : 'Select All'}</button>
    <button type="button" class="btn btn-sm" data-copy-confirm="${tab}" ${count === 0 ? 'disabled' : ''} style="background:var(--primary,#4f46e5);color:#fff;border:1px solid var(--primary,#4f46e5);opacity:${count === 0 ? '0.5' : '1'};">Copy Selected (${count})</button>
    <button type="button" class="btn btn-outline btn-sm" id="paste-${tab}-btn" ${hasClipboard ? '' : 'disabled'} style="opacity:${hasClipboard ? '1' : '0.5'};" title="${hasClipboard ? `Paste copied: ${escapeHtml(state.clipboard.label)}` : 'Copy one or more rows first'}">${hasClipboard ? `Paste (${escapeHtml(state.clipboard.label)})` : 'Paste'}</button>
    <button type="button" class="btn btn-ghost btn-sm" data-copy-cancel="${tab}">Cancel</button>
  `;
}

function bindBulkDeleteControls(tab, visibleIds) {
  const enterBtn = els.mainContent.querySelector(`[data-bulk-enter="${tab}"]`);
  if (enterBtn) {
    enterBtn.addEventListener('click', () => {
      state.bulkCopy.activeTab = null;
      state.bulkCopy.selectedIds.clear();
      state.clipboard = { tab: null, label: '', items: [] };
      state.bulkDelete.activeTab = tab;
      state.bulkDelete.selectedIds.clear();
      renderCurrentView();
    });
  }

  const cancelBtn = els.mainContent.querySelector(`[data-bulk-cancel="${tab}"]`);
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      state.bulkDelete.activeTab = null;
      state.bulkDelete.selectedIds.clear();
      renderCurrentView();
    });
  }

  const syncSelectionUI = () => {
    const count = state.bulkDelete.selectedIds.size;
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkDelete.selectedIds.has(id));
    const selAllBtn = els.mainContent.querySelector(`[data-bulk-select-all="${tab}"]`);
    if (selAllBtn) selAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
    const masterCb = els.mainContent.querySelector(`[data-bulk-master="${tab}"]`);
    if (masterCb) {
      masterCb.checked = allSelected;
      masterCb.indeterminate = count > 0 && !allSelected;
    }
    const confirmBtn = els.mainContent.querySelector(`[data-bulk-confirm="${tab}"]`);
    if (confirmBtn) {
      confirmBtn.textContent = `Delete Selected (${count})`;
      confirmBtn.disabled = count === 0;
      confirmBtn.style.opacity = count === 0 ? '0.5' : '1';
    }
  };

  const toggleAll = (selectAll) => {
    state.bulkDelete.selectedIds.clear();
    if (selectAll) visibleIds.forEach((id) => state.bulkDelete.selectedIds.add(id));
    els.mainContent.querySelectorAll(`[data-bulk-cb="${tab}"]`).forEach((cb) => {
      cb.checked = selectAll;
    });
    syncSelectionUI();
  };

  const selAllBtn = els.mainContent.querySelector(`[data-bulk-select-all="${tab}"]`);
  if (selAllBtn) {
    selAllBtn.addEventListener('click', () => {
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkDelete.selectedIds.has(id));
      toggleAll(!allSelected);
    });
  }

  const masterCb = els.mainContent.querySelector(`[data-bulk-master="${tab}"]`);
  if (masterCb) {
    masterCb.addEventListener('change', () => toggleAll(masterCb.checked));
  }

  els.mainContent.querySelectorAll(`[data-bulk-cb="${tab}"]`).forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = Number(cb.dataset.bulkId);
      if (cb.checked) state.bulkDelete.selectedIds.add(id);
      else state.bulkDelete.selectedIds.delete(id);
      syncSelectionUI();
    });
  });

  const confirmBtn = els.mainContent.querySelector(`[data-bulk-confirm="${tab}"]`);
  if (confirmBtn) {
    confirmBtn.addEventListener('click', async () => {
      const ids = Array.from(state.bulkDelete.selectedIds);
      if (!ids.length) return;
      const cfg = BULK_DELETE_CONFIG[tab];
      const label = ids.length === 1 ? cfg.singular : cfg.plural;
      if (!confirm(`Delete ${ids.length} selected ${label}? This cannot be undone.`)) return;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Deleting...';
      try {
        for (const id of ids) {
          await apiRequest(`${cfg.endpoint}/${id}`, { method: 'DELETE' });
        }
        state.bulkDelete.activeTab = null;
        state.bulkDelete.selectedIds.clear();
        toast(`Deleted ${ids.length} ${label}`);
        await refreshAllData();
        renderCurrentView();
      } catch (err) {
        toast(err.message || 'Failed to delete selected items', 'error');
        renderCurrentView();
      }
    });
  }
}

function serializeRecordForClipboard(tab, rec) {
  if (tab === 'salary') {
    return {
      label: rec.period_label || formatDate(rec.pay_date),
      payload: {
        pay_date: rec.pay_date,
        pay_frequency: rec.pay_frequency,
        period_label: rec.period_label,
        employer: rec.employer || '',
        basic_pay: Number(rec.basic_pay) || 0,
        allowances: Number(rec.allowances) || 0,
        overtime_pay: Number(rec.overtime_pay) || 0,
        bonuses: Number(rec.bonuses) || 0,
        other_income: Number(rec.other_income) || 0,
        tax_deduction: Number(rec.tax_deduction) || 0,
        statutory_deduction: Number(rec.statutory_deduction) || 0,
        loan_deduction: Number(rec.loan_deduction) || 0,
        other_deduction: Number(rec.other_deduction) || 0,
        notes: rec.notes || '',
      },
    };
  }
  if (tab === 'expenses') {
    return {
      label: rec.description || rec.category || 'Expense',
      payload: {
        expense_date: rec.expense_date,
        description: rec.description,
        category: rec.category,
        amount: Number(rec.amount) || 0,
        payment_method: rec.payment_method,
        merchant: rec.merchant || '',
        is_recurring: Boolean(rec.is_recurring),
        notes: rec.notes || '',
      },
    };
  }
  return null;
}

function copyRecordsToClipboard(tab, records) {
  const serialized = records.map((rec) => serializeRecordForClipboard(tab, rec)).filter(Boolean);
  if (!serialized.length) return;
  const cfg = BULK_DELETE_CONFIG[tab];
  const label =
    serialized.length === 1
      ? serialized[0].label
      : `${serialized.length} ${cfg ? cfg.plural : 'items'}`;
  state.clipboard = {
    tab,
    label,
    items: serialized.map((s) => s.payload),
  };
  const tabHint = tab === 'salary' ? 'Salary tab only' : 'Monthly Expenses tab only';
  if (serialized.length === 1) {
    const kind = tab === 'salary' ? 'salary' : 'expense';
    toast(`Copied ${kind} "${label}" (${tabHint})`);
  } else {
    toast(`Copied ${label} (${tabHint})`);
  }
  renderCurrentView();
}

function copyRecordToClipboard(tab, rec) {
  state.bulkDelete.activeTab = null;
  state.bulkDelete.selectedIds.clear();
  state.bulkCopy.activeTab = tab;
  state.bulkCopy.selectedIds.clear();
  copyRecordsToClipboard(tab, [rec]);
}

function bindBulkCopyControls(tab, visibleRecords) {
  const visibleIds = visibleRecords.map((r) => r.id);
  const visibleIdSet = new Set(visibleIds);
  if (isBulkCopyMode(tab)) {
    for (const id of Array.from(state.bulkCopy.selectedIds)) {
      if (!visibleIdSet.has(id)) state.bulkCopy.selectedIds.delete(id);
    }
  }

  const enterBtn = els.mainContent.querySelector(`[data-copy-enter="${tab}"]`);
  if (enterBtn) {
    enterBtn.addEventListener('click', () => {
      state.bulkDelete.activeTab = null;
      state.bulkDelete.selectedIds.clear();
      state.bulkCopy.activeTab = tab;
      state.bulkCopy.selectedIds.clear();
      renderCurrentView();
    });
  }

  const cancelBtn = els.mainContent.querySelector(`[data-copy-cancel="${tab}"]`);
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      state.bulkCopy.activeTab = null;
      state.bulkCopy.selectedIds.clear();
      state.clipboard = { tab: null, label: '', items: [] };
      renderCurrentView();
    });
  }

  const syncSelectionUI = () => {
    const count = state.bulkCopy.selectedIds.size;
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkCopy.selectedIds.has(id));
    const selAllBtn = els.mainContent.querySelector(`[data-copy-select-all="${tab}"]`);
    if (selAllBtn) selAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
    const masterCb = els.mainContent.querySelector(`[data-copy-master="${tab}"]`);
    if (masterCb) {
      masterCb.checked = allSelected;
      masterCb.indeterminate = count > 0 && !allSelected;
    }
    const confirmBtn = els.mainContent.querySelector(`[data-copy-confirm="${tab}"]`);
    if (confirmBtn) {
      confirmBtn.textContent = `Copy Selected (${count})`;
      confirmBtn.disabled = count === 0;
      confirmBtn.style.opacity = count === 0 ? '0.5' : '1';
    }
  };

  const toggleAll = (selectAll) => {
    state.bulkCopy.selectedIds.clear();
    if (selectAll) visibleIds.forEach((id) => state.bulkCopy.selectedIds.add(id));
    els.mainContent.querySelectorAll(`[data-copy-cb="${tab}"]`).forEach((cb) => {
      cb.checked = selectAll;
    });
    syncSelectionUI();
  };

  const selAllBtn = els.mainContent.querySelector(`[data-copy-select-all="${tab}"]`);
  if (selAllBtn) {
    selAllBtn.addEventListener('click', () => {
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => state.bulkCopy.selectedIds.has(id));
      toggleAll(!allSelected);
    });
  }

  const masterCb = els.mainContent.querySelector(`[data-copy-master="${tab}"]`);
  if (masterCb) {
    masterCb.addEventListener('change', () => toggleAll(masterCb.checked));
  }

  els.mainContent.querySelectorAll(`[data-copy-cb="${tab}"]`).forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = Number(cb.dataset.copyId);
      if (cb.checked) state.bulkCopy.selectedIds.add(id);
      else state.bulkCopy.selectedIds.delete(id);
      syncSelectionUI();
    });
  });

  const confirmBtn = els.mainContent.querySelector(`[data-copy-confirm="${tab}"]`);
  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      const selected = visibleRecords.filter((r) => state.bulkCopy.selectedIds.has(r.id));
      if (!selected.length) return;
      state.bulkCopy.selectedIds.clear();
      copyRecordsToClipboard(tab, selected);
    });
  }

  if (isBulkCopyMode(tab)) {
    syncSelectionUI();
  }
}

async function pasteClipboardToTab(tab) {
  if (!state.clipboard.items.length || !state.clipboard.tab) {
    toast('Nothing copied yet', 'error');
    return;
  }
  if (state.clipboard.tab !== tab) {
    const srcName = CLIPBOARD_TAB_LABEL[state.clipboard.tab] || state.clipboard.tab;
    toast(`Cannot paste here — copied item belongs to ${srcName} only.`, 'error');
    return;
  }
  const pasteBtn = document.getElementById(`paste-${tab}-btn`);
  if (pasteBtn) {
    pasteBtn.disabled = true;
    pasteBtn.textContent = 'Pasting...';
  }
  try {
    const endpoint = tab === 'salary' ? '/api/salaries' : '/api/expenses';
    for (const item of state.clipboard.items) {
      await apiRequest(endpoint, { method: 'POST', body: { ...item } });
    }
    const count = state.clipboard.items.length;
    const msg =
      count === 1
        ? `Pasted "${state.clipboard.label}" to ${CLIPBOARD_TAB_LABEL[tab]}`
        : `Pasted ${state.clipboard.label} to ${CLIPBOARD_TAB_LABEL[tab]}`;
    toast(msg);
    await refreshAllData();
    renderCurrentView();
  } catch (err) {
    toast(err.message || 'Paste failed', 'error');
    renderCurrentView();
  }
}

function clearClipboard() {
  state.clipboard = { tab: null, label: '', items: [] };
  renderCurrentView();
}

function renderPasteButtonHTML(tab) {
  return '';
}

function renderSalaryView() {
  const m = state.selectedMonth;
  const monthRows = state.salaries.filter((r) => (r.pay_date || '').startsWith(m));
  const sum = (arr, k) => arr.reduce((s, r) => s + (Number(r[k]) || 0), 0);

  const mBasic = sum(monthRows, 'basic_pay');
  const mGross = sum(monthRows, 'gross_pay');
  const mDed = sum(monthRows, 'total_deductions');
  const mNet = sum(monthRows, 'net_pay');

  const bulk = isBulkMode('salary');
  const copyMode = isBulkCopyMode('salary');
  const selecting = bulk || copyMode;
  const salaryIds = state.salaries.map((r) => r.id);

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Salary &amp; Payslip Register</h3>
          <p class="card-subtitle">Complete history of basic pay, allowances, overtime, bonuses, and statutory/tax deductions</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderPasteButtonHTML('salary')}
          ${renderBulkCopyControlsHTML('salary', salaryIds.length)}
          ${renderBulkControlsHTML('salary', salaryIds.length)}
          <button type="button" class="btn btn-primary" id="add-salary-btn">+ Add Salary / Payslip</button>
        </div>
      </div>
      <div class="table-wrap">
        ${
          state.salaries.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${
                    bulk
                      ? `<th data-nosort style="width:36px;"><input type="checkbox" data-bulk-master="salary" aria-label="Select all salaries"/></th>`
                      : copyMode
                        ? `<th data-nosort style="width:36px;"><input type="checkbox" data-copy-master="salary" aria-label="Select all salaries to copy"/></th>`
                        : ''
                  }
                  <th>Pay Date</th>
                  <th>Date Period &amp; Employer</th>
                  <th class="num">Basic Pay</th>
                  <th class="num">Allow./OT/Bonus</th>
                  <th class="num">Gross Pay</th>
                  <th class="num">Deductions</th>
                  <th class="num">Net Pay</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${state.salaries
                  .map((r) => {
                    const extras = Number(r.allowances) + Number(r.overtime_pay) + Number(r.bonuses) + Number(r.other_income);
                    return `
                    <tr>
                      ${
                        bulk
                          ? `<td><input type="checkbox" data-bulk-cb="salary" data-bulk-id="${r.id}" ${state.bulkDelete.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary"/></td>`
                          : copyMode
                            ? `<td><input type="checkbox" data-copy-cb="salary" data-copy-id="${r.id}" ${state.bulkCopy.selectedIds.has(r.id) ? 'checked' : ''} aria-label="Select salary to copy"/></td>`
                            : ''
                      }
                      <td><strong>${escapeHtml(formatDate(r.pay_date))}</strong><div class="text-muted" style="font-size:0.75rem;">${escapeHtml(r.pay_frequency)}</div></td>
                      <td><strong>${escapeHtml(r.period_label)}</strong><div class="text-muted" style="font-size:0.78rem;">${escapeHtml(r.employer || '—')}</div></td>
                      <td class="num">${escapeHtml(money(r.basic_pay))}</td>
                      <td class="num">${escapeHtml(money(extras))}</td>
                      <td class="num"><strong>${escapeHtml(money(r.gross_pay))}</strong></td>
                      <td class="num text-crimson">-${escapeHtml(money(r.total_deductions))}</td>
                      <td class="num text-emerald"><strong>${escapeHtml(money(r.net_pay))}</strong></td>
                      <td class="num">
                        <div class="row-actions">
                          ${bulk ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-copy-salary="${r.id}">Copy</button>`}
                          <button type="button" class="btn btn-ghost btn-sm" data-slip="${r.id}">Payslip</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-salary="${r.id}">Edit</button>
                          ${copyMode ? '' : `<button type="button" class="btn btn-link-danger" data-del-salary="${r.id}">Delete</button>`}
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td colspan="${selecting ? 3 : 2}">All Recorded Payroll Totals (${state.salaries.length} entries)</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay') - sum(state.salaries, 'basic_pay')))}</td>
                  <td class="num">${escapeHtml(money(sum(state.salaries, 'gross_pay')))}</td>
                  <td class="num text-crimson">-${escapeHtml(money(sum(state.salaries, 'total_deductions')))}</td>
                  <td class="num text-emerald">${escapeHtml(money(sum(state.salaries, 'net_pay')))}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>`
            : '<div class="empty-state"><strong>No salary records yet</strong>Click "+ Add Salary / Payslip" to record your basic pay and deductions.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('add-salary-btn').addEventListener('click', () => openSalaryModal());
  const pasteSalaryBtn = document.getElementById('paste-salary-btn');
  if (pasteSalaryBtn) pasteSalaryBtn.addEventListener('click', () => pasteClipboardToTab('salary'));
  bindBulkCopyControls('salary', state.salaries);
  bindBulkDeleteControls('salary', salaryIds);
  els.mainContent.querySelectorAll('[data-copy-salary]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(b.dataset.copySalary));
      if (rec) copyRecordToClipboard('salary', rec);
    });
  });
  els.mainContent.querySelectorAll('[data-slip]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(b.dataset.slip));
      if (rec) openPayslipPreview(rec);
    });
  });
  els.mainContent.querySelectorAll('[data-edit-salary]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.salaries.find((x) => x.id === Number(b.dataset.editSalary));
      if (rec) openSalaryModal(rec);
    });
  });
  els.mainContent.querySelectorAll('[data-del-salary]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this salary record?')) return;
      await apiRequest(`/api/salaries/${b.dataset.delSalary}`, { method: 'DELETE' });
      toast('Salary record deleted');
      await refreshAllData();
      renderCurrentView();
    });
  });
}

// ==================== PAYSLIP BREAKDOWN CONFIG ====================
// "roll" = which existing database column the amount is added into, so the
// dashboard, charts and Excel export keep working without backend changes.
const PAYSLIP_MARK = '[[PAYSLIP]]';

const PAYSLIP_FIELDS = {
  earnings: [
    { key: 'days', label: 'Days', count: true },
    { key: 'basicPay', label: 'Basic Pay', roll: 'basic_pay', required: true, multiply: true },
    { key: 'ndPayPrem', label: 'ND Pay Prem', roll: 'overtime_pay' },
    { key: 'riceAllowance', label: 'Rice Allowance', roll: 'allowances', multiply: true },
    { key: 'dailyMeal', label: 'Daily Meal for Graveyard Shift', roll: 'allowances' },
    { key: 'uniform', label: 'Uniform', roll: 'allowances' },
    { key: 'otPay', label: 'O.T. Pay', roll: 'overtime_pay' },
    { key: 'regHolPay', label: 'Reg. Hol. Pay', roll: 'other_income' },
    { key: 'spHolPay', label: 'SP. Hol. Pay', roll: 'other_income' },
    { key: 'leaveWithPay', label: 'Leave with Pay', roll: 'other_income' },
    { key: 'adjustment', label: 'Adjustment', roll: 'other_income' },
  ],
  deductions: [
    { key: 'absences', label: 'Absences', roll: 'other_deduction' },
    { key: 'lateUtOb', label: 'Late, UT + OB', roll: 'other_deduction' },
    { key: 'sssContribution', label: 'SSS Contribution', roll: 'statutory_deduction' },
    { key: 'philhealth', label: 'Philhealth', roll: 'statutory_deduction' },
    { key: 'hmdf', label: 'HMDF', roll: 'statutory_deduction' },
    { key: 'amps', label: 'AMPS', roll: 'other_deduction' },
    { key: 'sssLoan', label: 'SSS Loan', roll: 'loan_deduction' },
    { key: 'sssCalamity', label: 'SSS Calamity', roll: 'loan_deduction' },
    { key: 'hmdfLoan', label: 'HMDF Loan', roll: 'loan_deduction' },
    { key: 'pagibigCalamity', label: 'Pag-ibig Calamity', roll: 'loan_deduction' },
    { key: 'ca', label: 'CA', roll: 'loan_deduction' },
    { key: 'withholdingTax', label: 'Withholding Tax', roll: 'tax_deduction' },
    { key: 'statutory', label: 'Statutory (SSS/PhilHealth/Pag-IBIG)', roll: 'statutory_deduction' },
  ],
  bonuses: [
    { key: 'attendanceBonus', label: 'Attendance Bonus', roll: 'bonuses', multiply: true },
    { key: 'tenureBonus', label: 'Tenure Bonus', roll: 'bonuses' },
    { key: 'oic', label: 'OIC', roll: 'bonuses' },
    { key: 'internalInc', label: 'Internal Inc', roll: 'bonuses' },
    { key: 'external', label: 'External', roll: 'bonuses' },
  ],
};

// ---------- Date Period helpers ----------
// Returns the two period options for a month ("YYYY-MM"): "December 1-15" and "December 16-31"
function getDatePeriods(yyyyMm) {
  const [y, m] = String(yyyyMm).split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate(); // 28, 29, 30 or 31
  const monthName = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long' });
  const pad = (n) => String(n).padStart(2, '0');
  // Pay Date rule: 1-15 is paid on the last day of the same month,
  // 16-end is paid on the 15th of the following month.
  const next = new Date(y, m, 15); // month index m = the next month
  const nextPay = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-15`;
  return [
    { value: 'first', label: `${monthName} 1-15`, start: `${yyyyMm}-01`, end: `${yyyyMm}-15`, pay: `${yyyyMm}-${pad(lastDay)}` },
    { value: 'second', label: `${monthName} 16-${lastDay}`, start: `${yyyyMm}-16`, end: `${yyyyMm}-${pad(lastDay)}`, pay: nextPay },
  ];
}

// All dates inside a Date Period, each with its weekday (0 = Sun ... 6 = Sat)
function getPeriodDates(yyyyMm, periodKey) {
  const periods = getDatePeriods(yyyyMm);
  const p = periods.find((x) => x.value === periodKey) || periods[0];
  const [y, m] = String(yyyyMm).split('-').map(Number);
  const from = Number(p.start.slice(8, 10));
  const to = Number(p.end.slice(8, 10));
  const out = [];
  for (let d = from; d <= to; d++) {
    out.push({ date: `${yyyyMm}-${String(d).padStart(2, '0')}`, day: d, dow: new Date(y, m - 1, d).getDay() });
  }
  return out;
}

// ---------- Breakdown is saved inside the existing "notes" column ----------
function splitSalaryNotes(raw) {
  const s = String(raw || '');
  const i = s.indexOf(PAYSLIP_MARK);
  if (i === -1) return { text: s, details: null };
  let details = null;
  try {
    details = JSON.parse(s.slice(i + PAYSLIP_MARK.length));
  } catch {
    details = null;
  }
  return { text: s.slice(0, i).trim(), details };
}

function packSalaryNotes(text, details) {
  const t = String(text || '').trim();
  return `${t ? `${t}\n` : ''}${PAYSLIP_MARK}${JSON.stringify(details)}`;
}

// Amounts flagged "multiply" are entered as a per-day rate and multiplied by Days
// (if Days is left blank the rate is used as-is, i.e. x1).
const salaryFactor = (days) => (Number(days) > 0 ? Number(days) : 1);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function openPayslipPreview(r) {
  const { text: noteText, details } = splitSalaryNotes(r.notes);
  const num = (v) => Number(v) || 0;

  let earnRows;
  let dedRows;
  let bonusRows;
  if (details) {
    const factor = salaryFactor(details.earnings?.days);
    const ver = details.v || 1;
    const amountOf = (f, v, group) => {
      // v4+ = current flags | v3 = all earnings + Attendance Bonus | v2 = all earnings + all bonuses | v1 = none
      const mult =
        ver >= 4 ? f.multiply
        : ver === 3 ? (group === 'earnings' && !f.count) || f.multiply
        : ver === 2 ? (group === 'earnings' && !f.count) || group === 'bonuses'
        : false;
      return mult ? round2(num(v) * factor) : num(v);
    };
    const pick = (group) =>
      PAYSLIP_FIELDS[group]
        .filter((f) => !f.count && num(details[group]?.[f.key]) !== 0)
        .map((f) => [f.label, amountOf(f, details[group][f.key], group)]);
    earnRows = pick('earnings');
    dedRows = pick('deductions');
    bonusRows = pick('bonuses');
  } else {
    earnRows = [
      ['Basic Pay', num(r.basic_pay)],
      ['Allowances', num(r.allowances)],
      ['Overtime Pay', num(r.overtime_pay)],
      ['Other Income', num(r.other_income)],
    ].filter(([, v]) => v !== 0);
    dedRows = [
      ['Withholding Tax', num(r.tax_deduction)],
      ['Statutory Contributions', num(r.statutory_deduction)],
      ['Loan Payroll Deduction', num(r.loan_deduction)],
      ['Other Deductions', num(r.other_deduction)],
    ].filter(([, v]) => v !== 0);
    bonusRows = [['Bonuses', num(r.bonuses)]].filter(([, v]) => v !== 0);
  }

  const totalBonus = num(r.bonuses);
  const totalEarnings = num(r.gross_pay) - totalBonus;
  const totalDed = num(r.total_deductions);
  const netPay = totalEarnings - totalDed;
  const finalPay = num(r.net_pay);

  const rowsHtml = (rows) =>
    rows.length
      ? rows
          .map(([label, v]) => `<div class="budget-row-top"><span>${escapeHtml(label)}</span><strong class="num">${escapeHtml(money(v))}</strong></div>`)
          .join('')
      : '<div class="text-muted" style="font-size:0.82rem;">—</div>';

  const daysWorked = num(details?.earnings?.days);
  const absentCount = Array.isArray(details?.absent) ? details.absent.length : 0;
  const dutyCount = Array.isArray(details?.weekendDuty) ? details.weekendDuty.length : 0;

  openModal(
    `Payslip Statement — ${r.period_label}`,
    `
    <div style="border:1px solid var(--border);border-radius:10px;padding:18px;background:var(--bg-subtle);">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:14px;">
        <div>
          <strong style="font-size:1.05rem;">${escapeHtml(r.employer || state.user.full_name)}</strong>
          <div class="text-muted" style="font-size:0.82rem;">Employee: ${escapeHtml(state.user.full_name)} • ${escapeHtml(r.pay_frequency)}${daysWorked ? ` • Days: ${escapeHtml(String(daysWorked))}` : ''}${absentCount ? ` • Absent: ${absentCount}` : ''}${dutyCount ? ` • Weekend duty: ${dutyCount}` : ''}</div>
        </div>
        <div style="text-align:right;">
          <div class="badge badge-emerald">Pay Date: ${escapeHtml(formatDate(r.pay_date))}</div>
          <div class="text-muted" style="font-size:0.78rem;margin-top:4px;">${escapeHtml(r.period_label)}</div>
        </div>
      </div>
      <div class="grid-equal-2" style="margin-bottom:14px;">
        <div>
          <div style="font-weight:700;font-size:0.8rem;text-transform:uppercase;color:var(--emerald);margin-bottom:8px;">Basic Pay + Other Income</div>
          ${rowsHtml(earnRows)}
          <div class="budget-row-top" style="border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">
            <strong>Total Earnings</strong><strong class="num">${escapeHtml(money(totalEarnings))}</strong>
          </div>
        </div>
        <div>
          <div style="font-weight:700;font-size:0.8rem;text-transform:uppercase;color:var(--crimson);margin-bottom:8px;">Deductions</div>
          ${rowsHtml(dedRows)}
          <div class="budget-row-top" style="border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">
            <strong>Total Deduction</strong><strong class="num text-crimson">-${escapeHtml(money(totalDed))}</strong>
          </div>
        </div>
      </div>
      <div style="margin-bottom:14px;">
        <div style="font-weight:700;font-size:0.8rem;text-transform:uppercase;color:var(--indigo, #6366f1);margin-bottom:8px;">Bonuses</div>
        ${rowsHtml(bonusRows)}
        <div class="budget-row-top" style="border-top:1px solid var(--border);padding-top:6px;margin-top:6px;">
          <strong>Total Bonus</strong><strong class="num">${escapeHtml(money(totalBonus))}</strong>
        </div>
      </div>
      <div class="budget-row-top" style="margin-bottom:10px;">
        <strong>NET PAY</strong><strong class="num text-emerald">${escapeHtml(money(netPay))}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;background:var(--navy-900);color:#fff;padding:14px 16px;border-radius:8px;">
        <span style="font-weight:600;">FINAL PAY</span>
        <strong class="num" style="font-size:1.35rem;color:#34d399;">${escapeHtml(money(finalPay))}</strong>
      </div>
      ${noteText ? `<p class="text-muted" style="margin:10px 0 0;font-size:0.82rem;">Notes: ${escapeHtml(noteText)}</p>` : ''}
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-outline" onclick="window.print()">Print Payslip</button>
      <button type="button" class="btn btn-primary" id="close-slip-ok">Done</button>
    </div>
    `,
    { wide: true }
  );
  document.getElementById('close-slip-ok').addEventListener('click', closeModal);
}

function openSalaryModal(existing = null) {
  const isEdit = Boolean(existing);
  const parsed = existing ? splitSalaryNotes(existing.notes) : { text: '', details: null };

  // ----- Work out starting month / period / breakdown values -----
  const baseDate = existing?.pay_date || todayStr();
  const startMonth = parsed.details?.month || (existing ? String(baseDate).slice(0, 7) : state.selectedMonth);
  const dayNum = Number(String(baseDate).slice(8, 10)) || new Date().getDate();
  const startPeriod = parsed.details?.period || (existing ? (dayNum <= 15 ? 'first' : 'second') : (new Date().getDate() <= 15 ? 'first' : 'second'));

  // Breakdown values: saved details first; older records fall back to nearest matching field
  const vals = { earnings: {}, deductions: {}, bonuses: {} };
  if (parsed.details) {
    ['earnings', 'deductions', 'bonuses'].forEach((g) => Object.assign(vals[g], parsed.details[g] || {}));
    // Records saved with an older rule: v2 had every bonus as a per-day rate, so turn the
    // bonuses that are no longer multiplied (all except Attendance) back into full amounts
    const savedVer = parsed.details.v || 1;
    if (savedVer === 2 || savedVer === 3) {
      const f2 = salaryFactor(parsed.details.earnings?.days);
      const toFull = (group) =>
        PAYSLIP_FIELDS[group].forEach((f) => {
          if (!f.count && !f.multiply && Number(vals[group][f.key])) vals[group][f.key] = round2(Number(vals[group][f.key]) * f2);
        });
      toFull('earnings');
      if (savedVer === 2) toFull('bonuses');
    }
    // Records saved before the Days multiplier stored full amounts: turn them back into per-day rates
    if ((parsed.details.v || 1) < 2) {
      const oldDays = Number(parsed.details.earnings?.days) || 0;
      if (oldDays > 0) {
        ['earnings', 'bonuses'].forEach((g) => {
          PAYSLIP_FIELDS[g].forEach((f) => {
            if (f.multiply && Number(vals[g][f.key])) vals[g][f.key] = Math.round((Number(vals[g][f.key]) / oldDays) * 10000) / 10000;
          });
        });
      }
    }
  } else if (existing) {
    Object.assign(vals.earnings, {
      basicPay: existing.basic_pay,
      riceAllowance: existing.allowances,
      otPay: existing.overtime_pay,
      adjustment: existing.other_income,
    });
    Object.assign(vals.deductions, {
      withholdingTax: existing.tax_deduction,
      statutory: existing.statutory_deduction,
      sssLoan: existing.loan_deduction,
      lateUtOb: existing.other_deduction,
    });
    Object.assign(vals.bonuses, { attendanceBonus: existing.bonuses });
  }

  const d = {
    pay_date: existing?.pay_date || '',
    pay_frequency: existing?.pay_frequency || state.user.pay_frequency || 'Semi-Monthly',
    employer: existing?.employer || '',
    notes: parsed.text || '',
  };

  const periodOptionsHtml = (month, selected) =>
    getDatePeriods(month)
      .map((p) => `<option value="${p.value}" data-pay="${p.pay}" ${p.value === selected ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
      .join('');

  const initialPeriods = getDatePeriods(startMonth);
  // offSet = ticked dates = days NOT worked. Weekends start ticked (day off); weekdays start unticked.
  const dutyDates = new Set(parsed.details?.weekendDuty || []);
  const offSet = new Set(parsed.details?.absent || []);
  getPeriodDates(startMonth, startPeriod).forEach((x) => {
    if ((x.dow === 0 || x.dow === 6) && !dutyDates.has(x.date)) offSet.add(x.date);
  });
  const initialPayDate = d.pay_date || (initialPeriods.find((p) => p.value === startPeriod) || initialPeriods[0]).pay;

  const fieldHtml = (group, f) => {
    const raw = vals[group][f.key];
    const v = Number(raw) ? raw : '';
    const attrs = f.count ? 'step="1" min="0"' : group === 'earnings' && f.key === 'adjustment' ? 'step="0.01"' : 'step="0.01" min="0"';
    const hint = f.multiply ? `<div class="text-muted" data-hint="${f.key}" style="font-size:0.72rem;min-height:1em;margin-top:2px;"></div>` : '';
    return `<div class="form-group"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label><input type="number" ${attrs} name="${f.key}" placeholder="${f.count ? '0' : '0.00'}" ${f.required ? 'required' : ''} value="${v}"/>${hint}</div>`;
  };
  const groupHtml = (group) => {
    const list = PAYSLIP_FIELDS[group];
    let out = '';
    for (let i = 0; i < list.length; i += 3) {
      out += `<div class="form-row-3">${list.slice(i, i + 3).map((f) => fieldHtml(group, f)).join('')}</div>`;
    }
    return out;
  };

  openModal(
    isEdit ? 'Edit Salary Record' : 'Add Salary / Payslip',
    `
    <form id="salary-form">
      <div class="form-row-3">
        <div class="form-group"><label>Month</label><input type="month" id="sal-month" required value="${escapeHtml(startMonth)}"/></div>
        <div class="form-group"><label>Date Period</label>
          <select name="date_period" id="sal-period" required>${periodOptionsHtml(startMonth, startPeriod)}</select>
        </div>
        <div class="form-group"><label>Pay Date</label><input type="date" name="pay_date" required value="${escapeHtml(initialPayDate)}"/></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Pay Frequency</label>
          <select name="pay_frequency">
            ${['Semi-Monthly', 'Monthly', 'Bi-Weekly', 'Weekly', 'Freelance / Project']
              .map((o) => `<option ${d.pay_frequency === o ? 'selected' : ''}>${o}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group"><label>Employer / Source</label><input type="text" name="employer" placeholder="Company or Client Name" value="${escapeHtml(d.employer)}"/></div>
      </div>

      <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted, #64748b);margin:8px 0;">Attendance <span style="text-transform:none;font-weight:500;">— a ticked day is not worked. Sat &amp; Sun start ticked (day off): untick them if you had duty. Tick a weekday if you were absent.</span></div>
      <div id="sal-attendance" style="margin-bottom:6px;"></div>
      <div id="sal-attendance-sum" class="text-muted" style="font-size:0.82rem;margin-bottom:10px;"></div>

      <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--emerald);margin:8px 0;">Basic Pay + Other Income <span style="text-transform:none;font-weight:500;color:var(--text-muted, #64748b);">— only Basic Pay and Rice Allowance are per-day rates (multiplied by Days); the rest are full amounts</span></div>
      ${groupHtml('earnings')}

      <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--crimson);margin:8px 0;">Deductions</div>
      ${groupHtml('deductions')}

      <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--indigo, #6366f1);margin:8px 0;">Bonuses <span style="text-transform:none;font-weight:500;color:var(--text-muted, #64748b);">— only Attendance Bonus is multiplied by Days</span></div>
      ${groupHtml('bonuses')}

      <div class="summary-strip">
        <div><span>Total Earnings</span><strong id="sal-prev-gross">${escapeHtml(money(0))}</strong></div>
        <div><span>Total Deduction</span><strong id="sal-prev-ded" class="text-crimson">${escapeHtml(money(0))}</strong></div>
        <div><span>Net Pay</span><strong id="sal-prev-net" class="text-emerald">${escapeHtml(money(0))}</strong></div>
      </div>
      <div class="summary-strip" style="margin-top:8px;">
        <div><span>Total Bonus</span><strong id="sal-prev-bonus">${escapeHtml(money(0))}</strong></div>
        <div><span>Final Pay</span><strong id="sal-prev-final" class="text-emerald">${escapeHtml(money(0))}</strong></div>
      </div>

      <div class="form-group" style="margin-top:12px;"><label>Notes</label><input type="text" name="notes" placeholder="Optional payroll remarks" value="${escapeHtml(d.notes)}"/></div>

      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="sal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Payslip'}</button>
      </div>
    </form>
    `,
    { wide: true }
  );

  const form = document.getElementById('salary-form');
  const monthEl = document.getElementById('sal-month');
  const periodEl = document.getElementById('sal-period');

  // Pay Date follows the Date Period (1-15 -> last day of month, 16-end -> 15th of next month).
  // Only the month / Date Period dropdowns change it; you can still edit Pay Date by hand.
  const syncPayDate = () => {
    const pay = periodEl.selectedOptions[0]?.dataset.pay;
    if (pay) form.elements.pay_date.value = pay;
  };
  monthEl.addEventListener('change', () => {
    if (!monthEl.value) return;
    periodEl.innerHTML = periodOptionsHtml(monthEl.value, periodEl.value || 'first');
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });
  periodEl.addEventListener('change', () => {
    syncPayDate();
    resetOffDays();
    renderAttendance();
    updateAttendance(true);
  });

  const totals = () => {
    const fd = new FormData(form);
    const factor = salaryFactor(fd.get('days'));
    const amt = (f) => (Number(fd.get(f.key)) || 0) * (f.multiply ? factor : 1);
    const sumGroup = (group) =>
      PAYSLIP_FIELDS[group].filter((f) => !f.count).reduce((s, f) => s + amt(f), 0);
    const earnings = sumGroup('earnings');
    const deductions = sumGroup('deductions');
    const bonus = sumGroup('bonuses');
    const net = earnings - deductions;
    return { earnings, deductions, bonus, net, final: net + bonus };
  };

  const recalc = () => {
    const t = totals();
    const days = Number(form.elements.days.value) || 0;
    const factor = salaryFactor(days);
    form.querySelectorAll('[data-hint]').forEach((el) => {
      const rate = Number(form.elements[el.dataset.hint].value) || 0;
      el.textContent = rate ? `× ${factor} = ${money(rate * factor)}${days > 0 ? '' : ' (enter Days)'}` : '';
    });
    document.getElementById('sal-prev-gross').textContent = money(t.earnings);
    document.getElementById('sal-prev-ded').textContent = money(t.deductions);
    document.getElementById('sal-prev-net').textContent = money(t.net);
    document.getElementById('sal-prev-bonus').textContent = money(t.bonus);
    document.getElementById('sal-prev-final').textContent = money(t.final);
  };
  form.addEventListener('input', recalc);
  recalc();
  document.getElementById('sal-cancel').addEventListener('click', closeModal);

  // ----- Attendance: calendar for the chosen Date Period (ticked = not working) -----
  const isWeekend = (x) => x.dow === 0 || x.dow === 6;

  // Default for a period: weekends ticked (day off), weekdays unticked
  function resetOffDays() {
    offSet.clear();
    getPeriodDates(monthEl.value, periodEl.value).forEach((x) => {
      if (isWeekend(x)) offSet.add(x.date);
    });
  }

  // Days = dates in the period that are not ticked (only overwrites Days when setDays is true)
  function updateAttendance(setDays) {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const weekdays = dates.filter((x) => !isWeekend(x)).length;
    const absent = dates.filter((x) => !isWeekend(x) && offSet.has(x.date)).length;
    const duty = dates.filter((x) => isWeekend(x) && !offSet.has(x.date)).length;
    const working = weekdays - absent + duty;
    if (setDays) form.elements.days.value = working;
    document.getElementById('sal-attendance-sum').textContent =
      `${weekdays} weekdays − ${absent} absent${duty ? ` + ${duty} weekend duty` : ''} = ${working} day(s)`;
    recalc();
  }

  function renderAttendance() {
    const dates = getPeriodDates(monthEl.value, periodEl.value);
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const head = names
      .map((n) => `<div style="text-align:center;font-size:0.72rem;font-weight:700;color:var(--text-muted, #64748b);">${n}</div>`)
      .join('');
    const lead = '<div></div>'.repeat(dates[0]?.dow || 0);
    const cells = dates
      .map((x) => {
        const on = offSet.has(x.date);
        const weekend = isWeekend(x);
        // weekday ticked = absent (red) | weekend ticked = day off (grey) | weekend unticked = duty (green)
        let bg = '';
        let tag = '';
        if (weekend && on) { bg = 'background:var(--bg-subtle);opacity:0.75;'; tag = 'Off'; }
        else if (weekend && !on) { bg = 'background:var(--emerald-soft, rgba(16,185,129,0.14));'; tag = 'Duty'; }
        else if (on) { bg = 'background:var(--crimson-soft);'; tag = 'Absent'; }
        return `<label style="display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0;border:1px solid var(--border);border-radius:8px;cursor:pointer;font-size:0.8rem;${bg}">
          <span>${x.day}</span><input type="checkbox" data-off="${x.date}" ${on ? 'checked' : ''}/><span style="font-size:0.62rem;min-height:0.8em;">${tag}</span>
        </label>`;
      })
      .join('');
    const box = document.getElementById('sal-attendance');
    box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;max-width:480px;">${head}${lead}${cells}</div>`;
    box.querySelectorAll('[data-off]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) offSet.add(cb.dataset.off);
        else offSet.delete(cb.dataset.off);
        renderAttendance();
        updateAttendance(true);
      });
    });
  }

  renderAttendance();
  updateAttendance(!isEdit); // new record: fill Days automatically; editing keeps the saved Days

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const factor = salaryFactor(fd.get('days'));

    // Save the entered values (daily rates) in the breakdown, and roll the multiplied amounts into the existing columns
    const details = {
      v: 4,
      month: monthEl.value,
      period: periodEl.value,
      absent: getPeriodDates(monthEl.value, periodEl.value)
        .filter((x) => x.dow >= 1 && x.dow <= 5 && offSet.has(x.date))
        .map((x) => x.date),
      weekendDuty: getPeriodDates(monthEl.value, periodEl.value)
        .filter((x) => (x.dow === 0 || x.dow === 6) && !offSet.has(x.date))
        .map((x) => x.date),
      earnings: {},
      deductions: {},
      bonuses: {},
    };
    const rolled = {
      basic_pay: 0, allowances: 0, overtime_pay: 0, bonuses: 0, other_income: 0,
      tax_deduction: 0, statutory_deduction: 0, loan_deduction: 0, other_deduction: 0,
    };
    Object.entries(PAYSLIP_FIELDS).forEach(([group, list]) => {
      list.forEach((f) => {
        const v = Number(fd.get(f.key)) || 0;
        if (v !== 0) details[group][f.key] = v;
        if (f.roll) rolled[f.roll] += f.multiply ? v * factor : v;
      });
    });
    Object.keys(rolled).forEach((k) => { rolled[k] = round2(rolled[k]); });

    const periodLabel = periodEl.selectedOptions[0]?.textContent?.trim() || '';

    const payload = {
      pay_date: fd.get('pay_date'),
      pay_frequency: fd.get('pay_frequency'),
      period_label: periodLabel,
      employer: String(fd.get('employer') || '').trim(),
      ...rolled,
      notes: packSalaryNotes(fd.get('notes'), details),
    };

    try {
      if (isEdit) {
        await apiRequest(`/api/salaries/${existing.id}`, { method: 'PUT', body: payload });
        toast('Salary record updated');
      } else {
        await apiRequest('/api/salaries', { method: 'POST', body: payload });
        toast('Salary record added');
      }
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== 3. MONTHLY EXPENSES & BUDGETS VIEW ====================
function renderExpensesView() {
  const m = state.selectedMonth;
  const f = state.filters;

  const monthAll = state.expenses.filter((e) => (e.expense_date || '').startsWith(m));
  const scoped = f.expenseScope === 'month' ? monthAll : state.expenses;
  const filtered = scoped.filter((e) => {
    if (f.expenseCategory !== 'All' && e.category !== f.expenseCategory) return false;
    if (f.expenseSearch) {
      const q = f.expenseSearch.toLowerCase();
      if (
        !(e.description || '').toLowerCase().includes(q) &&
        !(e.merchant || '').toLowerCase().includes(q) &&
        !(e.category || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const totalMonthSpend = monthAll.reduce((s, e) => s + Number(e.amount), 0);
  const totalBudget = state.budgets.reduce((s, b) => s + Number(b.monthly_limit), 0);
  const recurringSpend = monthAll.filter((e) => e.is_recurring).reduce((s, e) => s + Number(e.amount), 0);
  const budgetRemaining = totalBudget - totalMonthSpend;

  const spentByCat = new Map();
  monthAll.forEach((e) => spentByCat.set(e.category, (spentByCat.get(e.category) || 0) + Number(e.amount)));

  // Monthly Expenses Deduction (Net Pay vs. Expenses for selected month)
  // Two cutoffs per month, by PAY DATE: pay dates on the 1st-15th, and pay dates on the 16th-end of month.
  // Net Pay = the "Net Pay" column of the Salary register. Expenses are matched to the same half by expense date
  // (e.g. a 1,500 expense on Dec 15 is deducted from the net pay paid Dec 1-15).
  const monthSalaries = state.salaries.filter((s) => (s.pay_date || '').startsWith(m));
  const cutoffs = getDatePeriods(m).map((p) => {
    const recs = monthSalaries
      .filter((s) => {
        const d = String(s.pay_date || '').slice(0, 10);
        return d >= p.start && d <= p.end;
      })
      .sort((a, b) => String(a.pay_date).localeCompare(String(b.pay_date)));
    const net = recs.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0);
    const exps = monthAll.filter((e) => {
      const d = String(e.expense_date || '').slice(0, 10);
      return d >= p.start && d <= p.end;
    });
    const spent = exps.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const pct = net > 0 ? Math.round((spent / net) * 100) : (spent > 0 ? 100 : 0);
    return { ...p, recs, net, exps, spent, remaining: net - spent, pct };
  });
  const monthNetIncome = cutoffs.reduce((sum, c) => sum + c.net, 0);
  const remainingBalance = monthNetIncome - totalMonthSpend;
  const spentPctOfIncome = monthNetIncome > 0 ? Math.round((totalMonthSpend / monthNetIncome) * 100) : (totalMonthSpend > 0 ? 100 : 0);
  const deductionCls = remainingBalance < 0 || spentPctOfIncome > 100 ? 'crimson' : spentPctOfIncome >= 80 ? 'amber' : 'emerald';

  const availableMonths = Array.from(
    new Set([
      m,
      new Date().toISOString().slice(0, 7),
      ...state.salaries.map((s) => String(s.pay_date || '').slice(0, 7)).filter(Boolean),
      ...state.expenses.map((e) => String(e.expense_date || '').slice(0, 7)).filter(Boolean),
    ])
  ).sort((a, b) => b.localeCompare(a));

  const sortedMonthExpenses = [...monthAll].sort((a, b) => Number(b.amount) - Number(a.amount));

  // Spending Insights & Month-over-Month Intelligence
  const [yrNum, moNum] = m.split('-').map(Number);
  const prevDate = new Date(yrNum, (moNum || 1) - 2, 1);
  const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
  const prevMonthSpend = state.expenses
    .filter((e) => (e.expense_date || '').startsWith(prevMonthKey))
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const momDiff = totalMonthSpend - prevMonthSpend;
  const momPct = prevMonthSpend > 0 ? Math.round((Math.abs(momDiff) / prevMonthSpend) * 100) : null;

  const daysInMonth = new Date(yrNum, moNum || 1, 0).getDate();
  const isCurrentMonth = m === new Date().toISOString().slice(0, 7);
  const elapsedDays = isCurrentMonth ? Math.max(1, new Date().getDate()) : daysInMonth;
  const dailyAvgSpend = totalMonthSpend / elapsedDays;

  const recurringEntries = monthAll.filter((e) => e.is_recurring);
  const biggestExpense = sortedMonthExpenses[0] || null;

  const activeCategories = Array.from(spentByCat.entries())
    .map(([category, spent]) => ({
      category,
      spent,
      count: monthAll.filter((e) => e.category === category).length,
      share: totalMonthSpend > 0 ? Math.round((spent / totalMonthSpend) * 100) : 0,
    }))
    .sort((a, b) => b.spent - a.spent);

  const paymentTotals = new Map();
  monthAll.forEach((e) => {
    const pm = e.payment_method || 'Other';
    paymentTotals.set(pm, (paymentTotals.get(pm) || 0) + (Number(e.amount) || 0));
  });
  const paymentSplit = Array.from(paymentTotals.entries()).sort((a, b) => b[1] - a[1]);

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Monthly Expenses Deduction (${escapeHtml(formatMonthLabel(m))})</h3>
          <p class="card-subtitle">Net Pay by Pay Date from your Salary tab, minus the expenses dated in the same half of the month</p>
        </div>
        <select id="exp-deduction-month" style="width:auto;min-width:165px;">
          ${availableMonths.map((mo) => `<option value="${escapeHtml(mo)}" ${mo === m ? 'selected' : ''}>${escapeHtml(formatMonthLabel(mo))}</option>`).join('')}
        </select>
      </div>
      <div class="card-body">
        <div class="summary-strip" style="margin-top:0;margin-bottom:18px;">
          <div>
            <span>Net Pay (${monthSalaries.length} cutoff${monthSalaries.length === 1 ? '' : 's'})</span>
            <strong>${escapeHtml(money(monthNetIncome))}</strong>
          </div>
          <div>
            <span>Expenses Deducted (${monthAll.length})</span>
            <strong class="text-crimson">-${escapeHtml(money(totalMonthSpend))}</strong>
          </div>
          <div>
            <span>Remaining Balance</span>
            <strong class="${remainingBalance < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(remainingBalance))}</strong>
          </div>
        </div>

        <div class="grid-equal-2" style="margin-bottom:18px;">
          ${cutoffs
            .map((c) => {
              const cCls = c.remaining < 0 || c.pct > 100 ? 'crimson' : c.pct >= 80 ? 'amber' : 'emerald';
              const payDates = c.recs.map((r) => formatDate(r.pay_date)).filter((v, i, a) => a.indexOf(v) === i).join(', ');
              const periods = c.recs.map((r) => r.period_label).filter(Boolean).join(', ');
              return `
              <div class="budget-item">
                <div class="budget-row-top">
                  <strong>${c.recs.length ? `Pay Date: ${escapeHtml(payDates)}` : `${escapeHtml(c.label)}`}</strong>
                  <span class="badge badge-${c.recs.length ? 'neutral' : 'amber'}">${c.recs.length ? escapeHtml(periods || 'Payslip') : 'No payslip with this pay date'}</span>
                </div>
                <div class="text-muted" style="font-size:0.76rem;margin-top:2px;">Expenses dated ${escapeHtml(c.label)}</div>
                <div class="summary-strip" style="margin:8px 0 10px;">
                  <div><span>Net Pay</span><strong>${escapeHtml(money(c.net))}</strong></div>
                  <div><span>Expenses (${c.exps.length})</span><strong class="text-crimson">-${escapeHtml(money(c.spent))}</strong></div>
                  <div><span>Remaining</span><strong class="${c.remaining < 0 ? 'text-crimson' : 'text-emerald'}">${escapeHtml(money(c.remaining))}</strong></div>
                </div>
                <div class="progress-track"><div class="progress-fill ${cCls}" style="width:${Math.min(100, c.pct)}%"></div></div>
              </div>`;
            })
            .join('')}
        </div>

        <div class="budget-item" style="margin-bottom:18px;">
          <div class="budget-row-top">
            <strong>Overall Monthly Income Used</strong>
            <span class="num">${escapeHtml(money(totalMonthSpend))} / ${escapeHtml(money(monthNetIncome))} <span class="badge badge-${deductionCls}">${spentPctOfIncome}%</span></span>
          </div>
          <div class="progress-track"><div class="progress-fill ${deductionCls}" style="width:${Math.min(100, spentPctOfIncome)}%"></div></div>
        </div>

        ${
          sortedMonthExpenses.length
            ? `<div class="grid-equal-2" style="margin-bottom:0;">
                ${sortedMonthExpenses
                  .map((e) => {
                    const amt = Number(e.amount) || 0;
                    const eDate = String(e.expense_date || '').slice(0, 10);
                    const eCut = cutoffs.find((c) => eDate >= c.start && eDate <= c.end);
                    const pct = eCut && eCut.net > 0 ? Math.round((amt / eCut.net) * 100) : 0;
                    const cls = pct >= 40 ? 'crimson' : pct >= 20 ? 'amber' : 'emerald';
                    return `
                    <div class="budget-item">
                      <div class="budget-row-top">
                        <strong>${escapeHtml(e.description)} <span class="badge badge-neutral" style="margin-left:4px;">${escapeHtml(e.category)}</span></strong>
                        <span class="num text-crimson">-${escapeHtml(money(amt))} <span class="badge badge-${cls}">${pct}%</span></span>
                      </div>
                      <div class="progress-track"><div class="progress-fill ${cls}" style="width:${Math.min(100, pct)}%"></div></div>
                      <div class="text-muted" style="font-size:0.76rem;margin-top:4px;">${escapeHtml(formatDate(e.expense_date))}${e.merchant ? ' · ' + escapeHtml(e.merchant) : ''}</div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : `<div class="empty-state">No expenses logged for ${escapeHtml(formatMonthLabel(m))} yet — 100% of your net pay remains.</div>`
        }
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Spending Insights (${escapeHtml(formatMonthLabel(m))})</h3>
          <p class="card-subtitle">Where your money actually went — active categories, burn rate, recurring bills &amp; month-over-month trend</p>
        </div>
        ${
          momPct !== null
            ? `<span class="badge badge-${momDiff <= 0 ? 'emerald' : 'crimson'}">${momDiff <= 0 ? '↓' : '↑'} ${momPct}% vs ${escapeHtml(formatMonthLabel(prevMonthKey))}</span>`
            : `<span class="badge badge-neutral">No ${escapeHtml(formatMonthLabel(prevMonthKey))} data</span>`
        }
      </div>
      <div class="card-body">
        <div class="summary-strip" style="margin-top:0;margin-bottom:18px;">
          <div>
            <span>Daily Average (${elapsedDays}d)</span>
            <strong>${escapeHtml(money(dailyAvgSpend))}/day</strong>
          </div>
          <div>
            <span>Recurring Bills (${recurringEntries.length})</span>
            <strong>${escapeHtml(money(recurringSpend))}</strong>
          </div>
          <div>
            <span>Largest Expense</span>
            <strong class="text-crimson">${biggestExpense ? escapeHtml(money(biggestExpense.amount)) : '—'}</strong>
            ${biggestExpense ? `<div class="text-muted" style="font-size:0.74rem;margin-top:2px;">${escapeHtml(biggestExpense.description)}</div>` : ''}
          </div>
        </div>

        ${
          activeCategories.length
            ? `<div class="grid-equal-2" style="margin-bottom:${paymentSplit.length ? '16px' : '0'};">
                ${activeCategories
                  .map((c) => {
                    const cls = c.share >= 50 ? 'crimson' : c.share >= 25 ? 'amber' : 'emerald';
                    return `
                    <div class="budget-item">
                      <div class="budget-row-top">
                        <strong>${escapeHtml(c.category)} <span class="text-muted" style="font-weight:400;font-size:0.78rem;">(${c.count})</span></strong>
                        <span class="num">${escapeHtml(money(c.spent))} <span class="badge badge-${cls}">${c.share}%</span></span>
                      </div>
                      <div class="progress-track"><div class="progress-fill ${cls}" style="width:${Math.min(100, c.share)}%"></div></div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : `<div class="empty-state">No spending recorded for ${escapeHtml(formatMonthLabel(m))} yet.</div>`
        }

        ${
          paymentSplit.length
            ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:12px;border-top:1px solid var(--border);">
                <span class="text-muted" style="font-size:0.78rem;margin-right:4px;">By payment method:</span>
                ${paymentSplit
                  .map(([pm, amt]) => `<span class="badge badge-neutral">${escapeHtml(pm)}: <strong class="num" style="margin-left:4px;">${escapeHtml(money(amt))}</strong></span>`)
                  .join('')}
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Expense Ledger</h3>
          <p class="card-subtitle">Showing ${filtered.length} entries totaling ${escapeHtml(money(filtered.reduce((s, e) => s + Number(e.amount), 0)))}</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderPasteButtonHTML('expenses')}
          ${renderBulkCopyControlsHTML('expenses', filtered.length)}
          ${renderBulkControlsHTML('expenses', filtered.length)}
          <button type="button" class="btn btn-primary" id="add-expense-btn">+ Log Expense</button>
        </div>
      </div>
      <div class="card-body" style="padding-bottom:6px;">
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="search" id="exp-search" placeholder="Search merchant or item..." value="${escapeHtml(f.expenseSearch)}"/>
            <select id="exp-cat-filter">
              <option value="All">All Categories</option>
              ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f.expenseCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
            <select id="exp-scope-filter">
              <option value="month" ${f.expenseScope === 'month' ? 'selected' : ''}>Selected Month (${escapeHtml(m)})</option>
              <option value="all" ${f.expenseScope === 'all' ? 'selected' : ''}>All Time</option>
            </select>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        ${
          filtered.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${
                    isBulkMode('expenses')
                      ? `<th data-nosort style="width:36px;"><input type="checkbox" data-bulk-master="expenses" aria-label="Select all expenses"/></th>`
                      : isBulkCopyMode('expenses')
                        ? `<th data-nosort style="width:36px;"><input type="checkbox" data-copy-master="expenses" aria-label="Select all expenses to copy"/></th>`
                        : ''
                  }
                  <th>Date</th>
                  <th>Description &amp; Merchant</th>
                  <th>Category</th>
                  <th>Payment Method</th>
                  <th class="num">Amount</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered
                  .map(
                    (e) => `
                  <tr>
                    ${
                      isBulkMode('expenses')
                        ? `<td><input type="checkbox" data-bulk-cb="expenses" data-bulk-id="${e.id}" ${state.bulkDelete.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense"/></td>`
                        : isBulkCopyMode('expenses')
                          ? `<td><input type="checkbox" data-copy-cb="expenses" data-copy-id="${e.id}" ${state.bulkCopy.selectedIds.has(e.id) ? 'checked' : ''} aria-label="Select expense to copy"/></td>`
                          : ''
                    }
                    <td>${escapeHtml(formatDate(e.expense_date))}</td>
                    <td>
                      <strong>${escapeHtml(e.description)}</strong>
                      ${e.is_recurring ? '<span class="badge badge-indigo" style="margin-left:6px;">Recurring</span>' : ''}
                      <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(e.merchant || e.notes || '—')}</div>
                    </td>
                    <td><span class="badge badge-neutral">${escapeHtml(e.category)}</span></td>
                    <td>${escapeHtml(e.payment_method)}</td>
                    <td class="num text-crimson"><strong>${escapeHtml(money(e.amount))}</strong></td>
                    <td class="num">
                      <div class="row-actions">
                        ${isBulkMode('expenses') ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-copy-exp="${e.id}">Copy</button>`}
                        <button type="button" class="btn btn-ghost btn-sm" data-edit-exp="${e.id}">Edit</button>
                        ${isBulkCopyMode('expenses') ? '' : `<button type="button" class="btn btn-link-danger" data-del-exp="${e.id}">Delete</button>`}
                      </div>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
            : '<div class="empty-state"><strong>No matching expenses</strong>Try switching the filter or click "+ Log Expense".</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('exp-deduction-month').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.selectedMonth = e.target.value;
    renderExpensesView();
  });
  document.getElementById('add-expense-btn').addEventListener('click', () => openExpenseModal());
  const pasteExpBtn = document.getElementById('paste-expenses-btn');
  if (pasteExpBtn) pasteExpBtn.addEventListener('click', () => pasteClipboardToTab('expenses'));
  bindBulkCopyControls('expenses', filtered);
  bindBulkDeleteControls('expenses', filtered.map((e) => e.id));
  els.mainContent.querySelectorAll('[data-copy-exp]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.expenses.find((x) => x.id === Number(b.dataset.copyExp));
      if (rec) copyRecordToClipboard('expenses', rec);
    });
  });
  document.getElementById('exp-search').addEventListener('input', (e) => {
    state.filters.expenseSearch = e.target.value;
    renderExpensesView();
  });
  document.getElementById('exp-cat-filter').addEventListener('change', (e) => {
    state.filters.expenseCategory = e.target.value;
    renderExpensesView();
  });
  document.getElementById('exp-scope-filter').addEventListener('change', (e) => {
    state.filters.expenseScope = e.target.value;
    renderExpensesView();
  });

  els.mainContent.querySelectorAll('[data-edit-exp]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.expenses.find((x) => x.id === Number(b.dataset.editExp));
      if (rec) openExpenseModal(rec);
    });
  });
  els.mainContent.querySelectorAll('[data-del-exp]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this expense entry?')) return;
      await apiRequest(`/api/expenses/${b.dataset.delExp}`, { method: 'DELETE' });
      toast('Expense deleted');
      await refreshAllData();
      renderCurrentView();
    });
  });
}

function openExpenseModal(existing = null) {
  const isEdit = Boolean(existing);
  const d = existing || {
    expense_date: todayStr(),
    category: 'Groceries & Dining',
    description: '',
    merchant: '',
    amount: '',
    payment_method: 'Debit Card',
    is_recurring: 0,
    notes: '',
  };

  openModal(
    isEdit ? 'Edit Expense' : 'Log Monthly Expense',
    `
    <form id="expense-form">
      <div class="form-row-2">
        <div class="form-group"><label>Date</label><input type="date" name="expense_date" required value="${escapeHtml(d.expense_date)}"/></div>
        <div class="form-group"><label>Amount *</label><input type="number" step="0.01" min="0.01" name="amount" required value="${d.amount}"/></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Category</label>
          <select name="category">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${d.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Payment Method</label>
          <select name="payment_method">
            ${PAYMENT_METHODS.map((pm) => `<option value="${escapeHtml(pm)}" ${d.payment_method === pm ? 'selected' : ''}>${escapeHtml(pm)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Description *</label><input type="text" name="description" required placeholder="e.g. Monthly Rent, Grocery Run" value="${escapeHtml(d.description)}"/></div>
        <div class="form-group"><label>Merchant / Payee</label><input type="text" name="merchant" placeholder="Store, Landlord, Utility" value="${escapeHtml(d.merchant)}"/></div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" name="is_recurring" ${d.is_recurring ? 'checked' : ''}/>
        <span>Mark as recurring monthly bill / fixed obligation</span>
      </label>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" value="${escapeHtml(d.notes)}"/></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="exp-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Update Expense' : 'Save Expense'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('exp-cancel').addEventListener('click', closeModal);
  document.getElementById('expense-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      ...Object.fromEntries(fd.entries()),
      is_recurring: fd.get('is_recurring') === 'on',
    };
    try {
      if (isEdit) {
        await apiRequest(`/api/expenses/${existing.id}`, { method: 'PUT', body: payload });
        toast('Expense updated');
      } else {
        await apiRequest('/api/expenses', { method: 'POST', body: payload });
        toast('Expense logged');
      }
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openBudgetsModal() {
  const map = new Map(state.budgets.map((b) => [b.category, b.monthly_limit]));
  openModal(
    'Configure Monthly Category Budgets',
    `
    <form id="budgets-form">
      <p class="text-muted" style="margin-top:0;font-size:0.84rem;">Set your monthly spending cap for each category. Leave at 0 to disable a limit.</p>
      ${EXPENSE_CATEGORIES.map(
        (cat) => `
        <div class="form-row-2" style="align-items:center;margin-bottom:8px;">
          <label style="font-weight:600;">${escapeHtml(cat)}</label>
          <input type="number" step="100" min="0" data-budget-cat="${escapeHtml(cat)}" value="${map.get(cat) ?? 0}"/>
        </div>`
      ).join('')}
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="bud-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save All Limits</button>
      </div>
    </form>
    `
  );
  document.getElementById('bud-cancel').addEventListener('click', closeModal);
  document.getElementById('budgets-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inputs = Array.from(e.target.querySelectorAll('[data-budget-cat]'));
    try {
      await Promise.all(
        inputs.map((inp) =>
          apiRequest('/api/budgets', {
            method: 'PUT',
            body: { category: inp.dataset.budgetCat, monthly_limit: Number(inp.value) || 0 },
          })
        )
      );
      toast('Monthly budgets saved');
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== 4. LOANS & AMORTIZATION VIEW ====================
function renderLoansView() {
  const f = state.filters.loanFilter;
  const filtered = state.loans.filter((l) => {
    if (f === 'Borrowed') return l.direction === 'Borrowed';
    if (f === 'Lent') return l.direction === 'Lent';
    if (f === 'Overdue') return l.status === 'Overdue';
    if (f === 'Paid') return l.status === 'Paid';
    return true;
  });

  if (state.filters.loanSort !== 'default') {
    const key = state.filters.loanSort;
    const sign = state.filters.loanSortDir === 'desc' ? -1 : 1;
    filtered.sort((x, y) => {
      const a = x[key], b = y[key];
      const na = Number(a), nb = Number(b);
      const bothNumeric = a !== '' && b !== '' && a != null && b != null && !Number.isNaN(na) && !Number.isNaN(nb);
      const cmp = bothNumeric ? na - nb : sortCollator.compare(String(a ?? ''), String(b ?? ''));
      return cmp * sign;
    });
  }

  const totalBorrowed = state.loans
    .filter((l) => l.direction === 'Borrowed' && l.status !== 'Paid')
    .reduce((s, l) => s + Number(l.remaining_balance), 0);
  const totalLent = state.loans
    .filter((l) => l.direction === 'Lent' && l.status !== 'Paid')
    .reduce((s, l) => s + Number(l.remaining_balance), 0);
  const totalInterest = state.loans.reduce((s, l) => s + Number(l.estimated_interest), 0);
  const totalUnpaidPen = state.loans.reduce((s, l) => s + Number(l.unpaid_penalties), 0);

  els.mainContent.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-filters">
        ${['All', 'Borrowed', 'Lent', 'Overdue', 'Paid']
          .map(
            (tab) =>
              `<button type="button" class="btn btn-sm ${f === tab ? 'btn-primary' : 'btn-outline'}" data-loan-tab="${tab}">${tab}</button>`
          )
          .join('')}
      </div>
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;">
        <div class="loan-sort">
          <label for="loan-sort-key">Sort by</label>
          <select id="loan-sort-key">
            ${[
              ['default', 'Default order'],
              ['title', 'Loan Title'],
              ['counterparty', 'Counterparty'],
              ['due_date', 'Due Date'],
              ['start_date', 'Start Date'],
              ['remaining_balance', 'Remaining Balance'],
              ['principal', 'Principal'],
              ['estimated_interest', 'Est. Interest'],
              ['monthly_installment', 'Mo. Installment'],
              ['progress_pct', 'Repayment Progress'],
              ['status', 'Status'],
            ]
              .map(([val, label]) => `<option value="${val}" ${state.filters.loanSort === val ? 'selected' : ''}>${label}</option>`)
              .join('')}
          </select>
          <button type="button" class="btn btn-outline btn-sm sort-dir-btn" id="loan-sort-dir" ${state.filters.loanSort === 'default' ? 'disabled' : ''} title="Toggle ascending / descending">
            <span class="sort-arrows" aria-hidden="true">
              <svg width="9" height="6" viewBox="0 0 9 6" style="opacity:${state.filters.loanSortDir === 'asc' && state.filters.loanSort !== 'default' ? 1 : 0.3};color:${state.filters.loanSortDir === 'asc' && state.filters.loanSort !== 'default' ? 'var(--primary)' : 'inherit'}"><path d="M4.5 0 9 6H0z" fill="currentColor"/></svg>
              <svg width="9" height="6" viewBox="0 0 9 6" style="opacity:${state.filters.loanSortDir === 'desc' && state.filters.loanSort !== 'default' ? 1 : 0.3};color:${state.filters.loanSortDir === 'desc' && state.filters.loanSort !== 'default' ? 'var(--primary)' : 'inherit'}"><path d="M4.5 6 0 0h9z" fill="currentColor"/></svg>
            </span>
            ${state.filters.loanSortDir === 'desc' ? 'Descending' : 'Ascending'}
          </button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderBulkControlsHTML('loans', filtered.length)}
          <button type="button" class="btn btn-primary" id="add-loan-btn">+ Add Loan</button>
        </div>
      </div>
    </div>

    ${
      filtered.length
        ? `<div class="loan-grid">
          ${filtered
            .map((l) => {
              const statusCls = l.status === 'Paid' ? 'emerald' : l.status === 'Overdue' ? 'crimson' : 'primary';
              const dirCls = l.direction === 'Lent' ? 'badge-emerald' : 'badge-indigo';
              return `
              <div class="loan-card ${l.status === 'Overdue' ? 'overdue' : ''}">
                <div class="loan-head">
                  <div>
                    <div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;align-items:center;">
                      ${isBulkMode('loans') ? `<input type="checkbox" data-bulk-cb="loans" data-bulk-id="${l.id}" ${state.bulkDelete.selectedIds.has(l.id) ? 'checked' : ''} aria-label="Select loan"/>` : ''}
                      <span class="badge ${dirCls}">${escapeHtml(l.direction)}</span>
                      <span class="badge badge-${statusCls}">${escapeHtml(l.status)}</span>
                      <span class="badge badge-neutral">${l.interest_rate}%/mo • ${escapeHtml(l.interest_type)}</span>
                    </div>
                    <h4 class="loan-title">${escapeHtml(l.title)}</h4>
                    <div class="loan-counterparty">${escapeHtml(l.counterparty)} • Due ${escapeHtml(formatDate(l.due_date))}</div>
                  </div>
                  <div style="text-align:right;">
                    <div class="loan-metric-label">Remaining</div>
                    <div class="num" style="font-size:1.18rem;font-weight:800;color:${l.status === 'Paid' ? 'var(--emerald)' : 'var(--text-primary)'};">
                      ${escapeHtml(money(l.remaining_balance))}
                    </div>
                  </div>
                </div>

                <div>
                  <div class="budget-row-top" style="font-size:0.78rem;">
                    <span class="text-muted">Repayment Progress</span>
                    <strong class="num">${l.progress_pct}% (${escapeHtml(money(l.total_paid))} / ${escapeHtml(money(l.total_contract))})</strong>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill ${l.status === 'Paid' ? 'emerald' : l.status === 'Overdue' ? 'crimson' : ''}" style="width:${l.progress_pct}%"></div>
                  </div>
                </div>

                <div class="loan-metrics">
                  <div>
                    <div class="loan-metric-label">Principal</div>
                    <div class="loan-metric-val num">${escapeHtml(money(l.principal))}</div>
                  </div>
                  <div>
                    <div class="loan-metric-label">Est. Interest</div>
                    <div class="loan-metric-val num text-amber">${escapeHtml(money(l.estimated_interest))}</div>
                  </div>
                  <div>
                    <div class="loan-metric-label">Mo. Installment</div>
                    <div class="loan-metric-val num">${escapeHtml(money(l.monthly_installment))}</div>
                  </div>
                </div>

                ${
                  l.unpaid_penalties > 0
                    ? `<div class="alert-banner error" style="margin:0;padding:8px 11px;font-size:0.8rem;">
                        Unpaid Late Penalties: <strong class="num">${escapeHtml(money(l.unpaid_penalties))}</strong> (Rule: ${l.penalty_rate}${l.penalty_type === 'Percent' ? '%' : ' flat'})
                      </div>`
                    : ''
                }

                <div class="loan-actions">
                  ${l.status !== 'Paid' ? `<button type="button" class="btn btn-emerald btn-sm" data-pay-loan="${l.id}">Record Payment</button>` : ''}
                  <button type="button" class="btn btn-outline btn-sm" data-sched-loan="${l.id}">Amortization</button>
                  ${l.status !== 'Paid' ? `<button type="button" class="btn btn-outline btn-sm" data-pen-loan="${l.id}">+ Late Penalty</button>` : ''}
                  <button type="button" class="btn btn-ghost btn-sm" data-edit-loan="${l.id}">Edit</button>
                  <button type="button" class="btn btn-link-danger" data-del-loan="${l.id}">Delete</button>
                </div>
              </div>`;
            })
            .join('')}
        </div>`
        : '<div class="card"><div class="empty-state"><strong>No loans in this category</strong>Click "+ Add Loan" to track a borrowed or lent obligation.</div></div>'
    }
  `;

  document.getElementById('add-loan-btn').addEventListener('click', () => openLoanModal());
  bindBulkDeleteControls('loans', filtered.map((l) => l.id));
  document.getElementById('loan-sort-key').addEventListener('change', (e) => {
    state.filters.loanSort = e.target.value;
    renderLoansView();
  });
  document.getElementById('loan-sort-dir').addEventListener('click', () => {
    state.filters.loanSortDir = state.filters.loanSortDir === 'asc' ? 'desc' : 'asc';
    renderLoansView();
  });
  els.mainContent.querySelectorAll('[data-loan-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      state.filters.loanFilter = b.dataset.loanTab;
      renderLoansView();
    });
  });
  els.mainContent.querySelectorAll('[data-pay-loan]').forEach((b) => {
    b.addEventListener('click', () => {
      const loan = state.loans.find((x) => x.id === Number(b.dataset.payLoan));
      if (loan) openLoanPaymentModal(loan);
    });
  });
  els.mainContent.querySelectorAll('[data-sched-loan]').forEach((b) => {
    b.addEventListener('click', () => {
      const loan = state.loans.find((x) => x.id === Number(b.dataset.schedLoan));
      if (loan) openAmortizationModal(loan);
    });
  });
  els.mainContent.querySelectorAll('[data-pen-loan]').forEach((b) => {
    b.addEventListener('click', async () => {
      const loan = state.loans.find((x) => x.id === Number(b.dataset.penLoan));
      if (!loan) return;
      const est = loan.penalty_type === 'Flat' ? loan.penalty_rate : ((loan.monthly_installment * loan.penalty_rate) / 100).toFixed(2);
      if (!confirm(`Apply late penalty of ${money(est)} to "${loan.title}" and flag as Overdue?`)) return;
      try {
        await apiRequest(`/api/loans/${loan.id}/apply-penalty`, { method: 'POST', body: { amount: Number(est) } });
        toast('Late penalty recorded & added to Penalties ledger');
        await refreshAllData();
        renderCurrentView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
  els.mainContent.querySelectorAll('[data-edit-loan]').forEach((b) => {
    b.addEventListener('click', () => {
      const loan = state.loans.find((x) => x.id === Number(b.dataset.editLoan));
      if (loan) openLoanModal(loan);
    });
  });
  els.mainContent.querySelectorAll('[data-del-loan]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this loan and its payment history?')) return;
      await apiRequest(`/api/loans/${b.dataset.delLoan}`, { method: 'DELETE' });
      toast('Loan deleted');
      await refreshAllData();
      renderCurrentView();
    });
  });
}

function openLoanModal(existing = null) {
  const isEdit = Boolean(existing);
  const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const d = existing || {
    direction: 'Borrowed',
    title: '',
    counterparty: '',
    principal: '',
    interest_rate: 1.0,
    interest_type: 'Diminishing',
    term_months: 12,
    start_date: todayStr(),
    due_date: nextYear,
    penalty_rate: 2,
    penalty_type: 'Percent',
    status: 'Active',
    notes: '',
  };

  openModal(
    isEdit ? 'Edit Loan' : 'Add New Loan',
    `
    <form id="loan-form">
      <div class="form-row-2">
        <div class="form-group"><label>Loan Direction</label>
          <select name="direction">
            <option value="Borrowed" ${d.direction === 'Borrowed' ? 'selected' : ''}>Borrowed (I Owe / Payable)</option>
            <option value="Lent" ${d.direction === 'Lent' ? 'selected' : ''}>Lent (Owed to Me / Receivable)</option>
          </select>
        </div>
        <div class="form-group"><label>Status</label>
          <select name="status">
            ${['Active', 'Overdue', 'Paid'].map((s) => `<option ${d.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Loan Title *</label><input type="text" name="title" required placeholder="e.g. Co-op Multi-Purpose Loan" value="${escapeHtml(d.title)}"/></div>
        <div class="form-group"><label>Lender / Borrower *</label><input type="text" name="counterparty" required placeholder="Bank, Cooperative, or Person" value="${escapeHtml(d.counterparty)}"/></div>
      </div>
      <div class="form-row-3">
        <div class="form-group"><label>Principal Amount *</label><input type="number" step="0.01" min="1" name="principal" required value="${d.principal}"/></div>
        <div class="form-group"><label>Monthly Rate (%)</label><input type="number" step="0.01" min="0" name="interest_rate" value="${d.interest_rate}"/></div>
        <div class="form-group"><label>Term (Months)</label><input type="number" min="1" name="term_months" value="${d.term_months}"/></div>
      </div>
      <div class="form-row-3">
        <div class="form-group"><label>Interest Method</label>
          <select name="interest_type">
            ${['Diminishing', 'Simple', 'Flat Monthly', 'Compound'].map((t) => `<option ${d.interest_type === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Late Penalty Value</label><input type="number" step="0.01" min="0" name="penalty_rate" value="${d.penalty_rate}"/></div>
        <div class="form-group"><label>Penalty Type</label>
          <select name="penalty_type">
            <option value="Percent" ${d.penalty_type === 'Percent' ? 'selected' : ''}>% of Installment</option>
            <option value="Flat" ${d.penalty_type === 'Flat' ? 'selected' : ''}>Flat Fixed Fee</option>
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Start Date</label><input type="date" name="start_date" value="${escapeHtml(d.start_date)}"/></div>
        <div class="form-group"><label>Maturity / Due Date</label><input type="date" name="due_date" value="${escapeHtml(d.due_date)}"/></div>
      </div>
      <div class="form-group"><label>Terms &amp; Notes</label><textarea name="notes" placeholder="Grace period, payment day, account reference...">${escapeHtml(d.notes)}</textarea></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="loan-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Loan' : 'Create Loan'}</button>
      </div>
    </form>
    `,
    { wide: true }
  );

  document.getElementById('loan-cancel').addEventListener('click', closeModal);
  document.getElementById('loan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        await apiRequest(`/api/loans/${existing.id}`, { method: 'PUT', body: payload });
        toast('Loan updated');
      } else {
        await apiRequest('/api/loans', { method: 'POST', body: payload });
        toast('Loan added');
      }
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openLoanPaymentModal(loan) {
  const estInt = Math.round(((loan.principal * (loan.interest_rate / 100)) + Number.EPSILON) * 100) / 100;
  const estPrin = Math.max(0, Math.round((loan.monthly_installment - estInt + Number.EPSILON) * 100) / 100);

  openModal(
    `Record Payment — ${loan.title}`,
    `
    <div class="summary-strip">
      <div><span>Remaining Balance</span><strong>${escapeHtml(money(loan.remaining_balance))}</strong></div>
      <div><span>Suggested Installment</span><strong>${escapeHtml(money(loan.monthly_installment))}</strong></div>
      <div><span>Unpaid Penalties</span><strong class="text-crimson">${escapeHtml(money(loan.unpaid_penalties))}</strong></div>
    </div>
    <form id="loan-pay-form">
      <div class="form-row-2">
        <div class="form-group"><label>Payment Date</label><input type="date" name="payment_date" required value="${todayStr()}"/></div>
        <div class="form-group"><label>Reference #</label><input type="text" name="reference" placeholder="Receipt / Transfer Ref"/></div>
      </div>
      <div class="form-row-3">
        <div class="form-group"><label>Principal Portion</label><input type="number" step="0.01" min="0" name="principal_part" value="${estPrin}"/></div>
        <div class="form-group"><label>Interest Portion</label><input type="number" step="0.01" min="0" name="interest_part" value="${estInt}"/></div>
        <div class="form-group"><label>Penalty Portion</label><input type="number" step="0.01" min="0" name="penalty_part" value="${loan.unpaid_penalties > 0 ? loan.unpaid_penalties : 0}"/></div>
      </div>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" placeholder="e.g. Monthly installment paid via bank transfer"/></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="lpay-cancel">Cancel</button>
        <button type="submit" class="btn btn-emerald">Confirm Payment (<span id="lpay-total">${escapeHtml(money(estPrin + estInt + (loan.unpaid_penalties || 0)))}</span>)</button>
      </div>
    </form>
    `
  );

  const form = document.getElementById('loan-pay-form');
  const updateTotal = () => {
    const fd = new FormData(form);
    const total = (Number(fd.get('principal_part')) || 0) + (Number(fd.get('interest_part')) || 0) + (Number(fd.get('penalty_part')) || 0);
    document.getElementById('lpay-total').textContent = money(total);
  };
  form.addEventListener('input', updateTotal);
  document.getElementById('lpay-cancel').addEventListener('click', closeModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      await apiRequest(`/api/loans/${loan.id}/payments`, { method: 'POST', body: payload });
      toast('Loan payment recorded');
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function buildAmortizationRows(principal, monthlyRatePct, termMonths, interestType) {
  const rate = monthlyRatePct / 100;
  const rows = [];
  let bal = principal;

  let fixedPmt = 0;
  if (interestType === 'Diminishing') {
    fixedPmt = rate > 0 ? (principal * rate * Math.pow(1 + rate, termMonths)) / (Math.pow(1 + rate, termMonths) - 1) : principal / termMonths;
  } else if (interestType === 'Compound') {
    fixedPmt = (principal * Math.pow(1 + rate, termMonths)) / termMonths;
  } else {
    fixedPmt = (principal + principal * rate * termMonths) / termMonths;
  }

  for (let m = 1; m <= termMonths; m++) {
    let interest = 0;
    let prin = 0;
    if (interestType === 'Diminishing') {
      interest = bal * rate;
      prin = Math.min(bal, fixedPmt - interest);
    } else if (interestType === 'Compound') {
      interest = (principal * Math.pow(1 + rate, termMonths) - principal) / termMonths;
      prin = principal / termMonths;
    } else {
      interest = principal * rate;
      prin = principal / termMonths;
    }
    const endBal = Math.max(0, bal - prin);
    rows.push({ month: m, start: bal, payment: prin + interest, principal: prin, interest, end: endBal });
    bal = endBal;
  }
  return rows;
}

function openAmortizationModal(loan) {
  const sched = buildAmortizationRows(loan.principal, loan.interest_rate, loan.term_months, loan.interest_type);
  const historyHtml = loan.payments?.length
    ? `<h4 style="margin:18px 0 8px;">Recorded Payments (${loan.payments.length})</h4>
       <div class="table-wrap"><table class="ledger-table">
         <thead><tr><th>Date</th><th>Ref</th><th class="num">Principal</th><th class="num">Interest</th><th class="num">Penalty</th><th class="num">Total Paid</th></tr></thead>
         <tbody>${loan.payments
           .map(
             (p) => `<tr>
             <td>${escapeHtml(formatDate(p.payment_date))}</td>
             <td>${escapeHtml(p.reference || '—')}</td>
             <td class="num">${escapeHtml(money(p.principal_part))}</td>
             <td class="num">${escapeHtml(money(p.interest_part))}</td>
             <td class="num">${escapeHtml(money(p.penalty_part))}</td>
             <td class="num text-emerald"><strong>${escapeHtml(money(p.amount))}</strong></td>
           </tr>`
           )
           .join('')}</tbody>
       </table></div>`
    : '';

  openModal(
    `Amortization Schedule — ${loan.title}`,
    `
    <div class="summary-strip">
      <div><span>Principal</span><strong>${escapeHtml(money(loan.principal))}</strong></div>
      <div><span>Rate &amp; Term</span><strong>${loan.interest_rate}%/mo (${loan.interest_type}) • ${loan.term_months} mo</strong></div>
      <div><span>Monthly Payment</span><strong class="text-indigo">${escapeHtml(money(loan.monthly_installment))}</strong></div>
    </div>
    <div class="table-wrap" style="max-height:300px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
      <table class="ledger-table">
        <thead><tr><th>Mo</th><th class="num">Beg. Balance</th><th class="num">Payment</th><th class="num">Principal</th><th class="num">Interest</th><th class="num">End Balance</th></tr></thead>
        <tbody>
          ${sched
            .map(
              (r) => `<tr>
            <td><strong>#${r.month}</strong></td>
            <td class="num">${escapeHtml(money(r.start))}</td>
            <td class="num"><strong>${escapeHtml(money(r.payment))}</strong></td>
            <td class="num text-emerald">${escapeHtml(money(r.principal))}</td>
            <td class="num text-amber">${escapeHtml(money(r.interest))}</td>
            <td class="num">${escapeHtml(money(r.end))}</td>
          </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
    ${historyHtml}
    <div class="modal-footer">
      <button type="button" class="btn btn-primary" id="amort-close">Close</button>
    </div>
    `,
    { wide: true }
  );
  document.getElementById('amort-close').addEventListener('click', closeModal);
}

// ==================== 5. CONTRIBUTIONS VIEW ====================
function renderContributionsView() {
  const f = state.filters.contribFilter;
  const filtered = state.contributions.filter((c) => f === 'All' || c.category === f || c.status === f);
  const paid = state.contributions.filter((c) => c.status === 'Paid');
  const myTotal = paid.reduce((s, c) => s + Number(c.amount), 0);
  const empTotal = paid.reduce((s, c) => s + Number(c.employer_share), 0);
  const pendingTotal = state.contributions.filter((c) => c.status === 'Pending').reduce((s, c) => s + Number(c.amount), 0);

  const funds = state.dashboard?.contribution_funds || [];

  els.mainContent.innerHTML = `
    ${
      funds.length
        ? `<div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Fund Milestones &amp; Goal Progress</h3>
              <p class="card-subtitle">Cumulative paid balance vs. target goal per fund</p>
            </div>
          </div>
          <div class="card-body">
            <div class="grid-equal-2" style="margin-bottom:0;">
              ${funds
                .map((fn) => {
                  const pct = fn.target_goal > 0 ? Math.min(100, Math.round((fn.combined_total / fn.target_goal) * 100)) : 100;
                  return `
                  <div class="budget-item">
                    <div class="budget-row-top">
                      <div><strong>${escapeHtml(fn.fund_name)}</strong> <span class="badge badge-indigo">${escapeHtml(fn.category)}</span></div>
                      <span class="num"><strong>${escapeHtml(money(fn.combined_total))}</strong>${fn.target_goal > 0 ? ` <span class="text-muted">/ ${escapeHtml(money(fn.target_goal))} (${pct}%)</span>` : ''}</span>
                    </div>
                    <div class="progress-track"><div class="progress-fill indigo" style="width:${pct}%"></div></div>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>`
        : ''
    }

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Contributions Register</h3>
          <p class="card-subtitle">Statutory remittances, savings funds, share capital &amp; emergency reserves</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderBulkControlsHTML('contributions', filtered.length)}
          <button type="button" class="btn btn-primary" id="add-contrib-btn">+ Record Contribution</button>
        </div>
      </div>
      <div class="card-body" style="padding-bottom:6px;">
        <div class="toolbar">
          <div class="toolbar-filters">
            <select id="contrib-filter">
              <option value="All">All Contributions</option>
              <option value="Paid" ${f === 'Paid' ? 'selected' : ''}>Status: Paid</option>
              <option value="Pending" ${f === 'Pending' ? 'selected' : ''}>Status: Pending</option>
              <option value="Missed" ${f === 'Missed' ? 'selected' : ''}>Status: Missed</option>
              ${CONTRIBUTION_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${f === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        ${
          filtered.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${isBulkMode('contributions') ? `<th data-nosort style="width:36px;"><input type="checkbox" data-bulk-master="contributions" aria-label="Select all contributions"/></th>` : ''}
                  <th>Date</th>
                  <th>Fund &amp; Category</th>
                  <th>Frequency</th>
                  <th class="num">My Share</th>
                  <th class="num">Employer Share</th>
                  <th class="num">Total</th>
                  <th>Status</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered
                  .map((c) => {
                    const bCls = c.status === 'Paid' ? 'emerald' : c.status === 'Pending' ? 'amber' : 'crimson';
                    return `
                    <tr>
                      ${isBulkMode('contributions') ? `<td><input type="checkbox" data-bulk-cb="contributions" data-bulk-id="${c.id}" ${state.bulkDelete.selectedIds.has(c.id) ? 'checked' : ''} aria-label="Select contribution"/></td>` : ''}
                      <td>${escapeHtml(formatDate(c.contribution_date))}</td>
                      <td>
                        <strong>${escapeHtml(c.fund_name)}</strong>
                        <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(c.category)}</div>
                      </td>
                      <td>${escapeHtml(c.frequency)}</td>
                      <td class="num">${escapeHtml(money(c.amount))}</td>
                      <td class="num text-muted">${escapeHtml(money(c.employer_share))}</td>
                      <td class="num text-indigo"><strong>${escapeHtml(money(Number(c.amount) + Number(c.employer_share)))}</strong></td>
                      <td><span class="badge badge-${bCls}">${escapeHtml(c.status)}</span></td>
                      <td class="num">
                        <div class="row-actions">
                          ${c.status !== 'Paid' ? `<button type="button" class="btn btn-emerald btn-sm" data-mark-contrib="${c.id}">Mark Paid</button>` : ''}
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-contrib="${c.id}">Edit</button>
                          <button type="button" class="btn btn-link-danger" data-del-contrib="${c.id}">Delete</button>
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>`
            : '<div class="empty-state"><strong>No contributions found</strong>Click "+ Record Contribution" to track your savings or statutory remittances.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('add-contrib-btn').addEventListener('click', () => openContributionModal());
  bindBulkDeleteControls('contributions', filtered.map((c) => c.id));
  document.getElementById('contrib-filter').addEventListener('change', (e) => {
    state.filters.contribFilter = e.target.value;
    renderContributionsView();
  });

  els.mainContent.querySelectorAll('[data-mark-contrib]').forEach((b) => {
    b.addEventListener('click', async () => {
      const rec = state.contributions.find((x) => x.id === Number(b.dataset.markContrib));
      if (!rec) return;
      await apiRequest(`/api/contributions/${rec.id}`, { method: 'PUT', body: { ...rec, status: 'Paid' } });
      toast('Contribution marked Paid');
      await refreshAllData();
      renderCurrentView();
    });
  });
  els.mainContent.querySelectorAll('[data-edit-contrib]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.contributions.find((x) => x.id === Number(b.dataset.editContrib));
      if (rec) openContributionModal(rec);
    });
  });
  els.mainContent.querySelectorAll('[data-del-contrib]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this contribution entry?')) return;
      await apiRequest(`/api/contributions/${b.dataset.delContrib}`, { method: 'DELETE' });
      toast('Contribution deleted');
      await refreshAllData();
      renderCurrentView();
    });
  });
}

function openContributionModal(existing = null) {
  const isEdit = Boolean(existing);
  const d = existing || {
    contribution_date: todayStr(),
    category: 'Savings & Share Capital',
    fund_name: '',
    amount: '',
    employer_share: 0,
    target_goal: 0,
    frequency: 'Monthly',
    status: 'Paid',
    notes: '',
  };

  openModal(
    isEdit ? 'Edit Contribution' : 'Record Contribution',
    `
    <form id="contrib-form">
      <div class="form-row-2">
        <div class="form-group"><label>Date</label><input type="date" name="contribution_date" required value="${escapeHtml(d.contribution_date)}"/></div>
        <div class="form-group"><label>Category</label>
          <select name="category">
            ${CONTRIBUTION_CATEGORIES.map((c) => `<option ${d.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group"><label>Fund / Account Name *</label><input type="text" name="fund_name" required placeholder="e.g. SSS / Pag-IBIG MP2 / Emergency Fund" value="${escapeHtml(d.fund_name)}"/></div>
      <div class="form-row-3">
        <div class="form-group"><label>My Contribution *</label><input type="number" step="0.01" min="0.01" name="amount" required value="${d.amount}"/></div>
        <div class="form-group"><label>Employer Share</label><input type="number" step="0.01" min="0" name="employer_share" value="${d.employer_share}"/></div>
        <div class="form-group"><label>Target Goal</label><input type="number" step="0.01" min="0" name="target_goal" value="${d.target_goal}"/></div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Frequency</label>
          <select name="frequency">
            ${['Monthly', 'Semi-Monthly', 'Bi-Weekly', 'Weekly', 'Quarterly', 'One-Time'].map((f) => `<option ${d.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Status</label>
          <select name="status">
            ${['Paid', 'Pending', 'Missed'].map((s) => `<option ${d.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" value="${escapeHtml(d.notes)}"/></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="con-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Contribution'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('con-cancel').addEventListener('click', closeModal);
  document.getElementById('contrib-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        await apiRequest(`/api/contributions/${existing.id}`, { method: 'PUT', body: payload });
        toast('Contribution updated');
      } else {
        await apiRequest('/api/contributions', { method: 'POST', body: payload });
        toast('Contribution saved');
      }
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== 6. PENALTIES & INTEREST VIEW ====================
function renderPenaltiesView() {
  const { penaltyStatus, penaltyType } = state.filters;
  const filtered = state.penalties.filter((p) => {
    if (penaltyStatus !== 'All' && p.status !== penaltyStatus) return false;
    if (penaltyType !== 'All' && p.entry_type !== penaltyType) return false;
    return true;
  });

  const unpaid = state.penalties.filter((p) => p.status === 'Unpaid').reduce((s, p) => s + Number(p.amount), 0);
  const penTotal = state.penalties
    .filter((p) => p.status !== 'Waived' && (p.entry_type === 'Penalty' || p.entry_type === 'Late Fee'))
    .reduce((s, p) => s + Number(p.amount), 0);
  const intTotal = state.penalties
    .filter((p) => p.status !== 'Waived' && p.entry_type === 'Interest')
    .reduce((s, p) => s + Number(p.amount), 0);
  const waived = state.penalties.filter((p) => p.status === 'Waived').reduce((s, p) => s + Number(p.amount), 0);

  els.mainContent.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Penalties &amp; Interest Register</h3>
          <p class="card-subtitle">Track, settle, or waive penalties, late fees, and interest charges across all accounts</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderBulkControlsHTML('penalties', filtered.length)}
          <button type="button" class="btn btn-primary" id="add-penalty-btn">+ Log Penalty / Interest</button>
        </div>
      </div>
      <div class="card-body" style="padding-bottom:6px;">
        <div class="toolbar">
          <div class="toolbar-filters">
            <select id="pen-status-filter">
              ${['All', 'Unpaid', 'Paid', 'Waived'].map((s) => `<option value="${s}" ${penaltyStatus === s ? 'selected' : ''}>Status: ${s}</option>`).join('')}
            </select>
            <select id="pen-type-filter">
              ${['All', 'Penalty', 'Interest', 'Late Fee', 'Service Charge'].map((t) => `<option value="${t}" ${penaltyType === t ? 'selected' : ''}>Type: ${t}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div class="table-wrap">
        ${
          filtered.length
            ? `<table class="ledger-table">
              <thead>
                <tr>
                  ${isBulkMode('penalties') ? `<th data-nosort style="width:36px;"><input type="checkbox" data-bulk-master="penalties" aria-label="Select all penalties"/></th>` : ''}
                  <th>Date</th>
                  <th>Type &amp; Source</th>
                  <th>Description</th>
                  <th>Due Date</th>
                  <th class="num">Amount</th>
                  <th>Status</th>
                  <th class="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered
                  .map((p) => {
                    const stCls = p.status === 'Paid' ? 'emerald' : p.status === 'Unpaid' ? 'crimson' : 'neutral';
                    const tpCls = p.entry_type === 'Interest' ? 'amber' : 'crimson';
                    return `
                    <tr>
                      ${isBulkMode('penalties') ? `<td><input type="checkbox" data-bulk-cb="penalties" data-bulk-id="${p.id}" ${state.bulkDelete.selectedIds.has(p.id) ? 'checked' : ''} aria-label="Select penalty"/></td>` : ''}
                      <td>${escapeHtml(formatDate(p.entry_date))}</td>
                      <td>
                        <span class="badge badge-${tpCls}">${escapeHtml(p.entry_type)}</span>
                        <div class="text-muted" style="font-size:0.76rem;margin-top:3px;">${escapeHtml(p.source_type)}${p.loan_title ? ` • ${escapeHtml(p.loan_title)}` : ''}</div>
                      </td>
                      <td><strong>${escapeHtml(p.title)}</strong><div class="text-muted" style="font-size:0.78rem;">${escapeHtml(p.notes || '—')}</div></td>
                      <td>${escapeHtml(formatDate(p.due_date))}</td>
                      <td class="num"><strong>${escapeHtml(money(p.amount))}</strong></td>
                      <td><span class="badge badge-${stCls}">${escapeHtml(p.status)}</span></td>
                      <td class="num">
                        <div class="row-actions">
                          ${
                            p.status === 'Unpaid'
                              ? `<button type="button" class="btn btn-emerald btn-sm" data-pen-set="${p.id}:Paid">Pay</button>
                                 <button type="button" class="btn btn-outline btn-sm" data-pen-set="${p.id}:Waived">Waive</button>`
                              : ''
                          }
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-pen="${p.id}">Edit</button>
                          <button type="button" class="btn btn-link-danger" data-del-pen="${p.id}">Delete</button>
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>`
            : '<div class="empty-state"><strong>No penalties or interest entries found</strong>Great news — or click "+ Log Penalty / Interest" to record one.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('add-penalty-btn').addEventListener('click', () => openPenaltyModal());
  bindBulkDeleteControls('penalties', filtered.map((p) => p.id));
  document.getElementById('pen-status-filter').addEventListener('change', (e) => {
    state.filters.penaltyStatus = e.target.value;
    renderPenaltiesView();
  });
  document.getElementById('pen-type-filter').addEventListener('change', (e) => {
    state.filters.penaltyType = e.target.value;
    renderPenaltiesView();
  });

  els.mainContent.querySelectorAll('[data-pen-set]').forEach((b) => {
    b.addEventListener('click', async () => {
      const [id, newStatus] = b.dataset.penSet.split(':');
      const rec = state.penalties.find((x) => x.id === Number(id));
      if (!rec) return;
      await apiRequest(`/api/penalties/${id}`, { method: 'PUT', body: { ...rec, status: newStatus } });
      toast(`Marked as ${newStatus}`);
      await refreshAllData();
      renderCurrentView();
    });
  });
  els.mainContent.querySelectorAll('[data-edit-pen]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.penalties.find((x) => x.id === Number(b.dataset.editPen));
      if (rec) openPenaltyModal(rec);
    });
  });
  els.mainContent.querySelectorAll('[data-del-pen]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Delete this penalty/interest entry?')) return;
      await apiRequest(`/api/penalties/${b.dataset.delPen}`, { method: 'DELETE' });
      toast('Entry deleted');
      await refreshAllData();
      renderCurrentView();
    });
  });
}

function openPenaltyModal(existing = null) {
  const isEdit = Boolean(existing);
  const d = existing || {
    entry_date: todayStr(),
    entry_type: 'Penalty',
    source_type: 'Loan',
    loan_id: '',
    title: '',
    amount: '',
    status: 'Unpaid',
    due_date: todayStr(),
    notes: '',
  };

  openModal(
    isEdit ? 'Edit Penalty / Interest Entry' : 'Log Penalty or Interest Charge',
    `
    <form id="penalty-form">
      <div class="form-row-2">
        <div class="form-group"><label>Entry Date</label><input type="date" name="entry_date" required value="${escapeHtml(d.entry_date)}"/></div>
        <div class="form-group"><label>Due Date</label><input type="date" name="due_date" value="${escapeHtml(d.due_date || '')}"/></div>
      </div>
      <div class="form-row-3">
        <div class="form-group"><label>Charge Type</label>
          <select name="entry_type">
            ${['Penalty', 'Interest', 'Late Fee', 'Service Charge'].map((t) => `<option ${d.entry_type === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Source</label>
          <select name="source_type">
            ${['Loan', 'Credit Card', 'Contribution', 'Utility/Bill', 'Other'].map((s) => `<option ${d.source_type === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Status</label>
          <select name="status">
            ${['Unpaid', 'Paid', 'Waived'].map((s) => `<option ${d.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group"><label>Title / Description *</label><input type="text" name="title" required placeholder="e.g. Late Installment Penalty" value="${escapeHtml(d.title)}"/></div>
        <div class="form-group"><label>Amount *</label><input type="number" step="0.01" min="0.01" name="amount" required value="${d.amount}"/></div>
      </div>
      <div class="form-group"><label>Link to Existing Loan (Optional)</label>
        <select name="loan_id">
          <option value="">— Standalone / Not linked to a loan —</option>
          ${state.loans.map((l) => `<option value="${l.id}" ${Number(d.loan_id) === l.id ? 'selected' : ''}>${escapeHtml(l.title)} (${escapeHtml(l.counterparty)})</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label>Notes</label><input type="text" name="notes" value="${escapeHtml(d.notes)}"/></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" id="pen-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Update Entry' : 'Save Entry'}</button>
      </div>
    </form>
    `
  );

  document.getElementById('pen-cancel').addEventListener('click', closeModal);
  document.getElementById('penalty-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        await apiRequest(`/api/penalties/${existing.id}`, { method: 'PUT', body: payload });
        toast('Entry updated');
      } else {
        await apiRequest('/api/penalties', { method: 'POST', body: payload });
        toast('Penalty / interest entry logged');
      }
      closeModal();
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== 7. EXCEL, DOCS & PRESENTATION DECK VIEW ====================
function renderReportsView() {
  const d = state.dashboard;
  if (!d) return;
  const k = d.kpis;

  els.mainContent.innerHTML = `
    <div class="suite-grid no-print">
      <div class="suite-card">
        <div class="suite-icon excel">XLSX</div>
        <h3>Multi-Sheet Excel Workbook</h3>
        <p>Download a native 6-tab <strong>.xlsx</strong> workbook (Executive Summary with live <code>=SUM()</code> formulas, Salary &amp; Pay, Monthly Expenses, Loans, Contributions, and Penalties &amp; Interest).</p>
        <a href="/api/export/xlsx" class="btn btn-emerald">Download Excel (.xlsx)</a>
      </div>
      <div class="suite-card">
        <div class="suite-icon docs">DOC</div>
        <h3>Executive Financial Statement</h3>
        <p>Print-ready monthly financial report or download directly as a formatted Word document (<strong>.doc</strong>) suitable for personal records or reviews.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="print-exec-doc">Print / Save PDF</button>
          <button type="button" class="btn btn-outline" id="download-word-doc">Download .doc</button>
        </div>
      </div>
      <div class="suite-card">
        <div class="suite-icon ppt">PPT</div>
        <h3>Executive Presentation Deck</h3>
        <p>Launch a full-screen, 5-slide boardroom-grade presentation summarizing your income, budget health, loan exposure, and wealth contributions.</p>
        <button type="button" class="btn btn-outline" id="launch-deck-btn">Present 5-Slide Deck</button>
      </div>
    </div>

    <article id="executive-doc-area" class="exec-doc">
      <div class="exec-doc-header">
        <div>
          <div style="font-size:0.75rem;text-transform:uppercase;letter-spacing:0.1em;color:var(--primary);font-weight:700;">Executive Financial Statement</div>
          <h2 style="margin:4px 0 2px;font-size:1.55rem;">${escapeHtml(state.user.full_name)}</h2>
          <div class="text-muted">Reporting Period: <strong>${escapeHtml(formatMonthLabel(d.month))}</strong> • Currency: ${escapeHtml(state.user.currency)}</div>
        </div>
        <div style="text-align:right;font-size:0.82rem;color:var(--text-muted);">
          <div>Prepared by ClearLedger Suite</div>
          <div>Generated ${escapeHtml(formatDate(todayStr()))}</div>
        </div>
      </div>

      <h4 style="margin:0 0 10px;text-transform:uppercase;font-size:0.78rem;letter-spacing:0.06em;color:var(--text-muted);">1. Income &amp; Cash Flow Summary</h4>
      <table class="ledger-table" style="margin-bottom:24px;border:1px solid var(--border);">
        <tbody>
          <tr><td>Monthly Basic Pay</td><td class="num"><strong>${escapeHtml(money(k.month_basic_pay))}</strong></td></tr>
          <tr><td>Monthly Gross Earnings (incl. Allowances, OT &amp; Bonuses)</td><td class="num"><strong>${escapeHtml(money(k.month_gross_pay))}</strong></td></tr>
          <tr><td>Less: Payroll Deductions (Tax, Statutory, Payroll Loans)</td><td class="num text-crimson">-${escapeHtml(money(k.month_deductions))}</td></tr>
          <tr><td><strong>Net Take-Home Pay</strong></td><td class="num text-emerald"><strong>${escapeHtml(money(k.month_net_pay))}</strong></td></tr>
          <tr><td>Less: Recorded Monthly Expenses</td><td class="num text-crimson">-${escapeHtml(money(k.month_expenses))}</td></tr>
          <tr><td>Less: Personal Contributions &amp; Savings Allocations</td><td class="num text-indigo">-${escapeHtml(money(k.month_contributions))}</td></tr>
          <tr style="background:var(--bg-subtle);">
            <td><strong>Net Monthly Surplus / (Deficit) — Savings Rate: ${k.savings_rate}%</strong></td>
            <td class="num ${k.net_cashflow >= 0 ? 'text-emerald' : 'text-crimson'}"><strong>${escapeHtml(money(k.net_cashflow))}</strong></td>
          </tr>
        </tbody>
      </table>

      <h4 style="margin:0 0 10px;text-transform:uppercase;font-size:0.78rem;letter-spacing:0.06em;color:var(--text-muted);">2. Active Loans &amp; Credit Position</h4>
      <table class="ledger-table" style="margin-bottom:24px;border:1px solid var(--border);">
        <thead><tr><th>Loan Title</th><th>Direction</th><th>Rate</th><th class="num">Principal</th><th class="num">Paid</th><th class="num">Remaining</th><th>Status</th></tr></thead>
        <tbody>
          ${
            state.loans.length
              ? state.loans
                  .map(
                    (l) => `<tr>
                <td><strong>${escapeHtml(l.title)}</strong> (${escapeHtml(l.counterparty)})</td>
                <td>${escapeHtml(l.direction)}</td>
                <td>${l.interest_rate}% ${escapeHtml(l.interest_type)}</td>
                <td class="num">${escapeHtml(money(l.principal))}</td>
                <td class="num">${escapeHtml(money(l.total_paid))}</td>
                <td class="num"><strong>${escapeHtml(money(l.remaining_balance))}</strong></td>
                <td>${escapeHtml(l.status)}</td>
              </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" class="text-muted">No loans recorded.</td></tr>'
          }
        </tbody>
      </table>

      <h4 style="margin:0 0 10px;text-transform:uppercase;font-size:0.78rem;letter-spacing:0.06em;color:var(--text-muted);">3. Penalties, Interest &amp; Wealth Contributions</h4>
      <div class="summary-strip">
        <div><span>Unpaid Penalties &amp; Interest</span><strong class="text-crimson">${escapeHtml(money(k.unpaid_penalties_total))}</strong></div>
        <div><span>YTD Interest Logged</span><strong class="text-amber">${escapeHtml(money(k.total_interest_ytd))}</strong></div>
        <div><span>Monthly Employer Counterpart</span><strong class="text-emerald">${escapeHtml(money(k.month_employer_contributions))}</strong></div>
      </div>
    </article>
  `;

  document.getElementById('print-exec-doc').addEventListener('click', () => window.print());
  document.getElementById('launch-deck-btn').addEventListener('click', openDeck);
  document.getElementById('download-word-doc').addEventListener('click', () => {
    const content = document.getElementById('executive-doc-area').innerHTML;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>ClearLedger Statement</title>
      <style>body{font-family:Calibri,Arial,sans-serif;color:#0f172a;padding:24px;} table{width:100%;border-collapse:collapse;margin:12px 0;} th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;} .num{text-align:right;}</style>
      </head><body>${content}</body></html>`;
    const blob = new Blob([html], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ClearLedger_Executive_Report_${d.month}.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Executive Word report downloaded');
  });
}

// ==================== PRESENTATION DECK (5 SLIDES) ====================
function getDeckSlides() {
  const d = state.dashboard;
  const k = d.kpis;
  const period = formatMonthLabel(d.month);
  const topCats = d.expense_by_category.slice(0, 4);

  return [
    `
      <div>
        <div class="deck-slide-tag">Slide 1 • Executive Financial Briefing</div>
        <h2>${escapeHtml(state.user.full_name)} — ${escapeHtml(period)}</h2>
        <p style="color:#cbd5e1;font-size:1.05rem;max-width:740px;">Comprehensive personal financial snapshot covering payroll earnings, expense discipline, loan exposure, contributions, and interest/penalty control.</p>
        <div class="deck-kpi-row">
          <div class="deck-kpi-box"><span>Monthly Net Take-Home</span><strong style="color:#34d399;">${escapeHtml(money(k.month_net_pay))}</strong></div>
          <div class="deck-kpi-box"><span>Monthly Expenses</span><strong style="color:#f87171;">${escapeHtml(money(k.month_expenses))}</strong></div>
          <div class="deck-kpi-box"><span>Effective Savings Rate</span><strong style="color:#60a5fa;">${k.savings_rate}%</strong></div>
        </div>
      </div>
      <div class="deck-footer"><span>ClearLedger Financial Suite</span><span>Confidential Personal Review</span></div>
    `,
    `
      <div>
        <div class="deck-slide-tag">Slide 2 • Salary &amp; Payroll Structure</div>
        <h2>Earnings vs. Statutory &amp; Tax Deductions</h2>
        <div class="deck-kpi-row">
          <div class="deck-kpi-box"><span>Basic Pay</span><strong>${escapeHtml(money(k.month_basic_pay))}</strong></div>
          <div class="deck-kpi-box"><span>Gross Pay</span><strong style="color:#a5b4fc;">${escapeHtml(money(k.month_gross_pay))}</strong></div>
          <div class="deck-kpi-box"><span>Total Deductions</span><strong style="color:#fbbf24;">${escapeHtml(money(k.month_deductions))}</strong></div>
        </div>
        <p style="color:#cbd5e1;margin-top:16px;">Retention ratio: <strong>${k.month_gross_pay > 0 ? Math.round((k.month_net_pay / k.month_gross_pay) * 100) : 0}%</strong> of gross earnings converted into net disposable income.</p>
      </div>
      <div class="deck-footer"><span>Payroll Analysis</span><span>${escapeHtml(period)}</span></div>
    `,
    `
      <div>
        <div class="deck-slide-tag">Slide 3 • Expense &amp; Budget Discipline</div>
        <h2>Top Spending Drivers</h2>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px;">
          ${
            topCats.length
              ? topCats
                  .map(
                    (c) => `
              <div class="deck-kpi-box">
                <span>${escapeHtml(c.category)}</span>
                <strong>${escapeHtml(money(c.amount))}</strong>
              </div>`
                  )
                  .join('')
              : '<div class="deck-kpi-box"><span>Spending</span><strong>No expenses logged this month</strong></div>'
          }
        </div>
      </div>
      <div class="deck-footer"><span>Budget Control</span><span>Net Cashflow: ${escapeHtml(money(k.net_cashflow))}</span></div>
    `,
    `
      <div>
        <div class="deck-slide-tag">Slide 4 • Loans, Interest &amp; Penalties</div>
        <h2>Credit Obligations &amp; Borrowing Cost</h2>
        <div class="deck-kpi-row">
          <div class="deck-kpi-box"><span>Loans Payable Balance</span><strong style="color:#f87171;">${escapeHtml(money(k.total_borrowed_balance))}</strong></div>
          <div class="deck-kpi-box"><span>Loans Receivable</span><strong style="color:#34d399;">${escapeHtml(money(k.total_lent_balance))}</strong></div>
          <div class="deck-kpi-box"><span>Unpaid Penalties &amp; Interest</span><strong style="color:#fbbf24;">${escapeHtml(money(k.unpaid_penalties_total))}</strong></div>
        </div>
        <p style="color:#cbd5e1;">Overdue accounts requiring immediate action: <strong>${k.overdue_loans_count}</strong>. Cumulative YTD interest recorded: <strong>${escapeHtml(money(k.total_interest_ytd))}</strong>.</p>
      </div>
      <div class="deck-footer"><span>Obligation Risk Monitor</span><span>${state.loans.length} Total Tracked Loans</span></div>
    `,
    `
      <div>
        <div class="deck-slide-tag">Slide 5 • Contributions &amp; Action Plan</div>
        <h2>Wealth Accumulation &amp; Next Steps</h2>
        <div class="deck-kpi-row">
          <div class="deck-kpi-box"><span>This Month Contributions</span><strong style="color:#a5b4fc;">${escapeHtml(money(k.month_contributions))}</strong></div>
          <div class="deck-kpi-box"><span>Employer Counterpart</span><strong style="color:#34d399;">${escapeHtml(money(k.month_employer_contributions))}</strong></div>
          <div class="deck-kpi-box"><span>Target Savings Goal</span><strong>${state.user.savings_goal_pct}%</strong></div>
        </div>
        <ul style="color:#e2e8f0;line-height:1.9;margin-top:12px;">
          <li>${k.overdue_loans_count > 0 ? `Prioritize clearing ${k.overdue_loans_count} overdue loan(s) to halt recurring late penalties.` : 'All active loans are current — zero overdue penalties.'}</li>
          <li>${k.savings_rate >= state.user.savings_goal_pct ? `Savings rate (${k.savings_rate}%) exceeds your ${state.user.savings_goal_pct}% target.` : `Increase monthly savings or trim top expense categories to reach your ${state.user.savings_goal_pct}% goal.`}</li>
          <li>Export the live 6-tab Excel workbook anytime for tax filing or long-term forecasting.</li>
        </ul>
      </div>
      <div class="deck-footer"><span>ClearLedger Executive Deck</span><span>End of Presentation</span></div>
    `,
  ];
}

function openDeck() {
  state.deckSlide = 0;
  els.deckOverlay.classList.remove('hidden');
  renderDeckSlide();
}

function renderDeckSlide() {
  const slides = getDeckSlides();
  state.deckSlide = Math.max(0, Math.min(slides.length - 1, state.deckSlide));
  els.deckCounter.textContent = `Slide ${state.deckSlide + 1} / ${slides.length}`;
  els.deckStage.innerHTML = `<div class="deck-slide">${slides[state.deckSlide]}</div>`;
}

// ==================== 8. SETTINGS & PROFILE VIEW ====================
function renderSettingsView() {
  const u = state.user;
  els.mainContent.innerHTML = `
    <div class="grid-equal-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Profile &amp; Financial Preferences</h3>
            <p class="card-subtitle">Customize how ClearLedger formats currency, payroll &amp; savings targets</p>
          </div>
        </div>
        <div class="card-body">
          <form id="profile-form">
            <div class="form-group"><label>Full Name</label><input type="text" name="full_name" required value="${escapeHtml(u.full_name)}"/></div>
            <div class="form-group"><label>Email Address</label><input type="email" value="${escapeHtml(u.email)}" disabled/></div>
            <div class="form-row-2">
              <div class="form-group"><label>Display Currency</label>
                <select name="currency">
                  ${['PHP', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY']
                    .map((c) => `<option value="${c}" ${u.currency === c ? 'selected' : ''}>${c}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="form-group"><label>Default Pay Frequency</label>
                <select name="pay_frequency">
                  ${['Semi-Monthly', 'Monthly', 'Bi-Weekly', 'Weekly']
                    .map((p) => `<option ${u.pay_frequency === p ? 'selected' : ''}>${p}</option>`)
                    .join('')}
                </select>
              </div>
            </div>
            <div class="form-group"><label>Monthly Savings Goal (%)</label><input type="number" min="0" max="90" name="savings_goal_pct" value="${u.savings_goal_pct}"/></div>
            <button type="submit" class="btn btn-primary">Save Preferences</button>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Security &amp; Workspace Tools</h3>
            <p class="card-subtitle">Update your password or load demo data for testing</p>
          </div>
        </div>
        <div class="card-body">
          <form id="password-form">
            <div class="form-group"><label>Current Password</label><input type="password" name="current_password" required/></div>
            <div class="form-group"><label>New Password (min 6 chars)</label><input type="password" name="new_password" minlength="6" required/></div>
            <button type="submit" class="btn btn-outline">Update Password</button>
          </form>
          <hr style="border:none;border-top:1px solid var(--border);margin:22px 0;"/>
          <h4 style="margin:0 0 6px;">Load Sample Financial Data</h4>
          <p class="text-muted" style="margin:0 0 12px;font-size:0.83rem;">Add 6 months of realistic salary, expenses, loans, contributions &amp; penalties to test charts and Excel exports.</p>
          <button type="button" id="seed-sample-btn" class="btn btn-outline">Populate Sample Data</button>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:22px;">
      <div class="card-header">
        <div>
          <h3 class="card-title">Appearance</h3>
          <p class="card-subtitle">Choose a color-theory palette, light or dark mode and your scrollbar style</p>
        </div>
      </div>
      <div class="card-body" id="appearance-card-body">${appearanceCardHTML()}</div>
    </div>
  `;

  bindAppearanceControls();

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await apiRequest('/api/profile', { method: 'PUT', body: payload });
      state.user = res.user;
      updateUserUI();
      toast('Profile preferences saved');
      await refreshAllData();
      renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiRequest('/api/profile', { method: 'PUT', body: payload });
      e.target.reset();
      toast('Password updated securely');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('seed-sample-btn').addEventListener('click', async () => {
    if (!confirm('Append 6 months of sample financial entries to your account?')) return;
    await apiRequest('/api/profile/seed-sample', { method: 'POST' });
    toast('Sample financial data loaded');
    await refreshAllData();
    setView('dashboard');
  });
}

// ==================== GLOBAL EVENT LISTENERS ====================
function bindEvents() {
  // Auth tab switcher
  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-auth-tab]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const mode = tab.dataset.authTab;
      els.loginForm.classList.toggle('hidden', mode !== 'login');
      els.registerForm.classList.toggle('hidden', mode !== 'register');
      els.authError.classList.add('hidden');
    });
  });

  // Login submit
  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.classList.add('hidden');
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value,
        },
      });
      await enterApp(res.user);
      toast(`Welcome back, ${res.user.full_name}`);
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.classList.remove('hidden');
    }
  });

  // Register submit
  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authError.classList.add('hidden');
    try {
      const res = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          full_name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          password: document.getElementById('reg-password').value,
          currency: document.getElementById('reg-currency').value,
          include_sample: document.getElementById('reg-sample').checked,
        },
      });
      await enterApp(res.user);
      toast(`Account created! Welcome, ${res.user.full_name}`);
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.classList.remove('hidden');
    }
  });

  // Demo login
  els.demoLoginBtn.addEventListener('click', async () => {
    els.authError.classList.add('hidden');
    try {
      const res = await apiRequest('/api/auth/demo', { method: 'POST' });
      await enterApp(res.user);
      toast('Signed in to live demo workspace');
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.classList.remove('hidden');
    }
  });

  // Logout
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    state.user = null;
    showAuth();
    toast('Signed out');
  });

  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  // Mobile sidebar
  document.getElementById('menu-toggle-btn').addEventListener('click', () => {
    els.sidebar.classList.add('open');
    els.sidebarBackdrop.classList.remove('hidden');
  });
  document.getElementById('close-sidebar-btn').addEventListener('click', closeSidebarMobile);
  els.sidebarBackdrop.addEventListener('click', closeSidebarMobile);

  // Remove global month picker and calculator button from the header DOM
  const gmEl = document.getElementById('global-month');
  if (gmEl) {
    const gmWrap = gmEl.closest('.month-picker, .date-picker, .header-month, label');
    (gmWrap || gmEl).remove();
  }
  const calcBtn = document.getElementById('open-calc-btn');
  if (calcBtn) calcBtn.remove();

  // Theme toggle
  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // Quick Add menu
  els.quickAddBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    els.quickAddMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', () => els.quickAddMenu.classList.add('hidden'));
  els.quickAddMenu.querySelectorAll('[data-quick]').forEach((b) => {
    b.addEventListener('click', () => {
      const action = b.dataset.quick;
      if (action === 'expense') openExpenseModal();
      if (action === 'salary') openSalaryModal();
      if (action === 'loan') openLoanModal();
      if (action === 'contribution') openContributionModal();
      if (action === 'penalty') openPenaltyModal();
    });
  });

  // Modal close
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  els.modalOverlay.addEventListener('click', (e) => {
    if (e.target === els.modalOverlay) closeModal();
  });

  // Deck controls
  document.getElementById('deck-prev-btn').addEventListener('click', () => {
    state.deckSlide--;
    renderDeckSlide();
  });
  document.getElementById('deck-next-btn').addEventListener('click', () => {
    state.deckSlide++;
    renderDeckSlide();
  });
  document.getElementById('deck-print-btn').addEventListener('click', () => window.print());
  document.getElementById('deck-close-btn').addEventListener('click', () => els.deckOverlay.classList.add('hidden'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      els.deckOverlay.classList.add('hidden');
    }
    if (!els.deckOverlay.classList.contains('hidden')) {
      if (e.key === 'ArrowRight') { state.deckSlide++; renderDeckSlide(); }
      if (e.key === 'ArrowLeft') { state.deckSlide--; renderDeckSlide(); }
    }
  });
}

// ==================== TABLE SORTING (ascending / descending) ====================
// Adds clickable sort arrows to every data column of every ledger table
// (Salary, Expenses, Contributions, Penalties, Loan payments, Amortization...).
// The "Actions" column is intentionally skipped. The chosen sort survives
// re-renders (filters, month changes, adding or deleting records).
const SORT_ICON = `<span class="sort-arrows" aria-hidden="true"><svg class="up" width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 0 9 6H0z" fill="currentColor"/></svg><svg class="down" width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 6 0 0h9z" fill="currentColor"/></svg></span>`;

const sortMemory = new Map(); // "view:tableIndex" -> { col, dir }
const sortCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const MONTH_RX = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE_PATTERNS = [
  /^\d{4}-\d{2}-\d{2}/,
  new RegExp(`^${MONTH_RX}\\s+\\d{1,2},?\\s+\\d{4}`, 'i'),
  new RegExp(`^\\d{1,2}\\s+${MONTH_RX},?\\s+\\d{4}`, 'i'),
  /^\d{1,2}\/\d{1,2}\/\d{2,4}/,
];
const NUMBER_RX = /^([-−+])?\s*(?:[A-Za-z]{1,4}\.?|[$₱€£¥])?\s*([-−+])?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|[A-Za-z]{1,4})?$/;

function readSortValue(cell) {
  if (!cell) return { type: 'empty' };
  const lead = cell.querySelector('strong');
  const text = ((lead || cell).textContent || '').replace(/\s+/g, ' ').trim();
  if (!text || text === '—' || text === '-' || text === '–') return { type: 'empty' };

  if (DATE_PATTERNS.some((rx) => rx.test(text))) {
    const t = Date.parse(text);
    if (!Number.isNaN(t)) return { type: 'date', value: t };
  }
  const m = NUMBER_RX.exec(text);
  if (m) {
    const negative = m[1] === '-' || m[1] === '−' || m[2] === '-' || m[2] === '−';
    const n = parseFloat(`${m[3].replace(/,/g, '')}${m[4] || ''}`);
    if (!Number.isNaN(n)) return { type: 'number', value: negative ? -n : n };
  }
  return { type: 'text', value: text };
}

function compareSortValues(a, b) {
  if (a.type === 'empty' || b.type === 'empty') return 0; // handled by caller (empties always last)
  if (a.type === b.type && a.type !== 'text') return a.value - b.value;
  return sortCollator.compare(String(a.value), String(b.value));
}

function applyTableSort(table, colIndex, dir) {
  const tbody = table.tBodies[0];
  if (!tbody) return;
  const rows = Array.from(tbody.rows);
  if (!rows.length || rows.some((r) => r.querySelector('td[colspan]'))) return;

  const keyed = rows.map((row) => ({ row, v: readSortValue(row.cells[colIndex]), i: Number(row.dataset.sortIdx) }));
  const sign = dir === 'desc' ? -1 : 1;
  keyed.sort((x, y) => {
    const xe = x.v.type === 'empty', ye = y.v.type === 'empty';
    if (xe || ye) return xe === ye ? x.i - y.i : xe ? 1 : -1;
    return compareSortValues(x.v, y.v) * sign || x.i - y.i;
  });
  keyed.forEach(({ row }) => tbody.appendChild(row));

  table.querySelectorAll('thead th.th-sortable').forEach((th) => {
    th.setAttribute('aria-sort', th.cellIndex === colIndex ? (dir === 'desc' ? 'descending' : 'ascending') : 'none');
  });
}

function sortTableKey(table) {
  if (table.closest('#modal-body')) return null; // modal tables are temporary
  const all = Array.from(els.mainContent.querySelectorAll('table.ledger-table'));
  return `${state.activeView}:${all.indexOf(table)}`;
}

function enhanceSortableTable(table) {
  if (table.dataset.sortReady) return;
  const headRow = table.tHead && table.tHead.rows[0];
  const tbody = table.tBodies[0];
  if (!headRow || !tbody) return;
  table.dataset.sortReady = '1';
  Array.from(tbody.rows).forEach((r, i) => { r.dataset.sortIdx = i; });

  Array.from(headRow.cells).forEach((th) => {
    const label = th.textContent.trim();
    if (!label || /^actions?$/i.test(label) || th.hasAttribute('data-nosort')) return;
    th.innerHTML = `<span class="th-sort-inner"><span class="th-label">${th.innerHTML}</span>${SORT_ICON}</span>`;
    th.classList.add('th-sortable');
    th.setAttribute('aria-sort', 'none');
    th.setAttribute('tabindex', '0');
    th.setAttribute('title', `Sort by ${label}`);

    const toggle = () => {
      const current = th.getAttribute('aria-sort');
      const dir = current === 'ascending' ? 'desc' : 'asc';
      applyTableSort(table, th.cellIndex, dir);
      const key = sortTableKey(table);
      if (key) sortMemory.set(key, { col: th.cellIndex, dir });
    };
    th.addEventListener('click', toggle);
    th.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
  });

  const key = sortTableKey(table);
  const saved = key && sortMemory.get(key);
  if (saved && headRow.cells[saved.col]?.classList.contains('th-sortable')) {
    applyTableSort(table, saved.col, saved.dir);
  }
}

function enhanceAllSortableTables() {
  [els.mainContent, els.modalBody].forEach((host) => {
    if (host) host.querySelectorAll('table.ledger-table').forEach(enhanceSortableTable);
  });
}

function initTableSorting() {
  if (!document.getElementById('cl-sort-style')) {
    const style = document.createElement('style');
    style.id = 'cl-sort-style';
    style.textContent = `
th.th-sortable { cursor: pointer; user-select: none; white-space: nowrap; transition: color .15s ease; }
th.th-sortable:hover { color: var(--primary, #6366f1); }
th.th-sortable:focus-visible { outline: 2px solid var(--primary, #6366f1); outline-offset: -2px; border-radius: 6px; }
.th-sort-inner { display: inline-flex; align-items: center; gap: 7px; }
.sort-arrows { display: inline-flex; flex-direction: column; gap: 2px; }
.sort-arrows svg { opacity: .3; transition: opacity .15s ease, color .15s ease; }
th.th-sortable:hover .sort-arrows svg { opacity: .65; }
th[aria-sort="ascending"] .sort-arrows .up,
th[aria-sort="descending"] .sort-arrows .down { opacity: 1; color: var(--primary, #6366f1); }
.loan-sort { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.loan-sort label { font-size: .74rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted, #64748b); margin: 0; }
.loan-sort select { width: auto; min-width: 150px; }
.loan-sort .sort-dir-btn { display: inline-flex; align-items: center; gap: 8px; }
.loan-sort .sort-dir-btn[disabled] { opacity: .45; cursor: not-allowed; }
`;
    document.head.appendChild(style);
  }

  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; enhanceAllSortableTables(); });
  };
  const observer = new MutationObserver(schedule);
  [els.mainContent, els.modalBody].forEach((node) => node && observer.observe(node, { childList: true, subtree: true }));
  enhanceAllSortableTables();
}

// ==================== INIT ====================
async function boot() {
  initTheme();
  bindEvents();
  initTableSorting();
  try {
    const me = await apiRequest('/api/auth/me');
    if (me.authenticated && me.user) {
      await enterApp(me.user);
    } else {
      showAuth();
    }
  } catch {
    showAuth();
  }
}

boot();

// ==================== KEYBOARD TAB-LOCKED PASTE ====================
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v') return;
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
  if (!state.clipboard.items.length || !state.clipboard.tab) return;
  if ((state.activeView === 'salary' || state.activeView === 'expenses') && isBulkCopyMode(state.activeView)) {
    e.preventDefault();
    pasteClipboardToTab(state.activeView);
  }
});
