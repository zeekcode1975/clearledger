// ============================================================================
// ClearLedger — Timer view (countdown ring, controls, presets, history)
// Sessions are saved through /api/timer/*, which identifies the user from cl_session.
// Elapsed time comes from timestamps (not tick counts), so background tabs never drift.
// ============================================================================
import { animate } from 'motion';
import { apiRequest, escapeHtml } from './api.js';
import { confirmDialog } from './dialog.js';
import { setBusy } from './busy.js';
import { AppLoader } from './loader.js';
import { SPRING } from './reflect/nav.js';

const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

/** mm:ss, used for lap splits. */
function formatSplit(totalSeconds) {
  const t = Math.max(0, Math.floor(totalSeconds || 0));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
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
    bulkMode: null, selected: new Set(),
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
            timeoutId = setTimeout(() => reject(new Error('Loading the timer timed out. Please try again.')), 15000);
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
        title: 'Unable to load the timer',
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
    laps: [],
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
    const data = await apiRequest(`/api/timer/sessions/${session.id}/${action}`, {
      method: 'POST',
      body: action === 'complete' ? { laps: session.laps || [] } : undefined,
    });
    if (ui !== me) return;
    // Pause/resume are already shown; only the finished row takes the server's exact values.
    if (action === 'complete' || action === 'cancel') {
      noteSkew(data.serverNow);
      Object.assign(session.finished, data.item);
      renderHistory();
    }
  });
}

// Laps are stopwatch splits: each entry is that lap's own duration in seconds.
function addLap() {
  const me = ui;
  if (!me || !me.running || !me.running.resumed_at || me.running.mode !== 'stopwatch') return;
  const accounted = (me.running.laps || []).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const split = Math.floor(elapsed(me.running)) - accounted;
  if (split <= 0) return;
  me.running.laps = [...(me.running.laps || []), split];
  renderLaps();
}

async function onHistoryClick(e) {
  // Checkboxes need their native toggle + change event; don't cancel them.
  if (e.target.closest('input')) return;
  e.preventDefault();
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    await editSession(edit.dataset.edit);
    return;
  }
  if (e.target.closest('[data-more]')) loadMore();
}

function onHistoryChange(e) {
  if (e.target.closest('[data-h-master]')) {
    toggleSelectAll();
    return;
  }
  const cb = e.target.closest('[data-row-cb]');
  if (!cb) return;
  const id = String(cb.dataset.rowCb);
  if (cb.checked) ui.selected.add(id);
  else ui.selected.delete(id);
  syncSelectionUi();
}

function toggleSelectAll() {
  const me = ui;
  const ids = me.items.map((s) => String(s.id));
  const allSelected = ids.length > 0 && ids.every((id) => me.selected.has(id));
  me.selected.clear();
  if (!allSelected) ids.forEach((id) => me.selected.add(id));
  me.container.querySelectorAll('[data-row-cb]').forEach((cb) => {
    cb.checked = me.selected.has(String(cb.dataset.rowCb));
  });
  syncSelectionUi();
}

async function onHistoryActionClick(e) {
  e.preventDefault();
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.matches('[data-h-copy-enter]')) {
    ui.bulkMode = 'copy';
    ui.selected.clear();
    renderHistory();
  } else if (btn.matches('[data-h-delete-enter]')) {
    ui.bulkMode = 'delete';
    ui.selected.clear();
    renderHistory();
  } else if (btn.matches('[data-h-cancel]')) {
    ui.bulkMode = null;
    ui.selected.clear();
    renderHistory();
  } else if (btn.matches('[data-h-select-all]')) {
    toggleSelectAll();
  } else if (btn.matches('[data-h-log]')) {
    await logSession();
  } else if (btn.matches('[data-h-copy-confirm]')) {
    await copySelected(btn);
  } else if (btn.matches('[data-h-delete-confirm]')) {
    await deleteSelected(btn);
  }
}

