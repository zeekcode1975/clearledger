// ============================================================================
// ClearLedger — Focus Timer view (countdown ring, controls, presets, history)
// Sessions are saved through /api/timer/*, which identifies the user from cl_session.
// Elapsed time comes from timestamps (not tick counts), so background tabs never drift.
// ============================================================================
import { apiRequest, escapeHtml } from './api.js';
import { AppLoader } from './loader.js';

const PRESETS = [5, 15, 25, 45, 60];
const RING_R = 108;
const RING_C = 2 * Math.PI * RING_R;

let ui = null; // the mounted view's state; null when another view is showing

function clock(totalSeconds) {
  const t = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function duration(totalSeconds) {
  const t = Math.max(0, Math.floor(totalSeconds || 0));
  if (t < 60) return `${t}s`;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function when(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Server time now, corrected for this device's clock skew. */
function serverNow() {
  return Date.now() + (ui ? ui.skew : 0);
}

function noteSkew(serverIso) {
  if (ui && serverIso) ui.skew = Date.parse(serverIso) - Date.now();
}

function elapsed(session) {
  if (!session) return 0;
  const banked = Number(session.actual_duration_seconds) || 0;
  if (!session.resumed_at) return banked;
  return banked + Math.max(0, (serverNow() - Date.parse(session.resumed_at)) / 1000);
}

export function destroyTimerView() {
  if (!ui) return;
  clearInterval(ui.interval);
  document.removeEventListener('visibilitychange', ui.onVisible);
  document.removeEventListener('keydown', ui.onKey);
  ui = null;
}

export function renderTimerView(container, notify = () => {}) {
  destroyTimerView();
  ui = {
    container, notify,
    mode: 'timer', plannedSeconds: 25 * 60, label: '',
    running: null, items: [], stats: null, hasMore: false,
    busy: false, loaded: false, skew: 0, interval: 0,
    queue: Promise.resolve(), pending: 0,
    onVisible: () => tick(), onKey: handleKey,
  };
  container.innerHTML = shellHTML();
  bindControls();
  renderAll();
  document.addEventListener('visibilitychange', ui.onVisible);
  document.addEventListener('keydown', ui.onKey);
  ui.interval = setInterval(tick, 250);
  load();
}

async function load(append = false, fromQueue = false) {
  const me = ui;
  if (!me) return;
  const initialLoad = !append && !me.loaded;
  const startedAt = Date.now();
  let timeoutId = null;
  try {
    const offset = append ? me.items.length : 0;
    const req = apiRequest(`/api/timer/sessions?limit=20&offset=${offset}&tzOffset=${new Date().getTimezoneOffset()}`);
    const data = initialLoad
      ? await Promise.race([
          req,
          new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('Loading Focus Timer timed out. Please try again.')), 15000);
          }),
        ])
      : await req;
    clearTimeout(timeoutId);
    if (initialLoad) {
      const remaining = 220 - (Date.now() - startedAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    if (ui !== me) return;
    // Newer clicks are still being saved: this answer is already out of date, so ignore it.
    if (!append && me.pending - (fromQueue ? 1 : 0) > 0) return;
    noteSkew(data.serverNow);
    me.items = append ? [...me.items, ...data.items] : data.items;
    me.hasMore = data.items.length === 20;
    me.running = data.running;
    me.stats = data.stats;
    if (me.running) {
      me.mode = me.running.mode;
      me.label = me.running.label || '';
      if (me.running.planned_duration_seconds) me.plannedSeconds = me.running.planned_duration_seconds;
    }
    me.loaded = true;
    renderAll();
  } catch (err) {
    clearTimeout(timeoutId);
    if (ui !== me) return;
    if (initialLoad) {
      destroyTimerView();
      AppLoader.renderError(me.container, {
        title: 'Unable to load Focus Timer',
        message: err?.message || 'Could not load timer sessions.',
        onRetry: () => renderTimerView(me.container, me.notify),
      });
      me.notify(err?.message || 'Could not load timer sessions.');
      return;
    }
    me.loaded = true;
    renderAll();
    me.notify(err?.message || 'Could not load timer sessions.');
  }
}

// ----------------------------------------------------------------------------
// Actions
// Start / pause / resume / stop update the screen INSTANTLY (optimistic UI) and are
// saved in the background, one after another, so rapid clicks stay in order.
// If the server rejects one, the view re-syncs with the server and shows the error.
// ----------------------------------------------------------------------------
function enqueue(me, job) {
  me.pending += 1;
  me.queue = me.queue
    .then(job)
    .catch(async (err) => {
      if (ui !== me) return;
      me.notify(err?.message || 'Something went wrong. Please try again.');
      await load(false, true).catch(() => {});
    })
    .finally(() => { me.pending -= 1; });
  return me.queue;
}

const isoNow = () => new Date(serverNow()).toISOString();

/** Seconds to save for a session right now (countdowns never exceed their planned length). */
function cappedSeconds(session) {
  const secs = Math.floor(elapsed(session));
  return session.mode === 'timer' && session.planned_duration_seconds
    ? Math.min(secs, session.planned_duration_seconds)
    : secs;
}

function bumpStats(me, secs) {
  const s = me.stats || { todaySeconds: 0, weekSeconds: 0, count: 0, longestSeconds: 0 };
  me.stats = {
    todaySeconds: s.todaySeconds + secs,
    weekSeconds: s.weekSeconds + secs,
    count: s.count + 1,
    longestSeconds: Math.max(s.longestSeconds, secs),
  };
}

function start() {
  const me = ui;
  if (!me || !me.loaded || me.running) return;
  const label = me.container.querySelector('#timer-label').value.trim();
  me.label = label;
  const startedAt = isoNow();
  const session = {
    id: `local-${Date.now()}`,
    label: label || 'Focus session',
    mode: me.mode,
    planned_duration_seconds: me.mode === 'timer' ? me.plannedSeconds : null,
    actual_duration_seconds: 0,
    started_at: startedAt,
    resumed_at: startedAt,
    status: 'running',
  };
  me.running = session;
  renderAll();
  enqueue(me, async () => {
    const data = await apiRequest('/api/timer/sessions', {
      method: 'POST',
      body: { mode: session.mode, plannedSeconds: me.plannedSeconds, label },
    });
    if (ui !== me) return;
    noteSkew(data.serverNow);
    // Take the real id from the server; keep any pause/resume the user did meanwhile.
    const untouched = session.resumed_at === startedAt;
    session.id = data.item.id;
    session.started_at = data.item.started_at;
    if (untouched) session.resumed_at = data.item.resumed_at;
  });
}

function step(action) {
  const me = ui;
  if (!me || !me.loaded || !me.running) return;
  const session = me.running;

  if (action === 'pause') {
    if (!session.resumed_at) return;
    session.actual_duration_seconds = cappedSeconds(session);
    session.resumed_at = null;
  } else if (action === 'resume') {
    if (session.resumed_at) return;
    session.resumed_at = isoNow();
  } else {
    const secs = cappedSeconds(session);
    const done = {
      ...session,
      status: action === 'complete' ? 'completed' : 'cancelled',
      actual_duration_seconds: secs,
      resumed_at: null,
      ended_at: isoNow(),
    };
    me.running = null;
    me.items = [done, ...me.items];
    if (action === 'complete') bumpStats(me, secs);
    session.finished = done;
  }
  renderAll();

  enqueue(me, async () => {
    const data = await apiRequest(`/api/timer/sessions/${session.id}/${action}`, { method: 'POST' });
    if (ui !== me) return;
    // Pause/resume are already shown; only the finished row takes the server's exact values.
    if (action === 'complete' || action === 'cancel') {
      noteSkew(data.serverNow);
      Object.assign(session.finished, data.item);
      renderHistory();
    }
  });
}

function removeSession(id) {
  const me = ui;
  if (!me || !me.loaded) return;
  me.items = me.items.filter((s) => String(s.id) !== String(id));
  renderAll();
  enqueue(me, async () => {
    await apiRequest(`/api/timer/sessions/${id}`, { method: 'DELETE' });
    await load(false, true); // refresh totals quietly
  });
}

async function loadMore() {
  const me = ui;
  if (!me || me.busy) return;
  me.busy = true;
  renderControls();
  try { await me.queue; await load(true); }
  finally { if (ui === me) { me.busy = false; renderAll(); } }
}

function handleKey(e) {
  if (!ui || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select, button, [role="dialog"]'))) return;
  const key = e.key.toLowerCase();
  if (key === ' ') {
    e.preventDefault();
    if (!ui.running) start();
    else step(ui.running.resumed_at ? 'pause' : 'resume');
  } else if (key === 's' && ui.running) step('complete');
  else if (key === 'r' && ui.running) step('cancel');
}

function tick() {
  if (!ui || !ui.loaded) return;
  const r = ui.running;
  // Countdown reached zero: save it as completed (the server caps it at the planned length).
  if (r && r.resumed_at && r.mode === 'timer' && elapsed(r) >= r.planned_duration_seconds) {
    step('complete');
  }
  renderRing();
}

// ----------------------------------------------------------------------------
// Rendering
// ----------------------------------------------------------------------------
function shellHTML() {
  return `
  <div class="timer-layout">
    <div class="card timer-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Focus Timer</h3>
          <p class="card-subtitle">Space start/pause · S save · R discard</p>
        </div>
        <div class="ap-seg timer-mode" role="group" aria-label="Timer mode">
          <button type="button" data-mode="timer" disabled>Countdown</button>
          <button type="button" data-mode="stopwatch" disabled>Stopwatch</button>
        </div>
      </div>
      <div class="card-body timer-body">
        <div class="timer-ring is-loading" role="timer" aria-live="off" aria-busy="true">
          <svg viewBox="0 0 240 240" aria-hidden="true">
            <circle class="timer-ring-track" cx="120" cy="120" r="${RING_R}" />
            <circle class="timer-ring-progress" cx="120" cy="120" r="${RING_R}"
              stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}" transform="rotate(-90 120 120)" />
          </svg>
          <div class="timer-ring-center">
            <span class="timer-skel timer-skel-readout" aria-hidden="true"></span>
            <span class="timer-readout" id="timer-readout"></span>
            <span class="timer-state" id="timer-state">Loading…</span>
          </div>
        </div>
        <div class="timer-presets" id="timer-presets" role="group" aria-label="Presets">
          ${PRESETS.map((m) => `<button type="button" class="btn btn-sm btn-outline" data-preset="${m}" disabled>${m} min</button>`).join('')}
          <label class="timer-custom">
            <span class="sr-only">Custom minutes</span>
            <input type="number" id="timer-custom" min="1" max="1440" placeholder="Custom" inputmode="numeric" disabled />
          </label>
        </div>
        <label class="timer-label-field">
          <span>What are you working on?</span>
          <input type="text" id="timer-label" maxlength="120" placeholder="e.g. Reconcile March payslips" disabled />
        </label>
        <div class="timer-controls" id="timer-controls">
          <button type="button" class="btn btn-outline" data-action="cancel" title="Discard session (R)" disabled>Discard</button>
          <button type="button" class="btn btn-primary btn-lg" data-action="main" title="Start, pause or resume (Space)" disabled>Start</button>
          <button type="button" class="btn btn-outline" data-action="complete" title="Stop and save (S)" disabled>Stop &amp; save</button>
        </div>
      </div>
    </div>

    <div class="timer-side">
      <div class="timer-stats is-loading" id="timer-stats" aria-busy="true"></div>
      <div class="card">
        <div class="card-header"><h3 class="card-title">Session History</h3></div>
        <div class="card-body card-body-flush">
          <div class="table-wrap is-loading" id="timer-history" aria-busy="true"></div>
        </div>
      </div>
    </div>
  </div>`;
}

function bindControls() {
  const c = ui.container;
  c.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    if (!ui.loaded || ui.running || ui.busy) return;
    ui.mode = b.dataset.mode;
    renderAll();
  }));
  c.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    if (!ui.loaded || ui.running || ui.busy) return;
    ui.plannedSeconds = Number(b.dataset.preset) * 60;
    c.querySelector('#timer-custom').value = '';
    renderAll();
  }));
  c.querySelector('#timer-custom').addEventListener('change', (e) => {
    const mins = Math.floor(Number(e.target.value));
    if (!ui.loaded || ui.running || !Number.isFinite(mins) || mins < 1 || mins > 1440) return;
    ui.plannedSeconds = mins * 60;
    renderAll();
  });
  c.querySelector('#timer-label').addEventListener('input', (e) => { ui.label = e.target.value; });
  c.querySelector('[data-action="main"]').addEventListener('click', () => {
    if (!ui.running) start();
    else step(ui.running.resumed_at ? 'pause' : 'resume');
  });
  c.querySelector('[data-action="complete"]').addEventListener('click', () => step('complete'));
  c.querySelector('[data-action="cancel"]').addEventListener('click', () => step('cancel'));
  c.querySelector('#timer-history').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delete]');
    if (btn && confirm('Delete this session?')) removeSession(btn.dataset.delete);
    if (e.target.closest('[data-more]')) loadMore();
  });
}

