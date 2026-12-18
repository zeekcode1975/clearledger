/*
 * ClearLedger — Coin Stack (3D)
 * ---------------------------------------------------------------------------
 * The ONLY file that references Three.js and cannon-es. Both are pulled in with
 * dynamic import() inside mountCoinStack(), so nothing is fetched until the
 * game is actually opened (and only after the WebGL2 check passes).
 *
 * Bare specifiers ("three", "three/addons/", "cannon-es") are resolved by the
 * <script type="importmap"> in index.html (or the inline one in the standalone
 * test page). Pinned: three@0.170.0, cannon-es@0.20.0.
 *
 * API:  const game = mountCoinStack(containerEl, { onExit, bestKey });
 *       game.ready    -> Promise that settles when the scene is built
 *       game.destroy()-> removes DOM + listeners, cancels RAF, disposes GPU
 */

// ---- tuning constants (world units; 1 unit ≈ a coin diameter) -------------
const T = 0.12;                 // coin thickness
const H = T / 2;
const RECESS = 0.02;            // depth of the coin's recessed field
const PED_R = 1.15;             // physics radius of the pedestal top
const FLOOR_Y = -1.6;
const FALL_Y = -0.35;           // below this a coin counts as lost
const CURSOR_MAX = 1.5;         // how far the drop cursor can reach from centre
const HOVER_GAP = 1.5;          // drop height above the stack
const LIVES = 3;
const MAX_DT = 1 / 20;          // frame delta cap so physics never explodes
const STEP = 1 / 90;            // fixed physics step
const REDUCED_MAX_COINS = 30;   // reduced-motion camera is static, so cap height
const GRAVITY = -16;

const DENOMS = [
  { id: 'gold',   name: 'Gold',   r: 0.72, color: 0xf3bf4e, rough: 0.27, w: 0.40 },
  { id: 'silver', name: 'Silver', r: 0.62, color: 0xdfe4ea, rough: 0.30, w: 0.35 },
  { id: 'bronze', name: 'Bronze', r: 0.82, color: 0xd7875a, rough: 0.34, w: 0.25 },
];

// ---------------------------------------------------------------------------
// Pure helpers (no Three.js needed)
// ---------------------------------------------------------------------------

/** Round the corners of a [r, y] polyline with arcs. radius: number | number[] */
export function filleted(points, radius, seg = 8) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const r = Array.isArray(radius) ? radius[i] : radius;
    if (i === 0 || i === points.length - 1 || !r) { out.push(points[i]); continue; }
    const P = points[i], A = points[i - 1], B = points[i + 1];
    let ux = A[0] - P[0], uy = A[1] - P[1], vx = B[0] - P[0], vy = B[1] - P[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    ux /= lu; uy /= lu; vx /= lv; vy /= lv;
    const alpha = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (alpha < 1e-3 || Math.abs(Math.PI - alpha) < 1e-3) { out.push(P); continue; }
    let rr = r;
    let d = rr / Math.tan(alpha / 2);
    const dmax = Math.min(lu, lv) * 0.49;
    if (d > dmax) { d = dmax; rr = d * Math.tan(alpha / 2); }
    let bx = ux + vx, by = uy + vy;
    const lb = Math.hypot(bx, by); bx /= lb; by /= lb;
    const dc = rr / Math.sin(alpha / 2);
    const C = [P[0] + bx * dc, P[1] + by * dc];
    const T1 = [P[0] + ux * d, P[1] + uy * d];
    const T2 = [P[0] + vx * d, P[1] + vy * d];
    const a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
    const a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
    let da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let s = 0; s <= seg; s++) {
      const a = a1 + (da * s) / seg;
      out.push([C[0] + Math.cos(a) * rr, C[1] + Math.sin(a) * rr]);
    }
  }
  return out;
}

export function coinProfile(R) {
  const field = H - RECESS;
  return filleted(
    [[0, -H], [R, -H], [R, H], [R * 0.87, H], [R * 0.87, field], [0, field]],
    [0, 0.034, 0.034, 0.009, 0.009, 0],
    6,
  );
}

export function pedestalProfile() {
  const f = FLOOR_Y;
  return filleted(
    [
      [0, f], [1.72, f], [1.72, f + 0.24], [1.1, f + 0.24], [1.1, -0.2], [1.2, -0.2], [1.2, 0],
      [1.06, 0], [1.06, -0.014], [1.0, -0.014], [1.0, 0], [0, 0],
    ],
    [0, 0.06, 0.06, 0.05, 0.05, 0.03, 0.07, 0.006, 0.005, 0.005, 0.006, 0],
    8,
  );
}

export function webgl2Supported() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function readBest(key) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
function writeBest(key, v) {
  try { localStorage.setItem(key, String(v)); } catch { /* private mode */ }
}

