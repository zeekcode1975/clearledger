// ClearLedger — Games page. Tiny and dependency-free: the 3D engine is only fetched when Play is pressed
// (dynamic import of ./games/coin-stack.js, which in turn dynamic-imports Three.js and cannon-es).

const BEST_KEY = 'clearledger.coinstack.best';
let ui = null;

function readBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}

const ART = `
<svg viewBox="0 0 200 160" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="gmG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7cf72"/><stop offset="1" stop-color="#c98f25"/></linearGradient>
    <linearGradient id="gmS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef1f4"/><stop offset="1" stop-color="#aeb6c0"/></linearGradient>
    <linearGradient id="gmP" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a404b"/><stop offset="1" stop-color="#20242b"/></linearGradient>
  </defs>
  <rect x="48" y="132" width="104" height="18" rx="6" fill="url(#gmP)"/>
  <rect x="62" y="108" width="76" height="26" rx="4" fill="url(#gmP)"/>
  <rect x="52" y="86" width="96" height="22" rx="11" fill="url(#gmG)"/><ellipse cx="100" cy="86" rx="48" ry="10" fill="#f9d98a"/>
  <rect x="60" y="64" width="80" height="22" rx="11" fill="url(#gmS)"/><ellipse cx="100" cy="64" rx="40" ry="9" fill="#f3f5f7"/>
  <rect x="55" y="42" width="90" height="22" rx="11" fill="url(#gmG)"/><ellipse cx="100" cy="42" rx="45" ry="10" fill="#f9d98a"/>
  <rect x="66" y="22" width="68" height="20" rx="10" fill="url(#gmS)"/><ellipse cx="100" cy="22" rx="34" ry="8" fill="#f3f5f7"/>
</svg>`;

const NEON_ART = `
<svg viewBox="0 0 200 160" aria-hidden="true" focusable="false" fill="none" stroke="#6fe9ff" stroke-linecap="round">
  <path d="M10 150 82 62M190 150 118 62M4 120h192M26 96h148M52 76h96" opacity=".35"/>
  <path d="M30 140C70 100 165 125 150 92S60 92 92 62" stroke-width="7"/>
  <circle cx="70" cy="112" r="15" stroke-width="5"/><circle cx="125" cy="112" r="15" stroke-width="5"/>
  <path d="M70 112 88 92h25l12 20M92 92l12-14 14 6" stroke-width="5"/>
</svg>`;

export function destroyGamesView() {
  if (!ui) return;
  const me = ui;
  ui = null;
  me.disposed = true;
  try { me.controller?.destroy(); } catch (err) { console.warn('[games] destroy', err); }
  me.controller = null;
}

export function renderGamesView(container, notify = () => {}) {
  // Re-render requests while a game is running (e.g. clicking the sidebar item again) keep the game alive.
  if (ui && ui.container === container && container.contains(ui.root)) return;
  destroyGamesView();

  container.innerHTML = `
    <section class="games-view cl-fade-in" data-games-root>
      <div class="games-hub" data-games-hub>
        <article class="card games-card">
          <div class="games-card-art">${ART}</div>
          <div class="games-card-body">
            <div class="games-card-tags"><span class="games-tag">3D</span><span class="games-tag">Physics</span><span class="games-tag">Quick play</span></div>
            <h3>Coin Stack</h3>
            <p>Drop coins onto the pedestal and build the tallest tower you can. Three lives — every coin that topples off costs one.</p>
            <div class="games-card-foot">
              <span class="games-best">Best height: <b data-games-best>0</b></span>
              <button type="button" class="btn btn-emerald btn-lg" data-games-play>Play</button>
            </div>
          </div>
        </article>
        <article class="card games-card">
          <div class="games-card-art">${NEON_ART}</div>
          <div class="games-card-body">
            <div class="games-card-tags"><span class="games-tag">3D</span><span class="games-tag">Racing</span><span class="games-tag">Keyboard + touch</span></div>
            <h3>Neon 4 Circuit</h3>
            <p>Race light cycles around a glowing grid. Drift for mini-turbos, grab power-ups and beat five rivals over three laps.</p>
            <div class="games-card-foot">
              <span class="games-best">3 laps · 6 riders</span>
              <button type="button" class="btn btn-emerald btn-lg" data-games-neon>Play</button>
            </div>
          </div>
        </article>
      </div>
      <div class="games-stage hidden" data-games-stage></div>
    </section>`;

  const root = container.querySelector('[data-games-root]');
  const me = {
    container, root, notify,
    hub: root.querySelector('[data-games-hub]'),
    stage: root.querySelector('[data-games-stage]'),
    bestEl: root.querySelector('[data-games-best]'),
    playBtn: root.querySelector('[data-games-play]'),
    controller: null, loading: false, disposed: false,
  };
  ui = me;
  me.bestEl.textContent = String(readBest());

  me.playBtn.addEventListener('click', () => play(me));
  root.querySelector('[data-games-neon]').addEventListener('click', () => playNeon(me));
}

// Neon 4 is a full standalone page, so it runs in an iframe: its styles, keys and GPU use stay isolated.
function playNeon(me) {
  if (me.disposed || me.controller || me.loading) return;
  me.hub.classList.add('hidden');
  me.stage.classList.remove('hidden');
  me.stage.innerHTML = `
    <div class="games-frame-bar">
      <button type="button" class="btn" data-neon-exit>← Back to games</button>
      <button type="button" class="btn" data-neon-full>Fullscreen</button>
    </div>
    <iframe class="games-frame" src="/games/neon4/index.html" title="Neon 4 Circuit" allow="autoplay; fullscreen"></iframe>`;
  const frame = me.stage.querySelector('iframe');
  me.controller = { destroy: () => frame.remove() };
  frame.addEventListener('load', () => frame.focus());
  me.stage.querySelector('[data-neon-exit]').addEventListener('click', () => backToHub(me));
  me.stage.querySelector('[data-neon-full]').addEventListener('click', () => {
    frame.requestFullscreen?.().then(() => frame.focus()).catch(() => me.notify('Fullscreen is not available here.', 'error'));
  });
}

async function play(me) {
  if (me.disposed || me.controller || me.loading) return;
  me.loading = true;
  me.hub.classList.add('hidden');
  me.stage.classList.remove('hidden');
  me.stage.innerHTML = '<div class="cg-root"><div class="cg-overlay"><div class="cg-card" role="status"><div class="cg-spinner" aria-hidden="true"></div><p class="cg-title">Loading game…</p></div></div></div>';
  try {
    // Lazy: the 3D code (and Three.js behind it) is fetched here, never on app boot.
    const mod = await import('./games/coin-stack.js');
    if (me.disposed) return;                       // user left the Games page while it was loading
    me.stage.innerHTML = '';                       // drop the loading placeholder before the game mounts
    me.controller = mod.mountCoinStack(me.stage, { bestKey: BEST_KEY, onExit: () => backToHub(me) });
  } catch (err) {
    console.warn('[games] could not start Coin Stack', err);
    if (!me.disposed) {
      me.notify('Could not load the game. Please try again.', 'error');
      backToHub(me);
    }
  } finally {
    me.loading = false;
  }
}

function backToHub(me) {
  if (me.disposed) return;
  try { me.controller?.destroy(); } catch (err) { console.warn('[games] destroy', err); }
  me.controller = null;
  me.stage.innerHTML = '';
  me.stage.classList.add('hidden');
  me.hub.classList.remove('hidden');
  me.bestEl.textContent = String(readBest());
  me.playBtn.focus({ preventScroll: true });
}
