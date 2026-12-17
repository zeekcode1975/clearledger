import * as THREE from 'three';

export function createRNG(seed) {
  let s = (seed >>> 0) || 1337;
  return () => {
    s += 0x6D2B79F5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeGlowSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.96)');
  g.addColorStop(0.26, 'rgba(255,220,130,0.58)');
  g.addColorStop(0.60, 'rgba(0,245,255,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Matte asphalt with subtle surface grain and conventional lane markings.
export function makeRoadSurfaceTextures() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#24282c';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const shade = ((x * 17 + y * 31) % 13) - 6;
      ctx.fillStyle = `rgba(${shade > 0 ? 255 : 0}, ${shade > 0 ? 255 : 0}, ${shade > 0 ? 255 : 0}, ${Math.abs(shade) * 0.003})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  ctx.fillStyle = '#aeb4b8';
  ctx.fillRect(18, 0, 4, size);
  ctx.fillRect(size - 22, 0, 4, size);
  for (const x of [102, 205, 307, 410]) {
    for (let y = 0; y < size; y += 128) {
      ctx.fillRect(x - 1, y, 2, 34);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = 256;
  rCanvas.height = 256;
  const rCtx = rCanvas.getContext('2d');
  rCtx.fillStyle = '#ededed';
  rCtx.fillRect(0, 0, 256, 256);
  const roughMap = new THREE.CanvasTexture(rCanvas);
  roughMap.wrapS = THREE.RepeatWrapping;
  roughMap.wrapT = THREE.RepeatWrapping;

  return { map, roughMap };
}

// Raised electric-cyan circuit curb texture with hexagonal node pads
export function makeCircuitCurbTexture() {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const e = document.createElement('canvas');
  e.width = w;
  e.height = h;
  const eCtx = e.getContext('2d');

  ctx.fillStyle = '#0c152c';
  ctx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  for (const tCtx of [ctx, eCtx]) {
    tCtx.fillStyle = '#00f5ff';
    tCtx.fillRect(0, 0, 22, h);
    tCtx.fillRect(w - 22, 0, 22, h);

    tCtx.fillStyle = '#b8ffff';
    tCtx.fillRect(6, 0, 8, h);
    tCtx.fillRect(w - 14, 0, 8, h);
  }

  for (let row = 0; row < 4; row++) {
    const cy = row * 128 + 64;
    const cx = w * 0.5;
    const r = 34;

    for (const tCtx of [ctx, eCtx]) {
      tCtx.strokeStyle = '#00f5ff';
      tCtx.lineWidth = 6;
      tCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (k === 0) tCtx.moveTo(px, py);
        else tCtx.lineTo(px, py);
      }
      tCtx.closePath();
      tCtx.stroke();

      tCtx.fillStyle = 'rgba(0, 245, 255, 0.35)';
      tCtx.fill();

      tCtx.fillStyle = '#00f5ff';
      tCtx.fillRect(20, cy - 4, cx - r - 20, 8);
      tCtx.fillRect(cx + r, cy - 4, w - 20 - (cx + r), 8);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

export function makeHazardBannerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#180914';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = '#ff9900';
  for (let x = -128; x < 384; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 20, 0);
    ctx.lineTo(x - 24, 128);
    ctx.lineTo(x - 44, 128);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(10, 12, 24, 0.88)';
  ctx.fillRect(0, 34, 256, 60);
  ctx.strokeStyle = '#ff2a55';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 34, 252, 60);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CAUTION', 128, 65);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeGantrySignTexture(label, accentHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  const colorStr = `#${accentHex.toString(16).padStart(6, '0')}`;

  ctx.fillStyle = 'rgba(8, 14, 32, 0.92)';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = colorStr;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = colorStr;
  ctx.fillRect(16, 16, 14, 96);
  ctx.fillRect(482, 16, 14, 96);

  ctx.fillStyle = '#eaf6ff';
  ctx.font = '900 44px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// PROCEDURAL PBR MOTORCYCLE TEXTURES
// ============================================================================

let _carbonCache = null;
export function makeCarbonFiberTextures() {
  if (_carbonCache) return _carbonCache;

  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d');

  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rCtx = r.getContext('2d');

  ctx.fillStyle = '#0c101b';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#707070';
  rCtx.fillRect(0, 0, size, size);

  const cell = 12;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 2 === 0;
      const g = phase
        ? ctx.createLinearGradient(x, y, x + cell, y)
        : ctx.createLinearGradient(x, y, x, y + cell);
      g.addColorStop(0, '#101522');
      g.addColorStop(0.5, '#2b354a');
      g.addColorStop(1, '#0b0f19');
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

      const bg = phase
        ? bCtx.createLinearGradient(x, y, x + cell, y)
        : bCtx.createLinearGradient(x, y, x, y + cell);
      bg.addColorStop(0, '#444444');
      bg.addColorStop(0.5, '#ececec');
      bg.addColorStop(1, '#303030');
      bCtx.fillStyle = bg;
      bCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

      rCtx.fillStyle = phase ? '#444444' : '#7a7a7a';
      rCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 5);

  const roughnessMap = new THREE.CanvasTexture(r);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 5);

  _carbonCache = { map, bumpMap, roughnessMap };
  return _carbonCache;
}