const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';
const ICON_EXIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const FALLBACK_ART = `
<svg class="cg-fallback-art" viewBox="0 0 200 160" role="img" aria-label="Illustration of a stack of coins">
  <defs>
    <linearGradient id="cgfG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7cf72"/><stop offset="1" stop-color="#c98f25"/></linearGradient>
    <linearGradient id="cgfS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef1f4"/><stop offset="1" stop-color="#aeb6c0"/></linearGradient>
  </defs>
  <ellipse cx="100" cy="142" rx="62" ry="9" fill="#000" opacity=".25"/>
  <g>
    <rect x="48" y="104" width="104" height="26" rx="13" fill="url(#cgfG)"/><ellipse cx="100" cy="104" rx="52" ry="12" fill="#f9d98a"/>
    <rect x="58" y="80" width="84" height="24" rx="12" fill="url(#cgfS)"/><ellipse cx="100" cy="80" rx="42" ry="10" fill="#f3f5f7"/>
    <rect x="52" y="56" width="96" height="24" rx="12" fill="url(#cgfG)"/><ellipse cx="100" cy="56" rx="48" ry="11" fill="#f9d98a"/>
    <rect x="64" y="34" width="72" height="22" rx="11" fill="url(#cgfS)"/><ellipse cx="100" cy="34" rx="36" ry="9" fill="#f3f5f7"/>
  </g>
</svg>`;