function renderAll() {
  if (!ui) return;
  const c = ui.container;
  const locked = Boolean(ui.running) || ui.busy || !ui.loaded;
  c.querySelectorAll('[data-mode]').forEach((b) => {
    const on = ui.loaded && b.dataset.mode === ui.mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !ui.loaded || (locked && !on);
  });
  const presets = c.querySelector('#timer-presets');
  presets.hidden = ui.loaded && ui.mode !== 'timer';
  presets.querySelectorAll('[data-preset]').forEach((b) => {
    const on = ui.loaded && Number(b.dataset.preset) * 60 === ui.plannedSeconds;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = locked;
  });
  presets.querySelector('#timer-custom').disabled = locked;
  const labelInput = c.querySelector('#timer-label');
  labelInput.disabled = locked;
  if (document.activeElement !== labelInput) labelInput.value = ui.label;
  renderControls();
  renderRing();
  renderStats();
  renderHistory();
}

function renderControls() {
  if (!ui) return;
  const c = ui.container;
  const r = ui.running;
  const main = c.querySelector('[data-action="main"]');
  main.textContent = ui.busy ? 'Loading…' : !r ? 'Start' : r.resumed_at ? 'Pause' : 'Resume';
  main.disabled = ui.busy || !ui.loaded;
  c.querySelector('[data-action="complete"]').disabled = ui.busy || !ui.loaded || !r;
  c.querySelector('[data-action="cancel"]').disabled = ui.busy || !ui.loaded || !r;
}

