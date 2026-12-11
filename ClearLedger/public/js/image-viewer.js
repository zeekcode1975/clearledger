// ============================================================================
// ClearLedger — Chat Image Viewer
// Fullscreen lightbox for images in Ledger Chat with:
//   • Zoom in / out (buttons, mouse wheel, pinch, + / - keys), fit, 100%
//   • Pan (drag), double-click to zoom
//   • Rotate left / right, flip
//   • Edit tools: Adjust (brightness / contrast / saturation), Crop (free or
//     fixed aspect ratio), Draw (pen, highlighter, rectangle, arrow)
//   • Undo (Ctrl/Cmd+Z), Revert to original
//   • Save / download (original, or the edited copy as PNG / JPG / WebP)
//   • Copy image to clipboard
//   • Send edited image directly to chat after finishing edits
// Edits never touch the original message; they only affect what you save/send.
// Styles live in /css/image-viewer.css.
// ============================================================================
import { escapeHtml } from './api.js';

const ICONS = {
  zoomIn: '<circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M11 8v6M8 11h6" />',
  zoomOut: '<circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M8 11h6" />',
  fit: '<path d="M4 9V5a1 1 0 011-1h4M15 4h4a1 1 0 011 1v4M20 15v4a1 1 0 01-1 1h-4M9 20H5a1 1 0 01-1-1v-4" />',
  rotateL: '<path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8" /><path d="M3 3v5h5" />',
  rotateR: '<path d="M21 12a9 9 0 11-9-9 9 9 0 016.4 2.6L21 8" /><path d="M21 3v5h-5" />',
  flip: '<path d="M12 3v18" /><path d="M8 7L3 12l5 5V7z" /><path d="M16 7l5 5-5 5V7z" />',
  edit: '<path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />',
  crop: '<path d="M6 2v14a2 2 0 002 2h14" /><path d="M18 22V8a2 2 0 00-2-2H2" />',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" /><path d="M1 14h6M9 8h6M17 16h6" />',
  pen: '<path d="M3 21l3.5-1 11-11a2.1 2.1 0 00-3-3l-11 11L3 21z" /><path d="M13.5 7.5l3 3" />',
  highlighter: '<path d="M9 11l-6 6v3h9l3-3" /><path d="M22 12l-4.6 4.6a2.1 2.1 0 01-2.8 0l-5.2-5.2a2.1 2.1 0 010-2.8L14 4" />',
  rect: '<rect x="4" y="5" width="16" height="14" rx="1.5" />',
  arrow: '<path d="M5 19L19 5M9 5h10v10" />',
  undo: '<path d="M3 7v6h6" /><path d="M21 17a9 9 0 00-15-6.7L3 13" />',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" />',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />',
  send: '<line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />',
  close: '<path d="M6 6l12 12M18 6L6 18" />',
  check: '<polyline points="20 6 9 17 4 12" />',
};