// Wide cyber-tire with glowing circumferential tread stripes
export function makeTireTreadTextures(glowHex = 0xd8ff00, isHero = false) {
  const w = 512;
  const h = 256;

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const b = document.createElement('canvas');
  b.width = w;
  b.height = h;
  const bCtx = b.getContext('2d');

  const r = document.createElement('canvas');
  r.width = w;
  r.height = h;
  const rCtx = r.getContext('2d');

  const e = document.createElement('canvas');
  e.width = w;
  e.height = h;
  const eCtx = e.getContext('2d');

  const glowCol = `#${glowHex.toString(16).padStart(6, '0')}`;

  ctx.fillStyle = '#12141c';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#cfcfcf';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#b0b0b0';
  rCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  const bandYs = isHero ? [52, 88, 124, 160, 196] : [68, 124, 180];
  const bandH = isHero ? 12 : 10;

  for (const by of bandYs) {
    ctx.fillStyle = '#07080d';
    ctx.fillRect(0, by - 3, w, bandH + 6);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, by - 3, w, bandH + 6);

    ctx.fillStyle = glowCol;
    ctx.fillRect(0, by, w, bandH);
    eCtx.fillStyle = glowCol;
    eCtx.fillRect(0, by, w, bandH);

    ctx.fillStyle = 'rgba(255, 255, 235, 0.65)';
    ctx.fillRect(0, by + 3, w, Math.max(2, bandH - 6));
    eCtx.fillStyle = 'rgba(255, 255, 220, 0.72)';
    eCtx.fillRect(0, by + 3, w, Math.max(2, bandH - 6));
  }

  const step = 32;
  for (let x = -step; x < w + step; x += step) {
    for (const [tCtx, col, lw] of [[ctx, '#090b10', 4], [bCtx, '#1a1a1a', 5]]) {
      tCtx.strokeStyle = col;
      tCtx.lineWidth = lw;
      tCtx.beginPath();
      tCtx.moveTo(x, 38);
      tCtx.lineTo(x + 14, 12);
      tCtx.moveTo(x, 218);
      tCtx.lineTo(x + 14, 244);
      tCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 1);

  const roughnessMap = new THREE.CanvasTexture(r);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 1);

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(2, 1);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, bumpMap, roughnessMap, emissiveMap };
}

// Glowing hexagonal honeycomb dorsal spine texture (amber, gold & crimson cells)
export function makeHoneycombSpineTextures() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d');

  const e = document.createElement('canvas');
  e.width = size;
  e.height = size;
  const eCtx = e.getContext('2d');

  ctx.fillStyle = '#0c0806';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const r = 20;
  const dx = r * 1.732;
  const dy = r * 1.5;

  const cellPalette = [
    '#ffb700', '#ff8800', '#ff3b1f', '#ffd84d',
    '#ff6a00', '#e62215', '#ffaa00', '#ff4d00'
  ];

  let idx = 0;
  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
      const cy = row * dy;
      const fillCol = cellPalette[(idx * 7 + row * 3 + 64) % cellPalette.length];
      idx++;

      const traceHex = (tCtx, rad) => {
        tCtx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2 + Math.PI / 6;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (k === 0) tCtx.moveTo(px, py);
          else tCtx.lineTo(px, py);
        }
        tCtx.closePath();
      };

      traceHex(ctx, r * 0.82);
      ctx.fillStyle = fillCol;
      ctx.fill();

      traceHex(eCtx, r * 0.82);
      eCtx.fillStyle = fillCol;
      eCtx.fill();

      traceHex(eCtx, r * 0.48);
      eCtx.fillStyle = 'rgba(255, 240, 175, 0.68)';
      eCtx.fill();

      traceHex(bCtx, r * 0.84);
      bCtx.fillStyle = '#454545';
      bCtx.fill();
      traceHex(bCtx, r * 0.94);
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 4;
      bCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.2, 2.2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 2.2);

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(2.2, 2.2);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, bumpMap, emissiveMap };
}

