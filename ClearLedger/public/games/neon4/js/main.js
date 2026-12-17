import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

import { makeGlowSpriteTexture, makeRoadSurfaceTextures } from './textures.js';
import { NeonAudioEngine } from './audio.js';
import {
  RIDER_CONFIGS,
  NeonTrack,
  ProjectileSystem,
  NeonEnvironment,
  SparkSystem,
  Racer
} from './entities.js';

// ---------------------------------------------------------------------------
// GLB PREP: Body.glb / wheel.glb only contain vertex positions (no normals,
// no UVs, no materials). Right after loading we generate:
//   1. creased normals  (lit materials render black without them)
//   2. UVs by projecting the reference art (Body.png / Wheel.webp) straight
//      onto the mesh from the side, using the art's own pixel bounds
//   3. a per-vertex "sideW" weight: 1 on faces that face the camera-side of
//      the projection, 0 on top/front/inner faces where the projection would
//      smear. The material uses it to fade to plain carbon / rubber.
// Clones share these geometries, so this runs once per model.
// ---------------------------------------------------------------------------
const GLB_PROJECTION = {
  body: {
    // Model bounds (from Body.glb) and the art's opaque pixel box (Body.png, 1248x832)
    xMin: -0.99951, xMax: 0.96016, yMin: -0.48409, yMax: 0.44512,
    imgW: 1248, imgH: 832, boxX: 162, boxY: 244, boxW: 942.5, boxH: 450,
    fadeLo: 0.35, fadeHi: 0.70
  },
  wheel: {
    // Wheel.webp is 1024x1024 with the tyre filling 974px; the mesh is ~1.96 units wide
    cx: -0.01936, cy: -0.01964, pxPerUnit: 497, imgSize: 1024,
    fadeLo: 0.30, fadeHi: 0.65
  }
};

function smoothstep01(lo, hi, x) {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function repairImportedModel(root, kind) {
  if (!root) return root;
  const cfg = GLB_PROJECTION[kind];
  root.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    let geo = child.geometry;

    // 1. Normals (creased: curved panels stay smooth, sharp edges stay crisp)
    if (!geo.attributes.normal) {
      const creased = toCreasedNormals(geo, THREE.MathUtils.degToRad(40));
      geo.dispose();
      geo = creased;
      child.geometry = geo;
    }

    // 2 + 3. Projected UVs and side weight
    if (!geo.attributes.uv || !geo.attributes.sideW) {
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const uv = new Float32Array(pos.count * 2);
      const sideW = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        let u;
        let v;
        if (kind === 'body') {
          const px = cfg.boxX + ((x - cfg.xMin) / (cfg.xMax - cfg.xMin)) * cfg.boxW;
          const py = cfg.boxY + ((cfg.yMax - y) / (cfg.yMax - cfg.yMin)) * cfg.boxH;
          u = px / cfg.imgW;
          v = 1 - py / cfg.imgH;
        } else {
          u = 0.5 + ((x - cfg.cx) * cfg.pxPerUnit) / cfg.imgSize;
          v = 0.5 + ((y - cfg.cy) * cfg.pxPerUnit) / cfg.imgSize;
        }
        uv[i * 2] = u;
        uv[i * 2 + 1] = v;
        sideW[i] = smoothstep01(cfg.fadeLo, cfg.fadeHi, Math.abs(nrm.getZ(i)));
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('sideW', new THREE.BufferAttribute(sideW, 1));
    }

    geo.computeBoundingSphere();
  });
  return root;
}

const LOADING_TIPS = [
  'TIP: SMASH HOLOGRAPHIC ITEM CUBES AND PRESS [E] TO UNLEASH POWER-UPS',
  'TIP: HOLD [SPACE] IN TURNS TO CHARGE CYAN, ORANGE & VIOLET MINI-TURBOS',
  'TIP: COLLECT UP TO 10 CYBER COINS FOR +14% TOP SPEED OVERDRIVE',
  'TIP: HOLD THROTTLE JUST BEFORE "GO!" FOR A ROCKET START LAUNCH'
];

const KART_ITEMS = {
  SHROOM:        { id: 'SHROOM',        name: 'TURBO SHROOM',   icon: '⚡', count: 1, tone: 'lime' },
  TRIPLE_SHROOM: { id: 'TRIPLE_SHROOM', name: 'TRIPLE SHROOM',  icon: '⚡', count: 3, tone: 'lime' },
  GOLDEN_SHROOM: { id: 'GOLDEN_SHROOM', name: 'GOLDEN RUSH',    icon: '👑', count: 1, tone: 'gold' },
  GREEN_BOLT:    { id: 'GREEN_BOLT',    name: 'PLASMA BOLT',    icon: '🟢', count: 1, tone: 'lime' },
  RED_SEEKER:    { id: 'RED_SEEKER',    name: 'SEEKER DART',    icon: '🔴', count: 1, tone: 'red' },
  BLUE_APEX:     { id: 'BLUE_APEX',     name: 'APEX STRIKER',   icon: '🔵', count: 1, tone: 'cyan' },
  MINE:          { id: 'MINE',          name: 'PLASMA MINE',    icon: '💣', count: 1, tone: 'orange' },
  SHIELD:        { id: 'SHIELD',        name: 'AEGIS SHIELD',   icon: '🛡️', count: 1, tone: 'cyan' },
  STAR:          { id: 'STAR',          name: 'STAR OVERDRIVE', icon: '⭐', count: 1, tone: 'gold' },
  LIGHTNING:     { id: 'LIGHTNING',     name: 'EMP SHOCK',      icon: '🌩️', count: 1, tone: 'magenta' }
};

const ROULETTE_POOL = Object.values(KART_ITEMS);

const CLASS_MULTIPLIERS = {
  chill:    { speed: 0.88, aiPace: 0.90 }, // 100cc
  standard: { speed: 1.00, aiPace: 1.00 }, // 150cc
  ace:      { speed: 1.15, aiPace: 1.12 }  // 200cc
};

function nextPaintFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 16));
  });
}

class NeonCircuitGame {
  constructor() {
    this.state = 'LOADING';
    this.cameraMode = 0; // 0: Chase, 1: Low Hero, 2: Showcase Orbit
    this.previousState = 'RACING';
    this.totalLaps = 3;
    this.seed = 4049;
    this.difficulty = 'standard';
    this.tipIndex = 0;

    this.canvas = document.getElementById('game-canvas');
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.postShaderPass = null;

    this.baseFov = 74;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camOffset = new THREE.Vector3(0, 1.9, 4.65);
    this.camLookOffset = new THREE.Vector3(0, 1.12, -11.2);
    this.camOffsetInitialized = false;
    this.smoothCamRoll = 0;
    this.smoothCamDriftLat = 0;
    this.screenShake = 0;

    // 360-degree drag perspective state
    this.orbitYaw = 0;
    this.orbitPitch = 0.08;
    this.smoothOrbitYaw = 0;
    this.smoothOrbitPitch = 0.08;
    this.isDraggingCamera = false;
    this.dragPointerId = null;
    this.dragLastX = 0;
    this.dragLastY = 0;

    this.glowSpriteTex = null;
    this.roadTextures = null;
    this.audio = new NeonAudioEngine();
    this.environment = null;
    this.sparks = null;
    this.projectiles = null;

    this.track = null;
    this.racers = [];
    this.minimapBounds = { cx: 0, cz: 0, scale: 1 };

    this.keys = {};
    this.touchInput = { steer: 0, throttle: 0, boost: false, drift: false };
    this.joyTouchId = null;
    this.prevGpButtons = { item: false, drift: false, pause: false };
    this.isLoadingCircuit = false;
    this.countdownTimer = 0;
    this.countdownLastInt = 4;
    this.goBannerTimeout = null;
    this.raceElapsed = 0;
    this.simTime = 0;
    this.lastRouletteTickIdx = -1;

    this.qualityMode = 'auto';
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.pixelScale = Math.min(window.devicePixelRatio, 2);

    this.minimapCtx = document.getElementById('minimap-canvas').getContext('2d');
    this.lastTime = performance.now();
  }

  updateLoadingUI(percent, stageText) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const barFill = document.getElementById('loading-bar-fill');
    const pctEl = document.getElementById('loading-percent');
    const stageEl = document.getElementById('loading-stage');
    const progEl = document.getElementById('loading-progressbar');