async function copySelected(btn) {
  const rows = ui.items.filter((s) => ui.selected.has(String(s.id)));
  if (!rows.length) return;
  const restore = setBusy(btn, 'Copying…');
  try {
    for (const s of rows) {
      await apiRequest('/api/timer/sessions/manual', {
        method: 'POST',
        body: {
          label: `${s.label || 'Focus session'} (copy)`,
          mode: s.mode === 'stopwatch' ? 'stopwatch' : 'timer',
          durationSeconds: Math.max(0, Math.floor(Number(s.actual_duration_seconds) || 0)),
          plannedSeconds: s.planned_duration_seconds || undefined,
          laps: Array.isArray(s.laps) ? s.laps : [],
        },
      });
    }
    ui.notify(`Copied ${rows.length} ${rows.length === 1 ? 'session' : 'sessions'}`, 'success');
    ui.bulkMode = null;
    ui.selected.clear();
    await load(false, true);
  } catch (err) {
    ui.notify(err?.message || 'Could not copy the selected sessions.');
    restore();
    renderHistory();
  }
}

async function deleteSelected(btn) {
  const ids = Array.from(ui.selected);
  if (!ids.length) return;
  const noun = ids.length === 1 ? 'session' : 'sessions';
  try {
    await confirmDialog({
      title: `Delete ${ids.length} selected ${noun}?`,
      message: 'The saved time will be removed from your history and totals.',
      confirmText: 'Delete',
      danger: true,
      busyText: 'Deleting…',
      onConfirm: async () => {
        for (const id of ids) {
          await apiRequest(`/api/timer/sessions/${id}`, { method: 'DELETE' });
        }
        ui.notify(`Deleted ${ids.length} ${noun}`, 'success');
        ui.bulkMode = null;
        ui.selected.clear();
        await load(false, true);
      },
    });
  } catch (err) {
    ui.notify(err?.message || 'Could not delete the selected sessions.');
    renderHistory();
  }
}

async function logSession() {
  await openSessionDialog(null, async (payload) => {
    await apiRequest('/api/timer/sessions/manual', { method: 'POST', body: payload });
    if (!ui) return;
    ui.notify('Session added', 'success');
    await load(false, true);
  });
}

async function editSession(id) {
  const me = ui;
  const session = me ? me.items.find((s) => String(s.id) === String(id)) : null;
  if (!session) return;
  await openSessionDialog(session, async (payload) => {
    await apiRequest(`/api/timer/sessions/${id}`, {
      method: 'PATCH',
      body: { label: payload.label, durationSeconds: payload.durationSeconds, laps: payload.laps },
    });
    if (!ui) return;
    ui.notify('Session updated', 'success');
    await load(false, true);
  });
}