function renderRing() {
  if (!ui) return;
  const c = ui.container;
  const ring = c.querySelector('.timer-ring');
  const progressEl = c.querySelector('.timer-ring-progress');
  const readoutEl = c.querySelector('#timer-readout');
  const stateEl = c.querySelector('#timer-state');
  if (!ui.loaded) {
    ring.classList.add('is-loading');
    ring.classList.remove('is-running', 'is-ready');
    ring.setAttribute('aria-busy', 'true');
    progressEl.setAttribute('stroke-dashoffset', String(RING_C));
    readoutEl.textContent = '';
    stateEl.textContent = 'Loading…';
    return;
  }
  const r = ui.running;
  const secs = elapsed(r);
  const planned = r ? (r.planned_duration_seconds || ui.plannedSeconds) : ui.plannedSeconds;
  let shown; let progress;
  if (ui.mode === 'timer') {
    shown = Math.ceil(Math.max(0, planned - secs));
    progress = Math.min(1, secs / planned);
  } else {
    shown = Math.floor(secs);
    progress = (secs % 60) / 60;
  }
  const wasLoading = ring.classList.contains('is-loading');
  ring.classList.remove('is-loading');
  ring.removeAttribute('aria-busy');
  if (wasLoading) ring.classList.add('is-ready');
  readoutEl.textContent = clock(shown);
  progressEl.setAttribute('stroke-dashoffset', String(RING_C * (1 - progress)));
  stateEl.textContent = !r ? 'Ready' : r.resumed_at ? 'Running' : 'Paused';
  ring.classList.toggle('is-running', Boolean(r && r.resumed_at));
}

