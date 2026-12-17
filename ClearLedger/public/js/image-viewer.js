// ============================================================================
// ClearLedger — Chat Image Viewer
// Fullscreen lightbox for images in Ledger Chat with:
//   • Zoom in / out (buttons, mouse wheel, pinch, + / - keys), fit, 100%
//   • Pan (drag), double-click to zoom
//   • Rotate left / right, flip
//   • Edit tools: Adjust (brightness / contrast / saturation), Crop (free or
//     fixed aspect ratio), Draw (pen, highlighter, rectangle, arrow)
//   • Undo (Ctrl/Cmd+Z), Revert to original
//   • Download (original, or the edited copy as PNG / JPG / WebP)
//   • Copy image to clipboard
// Edits never touch the original message; they only affect what you save.
// Styles live in /css/image-viewer.css.
// ============================================================================
import { escapeHtml } from './api.js';
import { confirmDialog } from './dialog.js';
import { setBusy } from './busy.js';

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
  highlighter: '<path d="M9 11l-6 6v3h9l3-3" /><path d="M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4" />',
  rect: '<rect x="4" y="5" width="16" height="14" rx="1.5" />',
  arrow: '<path d="M5 19L19 5M9 5h10v10" />',
  undo: '<path d="M3 7v6h6" /><path d="M21 17a9 9 0 00-15-6.7L3 13" />',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" />',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />',
  send: '<path d="M21 3L10 14" /><path d="M21 3l-7 18-4-8-8-4z" />',
  close: '<path d="M6 6l12 12M18 6L6 18" />',
  check: '<polyline points="20 6 9 17 4 12" />',
};