    if (barFill) barFill.style.width = `${clamped}%`;
    if (pctEl) pctEl.textContent = `${clamped}%`;
    if (stageEl && stageText) stageEl.textContent = stageText;
    if (progEl) progEl.setAttribute('aria-valuenow', String(clamped));
  }

  rotateLoadingTip() {
    const tipEl = document.getElementById('loading-tip');
    if (!tipEl) return;
    tipEl.textContent = LOADING_TIPS[this.tipIndex % LOADING_TIPS.length];
    this.tipIndex++;
  }

  async initAsync() {
    this.rotateLoadingTip();
    this.updateLoadingUI(8, 'INITIALIZING WEBGL2 RENDER PIPELINE...');
    await nextPaintFrame();

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04141b);
    this.scene.fog = new THREE.FogExp2(0x08222c, 0.0011);
    // Dark obsidian cyberpunk reflection environment so gloss-black bodywork stays deep black with crisp cyan rim highlights
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x02040a);
    const overheadStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.2),
      new THREE.MeshBasicMaterial({ color: 0x66c8ff, side: THREE.DoubleSide })
    );
    overheadStrip.position.set(0, 14, 0);
    overheadStrip.rotation.x = Math.PI / 2;
    envScene.add(overheadStrip);
    for (const sx of [-14, 14]) {
      const sideStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 28),
        new THREE.MeshBasicMaterial({ color: 0x00d8ff, side: THREE.DoubleSide })
      );
      sideStrip.position.set(sx, 7, 0);
      sideStrip.rotation.y = Math.PI / 2;
      envScene.add(sideStrip);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.03).texture;
    this.scene.environmentIntensity = 0.65;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.5, 4800);

    const hemi = new THREE.HemisphereLight(0xbbeeff, 0x0b2a33, 0.5);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(140, 280, 160);
    this.scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0x9ee8ff, 0.64);
    rimLight.position.set(-180, 130, -160);
    this.scene.add(rimLight);

    this.updateLoadingUI(38, 'CONFIGURING BLOOM & CHROMATIC POST-PROCESSING...');
    await nextPaintFrame();
    this.setupPostProcessing();

    this.updateLoadingUI(54, 'SYNTHESIZING PBR ASPHALT & KART ARENA ASSETS...');
    await nextPaintFrame();
    this.glowSpriteTex = makeGlowSpriteTexture();
    this.roadTextures = makeRoadSurfaceTextures();
    this.environment = new NeonEnvironment(this.scene, this.glowSpriteTex);
    this.sparks = new SparkSystem(this.scene, this.glowSpriteTex);
    this.projectiles = new ProjectileSystem(this.scene);
    const cycleAssets = await this.loadCycleAssets();
    this.wheelTemplate = cycleAssets.wheel;
    this.bodyTemplate = cycleAssets.body;
    this.cycleTextures = cycleAssets.textures;

    this.bindEvents();
    try {
      const saved = JSON.parse(localStorage.getItem('neon4_settings') || 'null');
      if (saved && typeof saved === 'object') {
        if (saved.quality) {
          this.qualityMode = saved.quality;
          const qEl = document.getElementById('opt-quality');
          if (qEl) qEl.value = saved.quality;
          this.applyQualityPreset(saved.quality);
        }
        if (Number.isFinite(saved.fov)) {
          this.baseFov = THREE.MathUtils.clamp(saved.fov, 60, 100);
          const fEl = document.getElementById('opt-fov');
          if (fEl) fEl.value = String(this.baseFov);
          this.camera.fov = this.baseFov;
          this.camera.updateProjectionMatrix();
        }
        if (saved.difficulty && CLASS_MULTIPLIERS[saved.difficulty]) {
          this.difficulty = saved.difficulty;
          const mDiff = document.getElementById('menu-difficulty');
          const oDiff = document.getElementById('opt-difficulty');
          if (mDiff) mDiff.value = saved.difficulty;
          if (oDiff) oDiff.value = saved.difficulty;
        }
        if (Number.isFinite(saved.volume)) {
          this.audio.setVolume(saved.volume);
          const vEl = document.getElementById('opt-volume');
          if (vEl) vEl.value = String(saved.volume);
        }
      }
    } catch (_) {}

    await this.loadCircuitAsync(this.seed, {
      useLoadingScreen: true,
      baseProgress: 66,
      targetState: 'MENU'
    });

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  async loadCycleAssets() {
    const loader = new GLTFLoader();
    const loadOptional = async (url, kind) => {
      try {
        const gltf = await loader.loadAsync(url);
        return gltf.scene ? repairImportedModel(gltf.scene, kind) : null;
      } catch (err) {
        console.warn(`Could not load ${url}, using procedural fallback:`, err);
        return null;
      }
    };

    const texLoader = new THREE.TextureLoader();
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const loadTexture = async (url) => {
      try {
        const tex = await texLoader.loadAsync(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
        return tex;
      } catch (err) {
        console.warn(`Could not load texture ${url}:`, err);
        return null;
      }
    };

    const [wheel, body, bodyMap, bodyGlow, wheelMap, wheelGlow] = await Promise.all([
      loadOptional('./assets/wheel.glb', 'wheel'),
      loadOptional('./assets/Body.glb', 'body'),
      loadTexture('./assets/body_color.jpg'),
      loadTexture('./assets/body_glow.png'),
      loadTexture('./assets/wheel_color.jpg'),
      loadTexture('./assets/wheel_glow.png')
    ]);

    const textures = {
      body: bodyMap && bodyGlow ? { map: bodyMap, glow: bodyGlow } : null,
      wheel: wheelMap && wheelGlow ? { map: wheelMap, glow: wheelGlow } : null
    };
    return { wheel, body, textures };
  }

  setupPostProcessing() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.34, 0.88);
    this.composer.addPass(this.bloomPass);

    const neonPostShader = {
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uAberration: { value: 0.0008 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uAberration;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
          vec2 centered = vUv - 0.5;
          float r2 = dot(centered, centered);
          vec2 offset = centered * uAberration * (1.0 + r2 * 4.0);

          float r = texture2D(tDiffuse, vUv + offset).r;
          float g = texture2D(tDiffuse, vUv).g;
          float b = texture2D(tDiffuse, vUv - offset).b;
          vec3 col = vec3(r, g, b);

          float grain = (hash(vUv * 800.0 + fract(uTime)) - 0.5) * 0.014;
          col += grain;

          float vig = smoothstep(1.05, 0.32, length(centered));
          col *= mix(0.76, 1.0, vig);

          gl_FragColor = vec4(col, 1.0);
        }
      `
    };

    this.postShaderPass = new ShaderPass(neonPostShader);
    this.composer.addPass(this.postShaderPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  clearInputs() {
    this.keys = {};
    this.touchInput.steer = 0;
    this.touchInput.throttle = 0;
    this.touchInput.boost = false;
    this.touchInput.drift = false;
    this.joyTouchId = null;
    this.isDraggingCamera = false;
    this.dragPointerId = null;
    if (this.canvas) this.canvas.classList.remove('dragging');
    const joyKnob = document.getElementById('joystick-knob');
    if (joyKnob) joyKnob.style.transform = 'translate(-50%, -50%)';
  }

  async loadCircuitAsync(seed, options = {}) {
    if (this.isLoadingCircuit) return;
    this.isLoadingCircuit = true;
    try {
    const {
      useLoadingScreen = false,
      baseProgress = 15,
      targetState = null
    } = options;

    seed = Math.max(1, Math.min(999999, Math.floor(Number(seed)) || 4049));
    this.seed = seed;
    const seedInput = document.getElementById('seed-input');
    if (seedInput) seedInput.value = seed;

    if (useLoadingScreen) {
      this.rotateLoadingTip();
      this.setState('LOADING');
      this.updateLoadingUI(baseProgress, `CONSTRUCTING CIRCUIT SEED #${seed}...`);
      await nextPaintFrame();
    }

    if (this.projectiles) this.projectiles.clear();
    if (this.track) this.track.dispose();
    for (const r of this.racers) r.dispose(this.scene);
    this.racers = [];

    this.track = new NeonTrack(this.scene, seed, this.roadTextures);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.track.samples; i += 4) {
      const p = this.track.frames[i].pos;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const span = Math.max(maxX - minX, maxZ - minZ) || 1;
    this.minimapBounds = {
      cx: (minX + maxX) * 0.5,
      cz: (minZ + maxZ) * 0.5,
      scale: 140 / span
    };

    if (useLoadingScreen) {
      const midPct = Math.min(92, baseProgress + Math.round((100 - baseProgress) * 0.58));
      this.updateLoadingUI(midPct, 'ASSEMBLING 6 HUBLESS CYBER-CYCLES...');
      await nextPaintFrame();
    }

    for (let i = 0; i < RIDER_CONFIGS.length; i++) {
      const racer = new Racer(this.scene, RIDER_CONFIGS[i], i, this.track, this.glowSpriteTex, { wheel: this.wheelTemplate, body: this.bodyTemplate, textures: this.cycleTextures });
      this.racers.push(racer);
    }

    this.resetCameraToPlayer();

    if (useLoadingScreen) {
      this.updateLoadingUI(97, 'PRE-COMPILING GPU SHADERS...');
      await nextPaintFrame();
      this.renderer.compile(this.scene, this.camera);
      this.updateLoadingUI(100, 'GRID READY');
      await new Promise((r) => setTimeout(r, 180));
    } else {
      this.renderer.compile(this.scene, this.camera);
    }

    if (targetState) {
      this.setState(targetState);
    }
    } finally {
      this.isLoadingCircuit = false;
    }
  }

  setState(newState, options = {}) {
    const { keepBanner = false } = options;

    if (newState === 'PAUSED' && (this.state === 'RACING' || this.state === 'COUNTDOWN')) {
      this.previousState = this.state;
    }

    this.state = newState;

    if (this.goBannerTimeout && !keepBanner) {
      clearTimeout(this.goBannerTimeout);
      this.goBannerTimeout = null;
    }

    const screens = ['screen-loading', 'screen-menu', 'screen-settings', 'screen-pause', 'screen-results'];
    screens.forEach((id) => document.getElementById(id)?.classList.remove('active'));

    const loadScreen = document.getElementById('screen-loading');
    if (loadScreen) {
      loadScreen.setAttribute('aria-busy', newState === 'LOADING' ? 'true' : 'false');
    }

    const hud = document.getElementById('hud');
    const touch = document.getElementById('touch-controls');
    const banner = document.getElementById('countdown-banner');
    const wrongWay = document.getElementById('wrong-way-pill');
    const statusPill = document.getElementById('status-pill');
    const warningPill = document.getElementById('incoming-warning');
    const speedLines = document.getElementById('speed-lines');

    hud.classList.remove('active');
    touch.classList.remove('active');
    if (!keepBanner) banner.style.opacity = '0';
    wrongWay.style.opacity = '0';
    statusPill.style.opacity = '0';
    if (warningPill) warningPill.classList.remove('active');
    if (speedLines && newState !== 'RACING') speedLines.style.opacity = '0';

    if (newState === 'LOADING') {
      this.clearInputs();
      loadScreen?.classList.add('active');
      this.audio.updateEngine(0, false, false);
    } else if (newState === 'MENU') {
      this.clearInputs();
      document.getElementById('screen-menu').classList.add('active');
      this.audio.updateEngine(0, false, false);
      this.audio.resume();
    } else if (newState === 'SETTINGS') {
      document.getElementById('screen-settings').classList.add('active');
    } else if (newState === 'COUNTDOWN') {
      hud.classList.add('active');
      touch.classList.add('active');
      banner.style.opacity = '1';
      this.audio.resume();
    } else if (newState === 'RACING') {
      hud.classList.add('active');
      touch.classList.add('active');
      this.audio.resume();
    } else if (newState === 'PAUSED') {
      this.clearInputs();
      hud.classList.add('active');
      document.getElementById('screen-pause').classList.add('active');
      this.audio.updateEngine(0, false, false);
      this.audio.suspend();
    } else if (newState === 'RESULTS') {
      this.clearInputs();
      document.getElementById('screen-results').classList.add('active');
      this.audio.updateEngine(0, false, false);
      this.populateResultsTable();
    }
  }

  async startRace() {
    if (this.state === 'LOADING' || this.isLoadingCircuit) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.clearInputs();
    this.audio.init();
    this.audio.resume();
    this.audio.playBlip(720, 0.12);

    const rawSeed = parseInt(document.getElementById('seed-input').value, 10);
    const seedVal = Math.max(1, Math.min(999999, Number.isFinite(rawSeed) ? rawSeed : 4049));
    document.getElementById('seed-input').value = seedVal;
    if (!this.track || this.seed !== seedVal) {
      await this.loadCircuitAsync(seedVal, {
        useLoadingScreen: true,
        baseProgress: 20,
        targetState: null
      });
    } else {
      if (this.projectiles) this.projectiles.clear();
      this.track.clearMines();
      for (const box of this.track.itemBoxes) {
        box.respawnTimer = 0;
        box.group.visible = true;
      }
      for (const coin of this.track.coins) {
        coin.respawnTimer = 0;
        coin.group.visible = true;
      }
      for (const r of this.racers) r.resetToGrid(this.track);
      this.resetCameraToPlayer();
    }

    this.countdownTimer = 3.2;
    this.countdownLastInt = 4;
    this.lastRouletteTickIdx = -1;
    this.raceElapsed = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0.08;
    this.smoothOrbitYaw = 0;
    this.smoothOrbitPitch = 0.08;
    document.getElementById('countdown-banner').textContent = '3';
    this.updateHUD();
    this.setState('COUNTDOWN');
  }

  bindEvents() {
    const gameplayKeys = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

    window.addEventListener('keydown', (e) => {
      const targetTag = e.target && e.target.tagName;
      const isFormField = targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA';
      if (isFormField) return;

      const isActiveRace = this.state === 'RACING' || this.state === 'COUNTDOWN';
      if (isActiveRace && gameplayKeys.has(e.code)) {
        e.preventDefault();
      }

      if (!e.repeat && e.code === 'Space' && this.state === 'RACING') {
        this.triggerHop(this.racers[0]);
      }

      if (!e.repeat && (e.code === 'KeyE' || e.code === 'Enter') && this.state === 'RACING') {
        this.useHeldItem(this.racers[0]);
      }

      this.keys[e.code] = true;

      if (!e.repeat && e.code === 'Escape') {
        if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
          this.setState('PAUSED');
        } else if (this.state === 'PAUSED') {
          this.setState(this.previousState);
        }
      }
      if (!e.repeat && e.code === 'KeyR' && (this.state === 'RACING' || this.state === 'PAUSED' || this.state === 'RESULTS')) {
        this.startRace();
      }
      if (!e.repeat && e.code === 'KeyC' && (this.state === 'RACING' || this.state === 'COUNTDOWN')) {
        this.cameraMode = (this.cameraMode + 1) % 3;
        this.orbitYaw = 0;
        this.orbitPitch = 0.08;
        this.audio.playBlip(720, 0.06);
      }
      if (!e.repeat && e.code === 'KeyV' && (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'MENU')) {
        this.orbitYaw = 0;
        this.orbitPitch = 0.08;
        this.audio.playBlip(640, 0.05);
      }
    });

    // 360-degree mouse & touch drag orbit across the viewport canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.isDraggingCamera) return;
      this.isDraggingCamera = true;
      this.dragPointerId = e.pointerId;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.canvas.classList.add('dragging');
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDraggingCamera || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.orbitYaw -= dx * 0.0072;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.0054, -0.08, 0.78);
    });

    const endDrag = (e) => {
      if (e.pointerId !== undefined && e.pointerId !== this.dragPointerId) return;
      this.isDraggingCamera = false;
      this.dragPointerId = null;
      this.canvas.classList.remove('dragging');
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('dblclick', () => {
      this.orbitYaw = 0;
      this.orbitPitch = 0.08;
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    window.addEventListener('blur', () => {
      this.clearInputs();
      if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
        this.setState('PAUSED');
      } else {
        this.audio.suspend();
      }
    });

    window.addEventListener('focus', () => {
      if (this.state !== 'PAUSED') {
        this.audio.resume();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearInputs();
        if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
          this.setState('PAUSED');
        } else {
          this.audio.suspend();
        }
      } else if (this.state !== 'PAUSED') {
        this.audio.resume();
      }
    });

    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.composer.setSize(w, h);
        this.bloomPass.resolution.set(w, h);
      });
    });

    window.addEventListener('beforeunload', () => {
      this.audio?.dispose();
      this.projectiles?.dispose();
      this.sparks?.dispose();
    });

    const menuDiff = document.getElementById('menu-difficulty');
    const optDiff = document.getElementById('opt-difficulty');
    if (menuDiff) {
      menuDiff.addEventListener('change', (e) => {
        this.difficulty = e.target.value;
        if (optDiff) optDiff.value = this.difficulty;
      });
    }
    if (optDiff) {
      optDiff.addEventListener('change', (e) => {
        this.difficulty = e.target.value;
        if (menuDiff) menuDiff.value = this.difficulty;
      });
    }

    document.getElementById('btn-random-seed').addEventListener('click', async () => {
      if (this.state === 'LOADING') return;
      this.audio.init();
      this.audio.playBlip(580, 0.08);
      const nextSeed = Math.floor(1000 + Math.random() * 89999);
      await this.loadCircuitAsync(nextSeed, {
        useLoadingScreen: true,
        baseProgress: 22,
        targetState: 'MENU'
      });
    });

    document.getElementById('btn-start').addEventListener('click', () => this.startRace());
    document.getElementById('btn-settings').addEventListener('click', () => {
      this.audio.init();
      this.audio.playBlip(540, 0.08);
      this.setState('SETTINGS');
    });
    document.getElementById('btn-settings-back').addEventListener('click', () => {
      this.audio.playBlip(640, 0.08);
      this.qualityMode = document.getElementById('opt-quality').value;
      this.applyQualityPreset(this.qualityMode);
      this.baseFov = parseInt(document.getElementById('opt-fov').value, 10);
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
      try {
        localStorage.setItem('neon4_settings', JSON.stringify({
          quality: this.qualityMode,
          fov: this.baseFov,
          difficulty: this.difficulty,
          volume: this.audio.volume
        }));
      } catch (_) {}
      this.setState('MENU');
    });

    document.getElementById('opt-volume').addEventListener('input', (e) => {
      this.audio.init();
      this.audio.setVolume(parseFloat(e.target.value));
    });

    document.getElementById('btn-resume').addEventListener('click', () => {
      this.audio.resume();
      this.audio.playBlip(680, 0.08);
      this.setState(this.previousState);
    });
    document.getElementById('btn-restart-pause').addEventListener('click', () => this.startRace());
    document.getElementById('btn-quit-menu').addEventListener('click', () => {
      this.audio.resume();
      this.audio.playBlip(420, 0.1);
      this.setState('MENU');
    });

    document.getElementById('btn-race-again').addEventListener('click', () => this.startRace());
    document.getElementById('btn-new-circuit').addEventListener('click', () => {
      document.getElementById('seed-input').value = Math.floor(1000 + Math.random() * 89999);
      this.startRace();
    });
    document.getElementById('btn-results-menu').addEventListener('click', () => this.setState('MENU'));
    document.getElementById('pause-btn-mobile').addEventListener('click', () => {
      if (this.state === 'RACING' || this.state === 'COUNTDOWN') this.setState('PAUSED');
    });

    const joyZone = document.getElementById('joystick-zone');
    const joyKnob = document.getElementById('joystick-knob');

    const updateJoy = (clientX, clientY) => {
      const rect = joyZone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;

      const deadzone = maxR * 0.14;
      this.touchInput.steer = Math.abs(dx) < deadzone ? 0 : THREE.MathUtils.clamp(dx / maxR, -1, 1);
      if (dist < deadzone) {
        this.touchInput.throttle = 0;
      } else {
        this.touchInput.throttle = dy < 22 ? 1 : -0.5;
      }
    };

    joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this.joyTouchId = t.identifier;
      updateJoy(t.clientX, t.clientY);
    }, { passive: false });
    joyZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) updateJoy(t.clientX, t.clientY);
      }
    }, { passive: false });
    const resetJoy = (e) => {
      if (e && e.changedTouches) {
        let matched = false;
        for (const t of e.changedTouches) {
          if (t.identifier === this.joyTouchId) { matched = true; break; }
        }
        if (!matched) return;
      }
      this.joyTouchId = null;
      joyKnob.style.transform = 'translate(-50%, -50%)';
      this.touchInput.steer = 0;
      this.touchInput.throttle = 0;
    };
    joyZone.addEventListener('touchend', resetJoy);
    joyZone.addEventListener('touchcancel', resetJoy);

    const btnBoost = document.getElementById('btn-touch-boost');
    btnBoost.addEventListener('touchstart', (e) => { e.preventDefault(); this.touchInput.boost = true; }, { passive: false });
    btnBoost.addEventListener('touchend', () => { this.touchInput.boost = false; });
    btnBoost.addEventListener('touchcancel', () => { this.touchInput.boost = false; });

    const btnDrift = document.getElementById('btn-touch-drift');
    btnDrift.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (!this.touchInput.drift && this.state === 'RACING') {
        this.triggerHop(this.racers[0]);
      }
      this.touchInput.drift = true;
    }, { passive: false });
    btnDrift.addEventListener('touchend', () => { this.touchInput.drift = false; });
    btnDrift.addEventListener('touchcancel', () => { this.touchInput.drift = false; });

    const btnItem = document.getElementById('btn-touch-item');
    if (btnItem) {
      btnItem.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (this.state === 'RACING') this.useHeldItem(this.racers[0]);
      }, { passive: false });
    }
  }

  applyQualityPreset(mode) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (mode === 'auto') {
      this.pixelScale = Math.min(window.devicePixelRatio, 1.75);
      this.bloomPass.enabled = true;
      this.bloomPass.resolution.set(w, h);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    } else if (mode === 'high') {
      this.pixelScale = Math.min(window.devicePixelRatio, 2);
      this.bloomPass.enabled = true;
      this.bloomPass.resolution.set(w, h);
    } else if (mode === 'medium') {
      this.pixelScale = 1.25;
      this.bloomPass.enabled = true;
      this.bloomPass.resolution.set(w * 0.65, h * 0.65);
    } else if (mode === 'low') {
      this.pixelScale = 0.9;
      this.bloomPass.enabled = false;
    }
    this.renderer.setPixelRatio(this.pixelScale);
    if (this.composer) this.composer.setPixelRatio(this.pixelScale);
  }

  readPlayerControls() {
    let throttle = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) throttle += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) throttle -= 0.7;

    let steer = 0;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) steer -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) steer += 1;

    let boost = !!(this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.touchInput.boost);
    let drift = !!(this.keys['Space'] || this.touchInput.drift);

    if (Math.abs(this.touchInput.steer) > 0.05) steer = this.touchInput.steer;
    if (this.touchInput.throttle !== 0) throttle = this.touchInput.throttle;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (gp) {
      if (Math.abs(gp.axes[0]) > 0.12) steer = gp.axes[0];
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
      const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      if (rt > 0.1 || lt > 0.1) throttle = rt - lt * 0.7;
      if (gp.buttons[0]?.pressed || gp.buttons[1]?.pressed) boost = true;
      const gpDrift = !!(gp.buttons[2]?.pressed || gp.buttons[4]?.pressed);
      if (gpDrift) {
        if (!this.prevGpButtons.drift && this.state === 'RACING') {
          this.triggerHop(this.racers[0]);
        }
        drift = true;
      }
      this.prevGpButtons.drift = gpDrift;

      const gpItem = !!(gp.buttons[3]?.pressed || gp.buttons[5]?.pressed);
      if (gpItem && !this.prevGpButtons.item && this.state === 'RACING') {
        this.useHeldItem(this.racers[0]);
      }
      this.prevGpButtons.item = gpItem;

      const gpPause = !!gp.buttons[9]?.pressed;
      if (gpPause && !this.prevGpButtons.pause && (this.state === 'RACING' || this.state === 'COUNTDOWN')) {
        this.setState('PAUSED');
      }
      this.prevGpButtons.pause = gpPause;
    } else {
      this.prevGpButtons.item = false;
      this.prevGpButtons.drift = false;
      this.prevGpButtons.pause = false;
    }

    return { throttle, steer, boost, drift };
  }

  setRacerStatus(racer, text, tone = 'lime', duration = 1.6) {
    racer.statusMessage = text;
    racer.statusTone = tone;
    racer.statusTimer = duration;
  }

  getRacerRank(racer) {
    let rank = 1;
    for (const other of this.racers) {
      if (other !== racer && other.totalProgress > racer.totalProgress) rank++;
    }
    return rank;
  }

  rollWeightedItem(rank) {
    let pool;
    if (rank === 1) {
      pool = ['SHIELD', 'MINE', 'GREEN_BOLT', 'SHROOM'];
    } else if (rank <= 3) {
      pool = ['RED_SEEKER', 'TRIPLE_SHROOM', 'GREEN_BOLT', 'SHIELD', 'MINE', 'SHROOM'];
    } else {
      pool = ['STAR', 'GOLDEN_SHROOM', 'BLUE_APEX', 'LIGHTNING', 'TRIPLE_SHROOM', 'RED_SEEKER'];
    }
    const chosenId = pool[Math.floor(Math.random() * pool.length)];
    const template = KART_ITEMS[chosenId];
    return { ...template };
  }

  triggerHop(racer) {
    if (!racer || !racer.isGrounded || racer.hopOffset > 0.02 || racer.spinOutTimer > 0) return;
    racer.hopVel = 7.6;
    if (racer.isPlayer) this.audio.playHop();
  }

  damageRacer(racer, label = 'HIT // SPIN OUT', tone = 'red') {
    if (!racer || racer.starTimer > 0 || racer.spinOutTimer > 0) return;

    if (racer.shieldTimer > 0) {
      racer.shieldTimer = 0;
      const frame = this.track.sampleFrame(racer.u);
      this.sparks.emit(racer.worldPos.clone().addScaledVector(frame.up, 1.0), frame.up, 26, 0x00f5ff);
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'AEGIS SHIELD BLOCKED IMPACT!', 'cyan', 1.7);
        this.audio.playBlip(920, 0.16, 'triangle', 0.22);
        this.screenShake = Math.max(this.screenShake, 0.22);
      }
      return;
    }

    racer.spinOutTimer = 0.92;
    racer.speed *= 0.44;
    racer.overdriveTimer = 0;
    racer.miniTurboTimer = 0;
    racer.goldenRushTimer = 0;
    racer.driftDir = 0;
    racer.driftCharge = 0;
    racer.driftTier = 0;
    racer.coins = Math.max(0, racer.coins - 3);

    const frame = this.track.sampleFrame(racer.u);
    this.sparks.emit(racer.worldPos.clone().addScaledVector(frame.up, 1.0), frame.up, 26, 0xff2a55);

    if (racer.isPlayer) {
      this.setRacerStatus(racer, label, tone, 1.85);
      this.audio.playSpinOut();
      this.screenShake = Math.max(this.screenShake, 0.62);
      this.environment.triggerImpact(1.0);
    }
  }

  useHeldItem(racer) {
    if (!racer || racer.rouletteTimer > 0 || !racer.heldItem || racer.spinOutTimer > 0) return;

    const item = racer.heldItem;
    const frame = this.track.sampleFrame(racer.u);

    if (item.id === 'SHROOM' || item.id === 'TRIPLE_SHROOM') {
      racer.boost = Math.min(100, racer.boost + 45);
      racer.overdriveTimer = Math.max(racer.overdriveTimer, 1.9);
      racer.speed = Math.max(racer.speed, 158);
      this.sparks.emit(racer.worldPos.clone().addScaledVector(frame.up, 0.5), frame.up, 22, 0xaaff00);
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'TURBO SHROOM // HYPER SURGE', 'lime', 1.6);
        this.audio.playItemUse('SHROOM');
        this.environment.triggerPulse(1.0);
        this.screenShake = Math.max(this.screenShake, 0.28);
      }
      item.count--;
      if (item.count <= 0) racer.heldItem = null;
      return;
    }

    racer.heldItem = null;

    if (item.id === 'GOLDEN_SHROOM') {
      racer.goldenRushTimer = 5.5;
      racer.boost = 100;
      racer.speed = Math.max(racer.speed, 164);
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'GOLDEN RUSH // 5.5s OVERDRIVE', 'gold', 2.0);
        this.audio.playItemUse('GOLDEN_SHROOM');
        this.environment.triggerPulse(1.0);
      }
    } else if (item.id === 'STAR') {
      racer.starTimer = 6.5;
      racer.shrinkTimer = 0;
      racer.boost = 100;
      racer.speed = Math.max(racer.speed, 170);
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'STAR OVERDRIVE // INVINCIBLE', 'gold', 2.0);
        this.audio.playItemUse('STAR');
        this.environment.triggerPulse(1.0);
      }
    } else if (item.id === 'SHIELD') {
      racer.shieldTimer = 8.0;
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'AEGIS SHIELD DEPLOYED', 'cyan', 1.7);
        this.audio.playItemUse('SHIELD');
      }
    } else if (item.id === 'MINE') {
      const dropU = (racer.u - 4.5 / this.track.length + 1) % 1;
      this.track.spawnDroppedMine(dropU, racer.lateral, racer.index);
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'PLASMA MINE DEPLOYED', 'orange', 1.4);
        this.audio.playItemUse('MINE');
      }
    } else if (item.id === 'GREEN_BOLT') {
      const spawnU = (racer.u + 4.5 / this.track.length) % 1;
      this.projectiles.spawn({
        type: 'GREEN_BOLT',
        u: spawnU,
        lateral: racer.lateral,
        lateralVel: Math.sin(racer.headingOffset) * 68,
        speed: Math.max(195, racer.speed + 82),
        ownerIndex: racer.index,
        track: this.track
      });
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'PLASMA BOLT FIRED', 'lime', 1.4);
        this.audio.playItemUse('GREEN_BOLT');
      }
    } else if (item.id === 'RED_SEEKER') {
      let targetIdx = -1;
      let bestAheadDiff = Infinity;
      for (const other of this.racers) {
        if (other === racer) continue;
        const diff = other.totalProgress - racer.totalProgress;
        if (diff > 0 && diff < bestAheadDiff) {
          bestAheadDiff = diff;
          targetIdx = other.index;
        }
      }
      if (targetIdx === -1) {
        let minFront = Infinity;
        for (const other of this.racers) {
          if (other === racer) continue;
          let du = other.u - racer.u;
          if (du < 0) du += 1;
          if (du < minFront) {
            minFront = du;
            targetIdx = other.index;
          }
        }
      }
      const spawnU = (racer.u + 4.5 / this.track.length) % 1;
      this.projectiles.spawn({
        type: 'RED_SEEKER',
        u: spawnU,
        lateral: racer.lateral,
        speed: Math.max(205, racer.speed + 90),
        ownerIndex: racer.index,
        targetIndex: targetIdx,
        track: this.track
      });
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'SEEKER DART LOCKED ON', 'red', 1.5);
        this.audio.playItemUse('RED_SEEKER');
      }
    } else if (item.id === 'BLUE_APEX') {
      let leader = null;
      for (const r of this.racers) {
        if (r === racer) continue;
        if (!leader || r.totalProgress > leader.totalProgress) leader = r;
      }
      const spawnU = (racer.u + 5.0 / this.track.length) % 1;
      this.projectiles.spawn({
        type: 'BLUE_APEX',
        u: spawnU,
        lateral: racer.lateral,
        speed: 235,
        ownerIndex: racer.index,
        targetIndex: leader ? leader.index : -1,
        track: this.track
      });
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'APEX STRIKER HUNTING 1ST PLACE!', 'cyan', 1.8);
        this.audio.playItemUse('BLUE_APEX');
      }
    } else if (item.id === 'LIGHTNING') {
      for (const other of this.racers) {
        if (other === racer) continue;
        if (other.starTimer > 0) continue;
        const f = this.track.sampleFrame(other.u);
        if (other.shieldTimer > 0) {
          other.shieldTimer = 0;
          this.sparks.emit(other.worldPos.clone().addScaledVector(f.up, 1.0), f.up, 26, 0x00f5ff);
          if (other.isPlayer) {
            this.setRacerStatus(other, 'AEGIS SHIELD BLOCKED EMP!', 'cyan', 1.7);
            this.audio.playBlip(920, 0.16, 'triangle', 0.22);
            this.screenShake = Math.max(this.screenShake, 0.22);
          }
          continue;
        }
        other.shrinkTimer = 5.0;
        other.spinOutTimer = 0.72;
        other.speed *= 0.52;
        other.overdriveTimer = 0;
        other.miniTurboTimer = 0;
        other.goldenRushTimer = 0;
        other.driftDir = 0;
        other.driftCharge = 0;
        other.driftTier = 0;
        other.coins = Math.max(0, other.coins - 2);
        this.sparks.emit(other.worldPos.clone().addScaledVector(f.up, 1.2), f.up, 24, 0xff00aa);
      }
      if (racer.isPlayer) {
        this.setRacerStatus(racer, 'EMP SHOCKWAVE // RIVALS SHRUNK!', 'magenta', 2.0);
        this.audio.playItemUse('LIGHTNING');
        this.environment.triggerImpact(1.0);
        this.screenShake = Math.max(this.screenShake, 0.55);
      } else if (this.racers[0].shrinkTimer > 0) {
        this.setRacerStatus(this.racers[0], 'EMP HIT // SHRUNK!', 'magenta', 1.8);
        this.audio.playSpinOut();
        this.screenShake = Math.max(this.screenShake, 0.5);
      }
    }
  }

  stepRacerPhysics(racer, dt, time, playerLeadProgress) {
    const classCfg = CLASS_MULTIPLIERS[this.difficulty] || CLASS_MULTIPLIERS.standard;
    let throttle = 0;
    let steer = 0;
    let wantBoost = false;
    let drift = false;

    if (racer.obstacleCooldown > 0) racer.obstacleCooldown -= dt;
    if (racer.padCooldown > 0) racer.padCooldown -= dt;
    if (racer.overdriveTimer > 0) racer.overdriveTimer = Math.max(0, racer.overdriveTimer - dt);
    if (racer.miniTurboTimer > 0) racer.miniTurboTimer = Math.max(0, racer.miniTurboTimer - dt);
    if (racer.goldenRushTimer > 0) racer.goldenRushTimer = Math.max(0, racer.goldenRushTimer - dt);
    if (racer.starTimer > 0) racer.starTimer = Math.max(0, racer.starTimer - dt);
    if (racer.shieldTimer > 0) racer.shieldTimer = Math.max(0, racer.shieldTimer - dt);
    if (racer.spinOutTimer > 0) racer.spinOutTimer = Math.max(0, racer.spinOutTimer - dt);
    if (racer.shrinkTimer > 0) racer.shrinkTimer = Math.max(0, racer.shrinkTimer - dt);
    if (racer.statusTimer > 0) racer.statusTimer = Math.max(0, racer.statusTimer - dt);

    if (racer.rouletteTimer > 0) {
      racer.rouletteTimer = Math.max(0, racer.rouletteTimer - dt);
      racer.rouletteDisplayIndex = Math.floor(time * 18 + racer.index) % ROULETTE_POOL.length;
      if (racer.isPlayer && racer.rouletteDisplayIndex !== this.lastRouletteTickIdx) {
        this.lastRouletteTickIdx = racer.rouletteDisplayIndex;
        this.audio.playItemTick();
      }
      if (racer.rouletteTimer <= 0) {
        const rank = this.getRacerRank(racer);
        racer.heldItem = this.rollWeightedItem(rank);
        racer.aiItemTimer = 1.6 + Math.random() * 2.4;
        if (racer.isPlayer) {
          this.audio.playItemReady();
          this.setRacerStatus(racer, `ITEM ACQUIRED // ${racer.heldItem.name}`, racer.heldItem.tone, 1.5);
        }
      }
    }

    if (racer.hopOffset > 0 || racer.hopVel !== 0) {
      racer.hopOffset += racer.hopVel * dt;
      racer.hopVel -= 38 * dt;
      if (racer.hopOffset <= 0) {
        racer.hopOffset = 0;
        racer.hopVel = 0;
      }
    }

    if (racer.isPlayer && !racer.finished) {
      const ctrl = this.readPlayerControls();
      throttle = ctrl.throttle;
      steer = ctrl.steer;
      wantBoost = ctrl.boost;
      drift = ctrl.drift;
    } else {
      const lookAheadFrame = this.track.sampleFrame((racer.u + 0.025) % 1);
      const currFrame = this.track.sampleFrame(racer.u);
      const turnSharpness = Math.abs(currFrame.tan.dot(lookAheadFrame.right));

      racer.aiLaneTimer -= dt;
      if (racer.aiLaneTimer <= 0) {
        racer.aiLaneTimer = 1.4 + Math.random() * 2.0;
        racer.aiTargetLane = (Math.random() - 0.5) * (this.track.roadWidth * 0.62);
      }

      let desiredLane = racer.aiTargetLane;
      let dodgingHazard = false;

      for (const obs of this.track.roadObstacles) {
        let du = obs.u - racer.u;
        if (du < 0) du += 1;
        const distMeters = du * this.track.length;
        if (distMeters > 2 && distMeters < 58 && Math.abs(racer.lateral - obs.offset) < obs.halfWidth + 2.3) {
          desiredLane = obs.offset >= 0 ? obs.offset - 5.8 : obs.offset + 5.8;
          desiredLane = THREE.MathUtils.clamp(desiredLane, -(this.track.roadWidth * 0.42), this.track.roadWidth * 0.42);
          dodgingHazard = true;
          break;
        }
      }
      if (!dodgingHazard) {
        for (const mine of this.track.mines) {
          let du = mine.u - racer.u;
          if (du < 0) du += 1;
          const distMeters = du * this.track.length;
          if (distMeters > 2 && distMeters < 48 && Math.abs(racer.lateral - mine.offset) < 3.2) {
            desiredLane = mine.offset >= 0 ? mine.offset - 5.2 : mine.offset + 5.2;
            desiredLane = THREE.MathUtils.clamp(desiredLane, -(this.track.roadWidth * 0.42), this.track.roadWidth * 0.42);
            dodgingHazard = true;
            break;
          }
        }
      }

      if (!dodgingHazard) {
        let bestFeatureOffset = null;
        let bestDist = 72;

        if (!racer.heldItem && racer.rouletteTimer <= 0) {
          for (const box of this.track.itemBoxes) {
            if (box.respawnTimer > 0) continue;
            let du = box.u - racer.u;
            if (du < 0) du += 1;
            const distMeters = du * this.track.length;
            if (distMeters > 4 && distMeters < bestDist && Math.abs(box.offset - racer.lateral) < 12) {
              bestDist = distMeters;
              bestFeatureOffset = box.offset;
            }
          }
        }

        if (bestFeatureOffset === null && turnSharpness < 0.12) {
          for (const pad of this.track.boostPads) {
            let du = pad.u - racer.u;
            if (du < 0) du += 1;
            const distMeters = du * this.track.length;
            if (distMeters > 6 && distMeters < bestDist && Math.abs(pad.offset - racer.lateral) < 11) {
              bestDist = distMeters;
              bestFeatureOffset = pad.offset;
            }
          }
          for (const coin of this.track.coins) {
            if (coin.respawnTimer > 0) continue;
            let du = coin.u - racer.u;
            if (du < 0) du += 1;
            const distMeters = du * this.track.length;
            if (distMeters > 4 && distMeters < bestDist && Math.abs(coin.offset - racer.lateral) < 9) {
              bestDist = distMeters;
              bestFeatureOffset = coin.offset;
            }
          }
        }

        if (bestFeatureOffset !== null) {
          desiredLane = bestFeatureOffset;
        }
      }

      const laneErr = desiredLane - racer.lateral;
      steer = THREE.MathUtils.clamp(laneErr * 0.28 - racer.headingOffset * 2.2, -1, 1);
      drift = turnSharpness > 0.18 && racer.speed > 66 && racer.isGrounded;

      const gap = playerLeadProgress - racer.totalProgress;
      const rubberBand = THREE.MathUtils.clamp(1.0 + gap * 1.75, 0.88, 1.15);
      const cornerSlowdown = 1.0 - turnSharpness * (1.0 - racer.config.skill) * 0.62;
      throttle = THREE.MathUtils.clamp(
        racer.config.basePace * classCfg.aiPace * rubberBand * cornerSlowdown,
        0.55,
        1.10
      );

      racer.aiBoostCooldown -= dt;
      if (racer.aiBoostCooldown <= 0 && turnSharpness < 0.08 && racer.boost > 55) {
        wantBoost = true;
        if (racer.boost < 20) racer.aiBoostCooldown = 3.5 + Math.random() * 3;
      }

      if (racer.heldItem && racer.rouletteTimer <= 0) {
        racer.aiItemTimer -= dt;
        if (racer.aiItemTimer <= 0) {
          this.useHeldItem(racer);
          racer.aiItemTimer = 2.0 + Math.random() * 2.5;
        }
      }
    }

    if (racer.spinOutTimer > 0) {
      throttle = 0.25;
      steer = 0;
      wantBoost = false;
      drift = false;
    }

    // 3-Tier Mario Kart Drift & Mini-Turbo System (Hold [SPACE] + Steer)
    if (drift && racer.isGrounded && racer.speed > 38 && racer.spinOutTimer <= 0) {
      if (racer.driftDir === 0 && Math.abs(steer) > 0.10) {
        racer.driftDir = Math.sign(steer);
      }
      if (racer.driftDir !== 0) {
        // Steering into the drift charges faster; counter-steering widens the arc while still charging
        const intoTurnBoost = Math.sign(steer) === racer.driftDir ? 1.55 : (steer === 0 ? 1.0 : 0.65);
        racer.driftCharge += dt * intoTurnBoost;
        const prevTier = racer.driftTier;
        if (racer.driftCharge >= 2.2) racer.driftTier = 3;
        else if (racer.driftCharge >= 1.3) racer.driftTier = 2;
        else if (racer.driftCharge >= 0.55) racer.driftTier = 1;

        if (racer.isPlayer && racer.driftTier > prevTier) {
          const tierNames = ['', 'MINI-TURBO READY [CYAN]', 'SUPER TURBO READY [ORANGE]', 'ULTRA TURBO READY [VIOLET]'];
          const tierTones = ['', 'cyan', 'orange', 'magenta'];
          this.setRacerStatus(racer, tierNames[racer.driftTier], tierTones[racer.driftTier], 1.0);
          this.audio.playBlip(540 + racer.driftTier * 210, 0.09, 'triangle', 0.18);
          this.screenShake = Math.max(this.screenShake, 0.08 + racer.driftTier * 0.04);
        }

        // Continuous Mario Kart rear-tire sparks that escalate in color & intensity per tier
        if (racer.hopOffset < 0.06 && racer.forwardVec && racer.rightVec) {
          const f = this.track.sampleFrame(racer.u);
          const rearTirePos = racer.worldPos.clone()
            .addScaledVector(racer.forwardVec, -1.45)
            .addScaledVector(racer.rightVec, -racer.driftDir * 0.35)
            .addScaledVector(f.up, 0.14);
          const sparkCol = racer.driftTier === 3 ? 0xd946ef : (racer.driftTier === 2 ? 0xff8800 : (racer.driftTier === 1 ? 0x00f5ff : 0xfff0aa));
          const sparkCount = racer.driftTier === 0 ? 1 : (2 + racer.driftTier);
          this.sparks.emit(rearTirePos, f.up, sparkCount, sparkCol);
        }
      }
    } else if (racer.driftDir !== 0) {
      if (racer.driftTier > 0 && racer.spinOutTimer <= 0) {
        const tier = racer.driftTier;
        const durations = [0, 1.05, 1.75, 2.55];
        const boostRefills = [0, 18, 28, 42];
        racer.miniTurboTimer = Math.max(racer.miniTurboTimer, durations[tier]);
        racer.boost = Math.min(100, racer.boost + boostRefills[tier]);
        racer.speed = Math.max(racer.speed, (152 + tier * 10) * classCfg.speed);

        const f = this.track.sampleFrame(racer.u);
        const burstCol = tier === 3 ? 0xd946ef : (tier === 2 ? 0xff8800 : 0x00f5ff);
        this.sparks.emit(racer.worldPos.clone().addScaledVector(f.up, 0.25), f.up, 24 + tier * 8, burstCol);

        if (racer.isPlayer) {
          const labels = ['', 'MINI-TURBO BOOST!', 'SUPER MINI-TURBO!', 'ULTRA VIOLET TURBO!'];
          const tones = ['', 'cyan', 'orange', 'magenta'];
          this.setRacerStatus(racer, labels[tier], tones[tier], 1.6);
          this.audio.playMiniTurbo(tier);
          this.environment.triggerPulse(0.8 + tier * 0.1);
          this.screenShake = Math.max(this.screenShake, 0.22 + tier * 0.08);
        }
      }
      racer.driftDir = 0;
      racer.driftCharge = 0;
      racer.driftTier = 0;
    }

    if (wantBoost && racer.boost > 2 && throttle > 0.1) {
      racer.isBoosting = true;
      racer.boost = Math.max(0, racer.boost - dt * 34);
    } else {
      racer.isBoosting = false;
      racer.boost = Math.min(100, racer.boost + dt * 5.5);
    }

    racer.isSlipstreaming = false;
    for (const other of this.racers) {
      if (other === racer) continue;
      let du = other.u - racer.u;
      if (du < 0) du += 1;
      const distMeters = du * this.track.length;
      if (distMeters > 4 && distMeters < 32 && Math.abs(other.lateral - racer.lateral) < 3.6 && racer.speed > 48) {
        racer.isSlipstreaming = true;
        racer.boost = Math.min(100, racer.boost + dt * 16);
        break;
      }
    }

    const isOverdrive =
      racer.overdriveTimer > 0 ||
      racer.miniTurboTimer > 0 ||
      racer.goldenRushTimer > 0 ||
      racer.starTimer > 0;

    const coinBonus = 1 + Math.min(10, racer.coins) * 0.014;
    const shrinkFactor = racer.shrinkTimer > 0 ? 0.76 : 1.0;
    const starBonus = racer.starTimer > 0 ? 14 : 0;

    const rawMaxSpeed =
      ((racer.isBoosting ? 174 : 146) +
        (racer.isSlipstreaming ? 12 : 0) +
        (isOverdrive ? 22 : 0) +
        starBonus) *
      classCfg.speed *
      coinBonus *
      shrinkFactor;

    const accel = (isOverdrive ? 126 : (racer.isBoosting ? 108 : 76)) * classCfg.speed;

    if (throttle > 0) {
      racer.speed += throttle * accel * dt;
    } else if (throttle < 0) {
      if (racer.speed > 0.5) {
        racer.speed = Math.max(0, racer.speed + throttle * 145 * dt);
      } else {
        racer.speed += throttle * accel * 0.72 * dt;
      }
    } else {
      racer.speed *= Math.pow(0.78, dt);
    }

    if (racer.speed > rawMaxSpeed) {
      racer.speed = THREE.MathUtils.lerp(racer.speed, rawMaxSpeed, dt * 4.2);
    }
    racer.speed = THREE.MathUtils.clamp(racer.speed, -42, 220);

    const airSteerScale = racer.isGrounded ? 1.0 : 0.48;
    racer.steerValue = THREE.MathUtils.lerp(
      racer.steerValue,
      steer,
      1 - Math.exp(-dt * (Math.abs(steer) > 0.05 ? 11 : 8))
    );
    const speedRatio = Math.min(1, Math.abs(racer.speed) / 130);
    const turnRate = (racer.driftDir !== 0 ? 1.35 : 0.92) * airSteerScale * (0.38 + 0.62 * speedRatio);
    const effectiveSteer = racer.driftDir !== 0
      ? THREE.MathUtils.clamp(racer.driftDir * 0.56 + racer.steerValue * 0.68, -1.25, 1.25)
      : racer.steerValue;

    const travelDirection = racer.speed < -0.5 ? -1 : 1;
    if (racer.isPlayer) {
      // Real steering: A/D rotates the bike's heading. The road no longer turns it for you.
      const sr = Math.min(1, Math.abs(racer.speed) / 130);
      const yawRate = (racer.driftDir !== 0 ? 1.4 : 1.0) * airSteerScale * Math.min(1, Math.abs(racer.speed) / 22) * (1.9 - 0.85 * sr);
      racer.headingOffset += effectiveSteer * yawRate * dt * travelDirection;
    } else {
      racer.headingOffset += effectiveSteer * turnRate * dt * travelDirection;
      racer.headingOffset = THREE.MathUtils.clamp(racer.headingOffset, -0.34, 0.34);
    }

    const targetDrift = (racer.driftDir !== 0 && racer.isGrounded)
      ? (racer.driftDir * 0.34 + steer * 0.16)
      : 0;
    racer.driftAngle = THREE.MathUtils.lerp(racer.driftAngle, targetDrift, dt * 8);

    if (!racer.isPlayer && Math.abs(racer.steerValue) < 0.05 && racer.driftDir === 0) {
      racer.headingOffset *= Math.exp(-dt * 3.4);
    }

    racer.isWrongWay = Math.abs(racer.headingOffset) > (racer.isPlayer ? 1.9 : 0.58);

    const forwardSpeed = racer.speed * Math.cos(racer.headingOffset);
    const lateralSpeed = racer.speed * Math.sin(racer.headingOffset) * (racer.isPlayer ? 1 : (racer.driftDir !== 0 ? 0.46 : 0.28));

    let stepMeters = forwardSpeed * dt;
    let prevFrame = null;
    if (racer.isPlayer) {
      // Convert real distance travelled into centreline distance (inside of a bend is shorter)
      prevFrame = this.track.sampleFrame(racer.u);
      const ahead = this.track.sampleFrame((racer.u + 5 / this.track.length) % 1);
      const kappa = Math.atan2(ahead.tan.dot(prevFrame.right), ahead.tan.dot(prevFrame.tan)) / 5;
      stepMeters /= Math.max(0.4, 1 - kappa * racer.lateral);
    }
    racer.u = (racer.u + stepMeters / this.track.length + 1) % 1;
    racer.lateral += lateralSpeed * dt;
    const nextFrame = this.track.sampleFrame(racer.u);
    if (racer.isPlayer) {
      // The road turned under the bike; the bike's world heading did not. Keep heading relative to the new tangent.
      racer.headingOffset -= Math.atan2(nextFrame.tan.dot(prevFrame.right), nextFrame.tan.dot(prevFrame.tan));
      racer.headingOffset = Math.atan2(Math.sin(racer.headingOffset), Math.cos(racer.headingOffset));
    }

    // Launch ramp climbing & aerial jump physics
    const rampSample = this.track.getRampSample(racer.u, racer.lateral);

    if (rampSample && racer.airHeight <= rampSample.height + 0.35 && forwardSpeed > 12) {
      racer.airHeight = rampSample.height;
      racer.onRamp = true;
      racer.lastRampRef = rampSample.ramp;
      racer.isGrounded = true;
      racer.airVel = Math.max(0, forwardSpeed * Math.sin(rampSample.slopePitch));
      racer.pitch = THREE.MathUtils.lerp(racer.pitch, rampSample.slopePitch, dt * 18);
    } else {
      if (racer.onRamp) {
        racer.onRamp = false;
        racer.isGrounded = false;
        racer.airTime = 0;
        const launchVz = THREE.MathUtils.clamp(forwardSpeed * 0.42, 14, 38);
        racer.airVel = Math.max(racer.airVel, launchVz);
        racer.overdriveTimer = Math.max(racer.overdriveTimer, 1.35);
        racer.boost = Math.min(100, racer.boost + 18);

        const lipPos = nextFrame.pos.clone()
          .addScaledVector(nextFrame.right, racer.lateral)
          .addScaledVector(nextFrame.up, racer.airHeight + 0.2);
        this.sparks.emit(lipPos, nextFrame.up, 20, 0xff00aa);

        if (racer.isPlayer) {
          this.setRacerStatus(racer, 'RAMP LAUNCH // +18% BOOST', 'magenta', 1.6);
          this.audio.playRampLaunch();
          this.environment.triggerPulse(0.95);
          this.screenShake = Math.max(this.screenShake, 0.24);
        }
      }

      if (!racer.isGrounded) {
        racer.airTime += dt;
        racer.airHeight += racer.airVel * dt;
        racer.airVel -= 28 * dt;

        // Tunnel ceiling is 18.8m above the deck: keep bikes + chase camera inside it
        const maxAir = 24.0;
        if (racer.airHeight > maxAir) {
          racer.airHeight = maxAir;
          racer.airVel = Math.min(racer.airVel, 0);
        }

        const targetPitch = THREE.MathUtils.clamp(
          Math.atan2(racer.airVel, Math.max(40, forwardSpeed)) * 0.85,
          -0.36,
          0.42
        );
        racer.pitch = THREE.MathUtils.lerp(racer.pitch, targetPitch, dt * 8);

        const groundFloor = rampSample ? rampSample.height : 0;
        if (racer.airHeight <= groundFloor) {
          racer.airHeight = groundFloor;
          const impactSpeed = Math.abs(racer.airVel);
          racer.airVel = 0;
          racer.isGrounded = true;
          racer.pitch = rampSample ? rampSample.slopePitch : 0;

          if (racer.airTime >= 0.42) {
            const airBonus = Math.min(35, Math.round(racer.airTime * 22));
            racer.boost = Math.min(100, racer.boost + airBonus);
            racer.overdriveTimer = Math.max(racer.overdriveTimer, 1.45);
            racer.speed = Math.max(racer.speed, 145 * classCfg.speed);

            const touchPos = nextFrame.pos.clone()
              .addScaledVector(nextFrame.right, racer.lateral)
              .addScaledVector(nextFrame.up, groundFloor + 0.15);
            this.sparks.emit(touchPos, nextFrame.up, 22, 0x00f5ff);

            if (racer.isPlayer) {
              this.setRacerStatus(
                racer,
                `AIRTIME ${racer.airTime.toFixed(2)}s // OVERDRIVE +${airBonus}%`,
                'cyan',
                1.85
              );
              this.audio.playLanding(Math.min(1, impactSpeed / 30));
              this.environment.triggerPulse(0.85);
              this.screenShake = Math.max(this.screenShake, 0.28);
            }
          } else if (racer.isPlayer && impactSpeed > 8) {
            this.audio.playLanding(0.45);
            this.screenShake = Math.max(this.screenShake, 0.14);
          }

          racer.airTime = 0;
        }
      } else {
        racer.pitch = THREE.MathUtils.lerp(racer.pitch, 0, dt * 14);
      }
    }

    // Track edge guard rail collision
    const halfLimit = this.track.roadWidth * 0.5 - 1.45;
    if (Math.abs(racer.lateral) > halfLimit) {
      const sign = Math.sign(racer.lateral);
      racer.lateral = sign * halfLimit;
      if (racer.isPlayer) {
        // Slide along the wall: lose speed in proportion to how squarely you hit it
        const hit = Math.abs(Math.sin(racer.headingOffset));
        racer.headingOffset = THREE.MathUtils.lerp(racer.headingOffset, -sign * 0.06, 0.65);
        racer.speed *= 1 - 0.32 * hit - 0.01;
      } else {
        racer.headingOffset = -sign * 0.14;
        racer.speed *= 0.88;
      }

      const hitPos = nextFrame.pos.clone()
        .addScaledVector(nextFrame.right, sign * (halfLimit + 0.9))
        .addScaledVector(nextFrame.up, 0.7 + racer.airHeight);
      const hitNormal = nextFrame.right.clone().multiplyScalar(-sign);
      this.sparks.emit(hitPos, hitNormal, 16, sign < 0 ? 0x00f5ff : 0xff00aa);

      if (racer.isPlayer) {
        this.audio.playCollision(Math.min(1, racer.speed / 150));
        this.screenShake = Math.max(this.screenShake, 0.44);
        this.environment.triggerImpact(0.75);
      }
    }

    // Holographic Item Cubes, Cyber Coins & Armed Plasma Mines
    const sweepPad = Math.abs(stepMeters) * 0.6 + 1.2;
    if (racer.airHeight < 2.2) {
      const boxLongHit = Math.max(2.4, sweepPad);
      for (const box of this.track.itemBoxes) {
        if (box.respawnTimer > 0) continue;
        let du = Math.abs(racer.u - box.u);
        if (du > 0.5) du = 1 - du;
        if (du * this.track.length < boxLongHit && Math.abs(racer.lateral - box.offset) < 2.15) {
          box.respawnTimer = 6.5;
          box.group.visible = false;
          this.sparks.emit(box.basePos, nextFrame.up, 22, 0x00f5ff);

          if (!racer.heldItem && racer.rouletteTimer <= 0) {
            racer.rouletteTimer = 1.25;
            if (racer.isPlayer) {
              this.lastRouletteTickIdx = -1;
              this.audio.playItemTick();
            }
          } else if (racer.isPlayer) {
            this.audio.playBlip(840, 0.08, 'triangle', 0.15);
          }
          break;
        }
      }

      const coinLongHit = Math.max(2.1, sweepPad);
      for (const coin of this.track.coins) {
        if (coin.respawnTimer > 0) continue;
        let du = Math.abs(racer.u - coin.u);
        if (du > 0.5) du = 1 - du;
        if (du * this.track.length < coinLongHit && Math.abs(racer.lateral - coin.offset) < 1.85) {
          coin.respawnTimer = 9.0;
          coin.group.visible = false;
          racer.coins = Math.min(10, racer.coins + 1);
          racer.boost = Math.min(100, racer.boost + 6);
          racer.speed += 3.8;
          this.sparks.emit(coin.basePos, nextFrame.up, 12, 0xffd700);
          if (racer.isPlayer) {
            this.audio.playCoin(racer.coins);
          }
        }
      }

      const mineLongHit = Math.max(2.2, sweepPad);
      for (let mIdx = this.track.mines.length - 1; mIdx >= 0; mIdx--) {
        const mine = this.track.mines[mIdx];
        if (mine.armTimer > 0 && mine.ownerIndex === racer.index) continue;
        let du = Math.abs(racer.u - mine.u);
        if (du > 0.5) du = 1 - du;
        if (du * this.track.length < mineLongHit && Math.abs(racer.lateral - mine.offset) < 1.95) {
          this.track.removeMineAt(mIdx);
          this.damageRacer(racer, 'PLASMA MINE DETONATED!', 'orange');
          break;
        }
      }
    }

    // Turbo Speed Pad Triggers
    if (racer.padCooldown <= 0 && racer.airHeight <= 0.65) {
      for (const pad of this.track.boostPads) {
        let du = Math.abs(racer.u - pad.u);
        if (du > 0.5) du = 1 - du;
        const distLong = du * this.track.length;
        if (distLong <= (pad.halfLen || 7.75) && Math.abs(racer.lateral - pad.offset) <= (pad.halfWidth || 3.3) + 0.5) {
          racer.padCooldown = 0.45;
          racer.boost = Math.min(100, racer.boost + 42);
          racer.overdriveTimer = Math.max(racer.overdriveTimer, 1.85);
          racer.speed = Math.max(racer.speed, 158 * classCfg.speed);

          const padSparkPos = nextFrame.pos.clone()
            .addScaledVector(nextFrame.right, racer.lateral)
            .addScaledVector(nextFrame.up, 0.25);
          this.sparks.emit(padSparkPos, nextFrame.up, 18, 0xaaff00);

          if (racer.isPlayer) {
            this.setRacerStatus(racer, 'TURBO PAD // OVERDRIVE', 'lime', 1.6);
            this.audio.playBoostPad();
            this.environment.triggerPulse(1.0);
            this.screenShake = Math.max(this.screenShake, 0.20);
          }
          break;
        }
      }
    }

    // On-Road Hazard Barrier Collisions
    if (racer.obstacleCooldown <= 0 && racer.airHeight < 1.95) {
      const obsLongHit = Math.max(2.6, sweepPad);
      for (const obs of this.track.roadObstacles) {
        let du = Math.abs(racer.u - obs.u);
        if (du > 0.5) du = 1 - du;
        if (du * this.track.length < obsLongHit && Math.abs(racer.lateral - obs.offset) < obs.halfWidth + 0.75) {
          const pushDir = racer.lateral >= obs.offset ? 1 : -1;
          racer.lateral = obs.offset + pushDir * (obs.halfWidth + 1.05);
          racer.lateral = THREE.MathUtils.clamp(racer.lateral, -halfLimit, halfLimit);
          racer.obstacleCooldown = 0.55;

          if (racer.starTimer > 0) {
            this.sparks.emit(obs.pos.clone().addScaledVector(nextFrame.up, 1.0), nextFrame.up, 24, 0xffd700);
          } else {
            racer.speed *= 0.74;
            racer.overdriveTimer = 0;
            this.sparks.emit(obs.pos.clone().addScaledVector(nextFrame.up, 1.0), nextFrame.up, 22, 0xff7b00);
            if (racer.isPlayer) {
              this.audio.playCollision(0.85);
              this.screenShake = Math.max(this.screenShake, 0.55);
              this.environment.triggerImpact(0.9);
            }
          }
          break;
        }
      }
    }

    const deltaU = racer.u - racer.lastU;
    if (deltaU < -0.5) {
      racer.totalProgress += (1 + deltaU);
      if (!racer.finished && racer.totalProgress >= racer.lap) {
        const lapDuration = this.raceElapsed - racer.lapStartTime;
        if (racer.lap >= 1 && lapDuration > 3.0) {
          racer.bestLapTime = Math.min(racer.bestLapTime, lapDuration);
        }
        racer.lapStartTime = this.raceElapsed;
        racer.lap++;

        if (racer.isPlayer) {
          if (racer.lap === this.totalLaps) {
            this.setRacerStatus(racer, 'FINAL LAP // ALL SYSTEMS OVERDRIVE', 'magenta', 2.2);
          }
          this.audio.playBlip(960, 0.22, 'triangle', 0.22);
          this.environment.triggerPulse(1.0);
        }

        if (racer.lap > this.totalLaps && !racer.finished) {
          racer.finished = true;
          racer.finishTime = this.raceElapsed;
          if (racer.isPlayer) {
            this.finishPlayerRace();
          }
        }
      }
    } else if (deltaU > 0.5) {
      racer.totalProgress += (deltaU - 1);
    } else {
      racer.totalProgress += deltaU;
    }
    racer.lastU = racer.u;

    racer.syncTransform(this.track, dt, time, false);
  }

  resolveBikeCollisions() {
    const halfLimit = this.track.roadWidth * 0.5 - 1.45;
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];
        if (Math.abs(a.airHeight - b.airHeight) > 2.2) continue;
        const dist = a.worldPos.distanceTo(b.worldPos);
        const minDist = 2.6;
        if (dist < minDist && dist > 0.001) {
          const push = (minDist - dist) * 0.55;
          const sign = a.lateral >= b.lateral ? 1 : -1;
          a.lateral = THREE.MathUtils.clamp(a.lateral + sign * push, -halfLimit, halfLimit);
          b.lateral = THREE.MathUtils.clamp(b.lateral - sign * push, -halfLimit, halfLimit);

          const mid = a.worldPos.clone().lerp(b.worldPos, 0.5);
          this.sparks.emit(mid, a.upVec, 14, 0xaaff00);

          if (a.starTimer > 0 && b.starTimer <= 0) {
            this.damageRacer(b, 'KNOCKED OUT BY STAR OVERDRIVE!', 'gold');
          } else if (b.starTimer > 0 && a.starTimer <= 0) {
            this.damageRacer(a, 'KNOCKED OUT BY STAR OVERDRIVE!', 'gold');
          } else if (a.isPlayer || b.isPlayer) {
            this.audio.playCollision(0.5);
            this.screenShake = Math.max(this.screenShake, 0.30);
          }
        }
      }
    }
  }

  finishPlayerRace() {
    const player = this.racers[0];
    for (const r of this.racers) {
      if (!r.finished) {
        const remainingLaps = Math.max(0.05, this.totalLaps - r.totalProgress);
        const avgLap = Math.max(18, this.raceElapsed / Math.max(0.5, r.totalProgress));
        r.finishTime = this.raceElapsed + remainingLaps * avgLap;
        if (!Number.isFinite(r.bestLapTime)) {
          r.bestLapTime = avgLap * (0.94 + Math.random() * 0.05);
        }
      }
    }
    if (!Number.isFinite(player.bestLapTime)) {
      player.bestLapTime = this.raceElapsed / this.totalLaps;
    }
    this.setState('RESULTS');
  }

  populateResultsTable() {
    const sorted = [...this.racers].sort((a, b) => a.finishTime - b.finishTime);
    const tbody = document.getElementById('results-tbody');
    tbody.innerHTML = '';
    const subEl = document.getElementById('results-sub');
    if (subEl) {
      const ccLabel = this.difficulty === 'ace' ? '200CC ACE' : (this.difficulty === 'chill' ? '100CC ROOKIE' : '150CC STANDARD');
      subEl.textContent = `SEED #${this.seed} // ${ccLabel}`;
    }

    sorted.forEach((r, idx) => {
      const tr = document.createElement('tr');
      if (r.isPlayer) tr.className = 'player-row';
      const cells = [
        `#${idx + 1}`,
        String(r.config.name || ''),
        this.formatTime(r.finishTime),
        this.formatTime(r.bestLapTime)
      ];
      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);

      if (r.isPlayer) {
        const headline = document.getElementById('results-headline');
        headline.textContent = idx === 0 ? '1ST PLACE // VICTORY' : `FINISHED #${idx + 1}`;
        headline.style.color = idx === 0 ? 'var(--lime)' : 'var(--cyan)';
      }
    });
  }

  formatTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '--:--.--';
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const whole = Math.floor(rem);
    const hundredths = Math.floor((rem - whole) * 100);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  }

  resetCameraToPlayer() {
    const player = this.racers[0];
    if (!player) return;
    const fwd = player.forwardVec || new THREE.Vector3(0, 0, -1);
    const up = player.trackUpVec || new THREE.Vector3(0, 1, 0);
    const distBack = this.cameraMode === 1 ? 5.65 : 4.65;
    const baseHeight = this.cameraMode === 1 ? 2.25 : 1.90;
    this.camOffset.copy(fwd).multiplyScalar(-distBack).addScaledVector(up, baseHeight);
    this.camLookOffset.copy(fwd).multiplyScalar(11.2).addScaledVector(up, 1.12);
    this.camPos.copy(player.worldPos).add(this.camOffset);
    this.camLook.copy(player.worldPos).add(this.camLookOffset);
    this.camOffsetInitialized = true;
    this.smoothCamRoll = 0;
    this.smoothCamDriftLat = 0;
  }

  updateCamera(dt, time) {
    const player = this.racers[0];
    if (!player) return;

    const camLerp = 1 - Math.exp(-dt * 16);
    this.smoothOrbitYaw = THREE.MathUtils.lerp(this.smoothOrbitYaw, this.orbitYaw, camLerp);
    this.smoothOrbitPitch = THREE.MathUtils.lerp(this.smoothOrbitPitch, this.orbitPitch, camLerp);

    if (this.state === 'MENU' || this.state === 'SETTINGS' || this.state === 'LOADING') {
      const autoSpin = this.isDraggingCamera ? 0 : Math.sin(time * 0.35) * 0.38;
      const angle = -Math.PI * 0.5 + autoSpin + this.smoothOrbitYaw;
      const focusPos = player.worldPos;
      const right = player.rightVec || new THREE.Vector3(1, 0, 0);
      const fwd = player.forwardVec || new THREE.Vector3(0, 0, -1);
      const up = player.trackUpVec || new THREE.Vector3(0, 1, 0);
      const orbitDist = 4.75;
      const desired = focusPos.clone()
        .addScaledVector(right, Math.cos(angle) * orbitDist)
        .addScaledVector(fwd, Math.sin(angle) * orbitDist)
        .addScaledVector(up, 1.88 + Math.sin(this.smoothOrbitPitch) * 1.8);
      this.camOffset.copy(desired).sub(focusPos);
      this.camLookOffset.copy(fwd).multiplyScalar(9.5).addScaledVector(up, 1.15);
      this.camOffsetInitialized = true;
      this.camera.position.copy(desired);
      this.camera.lookAt(focusPos.clone().add(this.camLookOffset));
      return;
    }

    const isHyper =
      player.isBoosting ||
      player.overdriveTimer > 0 ||
      player.miniTurboTimer > 0 ||
      player.goldenRushTimer > 0 ||
      player.starTimer > 0;

    // Tight FOV punch so the motorcycle stays large and clear at all speeds
    const airFovKick = !player.isGrounded ? Math.min(1.5, player.airHeight * 0.18) : 0;
    const speedFovKick = Math.min(2.0, (Math.abs(player.speed) / 150) * 2.0);
    const targetFov = this.baseFov + (isHyper ? 2.5 : speedFovKick) + airFovKick;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-dt * 8));
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 2) {
      const angle = time * 0.65 + this.smoothOrbitYaw;
      const desiredOrbitOffset = new THREE.Vector3()
        .addScaledVector(player.rightVec, Math.cos(angle) * 5.4)
        .addScaledVector(player.forwardVec, Math.sin(angle) * 5.4)
        .addScaledVector(player.trackUpVec, 2.05);
      if (!this.camOffsetInitialized) {
        this.camOffset.copy(desiredOrbitOffset);
        this.camOffsetInitialized = true;
      } else {
        this.camOffset.lerp(desiredOrbitOffset, 1 - Math.exp(-dt * 14));
      }
      this.camPos.copy(player.worldPos).add(this.camOffset);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(player.worldPos.clone().addScaledVector(player.trackUpVec, 0.98));
      return;
    }

    // Consistent chase distance smoothed relative to the bike (prevents speed-based zoom-out lag)
    const distBack = this.cameraMode === 1 ? 5.65 : 4.65;
    const baseHeight = this.cameraMode === 1 ? 2.25 : 1.90;

    const cosYaw = Math.cos(this.smoothOrbitYaw);
    const sinYaw = Math.sin(this.smoothOrbitYaw);
    const pitchDelta = this.smoothOrbitPitch - 0.08;
    const horizDist = distBack * Math.cos(Math.max(0, pitchDelta));
    const heightUp = Math.max(0.85, baseHeight + Math.sin(pitchDelta) * distBack * 0.85 + (!player.isGrounded ? 0.35 : 0));

    const backDir = player.forwardVec.clone()
      .multiplyScalar(-cosYaw)
      .addScaledVector(player.rightVec, sinYaw)
      .normalize();

    // Fluid Mario Kart chase camera: swings slightly outside on drifts so you see the powerslide & sparks
    const targetDriftLat = player.driftDir !== 0 ? (-player.driftDir * 0.95) : 0;
    this.smoothCamDriftLat = THREE.MathUtils.lerp(this.smoothCamDriftLat, targetDriftLat, 1 - Math.exp(-dt * 6.5));

    const desiredOffset = new THREE.Vector3()
      .addScaledVector(backDir, horizDist)
      .addScaledVector(player.rightVec, this.smoothCamDriftLat * cosYaw)
      .addScaledVector(player.trackUpVec, heightUp);

    const forwardAlignment = Math.max(0, cosYaw);
    const lookAheadDist = 11.2 * forwardAlignment;
    const desiredLookOffset = new THREE.Vector3()
      .addScaledVector(player.forwardVec, lookAheadDist)
      .addScaledVector(player.trackUpVec, 1.12);

    if (!this.camOffsetInitialized) {
      this.camOffset.copy(desiredOffset);
      this.camLookOffset.copy(desiredLookOffset);
      this.camOffsetInitialized = true;
    } else if (player.spinOutTimer <= 0) {
      this.camOffset.lerp(desiredOffset, 1 - Math.exp(-dt * 12));
      this.camLookOffset.lerp(desiredLookOffset, 1 - Math.exp(-dt * 15));
    }

    this.camPos.copy(player.worldPos).add(this.camOffset);
    this.camLook.copy(player.worldPos).add(this.camLookOffset);

    this.camera.position.copy(this.camPos);

    if (this.screenShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.screenShake;
      this.camera.position.y += (Math.random() - 0.5) * this.screenShake;
      this.screenShake *= Math.pow(0.04, dt);
    }

    // Subtle dynamic camera banking into turns/drifts
    const targetCamRoll = THREE.MathUtils.clamp(-player.smoothRoll * 0.11, -0.10, 0.10);
    this.smoothCamRoll = THREE.MathUtils.lerp(this.smoothCamRoll, targetCamRoll, 1 - Math.exp(-dt * 7));
    this.camera.up.copy(player.trackUpVec).applyAxisAngle(player.forwardVec, this.smoothCamRoll);
    this.camera.lookAt(this.camLook);

    const speedLines = document.getElementById('speed-lines');
    speedLines.style.opacity = this.state === 'RACING'
      ? (isHyper ? '0.4' : (player.speed > 140 ? '0.14' : '0'))
      : '0';
  }

  updateHUD() {
    const player = this.racers[0];

    const sorted = [...this.racers].sort((a, b) => b.totalProgress - a.totalProgress);
    const rank = sorted.indexOf(player) + 1;
    document.getElementById('hud-pos').innerHTML = `${rank}<span class="pos-denom">/6</span>`;

    const displayLap = Math.min(this.totalLaps, Math.max(1, player.lap));
    document.getElementById('hud-lap').innerHTML = `${displayLap}<span class="pos-denom">/${this.totalLaps}</span>`;

    const coinsEl = document.getElementById('hud-coins');
    if (coinsEl) {
      coinsEl.innerHTML = `${player.coins}<span class="pos-denom">/10</span>`;
    }

    const itemBox = document.getElementById('hud-item-box');
    const itemIcon = document.getElementById('hud-item-icon');
    const itemCount = document.getElementById('hud-item-count');
    const itemName = document.getElementById('hud-item-name');

    if (itemBox && itemIcon && itemCount && itemName) {
      if (player.rouletteTimer > 0) {
        const preview = ROULETTE_POOL[player.rouletteDisplayIndex % ROULETTE_POOL.length];
        itemBox.className = 'rolling';
        itemIcon.textContent = preview.icon;
        itemName.textContent = 'ROLLING...';
        itemCount.classList.add('hidden');
      } else if (player.heldItem) {
        itemBox.className = 'ready';
        itemIcon.textContent = player.heldItem.icon;
        itemName.textContent = player.heldItem.name;
        if (player.heldItem.count > 1) {
          itemCount.textContent = `x${player.heldItem.count}`;
          itemCount.classList.remove('hidden');
        } else {
          itemCount.classList.add('hidden');
        }
      } else {
        itemBox.className = 'empty';
        itemIcon.textContent = '?';
        itemName.textContent = 'NO ITEM';
        itemCount.classList.add('hidden');
      }
    }

    const currLapElapsed = Math.max(0, this.raceElapsed - player.lapStartTime);
    document.getElementById('hud-lap-time').textContent = this.formatTime(currLapElapsed);
    document.getElementById('hud-best-time').textContent = this.formatTime(player.bestLapTime);

    const kmh = Math.round(Math.abs(player.speed) * 1.58);
    document.getElementById('hud-speed').textContent = kmh;
    const boostPct = Math.round(player.boost);
    document.getElementById('boost-fill').style.width = `${player.boost}%`;
    const boostBar = document.getElementById('boost-progressbar');
    if (boostBar) boostBar.setAttribute('aria-valuenow', String(boostPct));

    const bottomCard = document.getElementById('hud-bottom-right');
    const speedUnit = document.getElementById('hud-speed-unit');
    const isOverdrive =
      player.overdriveTimer > 0 ||
      player.miniTurboTimer > 0 ||
      player.goldenRushTimer > 0 ||
      player.starTimer > 0;
    if (bottomCard) bottomCard.classList.toggle('overdrive', isOverdrive);
    if (speedUnit) {
      speedUnit.textContent = player.speed < -1
        ? 'KM/H // REVERSE'
        : (player.starTimer > 0
          ? 'KM/H // STAR OVERDRIVE'
          : (isOverdrive ? 'KM/H // OVERDRIVE' : 'KM/H // BOOST'));
    }

    const airRow = document.getElementById('hud-air-row');
    const airVal = document.getElementById('hud-airtime');
    if (airRow && airVal) {
      const showAir = !player.isGrounded && player.airTime > 0.08;
      airRow.classList.toggle('active', showAir);
      airRow.setAttribute('aria-hidden', showAir ? 'false' : 'true');
      if (showAir) {
        airVal.textContent = `${player.airTime.toFixed(2)}s`;
      }
    }

    const statusPill = document.getElementById('status-pill');
    if (player.statusTimer > 0 && player.statusMessage) {
      statusPill.textContent = player.statusMessage;
      statusPill.className = `tone-${player.statusTone || 'lime'}`;
      statusPill.style.opacity = '1';
    } else if (player.isSlipstreaming) {
      statusPill.textContent = 'SLIPSTREAM CHARGING';
      statusPill.className = 'tone-lime';
      statusPill.style.opacity = '1';
    } else {
      statusPill.style.opacity = '0';
    }

    document.getElementById('wrong-way-pill').style.opacity = player.isWrongWay ? '1' : '0';

    this.drawMinimap();
  }

  drawMinimap() {
    const ctx = this.minimapCtx;
    const w = 200;
    const h = 200;
    ctx.clearRect(0, 0, w, h);

    const { cx, cz, scale } = this.minimapBounds;
    const toMap = (x, z) => ({
      x: w * 0.5 + (x - cx) * scale,
      y: h * 0.5 + (z - cz) * scale
    });

    ctx.beginPath();
    for (let i = 0; i <= this.track.samples; i += 4) {
      const p = this.track.frames[i % this.track.samples].pos;
      const m = toMap(p.x, p.z);
      if (i === 0) ctx.moveTo(m.x, m.y);
      else ctx.lineTo(m.x, m.y);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.55)';
    ctx.lineWidth = 5;
    ctx.stroke();

    for (const pad of this.track.boostPads) {
      const m = toMap(pad.pos.x, pad.pos.z);
      ctx.fillStyle = '#aaff00';
      ctx.fillRect(m.x - 1.5, m.y - 1.5, 3, 3);
    }
    for (const ramp of this.track.ramps) {
      const m = toMap(ramp.pos.x, ramp.pos.z);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ff2a85';
      ctx.fill();
    }
    for (const box of this.track.itemBoxes) {
      if (box.respawnTimer > 0) continue;
      const m = toMap(box.basePos.x, box.basePos.z);
      ctx.fillStyle = '#00f5ff';
      ctx.fillRect(m.x - 1.3, m.y - 1.3, 2.6, 2.6);
    }
    for (const mine of this.track.mines) {
      const m = toMap(mine.pos.x, mine.pos.z);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ff2a55';
      ctx.fill();
    }
    if (this.projectiles) {
      for (const p of this.projectiles.projectiles) {
        const m = toMap(p.pos.x, p.pos.z);
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = p.type === 'BLUE_APEX' ? '#3b82f6' : (p.type === 'RED_SEEKER' ? '#ff2a55' : '#00ff88');
        ctx.fill();
      }
    }

    for (const r of this.racers) {
      const m = toMap(r.worldPos.x, r.worldPos.z);
      ctx.beginPath();
      ctx.arc(m.x, m.y, r.isPlayer ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = r.isPlayer ? '#ffffff' : `#${r.config.primary.toString(16).padStart(6, '0')}`;
      ctx.fill();
      if (r.isPlayer) {
        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  monitorAdaptiveQuality(dt) {
    if (this.qualityMode !== 'auto') return;
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 2.0) {
      const fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;

      if (fps < 46 && this.pixelScale > 0.85) {
        this.pixelScale = Math.max(0.85, this.pixelScale - 0.25);
        this.renderer.setPixelRatio(this.pixelScale);
        if (this.composer) this.composer.setPixelRatio(this.pixelScale);
        this.bloomPass.resolution.set(window.innerWidth * 0.6, window.innerHeight * 0.6);
      } else if (fps > 57 && this.pixelScale < Math.min(window.devicePixelRatio, 1.75)) {
        this.pixelScale = Math.min(Math.min(window.devicePixelRatio, 1.75), this.pixelScale + 0.15);
        this.renderer.setPixelRatio(this.pixelScale);
        if (this.composer) this.composer.setPixelRatio(this.pixelScale);
      }
    }
  }

  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const isPaused = this.state === 'PAUSED';
    if (!isPaused) {
      this.simTime += dt;
    }
    const time = this.simTime;

    if (!isPaused) {
      this.monitorAdaptiveQuality(dt);
    }

    if (this.track && !isPaused) {
      this.track.update(dt, time);
    }

    if (this.state === 'COUNTDOWN') {
      this.countdownTimer -= dt;
      const ceilVal = Math.ceil(this.countdownTimer);
      const banner = document.getElementById('countdown-banner');
      const player = this.racers[0];
      const ctrl = this.readPlayerControls();

      if (ctrl.throttle > 0.2) {
        player.countdownThrottleTime += dt;
      } else {
        player.countdownThrottleTime = Math.max(0, player.countdownThrottleTime - dt * 1.5);
      }

      if (ceilVal !== this.countdownLastInt && ceilVal >= 1 && ceilVal <= 3) {
        this.countdownLastInt = ceilVal;
        banner.textContent = String(ceilVal);
        this.audio.playCountdown(false);
      }

      if (this.countdownTimer <= 0) {
        banner.textContent = 'GO!';
        banner.style.opacity = '1';
        this.audio.playCountdown(true);
        this.environment.triggerPulse(1.0);

        if (player.countdownThrottleTime > 1.45) {
          player.spinOutTimer = 0.72;
          this.setRacerStatus(player, 'OVER-REV STALL!', 'red', 1.6);
          this.audio.playRocketStart(false);
          this.screenShake = Math.max(this.screenShake, 0.45);
        } else if (player.countdownThrottleTime >= 0.20 && player.countdownThrottleTime <= 0.95) {
          player.overdriveTimer = 2.1;
          player.speed = 150;
          this.setRacerStatus(player, 'ROCKET START // HYPER LAUNCH!', 'gold', 1.8);
          this.audio.playRocketStart(true);
          this.screenShake = Math.max(this.screenShake, 0.26);
        }

        this.setState('RACING', { keepBanner: true });
        this.goBannerTimeout = setTimeout(() => {
          banner.style.opacity = '0';
          this.goBannerTimeout = null;
        }, 550);
      }

      for (const r of this.racers) r.syncTransform(this.track, dt, time, false);
    } else if (this.state === 'RACING') {
      this.raceElapsed += dt;
      const player = this.racers[0];

      for (const r of this.racers) {
        this.stepRacerPhysics(r, dt, time, player.totalProgress);
        if (this.state !== 'RACING') break;
      }

      if (this.state === 'RACING') {
        this.resolveBikeCollisions();

        const lockedBySeeker = this.projectiles.update(
          dt,
          time,
          this.track,
          this.racers,
          (hitRacer, projType) => {
            const label = projType === 'BLUE_APEX'
              ? 'APEX STRIKER BLAST!'
              : (projType === 'RED_SEEKER' ? 'SEEKER DART IMPACT!' : 'PLASMA BOLT HIT!');
            const tone = projType === 'BLUE_APEX' ? 'cyan' : 'red';
            this.damageRacer(hitRacer, label, tone);
          },
          this.sparks
        );

        const warningPill = document.getElementById('incoming-warning');
        if (warningPill) {
          warningPill.classList.toggle('active', lockedBySeeker && player.starTimer <= 0);
        }

        this.updateHUD();
        const isHyper =
          player.isBoosting ||
          player.overdriveTimer > 0 ||
          player.miniTurboTimer > 0 ||
          player.goldenRushTimer > 0 ||
          player.starTimer > 0;
        this.audio.updateEngine(
          Math.min(1, Math.max(0, player.speed / 160)),
          isHyper,
          true,
          player.starTimer > 0
        );
      }
    } else if (this.state === 'MENU' || this.state === 'SETTINGS') {
      for (const r of this.racers) {
        r.u = (r.u + dt * 0.014) % 1;
        r.speed = 58;
        r.syncTransform(this.track, dt, time, false);
      }
    }

    const player = this.racers[0];
    const isPlayerBoosting =
      this.state === 'RACING' &&
      (player?.isBoosting ||
        (player?.overdriveTimer || 0) > 0 ||
        (player?.miniTurboTimer || 0) > 0 ||
        (player?.goldenRushTimer || 0) > 0 ||
        (player?.starTimer || 0) > 0);
    if (!isPaused) {
      this.environment.update(dt, time, isPlayerBoosting);
      this.sparks.update(dt);
      this.updateCamera(dt, time);
    }

    this.postShaderPass.uniforms.uTime.value = time;
    this.postShaderPass.uniforms.uAberration.value = isPlayerBoosting ? 0.0026 : 0.0008;
    if (this.bloomPass) {
      const targetBloom = isPlayerBoosting ? 0.40 : 0.28;
      this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, targetBloom, 0.12);
    }

    this.composer.render();
  }
}

function bootGame() {
  if (window.location.protocol === 'file:') return;
  const game = new NeonCircuitGame();
  window.__NEON_GAME__ = game;
  game.initAsync().catch((err) => {
    console.error('NEON 4 initialization failed:', err);
    document.getElementById('screen-loading')?.classList.remove('active');
    document.getElementById('screen-menu')?.classList.remove('active');
    const errScreen = document.getElementById('screen-error');
    const errMsg = document.getElementById('error-message');
    if (errMsg && err?.message) {
      errMsg.textContent = `Initialization error: ${err.message}. Please ensure WebGL2 and hardware acceleration are enabled, and serve the project over HTTP.`;
    }
    errScreen?.classList.add('active');
  });
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootGame, { once: true });
} else {
  bootGame();
}