// Hero glossy orange-gold carapace + stealth-black rival carapace textures
export function makeCyberArmorTextures(primaryHex, accentHex, bodyHex = 0xff9500, isHeroOrange = false) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d');

  const e = document.createElement('canvas');
  e.width = size;
  e.height = size;
  const eCtx = e.getContext('2d');

  const pCol = `#${primaryHex.toString(16).padStart(6, '0')}`;
  const aCol = `#${accentHex.toString(16).padStart(6, '0')}`;
  const bCol = `#${bodyHex.toString(16).padStart(6, '0')}`;

  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  if (isHeroOrange) {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#ff8800');
    grad.addColorStop(0.45, '#ffaa11');
    grad.addColorStop(0.8, '#ff9200');
    grad.addColorStop(1, '#e66c00');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#0d0e14';
    bCtx.fillStyle = '#242424';
    for (let i = 0; i < 6; i++) {
      const sx = 95 + i * 52;
      ctx.beginPath();
      ctx.moveTo(sx, 78);
      ctx.lineTo(sx + 26, 78);
      ctx.lineTo(sx - 18, 195);
      ctx.lineTo(sx - 44, 195);
      ctx.closePath();
      ctx.fill();

      bCtx.beginPath();
      bCtx.moveTo(sx, 78);
      bCtx.lineTo(sx + 26, 78);
      bCtx.lineTo(sx - 18, 195);
      bCtx.lineTo(sx - 44, 195);
      bCtx.closePath();
      bCtx.fill();

      ctx.beginPath();
      ctx.moveTo(sx + 10, 315);
      ctx.lineTo(sx + 34, 315);
      ctx.lineTo(sx - 12, 430);
      ctx.lineTo(sx - 36, 430);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(20, 12, 6, 0.85)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 245);
    ctx.lineTo(220, 225);
    ctx.lineTo(390, 260);
    ctx.lineTo(512, 240);
    ctx.stroke();

    eCtx.strokeStyle = '#ffaa00';
    eCtx.lineWidth = 2.2;
    eCtx.beginPath();
    eCtx.moveTo(0, 248);
    eCtx.lineTo(220, 228);
    eCtx.lineTo(390, 263);
    eCtx.lineTo(512, 243);
    eCtx.stroke();
  } else {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, bCol);
    grad.addColorStop(0.5, '#151926');
    grad.addColorStop(1, '#080a10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 160);
    ctx.lineTo(240, 135);
    ctx.lineTo(512, 175);
    ctx.moveTo(0, 340);
    ctx.lineTo(260, 315);
    ctx.lineTo(512, 355);
    ctx.stroke();

    for (const [tCtx, lw] of [[ctx, 4.5], [eCtx, 5.5]]) {
      tCtx.strokeStyle = pCol;
      tCtx.lineWidth = lw;
      tCtx.beginPath();
      tCtx.moveTo(0, 162);
      tCtx.lineTo(240, 137);
      tCtx.lineTo(512, 177);
      tCtx.stroke();

      tCtx.strokeStyle = aCol;
      tCtx.beginPath();
      tCtx.moveTo(0, 342);
      tCtx.lineTo(260, 317);
      tCtx.lineTo(512, 357);
      tCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, bumpMap, emissiveMap };
}