const svg = (name) => `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const MAX_ZOOM = 12;
const MIN_CROP = 24;
const HISTORY_MAX = 25;
const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ffffff', '#111827'];

let viewer = null;
let teardown = null;

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

export function closeImageViewer(force = false) {
  if (!viewer) return true;
  if (!force && viewer._dirty && viewer._dirty() && !window.confirm('Discard your edits to this image?')) return false;
  if (teardown) teardown();
  teardown = null;
  viewer.remove();
  viewer = null;
  return true;
}

export function openImageViewer(url, name, opener, options = {}) {
  closeImageViewer(true);
  const opts = (opener && !(opener instanceof Element) && typeof opener === 'object') ? opener : (options || {});
  const openerEl = opener instanceof Element ? opener : null;
  const onSend = typeof opts.onSend === 'function' ? opts.onSend : null;

  const title = name || 'Image';
  const safeTitle = escapeHtml(title);
  const baseName = title.replace(/\.[a-z0-9]{2,5}$/i, '') || 'image';

  const root = document.createElement('div');
  root.className = 'chat-viewer iv';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', `Image preview: ${title}`);
  root.innerHTML = `
    <div class="chat-viewer-bar iv-bar">
      <span class="chat-viewer-title">${safeTitle}</span>
      <div class="chat-viewer-actions iv-actions">
        <div class="iv-group" role="group" aria-label="Zoom">
          <button type="button" class="chat-viewer-btn" data-act="zoom-out" title="Zoom out (−)" aria-label="Zoom out">${svg('zoomOut')}</button>
          <button type="button" class="iv-zoom-label" data-act="zoom-fit" title="Fit to screen (0)" aria-label="Fit to screen">100%</button>
          <button type="button" class="chat-viewer-btn" data-act="zoom-in" title="Zoom in (+)" aria-label="Zoom in">${svg('zoomIn')}</button>
          <button type="button" class="chat-viewer-btn" data-act="zoom-actual" title="Actual size (1)" aria-label="Actual size"><span class="iv-text-icon">1:1</span></button>
          <button type="button" class="chat-viewer-btn" data-act="fit" title="Fit to screen (0)" aria-label="Fit to screen">${svg('fit')}</button>
        </div>
        <div class="iv-group" role="group" aria-label="Transform">
          <button type="button" class="chat-viewer-btn" data-act="rotate-left" title="Rotate left" aria-label="Rotate left">${svg('rotateL')}</button>
          <button type="button" class="chat-viewer-btn" data-act="rotate-right" title="Rotate right (R)" aria-label="Rotate right">${svg('rotateR')}</button>
          <button type="button" class="chat-viewer-btn" data-act="flip" title="Flip horizontally" aria-label="Flip horizontally">${svg('flip')}</button>
        </div>
        <div class="iv-group" role="group" aria-label="Edit and save">
          <button type="button" class="chat-viewer-btn iv-edit-btn" data-act="edit" title="Edit" aria-label="Edit image" aria-pressed="false">${svg('edit')}</button>
          <button type="button" class="chat-viewer-btn" data-act="copy" title="Copy image" aria-label="Copy image">${svg('copy')}</button>
          <button type="button" class="chat-viewer-btn" data-act="download" title="Save image" aria-label="Save image">${svg('download')}</button>
        </div>
        <button type="button" class="chat-viewer-btn chat-viewer-close" data-act="close" title="Close preview" aria-label="Close preview">${svg('close')}</button>
      </div>
    </div>
    <div class="iv-stage">
      <div class="iv-world">
        <img class="iv-img" alt="${safeTitle}" draggable="false" />
        <canvas class="iv-canvas" hidden></canvas>
        <div class="iv-crop" hidden>
          <i class="iv-h" data-h="nw"></i><i class="iv-h" data-h="n"></i><i class="iv-h" data-h="ne"></i>
          <i class="iv-h" data-h="e"></i><i class="iv-h" data-h="se"></i><i class="iv-h" data-h="s"></i>
          <i class="iv-h" data-h="sw"></i><i class="iv-h" data-h="w"></i>
        </div>
      </div>
    </div>
    <div class="iv-tools" hidden>
      <div class="iv-tabs" role="tablist" aria-label="Edit tools">
        <button type="button" class="iv-tab" role="tab" data-tab="adjust">${svg('sliders')}<span>Adjust</span></button>
        <button type="button" class="iv-tab" role="tab" data-tab="crop">${svg('crop')}<span>Crop</span></button>
        <button type="button" class="iv-tab" role="tab" data-tab="draw">${svg('pen')}<span>Draw</span></button>
      </div>
      <div class="iv-panel" data-panel="adjust" hidden>
        <label class="iv-field"><span>Brightness</span><input type="range" min="40" max="180" value="100" data-adj="b" /></label>
        <label class="iv-field"><span>Contrast</span><input type="range" min="40" max="180" value="100" data-adj="c" /></label>
        <label class="iv-field"><span>Saturation</span><input type="range" min="0" max="200" value="100" data-adj="s" /></label>
        <button type="button" class="iv-pill" data-act="adjust-reset">Reset</button>
        <button type="button" class="iv-pill iv-pill-primary" data-act="adjust-apply">${svg('check')}<span>Apply</span></button>
      </div>
      <div class="iv-panel" data-panel="crop" hidden>
        <label class="iv-field iv-field-inline"><span>Ratio</span>
          <select data-crop-ratio aria-label="Crop ratio">
            <option value="free">Free</option><option value="1">1:1</option><option value="1.3333">4:3</option>
            <option value="1.5">3:2</option><option value="1.7778">16:9</option><option value="0.75">3:4</option><option value="orig">Original</option>
          </select>
        </label>
        <button type="button" class="iv-pill" data-act="crop-reset">Reset box</button>
        <button type="button" class="iv-pill iv-pill-primary" data-act="crop-apply">${svg('check')}<span>Apply crop</span></button>
      </div>
      <div class="iv-panel" data-panel="draw" hidden>
        <div class="iv-seg" role="group" aria-label="Drawing tool">
          <button type="button" class="iv-seg-btn" data-draw="pen" title="Pen" aria-label="Pen">${svg('pen')}</button>
          <button type="button" class="iv-seg-btn" data-draw="highlighter" title="Highlighter" aria-label="Highlighter">${svg('highlighter')}</button>
          <button type="button" class="iv-seg-btn" data-draw="rect" title="Rectangle" aria-label="Rectangle">${svg('rect')}</button>
          <button type="button" class="iv-seg-btn" data-draw="arrow" title="Arrow" aria-label="Arrow">${svg('arrow')}</button>
        </div>
        <div class="iv-swatches" role="group" aria-label="Colour">
          ${COLORS.map((c, i) => `<button type="button" class="iv-swatch${i === 0 ? ' is-on' : ''}" data-color="${c}" style="--sw:${c}" title="${c}" aria-label="Colour ${c}"></button>`).join('')}
          <input type="color" value="#ef4444" data-color-input aria-label="Custom colour" />
        </div>
        <label class="iv-field iv-field-inline"><span>Size</span><input type="range" min="1" max="30" value="6" data-draw-size /></label>
      </div>
      <div class="iv-tools-end">
        <button type="button" class="iv-pill" data-act="undo" title="Undo (Ctrl+Z)" disabled>${svg('undo')}<span>Undo</span></button>
        <button type="button" class="iv-pill" data-act="revert" disabled>Revert</button>
        <select data-format aria-label="Save format">
          <option value="orig">Original format</option><option value="image/png">PNG</option>
          <option value="image/jpeg">JPG</option><option value="image/webp">WebP</option>
        </select>
        <button type="button" class="iv-pill iv-pill-primary" data-act="edit-done">${svg('check')}<span>Done</span></button>
      </div>
    </div>
    <div class="iv-send-bar" hidden>
      <button type="button" class="iv-pill iv-pill-primary iv-send-btn" data-act="send">${svg('send')}<span>Send</span></button>
    </div>
    <div class="iv-toast" role="status" aria-live="polite"></div>`;

  const $ = (sel) => root.querySelector(sel); const $$ = (sel) => Array.from(root.querySelectorAll(sel));
  const stage = $('.iv-stage');
  const world = $('.iv-world');
  const imgEl = $('.iv-img');
  const canvas = $('.iv-canvas');
  const cropEl = $('.iv-crop');
  const tools = $('.iv-tools');
  const sendBar = $('.iv-send-bar');
  const sendBtn = $('.iv-send-btn');
  const zoomLabel = $('.iv-zoom-label');
  const undoBtn = $('[data-act="undo"]');
  const revertBtn = $('[data-act="revert"]');
  const editBtn = $('.iv-edit-btn');
  const toastEl = $('.iv-toast');

  // ---------------------------------------------------------------- State
  let blob = null;          // the original file
  let mime = 'image/png';
  let canEdit = false;
  let objUrl = '';
  let usingCanvas = false;  // false while an (animated) <img> is showing
  let nat = { w: 0, h: 0 };
  let view = { s: 1, x: 0, y: 0 };
  let tab = null;           // 'adjust' | 'crop' | 'draw' | null
  let drawTool = 'pen';
  let color = COLORS[0];
  let brush = 6;
  let adj = { b: 100, c: 100, s: 100 };
  let crop = null;          // { x, y, w, h } in image pixels
  let cropRatio = 'free';
  let toastTimer = null;
  let originalCanvas = null;
  const history = [];
  let edited = false;
  let sending = false;
  const pointers = new Map();
  let gesture = null;

  root._dirty = () => edited;

  const ctx2d = () => canvas.getContext('2d', { willReadFrequently: false });

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), 2200);
  }

  // ------------------------------------------------------------ View (zoom/pan)
  const stageSize = () => ({ w: stage.clientWidth, h: stage.clientHeight });
  const fitScale = () => {
    const sz = stageSize();
    if (!nat.w || !nat.h) return 1;
    return Math.min((sz.w - 32) / nat.w, (sz.h - 32) / nat.h, 1);
  };
  const minScale = () => Math.min(fitScale(), 1) * 0.3;

  function applyView() {
    const sz = stageSize();
    view.s = clamp(view.s, minScale(), MAX_ZOOM);
    const limX = (nat.w * view.s) / 2 + sz.w / 2 - 48;
    const limY = (nat.h * view.s) / 2 + sz.h / 2 - 48;
    view.x = clamp(view.x, -limX, limX);
    view.y = clamp(view.y, -limY, limY);
    world.style.transform = `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.s})`;
    world.style.setProperty('--iv-inv', String(1 / view.s));
    zoomLabel.textContent = `${Math.round(view.s * 100)}%`;
    root.classList.toggle('is-pixelated', view.s >= 4);
  }

  function setWorldSize(w, h) {
    nat = { w, h };
    world.style.width = `${w}px`;
    world.style.height = `${h}px`;
  }

  function fitView() {
    view = { s: fitScale(), x: 0, y: 0 };
    applyView();
  }

  function zoomAt(factor, px, py) {
    const rect = stage.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const ax = (px ?? cx) - cx;
    const ay = (py ?? cy) - cy;
    const next = clamp(view.s * factor, minScale(), MAX_ZOOM);
    const k = next / view.s;
    view.x = ax - (ax - view.x) * k;
    view.y = ay - (ay - view.y) * k;
    view.s = next;
    applyView();
  }

  function setZoomTo(scale, px, py) {
    zoomAt(scale / view.s, px, py);
  }

  // -------------------------------------------------------------- Loading
  imgEl.addEventListener('load', () => {
    if (usingCanvas) return;
    setWorldSize(imgEl.naturalWidth || 1, imgEl.naturalHeight || 1);
    fitView();
  });
  imgEl.addEventListener('error', () => toast('Could not load this image.'));
  imgEl.src = url;

  (async function loadBlob() {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('fetch failed');
      blob = await res.blob();
      mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/png';
      canEdit = !/svg/.test(mime);
    } catch {
      canEdit = false;
    }
    if (!viewer || viewer !== root) return;
    root.classList.toggle('no-edit', !canEdit);
    $$('[data-act="rotate-left"], [data-act="rotate-right"], [data-act="flip"], [data-act="edit"]').forEach((b) => { b.disabled = !canEdit; }); if (canEdit && mime !== 'image/gif') { const ok = await imgEl.decode().then(() => true).catch(() => imgEl.complete && imgEl.naturalWidth > 0); if (ok && viewer === root) switchToCanvas(false); } })();    function switchToCanvas(announce = true) { if (usingCanvas) return true; if (!imgEl.naturalWidth) return false; try { canvas.width = imgEl.naturalWidth; canvas.height = imgEl.naturalHeight; ctx2d().drawImage(imgEl, 0, 0); canvas.getContext('2d').getImageData(0, 0, 1, 1); } catch { canEdit = false; toast('This image can’t be edited.'); return false; } usingCanvas = true; originalCanvas = cloneCanvas(canvas); imgEl.hidden = true; canvas.hidden = false; if (announce && mime === 'image/gif') toast('Animated GIFs are saved as a still image once edited.'); return true; }    function cloneCanvas(src) { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); return c; }    // -------------------------------------------------------------- History function syncSendUi() { const show = edited && tools.hidden; sendBar.hidden = !show; root.classList.toggle('has-send', show); }    function syncHistoryUi() { undoBtn.disabled = history.length === 0; revertBtn.disabled = !edited; editBtn.classList.toggle('is-dirty', edited); syncSendUi(); }    function pushHistory() { history.push(cloneCanvas(canvas)); if (history.length > HISTORY_MAX) history.shift(); edited = true; syncHistoryUi(); }    function replaceCanvas(src, refit) { const sizeChanged = canvas.width !== src.width \vert{}\vert{} canvas.height !== src.height; canvas.width = src.width; canvas.height = src.height; ctx2d().clearRect(0, 0, canvas.width, canvas.height); ctx2d().drawImage(src, 0, 0); if (sizeChanged) { setWorldSize(canvas.width, canvas.height); if (refit) fitView(); } }    function undo() { if (!history.length) return; discardAdjust(); const prev = history.pop(); replaceCanvas(prev, true); edited = history.length > 0; syncHistoryUi(); if (tab === 'crop') resetCropBox(); }    function revert() { if (!originalCanvas \vert{}\vert{} !edited) return; discardAdjust(); replaceCanvas(originalCanvas, true); history.length = 0; edited = false; syncHistoryUi(); if (tab === 'crop') resetCropBox(); toast('Reverted to the original.'); }    // --------------------------------------------------- Transforms (rotate/flip) function prepareEdit() { if (!canEdit) return false; if (!switchToCanvas()) return false; commitAdjust(); return true; }    function rotate(dir) { if (!prepareEdit()) return; pushHistory(); const src = cloneCanvas(canvas); const out = document.createElement('canvas'); out.width = src.height; out.height = src.width; const c = out.getContext('2d'); c.translate(out.width / 2, out.height / 2); c.rotate((dir * Math.PI) / 2); c.drawImage(src, -src.width / 2, -src.height / 2); replaceCanvas(out, true); if (tab === 'crop') resetCropBox(); }    function flip() { if (!prepareEdit()) return; pushHistory(); const src = cloneCanvas(canvas); const c = ctx2d(); c.save(); c.clearRect(0, 0, canvas.width, canvas.height); c.translate(canvas.width, 0); c.scale(-1, 1); c.drawImage(src, 0, 0); c.restore(); }    // ---------------------------------------------------------------- Adjust const adjActive = () => adj.b !== 100 \vert{}\vert{} adj.c !== 100 \vert{}\vert{} adj.s !== 100;    function previewAdjust() { canvas.style.filter = adjActive() ? `brightness(${adj.b}\%) contrast(${adj.c}\%) saturate(${adj.s}\%)` : ''; }    function resetAdjustUi() { adj = { b: 100, c: 100, s: 100 }; $$
('[data-adj]').forEach((i) => { i.value = '100'; });
    previewAdjust();
  }

  function discardAdjust() {
    if (adjActive()) resetAdjustUi();
  }

  function bakeAdjust(src, a) {
    const out = cloneCanvas(src);
    const c = out.getContext('2d');
    if ('filter' in c) {
      const tmp = document.createElement('canvas');
      tmp.width = src.width;
      tmp.height = src.height;
      const t = tmp.getContext('2d');
      t.filter = `brightness(${a.b}%) contrast(${a.c}%) saturate(${a.s}%)`;
      t.drawImage(src, 0, 0);
      c.clearRect(0, 0, out.width, out.height);
      c.drawImage(tmp, 0, 0);
      return out;
    }
    const data = c.getImageData(0, 0, out.width, out.height);
    const d = data.data;
    const b = a.b / 100;
    const k = a.c / 100;
    const s = a.s / 100;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] * b; let g = d[i + 1] * b; let bl = d[i + 2] * b;
      r = (r - 127.5) * k + 127.5; g = (g - 127.5) * k + 127.5; bl = (bl - 127.5) * k + 127.5;
      const nr = (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * bl;
      const ng = (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * bl;
      const nb = (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * bl;
      d[i] = clamp(nr, 0, 255); d[i + 1] = clamp(ng, 0, 255); d[i + 2] = clamp(nb, 0, 255);
    }
    c.putImageData(data, 0, 0);
    return out;
  }

  function commitAdjust() {
    if (!usingCanvas || !adjActive()) return;
    pushHistory();
    const baked = bakeAdjust(canvas, adj);
    resetAdjustUi();
    replaceCanvas(baked, false);
  }

  // ------------------------------------------------------------------ Crop
  function ratioValue() {
    if (cropRatio === 'free') return 0;
    if (cropRatio === 'orig') return canvas.width / canvas.height;
    return Number(cropRatio) || 0;
  }

  function drawCropBox() {
    if (!crop) return;
    Object.assign(cropEl.style, { left: `${crop.x}px`, top: `${crop.y}px`, width: `${crop.w}px`, height: `${crop.h}px` });
  }

  function resetCropBox() {
    const W = canvas.width;
    const H = canvas.height;
    let w = W * 0.9;
    let h = H * 0.9;
    const r = ratioValue();
    if (r) {
      if (w / h > r) w = h * r; else h = w / r;
    }
    crop = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    drawCropBox();
  }

  function applyCrop() {
    if (!crop || !usingCanvas) return;
    const x = Math.round(crop.x);
    const y = Math.round(crop.y);
    const w = Math.max(1, Math.round(crop.w));
    const h = Math.max(1, Math.round(crop.h));
    if (w >= canvas.width && h >= canvas.height) { toast('Move the crop handles first.'); return; }