const svg = (name) => `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const MAX_ZOOM = 12;
const MIN_CROP = 24;
const HISTORY_MAX = 25;
const COLORS = ['#34f58b', '#a7f3d0', '#eafff4', '#8fa398', '#f6a3a3', '#050706'];
const COLOR_NAMES = ['Emerald', 'Mint', 'Frost', 'Sage', 'Rose', 'Obsidian'];

let viewer = null;
let teardown = null;

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

export function closeImageViewer(force = false) {
  if (!viewer) return true;
  if (!force && viewer._dirty && viewer._dirty()) {
    // Defer to the in-app dialog. Callers that must close immediately pass force=true.
    const pending = viewer;
    confirmDialog({
      title: 'Discard your edits?',
      message: 'Your changes to this image will be lost.',
      confirmText: 'Discard',
      cancelText: 'Keep editing',
      danger: true,
    }).then((ok) => {
      if (ok && viewer === pending) closeImageViewer(true);
    });
    return false;
  }
  if (teardown) teardown();
  teardown = null;
  viewer.remove();
  viewer = null;
  return true;
}

export function openImageViewer(url, name, opener, opts = {}) {
  closeImageViewer(true);
  const title = name || 'Image';
  const safeTitle = escapeHtml(title);
  const baseName = title.replace(/\.[a-z0-9]{2,5}$/i, '') || 'image';
  // Re-editing an already edited image must not stack "-edited-edited" onto the name.
  const editedBase = baseName.replace(/(-edited)+$/i, '') || 'image';

  const root = document.createElement('div');
  root.className = 'chat-viewer iv';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', `Image preview: ${title}`);
  root.innerHTML = `
    <div class="chat-viewer-bar iv-bar">
      <div class="iv-title-wrap">
        <span class="iv-kicker"><i class="iv-kicker-dot" aria-hidden="true"></i><span class="iv-kicker-text">Image preview</span></span>
        <span class="chat-viewer-title">${safeTitle}</span>
      </div>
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
          <button type="button" class="chat-viewer-btn" data-act="download" title="Download image" aria-label="Download image">${svg('download')}</button>
          <button type="button" class="chat-viewer-btn iv-send-btn" data-act="send" title="Send edited image" aria-label="Send edited image" hidden>${svg('send')}<span>Send</span></button>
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
      <div class="iv-toast" role="status" aria-live="polite"></div>
    </div>
    <div class="iv-tools" hidden>
      <div class="iv-tools-inner">
        <div class="iv-tools-head">
          <div class="iv-tabs" role="tablist" aria-label="Edit tools">
            <button type="button" class="iv-tab" role="tab" id="iv-tab-adjust" data-tab="adjust" aria-selected="false" aria-controls="iv-panel-adjust">${svg('sliders')}<span>Adjust</span></button>
            <button type="button" class="iv-tab" role="tab" id="iv-tab-crop" data-tab="crop" aria-selected="false" aria-controls="iv-panel-crop">${svg('crop')}<span>Crop</span></button>
            <button type="button" class="iv-tab" role="tab" id="iv-tab-draw" data-tab="draw" aria-selected="false" aria-controls="iv-panel-draw">${svg('pen')}<span>Draw</span></button>
          </div>
          <div class="iv-tools-end">
            <button type="button" class="iv-pill" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>${svg('undo')}<span>Undo</span></button>
            <button type="button" class="iv-pill" data-act="revert" title="Revert to original" disabled>Revert</button>
            <button type="button" class="iv-pill iv-pill-primary" data-act="edit-done">Done</button>
          </div>
        </div>
        <div class="iv-panels">
          <div class="iv-panel" id="iv-panel-adjust" role="tabpanel" aria-labelledby="iv-tab-adjust" data-panel="adjust" hidden>
            <div class="iv-fields">
              <label class="iv-field iv-field-slider">
                <span class="iv-field-top"><span class="iv-field-name">Brightness</span><output class="iv-field-val" data-adj-out="b">100%</output></span>
                <input type="range" min="40" max="180" value="100" data-adj="b" aria-label="Brightness" />
              </label>
              <label class="iv-field iv-field-slider">
                <span class="iv-field-top"><span class="iv-field-name">Contrast</span><output class="iv-field-val" data-adj-out="c">100%</output></span>
                <input type="range" min="40" max="180" value="100" data-adj="c" aria-label="Contrast" />
              </label>
              <label class="iv-field iv-field-slider">
                <span class="iv-field-top"><span class="iv-field-name">Saturation</span><output class="iv-field-val" data-adj-out="s">100%</output></span>
                <input type="range" min="0" max="200" value="100" data-adj="s" aria-label="Saturation" />
              </label>
            </div>
            <div class="iv-panel-actions">
              <button type="button" class="iv-pill" data-act="adjust-reset">Reset</button>
              <button type="button" class="iv-pill iv-pill-primary" data-act="adjust-apply">${svg('check')}<span>Apply</span></button>
            </div>
          </div>
          <div class="iv-panel" id="iv-panel-crop" role="tabpanel" aria-labelledby="iv-tab-crop" data-panel="crop" hidden>
            <label class="iv-field iv-field-inline"><span class="iv-field-name">Aspect ratio</span>
              <select data-crop-ratio aria-label="Crop ratio">
                <option value="free">Free</option><option value="1">1:1</option><option value="1.3333">4:3</option>
                <option value="1.5">3:2</option><option value="1.7778">16:9</option><option value="0.75">3:4</option><option value="orig">Original</option>
              </select>
            </label>
            <span class="iv-field-note">Drag the frame or its handles to set the crop.</span>
            <div class="iv-panel-actions">
              <button type="button" class="iv-pill" data-act="crop-reset">Reset box</button>
              <button type="button" class="iv-pill iv-pill-primary" data-act="crop-apply">${svg('check')}<span>Apply crop</span></button>
            </div>
          </div>
          <div class="iv-panel" id="iv-panel-draw" role="tabpanel" aria-labelledby="iv-tab-draw" data-panel="draw" hidden>
            <div class="iv-draw-tools">
              <div class="iv-seg" role="group" aria-label="Drawing tool">
                <button type="button" class="iv-seg-btn" data-draw="pen" title="Pen" aria-label="Pen">${svg('pen')}</button>
                <button type="button" class="iv-seg-btn" data-draw="highlighter" title="Highlighter" aria-label="Highlighter">${svg('highlighter')}</button>
                <button type="button" class="iv-seg-btn" data-draw="rect" title="Rectangle" aria-label="Rectangle">${svg('rect')}</button>
                <button type="button" class="iv-seg-btn" data-draw="arrow" title="Arrow" aria-label="Arrow">${svg('arrow')}</button>
              </div>
              <div class="iv-swatches" role="group" aria-label="Colour">
                ${COLORS.map((c, i) => `<button type="button" class="iv-swatch${i === 0 ? ' is-on' : ''}" data-color="${c}" style="--sw:${c}" title="${COLOR_NAMES[i]}" aria-label="${COLOR_NAMES[i]}"></button>`).join('')}
                <input type="color" value="${COLORS[0]}" data-color-input aria-label="Custom colour" title="Custom colour" />
              </div>
              <label class="iv-field iv-field-inline iv-field-size"><span class="iv-field-name">Size</span><input type="range" min="1" max="30" value="6" data-draw-size aria-label="Brush size" /><output class="iv-field-val" data-draw-out>6 px</output></label>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => Array.from(root.querySelectorAll(sel));
  const stage = $('.iv-stage');
  const world = $('.iv-world');
  const imgEl = $('.iv-img');
  const canvas = $('.iv-canvas');
  const cropEl = $('.iv-crop');
  const tools = $('.iv-tools');
  const zoomLabel = $('.iv-zoom-label');
  const undoBtn = $('[data-act="undo"]');
  const revertBtn = $('[data-act="revert"]');
  const editBtn = $('.iv-edit-btn');
  const sendBtn = $('.iv-send-btn');
  const toastEl = $('.iv-toast');
  const kickerEl = $('.iv-kicker-text');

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

  root._dirty = () => edited || adjActive();

  function syncSendUi() {
    if (!sendBtn) return;
    sendBtn.hidden = !(edited || adjActive());
    sendBtn.disabled = sending;
  }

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
    $$('[data-act="rotate-left"], [data-act="rotate-right"], [data-act="flip"], [data-act="edit"]').forEach((b) => { b.disabled = !canEdit; });
    // Static images switch to a canvas straight away (invisible change); animated GIFs stay an <img> until edited.
    if (canEdit && mime !== 'image/gif') {
      const ok = await imgEl.decode().then(() => true).catch(() => imgEl.complete && imgEl.naturalWidth > 0);
      if (ok && viewer === root) switchToCanvas(false);
    }
    // Opened from the hover edit button: go straight into edit mode.
    if (opts.startInEdit && canEdit && viewer === root) openEditor();
  })();

  function switchToCanvas(announce = true) {
    if (usingCanvas) return true;
    if (!imgEl.naturalWidth) return false;
    try {
      canvas.width = imgEl.naturalWidth;
      canvas.height = imgEl.naturalHeight;
      ctx2d().drawImage(imgEl, 0, 0);
      canvas.getContext('2d').getImageData(0, 0, 1, 1); // throws if the canvas is tainted
    } catch {
      canEdit = false;
      toast('This image can’t be edited.');
      return false;
    }
    usingCanvas = true;
    originalCanvas = cloneCanvas(canvas);
    imgEl.hidden = true;
    canvas.hidden = false;
    if (announce && mime === 'image/gif') toast('Animated GIFs are saved as a still image once edited.');
    return true;
  }

  function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  // -------------------------------------------------------------- History
  function syncHistoryUi() {
    undoBtn.disabled = history.length === 0;
    revertBtn.disabled = !edited;
    editBtn.classList.toggle('is-dirty', edited);
    syncSendUi();
  }

  function pushHistory() {
    history.push(cloneCanvas(canvas));
    if (history.length > HISTORY_MAX) history.shift();
    edited = true;
    syncHistoryUi();
  }

  function replaceCanvas(src, refit) {
    const sizeChanged = canvas.width !== src.width || canvas.height !== src.height;
    canvas.width = src.width;
    canvas.height = src.height;
    ctx2d().clearRect(0, 0, canvas.width, canvas.height);
    ctx2d().drawImage(src, 0, 0);
    if (sizeChanged) {
      setWorldSize(canvas.width, canvas.height);
      if (refit) fitView();
    }
  }

  function undo() {
    if (!history.length) return;
    discardAdjust();
    const prev = history.pop();
    replaceCanvas(prev, true);
    edited = history.length > 0;
    syncHistoryUi();
    if (tab === 'crop') resetCropBox();
  }

  function revert() {
    if (!originalCanvas || (!edited && !adjActive())) return;
    discardAdjust();
    replaceCanvas(originalCanvas, true);
    history.length = 0;
    edited = false;
    syncHistoryUi();
    if (tab === 'crop') resetCropBox();
    toast('Reverted to the original.');
  }

  // --------------------------------------------------- Transforms (rotate/flip)
  function prepareEdit() {
    if (!canEdit) return false;
    if (!switchToCanvas()) return false;
    commitAdjust();
    return true;
  }

  function rotate(dir) {
    if (!prepareEdit()) return;
    pushHistory();
    const src = cloneCanvas(canvas);
    const out = document.createElement('canvas');
    out.width = src.height;
    out.height = src.width;
    const c = out.getContext('2d');
    c.translate(out.width / 2, out.height / 2);
    c.rotate((dir * Math.PI) / 2);
    c.drawImage(src, -src.width / 2, -src.height / 2);
    replaceCanvas(out, true);
    if (tab === 'crop') resetCropBox();
  }

  function flip() {
    if (!prepareEdit()) return;
    pushHistory();
    const src = cloneCanvas(canvas);
    const c = ctx2d();
    c.save();
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.translate(canvas.width, 0);
    c.scale(-1, 1);
    c.drawImage(src, 0, 0);
    c.restore();
  }

  // ---------------------------------------------------------------- Adjust
  const adjActive = () => adj.b !== 100 || adj.c !== 100 || adj.s !== 100;

  function syncRangeFills() {
    $$('input[type="range"]').forEach((input) => {
      const min = Number(input.min) || 0;
      const max = Number(input.max) || 100;
      const val = Number(input.value) || 0;
      const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      input.style.setProperty('--p', `${clamp(pct, 0, 100)}%`);
    });
  }

  function syncAdjustUi() {
    $$('[data-adj-out]').forEach((out) => { out.textContent = `${adj[out.dataset.adjOut]}%`; });
    syncRangeFills();
  }

  function previewAdjust() {
    canvas.style.filter = adjActive() ? `brightness(${adj.b}%) contrast(${adj.c}%) saturate(${adj.s}%)` : '';
    syncAdjustUi();
    syncSendUi();
  }

  function resetAdjustUi() {
    adj = { b: 100, c: 100, s: 100 };
    $$('[data-adj]').forEach((i) => { i.value = '100'; });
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
    // Fallback for browsers without canvas filters (older Safari).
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
    pushHistory();
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
    replaceCanvas(out, true);
    resetCropBox();
    toast('Cropped.');
  }

  function startCropDrag(e, handle) {
    e.preventDefault();
    e.stopPropagation();
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    gesture = { type: 'crop', handle, sx: e.clientX, sy: e.clientY, start: { ...crop }, scale, id: e.pointerId };
    cropEl.setPointerCapture(e.pointerId);
  }

  function moveCropDrag(e) {
    const g = gesture;
    const W = canvas.width;
    const H = canvas.height;
    const dx = (e.clientX - g.sx) * g.scale;
    const dy = (e.clientY - g.sy) * g.scale;
    const s = g.start;
    const hd = g.handle;
    if (hd === 'move') {
      crop = { ...s, x: clamp(s.x + dx, 0, W - s.w), y: clamp(s.y + dy, 0, H - s.h) };
      drawCropBox();
      return;
    }
    let L = s.x; let T = s.y; let R = s.x + s.w; let B = s.y + s.h;
    if (hd.includes('w')) L = clamp(s.x + dx, 0, R - MIN_CROP);
    if (hd.includes('e')) R = clamp(s.x + s.w + dx, L + MIN_CROP, W);
    if (hd.includes('n')) T = clamp(s.y + dy, 0, B - MIN_CROP);
    if (hd.includes('s')) B = clamp(s.y + s.h + dy, T + MIN_CROP, H);
    const r = ratioValue();
    if (r) {
      const hasX = /[we]/.test(hd);
      let w = R - L;
      let h = B - T;
      if (hasX) h = w / r; else w = h * r;
      // Anchor the side opposite the dragged handle (centre for pure edge handles).
      let nx = hd.includes('w') ? R - w : L;
      let ny = hd.includes('n') ? B - h : T;
      if (hd === 'e' || hd === 'w') ny = s.y + (s.h - h) / 2;
      if (hd === 'n' || hd === 's') nx = s.x + (s.w - w) / 2;
      if (nx < 0 || ny < 0 || nx + w > W || ny + h > H || w < MIN_CROP || h < MIN_CROP) return;
      crop = { x: nx, y: ny, w, h };
    } else {
      crop = { x: L, y: T, w: R - L, h: B - T };
    }
    drawCropBox();
  }

  cropEl.addEventListener('pointerdown', (e) => {
    if (tab !== 'crop' || (e.button !== undefined && e.button > 0)) return;
    const h = e.target.closest('.iv-h');
    startCropDrag(e, h ? h.dataset.h : 'move');
  });

  // ------------------------------------------------------------------ Draw
  let stroke = null;

  function canvasPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  const brushPx = () => brush * Math.max(1, Math.max(canvas.width, canvas.height) / 800);

  function paintStroke(c, st) {
    const pts = st.points;
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = color;
    c.fillStyle = color;
    const lw = brushPx();
    if (st.tool === 'pen') {
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 1) c.lineTo(pts[0].x + 0.01, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
    } else if (st.tool === 'highlighter') {
      c.globalAlpha = 0.4;
      c.lineCap = 'butt';
      c.lineWidth = lw * 3;
      c.beginPath();
      c.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
    } else {
      const a = pts[0];
      const b = pts[pts.length - 1];
      c.lineWidth = lw;
      if (st.tool === 'rect') {
        c.lineJoin = 'miter';
        c.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      } else {
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const head = Math.max(lw * 4, 14);
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
        c.beginPath();
        c.moveTo(b.x, b.y);
        c.lineTo(b.x - head * Math.cos(ang - Math.PI / 6), b.y - head * Math.sin(ang - Math.PI / 6));
        c.lineTo(b.x - head * Math.cos(ang + Math.PI / 6), b.y - head * Math.sin(ang + Math.PI / 6));
        c.closePath();
        c.fill();
      }
    }
    c.restore();
  }

  function startStroke(e) {
    commitAdjust();
    pushHistory();
    const p = canvasPoint(e);
    stroke = { tool: drawTool, points: [p], snap: drawTool === 'pen' ? null : cloneCanvas(canvas), id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    paintStroke(ctx2d(), stroke);
  }

  function moveStroke(e) {
    const p = canvasPoint(e);
    const c = ctx2d();
    if (stroke.tool === 'pen') {
      const last = stroke.points[stroke.points.length - 1];
      stroke.points.push(p);
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = color;
      c.lineWidth = brushPx();
      c.beginPath();
      c.moveTo(last.x, last.y);
      c.lineTo(p.x, p.y);
      c.stroke();
      c.restore();
      return;
    }
    if (stroke.tool === 'highlighter') stroke.points.push(p);
    else stroke.points[1] = p;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(stroke.snap, 0, 0);
    paintStroke(c, stroke);
  }

  // ------------------------------------------------- Stage pointer / wheel
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    if (e.target.closest('.iv-crop')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      // A second finger turns any stroke / pan into a pinch.
      if (stroke) { undoLastStrokeSilently(); }
      const [a, b] = Array.from(pointers.values());
      gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s };
      return;
    }
    if (tab === 'draw' && usingCanvas && e.target === canvas) {
      startStroke(e);
      gesture = { type: 'draw' };
      return;
    }
    gesture = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, onEmpty: e.target === stage };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('is-panning');
  });

  function undoLastStrokeSilently() {
    stroke = null;
    const prev = history.pop();
    if (prev) replaceCanvas(prev, false);
    edited = history.length > 0;
    syncHistoryUi();
  }

  stage.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesture) return;
    if (gesture.type === 'crop') { moveCropDrag(e); return; }
    if (gesture.type === 'draw' && stroke) { moveStroke(e); return; }
    if (gesture.type === 'pinch' && pointers.size >= 2) {
      const [a, b] = Array.from(pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      setZoomTo(gesture.s * (dist / gesture.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (gesture.type === 'pan') {
      const dx = e.clientX - gesture.sx;
      const dy = e.clientY - gesture.sy;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      gesture.moved = true;
      view.x = gesture.vx + dx;
      view.y = gesture.vy + dy;
      applyView();
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    const g = gesture;
    if (!g) return;
    if (g.type === 'crop') { gesture = null; return; }
    if (g.type === 'draw') { stroke = null; gesture = null; return; }
    if (g.type === 'pinch') { if (pointers.size < 2) gesture = null; return; }
    stage.classList.remove('is-panning');
    gesture = null;
    // A plain click on the empty backdrop closes the preview (when nothing is being edited).
    if (g.type === 'pan' && !g.moved && g.onEmpty && !tab) requestClose();
  }
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
    zoomAt(factor, e.clientX, e.clientY);
  }, { passive: false });

  stage.addEventListener('dblclick', (e) => {
    if (tab === 'draw' || tab === 'crop') return;
    if (view.s > fitScale() * 1.05) fitView();
    else setZoomTo(Math.max(1, fitScale() * 2.5), e.clientX, e.clientY);
  });

  // ------------------------------------------------------------ Tabs / panels
  function setTab(next) {
    if (tab === 'adjust' && next !== 'adjust') commitAdjust();
    tab = next;
    root.classList.toggle('is-editing', !!next);
    if (kickerEl) kickerEl.textContent = next ? 'Editing image' : 'Image preview';
    $$('.iv-tab').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.tab === next)); b.classList.toggle('is-on', b.dataset.tab === next); });
    $$('.iv-panel').forEach((p) => { p.hidden = p.dataset.panel !== next; });
    root.dataset.tool = next || '';
    cropEl.hidden = next !== 'crop' || !usingCanvas;
    if (next === 'crop') resetCropBox();
    requestAnimationFrame(() => { if (!gesture) applyView(); });
  }

  function openEditor() {
    if (!prepareEdit()) return;
    tools.hidden = false;
    editBtn.setAttribute('aria-pressed', 'true');
    root.classList.add('has-tools');
    setTab(tab || 'adjust');
    $$('.iv-seg-btn').forEach((b) => b.classList.toggle('is-on', b.dataset.draw === drawTool));
    fitView();
  }

  function closeEditor() {
    commitAdjust();
    tools.hidden = true;
    editBtn.setAttribute('aria-pressed', 'false');
    root.classList.remove('has-tools');
    setTab(null);
    syncSendUi();
    requestAnimationFrame(fitView);
    if (edited) toast('Edits ready — click Send or the download button.');
  }

  // -------------------------------------------------------------- Save / copy
  const extFor = (type) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'png');

  function canvasBlob(type, quality) {
    return new Promise((resolve) => {
      let src = canvas;
      if (type === 'image/jpeg') {
        src = document.createElement('canvas');
        src.width = canvas.width;
        src.height = canvas.height;
        const c = src.getContext('2d');
        c.fillStyle = '#fff';
        c.fillRect(0, 0, src.width, src.height);
        c.drawImage(canvas, 0, 0);
      }
      src.toBlob((b) => resolve(b), type, quality);
    });
  }

  function saveBlob(b, filename) {
    const href = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 4000);
  }

  async function download() {
    commitAdjust();
    if (!edited && blob) {
      const hasExt = /\.[a-z0-9]{2,5}$/i.test(title);
      saveBlob(blob, hasExt ? title : `${baseName}.${extFor(mime)}`);
      toast('Image saved.');
      return;
    }
    if (!edited || !usingCanvas) {
      // Fallback: the file could not be read into memory, so let the browser fetch it.
      const a = document.createElement('a');
      a.href = url; a.download = title; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      return;
    }
    let type = mime;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) type = 'image/png';
    const out = await canvasBlob(type, 0.92);
    if (!out) { toast('Could not save the edited image.'); return; }
    saveBlob(out, `${editedBase}-edited.${extFor(type)}`);
    toast('Edited image saved.');
  }

  async function copyImage() {
    try {
      commitAdjust();
      let png;
      if (usingCanvas) png = await canvasBlob('image/png');
      else if (blob) png = blob.type === 'image/png' ? blob : null;
      if (!png) throw new Error('unsupported');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      toast('Image copied.');
    } catch {
      toast('Copy isn’t available for this image in your browser.');
    }
  }

  // While an edited image is sending, everything is locked except the X button.
  function lockForSend(on) {
    root.classList.toggle('is-sending', on);
    $$('.iv-stage, .iv-tools, .iv-actions .iv-group').forEach((el) => { el.inert = on; });
    if (on) root.querySelector('.chat-viewer-close')?.focus({ preventScroll: true });
  }

  async function sendEdited() {
    if (sending) return;
    commitAdjust();
    if (!edited || !usingCanvas) {
      toast('Make an edit first before sending.');
      return;
    }
    sending = true;
    syncSendUi();
    lockForSend(true);
    const restoreSend = setBusy(sendBtn, 'Sending...');
    try {
      let type = mime;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) type = 'image/png';
      const out = await canvasBlob(type, 0.92);
      if (!out) throw new Error('Could not export the edited image.');
      const fileObj = new File([out], `${editedBase}-edited.${extFor(type)}`, { type });
      if (typeof opts.onSend === 'function') {
        await opts.onSend(fileObj);
        // The person may have pressed X while it sent; never close a different viewer.
        if (viewer === root) {
          closeImageViewer(true);
          if (opener && opener.isConnected) opener.focus({ preventScroll: true });
        }
        return;
      }
      throw new Error('Could not send edited image to chat.');
    } catch (err) {
      sending = false;
      restoreSend();
      lockForSend(false);
      syncSendUi();
      toast(err?.message || 'Could not send edited image.');
    }
  }

  // ------------------------------------------------------------------ Events
  function requestClose() {
    if (sending) {
      closeImageViewer(true);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      return;
    }
    if (viewer && viewer._dirty && viewer._dirty()) {
      confirmDialog({
        title: 'Discard your edits?',
        message: 'Your changes to this image will be lost.',
        confirmText: 'Discard',
        cancelText: 'Keep editing',
        danger: true,
      }).then((ok) => {
        if (!ok) return;
        closeImageViewer(true);
        if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      });
      return;
    }
    closeImageViewer(true);
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }

  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) {
      switch (act.dataset.act) {
        case 'close': requestClose(); break;
        case 'zoom-in': zoomAt(1.25); break;
        case 'zoom-out': zoomAt(1 / 1.25); break;
        case 'zoom-fit': case 'fit': fitView(); break;
        case 'zoom-actual': setZoomTo(1); break;
        case 'rotate-left': rotate(-1); break;
        case 'rotate-right': rotate(1); break;
        case 'flip': flip(); break;
        case 'edit': if (tools.hidden) openEditor(); else closeEditor(); break;
        case 'edit-done': closeEditor(); break;
        case 'copy': copyImage(); break;
        case 'download': download(); break;
        case 'send': sendEdited(); break;
        case 'undo': undo(); break;
        case 'revert': revert(); break;
        case 'adjust-reset': resetAdjustUi(); break;
        case 'adjust-apply': commitAdjust(); toast('Applied.'); break;
        case 'crop-reset': resetCropBox(); break;
        case 'crop-apply': applyCrop(); break;
        default: break;
      }
      return;
    }
    const tabBtn = e.target.closest('.iv-tab');
    if (tabBtn) { setTab(tabBtn.dataset.tab); return; }
    const drawBtn = e.target.closest('[data-draw]');
    if (drawBtn) {
      drawTool = drawBtn.dataset.draw;
      $$('.iv-seg-btn').forEach((b) => b.classList.toggle('is-on', b === drawBtn));
      return;
    }
    const sw = e.target.closest('[data-color]');
    if (sw) {
      color = sw.dataset.color;
      $$('.iv-swatch').forEach((b) => b.classList.toggle('is-on', b === sw));
      const colorInput = $('[data-color-input]');
      if (colorInput) colorInput.value = color;
    }
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-adj]')) {
      adj[t.dataset.adj] = Number(t.value);
      if (usingCanvas) previewAdjust();
      else syncAdjustUi();
    } else if (t.matches('[data-color-input]')) {
      color = t.value;
      $$('.iv-swatch').forEach((b) => b.classList.remove('is-on'));
    } else if (t.matches('[data-draw-size]')) {
      brush = Number(t.value);
      const out = $('[data-draw-out]');
      if (out) out.textContent = `${brush} px`;
      syncRangeFills();
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-crop-ratio]')) {
      cropRatio = e.target.value;
      resetCropBox();
    }
  });

  const onKey = (e) => {
    if (!viewer || viewer !== root) return;
    // Let the in-app confirmation dialog own keyboard input while it is open.
    if (e.target instanceof Element && e.target.closest('.cl-confirm')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      requestClose();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(root.querySelectorAll('button:not([disabled]), a[href], input, select')).filter((n) => n.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (sending) { e.preventDefault(); return; }
    const typing = e.target instanceof Element && e.target.closest('input[type="text"], textarea, select');
    if (typing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(1.25); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAt(1 / 1.25); }
    else if (e.key === '0') { e.preventDefault(); fitView(); }
    else if (e.key === '1') { e.preventDefault(); setZoomTo(1); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rotate(e.shiftKey ? -1 : 1); }
  };

  const onResize = () => applyView();
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);

  teardown = () => {
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    clearTimeout(toastTimer);
    if (objUrl) URL.revokeObjectURL(objUrl);
  };

  syncAdjustUi();
  const initialDrawOut = $('[data-draw-out]');
  if (initialDrawOut) initialDrawOut.textContent = `${brush} px`;
  syncRangeFills();

  viewer = root;
  document.body.appendChild(root);
  root.querySelector('.chat-viewer-close')?.focus({ preventScroll: true });
}