// ---------------------------------------------------------------------------
// Public mount
// ---------------------------------------------------------------------------
export function mountCoinStack(container, options = {}) {
  const opts = { onExit: null, bestKey: 'clearledger.coinstack.best', ...options };
  let destroyed = false;
  let engine = null;            // set once Three.js is loaded and the scene exists
  let sceneReady = false;       // true once the first frame can be scheduled
  const listeners = [];
  const on = (target, ev, fn, o) => {
    target.addEventListener(ev, fn, o);
    listeners.push([target, ev, fn, o]);
  };

  // ---- DOM ----------------------------------------------------------------
  const root = document.createElement('div');
  root.className = 'cg-root';
  root.tabIndex = 0;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Coin Stack, a 3D game. Move the cursor to aim, press Space or tap to drop a coin, Escape pauses or exits.');
  root.innerHTML = `
    <div class="cg-stage" data-cg="stage"></div>
    <div class="cg-vignette" aria-hidden="true"></div>
    <div class="cg-hud" data-cg="hud" hidden>
      <div class="cg-stat"><span class="cg-stat-label">Height</span><span class="cg-stat-value" data-cg="height">0</span></div>
      <div class="cg-stat"><span class="cg-stat-label">Best</span><span class="cg-stat-value" data-cg="best">0</span></div>
      <div class="cg-stat"><span class="cg-stat-label">Lives</span><span class="cg-lives" data-cg="lives" role="img" aria-label="Lives left"></span></div>
      <div class="cg-stat cg-next"><span class="cg-stat-label">Next</span><span class="cg-next-chip" data-cg="next"></span></div>
      <div class="cg-hud-spacer"></div>
      <button type="button" class="cg-icon-btn" data-cg="pause" aria-label="Pause (P)">${ICON_PAUSE}</button>
      <button type="button" class="cg-icon-btn" data-cg="exit" aria-label="Exit game (Esc)">${ICON_EXIT}</button>
    </div>
    <div class="cg-overlay" data-cg="overlay" hidden></div>
    <div class="cg-sr" data-cg="live" aria-live="polite" role="status"></div>`;
  container.appendChild(root);
  const $ = (name) => root.querySelector(`[data-cg="${name}"]`);
  const stage = $('stage');
  const hudEl = $('hud');
  const overlay = $('overlay');
  const live = $('live');

  let state = 'loading';       // loading | ready | playing | paused | over | error
  let best = readBest(opts.bestKey);
  let lives = LIVES;
  let heightCoins = 0;
  let runBest = 0;
  let pausedBy = 'user';

  const announce = (msg) => { live.textContent = ''; live.textContent = msg; };

  function renderLives() {
    const el = $('lives');
    el.innerHTML = Array.from({ length: LIVES }, (_, i) => `<i class="${i < lives ? 'on' : ''}"></i>`).join('');
    el.setAttribute('aria-label', `Lives left: ${lives} of ${LIVES}`);
  }
  function renderHud() {
    $('height').textContent = String(heightCoins);
    $('best').textContent = String(Math.max(best, runBest));
    renderLives();
  }

  function setOverlay(kind, data = {}) {
    if (kind === 'none') { overlay.hidden = true; overlay.innerHTML = ''; return; }
    let html = '';
    if (kind === 'loading') {
      html = `<div class="cg-card"><div class="cg-spinner" aria-hidden="true"></div><p class="cg-title">Loading 3D engine…</p></div>`;
    } else if (kind === 'ready') {
      html = `<div class="cg-card" role="dialog" aria-labelledby="cg-t">
        <h2 class="cg-title" id="cg-t">Coin Stack</h2>
        <p class="cg-copy">Aim over the pedestal and drop coins. Stack them as high as you can — every coin that falls off costs a life.</p>
        <ul class="cg-keys"><li><b>Move</b> mouse, drag, or arrow keys / WASD</li><li><b>Drop</b> click, tap, or Space</li><li><b>Pause</b> P · <b>Esc</b> pauses, then exits</li></ul>
        <div class="cg-row"><button type="button" class="cg-primary" data-act="play">Play</button><button type="button" class="cg-ghost" data-act="exit">Exit</button></div></div>`;
    } else if (kind === 'paused') {
      html = `<div class="cg-card" role="dialog" aria-labelledby="cg-t">
        <h2 class="cg-title" id="cg-t">Paused</h2>
        <p class="cg-copy">${data.auto ? 'Paused because the tab lost focus.' : 'Take your time.'} Press Esc again to exit.</p>
        <div class="cg-row"><button type="button" class="cg-primary" data-act="resume">Resume</button><button type="button" class="cg-ghost" data-act="exit">Exit</button></div></div>`;
    } else if (kind === 'over') {
      html = `<div class="cg-card" role="dialog" aria-labelledby="cg-t">
        <h2 class="cg-title" id="cg-t">${data.capped ? 'Skyscraper!' : 'Stack toppled'}</h2>
        <p class="cg-score"><span>${esc(runBest)}</span> coins high</p>
        <p class="cg-copy">${data.record ? 'New personal best!' : `Personal best: ${esc(Math.max(best, runBest))}`}</p>
        <div class="cg-row"><button type="button" class="cg-primary" data-act="again">Play again</button><button type="button" class="cg-ghost" data-act="exit">Exit</button></div></div>`;
    } else if (kind === 'error') {
      html = `<div class="cg-card cg-fallback" role="alert">${FALLBACK_ART}
        <h2 class="cg-title">${esc(data.title || '3D mode unavailable')}</h2>
        <p class="cg-copy">${esc(data.message || '')}</p>
        <div class="cg-row"><button type="button" class="cg-primary" data-act="exit">Back</button></div></div>`;
    }
    overlay.innerHTML = html;
    overlay.hidden = false;
    overlay.querySelector('.cg-primary')?.focus({ preventScroll: true });
  }

  on(overlay, 'click', (e) => {
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'play') startRun();
    else if (act === 'again') startRun();
    else if (act === 'resume') resume();
    else if (act === 'exit') exit();
  });
  on($('pause'), 'click', () => { if (state === 'playing') pause('user'); });
  on($('exit'), 'click', () => exit());

  function exit() {
    if (destroyed) return;
    if (typeof opts.onExit === 'function') opts.onExit();
    else destroy();
  }

  // Escape must work even while loading or after an error (before the engine's own key handler exists).
  on(document, 'keydown', (e) => {
    if (e.key !== 'Escape' || (state !== 'loading' && state !== 'error')) return;
    const t = e.target;
    if (t && t !== document.body && t !== document.documentElement && !root.contains(t)) return;
    e.preventDefault();
    exit();
  });
  root.focus({ preventScroll: true });

  // These are replaced once the engine exists.
  let startRun = () => {};
  let pause = () => {};
  let resume = () => {};

  function showFallback(kind, err) {
    state = 'error';
    hudEl.hidden = true;
    if (err) console.warn('[coin-stack]', err);
    setOverlay('error', kind === 'webgl2'
      ? { title: '3D mode needs WebGL 2', message: 'This browser or device can’t run WebGL 2, so the 3D game is switched off. Everything else in ClearLedger works as usual.' }
      : { title: 'Couldn’t load the 3D engine', message: 'The 3D library didn’t download (offline or blocked network). Check your connection and open the game again.' });
  }

  // ---- bootstrap ----------------------------------------------------------
  async function init() {
    if (!webgl2Supported()) { showFallback('webgl2'); return; }
    setOverlay('loading');
    let mods;
    try {
      // The only dynamic imports of the 3D stack in the whole app.
      const [THREE, ec, rp, ub, op, sm, re, CANNON] = await Promise.all([
        import('three'),
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
        import('three/addons/postprocessing/SMAAPass.js'),
        import('three/addons/environments/RoomEnvironment.js'),
        import('cannon-es'),
      ]);
      mods = {
        THREE, CANNON,
        EffectComposer: ec.EffectComposer, RenderPass: rp.RenderPass,
        UnrealBloomPass: ub.UnrealBloomPass, OutputPass: op.OutputPass,
        SMAAPass: sm.SMAAPass, RoomEnvironment: re.RoomEnvironment,
      };
    } catch (err) {
      if (!destroyed) showFallback('load', err);
      return;
    }
    if (destroyed) return;
    try {
      engine = buildEngine(mods);
    } catch (err) {
      engine?.dispose?.();
      engine = null;
      if (!destroyed) showFallback('webgl2', err);
    }
  }

  // ---------------------------------------------------------------------------
  function buildEngine({ THREE, CANNON, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, SMAAPass, RoomEnvironment }) {
    const disposables = [];
    const track = (o) => { disposables.push(o); return o; };
    let renderer = null;
    try {

    const coarse = window.matchMedia('(pointer: coarse)').matches || Math.min(stage.clientWidth || 9999, window.innerWidth) < 700;
    const SHADOW_SIZE = coarse ? 1024 : 2048;
    const MSAA_SAMPLES = coarse ? 2 : 4;
    const MAX_PR = 2;
    const getPR = () => Math.max(1, Math.min(window.devicePixelRatio || 1, MAX_PR));

    const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = mqReduce.matches;
    on(mqReduce, 'change', (e) => { reduced = e.matches; snapCamera(); request(); });

    // ---- renderer ----------------------------------------------------------
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    renderer.setPixelRatio(getPR());
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x0e1014, 1);
    const canvas = renderer.domElement;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D scene: a pedestal with a stack of coins');
    stage.appendChild(canvas);

    on(canvas, 'webglcontextlost', (e) => {
      e.preventDefault();
      state = 'error';
      cancelAnimationFrame(raf); raf = 0;
      hudEl.hidden = true;
      setOverlay('error', { title: 'Graphics context lost', message: 'The browser reclaimed the GPU for another task. Exit and reopen the game to continue.' });
    });

    // ---- scene -------------------------------------------------------------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1014);
    scene.fog = new THREE.Fog(0x0e1014, 15, 36);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 80);
    const TAN = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

    // Environment: procedural studio, PMREM-filtered at runtime (no HDR file).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    track(envRT);
    roomEnv.dispose();
    pmrem.dispose();
    const envMap = envRT.texture;
    scene.environment = envMap;
    scene.environmentIntensity = 0.9;

    // Key light with soft shadows + a subtle cool fill
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 2, far: 26 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 3;            // used if you switch to VSMShadowMap; PCFSoft ignores it
    key.target.position.set(0, 0.4, 0);
    scene.add(key, key.target);

    const fill = new THREE.DirectionalLight(0xcfe0ff, 0.55);
    fill.position.set(-6, 3.5, 5);
    scene.add(fill);

    // ---- materials ---------------------------------------------------------
    const stdEnv = { envMap };
    const pedMat = track(new THREE.MeshPhysicalMaterial({ color: 0x2b2f37, metalness: 0.2, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.25, envMapIntensity: 0.8, ...stdEnv }));
    const brassMat = track(new THREE.MeshPhysicalMaterial({ color: 0xc89b4a, metalness: 1, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.2, envMapIntensity: 1, ...stdEnv }));
    const floorMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1d23, metalness: 0, roughness: 0.62, envMapIntensity: 0.35, ...stdEnv }));

    // ---- geometry ----------------------------------------------------------
    const lathe = (profile, segs) => track(new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), segs));

    const pedestal = new THREE.Mesh(lathe(pedestalProfile(), 128), pedMat);
    pedestal.castShadow = true; pedestal.receiveShadow = true;
    scene.add(pedestal);

    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(1.1, 0.03, 32, 192)), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.46;
    ring.castShadow = true;
    scene.add(ring);

    const floor = new THREE.Mesh(track(new THREE.CircleGeometry(40, 96)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    scene.add(floor);

    // Soft contact shadow under the plinth (1024px radial alpha map)
    const cvs = document.createElement('canvas');
    cvs.width = cvs.height = 1024;
    const g2 = cvs.getContext('2d');
    const grad = g2.createRadialGradient(512, 512, 0, 512, 512, 512);
    grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0)');
    g2.fillStyle = grad; g2.fillRect(0, 0, 1024, 1024);
    const blobTex = track(new THREE.CanvasTexture(cvs));
    const blobMat = track(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1, metalness: 0, transparent: true, opacity: 0.7, alphaMap: blobTex, depthWrite: false }));
    const blob = new THREE.Mesh(track(new THREE.PlaneGeometry(8, 8)), blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = FLOOR_Y + 0.004;
    scene.add(blob);

    // Coin denominations: shared geometry + material + physics shape
    const field = H - RECESS;
    const starShape = (R) => {
      const outer = R * 0.36, inner = outer * 0.46;
      const s = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? inner : outer;
        const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
        if (i) s.lineTo(x, y); else s.moveTo(x, y);
      }
      s.closePath();
      return s;
    };
    const denoms = DENOMS.map((d) => {
      const starGeo = track(new THREE.ExtrudeGeometry(starShape(d.r), { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.006, bevelSegments: 3, curveSegments: 4 }));
      starGeo.rotateX(-Math.PI / 2);
      return {
        ...d,
        geo: lathe(coinProfile(d.r), 64),
        starGeo,
        mat: track(new THREE.MeshPhysicalMaterial({ color: d.color, metalness: 1, roughness: d.rough, clearcoat: 0.5, clearcoatRoughness: 0.15, envMapIntensity: 1.1, ...stdEnv })),
      };
    });
    const pickDenom = () => {
      let r = Math.random(), acc = 0;
      for (const d of denoms) { acc += d.w; if (r <= acc) return d; }
      return denoms[0];
    };
    const makeCoin = (d) => {
      const m = new THREE.Mesh(d.geo, d.mat);
      m.castShadow = true; m.receiveShadow = true;
      const star = new THREE.Mesh(d.starGeo, d.mat);
      star.position.y = field + 0.003;
      star.receiveShadow = true;
      m.add(star);
      return m;
    };

    // Aim guides (emissive but dim: they must not trigger bloom)
    const guideMat = track(new THREE.MeshStandardMaterial({ color: 0xffe3a3, emissive: 0xffc861, emissiveIntensity: 0.35, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.6 }));
    const guide = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.012, 1, 48, 1, true)), guideMat);
    const landMat = track(new THREE.MeshStandardMaterial({ color: 0xffe3a3, emissive: 0xffc861, emissiveIntensity: 0.4, transparent: true, opacity: 0.5, depthWrite: false, roughness: 0.6, side: THREE.DoubleSide }));
    const landRing = new THREE.Mesh(track(new THREE.RingGeometry(0.93, 1, 96)), landMat);
    landRing.rotation.x = -Math.PI / 2;
    guide.visible = landRing.visible = false;
    scene.add(guide, landRing);

    // ---- physics -----------------------------------------------------------
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
    world.allowSleep = true;
    world.solver.iterations = 14;
    const mCoin = new CANNON.Material('coin');
    const mStatic = new CANNON.Material('static');
    world.addContactMaterial(new CANNON.ContactMaterial(mCoin, mCoin, { friction: 0.6, restitution: 0.02, contactEquationRelaxation: 3 }));
    world.addContactMaterial(new CANNON.ContactMaterial(mCoin, mStatic, { friction: 0.75, restitution: 0.05, contactEquationRelaxation: 3 }));
    const pedBody = new CANNON.Body({ mass: 0, material: mStatic });
    pedBody.addShape(new CANNON.Cylinder(PED_R, PED_R, 1.7, 32));
    pedBody.position.set(0, -0.85, 0);
    world.addBody(pedBody);
    const floorBody = new CANNON.Body({ mass: 0, material: mStatic });
    floorBody.addShape(new CANNON.Plane());
    floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    floorBody.position.set(0, FLOOR_Y, 0);
    world.addBody(floorBody);

    // ---- post-processing ---------------------------------------------------
    // MSAA render target (the composer renders off-screen, so renderer antialias
    // alone would not smooth geometry) + SMAA as the final pass.
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: MSAA_SAMPLES });
    const composer = new EffectComposer(renderer, rt);
    const renderPass = track(new RenderPass(scene, camera));
    composer.addPass(renderPass);
    const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.18, 0.45, 0.95);   // low strength, high threshold
    composer.addPass(bloom);
    const outPass = track(new OutputPass());                                       // ACES + sRGB
    composer.addPass(outPass);
    const smaa = new SMAAPass(2, 2);
    composer.addPass(smaa);
    track(rt); track(bloom); track(smaa);

    // ---- game state --------------------------------------------------------
    let coins = [];
    const parkedQueue = [];
    let held = null;
    let nextD = pickDenom();
    let nextDropAt = 0;
    let lastLoss = -10;
    let topSettled = 0;
    let smoothTop = 0;
    let downgraded = false, slowT = 0, emaDt = 1 / 60;
    let now = 0, last = 0, raf = 0;
    const cursor = new THREE.Vector2(0, 0);       // x, z (smoothed)
    const target = new THREE.Vector2(0, 0);       // x, z (desired)
    const ndc = new THREE.Vector2();
    const keys = new Set();
    let inputMode = 'pointer', havePointer = false, pointerDown = false;
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const cam = { ty: 0.9, halfH: 2.8, elev: 0.43, az: 0.32 };
    let aspect = 1;

    const hoverY = () => topSettled + HOVER_GAP;

    function nextChip() {
      const el = $('next');
      const hex = `#${nextD.color.toString(16).padStart(6, '0')}`;
      el.innerHTML = `<i style="background:${hex}"></i>${esc(nextD.name)}`;
    }

    function spawnHeld() {
      const d = nextD;
      nextD = pickDenom();
      nextChip();
      const mesh = makeCoin(d);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.position.set(cursor.x, hoverY(), cursor.y);
      mesh.scale.setScalar(reduced ? 1 : 0.01);
      scene.add(mesh);
      held = { mesh, d, t0: now };
    }

    function clearHeld() {
      if (!held) return;
      scene.remove(held.mesh);
      held = null;
      guide.visible = landRing.visible = false;
    }

    function drop() {
      if (state !== 'playing' || !held || now < nextDropAt) return;
      const { mesh, d } = held;
      mesh.scale.setScalar(1);
      const body = new CANNON.Body({ mass: 1, material: mCoin, linearDamping: 0.01, angularDamping: 0.3 });
      body.addShape(new CANNON.Cylinder(d.r, d.r, T, 20));
      body.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
      body.quaternion.set(mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w);
      body.angularVelocity.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
      body.allowSleep = true;
      body.sleepSpeedLimit = 0.12;
      body.sleepTimeLimit = 0.5;
      world.addBody(body);
      coins.push({ mesh, body, d, fallen: false, parked: false });
      held = null;
      guide.visible = landRing.visible = false;
      nextDropAt = now + 0.55;
      request();
    }

    function parkCoin(c) {
      world.removeBody(c.body);
      c.parked = true;
      parkedQueue.push(c);
      while (parkedQueue.length > 10) {
        const old = parkedQueue.shift();
        scene.remove(old.mesh);
        coins = coins.filter((x) => x !== old);
      }
    }

    function loseLife() {
      if (now - lastLoss < 1.5 || state !== 'playing') return;
      lastLoss = now;
      lives -= 1;
      announce(lives > 0 ? `Coin lost. ${lives} ${lives === 1 ? 'life' : 'lives'} left.` : 'Last coin lost.');
      renderHud();
      if (lives <= 0) endRun(false);
    }

    function endRun(capped) {
      state = 'over';
      clearHeld();
      const record = runBest > best;
      if (record) { best = runBest; writeBest(opts.bestKey, best); }
      renderHud();
      setOverlay('over', { record, capped });
      announce(`Game over. Final height ${runBest} coins.`);
      request();
    }

    function resetScene() {
      for (const c of coins) { if (!c.parked) world.removeBody(c.body); scene.remove(c.mesh); }
      coins = []; parkedQueue.length = 0;
      clearHeld();
      topSettled = 0; smoothTop = 0; heightCoins = 0; runBest = 0; lives = LIVES; lastLoss = -10;
      cursor.set(0, 0); target.set(0, 0);
    }

    startRun = () => {
      resetScene();
      state = 'playing';
      nextD = pickDenom();
      nextDropAt = now + 0.3;
      hudEl.hidden = false;
      setOverlay('none');
      renderHud();
      spawnHeld();
      snapCamera();
      root.focus({ preventScroll: true });
      announce('Game started.');
      last = 0;
      request();
    };
    pause = (by) => {
      if (state !== 'playing') return;
      pausedBy = by;
      state = 'paused';
      cancelAnimationFrame(raf); raf = 0;
      setOverlay('paused', { auto: by === 'auto' });
    };
    resume = () => {
      if (state !== 'paused') return;
      state = 'playing';
      setOverlay('none');
      root.focus({ preventScroll: true });
      last = 0;
      request();
    };

    // ---- camera ------------------------------------------------------------
    function camGoal() {
      if (reduced) return { ty: 1.75, halfH: 3.9, elev: 0.36, az: 0.3 };
      const k = Math.min(1, smoothTop / 3.6);
      const idle = state === 'playing' ? 0 : 0.1 * Math.sin(now * 0.3);
      return { ty: 0.55 + smoothTop * 0.62, halfH: 2.8 + smoothTop * 0.12, elev: 0.43 - 0.2 * k, az: 0.32 + idle };
    }
    function placeCamera() {
      const dist = Math.max(cam.halfH / TAN, 3.6 / (TAN * aspect));
      camera.position.set(
        Math.sin(cam.az) * Math.cos(cam.elev) * dist,
        cam.ty + Math.sin(cam.elev) * dist,
        Math.cos(cam.az) * Math.cos(cam.elev) * dist,
      );
      camera.lookAt(0, cam.ty, 0);
      camera.updateMatrixWorld();
    }
    function snapCamera() { Object.assign(cam, camGoal()); placeCamera(); }
    function easeCamera(dt) {
      const g = camGoal();
      const a = reduced ? 1 : 1 - Math.exp(-dt * 2.6);
      cam.ty = lerp(cam.ty, g.ty, a); cam.halfH = lerp(cam.halfH, g.halfH, a);
      cam.elev = lerp(cam.elev, g.elev, a); cam.az = lerp(cam.az, g.az, a);
      placeCamera();
    }

    // ---- sizing ------------------------------------------------------------
    function resize() {
      if (destroyed) return;
      const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
      const pr = getPR();
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      aspect = w / h;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      placeCamera();
      if (state === 'paused' || !raf) renderOnce();
      request();
    }
    const ro = new ResizeObserver(() => resize());
    ro.observe(stage);
    on(window, 'orientationchange', () => setTimeout(resize, 120));

    function renderOnce() { if (!destroyed) composer.render(0); }

    // ---- input -------------------------------------------------------------
    function pointerAim(e) {
      const r = stage.getBoundingClientRect();
      ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      ndc.y = -((e.clientY - r.top) / r.height) * 2 + 1 + (e.pointerType === 'touch' ? 0.16 : 0); // lift above the finger
      havePointer = true; inputMode = 'pointer';
      request();
    }
    on(stage, 'pointermove', (e) => { if (e.pointerType === 'mouse' || pointerDown) pointerAim(e); });
    on(stage, 'pointerdown', (e) => {
      if (e.button > 0) return;
      pointerDown = true;
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      pointerAim(e);
      root.focus({ preventScroll: true });
      if (e.pointerType === 'mouse') drop();
    });
    const endPointer = (e) => {
      if (!pointerDown) return;
      pointerDown = false;
      if (e.type === 'pointerup' && e.pointerType !== 'mouse') { pointerAim(e); drop(); }
    };
    on(stage, 'pointerup', endPointer);
    on(stage, 'pointercancel', endPointer);
    on(stage, 'contextmenu', (e) => e.preventDefault());

    const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
    on(document, 'keydown', (e) => {
      const t = e.target;
      if (t && t !== document.body && t !== document.documentElement && !root.contains(t)) return; // never steal keys from chat inputs etc.
      if (e.key === 'Escape') {
        e.preventDefault();
        if (state === 'playing') pause('user'); else exit();
        return;
      }
      if (e.code === 'KeyP' && (state === 'playing' || state === 'paused')) {
        e.preventDefault();
        if (state === 'playing') pause('user'); else resume();
        return;
      }
      if (state !== 'playing') return;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) drop(); return; }
      if (MOVE_KEYS.includes(e.code)) { e.preventDefault(); keys.add(e.code); inputMode = 'key'; request(); }
    });
    on(document, 'keyup', (e) => { keys.delete(e.code); });
    const autoPause = () => { if (state === 'playing') pause('auto'); };
    on(document, 'visibilitychange', () => { if (document.hidden) autoPause(); });
    on(window, 'blur', autoPause);

    // ---- frame loop --------------------------------------------------------
    function request() {
      if (destroyed || raf || !sceneReady || state === 'paused' || state === 'error') return;
      raf = requestAnimationFrame(frame);
    }

    function frame(ts) {
      raf = 0;
      if (destroyed) return;
      now = ts / 1000;
      const raw = last ? Math.min(now - last, 0.25) : 1 / 60;
      last = now;
      const dt = Math.min(raw, MAX_DT);
      const busy = update(dt, raw);
      composer.render(dt);
      if (state === 'paused' || state === 'error') return;
      if (!reduced || busy) request(); else last = 0;
    }

    function update(dt, raw) {
      let busy = false;

      // keyboard cursor movement (camera-relative)
      if (state === 'playing' && keys.size) {
        const dx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
        const dz = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
        const sp = 2.4 * dt;
        target.x += (dx * Math.cos(cam.az) + dz * Math.sin(cam.az)) * sp;
        target.y += (-dx * Math.sin(cam.az) + dz * Math.cos(cam.az)) * sp;
        busy = true;
      }

      // pointer -> world position on the hover plane
      if (inputMode === 'pointer' && havePointer && held) {
        plane.constant = -hoverY();
        ray.setFromCamera(ndc, camera);
        if (ray.ray.intersectPlane(plane, hit)) target.set(hit.x, hit.z);
      }
      const len = target.length();
      if (len > CURSOR_MAX) target.multiplyScalar(CURSOR_MAX / len);
      const ca = reduced ? 1 : 1 - Math.exp(-dt * 20);
      cursor.lerp(target, ca);
      if (cursor.distanceToSquared(target) > 1e-5) busy = true;

      // physics
      if (state === 'playing' || state === 'over') {
        world.step(STEP, dt, 5);
        let settled = 0, awake = false;
        for (const c of coins) {
          if (c.parked) continue;
          const b = c.body;
          c.mesh.position.set(b.position.x, b.position.y, b.position.z);
          c.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
          const y = b.position.y;
          if (!c.fallen && y < FALL_Y) { c.fallen = true; loseLife(); }
          if (c.fallen) {
            if (b.sleepState === CANNON.Body.SLEEPING || (y < FLOOR_Y + 0.3 && b.velocity.lengthSquared() < 0.05)) parkCoin(c);
            else awake = true;
            continue;
          }
          if (b.sleepState !== CANNON.Body.SLEEPING) awake = true;
          if (b.velocity.length() < 0.8 && b.angularVelocity.length() < 3) settled = Math.max(settled, y + H);
        }
        topSettled = settled;
        if (awake) busy = true;
        if (state === 'playing') {
          const h = Math.max(0, Math.round(topSettled / T));
          if (h !== heightCoins) {
            heightCoins = h;
            if (h > runBest) { runBest = h; announce(`Height ${h}`); }
            renderHud();
          }
          if (reduced && runBest >= REDUCED_MAX_COINS) endRun(true);
        }
      }

      // camera
      smoothTop = reduced ? topSettled : lerp(smoothTop, topSettled, 1 - Math.exp(-dt * 3));
      easeCamera(dt);
      if (!reduced && state !== 'playing') busy = true;

      // held coin + guides
      if (state === 'ready' || state === 'playing') {
        if (!held && now >= nextDropAt) spawnHeld();
        if (!held) busy = true;
        if (held) {
          const sc = reduced ? 1 : Math.min(1, (now - held.t0) / 0.18);
          const bob = reduced || state !== 'playing' ? 0 : Math.sin(now * 3) * 0.015;
          held.mesh.scale.setScalar(Math.max(0.01, sc * (2 - sc)));
          held.mesh.position.set(cursor.x, hoverY() + bob, cursor.y);
          if (sc < 1) busy = true;
          const R = held.d.r;
          const base = topSettled + 0.004;
          guide.visible = landRing.visible = state === 'playing';
          const gh = Math.max(0.01, held.mesh.position.y - base - H);
          guide.scale.set(1, gh, 1);
          guide.position.set(cursor.x, base + gh / 2, cursor.y);
          landRing.scale.set(R, R, 1);
          landRing.position.set(cursor.x, base, cursor.y);
        }
      }

      // adaptive quality: drop shadow-map size first, never resolution or AA
      emaDt = emaDt * 0.95 + Math.min(raw, 0.1) * 0.05;
      slowT = !reduced && state === 'playing' && emaDt > 1 / 36 ? slowT + raw : 0;
      if (slowT > 2 && !downgraded && SHADOW_SIZE > 1024) {
        downgraded = true;
        key.shadow.mapSize.set(1024, 1024);
        key.shadow.map?.dispose();
        key.shadow.map = null;
      }
      return busy;
    }

    // ---- first paint -------------------------------------------------------
    state = 'ready';
    renderHud();
    nextChip();
    spawnHeld();
    resize();
    snapCamera();
    setOverlay('ready');
    sceneReady = true;
    request();

    // ---- teardown ----------------------------------------------------------
    return {
      dispose() {
        cancelAnimationFrame(raf); raf = 0;
        ro.disconnect();
        coins = []; parkedQueue.length = 0; held = null;
        while (world.bodies.length) world.removeBody(world.bodies[0]);
        scene.traverse((o) => {
          if (!o.isMesh) return;
          o.geometry?.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (!m) continue;
            for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
            m.dispose();
          }
        });
        scene.environment = null; scene.background = null;
        for (const d of disposables) { try { d.dispose?.(); } catch { /* already disposed */ } }
        composer.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      },
    };
    } catch (err) {
      // Never leak a half-built GL context if setup throws.
      for (const d of disposables) { try { d.dispose?.(); } catch { /* ignore */ } }
      try { renderer?.dispose(); renderer?.forceContextLoss(); renderer?.domElement.remove(); } catch { /* ignore */ }
      throw err;
    }
  }

  // ---- destroy --------------------------------------------------------------
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const [t, ev, fn, o] of listeners) t.removeEventListener(ev, fn, o);
    listeners.length = 0;
    try { engine?.dispose(); } catch (err) { console.warn('[coin-stack] dispose', err); }
    engine = null;
    sceneReady = false;
    root.remove();
  }

  const ready = init().catch((err) => { if (!destroyed) showFallback('load', err); });
  return { ready, destroy, root };
}
