// ============================================================================
// ClearLedger — Floating Calculator
// Matches the Quick Chat launcher: same size, white line icon, pointer-event
// dragging, corner snapping (bottom-left / bottom-right) with a saved corner.
// If Quick Chat sits in the same corner, the calculator stacks directly above it.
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
  const DRAG_THRESHOLD = 6;
  const SNAP_MS = 260;

  // Same icon attributes as Quick Chat (white line icon, currentColor).
  const ICON_ATTRS = 'class="calc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const CALC_ICON = `<svg ${ICON_ATTRS}><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7.5h7" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></svg>`;
  const DEL_ICON = `<svg ${ICON_ATTRS}><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" /><path d="M16 9.5l-5 5M11 9.5l5 5" /></svg>`;

  // ---------------------------------------------------------------- DOM
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'calc-fab';
  fab.className = 'calc-fab right';
  fab.title = 'Calculator (drag to move corner)';
  fab.setAttribute('aria-label', 'Open calculator');
  fab.setAttribute('aria-expanded', 'false');
  fab.setAttribute('aria-controls', 'calc-popup');
  fab.innerHTML = CALC_ICON;
  document.body.appendChild(fab);

  const popup = document.createElement('section');
  popup.id = 'calc-popup';
  popup.className = 'calc-popup hidden';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Calculator');
  popup.inert = true;
  popup.innerHTML = `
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
    </div>`;
  document.body.appendChild(popup);

  const exprEl = popup.querySelector('#calc-expr');
  const displayEl = popup.querySelector('#calc-display');

  // ------------------------------------------------------- Corner / layout
  let corner = 'right';
  let isOpen = false;
  let snapTimer = null;
  let dragging = false;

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
    fab.classList.toggle('left', corner === 'left');
    fab.classList.toggle('right', corner !== 'left');
    popup.classList.toggle('left', corner === 'left');

    const qc = quickChatState();
    const shares = !!qc && qc.corner === corner;
    fab.style.setProperty('--calc-bottom', `${MARGIN + (shares ? FAB + GAP : 0)}px`);

    const covered = shares && qc.open;
    fab.classList.toggle('is-covered', covered);
    fab.inert = covered;
    if (covered && isOpen) setOpen(false);
    if (isOpen) positionPopup();
  }

  function setCorner(next) {
    corner = next;
    try { localStorage.setItem(CORNER_KEY, corner); } catch { /* storage blocked */ }
    layout();
  }

  function positionPopup() {
    const rect = fab.getBoundingClientRect();
    const width = popup.offsetWidth || 320;
    const gapAbove = rect.top - GAP - 8;
    popup.style.maxHeight = `${Math.max(240, gapAbove)}px`;
    popup.style.overflowY = 'auto';
    popup.style.top = 'auto';
    popup.style.bottom = `${Math.max(8, window.innerHeight - rect.top + GAP)}px`;
    if (corner === 'left') {
      popup.style.left = `${Math.min(Math.max(rect.left, 8), window.innerWidth - width - 8)}px`;
      popup.style.right = 'auto';
    } else {
      popup.style.right = `${Math.min(Math.max(window.innerWidth - rect.right, 8), window.innerWidth - width - 8)}px`;
      popup.style.left = 'auto';
    }
  }

  function setOpen(open) {
    if (open === isOpen) return;
    isOpen = open;
    fab.setAttribute('aria-expanded', String(open));
    fab.setAttribute('aria-label', open ? 'Close calculator' : 'Open calculator');
    popup.inert = !open;
    if (open) {
      positionPopup();
      popup.classList.remove('hidden');
    } else {
      popup.classList.add('hidden');
    }
  }

  // ---------------------------------------------------------------- Dragging
  let start = null;

  fab.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    if (snapTimer) {
      clearTimeout(snapTimer);
      snapTimer = null;
      fab.classList.remove('snapping');
    }
    const rect = fab.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false };
    fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!start.moved) {
      start.moved = true;
      dragging = true;
      fab.classList.add('dragging');
      if (isOpen) setOpen(false);
    }
    const left = Math.min(Math.max(start.left + dx, 0), window.innerWidth - FAB);
    const top = Math.min(Math.max(start.top + dy, 0), window.innerHeight - FAB);
    Object.assign(fab.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  });

  function finishDrag() {
    if (!start) return;
    const wasDrag = start.moved;
    start = null;
    if (!wasDrag) {
      setOpen(!isOpen);
      return;
    }
    dragging = false;

    const centerX = fab.getBoundingClientRect().left + FAB / 2;
    const nextCorner = centerX < window.innerWidth / 2 ? 'left' : 'right';

    // If Quick Chat already owns the bottom of that corner, land above it.
    const qc = quickChatState();
    const stacked = !!qc && qc.corner === nextCorner && !qc.open;
    const bottomOffset = MARGIN + (stacked ? FAB + GAP : 0);

    fab.classList.remove('dragging');
    fab.classList.add('snapping');
    Object.assign(fab.style, {
      left: `${nextCorner === 'left' ? MARGIN : window.innerWidth - FAB - MARGIN}px`,
      top: `${window.innerHeight - FAB - bottomOffset}px`,
    });

    snapTimer = setTimeout(() => {
      snapTimer = null;
      fab.classList.remove('snapping');
      // Clear inline geometry so CSS classes own the position again. Disable the
      // bottom transition for this one frame so there is no visible jump.
      fab.style.transition = 'none';
      fab.style.left = '';
      fab.style.top = '';
      fab.style.right = '';
      fab.style.bottom = '';
      setCorner(nextCorner);
      void fab.offsetWidth;
      fab.style.transition = '';
    }, SNAP_MS);
  }

  fab.addEventListener('pointerup', finishDrag);
  fab.addEventListener('pointercancel', () => {
    if (start && start.moved) {
      // Treat a cancelled drag as a drop so the button never ends up stranded.
      finishDrag();
    } else {
      start = null;
    }
  });

  // Keyboard activation (Enter / Space) fires click with detail === 0.
  fab.addEventListener('click', (e) => {
    if (e.detail === 0) setOpen(!isOpen);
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
  window.addEventListener('resize', () => { if (isOpen) positionPopup(); });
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
      if (justEvaluated) { expr = ''; justEvaluated = false; exprEl.textContent = ''; }
      else expr = expr.slice(0, -1);
    } else if (key === '=') {
      if (!expr) return render();
      const toEval = /[+\-*/]$/.test(expr) ? expr.slice(0, -1) : expr;
      if (!toEval) return render();
      try {
        const result = formatResult(evaluate(toEval));
        exprEl.textContent = `${prettify(toEval)} =`;
        expr = result;
        justEvaluated = true;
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

  // Don't let a drag-release or popup click steal focus oddly; keep fab focusable.
  popup.addEventListener('pointerdown', (e) => e.stopPropagation());

  const KEY_MAP = { Enter: '=', '=': '=', Backspace: 'DEL', Delete: 'AC', c: 'AC', C: 'AC', ',': '.' };

  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      const t = e.target;
      // Let open pickers/dialogs elsewhere handle their own Escape first.
      if (t instanceof Element && t.closest('.chat-viewer, .chat-confirm-overlay')) return;
      setOpen(false);
      fab.focus({ preventScroll: true });
      return;
    }
    const t = e.target;
    const typing = t instanceof Element && (t.closest('input, textarea, select, [contenteditable="true"]'));
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    // A focused calculator button handles Enter/Space itself via click.
    if (t instanceof Element && t.closest('.calc-btn, .calc-fab') && (e.key === 'Enter' || e.key === ' ')) return;

    const key = KEY_MAP[e.key] ?? e.key;
    if (/^[0-9.%+\-*/]$/.test(key) || key === '=' || key === 'DEL' || key === 'AC') {
      e.preventDefault();
      press(key);
    }
  });

  render();
})();
