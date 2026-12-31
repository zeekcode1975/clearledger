import { escapeHtml } from '../api.js';
import { PAYSLIP_FIELDS } from './config.js';
import { openModal, toast } from './helpers.js';
import { els } from './state.js';
import { buildImportPlan, mergeImportSelection, parsePayslipText } from './payslip-parser.js';

// ============================================================================
// SCAN / IMPORT A PAYSLIP (opened from the Salary form; loaded on demand)
// Everything runs in the browser: the photo / PDF is read on this device, never uploaded, and dropped after reading.
// The OCR engine (Tesseract.js) and the PDF reader (pdf.js) are downloaded from a CDN the first time they are needed.
// ============================================================================
const TESSERACT_SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const PDFJS_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const MAX_FILE_BYTES = 15 * 1024 * 1024;

const coded = (code, message) => Object.assign(new Error(message), { code });

function describeError(err) {
  switch (err?.code) {
    case 'offline': return "You're offline, and the scanner has to be downloaded the first time you use it.";
    case 'load': return "The scanning engine couldn't be downloaded (offline, or blocked by the network).";
    case 'password': return 'That PDF is password-protected.';
    case 'type': return "That file type isn't supported. Use a photo (JPG, PNG or WebP) or a PDF.";
    case 'size': return 'That file is too large (15 MB maximum).';
    case 'image': return "That image couldn't be opened.";
    default: return "The scan didn't work on this file.";
  }
}

// ---------------------------------------------------------------------------
// Loading the OCR / PDF engines (once, on first use)
// ---------------------------------------------------------------------------
const scriptLoads = new Map();
function loadScript(src) {
  if (scriptLoads.has(src)) return scriptLoads.get(src);
  const p = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve();
    el.onerror = () => {
      el.remove();
      scriptLoads.delete(src);
      reject(coded('load', 'script failed'));
    };
    document.head.appendChild(el);
  });
  scriptLoads.set(src, p);
  return p;
}

async function ensureScript(src, globalName) {
  if (window[globalName]) return window[globalName];
  if (navigator.onLine === false) throw coded('offline', 'offline');
  await loadScript(src);
  if (!window[globalName]) throw coded('load', 'script missing');
  return window[globalName];
}

// ---------------------------------------------------------------------------
// Image -> canvas (upscaled + greyscale so small spreadsheet text reads better)
// ---------------------------------------------------------------------------
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(coded('image', 'decode failed')); };
    img.src = url;
  });
}

function prepareCanvas(source) {
  const w0 = source.naturalWidth || source.width;
  const h0 = source.naturalHeight || source.height;
  let scale = w0 < 1600 ? Math.min(3, 1600 / w0) : 1;
  if (Math.max(w0, h0) * scale > 3200) scale = 3200 / Math.max(w0, h0);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w0 * scale));
  canvas.height = Math.max(1, Math.round(h0 * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const v = Math.max(0, Math.min(255, (g - 128) * 1.25 + 128));
    px[i] = v; px[i + 1] = v; px[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

async function ocrCanvas(canvas, progress, ctrl) {
  const Tesseract = await ensureScript(TESSERACT_SRC, 'Tesseract');
  progress(0.05, 'Preparing the scanner…');
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') progress(0.25 + 0.7 * (m.progress || 0), 'Reading the text…');
    },
  });
  ctrl.worker = worker;
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    return { text: data.text || '', confidence: typeof data.confidence === 'number' ? data.confidence : null };
  } finally {
    ctrl.worker = null;
    Promise.resolve(worker.terminate()).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// PDF: use the embedded text when there is any, otherwise OCR the rendered page
// ---------------------------------------------------------------------------
function pdfItemsToText(items) {
  const rows = [];
  items.forEach((it) => {
    if (!it.str || !it.str.trim()) return;
    const x = it.transform[4];
    const y = it.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) { row = { y, parts: [] }; rows.push(row); }
    row.parts.push({ x, w: it.width || 0, str: it.str.trim() });
  });
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    r.parts.sort((a, b) => a.x - b.x);
    let line = '';
    let lastEnd = null;
    r.parts.forEach((p) => {
      if (lastEnd !== null) {
        const gap = p.x - lastEnd;
        line += gap > 12 ? '   ' : gap > 1.5 ? ' ' : '';
      }
      line += p.str;
      lastEnd = p.x + p.w;
    });
    return line;
  }).join('\n');
}

