// ============================================================================
// ClearLedger — Floating Calculator
// Built to behave exactly like the Quick Chat launcher: same size, white line
// icon, pointer-event dragging, corner snapping, and the same morph animation
// (the round button grows into the panel and shrinks back). If Quick Chat sits
// in the same corner, the calculator stacks directly above it.
// The open calculator can be dragged anywhere (top bar), resized with the corner grip
// (everything scales together, up to the Windows 11 calculator size) and keeps a
// history of calculations like the Windows 11 calculator.
// Styles live in /css/calculator.css.
// ============================================================================
(function initCalculator() {
  if (document.getElementById('calc-fab')) return;
  if (!document.body) { setTimeout(initCalculator, 50); return; }

  const CORNER_KEY = 'cl_calc_corner';
  const QC_CORNER_KEY = 'cl_quickchat_corner';
  const FAB = 54;
  const MARGIN = 20;
  const GAP = 12;
  const EDGE = 16;
  const DRAG_THRESHOLD = 6;
  const SNAP_MS = 260;
  const SCALE_KEY = 'cl_calc_scale';
  const HISTORY_KEY = 'cl_calc_history';
  const MIN_SCALE = 0.75;
  const MAX_SCALE = 1.2;     // 1.2 x 320 px = 384 px wide: the size of the Windows 11 calculator
  const HISTORY_MAX = 100;

  // Same icon attributes as Quick Chat (white line icon, currentColor).
  const ICON_ATTRS = 'class="calc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const CALC_ICON = `<svg ${ICON_ATTRS}><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7.5h7" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></svg>`;
  const CLOSE_ICON = `<svg ${ICON_ATTRS}><path d="M6 6l12 12M18 6L6 18" /></svg>`;
  const HISTORY_ICON = `<svg ${ICON_ATTRS}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7.5V12l3 2" /></svg>`;
  const TRASH_ICON = `<svg ${ICON_ATTRS}><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></svg>`;
  const GRIP_ICON = `<svg ${ICON_ATTRS}><path d="M19 9l-10 10M19 15l-4 4" /></svg>`;
  const DEL_ICON = `<svg ${ICON_ATTRS}><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" /><path d="M16 9.5l-5 5M11 9.5l5 5" /></svg>`;

  // ---------------------------------------------------------------- DOM
  const el = document.createElement('div');
  el.className = 'calc calcx right';
  el.innerHTML = `
    <div class="calcx-card">
      <button type="button" id="calc-fab" class="calcx-launch" title="Calculator (drag to move corner)" aria-label="Open calculator" aria-expanded="false" aria-controls="calc-popup">${CALC_ICON}</button>
      <section id="calc-popup" class="calcx-panel" role="dialog" aria-label="Calculator" inert>
        <header class="calcx-bar" title="Drag to move">
          <strong>Calculator</strong>
          <div class="calcx-bar-actions">
            <button type="button" class="calcx-icon-btn calcx-history-btn" title="History" aria-label="History" aria-pressed="false">${HISTORY_ICON}</button>
            <button type="button" class="calcx-icon-btn calcx-close" title="Close" aria-label="Close calculator">${CLOSE_ICON}</button>
          </div>
        </header>
        <div class="calcx-content">
          <div class="calc-screen">
            <div class="calc-expr" id="calc-expr" aria-hidden="true"></div>
            <div class="calc-display" id="calc-display" role="status" aria-live="polite">0</div>
          </div>
          <div class="calc-grid">
            <button type="button" class="calc-btn fn" data-key="AC" aria-label="All clear">AC</button>
            <button type="button" class="calc-btn fn" data-key="DEL" aria-label="Delete">${DEL_ICON}</button>
            <button type="button" class="calc-btn fn" data-key="%" aria-label="Percent">%</button>
            <button type="button" class="calc-btn op" data-key="/" aria-label="Divide">÷</button>
            <button type="button" class="calc-btn" data-key="7">7</button>
            <button type="button" class="calc-btn" data-key="8">8</button>
            <button type="button" class="calc-btn" data-key="9">9</button>
            <button type="button" class="calc-btn op" data-key="*" aria-label="Multiply">×</button>
            <button type="button" class="calc-btn" data-key="4">4</button>
            <button type="button" class="calc-btn" data-key="5">5</button>
            <button type="button" class="calc-btn" data-key="6">6</button>
            <button type="button" class="calc-btn op" data-key="-" aria-label="Subtract">−</button>
            <button type="button" class="calc-btn" data-key="1">1</button>
            <button type="button" class="calc-btn" data-key="2">2</button>
            <button type="button" class="calc-btn" data-key="3">3</button>
            <button type="button" class="calc-btn op" data-key="+" aria-label="Add">+</button>
            <button type="button" class="calc-btn wide" data-key="0">0</button>
            <button type="button" class="calc-btn" data-key="." aria-label="Decimal point">.</button>
            <button type="button" class="calc-btn equal" data-key="=" aria-label="Equals">=</button>
          </div>
          <div class="calc-history" hidden>
            <div class="calc-history-head">
              <strong>History</strong>
              <button type="button" class="calcx-icon-btn calc-history-clear" title="Clear history" aria-label="Clear history">${TRASH_ICON}</button>
            </div>
            <div class="calc-history-list"></div>
          </div>
        </div>
      </section>
      <button type="button" class="calcx-resize" title="Drag to resize (double-click to reset)" aria-label="Resize calculator" inert>${GRIP_ICON}</button>
    </div>`;
  document.body.appendChild(el);

  const launch = el.querySelector('.calcx-launch');
  const panel = el.querySelector('.calcx-panel');
  const popup = panel;
  const exprEl = el.querySelector('#calc-expr');
  const displayEl = el.querySelector('#calc-display');
  const historyBtn = el.querySelector('.calcx-history-btn');
  const historyPane = el.querySelector('.calc-history');
  const historyList = el.querySelector('.calc-history-list');
  const historyClear = el.querySelector('.calc-history-clear');
  const grip = el.querySelector('.calcx-resize');

  // ------------------------------------------------------- Corner / layout
  let corner = 'right';
  let isOpen = false;
  let snapTimer = null;
  let dragging = false;
  let userScale = 1;          // the size the person chose (saved)
  let effScale = 1;           // the size actually shown (never bigger than the screen allows)

  try {
    const saved = parseFloat(localStorage.getItem(SCALE_KEY));
    if (Number.isFinite(saved)) userScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, saved));
  } catch { /* storage blocked */ }
  try { corner = localStorage.getItem(CORNER_KEY) === 'left' ? 'left' : 'right'; } catch { /* storage blocked */ }

  function getQuickChat() {
    return document.querySelector('.qc.qcx');
  }

  function quickChatState() {
    const qc = getQuickChat();
    if (!qc || qc.classList.contains('hidden')) return null;
    if (getComputedStyle(qc).display === 'none') return null;
    let qcCorner = 'right';
    if (qc.classList.contains('left')) qcCorner = 'left';
    else if (!qc.classList.contains('right')) {
      try { qcCorner = localStorage.getItem(QC_CORNER_KEY) === 'left' ? 'left' : 'right'; } catch { /* storage blocked */ }
    }
    return { corner: qcCorner, open: qc.classList.contains('is-open') };
  }

  // Applies corner classes, stacking offset, and covered state. Safe to call anytime
  // except mid-drag/snap (the drag code owns inline left/top during those).
  function layout() {
    el.classList.toggle('left', corner === 'left');
    el.classList.toggle('right', corner !== 'left');

    const qc = quickChatState();
    const shares = !!qc && qc.corner === corner;
    el.style.setProperty('--calc-bottom', `${MARGIN + (shares ? FAB + GAP : 0)}px`);

    // Quick Chat's open panel would cover the stacked calculator, so tuck it away.
    const covered = shares && qc.open;
    el.classList.toggle('is-covered', covered);
    el.inert = covered;
    if (covered && isOpen) setOpen(false);
    if (isOpen) {
      fitPanelScale();
      applyPanelTarget();
      if (overlapsQuickChat(qc)) setOpen(false);
    }
  }

  function setCorner(next) {
    corner = next;
    try { localStorage.setItem(CORNER_KEY, corner); } catch { /* storage blocked */ }
    layout();
  }

  // The whole calculator is laid out at one fixed base size and scaled as a unit, so the
  // keys and digits always keep their proportions. It never grows past the screen.
  function fitPanelScale() {
    const bw = panel.offsetWidth || 320;
    const bh = panel.offsetHeight || 480;
    const screenMax = Math.min((window.innerWidth - EDGE * 2) / bw, (window.innerHeight - EDGE * 2) / bh);
    effScale = Math.max(0.3, Math.min(userScale, MAX_SCALE, screenMax));
    el.style.setProperty('--calcx-s', effScale.toFixed(4));
  }

  function applyOpenState() {
    el.classList.toggle('is-open', isOpen);
    launch.setAttribute('aria-expanded', String(isOpen));
    launch.setAttribute('aria-label', isOpen ? 'Calculator open' : 'Open calculator');
    launch.inert = isOpen;
    panel.inert = !isOpen;
    grip.inert = !isOpen;
  }

  function setOpen(open) {
    if (open === isOpen) return;
    isOpen = open;
    // Every open starts at the button; every close returns to it.
    panelPos = null;
    panelDrag = null;
    el.classList.remove('panel-dragging');
    setPanelOffset(0, 0);
    if (!open) setHistoryOpen(false);
    if (open) { fitPanelScale(); applyPanelTarget(); }
    applyOpenState();
    if (open) el.querySelector('.calcx-close').focus({ preventScroll: true });
  }

  el.querySelector('.calcx-close').addEventListener('click', () => {
    setOpen(false);
    launch.focus({ preventScroll: true });
  });

  // ------------------------------------------------ Panel position (open state)
  // The button never moves when the panel is dragged. The open panel can be dragged
  // anywhere on screen and stays exactly where it is dropped; closing flies it back
  // into the button.
  let panelPos = null;              // null = panel sits at the button, true = dragged somewhere
  let panelOff = { x: 0, y: 0 };    // translate applied to the open card
  let panelDrag = null;

  function setPanelOffset(x, y) {
    panelOff = { x, y };
    el.style.setProperty('--calcx-dx', `${x}px`);
    el.style.setProperty('--calcx-dy', `${y}px`);
  }

  // Where the open card sits before any translate (anchored to the button's corner).
  function panelBase() {
    const c = el.getBoundingClientRect();
    const w = panel.offsetWidth * effScale;
    const h = panel.offsetHeight * effScale;
    return { left: corner === 'left' ? c.left : c.right - w, top: c.bottom - h, w, h };
  }

  // Keeps the dragged panel fully on screen (used after a drop, on resize and on layout changes).
  function applyPanelTarget() {
    if (!isOpen) return;
    const b = panelBase();
    const left = Math.min(Math.max(b.left + panelOff.x, 0), Math.max(0, window.innerWidth - b.w));
    const top = Math.min(Math.max(b.top + panelOff.y, 0), Math.max(0, window.innerHeight - b.h));
    setPanelOffset(left - b.left, top - b.top);
  }

  // True when Quick Chat's open panel would sit on top of the parked calculator.
  function overlapsQuickChat(qc) {
    if (!qc || !qc.open) return false;
    const b = panelBase();
    const a = { l: b.left + panelOff.x, t: b.top + panelOff.y };
    a.r = a.l + b.w; a.b = a.t + b.h;
    const w = Math.min(380, window.innerWidth - 40);
    const h = Math.min(560, window.innerHeight - 40);
    const q = { l: qc.corner === 'left' ? MARGIN : window.innerWidth - MARGIN - w };
    q.r = q.l + w; q.b = window.innerHeight - MARGIN; q.t = q.b - h;
    return a.l < q.r && a.r > q.l && a.t < q.b && a.b > q.t;
  }

  const bar = el.querySelector('.calcx-bar');

  bar.addEventListener('pointerdown', (e) => {
    if (!isOpen) return;
    if (e.button !== undefined && e.button > 0) return;
    if (e.target.closest('.calcx-icon-btn')) return;
    panelDrag = { x: e.clientX, y: e.clientY, ox: panelOff.x, oy: panelOff.y, moved: false, base: panelBase() };
    bar.setPointerCapture(e.pointerId);
  });

  bar.addEventListener('pointermove', (e) => {
    if (!panelDrag) return;
    const dx = e.clientX - panelDrag.x;
    const dy = e.clientY - panelDrag.y;
    if (!panelDrag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!panelDrag.moved) {
      panelDrag.moved = true;
      el.classList.add('panel-dragging');
    }
    const b = panelDrag.base;
    const left = Math.min(Math.max(b.left + panelDrag.ox + dx, 0), Math.max(0, window.innerWidth - b.w));
    const top = Math.min(Math.max(b.top + panelDrag.oy + dy, 0), Math.max(0, window.innerHeight - b.h));
    setPanelOffset(left - b.left, top - b.top);
  });

  function finishPanelDrag() {
    if (!panelDrag) return;
    const moved = panelDrag.moved;
    panelDrag = null;
    if (!moved) return;
    el.classList.remove('panel-dragging');
    // No corner snapping: the panel stays exactly where it was dropped.
    panelPos = true;
    applyPanelTarget();
  }

  bar.addEventListener('pointerup', finishPanelDrag);
  bar.addEventListener('pointercancel', finishPanelDrag);

  // ------------------------------------------------------------ Resizing (open state)
  // Drag the corner grip to scale the whole calculator. The top-left corner stays put.
  let resize = null;

  function setScale(next, anchor) {
    userScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    fitPanelScale();
    if (anchor) {
      const nb = panelBase();
      setPanelOffset(anchor.left - nb.left, anchor.top - nb.top);
    }
    applyPanelTarget();
  }

  function saveScale() {
    try { localStorage.setItem(SCALE_KEY, String(Number(userScale.toFixed(3)))); } catch { /* storage blocked */ }
  }

  grip.addEventListener('pointerdown', (e) => {
    if (!isOpen) return;
    if (e.button !== undefined && e.button > 0) return;
    e.preventDefault();
    const b = panelBase();
    resize = { x: e.clientX, y: e.clientY, scale: effScale, left: b.left + panelOff.x, top: b.top + panelOff.y };
    el.classList.add('panel-resizing');
    grip.setPointerCapture(e.pointerId);
  });

  grip.addEventListener('pointermove', (e) => {
    if (!resize) return;
    const bw = panel.offsetWidth || 320;
    const bh = panel.offsetHeight || 480;
    const diagonal = ((e.clientX - resize.x) / bw + (e.clientY - resize.y) / bh) / 2;
    setScale(resize.scale + diagonal, resize);
  });

  function finishResize() {
    if (!resize) return;
    resize = null;
    el.classList.remove('panel-resizing');
    panelPos = true;
    saveScale();
  }

  grip.addEventListener('pointerup', finishResize);
  grip.addEventListener('pointercancel', finishResize);

  grip.addEventListener('dblclick', () => {
    const b = panelBase();
    setScale(1, { left: b.left + panelOff.x, top: b.top + panelOff.y });
    saveScale();
  });

  // Keyboard: arrow keys resize while the grip is focused.
  grip.addEventListener('keydown', (e) => {
    const grow = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0;
    if (!grow) return;
    e.preventDefault();
    e.stopPropagation();
    const b = panelBase();
    setScale(userScale + grow, { left: b.left + panelOff.x, top: b.top + panelOff.y });
    saveScale();
  });

  // ---------------------------------------------------------------- Dragging
  let start = null;

  launch.addEventListener('pointerdown', (e) => {
    if (isOpen) return;
    if (e.button !== undefined && e.button > 0) return;
    if (snapTimer) {
      clearTimeout(snapTimer);
      snapTimer = null;
      el.classList.remove('snapping');
    }
    const rect = el.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false };
    launch.setPointerCapture(e.pointerId);
  });

  launch.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!start.moved) {
      start.moved = true;
      dragging = true;
      el.classList.add('dragging');
    }
    const left = Math.min(Math.max(start.left + dx, 0), window.innerWidth - FAB);
    const top = Math.min(Math.max(start.top + dy, 0), window.innerHeight - FAB);
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  });

  function finishDrag() {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    if (!wasDrag) {
      setOpen(true);
      return;
    }
    dragging = false;

    const centerX = el.getBoundingClientRect().left + FAB / 2;
    const nextCorner = centerX < window.innerWidth / 2 ? 'left' : 'right';

    // If Quick Chat already owns the bottom of that corner, land above it.
    const qc = quickChatState();
    const stacked = !!qc && qc.corner === nextCorner && !qc.open;
    const bottomOffset = MARGIN + (stacked ? FAB + GAP : 0);

    el.classList.remove('dragging');
    el.classList.add('snapping');
    Object.assign(el.style, {
      left: `${nextCorner === 'left' ? MARGIN : window.innerWidth - FAB - MARGIN}px`,
      top: `${window.innerHeight - FAB - bottomOffset}px`,
    });

    snapTimer = setTimeout(() => {
      snapTimer = null;
      el.classList.remove('snapping');
      // Hand positioning back to the CSS classes without a visible jump.
      el.style.transition = 'none';
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
      setCorner(nextCorner);
      void el.offsetWidth;
      el.style.transition = '';
    }, SNAP_MS);
  }

  launch.addEventListener('pointerup', finishDrag);
  launch.addEventListener('pointercancel', () => {
    if (start && start.moved) finishDrag(); // never leave the button stranded mid-screen
    else start = null;
  });

  // Keyboard activation (Enter / Space) fires click with detail === 0.
  launch.addEventListener('click', (e) => {
    if (e.detail === 0) setOpen(true);
  });

  // ------------------------------------------- React to Quick Chat changes
  let observedQc = null;
  const qcObserver = new MutationObserver(() => { if (!dragging && !snapTimer) layout(); });

  function watchQuickChat() {
    const qc = getQuickChat();
    if (qc === observedQc) return;
    qcObserver.disconnect();
    observedQc = qc;
    if (qc) qcObserver.observe(qc, { attributes: true, attributeFilter: ['class'] });
    if (!dragging && !snapTimer) layout();
  }

  // Quick Chat is created lazily after login, so watch for it appearing.
  new MutationObserver(watchQuickChat).observe(document.body, { childList: true });
  window.addEventListener('storage', (e) => {
    if (e.key === QC_CORNER_KEY && !dragging && !snapTimer) layout();
  });
  // quickchat.js fires this right after it shows/hides Quick Chat, so the calculator
  // lays out (and appears) on the same frame as Quick Chat.
  document.addEventListener('cl:workspace-sync', () => {
    watchQuickChat();
    if (!dragging && !snapTimer) layout();
  });
  window.addEventListener('resize', () => { if (isOpen) { fitPanelScale(); applyPanelTarget(); } });
  watchQuickChat();
  layout();

  // ------------------------------------------------------------- Math engine
  // Safe recursive-descent evaluator: no eval / new Function.
  // "%" after a number means /100; in "a + b%" or "a - b%" it means b% of a.
  function evaluate(src) {
    let i = 0;
    const peek = () => src[i];

    function parseNumber() {
      const begin = i;
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      const text = src.slice(begin, i);
      if (!text || text === '.' || (text.match(/\./g) || []).length > 1) throw new Error('Syntax');
      let value = parseFloat(text);
      let pct = false;
      while (peek() === '%') { value /= 100; pct = true; i++; }
      return { value, pct };
    }

    function parseUnary() {
      if (peek() === '-') { i++; const u = parseUnary(); return { value: -u.value, pct: u.pct }; }
      if (peek() === '+') { i++; return parseUnary(); }
      return parseNumber();
    }

    function parseTerm() {
      let left = parseUnary();
      while (peek() === '*' || peek() === '/') {
        const op = src[i++];
        const right = parseUnary();
        if (op === '/' && right.value === 0) throw new Error('Divide by zero');
        left = { value: op === '*' ? left.value * right.value : left.value / right.value, pct: false };
      }
      return left;
    }

    function parseExpression() {
      let left = parseTerm().value;
      while (peek() === '+' || peek() === '-') {
        const op = src[i++];
        const right = parseTerm();
        const operand = right.pct ? left * right.value : right.value;
        left = op === '+' ? left + operand : left - operand;
      }
      return left;
    }

    const result = parseExpression();
    if (i !== src.length) throw new Error('Syntax');
    if (!Number.isFinite(result)) throw new Error('Math');
    return result;
  }

  function formatResult(n) {
    const rounded = Number(n.toPrecision(12));
    if (Object.is(rounded, -0)) return '0';
    return String(rounded);
  }

  const PRETTY = { '*': '×', '/': '÷', '-': '−' };
  const prettify = (s) => s.replace(/[*/-]/g, (c) => PRETTY[c]);
  // "17×2" -> "17 × 2" for the line above the result and for the history.
  const spaced = (s) => s.replace(/([0-9%])([×÷−+])/g, '$1 $2 ');

  // ------------------------------------------------------------------ History
  // Every "=" is saved (newest first) so continued calculations stay in the list, like the
  // Windows 11 calculator. The trash button clears it. Saved in this browser.
  let history = [];
  let historyOpen = false;

  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY));
    if (Array.isArray(saved)) {
      history = saved
        .filter((h) => h && typeof h.e === 'string' && typeof h.r === 'string')
        .slice(0, HISTORY_MAX);
    }
  } catch { /* storage blocked or corrupted: start empty */ }

  function saveHistory() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch { /* storage blocked */ }
  }

  function renderHistory() {
    historyList.textContent = '';
    historyClear.disabled = history.length === 0;
    if (!history.length) {
      const empty = document.createElement('p');
      empty.className = 'calc-history-empty';
      empty.textContent = 'There\u2019s no history yet';
      historyList.appendChild(empty);
      return;
    }
    history.forEach((item, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'calc-history-item';
      row.dataset.index = String(index);
      row.title = 'Use this result';
      const exprLine = document.createElement('span');
      exprLine.className = 'calc-history-expr';
      exprLine.textContent = `${item.e} =`;
      const resultLine = document.createElement('span');
      resultLine.className = 'calc-history-result';
      resultLine.textContent = item.r;
      row.append(exprLine, resultLine);
      historyList.appendChild(row);
    });
  }

  function setHistoryOpen(open) {
    historyOpen = open;
    el.classList.toggle('is-history', open);
    historyPane.hidden = !open;
    historyBtn.setAttribute('aria-pressed', String(open));
    historyBtn.title = open ? 'Back to calculator' : 'History';
    if (open) {
      renderHistory();
      historyList.scrollTop = 0;
    }
  }

  function addHistory(expression, result) {
    history.unshift({ e: expression, r: result });
    if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
    saveHistory();
    if (historyOpen) renderHistory();
  }

  historyBtn.addEventListener('click', () => setHistoryOpen(!historyOpen));

  historyClear.addEventListener('click', () => {
    history = [];
    saveHistory();
    renderHistory();
  });

  historyList.addEventListener('click', (e) => {
    const row = e.target.closest('.calc-history-item');
    const item = row ? history[Number(row.dataset.index)] : null;
    if (!item) return;
    // Load the saved result so the person can keep calculating from it.
    expr = item.r;
    errored = false;
    justEvaluated = true;
    exprEl.textContent = `${item.e} =`;
    setHistoryOpen(false);
    render();
  });

  // ------------------------------------------------------------- Calculator UI
  let expr = '';
  let justEvaluated = false;
  let errored = false;

  function render() {
    displayEl.classList.toggle('is-error', errored);
    displayEl.textContent = errored ? 'Error' : (expr ? prettify(expr) : '0');
    displayEl.scrollLeft = displayEl.scrollWidth;
  }

  function currentNumber() {
    const m = expr.match(/[0-9.]*$/);
    return m ? m[0] : '';
  }

  function press(key) {
    if (errored && key !== 'AC') {
      errored = false;
      expr = '';
      exprEl.textContent = '';
    }

    if (key === 'AC') {
      expr = ''; errored = false; justEvaluated = false;
      exprEl.textContent = '';
    } else if (key === 'DEL') {
      if (justEvaluated) {
        // Trim the result like any other entry; exponent results (1e+24) can't be edited, so clear them.
        expr = /e/i.test(expr) ? '' : expr.slice(0, -1);
        justEvaluated = false;
        exprEl.textContent = '';
      } else expr = expr.slice(0, -1);
    } else if (key === '=') {
      if (!expr) return render();
      const toEval = /[+\-*/]$/.test(expr) ? expr.slice(0, -1) : expr;
      if (!toEval) return render();
      try {
        const result = formatResult(evaluate(toEval));
        const shown = spaced(prettify(toEval));
        exprEl.textContent = `${shown} =`;
        expr = result;
        justEvaluated = true;
        addHistory(shown, result);
      } catch {
        errored = true;
        expr = '';
        exprEl.textContent = '';
        justEvaluated = false;
      }
    } else if (/^[0-9]$/.test(key)) {
      if (justEvaluated) { expr = ''; justEvaluated = false; exprEl.textContent = ''; }
      const num = currentNumber();
      // Avoid leading zeros like "007" while keeping "0.5".
      if (num === '0') expr = expr.slice(0, -1);
      expr += key;
    } else if (key === '.') {
      if (justEvaluated) { expr = ''; justEvaluated = false; exprEl.textContent = ''; }
      const num = currentNumber();
      if (num.includes('.')) return;
      expr += num === '' ? '0.' : '.';
    } else if (key === '%') {
      justEvaluated = false;
      if (/[0-9%]$/.test(expr)) expr += '%';
    } else if ('+-*/'.includes(key)) {
      justEvaluated = false;
      if (!expr) { if (key === '-') expr = '-'; }
      else if (expr === '-') { /* lone minus: wait for a number */ }
      else if (/[+\-*/]$/.test(expr)) {
        // Replace the trailing operator ("5*-" keeps the sign for "-").
        if (key === '-' && /[*/]$/.test(expr)) expr += '-';
        else expr = expr.replace(/[+\-*/]+$/, key);
      } else expr += key;
    }
    render();
  }

  popup.addEventListener('click', (e) => {
    const btn = e.target.closest('.calc-btn');
    if (btn) press(btn.dataset.key);
  });

  const KEY_MAP = { Enter: '=', '=': '=', Backspace: 'DEL', Delete: 'AC', c: 'AC', C: 'AC', ',': '.' };

  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      const t = e.target;
      // Let open pickers/dialogs elsewhere handle their own Escape first.
      if (t instanceof Element && t.closest('.chat-viewer, .chat-confirm-overlay')) return;
      setOpen(false);
      launch.focus({ preventScroll: true });
      return;
    }
    const t = e.target;
    const typing = t instanceof Element && (t.closest('input, textarea, select, [contenteditable="true"]'));
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    // A focused calculator button handles Enter/Space itself via click.
    if (t instanceof Element && t.closest('.calc-btn, .calcx-launch, .calcx-icon-btn, .calc-history-item, .calcx-resize') && (e.key === 'Enter' || e.key === ' ')) return;

    const key = KEY_MAP[e.key] ?? e.key;
    if (/^[0-9.%+\-*/]$/.test(key) || key === '=' || key === 'DEL' || key === 'AC') {
      e.preventDefault();
      if (historyOpen) setHistoryOpen(false);
      press(key);
    }
  });

  render();
  renderHistory();
})();