function renderStats() {
  const el = ui.container.querySelector('#timer-stats');
  const labels = ['Focus today', 'This week', 'Sessions', 'Longest'];
  if (!ui.loaded) {
    el.classList.add('is-loading');
    el.setAttribute('aria-busy', 'true');
    el.innerHTML = labels.map((label) => `
      <div class="card timer-stat">
        <span class="timer-stat-label">${label}</span>
        <span class="timer-skel timer-skel-stat" aria-hidden="true"></span>
      </div>`).join('');
    return;
  }
  const wasLoading = el.classList.contains('is-loading');
  el.classList.remove('is-loading');
  el.removeAttribute('aria-busy');
  const s = ui.stats || { todaySeconds: 0, weekSeconds: 0, count: 0, longestSeconds: 0 };
  const items = [[labels[0], duration(s.todaySeconds)], [labels[1], duration(s.weekSeconds)], [labels[2], String(s.count)], [labels[3], duration(s.longestSeconds)]];
  el.innerHTML = items.map(([label, value]) => `
    <div class="card timer-stat">
      <span class="timer-stat-label">${label}</span>
      <strong class="timer-stat-value kpi-value${wasLoading ? ' timer-fade-in' : ''}">${value}</strong>
    </div>`).join('');
}

function renderHistory() {
  const el = ui.container.querySelector('#timer-history');
  if (!ui.loaded) {
    el.classList.add('is-loading');
    el.setAttribute('aria-busy', 'true');
    const widths = ['62%', '48%', '74%', '55%'];
    el.innerHTML = `
      <table class="ledger-table timer-skel-table" aria-label="Loading session history">
        <thead><tr><th>Session</th><th>Started</th><th>Mode</th><th class="num">Duration</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          ${widths.map((w) => `
            <tr>
              <td><span class="timer-skel timer-skel-line" style="width:${w}"></span></td>
              <td><span class="timer-skel timer-skel-line timer-skel-date"></span></td>
              <td><span class="timer-skel timer-skel-line timer-skel-mode"></span></td>
              <td class="num"><span class="timer-skel timer-skel-line timer-skel-dur"></span></td>
              <td><span class="timer-skel timer-skel-pill"></span></td>
              <td><span class="timer-skel timer-skel-line timer-skel-act"></span></td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    return;
  }
  const wasLoading = el.classList.contains('is-loading');
  el.classList.remove('is-loading');
  el.removeAttribute('aria-busy');
  if (!ui.items.length) {
    el.innerHTML = `<div class="empty-state${wasLoading ? ' timer-fade-in' : ''}"><strong>No sessions yet</strong>Start the timer and your finished sessions will appear here.</div>`;
    return;
  }
  el.innerHTML = `
    <table class="ledger-table${wasLoading ? ' timer-fade-in' : ''}">
      <thead><tr><th>Session</th><th>Started</th><th>Mode</th><th class="num">Duration</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        ${ui.items.map((s) => `
          <tr>
            <td>${escapeHtml(s.label || 'Untitled session')}</td>
            <td class="col-date">${when(s.started_at)}</td>
            <td>${s.mode === 'timer' ? 'Countdown' : 'Stopwatch'}</td>
            <td class="num">${duration(s.actual_duration_seconds)}</td>
            <td><span class="badge ${s.status === 'completed' ? 'badge-emerald' : 'badge-neutral'}">${s.status === 'completed' ? 'Completed' : 'Discarded'}</span></td>
            <td><button type="button" class="btn btn-sm btn-link-danger" data-delete="${escapeHtml(s.id)}" aria-label="Delete session">Delete</button></td>
          </tr>`).join('')}
      </tbody>
    </table>
    ${ui.hasMore ? '<div class="timer-more"><button type="button" class="btn btn-sm btn-outline" data-more>Load more</button></div>' : ''}`;
}