export function makeBoostPadTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 256, 0);
  bg.addColorStop(0, '#00f5ff');
  bg.addColorStop(0.12, '#072a28');
  bg.addColorStop(0.5, '#0e3f20');
  bg.addColorStop(0.88, '#072a28');
  bg.addColorStop(1, '#00f5ff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);

  for (let row = 0; row < 4; row++) {
    const baseY = row * 128 + 104;
    ctx.strokeStyle = '#aaff00';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(38, baseY);
    ctx.lineTo(128, baseY - 76);
    ctx.lineTo(218, baseY);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(48, baseY - 2);
    ctx.lineTo(128, baseY - 70);
    ctx.lineTo(208, baseY - 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#00f5ff';
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(242, 0, 14, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function makeRampDeckTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 256, 0);
  bg.addColorStop(0, '#ff00aa');
  bg.addColorStop(0.10, '#190c2e');
  bg.addColorStop(0.5, '#111d3a');
  bg.addColorStop(0.90, '#190c2e');
  bg.addColorStop(1, '#ff00aa');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);

  for (let row = 0; row < 3; row++) {
    const baseY = row * 170 + 136;
    ctx.strokeStyle = '#ff2a85';
    ctx.lineWidth = 20;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(40, baseY);
    ctx.lineTo(128, baseY - 82);
    ctx.lineTo(216, baseY);
    ctx.stroke();

    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(52, baseY - 4);
    ctx.lineTo(128, baseY - 74);
    ctx.lineTo(204, baseY - 4);
    ctx.stroke();
  }

  ctx.fillStyle = '#ff00aa';
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(242, 0, 14, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}


// ============================================================================
// STADIUM CROWD (grandstand seating, with sparse glowing phone-lights)
// ============================================================================
export function makeCrowdTexture() {
  const S = 256, cell = 8;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const a = mk(), b = mk();
  const ca = a.getContext('2d'), cb = b.getContext('2d');
  ca.fillStyle = '#0a0e22'; ca.fillRect(0, 0, S, S);
  cb.fillStyle = '#000000'; cb.fillRect(0, 0, S, S);
  const rng = createRNG(7771);
  const shirts = ['#1b2a5e', '#5a1d4e', '#6b2a16', '#0f4b5c', '#2c2c3a', '#7a1f3d', '#223b7a'];
  const skins = ['#c9a98c', '#8d5a3b', '#e0b99a', '#5e3b26'];
  const glows = ['#00f5ff', '#ffffff', '#ff7a1a', '#ff2a85'];
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      ca.fillStyle = shirts[(rng() * shirts.length) | 0];
      ca.fillRect(x + 1, y + 3, cell - 2, cell - 3);
      ca.fillStyle = skins[(rng() * skins.length) | 0];
      ca.beginPath(); ca.arc(x + cell / 2, y + 2.5, 2, 0, Math.PI * 2); ca.fill();
      if (rng() < 0.07) {
        cb.fillStyle = glows[(rng() * glows.length) | 0];
        cb.fillRect(x + cell / 2 - 1, y + cell / 2, 2, 2);
      }
    }
  }
  const wrap = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: wrap(a), emissiveMap: wrap(b) };
}

// Procedural obsidian tech-suit & glowing Tron circuit textures (matched to reference suit)
export function makeTronSuitTextures(primaryHex = 0x00f0ff, accentHex = 0xb8ffff) {
  const size = 1024;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = mapCanvas.height = size;
  const ctx = mapCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const pCol = '#' + new THREE.Color(primaryHex).getHexString();
  const aCol = '#' + new THREE.Color(accentHex).getHexString();

  // Deep matte obsidian tactical neoprene base
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle micro-hex tactical weave
  const hexR = 10;
  const hexH = Math.sqrt(3) * hexR;
  ctx.strokeStyle = 'rgba(110, 150, 190, 0.04)';
  ctx.lineWidth = 1.0;
  bCtx.strokeStyle = '#6c6c6c';
  bCtx.lineWidth = 1.0;
  for (let row = 0; row < size / hexH + 2; row++) {
    for (let col = 0; col < size / (hexR * 1.5) + 2; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH * 0.5);
      for (const tCtx of [ctx, bCtx]) {
        tCtx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (Math.PI / 3) * k;
          const px = cx + Math.cos(ang) * (hexR - 1.2);
          const py = cy + Math.sin(ang) * (hexR - 1.2);
          if (k === 0) tCtx.moveTo(px, py);
          else tCtx.lineTo(px, py);
        }
        tCtx.closePath();
        tCtx.stroke();
      }
    }
  }

  // Precision armor panel seams
  ctx.strokeStyle = '#111824';
  ctx.lineWidth = 4;
  bCtx.strokeStyle = '#3a3a3a';
  bCtx.lineWidth = 5;
  for (const tCtx of [ctx, bCtx]) {
    tCtx.beginPath();
    tCtx.moveTo(size * 0.14, size * 0.25);
    tCtx.lineTo(size * 0.86, size * 0.25);
    tCtx.moveTo(size * 0.14, size * 0.75);
    tCtx.lineTo(size * 0.86, size * 0.75);
    tCtx.moveTo(size * 0.50, size * 0.06);
    tCtx.lineTo(size * 0.50, size * 0.94);
    tCtx.stroke();
  }

  const drawCircuitStroke = (pathFn, width, bright = false) => {
    for (const tCtx of [ctx, eCtx]) {
      tCtx.save();
      tCtx.lineCap = 'round';
      tCtx.lineJoin = 'round';
      tCtx.strokeStyle = pCol;
      tCtx.shadowColor = pCol;
      tCtx.shadowBlur = bright ? 16 : 10;
      tCtx.lineWidth = width + 3;
      pathFn(tCtx);
      tCtx.stroke();

      tCtx.strokeStyle = bright ? '#ffffff' : aCol;
      tCtx.shadowBlur = 3;
      tCtx.lineWidth = Math.max(2, width * 0.45);
      pathFn(tCtx);
      tCtx.stroke();
      tCtx.restore();
    }
    bCtx.save();
    bCtx.strokeStyle = '#c8c8c8';
    bCtx.lineWidth = width + 5;
    bCtx.lineCap = 'round';
    pathFn(bCtx);
    bCtx.stroke();
    bCtx.restore();
  };

  // Collar circuit ring (u = 0.86)
  drawCircuitStroke((c) => {
    c.beginPath();
    c.moveTo(size * 0.86, 0);
    c.lineTo(size * 0.86, size);
  }, 8, true);

  // Dorsal spine & shoulder blade conduits (v = 0.25 -> y = 0.25 * size)
  const backY = size * 0.25;
  for (const side of [-1, 1]) {
    drawCircuitStroke((c) => {
      c.beginPath();
      c.moveTo(size * 0.08, backY + side * 40);
      c.lineTo(size * 0.44, backY + side * 50);
      c.lineTo(size * 0.66, backY + side * 86);
      c.lineTo(size * 0.85, backY + side * 60);
    }, 10, true);
  }

  // Front pectoral & sternum circuit lines (v = 0.75 -> y = 0.75 * size)
  const frontY = size * 0.75;
  drawCircuitStroke((c) => {
    c.beginPath();
    c.moveTo(size * 0.40, frontY);
    c.lineTo(size * 0.78, frontY);
  }, 9, true);
  for (const side of [-1, 1]) {
    drawCircuitStroke((c) => {
      c.beginPath();
      c.moveTo(size * 0.08, frontY + side * 44);
      c.lineTo(size * 0.48, frontY + side * 48);
      c.lineTo(size * 0.62, frontY + side * 94);
      c.lineTo(size * 0.80, frontY + side * 82);
      c.lineTo(size * 0.86, frontY + side * 34);
    }, 10, true);
  }

  const map = new THREE.CanvasTexture(mapCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, emissiveMap, bumpMap };
}