async function readPdf(file, progress, ctrl) {
  const pdfjs = await ensureScript(PDFJS_SRC, 'pdfjsLib');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  progress(0.1, 'Opening the PDF…');
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw coded('password', 'password');
    throw err;
  }
  let text = '';
  for (let p = 1; p <= Math.min(pdf.numPages, 3); p += 1) {
    const page = await pdf.getPage(p);
    text += `${pdfItemsToText((await page.getTextContent()).items)}\n`;
  }
  if (text.replace(/\s/g, '').length >= 30) return { text, confidence: null };

  // Scanned PDF (no text layer): render the first page and read it like a photo
  progress(0.2, 'Scanned PDF: reading the page image…');
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  const result = await ocrCanvas(prepareCanvas(canvas), progress, ctrl);
  canvas.width = 0;
  return result;
}

async function extractText(file, progress, ctrl) {
  if (file.size > MAX_FILE_BYTES) throw coded('size', 'too large');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (isPdf) return readPdf(file, progress, ctrl);
  if (!/^image\//.test(file.type)) throw coded('type', 'unsupported');
  progress(0.02, 'Opening the image…');
  const canvas = prepareCanvas(await loadImage(file));
  try {
    return await ocrCanvas(canvas, progress, ctrl);
  } finally {
    canvas.width = 0; // drop the pixels
  }
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------
const GROUP_TITLES = { meta: 'Pay period & source', earnings: 'Basic pay + other income', deductions: 'Deductions', bonuses: 'Bonuses' };
const CONFIDENCE = { high: ['High', 'badge-emerald'], check: ['Check', 'badge-amber'], low: ['Low', 'badge-crimson'] };

export function openPayslipImportModal({ label = 'Scan Payslip', current, onApply, onBack }) {
  const ctrl = { cancelled: false, worker: null };
  let scanId = 0; // lets a newer scan (or Cancel) make an older, still-running one discard its result
  openModal(label, '<div id="pi-root"></div>', { wide: true });
  const root = document.getElementById('pi-root');
  const alive = () => root.isConnected && !ctrl.cancelled;

  const stop = () => {
    ctrl.cancelled = true;
    document.removeEventListener('paste', onPaste);
    if (ctrl.worker) Promise.resolve(ctrl.worker.terminate()).catch(() => {});
  };
  const goBack = () => { stop(); onBack(); };

  const privacyNote = '<p class="pi-privacy">Read on this device only. Your photo or PDF is not uploaded or saved. Only the numbers you apply go into your draft. The first scan downloads the reading engine from a CDN, so it needs a connection; typing the form by hand never does.</p>';

  // ----- Step 1: choose a source -----
  function renderInput({ mode = 'scan', notice = '', prefillText = '' } = {}) {
    els.modalTitle.textContent = label;
    root.innerHTML = `
      <div class="pi-tabs" role="tablist">
        <button type="button" class="pi-tab ${mode === 'scan' ? 'active' : ''}" data-pi-tab="scan" role="tab">Photo or PDF</button>
        <button type="button" class="pi-tab ${mode === 'paste' ? 'active' : ''}" data-pi-tab="paste" role="tab">Paste text</button>
      </div>
      ${notice ? `<div class="alert-banner error pi-notice" role="alert">${escapeHtml(notice)}</div>` : ''}
      <div class="pi-pane ${mode === 'scan' ? '' : 'hidden'}" data-pi-pane="scan">
        <button type="button" class="pi-drop" id="pi-drop">
          <strong>Drop a payslip photo or PDF here</strong>
          <span>or click to choose a file. You can also paste a screenshot (Ctrl+V).</span>
        </button>
        <input type="file" id="pi-file" accept="image/*,application/pdf" hidden />
        <div class="pi-actions">
          <button type="button" class="btn btn-outline btn-sm" id="pi-choose">Choose file</button>
          <button type="button" class="btn btn-outline btn-sm" id="pi-camera">Take photo</button>
          <input type="file" id="pi-camera-input" accept="image/*" capture="environment" hidden />
        </div>
        <div class="pi-progress hidden" id="pi-progress" aria-live="polite">
          <div class="pi-progress-bar"><span id="pi-progress-fill"></span></div>
          <div class="pi-progress-text" id="pi-progress-text"></div>
          <button type="button" class="btn btn-ghost btn-sm" id="pi-cancel-scan">Cancel</button>
        </div>
      </div>
      <div class="pi-pane ${mode === 'paste' ? '' : 'hidden'}" data-pi-pane="paste">
        <textarea id="pi-text" rows="11" placeholder="Paste the payslip text here (copied from a spreadsheet, PDF or email)…">${escapeHtml(prefillText)}</textarea>
        <div class="pi-actions"><button type="button" class="btn btn-primary btn-sm" id="pi-parse">Read text</button></div>
      </div>
      ${privacyNote}
      <div class="modal-footer"><button type="button" class="btn btn-outline" id="pi-back">Back to the form</button></div>`;

    root.querySelectorAll('[data-pi-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        root.querySelectorAll('[data-pi-tab]').forEach((t) => t.classList.toggle('active', t === tab));
        root.querySelectorAll('[data-pi-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.piPane !== tab.dataset.piTab));
        root.querySelector('.pi-notice')?.remove();
      });
    });
    root.querySelector('#pi-back').addEventListener('click', goBack);

    const fileInput = root.querySelector('#pi-file');
    const cameraInput = root.querySelector('#pi-camera-input');
    const drop = root.querySelector('#pi-drop');
    root.querySelector('#pi-choose').addEventListener('click', () => fileInput.click());
    root.querySelector('#pi-camera').addEventListener('click', () => cameraInput.click());
    drop.addEventListener('click', () => fileInput.click());
    [fileInput, cameraInput].forEach((input) => input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (f) scanFile(f);
    }));
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) scanFile(f);
    });
    root.querySelector('#pi-parse').addEventListener('click', () => {
      const text = root.querySelector('#pi-text').value;
      if (!text.trim()) { toast('Paste some payslip text first.', 'info', 'Import'); return; }
      renderReview(text, null);
    });
    root.querySelector('#pi-cancel-scan').addEventListener('click', () => {
      scanId += 1; // whatever is still running is now ignored
      if (ctrl.worker) Promise.resolve(ctrl.worker.terminate()).catch(() => {});
      renderInput({ mode: 'scan' });
    });
  }

  function onPaste(e) {
    if (!root.isConnected) { document.removeEventListener('paste', onPaste); return; }
    const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type) || x.type === 'application/pdf');
    if (f && !root.querySelector('[data-pi-pane="scan"]')?.classList.contains('hidden')) {
      e.preventDefault();
      scanFile(f);
    }
  }
  document.addEventListener('paste', onPaste);

  async function scanFile(file) {
    const progressBox = root.querySelector('#pi-progress');
    if (!progressBox) return;
    root.querySelector('.pi-notice')?.remove();
    root.querySelector('#pi-drop').disabled = true;
    root.querySelectorAll('.pi-actions .btn').forEach((b) => { b.disabled = true; });
    progressBox.classList.remove('hidden');
    const mine = (scanId += 1);
    const progress = (fraction, text) => {
      if (!alive() || mine !== scanId) { if (ctrl.worker) Promise.resolve(ctrl.worker.terminate()).catch(() => {}); return; }
      if (typeof fraction === 'number') root.querySelector('#pi-progress-fill').style.width = `${Math.round(Math.min(1, fraction) * 100)}%`;
      if (text) root.querySelector('#pi-progress-text').textContent = text;
    };
    try {
      const { text, confidence } = await extractText(file, progress, ctrl);
      if (!alive() || mine !== scanId) return;
      renderReview(text, confidence);
    } catch (err) {
      if (!alive() || mine !== scanId) return;
      renderInput({ mode: 'scan', notice: `${describeError(err)} You can try a clearer or straighter photo, switch to "Paste text", or just fill the form in by hand.` });
    }
  }

  // ----- Step 2: review -----
  function renderReview(text, ocrConfidence) {
    const parsed = parsePayslipText(text, { ocrConfidence, referenceDate: new Date() });
    const plan = buildImportPlan(parsed, current, PAYSLIP_FIELDS);
    els.modalTitle.textContent = 'Review scanned payslip';

    if (parsed.matched < 3) {
      renderInput({
        mode: 'paste',
        prefillText: text,
        notice: "Couldn't recognise enough payslip lines in that. Check the text below (or paste it again), or just fill the form in by hand.",
      });
      return;
    }

    const rowHtml = (row) => {
      const [confLabel, confClass] = CONFIDENCE[row.confidence] || CONFIDENCE.check;
      let input;
      if (row.type === 'month') input = `<input type="month" data-pi-val value="${escapeHtml(row.value)}" />`;
      else if (row.type === 'period') {
        input = `<select data-pi-val><option value="first" ${row.value === 'first' ? 'selected' : ''}>1st to 15th</option><option value="second" ${row.value === 'second' ? 'selected' : ''}>16th to end</option></select>`;
      } else if (row.type === 'text') input = `<input type="text" data-pi-val value="${escapeHtml(row.value)}" />`;
      else input = `<input type="number" step="any" data-pi-val placeholder="${row.status === 'blank-conflict' ? 'clear' : ''}" value="${row.value === '' ? '' : escapeHtml(row.value)}" />`;
      const currentLine = row.current ? `<span class="pi-current ${row.status === 'new' ? '' : 'is-warn'}">${row.status === 'new' ? '' : 'Your form has: '}${escapeHtml(row.current)}</span>` : '<span class="pi-current">Empty in your form</span>';
      return `<div class="pi-row is-${row.confidence} ${row.status}" data-row-id="${escapeHtml(row.id)}">
        <label class="pi-check"><input type="checkbox" data-pi-check ${row.checked ? 'checked' : ''} /><span>${escapeHtml(row.label)}</span></label>
        <div class="pi-info">${currentLine}${row.note ? `<span class="pi-note">${escapeHtml(row.note)}</span>` : ''}</div>
        ${input}
        <span class="badge ${confClass}" title="How sure the scan is about this value">${confLabel}</span>
      </div>`;
    };

    const section = (key, rows) => (rows.length ? `<div class="pi-group"><div class="pi-group-title">${GROUP_TITLES[key]}</div>${rows.map(rowHtml).join('')}</div>` : '');
    const metaRows = plan.rows.filter((r) => !r.group);
    const rowsOf = (g) => plan.rows.filter((r) => r.group === g);

    let verifyHtml;
    if (plan.verified === true) verifyHtml = '<div class="pi-verify is-ok">✓ The amounts add up to the totals printed on the payslip.</div>';
    else if (plan.verified === false) verifyHtml = '<div class="pi-verify is-warn">The amounts do not add up to the payslip totals. Check the highlighted values before applying.</div>';
    else verifyHtml = '<div class="pi-verify">No printed totals were found to double-check against, so please review the values.</div>';

    const skipped = [];
    if (plan.blankCount) skipped.push(`${plan.blankCount} blank (“-”) line${plan.blankCount === 1 ? '' : 's'} were ignored`);
    if (plan.sameCount) skipped.push(`${plan.sameCount} already match your form`);

    root.innerHTML = `
      ${verifyHtml}
      ${plan.warnings.map((w) => `<div class="pi-verify is-warn">${escapeHtml(w)}</div>`).join('')}
      ${ocrConfidence !== null && ocrConfidence < 65 ? '<div class="pi-verify is-warn">The photo was hard to read, so every value is marked for a closer look. A clearer, straighter photo scans better.</div>' : ''}
      <p class="pi-intro">Tick what to fill in. Nothing is changed until you press <strong>Apply to form</strong>, and you can still edit every field before saving. Fields where your form already has a different value, or where the scan is unsure, start unticked.</p>
      ${plan.rows.length ? `<div class="pi-rows">${section('meta', metaRows)}${section('earnings', rowsOf('earnings'))}${section('deductions', rowsOf('deductions'))}${section('bonuses', rowsOf('bonuses'))}</div>` : '<div class="empty-state"><strong>Nothing new to fill in</strong>Everything on the payslip is blank or already in your form.</div>'}
      ${skipped.length ? `<p class="pi-skipped">${escapeHtml(skipped.join(' · '))}.</p>` : ''}
      <details class="pi-raw">
        <summary>Recognised text (fix a misread number here and read it again)</summary>
        <textarea id="pi-raw" rows="9">${escapeHtml(text)}</textarea>
        <button type="button" class="btn btn-outline btn-sm" id="pi-reparse">Read again</button>
      </details>
      ${privacyNote}
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost btn-clear-left" id="pi-restart">Scan another</button>
        <button type="button" class="btn btn-outline" id="pi-review-back">Back to the form</button>
        <button type="button" class="btn btn-primary" id="pi-apply">Apply to form</button>
      </div>`;

    const applyBtn = root.querySelector('#pi-apply');
    const refreshCount = () => {
      const n = root.querySelectorAll('[data-pi-check]:checked').length;
      applyBtn.textContent = n ? `Apply ${n} field${n === 1 ? '' : 's'} to form` : 'Apply to form';
    };
    root.querySelectorAll('[data-pi-check]').forEach((cb) => cb.addEventListener('change', refreshCount));
    root.querySelectorAll('[data-pi-val]').forEach((el) => el.addEventListener('input', () => {
      const cb = el.closest('.pi-row')?.querySelector('[data-pi-check]');
      if (cb && !cb.checked) { cb.checked = true; refreshCount(); }
    }));
    refreshCount();

    root.querySelector('#pi-reparse').addEventListener('click', () => renderReview(root.querySelector('#pi-raw').value, null));
    root.querySelector('#pi-restart').addEventListener('click', () => renderInput({ mode: 'scan' }));
    root.querySelector('#pi-review-back').addEventListener('click', goBack);
    applyBtn.addEventListener('click', () => {
      const selection = {};
      root.querySelectorAll('[data-row-id]').forEach((rowEl) => {
        selection[rowEl.dataset.rowId] = {
          checked: rowEl.querySelector('[data-pi-check]').checked,
          value: rowEl.querySelector('[data-pi-val]').value,
        };
      });
      const result = mergeImportSelection(plan, selection, current);
      if (!result.appliedCount) { toast('Nothing is ticked, so nothing was applied.', 'info', 'Import'); return; }
      stop();
      onApply(result.merged, { marks: result.marks, summary: result.summary, appliedCount: result.appliedCount });
    });
  }

  renderInput({ mode: 'scan' });
}