// Edit an existing session or log a finished one. Resolves with an API payload
// ({ label, mode, durationSeconds, plannedSeconds, laps }) or null on cancel.
// With onSubmit(payload), Save keeps the dialog open with a spinner until it
// finishes; if it throws, the message shows inside the dialog and nothing is lost.
function openSessionDialog(session, onSubmit = null) {
  const isNew = !session;
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'cl-confirm';
    const seconds = session
      ? Math.max(0, Math.floor(Number(session.actual_duration_seconds) || 0))
      : Math.max(60, Number(ui.plannedSeconds) || 25 * 60);
    overlay.innerHTML = `
      <div class="cl-confirm-backdrop" data-backdrop></div>
      <div class="cl-confirm-box timer-edit-box" role="dialog" aria-modal="true" aria-labelledby="timer-edit-title">
        <h3 class="cl-confirm-title" id="timer-edit-title">${isNew ? 'Log a session' : 'Edit session'}</h3>
        <div class="timer-edit-grid">
          <label><span>Label</span><input type="text" data-field="label" maxlength="120" placeholder="Focus session" /></label>
          <label><span>Mode</span>
            <select data-field="mode">
              <option value="timer">Countdown</option>
              <option value="stopwatch">Stopwatch</option>
            </select>
          </label>
          <label><span>Duration (min : sec)</span>
            <span class="timer-edit-duration">
              <input type="number" data-field="minutes" min="0" max="1440" inputmode="numeric" placeholder="min" aria-label="Minutes" />
              <input type="number" data-field="seconds" min="0" max="59" inputmode="numeric" placeholder="sec" aria-label="Seconds" />
            </span>
          </label>
          <div class="timer-laps-editor" data-laps-editor hidden>
            <span>Laps (optional)</span>
            <div data-laps-rows></div>
            <button type="button" class="btn btn-outline btn-sm timer-lap-add" data-add-lap>Add lap</button>
          </div>
          <p class="timer-edit-error" data-error hidden></p>
        </div>
        <div class="cl-confirm-actions">
          <button type="button" class="btn btn-outline" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${isNew ? 'Add session' : 'Save changes'}</button>
        </div>
      </div>`;

    const labelEl = overlay.querySelector('[data-field="label"]');
    const modeEl = overlay.querySelector('[data-field="mode"]');
    const minEl = overlay.querySelector('[data-field="minutes"]');
    const secEl = overlay.querySelector('[data-field="seconds"]');
    const lapsEditor = overlay.querySelector('[data-laps-editor]');
    const rowsEl = overlay.querySelector('[data-laps-rows]');
    const errorEl = overlay.querySelector('[data-error]');
    const saveBtn = overlay.querySelector('[data-save]');

    labelEl.value = session?.label || ui.label || '';
    modeEl.value = session?.mode === 'stopwatch' ? 'stopwatch' : 'timer';
    minEl.value = Math.floor(seconds / 60);
    secEl.value = seconds % 60;

    const addLapRow = (value = 0) => {
      const row = document.createElement('div');
      row.className = 'timer-lap-row';
      row.innerHTML = `
        <input type="number" min="0" max="1440" inputmode="numeric" data-lap-min aria-label="Lap minutes" placeholder="min" />
        <input type="number" min="0" max="59" inputmode="numeric" data-lap-sec aria-label="Lap seconds" placeholder="sec" />
        <button type="button" class="icon-btn" data-lap-remove aria-label="Remove lap">×</button>`;
      row.querySelector('[data-lap-min]').value = Math.floor(value / 60);
      row.querySelector('[data-lap-sec]').value = value % 60;
      rowsEl.appendChild(row);
    };

    const readLaps = () => Array.from(rowsEl.querySelectorAll('.timer-lap-row'))
      .map((row) => {
        const m = Math.max(0, Math.floor(Number(row.querySelector('[data-lap-min]').value) || 0));
        const s = Math.max(0, Math.floor(Number(row.querySelector('[data-lap-sec]').value) || 0));
        return m * 60 + s;
      })
      .filter((n) => n > 0);

    const syncLaps = () => { lapsEditor.hidden = modeEl.value !== 'stopwatch'; };

    (session?.laps || []).forEach((value) => addLapRow(value));
    syncLaps();
    modeEl.addEventListener('change', syncLaps);
    rowsEl.addEventListener('click', (e) => {
      const remove = e.target.closest('[data-lap-remove]');
      if (remove) remove.closest('.timer-lap-row').remove();
    });
    overlay.querySelector('[data-add-lap]').addEventListener('click', () => addLapRow(0));

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.classList.add('is-closing');
      setTimeout(() => overlay.remove(), 170);
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
      resolve(value);
    };

    let working = false;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!working) finish(null);
      }
    };

    saveBtn.addEventListener('click', async () => {
      if (working) return;
      const minutes = Math.max(0, Math.floor(Number(minEl.value) || 0));
      const secs = Math.max(0, Math.floor(Number(secEl.value) || 0));
      const durationSeconds = minutes * 60 + secs;
      if (durationSeconds <= 0) {
        errorEl.hidden = false;
        errorEl.textContent = 'Enter a duration longer than zero.';
        minEl.focus();
        return;
      }
      if (durationSeconds > 24 * 3600) {
        errorEl.hidden = false;
        errorEl.textContent = 'Sessions cannot be longer than 24 hours.';
        return;
      }
      const mode = modeEl.value === 'stopwatch' ? 'stopwatch' : 'timer';
      const payload = {
        label: labelEl.value.trim() || 'Focus session',
        mode,
        durationSeconds,
        plannedSeconds: mode === 'timer' ? durationSeconds : undefined,
        laps: mode === 'stopwatch' ? readLaps() : [],
      };
      if (typeof onSubmit !== 'function') {
        finish(payload);
        return;
      }
      working = true;
      errorEl.hidden = true;
      const cancelBtn = overlay.querySelector('[data-cancel]');
      if (cancelBtn) cancelBtn.disabled = true;
      const restore = setBusy(saveBtn, 'Saving…');
      try {
        await onSubmit(payload);
        finish(payload);
      } catch (err) {
        restore();
        if (cancelBtn) cancelBtn.disabled = false;
        working = false;
        errorEl.hidden = false;
        errorEl.textContent = err?.message || 'Could not save the session.';
      }
    });
    overlay.querySelector('[data-cancel]').addEventListener('click', () => { if (!working) finish(null); });
    overlay.querySelector('[data-backdrop]').addEventListener('click', () => { if (!working) finish(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    labelEl.focus({ preventScroll: true });
    labelEl.select();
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
  if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select, button, [role="dialog"], [role="alertdialog"]'))) return;
  const key = e.key.toLowerCase();
  if (key === ' ') {
    e.preventDefault();
    if (!ui.running) start();
    else step(ui.running.resumed_at ? 'pause' : 'resume');
  } else if (key === 's' && ui.running) step('complete');
  else if (key === 'r' && ui.running) step('cancel');
  else if (key === 'l' && ui.running && ui.running.mode === 'stopwatch' && ui.running.resumed_at) addLap();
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
          <h3 class="card-title">Timer</h3>
          <p class="card-subtitle">Space start/pause · L lap · S save · R discard</p>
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
        <div class="timer-lap-strip" id="timer-lap-strip" hidden>
          <button type="button" class="btn btn-outline btn-sm" data-action="lap" title="Record a lap (L)">Lap</button>
          <div class="timer-live-laps" id="timer-laps" aria-live="polite"></div>
        </div>
      </div>
    </div>

    <div class="timer-side">
      <div class="timer-stats is-loading" id="timer-stats" aria-busy="true"></div>
      <div class="card">
        <div class="card-header timer-history-head">
          <h3 class="card-title">Session History</h3>
          <div class="timer-history-actions" id="timer-history-actions"></div>
        </div>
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
  c.querySelector('[data-action="lap"]').addEventListener('click', addLap);
  c.querySelector('#timer-history').addEventListener('click', onHistoryClick);
  c.querySelector('#timer-history').addEventListener('change', onHistoryChange);
  c.querySelector('#timer-history-actions').addEventListener('click', onHistoryActionClick);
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
  renderLaps();
  renderStats();
  renderHistory();
}

function renderControls() {
  if (!ui) return;
  const c = ui.container;
  const r = ui.running;
  const main = c.querySelector('[data-action="main"]');
  if (ui.busy) {
    const spin = document.createElement('span');
    spin.className = 'cl-btn-spin';
    spin.setAttribute('aria-hidden', 'true');
    main.replaceChildren(spin, 'Loading…');
    main.dataset.clBusy = '1';
    delete main.dataset.rfLabel;
  } else {
    delete main.dataset.clBusy;
    const label = !r ? 'Start' : r.resumed_at ? 'Pause' : 'Resume';
    if (main.dataset.rfLabel !== label) {
      const hadLabel = Boolean(main.dataset.rfLabel);
      main.dataset.rfLabel = label;
      main.textContent = label;
      // Start/Pause/Resume morph: a quick spring press so the state change feels physical.
      if (hadLabel && !prefersReduced()) animate(main, { scale: [0.94, 1] }, SPRING);
    }
  }
  main.disabled = ui.busy || !ui.loaded;
  c.querySelector('[data-action="complete"]').disabled = ui.busy || !ui.loaded || !r;
  c.querySelector('[data-action="cancel"]').disabled = ui.busy || !ui.loaded || !r;
  const lap = c.querySelector('[data-action="lap"]');
  const strip = c.querySelector('#timer-lap-strip');
  if (strip) strip.hidden = ui.mode !== 'stopwatch' || !r;
  if (lap) lap.disabled = ui.busy || !r || !r.resumed_at;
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
  const running = Boolean(r && r.resumed_at);
  const wasRunning = ring.classList.contains('is-running');
  ring.classList.toggle('is-running', running);
  if (!wasLoading && wasRunning !== running && !prefersReduced()) {
    const center = c.querySelector('.timer-ring-center');
    if (center) {
      animate(center, running ? { scale: [0.96, 1] } : { scale: [1.02, 1] }, SPRING);
    }
  }
}

function renderLaps() {
  const el = ui && ui.container.querySelector('#timer-laps');
  if (!el) return;
  const laps = ui.running && Array.isArray(ui.running.laps) ? ui.running.laps : [];
  if (!laps.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = laps.map((sec, i) => `<span>Lap ${i + 1} · ${formatSplit(sec)}</span>`).join('');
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

function renderHistoryActions() {
  const el = ui.container.querySelector('#timer-history-actions');
  if (!el) return;
  if (!ui.loaded) {
    el.innerHTML = '';
    return;
  }
  const count = ui.selected.size;
  const total = ui.items.length;
  const allSelected = total > 0 && ui.items.every((s) => ui.selected.has(String(s.id)));
  if (ui.bulkMode === 'copy') {
    el.innerHTML = `
      <button type="button" class="btn btn-outline btn-sm" data-h-select-all>${allSelected ? 'Deselect All' : 'Select All'}</button>
      <button type="button" class="btn btn-primary btn-sm" data-h-copy-confirm ${count ? '' : 'disabled'}>Copy Selected (${count})</button>
      <button type="button" class="btn btn-ghost btn-sm" data-h-cancel>Cancel</button>`;
    return;
  }
  if (ui.bulkMode === 'delete') {
    el.innerHTML = `
      <button type="button" class="btn btn-outline btn-sm" data-h-select-all>${allSelected ? 'Deselect All' : 'Select All'}</button>
      <button type="button" class="btn btn-danger btn-sm" data-h-delete-confirm ${count ? '' : 'disabled'}>Delete Selected (${count})</button>
      <button type="button" class="btn btn-ghost btn-sm" data-h-cancel>Cancel</button>`;
    return;
  }
  el.innerHTML = `
    <button type="button" class="btn btn-outline btn-sm" data-h-copy-enter ${total ? '' : 'disabled'}>Copy</button>
    <button type="button" class="btn btn-outline btn-sm" data-h-delete-enter ${total ? '' : 'disabled'}>Delete</button>
    <button type="button" class="btn btn-primary btn-sm" data-h-log>+ Log session</button>`;
}

function syncSelectionUi() {
  const c = ui.container;
  const ids = ui.items.map((s) => String(s.id));
  const all = ids.length > 0 && ids.every((id) => ui.selected.has(id));
  const some = ui.selected.size > 0 && !all;
  const master = c.querySelector('[data-h-master]');
  if (master) {
    master.checked = all;
    master.indeterminate = some;
  }
  renderHistoryActions();
  c.querySelectorAll('tr[data-session-row]').forEach((tr) => {
    tr.classList.toggle('is-selected', ui.selected.has(String(tr.dataset.sessionRow)));
  });
}

function lapsLine(session) {
  const laps = Array.isArray(session.laps) ? session.laps : [];
  if (!laps.length) return '';
  const title = laps.map((sec, i) => `Lap ${i + 1}: ${formatSplit(sec)}`).join(' · ');
  return ` · <span class="timer-session-laps" title="${escapeHtml(title)}">${laps.length} ${laps.length === 1 ? 'lap' : 'laps'}</span>`;
}

function renderHistory() {
  const el = ui.container.querySelector('#timer-history');
  if (!ui.loaded) {
    el.classList.add('is-loading');
    el.setAttribute('aria-busy', 'true');
    const widths = ['62%', '48%', '74%', '55%'];
    el.innerHTML = `
      <table class="ledger-table timer-skel-table" aria-label="Loading session history">
        <thead><tr><th>Session</th><th>Started</th><th class="num">Duration</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          ${widths.map((w) => `
            <tr>
              <td><span class="timer-skel timer-skel-line" style="width:${w}"></span></td>
              <td><span class="timer-skel timer-skel-line timer-skel-date"></span></td>
              <td class="num"><span class="timer-skel timer-skel-line timer-skel-dur"></span></td>
              <td><span class="timer-skel timer-skel-line timer-skel-act"></span></td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    renderHistoryActions();
    return;
  }
  const wasLoading = el.classList.contains('is-loading');
  el.classList.remove('is-loading');
  el.removeAttribute('aria-busy');
  if (!ui.items.length) {
    ui.bulkMode = null;
    ui.selected.clear();
    el.innerHTML = `<div class="empty-state${wasLoading ? ' timer-fade-in' : ''}"><strong>No sessions yet</strong>Start the timer and your finished sessions will appear here.</div>`;
    renderHistoryActions();
    return;
  }

  // Selections that fell out of the list (deleted / reloaded) must not linger.
  if (ui.bulkMode) {
    const ids = new Set(ui.items.map((s) => String(s.id)));
    for (const id of Array.from(ui.selected)) if (!ids.has(id)) ui.selected.delete(id);
  }
  const bulk = Boolean(ui.bulkMode);
  const checkCol = bulk ? '<th class="col-check"><input type="checkbox" data-h-master aria-label="Select all sessions" /></th>' : '';
  el.innerHTML = `
    <table class="ledger-table${wasLoading ? ' timer-fade-in' : ''}">
      <thead><tr>${checkCol}<th>Session</th><th>Started</th><th class="num">Duration</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        ${ui.items.map((s) => {
          const id = String(s.id);
          const selected = ui.selected.has(id);
          return `
          <tr data-session-row="${escapeHtml(id)}"${selected ? ' class="is-selected"' : ''}>
            ${bulk ? `<td class="col-check"><input type="checkbox" data-row-cb="${escapeHtml(id)}"${selected ? ' checked' : ''} aria-label="Select session" /></td>` : ''}
            <td>
              <span class="timer-session-name">${escapeHtml(s.label || 'Untitled session')}</span>
              <span class="timer-session-meta">${s.mode === 'timer' ? 'Countdown' : 'Stopwatch'}${s.status !== 'completed' ? ' · <b class="is-discarded">Discarded</b>' : ''}${lapsLine(s)}</span>
            </td>
            <td class="col-date">${when(s.started_at)}</td>
            <td class="num">${duration(s.actual_duration_seconds)}</td>
            <td>${bulk ? '' : `<button type="button" class="btn btn-sm btn-outline" data-edit="${escapeHtml(id)}" aria-label="Edit session">Edit</button>`}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    ${ui.hasMore ? '<div class="timer-more"><button type="button" class="btn btn-sm btn-outline" data-more>Load more</button></div>' : ''}`;
  renderHistoryActions();
  if (bulk) syncSelectionUi();
}