// Pure Gloss-Obsidian Lightcycle Bodywork Texture (deep mirror-black with subtle panel seams only;
// all glowing light-lines are crisp 3D geometry so the shell stays pure sleek black!)
export function makeLightcycleArmorTextures(primaryHex = 0x00f0ff, accentHex = 0xb8ffff, bodyHex = 0x04060b) {
  const size = 512;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = mapCanvas.height = size;
  const ctx = mapCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const baseCol = '#' + new THREE.Color(bodyHex).getHexString();
  ctx.fillStyle = baseCol;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Clean subtle machined panel joints
  ctx.strokeStyle = '#111826';
  ctx.lineWidth = 2;
  bCtx.strokeStyle = '#484848';
  bCtx.lineWidth = 3;
  for (const tCtx of [ctx, bCtx]) {
    tCtx.beginPath();
    tCtx.moveTo(0, size * 0.50); tCtx.lineTo(size, size * 0.50);
    tCtx.moveTo(size * 0.35, 0); tCtx.lineTo(size * 0.35, size);
    tCtx.moveTo(size * 0.70, 0); tCtx.lineTo(size * 0.70, size);
    tCtx.stroke();
  }

  const map = new THREE.CanvasTexture(mapCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, emissiveMap: null, bumpMap };
}

// Illuminated cyberpunk skyscraper facade texture
export function makeSkyscraperWindowTexture() {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const e = document.createElement('canvas');
  e.width = w;
  e.height = h;
  const eCtx = e.getContext('2d');

  ctx.fillStyle = '#070b16';
  ctx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const palette = ['#00f5ff', '#38bdf8', '#ff8c00', '#ff2a85', '#a855f7', '#e0f2fe'];
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 8; y < h - 8; y += 12) {
    const rowLit = rand() > 0.22;
    const rowColor = palette[Math.floor(rand() * palette.length)];
    for (let x = 10; x < w - 10; x += 16) {
      if (!rowLit || rand() < 0.36) continue;
      const col = rand() < 0.78 ? rowColor : palette[Math.floor(rand() * palette.length)];
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 10, 6);
      eCtx.fillStyle = col;
      eCtx.fillRect(x, y, 10, 6);
    }
  }

  // Vertical architectural neon accent strips on building edges
  for (const sx of [2, w - 5]) {
    ctx.fillStyle = '#00f5ff';
    ctx.fillRect(sx, 0, 3, h);
    eCtx.fillStyle = '#00f5ff';
    eCtx.fillRect(sx, 0, 3, h);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(e);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}
