import * as THREE from 'three';
import {
  createRNG,
  makeHazardBannerTexture,
  makeGantrySignTexture,
  makeCarbonFiberTextures,
  makeTireTreadTextures,
  makeCircuitCurbTexture,
  makeBoostPadTexture,
  makeRampDeckTexture,
  makeTronSuitTextures,
  makeLightcycleArmorTextures,
  makeSkyscraperWindowTexture
} from './textures.js';

export const RIDER_CONFIGS = [
  { name: 'YOU // GRID RUNNER',  primary: 0x00f0ff, accent: 0xb8ffff, body: 0x05080f, tireStripe: 0x00f0ff, isPlayer: true, isHeroOrange: false },
  { name: 'RINZLER // SOLARIS',  primary: 0xff6a00, accent: 0xffc864, body: 0x08070a, tireStripe: 0xff6a00, skill: 0.96, aggression: 0.85, basePace: 1.01 },
  { name: 'CLU // GOLD APEX',    primary: 0xffc800, accent: 0xfff0a0, body: 0x090806, tireStripe: 0xffc800, skill: 0.92, aggression: 0.45, basePace: 0.99 },
  { name: 'KIRA // CRIMSON',     primary: 0xff1e42, accent: 0xff8098, body: 0x0a0609, tireStripe: 0xff1e42, skill: 0.89, aggression: 0.72, basePace: 0.97 },
  { name: 'ORION // VIOLET',     primary: 0xd946ef, accent: 0xf6a6ff, body: 0x09060e, tireStripe: 0xd946ef, skill: 0.86, aggression: 0.90, basePace: 0.95 },
  { name: 'NOVA // EMERALD',     primary: 0x00ff88, accent: 0xa6ffd4, body: 0x060b09, tireStripe: 0x00ff88, skill: 0.83, aggression: 0.35, basePace: 0.93 }
];

function createLoftedShell(stations, radialSegs = 36) {
  const rings = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rings; i++) {
    const st = stations[i];
    const u = i / Math.max(1, rings - 1);
    const exp = st.exp || 2.0;
    const cx = st.x || 0;
    const cy = st.y;
    const cz = st.z;
    const rx = Math.max(0.001, st.rx);
    const ry = Math.max(0.001, st.ry);
    const pinchTop = st.pinchTop || 1.0;

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const sx = Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / exp);
      const sy = Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / exp);

      const widthMod = sinT > 0 ? (1.0 - (1.0 - pinchTop) * sinT) : 1.0;
      positions.push(cx + sx * rx * widthMod, cy + sy * ry, cz);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createWheelShroud(radius, halfWidth, arcStart, arcEnd, thickness = 0.065) {
  const segsU = 28;
  const segsV = 12;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segsU; i++) {
    const u = i / segsU;
    const ang = arcStart + (arcEnd - arcStart) * u;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const tipTaper = 0.78 + 0.22 * Math.sin(u * Math.PI);
    const hw = halfWidth * tipTaper;

    for (let j = 0; j <= segsV; j++) {
      const v = j / segsV;
      const across = (v - 0.5) * 2;
      const crown = (1 - across * across) * thickness;
      const r = radius + crown;
      positions.push(across * hw, sinA * r, cosA * r);
      uvs.push(u, v);
    }
  }

  const stride = segsV + 1;
  for (let i = 0; i < segsU; i++) {
    for (let j = 0; j < segsV; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Reusable scratch math objects for zero-GC fluid IK & animation
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikPerp = new THREE.Vector3();
const _limbDir = new THREE.Vector3();
const _limbRight = new THREE.Vector3();
const _limbFwd = new THREE.Vector3();
const _limbMat = new THREE.Matrix4();
const _wristTmp = new THREE.Vector3();
const _elbowTmp = new THREE.Vector3();
const _kneeTmp = new THREE.Vector3();
const _ankleTmp = new THREE.Vector3();
const _invGroupQ = new THREE.Quaternion();
const _invUpperQ = new THREE.Quaternion();
const RIDER_BONE_AXIS = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// GLB BIKE PARTS (Body.glb + wheel.glb, textured from Body.png / Wheel.webp)
//
// Layout constants, in bike space (-Z is the front of the bike). They were
// chosen numerically so that: the seat sits under the rider's hips (0,0.88,0.26),
// the handlebar grips land at about (+-0.40, 0.95, -0.60), the body does not
// intersect either wheel, and the wheelbase stays close to the original.
// ---------------------------------------------------------------------------
const GLB_BODY_SCALE = 1.15;   // uniform: keeps the model's real proportions
const GLB_BODY_Y = 0.65;       // lifts the belly just above the ground
const GLB_BODY_Z = -0.085;     // slides the body so the seat is under the rider
// Wheel layout, measured from the reference render of the finished bike
// (same canvas as Body.png): both wheels are the same small size and sit
// tucked into the body, with the nose cowl over the front wheel and the tail
// fin passing through the rear wheel's hollow centre. Radius 0.42 also puts the
// tyre bottoms exactly on the ground for the body offset above.
const GLB_FRONT_WHEEL_Z = -1.14;
const GLB_FRONT_WHEEL_R = 0.42;
const GLB_FRONT_WHEEL_W = 0.50;
const GLB_REAR_WHEEL_Z = 0.97;
const GLB_REAR_WHEEL_R = 0.43;
const GLB_REAR_WHEEL_W = 0.56;
// The model's handlebars don't turn, so the visible steering is toned down to
// keep the tyre from cutting through the bodywork and the hands near the bars.
const GLB_STEER_VISUAL_SCALE = 0.4;

// Material that projects the colour art onto the mesh and fades to a plain dark
// finish on faces the projection can't cover (top, front, inner bore). The
// glow map is tinted by the rider colour so every bike keeps its own neon.
function makeProjectedBikeMaterial(tex, primaryHex, opts) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tex.map,
    emissive: new THREE.Color(primaryHex),
    emissiveMap: tex.glow,
    emissiveIntensity: opts.emissiveIntensity,
    metalness: opts.metalness,
    roughness: opts.roughness,
    clearcoat: opts.clearcoat,
    clearcoatRoughness: 0.22,
    side: THREE.DoubleSide
  });
  const fallback = opts.fallback;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sideW;\nvarying float vSideW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSideW = sideW;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSideW;')
      .replace(
        '#include <map_fragment>',
        `vec4 sampledDiffuseColor = texture2D( map, vMapUv );
         diffuseColor.rgb *= mix( vec3( ${fallback} ), sampledDiffuseColor.rgb, vSideW );`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
         totalEmissiveRadiance *= emissiveColor.rgb * vSideW;`
      );
  };
  mat.customProgramCacheKey = () => 'neon-projected-bike-v1';
  return mat;
}

function createTexturedGlbWheel(wheelTemplate, wheelTex, radius, width, primaryHex) {
  const wheelGroup = new THREE.Group();
  const model = wheelTemplate.clone(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const srcRadius = Math.max(size.x, size.y) * 0.5 || 1.0;
  const srcWidth = size.z || 0.64;
  const radialScale = radius / srcRadius;
  const widthScale = width / srcWidth;

  model.position.set(-center.x, -center.y, -center.z);
  const holder = new THREE.Group();
  holder.add(model);
  // Orient wheel from XY plane (axle Z) into YZ plane (axle X) to match wheel.rotation.x spin
  holder.rotation.y = Math.PI / 2;
  holder.scale.set(radialScale, radialScale, widthScale);

  const mat = wheelTex
    ? makeProjectedBikeMaterial(wheelTex, primaryHex, {
        emissiveIntensity: 1.55,
        metalness: 0.2,
        roughness: 0.58,
        clearcoat: 0.0,
        fallback: '0.012, 0.014, 0.018'
      })
    : new THREE.MeshStandardMaterial({
        color: 0x10151f,
        metalness: 0.4,
        roughness: 0.5,
        emissive: new THREE.Color(primaryHex),
        emissiveIntensity: 0.35,
        side: THREE.DoubleSide
      });
  model.traverse((child) => {
    if (child.isMesh) child.material = mat;
  });

  wheelGroup.add(holder);
  return wheelGroup;
}

function createTexturedGlbBody(bodyTemplate, bodyTex, primaryHex) {
  const bodyGroup = new THREE.Group();
  const model = bodyTemplate.clone(true);

  const mat = bodyTex
    ? makeProjectedBikeMaterial(bodyTex, primaryHex, {
        emissiveIntensity: 1.7,
        metalness: 0.55,
        roughness: 0.36,
        clearcoat: 0.6,
        fallback: '0.016, 0.019, 0.026'
      })
    : new THREE.MeshStandardMaterial({
        color: 0x141c2c,
        metalness: 0.5,
        roughness: 0.35,
        emissive: new THREE.Color(primaryHex),
        emissiveIntensity: 0.15,
        side: THREE.DoubleSide
      });
  model.traverse((child) => {
    if (child.isMesh) child.material = mat;
  });

  // Body.glb: nose points to -X, tail to +X, handlebars at the front (-X).
  // Rotating -90 deg about Y sends model -X to bike -Z (the front), model X to -bike Z.
  // The model's own coordinates are kept (no re-centering) so the baked UV
  // projection and the layout constants above stay valid.
  const holder = new THREE.Group();
  holder.add(model);
  holder.rotation.y = -Math.PI / 2;
  holder.scale.setScalar(GLB_BODY_SCALE);
  holder.position.set(0, GLB_BODY_Y, GLB_BODY_Z);

  bodyGroup.add(holder);
  return bodyGroup;
}

// True Hollow Hubless Lightcycle Wheel matching reference blueprint & side profile
function createHublessLightcycleWheel(radius, width, tireMat, darkTitaniumMat, alloyMat, primaryNeonMat, brightNeonMat) {
  const wheelGroup = new THREE.Group();
  const hw = width * 0.5;

  // 1. Wide sculpted hollow slick rubber tire (open center cavity, radius >= 0.71 * R)
  const tireProfile = [
    new THREE.Vector2(radius * 0.73, -hw * 0.92),
    new THREE.Vector2(radius * 0.86, -hw * 0.98),
    new THREE.Vector2(radius * 0.96, -hw * 0.86),
    new THREE.Vector2(radius * 1.00, -hw * 0.44),
    new THREE.Vector2(radius * 1.00,  hw * 0.44),
    new THREE.Vector2(radius * 0.96,  hw * 0.86),
    new THREE.Vector2(radius * 0.86,  hw * 0.98),
    new THREE.Vector2(radius * 0.73,  hw * 0.92),
    new THREE.Vector2(radius * 0.71,  hw * 0.76),
    new THREE.Vector2(radius * 0.71, -hw * 0.76),
    new THREE.Vector2(radius * 0.73, -hw * 0.92)
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 64);
  tireGeo.rotateZ(Math.PI / 2);
  wheelGroup.add(new THREE.Mesh(tireGeo, tireMat));

  // 2. Machined hollow titanium inner drive track ring (completely open through center!)
  const statorProfile = [
    new THREE.Vector2(radius * 0.655, -hw * 0.80),
    new THREE.Vector2(radius * 0.720, -hw * 0.82),
    new THREE.Vector2(radius * 0.720,  hw * 0.82),
    new THREE.Vector2(radius * 0.655,  hw * 0.80),
    new THREE.Vector2(radius * 0.640,  hw * 0.64),
    new THREE.Vector2(radius * 0.640, -hw * 0.64),
    new THREE.Vector2(radius * 0.655, -hw * 0.80)
  ];
  const statorGeo = new THREE.LatheGeometry(statorProfile, 60);
  statorGeo.rotateZ(Math.PI / 2);
  wheelGroup.add(new THREE.Mesh(statorGeo, darkTitaniumMat));

  // Subtle internal machined metallic groove ring inside the hollow bore
  const boreGrooveGeo = new THREE.TorusGeometry(radius * 0.648, 0.011, 10, 60);
  boreGrooveGeo.rotateY(Math.PI / 2);
  wheelGroup.add(new THREE.Mesh(boreGrooveGeo, alloyMat));

  // 3. Signature Luminous Hubless Rim Emitter Rings (exact glowing hollow-wheel look)
  const mainNeonRingGeo = new THREE.TorusGeometry(radius * 0.732, 0.025, 16, 64);
  mainNeonRingGeo.rotateY(Math.PI / 2);

  const innerHotRingGeo = new THREE.TorusGeometry(radius * 0.672, 0.014, 12, 60);
  innerHotRingGeo.rotateY(Math.PI / 2);

  const outerPinRingGeo = new THREE.TorusGeometry(radius * 0.845, 0.009, 10, 64);
  outerPinRingGeo.rotateY(Math.PI / 2);

  for (const side of [-1, 1]) {
    const mainRing = new THREE.Mesh(mainNeonRingGeo, primaryNeonMat);
    mainRing.position.x = side * hw * 0.90;
    wheelGroup.add(mainRing);

    const innerHot = new THREE.Mesh(innerHotRingGeo, brightNeonMat);
    innerHot.position.x = side * hw * 0.82;
    wheelGroup.add(innerHot);

    const outerPin = new THREE.Mesh(outerPinRingGeo, primaryNeonMat);
    outerPin.position.x = side * hw * 0.975;
    wheelGroup.add(outerPin);
  }

  return wheelGroup;
}

// Smooth organic anatomical limb geometry along +Y from y=0 (proximal joint) to y=1 (distal joint)
function createSculptedLimbGeometry(profile, radialSegs = 22) {
  const rings = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rings; i++) {
    const st = profile[i];
    const y = st.t;
    const rx = Math.max(0.002, st.rx);
    const rz = Math.max(0.002, st.rz);
    const ox = st.ox || 0;
    const oz = st.oz || 0;

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const px = ox + Math.cos(theta) * rx;
      const pz = oz + Math.sin(theta) * rz;
      positions.push(px, y, pz);
      uvs.push(y, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Creates a sculpted anatomical limb segment with an integrated curved glowing Tron conduit on its outer face
function createSculptedLimb(parent, profile, suitMat, neonMat, sideSign = 1, stripThickness = 0.011) {
  const group = new THREE.Group();
  const limbMesh = new THREE.Mesh(createSculptedLimbGeometry(profile, 22), suitMat);
  group.add(limbMesh);

  // Curved glowing Tron suit circuit strip hugging the outer muscle contour cleanly
  const stripPts = [];
  for (let i = 1; i < profile.length - 1; i++) {
    const st = profile[i];
    stripPts.push(new THREE.Vector3((st.ox || 0) + sideSign * (st.rx + stripThickness * 0.45), st.t, (st.oz || 0) * 0.6));
  }
  if (stripPts.length >= 2) {
    const curve = new THREE.CatmullRomCurve3(stripPts);
    const stripGeo = new THREE.TubeGeometry(curve, 16, stripThickness, 8, false);
    const stripMesh = new THREE.Mesh(stripGeo, neonMat);
    group.add(stripMesh);
  }

  parent.add(group);
  return group;
}

// Twist-free anatomical bone orientation from start -> end with stable anatomical upHint
function poseSculptedLimb(limbGroup, start, end, upHint) {
  _limbDir.subVectors(end, start);
  const length = _limbDir.length();
  if (length < 1e-4) return;
  _limbDir.multiplyScalar(1 / length);

  // Build orthonormal basis where +Y = bone axis, +X = outward lateral axis
  _limbFwd.crossVectors(upHint, _limbDir);
  if (_limbFwd.lengthSq() < 1e-5) {
    _limbFwd.set(0, 0, 1);
  } else {
    _limbFwd.normalize();
  }
  _limbRight.crossVectors(_limbDir, _limbFwd).normalize();

  _limbMat.makeBasis(_limbRight, _limbDir, _limbFwd);
  limbGroup.position.copy(start);
  limbGroup.quaternion.setFromRotationMatrix(_limbMat);
  limbGroup.scale.set(1, length, 1);
}

// Analytical 2-Bone Law-of-Cosines IK solver (zero limb stretching, zero flipping, zero NaNs)
function solveTwoBoneIK(rootPos, targetPos, len1, len2, poleDir, outMid) {
  _ikDir.subVectors(targetPos, rootPos);
  const rawDist = _ikDir.length();
  const maxDist = (len1 + len2) * 0.994;
  const minDist = Math.abs(len1 - len2) + 0.025;
  const dist = Math.min(maxDist, Math.max(minDist, rawDist));

  if (rawDist < 1e-5) {
    _ikDir.set(0, 0, -1);
  } else {
    _ikDir.multiplyScalar(1 / rawDist);
  }

  const proj = poleDir.dot(_ikDir);
  _ikPole.copy(poleDir).addScaledVector(_ikDir, -proj);
  if (_ikPole.lengthSq() < 1e-5) {
    _ikPole.set(0, 1, 0);
  } else {
    _ikPole.normalize();
  }

  const cosAngle = THREE.MathUtils.clamp((len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist), -1, 1);
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  outMid.copy(rootPos)
    .addScaledVector(_ikDir, len1 * cosAngle)
    .addScaledVector(_ikPole, len1 * sinAngle);
  return outMid;
}

// Exact Sculpted Tron Lightcycle + Cyber-Rider (Gloss-Obsidian + Electric-Cyan, Open Mid-Bay, Verified 2-Bone IK)
export function createCyberCycle(config, glowSpriteTex, cycleAssets = null) {
  const wheelTemplate = cycleAssets?.wheel || (cycleAssets?.isObject3D ? cycleAssets : null);
  const bodyTemplate = cycleAssets?.body || null;
  const bodyTex = cycleAssets?.textures?.body || null;
  const wheelTex = cycleAssets?.textures?.wheel || null;
  const hasGlbBody = !!bodyTemplate;
  const {
    primary: primaryHex = 0x00f0ff,
    accent: accentHex = 0xb8ffff,
    body: bodyHex = 0x04060b,
    tireStripe: tireStripeHex = 0x00f0ff,
    isPlayer = false
  } = config;

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const carbonTex = makeCarbonFiberTextures();
  const tireTex = makeTireTreadTextures(tireStripeHex, false);
  const lcArmorTex = makeLightcycleArmorTextures(primaryHex, accentHex, bodyHex);
  const tronSuitTex = makeTronSuitTextures(primaryHex, accentHex);

  const ownedTextures = [
    carbonTex.map, carbonTex.bumpMap, carbonTex.roughnessMap,
    tireTex.map, tireTex.bumpMap, tireTex.roughnessMap, tireTex.emissiveMap,
    lcArmorTex.map, lcArmorTex.bumpMap,
    tronSuitTex.map, tronSuitTex.bumpMap, tronSuitTex.emissiveMap
  ].filter(Boolean);

  // Deep Mirror-Obsidian Clearcoat Bodywork (sleek dark black with crisp cyan rim highlights)
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: 0x070a12,
    map: lcArmorTex.map,
    bumpMap: lcArmorTex.bumpMap,
    bumpScale: 0.005,
    metalness: 0.42,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05
  });

  // Dark Anodized Titanium & Carbon Structural Cutaway Frame
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1018,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.010,
    roughnessMap: carbonTex.roughnessMap,
    metalness: 0.55,
    roughness: 0.36,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25
  });

  const alloyMat = new THREE.MeshStandardMaterial({ color: 0x1e2636, metalness: 0.88, roughness: 0.26 });
  const darkTitaniumMat = new THREE.MeshStandardMaterial({ color: 0x080b12, metalness: 0.82, roughness: 0.28 });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d14,
    map: tireTex.map,
    bumpMap: tireTex.bumpMap,
    bumpScale: 0.016,
    emissive: primaryHex,
    emissiveMap: tireTex.emissiveMap,
    emissiveIntensity: 0.25,
    metalness: 0.10,
    roughness: 0.52
  });

  // Saturated, razor-crisp Electric-Cyan Light Strips
  const primaryNeonMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    emissive: primaryHex,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.05
  });
  const brightNeonMat = new THREE.MeshStandardMaterial({
    color: 0xe6ffff,
    emissive: primaryHex,
    emissiveIntensity: 2.15,
    roughness: 0.08,
    metalness: 0.05
  });
  const plasmaCoreMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    emissive: primaryHex,
    emissiveIntensity: 1.90,
    roughness: 0.14
  });

  // ============================================================================
  // 1. FRONT HOLLOW HUBLESS WHEEL & STEERING COLLAR (R = 0.58, Z = -1.62, Y = 0.58)
  // ============================================================================
  const wheelR = 0.58;
  const steerPivotPos = new THREE.Vector3(0, 0.72, -1.24);
  const frontSteeringGroup = new THREE.Group();
  frontSteeringGroup.position.copy(steerPivotPos);
  chassisGroup.add(frontSteeringGroup);

  const frontWheelZ = wheelTemplate ? GLB_FRONT_WHEEL_Z : -1.62;
  const frontWheelR = wheelTemplate ? GLB_FRONT_WHEEL_R : wheelR;
  const frontWheel = wheelTemplate
    ? createTexturedGlbWheel(wheelTemplate, wheelTex, frontWheelR, GLB_FRONT_WHEEL_W, primaryHex)
    : createHublessLightcycleWheel(
        wheelR, 0.52, tireMat, darkTitaniumMat, alloyMat, primaryNeonMat, brightNeonMat
      );
  frontWheel.position.set(0, frontWheelR - steerPivotPos.y, frontWheelZ - steerPivotPos.z);
  frontSteeringGroup.add(frontWheel);

  // Unified Sleek Gloss-Obsidian Front Hood & Canopy Cowl (wraps front wheel smoothly, ends at Z = -0.56!)
  const frontCanopyGeo = createLoftedShell([
    { z: -2.24 - steerPivotPos.z, y: 0.60 - steerPivotPos.y, rx: 0.05, ry: 0.04, exp: 2.1, pinchTop: 0.88 },
    { z: -2.06 - steerPivotPos.z, y: 0.90 - steerPivotPos.y, rx: 0.26, ry: 0.15, exp: 2.4, pinchTop: 0.84 },
    { z: -1.62 - steerPivotPos.z, y: 1.18 - steerPivotPos.y, rx: 0.32, ry: 0.12, exp: 2.5, pinchTop: 0.82 },
    { z: -1.14 - steerPivotPos.z, y: 1.24 - steerPivotPos.y, rx: 0.36, ry: 0.15, exp: 2.4, pinchTop: 0.82 },
    { z: -0.82 - steerPivotPos.z, y: 1.26 - steerPivotPos.y, rx: 0.34, ry: 0.16, exp: 2.3, pinchTop: 0.84 },
    { z: -0.56 - steerPivotPos.z, y: 1.18 - steerPivotPos.y, rx: 0.25, ry: 0.10, exp: 2.1, pinchTop: 0.88 }
  ], 36);
  if (!bodyTemplate) frontSteeringGroup.add(new THREE.Mesh(frontCanopyGeo, shellMat));

  // Tinted panoramic aero windscreen smoothly recessed into the upper front cowl
  const windscreenMat = new THREE.MeshPhysicalMaterial({
    color: 0x030710,
    metalness: 0.15,
    roughness: 0.05,
    transparent: true,
    opacity: 0.82,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03
  });
  const canopyGlassGeo = createLoftedShell([
    { z: -1.38 - steerPivotPos.z, y: 1.26 - steerPivotPos.y, rx: 0.05, ry: 0.02, exp: 2.0 },
    { z: -1.04 - steerPivotPos.z, y: 1.32 - steerPivotPos.y, rx: 0.23, ry: 0.07, exp: 2.2 },
    { z: -0.74 - steerPivotPos.z, y: 1.33 - steerPivotPos.y, rx: 0.22, ry: 0.07, exp: 2.2 },
    { z: -0.56 - steerPivotPos.z, y: 1.24 - steerPivotPos.y, rx: 0.08, ry: 0.03, exp: 2.0 }
  ], 24);
  if (!hasGlbBody) frontSteeringGroup.add(new THREE.Mesh(canopyGlassGeo, windscreenMat));

  // Continuous luminous cyan contour trim lines along both edges of the front hood & wheel arch
  for (const side of [-1, 1]) {
    if (hasGlbBody) continue; // the textured body already carries its own neon trim
    const fHoodCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.16, 0.72 - steerPivotPos.y, -2.18 - steerPivotPos.z),
      new THREE.Vector3(side * 0.28, 1.02 - steerPivotPos.y, -1.96 - steerPivotPos.z),
      new THREE.Vector3(side * 0.32, 1.22 - steerPivotPos.y, -1.56 - steerPivotPos.z),
      new THREE.Vector3(side * 0.36, 1.25 - steerPivotPos.y, -1.06 - steerPivotPos.z),
      new THREE.Vector3(side * 0.32, 1.22 - steerPivotPos.y, -0.64 - steerPivotPos.z)
    ]);
    frontSteeringGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(fHoodCurve, 32, 0.015, 8, false),
      brightNeonMat
    ));

    // Wheel-well inner arch light-line hugging the front tire
    const fWellPts = [];
    for (let k = 0; k <= 14; k++) {
      const ang = Math.PI * 0.04 + (Math.PI * 0.86) * (k / 14);
      fWellPts.push(new THREE.Vector3(
        side * 0.285,
        Math.sin(ang) * 0.625 + frontWheel.position.y,
        Math.cos(ang) * 0.625 + frontWheel.position.z
      ));
    }
    frontSteeringGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fWellPts), 22, 0.013, 8, false),
      primaryNeonMat
    ));

    // Internal hubless stator clamp arms
    const clampCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.24, 0.22, 0.38),
      new THREE.Vector3(side * 0.27, 0.04, 0.10),
      new THREE.Vector3(side * 0.27, -0.14, 0.14)
    ]);
    frontSteeringGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(clampCurve, 12, 0.038, 10, false),
      darkTitaniumMat
    ));
  }

  // Recessed Front Cockpit Handlebar Grips (exact reach = 0.57 units from rider shoulders!)
  // With the GLB body the hands target the model's own handlebar grips
  // (+-0.40, 0.95, -0.60 in bike space), expressed relative to the steering pivot.
  const gripLocalLeft = hasGlbBody ? new THREE.Vector3(-0.40, 0.23, 0.64) : new THREE.Vector3(-0.30, 0.26, 0.50);
  const gripLocalRight = hasGlbBody ? new THREE.Vector3(0.40, 0.23, 0.64) : new THREE.Vector3(0.30, 0.26, 0.50);
  for (const side of [-1, 1]) {
    if (hasGlbBody) continue; // the model has real handlebars; skip the procedural grip mounts
    const gripMount = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.16, 0.28, 0.32),
      new THREE.Vector3(side * 0.25, 0.27, 0.42),
      new THREE.Vector3(side * 0.31, 0.25, 0.51)
    ]);
    frontSteeringGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(gripMount, 10, 0.022, 10, false),
      alloyMat
    ));
    const gripRing = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.007, 8, 16), brightNeonMat);
    gripRing.position.set(side * 0.31, 0.25, 0.51);
    gripRing.rotation.y = side * 0.42;
    frontSteeringGroup.add(gripRing);
  }

  // ============================================================================
  // 2. REAR HOLLOW HUBLESS WHEEL & UNIFIED TAPERED TAIL COWL (R = 0.58, Z = +1.62)
  // ============================================================================
  const swingPivotPos = new THREE.Vector3(0, 0.54, 0.42);
  const rearSwingarmGroup = new THREE.Group();
  rearSwingarmGroup.position.copy(swingPivotPos);
  chassisGroup.add(rearSwingarmGroup);

  const rearWheelZ = wheelTemplate ? GLB_REAR_WHEEL_Z : 1.62;
  const rearWheelR = wheelTemplate ? GLB_REAR_WHEEL_R : wheelR;
  const rearWheel = wheelTemplate
    ? createTexturedGlbWheel(wheelTemplate, wheelTex, rearWheelR, GLB_REAR_WHEEL_W, primaryHex)
    : createHublessLightcycleWheel(
        wheelR, 0.58, tireMat, darkTitaniumMat, alloyMat, primaryNeonMat, brightNeonMat
      );
  rearWheel.position.set(0, rearWheelR - swingPivotPos.y, rearWheelZ - swingPivotPos.z);
  rearSwingarmGroup.add(rearWheel);

  // Unified Sleek Rear Tail Cowl rising smoothly behind the rider's hips over the rear wheel
  const rearTailGeo = createLoftedShell([
    { z: 0.34 - swingPivotPos.z, y: 0.90 - swingPivotPos.y, rx: 0.20, ry: 0.08, exp: 2.2, pinchTop: 0.88 },
    { z: 0.72 - swingPivotPos.z, y: 1.06 - swingPivotPos.y, rx: 0.30, ry: 0.12, exp: 2.4, pinchTop: 0.85 },
    { z: 1.16 - swingPivotPos.z, y: 1.18 - swingPivotPos.y, rx: 0.34, ry: 0.13, exp: 2.4, pinchTop: 0.83 },
    { z: 1.62 - swingPivotPos.z, y: 1.20 - swingPivotPos.y, rx: 0.34, ry: 0.12, exp: 2.5, pinchTop: 0.82 },
    { z: 2.04 - swingPivotPos.z, y: 0.96 - swingPivotPos.y, rx: 0.26, ry: 0.12, exp: 2.3, pinchTop: 0.85 },
    { z: 2.24 - swingPivotPos.z, y: 0.62 - swingPivotPos.y, rx: 0.07, ry: 0.05, exp: 2.0, pinchTop: 0.90 }
  ], 36);
  if (!bodyTemplate) rearSwingarmGroup.add(new THREE.Mesh(rearTailGeo, shellMat));

  for (const side of [-1, 1]) {
    if (hasGlbBody) continue; // textured body replaces the procedural tail, swingarm and neon lines
    // Structural swingarm beam
    const swingCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.25, 0.02, 0.04),
      new THREE.Vector3(side * 0.32, 0.04, 0.62),
      new THREE.Vector3(side * 0.32, 0.05, 0.80)
    ]);
    rearSwingarmGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(swingCurve, 14, 0.042, 10, false),
      darkTitaniumMat
    ));

    // Sweeping glowing cyan tail spine line from rider waist to rear tip
    const rTailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.22, 0.92 - swingPivotPos.y, 0.38 - swingPivotPos.z),
      new THREE.Vector3(side * 0.32, 1.10 - swingPivotPos.y, 0.84 - swingPivotPos.z),
      new THREE.Vector3(side * 0.35, 1.22 - swingPivotPos.y, 1.38 - swingPivotPos.z),
      new THREE.Vector3(side * 0.31, 1.16 - swingPivotPos.y, 1.84 - swingPivotPos.z),
      new THREE.Vector3(side * 0.16, 0.78 - swingPivotPos.y, 2.18 - swingPivotPos.z)
    ]);
    rearSwingarmGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(rTailCurve, 32, 0.015, 8, false),
      brightNeonMat
    ));

    // Rear wheel-well inner arch light-line
    const rWellPts = [];
    for (let k = 0; k <= 14; k++) {
      const ang = Math.PI * 0.06 + (Math.PI * 0.86) * (k / 14);
      rWellPts.push(new THREE.Vector3(
        side * 0.315,
        Math.sin(ang) * 0.628 + rearWheel.position.y,
        Math.cos(ang) * 0.628 + rearWheel.position.z
      ));
    }
    rearSwingarmGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rWellPts), 22, 0.013, 8, false),
      primaryNeonMat
    ));
  }

  // Vertical Light-Ribbon Emitter Slot directly behind the rear wheel
  // (Z = 2.22 on the original layout; follows the rear wheel when it moves)
  const emitterZ = rearWheelZ + rearWheelR + 0.02;
  const emitterK = rearWheelR / wheelR;          // 1.0 on the original layout
  const emitterY = rearWheelR - 0.06;
  const emitterHousing = new THREE.Mesh(
    createLoftedShell([
      { z: emitterZ - 0.16, y: emitterY + 0.02, rx: 0.10, ry: 0.40 * emitterK, exp: 2.4 },
      { z: emitterZ, y: emitterY, rx: 0.035, ry: 0.44 * emitterK, exp: 2.2 }
    ], 20),
    darkTitaniumMat
  );
  if (!hasGlbBody) chassisGroup.add(emitterHousing);

  const emitterSlit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.90 * emitterK, 12),
    brightNeonMat
  );
  emitterSlit.position.set(0, emitterY, emitterZ);
  if (!hasGlbBody) chassisGroup.add(emitterSlit);

  // ============================================================================
  // 3. OPEN MID-CHASSIS, SLEEK CURVED BELLY PAN & CUTAWAY PLASMA CORE
  // ============================================================================
  // Low contoured saddle cradle supporting the rider's pelvis at (0, 0.88, 0.26)
  const saddleBaseGeo = createLoftedShell([
    { z: -0.22, y: 0.72, rx: 0.19, ry: 0.08, exp: 2.3 },
    { z:  0.16, y: 0.74, rx: 0.21, ry: 0.09, exp: 2.3 },
    { z:  0.46, y: 0.80, rx: 0.22, ry: 0.10, exp: 2.3 }
  ], 24);
  if (!hasGlbBody) chassisGroup.add(new THREE.Mesh(saddleBaseGeo, frameMat));

  // Sleek curved lower belly pan / chin fairing (Y = 0.20..0.44, completely below rider legs!)
  const bellyKeelGeo = createLoftedShell([
    { z: -1.06, y: 0.42, rx: 0.12, ry: 0.05, exp: 2.2 },
    { z: -0.66, y: 0.25, rx: 0.24, ry: 0.09, exp: 2.4 },
    { z:  0.00, y: 0.21, rx: 0.26, ry: 0.09, exp: 2.4 },
    { z:  0.66, y: 0.25, rx: 0.24, ry: 0.09, exp: 2.4 },
    { z:  1.06, y: 0.42, rx: 0.12, ry: 0.05, exp: 2.2 }
  ], 28);
  if (bodyTemplate) {
    chassisGroup.add(createTexturedGlbBody(bodyTemplate, bodyTex, primaryHex));
  } else {
    chassisGroup.add(new THREE.Mesh(bellyKeelGeo, shellMat));
  }

  // Exposed horizontal glowing plasma reactor core & dark titanium truss struts
  const plasmaCoreMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.085, 1.08, 20),
    plasmaCoreMat
  );
  plasmaCoreMesh.rotation.x = Math.PI / 2;
  plasmaCoreMesh.position.set(0, 0.46, -0.02);
  if (!hasGlbBody) chassisGroup.add(plasmaCoreMesh);

  for (let r = 0; r < 5; r++) {
    const zRib = -0.46 + r * 0.22;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.016, 10, 24), alloyMat);
    rib.position.set(0, 0.46, zRib);
    if (!hasGlbBody) chassisGroup.add(rib);
  }

  for (const side of [-1, 1]) {
    // Sleek glowing cyan lower belly rail
    const lowerNeonSweep = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.16, 0.45, -1.02),
      new THREE.Vector3(side * 0.26, 0.29, -0.62),
      new THREE.Vector3(side * 0.28, 0.25,  0.00),
      new THREE.Vector3(side * 0.26, 0.29,  0.62),
      new THREE.Vector3(side * 0.16, 0.45,  1.02)
    ]);
    if (!hasGlbBody) chassisGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(lowerNeonSweep, 28, 0.014, 8, false),
      brightNeonMat
    ));

    // Exposed cutaway diagonal structural struts
    const strut1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.20, 0.82, -0.76),
      new THREE.Vector3(side * 0.22, 0.30, -0.20)
    ]);
    if (!hasGlbBody) chassisGroup.add(new THREE.Mesh(new THREE.TubeGeometry(strut1, 8, 0.022, 8, false), alloyMat));

    const strut2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.22, 0.30, -0.20),
      new THREE.Vector3(side * 0.22, 0.74,  0.42)
    ]);
    if (!hasGlbBody) chassisGroup.add(new THREE.Mesh(new THREE.TubeGeometry(strut2, 8, 0.022, 8, false), alloyMat));

    // Rear-set cyber footpegs at (side * 0.28, 0.47, 0.64)
    const pegArm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.20, 0.44, 0.46),
      new THREE.Vector3(side * 0.27, 0.47, 0.64)
    ]);
    chassisGroup.add(new THREE.Mesh(new THREE.TubeGeometry(pegArm, 8, 0.018, 8, false), alloyMat));
    const pegBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 10), alloyMat);
    pegBar.rotation.z = Math.PI / 2;
    pegBar.position.set(side * 0.29, 0.47, 0.64);
    chassisGroup.add(pegBar);
  }

  // Recessed Plasma Discharge inside rear emitter slot (subtle boost flare only)
  const flameConeGeo = new THREE.ConeGeometry(0.06, 0.75, 16, 1, true);
  flameConeGeo.translate(0, -0.375, 0);
  flameConeGeo.rotateX(-Math.PI / 2);
  const flameConeMat = new THREE.MeshBasicMaterial({
    color: primaryHex, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  const rearDischargeGroup = new THREE.Group();
  rearDischargeGroup.position.set(0, emitterY, emitterZ);
  rearDischargeGroup.add(new THREE.Mesh(flameConeGeo, flameConeMat));
  if (!hasGlbBody) chassisGroup.add(rearDischargeGroup);
  const exhaustFlames = [rearDischargeGroup];

  // ============================================================================
  // 4. EXACT SCULPTED TRON CYBER-RIDER (40-DEG CROUCH, OPEN MID-BAY, VERIFIED IK)
  // ============================================================================
  const riderGroup = new THREE.Group();
  chassisGroup.add(riderGroup);

  // Lumbar spine pivot at (0, 0.88, 0.26)
  const upperBodyGroup = new THREE.Group();
  upperBodyGroup.position.set(0, 0.88, 0.26);
  riderGroup.add(upperBodyGroup);

  const suitBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x070a10,
    bumpMap: tronSuitTex.bumpMap,
    bumpScale: 0.007,
    metalness: 0.18,
    roughness: 0.48,
    clearcoat: 0.25,
    clearcoatRoughness: 0.36
  });

  const suitTorsoMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tronSuitTex.map,
    bumpMap: tronSuitTex.bumpMap,
    bumpScale: 0.009,
    emissive: 0xffffff,
    emissiveMap: tronSuitTex.emissiveMap,
    emissiveIntensity: 1.75,
    metalness: 0.22,
    roughness: 0.40,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28
  });

  const helmetShellMat = new THREE.MeshPhysicalMaterial({
    color: 0x04060b,
    metalness: 0.48,
    roughness: 0.10,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03
  });

  const helmetVisorMat = new THREE.MeshPhysicalMaterial({
    color: 0x02040a,
    metalness: 0.88,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02
  });

  const suitNeonMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    emissive: primaryHex,
    emissiveIntensity: 1.85,
    roughness: 0.12
  });

  const suitBrightMat = new THREE.MeshStandardMaterial({
    color: 0xe6ffff,
    emissive: primaryHex,
    emissiveIntensity: 2.15,
    roughness: 0.08
  });

  // 4A. Sculpted Pelvis & Hip Harness seated at (0, 0.88, 0.26)
  const pelvisGeo = createLoftedShell([
    { z: 0.10, y: 0.84, rx: 0.125, ry: 0.095, exp: 2.1 },
    { z: 0.26, y: 0.87, rx: 0.172, ry: 0.122, exp: 2.15 },
    { z: 0.40, y: 0.89, rx: 0.160, ry: 0.115, exp: 2.15 },
    { z: 0.48, y: 0.88, rx: 0.105, ry: 0.080, exp: 2.0 }
  ], 28);
  riderGroup.add(new THREE.Mesh(pelvisGeo, suitBodyMat));

  for (const side of [-1, 1]) {
    const hipRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.008, 10, 22), suitBrightMat);
    hipRing.rotation.y = Math.PI / 2;
    hipRing.position.set(side * 0.172, 0.88, 0.30);
    riderGroup.add(hipRing);

    const beltArc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.05, 0.96, 0.36),
      new THREE.Vector3(side * 0.15, 0.91, 0.30),
      new THREE.Vector3(side * 0.14, 0.82, 0.20)
    ]);
    riderGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(beltArc, 14, 0.0085, 8, false),
      suitNeonMat
    ));
  }

  // 4B. Sculpted Athletic Torso in 40-degree sport-crouch (local to upperBodyGroup at (0, 0.88, 0.26))
  // Rises from lumbar (0, 0, 0) to shoulders at (0, +0.34, -0.46) -> world (0, 1.22, -0.20)
  const torso = new THREE.Group();
  upperBodyGroup.add(torso);

  const torsoGeo = createLoftedShell([
    { z:  0.04, y: -0.02, rx: 0.138, ry: 0.102, exp: 2.15, pinchTop: 0.92 },
    { z: -0.08, y:  0.07, rx: 0.152, ry: 0.115, exp: 2.15, pinchTop: 0.90 },
    { z: -0.22, y:  0.17, rx: 0.186, ry: 0.135, exp: 2.18, pinchTop: 0.86 },
    { z: -0.36, y:  0.27, rx: 0.214, ry: 0.142, exp: 2.20, pinchTop: 0.84 },
    { z: -0.48, y:  0.34, rx: 0.188, ry: 0.118, exp: 2.10, pinchTop: 0.86 },
    { z: -0.56, y:  0.38, rx: 0.090, ry: 0.078, exp: 2.00, pinchTop: 0.90 }
  ], 36);
  torso.add(new THREE.Mesh(torsoGeo, suitTorsoMat));

  // Dorsal Spine Conduits + Glowing Identity Disc + Front Pectoral Circuit Lines
  const chestPlate = new THREE.Group();
  torso.add(chestPlate);

  const discGroup = new THREE.Group();
  discGroup.position.set(0, 0.375, -0.26);
  discGroup.rotation.x = Math.PI * 0.28;
  chestPlate.add(discGroup);

  const discOuter = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.015, 12, 36), suitBrightMat);
  const discInner = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.010, 10, 32), suitNeonMat);
  const discBody = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.022, 10, 32), helmetShellMat);
  discGroup.add(discBody, discOuter, discInner);

  for (const side of [-1, 1]) {
    const dorsalCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.052, 0.085,  0.02),
      new THREE.Vector3(side * 0.070, 0.225, -0.14),
      new THREE.Vector3(side * 0.142, 0.365, -0.30),
      new THREE.Vector3(side * 0.120, 0.425, -0.46)
    ]);
    chestPlate.add(new THREE.Mesh(
      new THREE.TubeGeometry(dorsalCurve, 22, 0.010, 8, false),
      suitBrightMat
    ));

    const shoulderArc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.110, 0.415, -0.45),
      new THREE.Vector3(side * 0.205, 0.375, -0.42),
      new THREE.Vector3(side * 0.215, 0.285, -0.38)
    ]);
    chestPlate.add(new THREE.Mesh(
      new THREE.TubeGeometry(shoulderArc, 14, 0.0095, 8, false),
      suitBrightMat
    ));

    const pecCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.042, 0.240, -0.48),
      new THREE.Vector3(side * 0.148, 0.195, -0.38),
      new THREE.Vector3(side * 0.126, 0.095, -0.22),
      new THREE.Vector3(side * 0.072, 0.005, -0.04)
    ]);
    chestPlate.add(new THREE.Mesh(
      new THREE.TubeGeometry(pecCurve, 18, 0.0095, 8, false),
      suitNeonMat
    ));
  }

  // Sculpted armored neck & glowing collar halo
  const neckGeo = createLoftedShell([
    { z: -0.52, y: 0.35, rx: 0.084, ry: 0.078, exp: 2.0 },
    { z: -0.59, y: 0.41, rx: 0.070, ry: 0.068, exp: 2.0 },
    { z: -0.65, y: 0.46, rx: 0.064, ry: 0.064, exp: 2.0 }
  ], 20);
  torso.add(new THREE.Mesh(neckGeo, suitBodyMat));

  const collarHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.096, 0.0095, 10, 28),
    suitBrightMat
  );
  collarHalo.position.set(0, 0.40, -0.55);
  collarHalo.rotation.x = Math.PI * 0.28;
  torso.add(collarHalo);

  // 4C. Exact Aerodynamic Obsidian Helmet & Panoramic Visor (world ~(0, 1.38, -0.42))
  const head = new THREE.Group();
  head.position.set(0, 0.50, -0.68);
  torso.add(head);

  const helmetGeo = createLoftedShell([
    { z: -0.195, y: -0.028, rx: 0.040, ry: 0.034, exp: 2.0, pinchTop: 0.84 },
    { z: -0.142, y: -0.006, rx: 0.114, ry: 0.108, exp: 2.15, pinchTop: 0.84 },
    { z: -0.045, y:  0.016, rx: 0.150, ry: 0.148, exp: 2.10, pinchTop: 0.86 },
    { z:  0.062, y:  0.024, rx: 0.156, ry: 0.150, exp: 2.10, pinchTop: 0.88 },
    { z:  0.158, y:  0.005, rx: 0.122, ry: 0.116, exp: 2.10, pinchTop: 0.88 },
    { z:  0.210, y: -0.016, rx: 0.044, ry: 0.042, exp: 2.00, pinchTop: 0.88 }
  ], 34);
  head.add(new THREE.Mesh(helmetGeo, helmetShellMat));

  const visorGeo = createLoftedShell([
    { z: -0.190, y: -0.016, rx: 0.046, ry: 0.032, exp: 2.0 },
    { z: -0.138, y:  0.004, rx: 0.118, ry: 0.094, exp: 2.2 },
    { z: -0.042, y:  0.018, rx: 0.152, ry: 0.112, exp: 2.1 },
    { z:  0.032, y:  0.014, rx: 0.142, ry: 0.094, exp: 2.1 }
  ], 28);
  head.add(new THREE.Mesh(visorGeo, helmetVisorMat));

  const browCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.148, -0.010,  0.024),
    new THREE.Vector3(-0.142,  0.040, -0.072),
    new THREE.Vector3( 0.000,  0.068, -0.158),
    new THREE.Vector3( 0.142,  0.040, -0.072),
    new THREE.Vector3( 0.148, -0.010,  0.024)
  ]);
  head.add(new THREE.Mesh(new THREE.TubeGeometry(browCurve, 28, 0.008, 8, false), suitBrightMat));

  const jawCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.142, -0.050,  0.042),
    new THREE.Vector3(-0.122, -0.065, -0.072),
    new THREE.Vector3( 0.000, -0.072, -0.168),
    new THREE.Vector3( 0.122, -0.065, -0.072),
    new THREE.Vector3( 0.142, -0.050,  0.042)
  ]);
  head.add(new THREE.Mesh(new THREE.TubeGeometry(jawCurve, 24, 0.0068, 8, false), suitNeonMat));

  const rearCrownCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.120, -0.026, 0.110),
    new THREE.Vector3(-0.068,  0.052, 0.170),
    new THREE.Vector3( 0.000,  0.074, 0.184),
    new THREE.Vector3( 0.068,  0.052, 0.170),
    new THREE.Vector3( 0.120, -0.026, 0.110)
  ]);
  head.add(new THREE.Mesh(new THREE.TubeGeometry(rearCrownCurve, 22, 0.0085, 8, false), suitBrightMat));

  // 4D. Sculpted Anatomical Arms & Legs (Verified IK Reach: Arm=0.62 > 0.57, Leg=0.85 > 0.55)
  const upperArmProfile = [
    { t: 0.00, rx: 0.040, rz: 0.040 },
    { t: 0.14, rx: 0.070, rz: 0.068 },
    { t: 0.44, rx: 0.062, rz: 0.064 },
    { t: 0.78, rx: 0.050, rz: 0.052 },
    { t: 1.00, rx: 0.044, rz: 0.044 }
  ];
  const forearmProfile = [
    { t: 0.00, rx: 0.044, rz: 0.044 },
    { t: 0.24, rx: 0.054, rz: 0.052 },
    { t: 0.66, rx: 0.043, rz: 0.041 },
    { t: 0.90, rx: 0.036, rz: 0.034 },
    { t: 1.00, rx: 0.030, rz: 0.028 }
  ];
  const thighProfile = [
    { t: 0.00, rx: 0.058, rz: 0.060 },
    { t: 0.20, rx: 0.092, rz: 0.096 },
    { t: 0.56, rx: 0.082, rz: 0.084 },
    { t: 0.88, rx: 0.064, rz: 0.066 },
    { t: 1.00, rx: 0.054, rz: 0.056 }
  ];
  const shinProfile = [
    { t: 0.00, rx: 0.054, rz: 0.056 },
    { t: 0.26, rx: 0.070, rz: 0.074 },
    { t: 0.64, rx: 0.052, rz: 0.054 },
    { t: 0.92, rx: 0.043, rz: 0.045 },
    { t: 1.00, rx: 0.039, rz: 0.041 }
  ];

  const gloveGeo = createLoftedShell([
    { z:  0.042, y:  0.000, rx: 0.032, ry: 0.026, exp: 2.1 },
    { z:  0.000, y:  0.004, rx: 0.041, ry: 0.030, exp: 2.2 },
    { z: -0.052, y: -0.006, rx: 0.039, ry: 0.024, exp: 2.2 },
    { z: -0.090, y: -0.016, rx: 0.024, ry: 0.015, exp: 2.0 }
  ], 18);

  const bootGeo = createLoftedShell([
    { z:  0.105, y:  0.010, rx: 0.039, ry: 0.043, exp: 2.2 },
    { z:  0.032, y:  0.016, rx: 0.048, ry: 0.050, exp: 2.3 },
    { z: -0.052, y: -0.004, rx: 0.046, ry: 0.037, exp: 2.3 },
    { z: -0.135, y: -0.016, rx: 0.037, ry: 0.026, exp: 2.2 },
    { z: -0.172, y: -0.022, rx: 0.017, ry: 0.013, exp: 2.0 }
  ], 20);

  const arms = [];
  const legs = [];
  const upperArmLen = 0.32;
  const forearmLen = 0.30;
  const thighLen = 0.43;
  const shinLen = 0.42;

  for (const side of [-1, 1]) {
    // Shoulder in torso local space -> world (side*0.21, 1.20, -0.18)
    const shoulder = new THREE.Vector3(side * 0.210, 0.320, -0.440);

    const shoulderCapGeo = new THREE.SphereGeometry(0.082, 18, 14);
    shoulderCapGeo.scale(0.92, 1.05, 1.15);
    const shoulderCap = new THREE.Mesh(shoulderCapGeo, helmetShellMat);
    shoulderCap.position.copy(shoulder);
    torso.add(shoulderCap);

    const upperArm = createSculptedLimb(torso, upperArmProfile, suitBodyMat, suitBrightMat, side, 0.0095);
    const forearm = createSculptedLimb(torso, forearmProfile, suitBodyMat, suitBrightMat, side, 0.0085);

    const elbowCapGeo = new THREE.SphereGeometry(0.050, 16, 12);
    elbowCapGeo.scale(0.95, 0.95, 1.15);
    const elbowJoint = new THREE.Mesh(elbowCapGeo, helmetShellMat);
    torso.add(elbowJoint);

    const glove = new THREE.Group();
    glove.add(new THREE.Mesh(gloveGeo, helmetShellMat));
    const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0065, 8, 16), suitBrightMat);
    cuffRing.position.z = 0.035;
    glove.add(cuffRing);
    torso.add(glove);

    // Initial bind pose matching gripLocal (world: side*0.30, 0.98, -0.74 -> local to upperBody: side*0.30, 0.10, -1.00)
    const initWrist = (side < 0 ? gripLocalLeft : gripLocalRight).clone().add(steerPivotPos).sub(new THREE.Vector3(0, 0.88, 0.26));
    const poleDir = new THREE.Vector3(side * 0.78, -0.60, 0.18).normalize();
    const initElbow = solveTwoBoneIK(shoulder, initWrist, upperArmLen, forearmLen, poleDir, new THREE.Vector3());
    const armHint = new THREE.Vector3(side, 0.25, 0).normalize();
    poseSculptedLimb(upperArm, shoulder, initElbow, armHint);
    poseSculptedLimb(forearm, initElbow, initWrist, armHint);
    elbowJoint.position.copy(initElbow);
    glove.position.copy(initWrist);

    arms.push({
      side,
      shoulder,
      gripLocal: side < 0 ? gripLocalLeft.clone() : gripLocalRight.clone(),
      upperArmLen,
      forearmLen,
      upperArm,
      forearm,
      elbowJoint,
      glove
    });

    // Legs in riderGroup local space: hip (side*0.16, 0.86, 0.26) -> ankle (side*0.28, 0.50, 0.64)
    const hip = new THREE.Vector3(side * 0.158, 0.860, 0.260);
    const initAnkle = new THREE.Vector3(side * 0.285, 0.505, 0.640);
    const legPole = new THREE.Vector3(side * 0.42, -0.18, -0.89).normalize();
    const initKnee = solveTwoBoneIK(hip, initAnkle, thighLen, shinLen, legPole, new THREE.Vector3());

    const thigh = createSculptedLimb(riderGroup, thighProfile, suitBodyMat, suitNeonMat, side, 0.011);
    const shin = createSculptedLimb(riderGroup, shinProfile, suitBodyMat, suitBrightMat, side, 0.010);

    const kneeCapGeo = new THREE.SphereGeometry(0.064, 16, 12);
    kneeCapGeo.scale(0.92, 1.02, 1.18);
    const kneeJoint = new THREE.Mesh(kneeCapGeo, helmetShellMat);
    const kneeArc = new THREE.Mesh(new THREE.TorusGeometry(0.060, 0.0065, 8, 16, Math.PI), suitBrightMat);
    kneeArc.rotation.y = side * Math.PI * 0.5;
    kneeJoint.add(kneeArc);
    riderGroup.add(kneeJoint);

    const boot = new THREE.Group();
    boot.add(new THREE.Mesh(bootGeo, helmetShellMat));
    const bootGlowCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.043, -0.008,  0.08),
      new THREE.Vector3(side * 0.050, -0.014, -0.04),
      new THREE.Vector3(side * 0.034, -0.022, -0.14)
    ]);
    boot.add(new THREE.Mesh(new THREE.TubeGeometry(bootGlowCurve, 12, 0.007, 8, false), suitBrightMat));
    riderGroup.add(boot);

    const legHint = new THREE.Vector3(side, 0.15, 0).normalize();
    poseSculptedLimb(thigh, hip, initKnee, legHint);
    poseSculptedLimb(shin, initKnee, initAnkle, legHint);
    kneeJoint.position.copy(initKnee);
    boot.position.copy(initAnkle).add(new THREE.Vector3(0, -0.032, 0.02));
    boot.rotation.x = 0.36;

    legs.push({
      side,
      hip,
      thighLen,
      shinLen,
      thigh,
      shin,
      kneeJoint,
      boot
    });
  }

  // ============================================================================
  // 5. FORWARD CHEVRONS, RIVAL MARKER, GROUND UNDERGLOW PLANE & POWER-UP SHELLS
  // ============================================================================
  const forwardChevrons = [];
  if (isPlayer) {
    const chevGroup = new THREE.Group();
    const chevShape = new THREE.Shape();
    chevShape.moveTo(-0.36, -0.18);
    chevShape.lineTo(0, 0.20);
    chevShape.lineTo(0.36, -0.18);
    chevShape.lineTo(0.24, -0.18);
    chevShape.lineTo(0, 0.06);
    chevShape.lineTo(-0.24, -0.18);
    chevShape.closePath();

    const chevGeo = new THREE.ExtrudeGeometry(chevShape, { depth: 0.012, bevelEnabled: false });
    chevGeo.rotateX(-Math.PI / 2);

    for (let c = 0; c < 3; c++) {
      const mat = new THREE.MeshBasicMaterial({
        color: primaryHex, transparent: true, opacity: 0.42,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const mesh = new THREE.Mesh(chevGeo, mat);
      const scale = 0.90 - c * 0.08;
      mesh.scale.set(scale, 1, scale);
      mesh.position.set(0, 0.06, -3.4 - c * 1.55);
      chevGroup.add(mesh);
      forwardChevrons.push({ mesh, mat, idx: c });
    }
    root.add(chevGroup);
  }

  let rivalMarker = null;
  if (!isPlayer) {
    const markerGeo = new THREE.OctahedronGeometry(0.18, 0);
    markerGeo.scale(0.75, 1.25, 0.75);
    const markerMat = new THREE.MeshStandardMaterial({
      color: primaryHex, emissive: primaryHex, emissiveIntensity: 1.65, roughness: 0.2
    });
    rivalMarker = new THREE.Mesh(markerGeo, markerMat);
    rivalMarker.position.set(0, 1.85, 0.0);
    chassisGroup.add(rivalMarker);
  }

  // Ground-projected neon reflection pool (flat on asphalt — NEVER a vertical camera billboard!)
  const underMat = new THREE.MeshBasicMaterial({
    map: glowSpriteTex, color: primaryHex, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.42, side: THREE.DoubleSide
  });
  const underglow = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 4.35), underMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.set(0, 0.025, 0.0);
  root.add(underglow);

  // Tight vertical plasma ignition glow at the rear emitter slot
  const thrusterMat = new THREE.SpriteMaterial({
    map: glowSpriteTex, color: primaryHex, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.48
  });
  const thrusterGlow = new THREE.Sprite(thrusterMat);
  thrusterGlow.scale.set(0.38, 0.96, 1);
  thrusterGlow.position.set(0, emitterY + 0.02, emitterZ + 0.01);
  if (!hasGlbBody) chassisGroup.add(thrusterGlow);

  const driftAuraGeo = new THREE.RingGeometry(1.08, 1.68, 36);
  driftAuraGeo.rotateX(-Math.PI / 2);
  const driftAuraMat = new THREE.MeshBasicMaterial({
    color: primaryHex, transparent: true, opacity: 0.0, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const driftAura = new THREE.Mesh(driftAuraGeo, driftAuraMat);
  driftAura.position.set(0, 0.06, 0.08);
  driftAura.visible = false;
  root.add(driftAura);

  const shieldGeo = new THREE.IcosahedronGeometry(2.25, 2);
  shieldGeo.scale(0.60, 0.62, 1.18);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x00f5ff, wireframe: true, transparent: true, opacity: 0.36,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const shieldDome = new THREE.Mesh(shieldGeo, shieldMat);
  shieldDome.position.set(0, 0.80, 0.0);
  shieldDome.visible = false;
  chassisGroup.add(shieldDome);

  const starGeo = new THREE.TorusGeometry(1.48, 0.07, 12, 40);
  starGeo.rotateX(Math.PI / 2);
  const starMat = new THREE.MeshBasicMaterial({
    color: 0xffd700, transparent: true, opacity: 0.70,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const starShell = new THREE.Mesh(starGeo, starMat);
  starShell.position.set(0, 0.72, 0.0);
  starShell.visible = false;
  chassisGroup.add(starShell);

  return {
    mesh: root,
    chassisGroup,
    frontSteeringGroup,
    riderRig: { group: riderGroup, upperBody: upperBodyGroup, torso, chestPlate, head, arms, legs },
    rearSwingarmGroup,
    plasmaCoreMat,
    exhaustFlames,
    flameConeMat,
    forwardChevrons,
    frontWheel,
    rearWheel,
    thrusterGlow,
    emitterZ,
    steerVisualScale: hasGlbBody ? GLB_STEER_VISUAL_SCALE : 1,
    underglow,
    rivalMarker,
    driftAura,
    driftAuraMat,
    shieldDome,
    shieldMat,
    starShell,
    starMat,
    ownedTextures
  };
}

// High-Density Saturated Electric-Cyan Tron Light Wall (160 segments, blazing vertical ignition, smooth tail fade)
export class LightRibbonTrail {
  constructor(scene, colorHex, maxPoints = 160, baseHeight = 0.96, isPrimaryWall = true) {
    this.maxPoints = maxPoints;
    this.baseHeight = baseHeight;
    this.isPrimaryWall = isPrimaryWall;
    this.points = [];
    this.totalTime = 0;

    const vertCount = maxPoints * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);

    const indices = [];
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    for (let i = 0; i < maxPoints; i++) {
      const u = i / Math.max(1, maxPoints - 1);
      this.uvs[i * 4 + 0] = u;
      this.uvs[i * 4 + 1] = 0.0;
      this.uvs[i * 4 + 2] = u;
      this.uvs[i * 4 + 3] = 1.0;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geometry.setIndex(indices);

    this.baseColor = new THREE.Color(colorHex);
    // Keep core color saturated so ACES tone mapping preserves deep electric cyan/blue instead of gray
    const railColor = this.baseColor.clone().lerp(new THREE.Color(0xffffff), 0.35);

    this.uniforms = {
      uColor: { value: this.baseColor },
      uRailColor: { value: railColor },
      uTime: { value: 0 },
      uIntensity: { value: 0.0 },
      uIsPrimary: { value: isPrimaryWall ? 1.0 : 0.0 }
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform vec3 uRailColor;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uIsPrimary;
        varying vec2 vUv;

        void main() {
          if (uIsPrimary < 0.5) discard;

          // Long, silky smooth exponential fade with zero blunt rectangular cutoff
          float tailFade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.85) * smoothstep(1.0, 0.72, vUv.x);

          // No hard edge at the rear wheel: the wall fades in (see finalAlpha)
          float emitterEdge = 0.0;
          float headGlow = smoothstep(0.16, 0.0, vUv.x);

          // Razor-crisp top & bottom plasma border rails
          float topRail = smoothstep(0.89, 0.985, vUv.y);
          float botRail = smoothstep(0.11, 0.015, vUv.y);
          float rails = max(topRail, botRail);

          // Translucent electric-cyan energy body with high-speed plasma flow ripples
          float flow = 0.5 + 0.5 * sin(vUv.x * 65.0 - uTime * 28.0 + vUv.y * 5.0);
          float bodyEnergy = 0.42 + 0.14 * flow + 0.30 * headGlow;

          vec3 bodyCol = uColor * (0.95 + 0.55 * bodyEnergy);
          vec3 edgeCol = uRailColor * 1.65 + vec3(0.18, 0.32, 0.38) * emitterEdge;
          vec3 col = mix(bodyCol, edgeCol, clamp(rails * 0.90 + emitterEdge * 0.85, 0.0, 1.0));

          float alpha = mix(bodyEnergy * 0.74, 0.96, max(rails, emitterEdge));
          float finalAlpha = alpha * tailFade * uIntensity * smoothstep(0.0, 0.035, vUv.x);

          if (finalAlpha < 0.006) discard;
          gl_FragColor = vec4(col, clamp(finalAlpha, 0.0, 0.96));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  reset(pos) {
    this.points.length = 0;
    for (let i = 0; i < this.maxPoints; i++) {
      this.points.push({ pos: pos.clone(), up: new THREE.Vector3(0, 1, 0) });
    }
    this.uniforms.uIntensity.value = 0.0;
    this.rebuildVertices(0.0);
  }

  update(tailPos, upVec, speedFactor = 1.0, dt = 0.016) {
    if (!this.isPrimaryWall) return;
    this.totalTime += dt;
    this.uniforms.uTime.value = this.totalTime;

    if (this.points.length !== this.maxPoints) {
      this.reset(tailPos);
    }

    const head = this.points[0];
    const distMoved = head.pos.distanceTo(tailPos);
    const minStep = 0.22;

    if (distMoved >= minStep) {
      const steps = Math.min(6, Math.floor(distMoved / minStep));
      for (let s = 1; s <= steps; s++) {
        const frac = s / steps;
        const recycled = this.points.pop();
        recycled.pos.lerpVectors(head.pos, tailPos, frac);
        recycled.up.lerpVectors(head.up, upVec, frac).normalize();
        this.points.unshift(recycled);
      }
    } else {
      head.pos.copy(tailPos);
      head.up.copy(upVec);
    }

    const targetIntensity = speedFactor < 0.03
      ? 0.0
      : THREE.MathUtils.clamp(0.45 + speedFactor * 0.72, 0.0, 1.15);
    this.uniforms.uIntensity.value = THREE.MathUtils.lerp(
      this.uniforms.uIntensity.value,
      targetIntensity,
      1 - Math.exp(-dt * 14)
    );

    this.rebuildVertices(speedFactor);
  }

  rebuildVertices(speedFactor) {
    const heightBase = this.baseHeight * (0.92 + Math.min(0.14, speedFactor * 0.10));
    for (let i = 0; i < this.maxPoints; i++) {
      const p = this.points[i];
      const u = i / Math.max(1, this.maxPoints - 1);
      const h = heightBase * (1.0 - 0.28 * Math.pow(u, 2.0));

      const idx = i * 6;
      this.positions[idx]     = p.pos.x;
      this.positions[idx + 1] = p.pos.y;
      this.positions[idx + 2] = p.pos.z;
      this.positions[idx + 3] = p.pos.x + p.up.x * h;
      this.positions[idx + 4] = p.pos.y + p.up.y * h;
      this.positions[idx + 5] = p.pos.z + p.up.z * h;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}

function makeQuestionSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#00f5ff';
  ctx.shadowBlur = 16;
  ctx.font = '900 84px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let _blobShadowTex = null;
function getBlobShadowTexture() {
  if (_blobShadowTex) return _blobShadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  _blobShadowTex = new THREE.CanvasTexture(c);
  _blobShadowTex.colorSpace = THREE.SRGBColorSpace;
  return _blobShadowTex;
}

export class NeonTrack {
  constructor(scene, seed, roadTextures) {
    this.scene = scene;
    this.seed = seed;
    this.roadTextures = roadTextures;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.roadWidth = 48;
    this.samples = 1800;
    this.frames = [];
    this.boostPads = [];
    this.ramps = [];
    this.roadObstacles = [];
    this.itemBoxes = [];
    this.coins = [];
    this.mines = [];
    this.mineAssets = null;
    this.animatedBoostChevrons = [];
    this.scrollingTextures = [];
    this.ownedTextures = [];
    this.tunnelWallUniforms = { uTime: { value: 0 } };
    this.crowdLightBars = [];
    this.skyTraffic = [];
    this.searchlights = [];

    this.build();
  }

  build() {
    const rng = createRNG(this.seed);

    // Serpentine grid circuit. A polar curve cannot cross itself; the start straight stays flat.
    const phase = rng() * Math.PI * 2;
    const heading = (rng() - 0.5) * 0.6;
    const roadY = 12;
    const anchors = [];
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * Math.PI * 2;
      const w = THREE.MathUtils.smoothstep(Math.min(t, Math.PI * 2 - t), 0.2, 0.8);
      const m = 1 + w * (0.18 * Math.sin(5 * t + phase) + 0.07 * Math.sin(3 * t - phase));
      const a = t - Math.PI / 2;
      const x = 760 * m * Math.cos(a), z = 500 * m * Math.sin(a);
      anchors.push(new THREE.Vector3(
        x * Math.cos(heading) - z * Math.sin(heading), roadY,
        x * Math.sin(heading) + z * Math.cos(heading)));
    }
    const baseCurve = new THREE.CatmullRomCurve3(anchors, true, 'centripetal', 0.5);

    const denseCount = 9000;
    const densePts = baseCurve.getPoints(denseCount);
    const cumLen = new Float64Array(denseCount + 1);
    cumLen[0] = 0;
    for (let i = 1; i <= denseCount; i++) {
      cumLen[i] = cumLen[i - 1] + densePts[i - 1].distanceTo(densePts[i]);
    }
    this.length = cumLen[denseCount];

    const worldUp = new THREE.Vector3(0, 1, 0);
    const rawPositions = [];
    let dIdx = 0;
    for (let i = 0; i < this.samples; i++) {
      const targetD = (i / this.samples) * this.length;
      while (dIdx < denseCount - 1 && cumLen[dIdx + 1] < targetD) dIdx++;
      const segLen = Math.max(1e-6, cumLen[dIdx + 1] - cumLen[dIdx]);
      const alpha = THREE.MathUtils.clamp((targetD - cumLen[dIdx]) / segLen, 0, 1);
      const p = new THREE.Vector3().lerpVectors(densePts[dIdx], densePts[dIdx + 1], alpha);
      p.y = roadY;
      rawPositions.push(p);
    }

    const smoothPositions = [];
    for (let i = 0; i < this.samples; i++) {
      const pPrev = rawPositions[(i - 1 + this.samples) % this.samples];
      const pCurr = rawPositions[i];
      const pNext = rawPositions[(i + 1) % this.samples];
      smoothPositions.push(new THREE.Vector3(
        pPrev.x * 0.22 + pCurr.x * 0.56 + pNext.x * 0.22,
        roadY,
        pPrev.z * 0.22 + pCurr.z * 0.56 + pNext.z * 0.22
      ));
    }

    for (let i = 0; i < this.samples; i++) {
      const pPrev = smoothPositions[(i - 2 + this.samples) % this.samples];
      const pNext = smoothPositions[(i + 2) % this.samples];
      const pos = smoothPositions[i];
      const tan = new THREE.Vector3().subVectors(pNext, pPrev).setY(0).normalize();
      const up = worldUp.clone();
      const right = new THREE.Vector3().crossVectors(tan, up).normalize();
      this.frames.push({ u: i / this.samples, pos, tan, up, right, curvature: 0 });
    }

    for (let i = 0; i < this.samples; i++) {
      const fPrev = this.frames[(i - 8 + this.samples) % this.samples];
      const fNext = this.frames[(i + 8) % this.samples];
      this.frames[i].curvature = fPrev.tan.z * fNext.tan.x - fPrev.tan.x * fNext.tan.z;
    }

    this.roadY = roadY;
    this.buildRoadSurface();
    this.buildCyanCircuitCurbs();
    this.buildArenaField();
    this.buildBoostPads(rng);
    this.buildLaunchRamps(rng);
    this.buildRoadAssets(rng);
    this.buildItemBoxes(rng);
    this.buildCoins(rng);
    this.buildStartFinishArch();
  }

  sampleFrame(u) {
    const wrapped = ((u % 1) + 1) % 1;
    const fIdx = wrapped * this.samples;
    const i0 = Math.floor(fIdx) % this.samples;
    const i1 = (i0 + 1) % this.samples;
    const alpha = fIdx - Math.floor(fIdx);

    const f0 = this.frames[i0];
    const f1 = this.frames[i1];

    const pos = new THREE.Vector3().lerpVectors(f0.pos, f1.pos, alpha);
    const tan = new THREE.Vector3().lerpVectors(f0.tan, f1.tan, alpha).normalize();
    const up = new THREE.Vector3().lerpVectors(f0.up, f1.up, alpha).normalize();
    const right = new THREE.Vector3().crossVectors(tan, up).normalize();

    return { u: wrapped, pos, tan, up, right };
  }

  buildRoadSurface() {
    const segs = this.samples;
    const halfW = this.roadWidth * 0.5;
    const roadY = this.roadY;

    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const f = this.frames[i % segs];
      const vCoord = (i / segs) * (this.length / 18);
      const vL = f.pos.clone().addScaledVector(f.right, -halfW);
      const vR = f.pos.clone().addScaledVector(f.right, halfW);
      positions.push(vL.x, -vL.z, vL.y - roadY, vR.x, -vR.z, vR.y - roadY);
      uvs.push(0, vCoord, 1, vCoord);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    topGeo.setIndex(indices);
    topGeo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: this.roadTextures.map,
      roughnessMap: this.roadTextures.roughMap,
      metalness: 0,
      roughness: 0.94,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(topGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, roadY, 0);
    this.group.add(mesh);
  }

  buildCyanCircuitCurbs() {
    const segs = this.samples;
    const innerX = this.roadWidth * 0.5;
    const outerX = innerX + 2.4;
    const curbH = 0.28;

    const curbTex = makeCircuitCurbTexture();
    this.ownedTextures.push(curbTex.map, curbTex.emissiveMap);

    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex.map,
      emissive: 0xffffff,
      emissiveMap: curbTex.emissiveMap,
      emissiveIntensity: 0.7,
      metalness: 0.75,
      roughness: 0.22
    });

    for (const side of [-1, 1]) {
      const positions = [];
      const uvs = [];
      const indices = [];

      const pts = [
        { x: side * innerX, y: 0.0, u: 0.0 },
        { x: side * innerX, y: curbH, u: 0.08 },
        { x: side * outerX, y: curbH, u: 0.92 },
        { x: side * outerX, y: 0.0, u: 1.0 }
      ];
      const pLen = pts.length;

      for (let i = 0; i <= segs; i++) {
        const f = this.frames[i % segs];
        const vCoord = (i / segs) * (this.length / 14);
        for (let j = 0; j < pLen; j++) {
          const v = f.pos.clone()
            .addScaledVector(f.right, pts[j].x)
            .addScaledVector(f.up, pts[j].y);
          positions.push(v.x, v.y, v.z);
          uvs.push(pts[j].u, vCoord);
        }
      }

      for (let i = 0; i < segs; i++) {
        for (let j = 0; j < pLen - 1; j++) {
          const a = i * pLen + j;
          const b = i * pLen + (j + 1);
          const c = (i + 1) * pLen + j;
          const d = (i + 1) * pLen + (j + 1);
          if (side > 0) indices.push(a, b, c, b, d, c);
          else indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, curbMat));
    }

    const railMats = {
      '-1': new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x00f5ff, emissiveIntensity: 1.0 }),
      '1': new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x00f5ff, emissiveIntensity: 1.0 })
    };
    for (const side of [-1, 1]) {
      const railMat = railMats[side];
      const railPts = [];
      for (let i = 0; i < this.samples; i += 2) {
        const f = this.frames[i];
        railPts.push(f.pos.clone().addScaledVector(f.right, side * (innerX + 0.12)).addScaledVector(f.up, curbH + 0.08));
      }
      const curve = new THREE.CatmullRomCurve3(railPts, true);
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 850, 0.13, 8, true), railMat));
    }
  }

  glowTube(side, x, y, radius, mat) {
    const pts = [];
    for (let i = 0; i < this.samples; i += 3) {
      const f = this.frames[i];
      pts.push(f.pos.clone().addScaledVector(f.right, side * x).addScaledVector(f.up, y));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 700, radius, 6, true), mat));
  }

  // Teal grid world: floor and sky grids, light arches, turn chevrons and monolith towers
  buildArenaField() {
    const glow = (c, k = 1.4) => new THREE.MeshStandardMaterial({ color: 0x05080a, emissive: c, emissiveIntensity: k });
    const teal = glow(0x35d6ee), white = glow(0xbff6ff, 1.1);
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a151b, metalness: 0.7, roughness: 0.35 });
    for (const side of [-1, 1]) {
      this.glowTube(side, 27.4, 0.5, 0.22, teal);
      this.glowTube(side, 33, 0.3, 0.12, teal);
    }

    const canvasTex = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'));
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      this.ownedTextures.push(t);
      return t;
    };
    const grid = (repeat) => {
      const t = canvasTex(256, 256, (x) => {
        x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
        x.strokeStyle = '#46cfe6'; x.lineWidth = 4; x.strokeRect(0, 0, 256, 256);
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat, repeat);
      return t;
    };
    const plane = (mat, y) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(7500, 7500), mat);
      p.rotation.x = -Math.PI / 2;
      p.position.y = y;
      this.group.add(p);
    };
    plane(new THREE.MeshStandardMaterial({ color: 0x061015, emissive: 0xffffff, emissiveMap: grid(170),
      emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.34 }), this.roadY - 0.4);
    plane(new THREE.MeshBasicMaterial({ map: grid(90), transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), this.roadY + 430);

    const place = (u) => {
      const f = this.sampleFrame(u);
      const g = new THREE.Group();
      g.position.copy(f.pos);
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate()));
      this.group.add(g);
      return g;
    };
    for (const u of [0.1, 0.23, 0.37, 0.51, 0.66, 0.8, 0.91]) {
      const g = place(u);
      g.add(new THREE.Mesh(new THREE.TorusGeometry(31, 1.5, 8, 48, Math.PI), dark));
      for (const z of [-1.6, 1.6]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(31, 0.3, 6, 48, Math.PI), teal);
        rim.position.z = z;
        g.add(rim);
      }
    }

    const chevMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, toneMapped: false,
      map: canvasTex(256, 96, (x) => {
        x.strokeStyle = '#8ff3ff'; x.lineWidth = 18;
        for (let i = 30; i < 240; i += 70) { x.beginPath(); x.moveTo(i, 12); x.lineTo(i + 36, 48); x.lineTo(i, 84); x.stroke(); }
      }) });
    const chevGeo = new THREE.PlaneGeometry(12, 4.5);
    for (let i = 0; i < this.samples; i += 22) {
      const k = this.frames[i].curvature;
      if (Math.abs(k) < 0.13) continue;
      const side = Math.sign(k);
      const g = place(i / this.samples);
      const m = new THREE.Mesh(chevGeo, chevMat);
      m.position.set(side * 37, 4, 0);
      m.rotation.y = Math.PI / 2;
      g.add(m);
    }

    // Monolith towers: stepped dark slabs with teal light seams
    const rng = createRNG(this.seed * 7 + 13);
    const clear = (x, z, d) => this.frames.every((f, i) => i % 6 || Math.hypot(f.pos.x - x, f.pos.z - z) > d);
    const slabs = [], seams = [];
    const box = (list, x, y, z, w, h, d) => list.push(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    for (let tries = 0, n = 0; tries < 1500 && n < 90; tries++) {
      const x = (rng() - 0.5) * 3200, z = (rng() - 0.5) * 2600;
      if (!clear(x, z, 90)) continue;
      n++;
      const h = 60 + rng() * rng() * 220, w = 16 + rng() * 20;
      let y = this.roadY - 0.4;
      for (const [hk, wk] of [[0.2, 1.7], [0.55, 1], [0.25, 0.6]]) {
        const sh = h * hk, sw = w * wk;
        box(slabs, x, y + sh / 2, z, sw, sh, sw);
        for (const s of [-1, 1]) {
          box(seams, x + s * sw * 0.28, y + sh / 2, z, 0.9, sh * 0.85, sw + 0.3);
          box(seams, x, y + sh / 2, z + s * sw * 0.28, sw + 0.3, sh * 0.85, 0.9);
        }
        y += sh;
      }
      box(seams, x, y + h * 0.09, z, 0.8, h * 0.18, 0.8);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    for (const [list, mat] of [[slabs, dark], [seams, teal]]) {
      const mesh = new THREE.InstancedMesh(unit, mat, list.length);
      list.forEach((mx, i) => mesh.setMatrixAt(i, mx));
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  // Nearest u to u0 where the road stays straight for +/- halfMeters
  straightSnap(u0, halfMeters) {
    const n = this.samples;
    const span = Math.ceil(halfMeters / (this.length / n));
    for (let d = 0; d <= 160; d += 4) {
      for (const s of d ? [1, -1] : [1]) {
        const i0 = (Math.round(u0 * n) + s * d + n * 4) % n;
        let ok = true;
        for (let k = -span; k <= span; k += 3) {
          if (Math.abs(this.frames[(i0 + k + n) % n].curvature) > 0.035) { ok = false; break; }
        }
        if (ok) return i0 / n;
      }
    }
    return null;
  }

  buildBoostPads(rng) {
    const padWidth = 6.2;
    const padLength = 14.5;

    const padTex = makeBoostPadTexture();
    this.ownedTextures.push(padTex);
    this.scrollingTextures.push({ tex: padTex, speed: 2.8 });

    const deckGeo = new THREE.PlaneGeometry(padWidth, padLength);
    deckGeo.rotateX(-Math.PI / 2);
    const deckMat = new THREE.MeshStandardMaterial({
      map: padTex, emissiveMap: padTex, emissive: 0xffffff, emissiveIntensity: 0.75,
      roughness: 0.22, metalness: 0.35
    });

    const baseGeo = new THREE.BoxGeometry(padWidth + 0.4, 0.14, padLength + 0.4);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x0b1628, metalness: 0.85, roughness: 0.3 });

    const chevronShape = new THREE.Shape();
    chevronShape.moveTo(-2.3, -1.25);
    chevronShape.lineTo(0, 1.25);
    chevronShape.lineTo(2.3, -1.25);
    chevronShape.lineTo(1.45, -1.25);
    chevronShape.lineTo(0, 0.26);
    chevronShape.lineTo(-1.45, -1.25);
    chevronShape.closePath();

    const chevGeo = new THREE.ExtrudeGeometry(chevronShape, { depth: 0.06, bevelEnabled: false });
    chevGeo.rotateX(-Math.PI / 2);

    const count = 22;
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.5) / count + (rng() - 0.5) * 0.01 + 1) % 1;
      if (u < 0.03 || u > 0.97) continue;
      const lanes = [-13.0, 0, 13.0];
      const offset = lanes[i % lanes.length];
      const f = this.sampleFrame(u);

      const padGroup = new THREE.Group();
      const worldPos = f.pos.clone().addScaledVector(f.right, offset).addScaledVector(f.up, 0.04);
      padGroup.position.copy(worldPos);
      const m = new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate());
      padGroup.quaternion.setFromRotationMatrix(m);

      const base = new THREE.Mesh(baseGeo, baseMat);
      base.position.y = 0.07;
      padGroup.add(base);

      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = 0.16;
      padGroup.add(deck);

      for (let c = 0; c < 3; c++) {
        const chevMat = new THREE.MeshStandardMaterial({
          color: 0xc8ff00, emissive: 0xaaff00, emissiveIntensity: 1.0, transparent: true, opacity: 0.92
        });
        const chev = new THREE.Mesh(chevGeo, chevMat);
        chev.position.set(0, 0.28, (1 - c) * 4.2);
        padGroup.add(chev);
        this.animatedBoostChevrons.push({ mesh: chev, mat: chevMat, baseY: 0.28, phase: i * 0.6 + c * 1.15 });
      }

      this.group.add(padGroup);
      this.boostPads.push({
        u, offset,
        halfWidth: padWidth * 0.5,
        halfLen: padLength * 0.5,
        mesh: padGroup,
        pos: worldPos
      });
    }
  }

  buildLaunchRamps(rng) {
    const rampWidth = 15.5;
    const rampLength = 23.0;
    const rampHeight = 3.6;
    const segs = 18;

    const rampTex = makeRampDeckTexture();
    this.ownedTextures.push(rampTex);
    this.scrollingTextures.push({ tex: rampTex, speed: 2.2 });

    const evalH = (t) => rampHeight * (0.24 * t + 0.76 * t * t);

    const deckPos = [];
    const deckUvs = [];
    const deckIdx = [];
    const halfW = rampWidth * 0.5;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = rampLength * 0.5 - t * rampLength;
      const y = 0.04 + evalH(t);
      deckPos.push(-halfW, y, z, halfW, y, z);
      deckUvs.push(0, t * 2.2, 1, t * 2.2);
      if (i < segs) {
        const a = i * 2;
        deckIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
    deckGeo.setIndex(deckIdx);
    deckGeo.computeVertexNormals();

    const deckMat = new THREE.MeshStandardMaterial({
      map: rampTex, emissiveMap: rampTex, emissive: 0xffffff, emissiveIntensity: 0.65,
      roughness: 0.24, metalness: 0.45, side: THREE.DoubleSide
    });
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x131b32, metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide
    });

    const hullPos = [];
    const hullIdx = [];
    let vCount = 0;
    for (const side of [-1, 1]) {
      const x = side * halfW;
      const startV = vCount;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const z = rampLength * 0.5 - t * rampLength;
        hullPos.push(x, 0, z, x, 0.04 + evalH(t), z);
        vCount += 2;
        if (i < segs) {
          const a = startV + i * 2;
          if (side > 0) hullIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          else hullIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    const hullGeo = new THREE.BufferGeometry();
    hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
    hullGeo.setIndex(hullIdx);
    hullGeo.computeVertexNormals();

    // Glowing lip bar & side rails so ramps read clearly inside the tunnel
    const lipMat = new THREE.MeshStandardMaterial({ color: 0xffdd44, emissive: 0xffaa00, emissiveIntensity: 1.0 });
    const lipGeo = new THREE.BoxGeometry(rampWidth + 0.5, 0.24, 0.34);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xff00aa, emissive: 0xff00aa, emissiveIntensity: 0.9 });

    const railGeos = [-1, 1].map((side) => {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        pts.push(new THREE.Vector3(side * (halfW + 0.1), 0.2 + evalH(t), rampLength * 0.5 - t * rampLength));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.14, 8, false);
    });

    const rampSlots = [];
    for (let i = 0; i < 14; i++) {
      const s = this.straightSnap((i + 0.5) / 14, 34);
      if (s !== null && rampSlots.every((q) => Math.abs(((s - q + 1.5) % 1) - 0.5) * this.length > 120)) rampSlots.push(s);
    }
    const lanes = [0, -16.0, 16.0];

    for (let i = 0; i < rampSlots.length; i++) {
      const uCenter = (rampSlots[i] + (rng() - 0.5) * 0.002 + 1) % 1;
      const offset = lanes[i % lanes.length];
      const f = this.sampleFrame(uCenter);

      const rampGroup = new THREE.Group();
      const worldPos = f.pos.clone().addScaledVector(f.right, offset);
      rampGroup.position.copy(worldPos);
      const basis = new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate());
      rampGroup.quaternion.setFromRotationMatrix(basis);

      rampGroup.add(new THREE.Mesh(deckGeo, deckMat));
      rampGroup.add(new THREE.Mesh(hullGeo, hullMat));

      const lip = new THREE.Mesh(lipGeo, lipMat);
      lip.position.set(0, 0.04 + rampHeight + 0.1, -rampLength * 0.5);
      rampGroup.add(lip);

      for (const rg of railGeos) rampGroup.add(new THREE.Mesh(rg, railMat));

      this.group.add(rampGroup);

      const halfDu = (rampLength * 0.5) / this.length;
      this.ramps.push({
        uCenter,
        uStart: (uCenter - halfDu + 1) % 1,
        uEnd: (uCenter + halfDu) % 1,
        length: rampLength,
        height: rampHeight,
        offset,
        halfWidth: halfW,
        mesh: rampGroup,
        pos: worldPos
      });
    }
  }

  getRampSample(u, lateral) {
    for (const ramp of this.ramps) {
      if (Math.abs(lateral - ramp.offset) > ramp.halfWidth + 0.55) continue;
      let du = u - ramp.uStart;
      if (du < -0.5) du += 1;
      if (du > 0.5) du -= 1;
      const distMeters = du * this.length;
      if (distMeters >= 0 && distMeters <= ramp.length) {
        const t = THREE.MathUtils.clamp(distMeters / ramp.length, 0, 1);
        const height = ramp.height * (0.24 * t + 0.76 * t * t);
        const dhdt = ramp.height * (0.24 + 1.52 * t);
        const slopePitch = Math.atan2(dhdt, ramp.length);
        return { onRamp: true, t, height, slopePitch, ramp };
      }
    }
    return null;
  }

  buildItemBoxes(rng) {
    const qTex = makeQuestionSpriteTexture();
    this.ownedTextures.push(qTex);

    const outerGeo = new THREE.BoxGeometry(1.72, 1.72, 1.72);
    const wireGeo = new THREE.EdgesGeometry(outerGeo);
    const coreGeo = new THREE.OctahedronGeometry(0.66, 0);

    const outerMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, emissive: 0x00f5ff, emissiveIntensity: 0.75, metalness: 0.25, roughness: 0.1,
      transparent: true, opacity: 0.34, iridescence: 1.0, iridescenceIOR: 1.5
    });
    const wireMat = new THREE.LineBasicMaterial({ color: 0xff00aa, transparent: true, opacity: 0.92 });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffd700, emissive: 0xffaa00, emissiveIntensity: 1.65, roughness: 0.2
    });
    const spriteMat = new THREE.SpriteMaterial({ map: qTex, transparent: true, depthWrite: false });

    const rowSlots = [0.055, 0.165, 0.285, 0.395, 0.515, 0.625, 0.735, 0.845, 0.955];
    const laneOffsets = [-18, -6, 6, 18];

    for (let r = 0; r < rowSlots.length; r++) {
      const u = (rowSlots[r] + (rng() - 0.5) * 0.006 + 1) % 1;
      const overlapsRamp = this.ramps.some((ramp) => {
        let du = u - ramp.uCenter;
        if (du > 0.5) du -= 1;
        if (du < -0.5) du += 1;
        return Math.abs(du) * this.length < ramp.length * 0.5 + 4;
      });
      if (overlapsRamp) continue;

      const f = this.sampleFrame(u);

      for (let c = 0; c < laneOffsets.length; c++) {
        const offset = laneOffsets[c];
        const boxGroup = new THREE.Group();
        const basePos = f.pos.clone().addScaledVector(f.right, offset).addScaledVector(f.up, 1.55);
        boxGroup.position.copy(basePos);

        const outerMesh = new THREE.Mesh(outerGeo, outerMat);
        const wireMesh = new THREE.LineSegments(wireGeo, wireMat);
        const coreMesh = new THREE.Mesh(coreGeo, coreMat);
        const qSprite = new THREE.Sprite(spriteMat);
        qSprite.scale.set(1.32, 1.32, 1);

        boxGroup.add(outerMesh, wireMesh, coreMesh, qSprite);
        this.group.add(boxGroup);
        this.itemBoxes.push({
          u, offset, group: boxGroup, outerMesh, coreMesh, basePos,
          upVec: f.up.clone(), phase: r * 0.8 + c * 0.5, respawnTimer: 0
        });
      }
    }
  }

  buildCoins(rng) {
    const coinGeo = new THREE.CylinderGeometry(0.66, 0.66, 0.16, 24);
    coinGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.TorusGeometry(0.50, 0.06, 10, 24);

    const coinMat = new THREE.MeshStandardMaterial({
      color: 0xffd700, emissive: 0xffaa00, emissiveIntensity: 1.45, metalness: 0.88, roughness: 0.16
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xffe666, emissiveIntensity: 1.7
    });

    const arcCenters = [
      { u: 0.09, lane: -10 }, { u: 0.19, lane: 10 },
      { u: 0.25, lane: -16 }, { u: 0.31, lane: -16 },
      { u: 0.36, lane: 0.0 }, { u: 0.44, lane: 12 },
      { u: 0.53, lane: -12 }, { u: 0.62, lane: 0.0 },
      { u: 0.68, lane: 14 }, { u: 0.75, lane: -16 },
      { u: 0.81, lane: -16 }, { u: 0.88, lane: 10 },
      { u: 0.93, lane: -10 }, { u: 0.97, lane: 0.0 }
    ];

    const spacingDu = 11.0 / this.length;
    for (let a = 0; a < arcCenters.length; a++) {
      const arc = arcCenters[a];
      for (let k = -2; k <= 2; k++) {
        const u = (arc.u + k * spacingDu + 1) % 1;
        const offset = arc.lane + Math.sin(k * 0.65) * 1.4;
        const f = this.sampleFrame(u);

        const coinGroup = new THREE.Group();
        const basePos = f.pos.clone().addScaledVector(f.right, offset).addScaledVector(f.up, 1.15);
        coinGroup.position.copy(basePos);

        coinGroup.add(new THREE.Mesh(coinGeo, coinMat));
        const rimF = new THREE.Mesh(rimGeo, rimMat);
        rimF.position.z = 0.09;
        coinGroup.add(rimF);
        const rimB = new THREE.Mesh(rimGeo, rimMat);
        rimB.position.z = -0.09;
        coinGroup.add(rimB);

        this.group.add(coinGroup);
        this.coins.push({
          u, offset, group: coinGroup, basePos, upVec: f.up.clone(),
          phase: a * 0.7 + k * 0.4, respawnTimer: 0
        });
      }
    }
  }

  buildRoadAssets(rng) {
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x151b30, metalness: 0.85, roughness: 0.28 });
    const hazardGlowMat = new THREE.MeshStandardMaterial({ color: 0xff7b00, emissive: 0xff4500, emissiveIntensity: 1.5 });

    const hazardTex = makeHazardBannerTexture();
    this.ownedTextures.push(hazardTex);
    const hazardPanelMat = new THREE.MeshStandardMaterial({
      map: hazardTex, emissiveMap: hazardTex, emissive: 0xffaa44, emissiveIntensity: 0.75,
      roughness: 0.35, side: THREE.DoubleSide
    });

    const baseGeo = new THREE.BoxGeometry(3.6, 0.44, 1.2);
    const bollardGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.9, 12);
    const beaconGeo = new THREE.SphereGeometry(0.22, 12, 10);
    const shieldGeo = new THREE.PlaneGeometry(3.2, 1.3);

    const obstacleCount = 12;
    for (let i = 0; i < obstacleCount; i++) {
      const u = ((i + 0.35) / obstacleCount + (rng() - 0.5) * 0.01 + 1) % 1;
      if (u < 0.05 || u > 0.95) continue;

      const nearPad = this.boostPads.some((pad) => {
        let du = Math.abs(pad.u - u);
        if (du > 0.5) du = 1 - du;
        return du * this.length < 38;
      });
      if (nearPad) continue;

      const nearRamp = this.ramps.some((ramp) => {
        let du = u - ramp.uCenter;
        if (du < -0.5) du += 1;
        if (du > 0.5) du -= 1;
        const distMeters = du * this.length;
        return distMeters > -48 && distMeters < 95;
      });
      if (nearRamp) continue;

      const laneChoices = [-14.5, 0, 14.5];
      const offset = laneChoices[i % laneChoices.length];
      const f = this.sampleFrame(u);

      const barrier = new THREE.Group();
      const worldPos = f.pos.clone().addScaledVector(f.right, offset).addScaledVector(f.up, 0.06);
      barrier.position.copy(worldPos);
      const m = new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate());
      barrier.quaternion.setFromRotationMatrix(m);

      const base = new THREE.Mesh(baseGeo, darkMetalMat);
      base.position.y = 0.22;
      barrier.add(base);

      for (const sx of [-1.6, 1.6]) {
        const post = new THREE.Mesh(bollardGeo, darkMetalMat);
        post.position.set(sx, 1.05, 0);
        barrier.add(post);
        const beacon = new THREE.Mesh(beaconGeo, hazardGlowMat);
        beacon.position.set(sx, 2.1, 0);
        barrier.add(beacon);
      }

      const shield = new THREE.Mesh(shieldGeo, hazardPanelMat);
      shield.position.set(0, 1.2, 0);
      barrier.add(shield);

      this.group.add(barrier);
      this.roadObstacles.push({ u, offset, halfWidth: 2.05, mesh: barrier, pos: worldPos });
    }
  }

  buildStartFinishArch() {
    const f = this.sampleFrame(0);
    const g = new THREE.Group();
    g.position.copy(f.pos);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate()));

    const half = this.roadWidth * 0.5;
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(this.roadWidth, 0.06, 0.95),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 })
    );
    line.position.y = 0.04;
    g.add(line);

    const metal = new THREE.MeshStandardMaterial({ color: 0x0d1226, metalness: 0.7, roughness: 0.35 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x00f5ff, emissiveIntensity: 1.3 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(2.4, 17, 2.4), metal);
      post.position.set(s * (half + 3.2), 8.5, 0);
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(this.roadWidth + 9.6, 2.4, 2.4), metal);
    beam.position.y = 17.2;
    g.add(beam);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(this.roadWidth + 9.6, 0.3, 0.3), glow);
    strip.position.set(0, 15.9, 1.3);
    g.add(strip);

    const signTex = makeGantrySignTexture('START / FINISH', 0xffd000);
    this.ownedTextures.push(signTex);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(34, 8.5), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
    sign.position.set(0, 21.6, 1.3);
    g.add(sign);

    this.group.add(g);
  }

  getMineAssets() {
    if (!this.mineAssets) {
      const ringGeo = new THREE.TorusGeometry(1.15, 0.08, 8, 24);
      ringGeo.rotateX(Math.PI / 2);
      this.mineAssets = {
        bodyGeo: new THREE.CylinderGeometry(0.85, 1.05, 0.42, 16),
        bodyMat: new THREE.MeshStandardMaterial({ color: 0x1a0c24, metalness: 0.85, roughness: 0.25 }),
        coreGeo: new THREE.SphereGeometry(0.45, 14, 10),
        coreMat: new THREE.MeshStandardMaterial({ color: 0xff1e56, emissive: 0xff0055, emissiveIntensity: 2.2 }),
        ringGeo
      };
    }
    return this.mineAssets;
  }

  spawnDroppedMine(u, lateral, ownerIndex) {
    const f = this.sampleFrame(u);
    const mineGroup = new THREE.Group();
    const pos = f.pos.clone().addScaledVector(f.right, lateral).addScaledVector(f.up, 0.35);
    mineGroup.position.copy(pos);
    const basis = new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate());
    mineGroup.quaternion.setFromRotationMatrix(basis);

    const { bodyGeo, bodyMat, coreGeo, coreMat, ringGeo } = this.getMineAssets();

    mineGroup.add(new THREE.Mesh(bodyGeo, bodyMat));
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.25;
    mineGroup.add(core);
    const ring = new THREE.Mesh(ringGeo, coreMat);
    ring.position.y = 0.08;
    mineGroup.add(ring);

    this.group.add(mineGroup);
    this.mines.push({ u, offset: lateral, ownerIndex, armTimer: 0.55, life: 20.0, group: mineGroup, ring, pos });
  }

  removeMineAt(index) {
    if (index < 0 || index >= this.mines.length) return;
    const m = this.mines[index];
    this.group.remove(m.group);
    this.mines.splice(index, 1);
  }

  clearMines() {
    for (const m of this.mines) this.group.remove(m.group);
    this.mines = [];
  }

  update(dt, time) {
    this.tunnelWallUniforms.uTime.value = time;

    for (const st of this.scrollingTextures) {
      st.tex.offset.y = (st.tex.offset.y - dt * st.speed) % 1;
    }
    for (const ch of this.animatedBoostChevrons) {
      const wave = 0.5 + 0.5 * Math.sin(time * 7.5 - ch.phase);
      ch.mesh.position.y = ch.baseY + wave * 0.20;
      ch.mat.emissiveIntensity = 1.3 + wave * 2.0;
    }
    for (const box of this.itemBoxes) {
      if (box.respawnTimer > 0) {
        box.respawnTimer = Math.max(0, box.respawnTimer - dt);
        box.group.visible = box.respawnTimer <= 0;
        continue;
      }
      box.outerMesh.rotation.x = time * 1.5 + box.phase;
      box.outerMesh.rotation.y = time * 2.1 + box.phase;
      box.coreMesh.rotation.y = -time * 3.4;
      const bob = Math.sin(time * 3.2 + box.phase) * 0.22;
      box.group.position.copy(box.basePos).addScaledVector(box.upVec, bob);
    }
    for (const coin of this.coins) {
      if (coin.respawnTimer > 0) {
        coin.respawnTimer = Math.max(0, coin.respawnTimer - dt);
        coin.group.visible = coin.respawnTimer <= 0;
        continue;
      }
      coin.group.rotation.y = time * 3.2 + coin.phase;
      const bob = Math.sin(time * 3.8 + coin.phase) * 0.14;
      coin.group.position.copy(coin.basePos).addScaledVector(coin.upVec, bob);
    }
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (m.armTimer > 0) m.armTimer = Math.max(0, m.armTimer - dt);
      m.life -= dt;
      m.ring.scale.setScalar(0.9 + Math.sin(time * 10) * 0.18);
      if (m.life <= 0) {
        this.removeMineAt(i);
      }
    }
    for (const bar of this.crowdLightBars) {
      const cheer = 0.5 + 0.5 * Math.sin(time * 6.5 + bar.phase);
      bar.mat.emissiveIntensity = 0.65 + cheer * 1.1;
      bar.mesh.scale.y = 0.85 + cheer * 0.45;
    }
    for (const sl of this.searchlights) {
      sl.pivot.rotation.z = sl.side * (0.28 + Math.sin(time * 0.85 + sl.phase) * 0.24);
      sl.pivot.rotation.x = Math.cos(time * 0.65 + sl.phase) * 0.26;
    }
    for (const traffic of this.skyTraffic) {
      traffic.progress += traffic.speed * dt;
      if (traffic.progress > traffic.span) traffic.progress = -traffic.span;
      if (traffic.progress < -traffic.span) traffic.progress = traffic.span;
      traffic.mesh.position.copy(traffic.center)
        .addScaledVector(traffic.dir, traffic.progress)
        .addScaledVector(traffic.perp, traffic.offsetLat);
      traffic.mesh.position.y = traffic.altitude;
      if (!this._trafficLookTmp) this._trafficLookTmp = new THREE.Vector3();
      this._trafficLookTmp.copy(traffic.mesh.position).addScaledVector(traffic.dir, Math.sign(traffic.speed) * 10);
      traffic.mesh.lookAt(this._trafficLookTmp);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    const disposedGeos = new Set();
    const disposedMats = new Set();

    this.group.traverse((obj) => {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      }
    });

    if (this.mineAssets) {
      const { bodyGeo, bodyMat, coreGeo, coreMat, ringGeo } = this.mineAssets;
      if (!disposedGeos.has(bodyGeo)) bodyGeo.dispose();
      if (!disposedGeos.has(coreGeo)) coreGeo.dispose();
      if (!disposedGeos.has(ringGeo)) ringGeo.dispose();
      if (!disposedMats.has(bodyMat)) bodyMat.dispose();
      if (!disposedMats.has(coreMat)) coreMat.dispose();
      this.mineAssets = null;
    }

    for (const tex of this.ownedTextures) tex.dispose();
    this.ownedTextures = [];
  }
}

export class ProjectileSystem {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];

    this.shellGeo = new THREE.SphereGeometry(0.68, 16, 12);
    this.ringGeo = new THREE.TorusGeometry(0.88, 0.11, 10, 24);
    this.ringGeo.rotateX(Math.PI / 2);

    this.mats = {
      GREEN_BOLT: new THREE.MeshStandardMaterial({
        color: 0x00ff88,
        emissive: 0x00ff88,
        emissiveIntensity: 1.9,
        roughness: 0.15
      }),
      RED_SEEKER: new THREE.MeshStandardMaterial({
        color: 0xff2a55,
        emissive: 0xff1e56,
        emissiveIntensity: 2.1,
        roughness: 0.15
      }),
      BLUE_APEX: new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x00f5ff,
        emissiveIntensity: 2.3,
        roughness: 0.1
      })
    };
  }

  spawn({ type, u, lateral, lateralVel = 0, speed = 195, ownerIndex, targetIndex = -1, track = null }) {
    const group = new THREE.Group();
    const mat = this.mats[type] || this.mats.GREEN_BOLT;
    const core = new THREE.Mesh(this.shellGeo, mat);
    const halo = new THREE.Mesh(this.ringGeo, mat);
    group.add(core);
    group.add(halo);
    if (type === 'BLUE_APEX') {
      group.scale.setScalar(1.45);
    }
    const pos = new THREE.Vector3();
    if (track) {
      const frame = track.sampleFrame(u);
      const hoverY = type === 'BLUE_APEX' ? 1.85 : 0.85;
      pos.copy(frame.pos).addScaledVector(frame.right, lateral).addScaledVector(frame.up, hoverY);
      group.position.copy(pos);
    }
    this.scene.add(group);

    this.projectiles.push({
      type,
      u,
      lateral,
      lateralVel,
      speed,
      ownerIndex,
      targetIndex,
      bounces: 0,
      age: 0,
      life: type === 'BLUE_APEX' ? 14.0 : 8.5,
      group,
      halo,
      pos
    });
  }

  clear() {
    for (const p of this.projectiles) {
      this.scene.remove(p.group);
    }
    this.projectiles = [];
  }

  dispose() {
    this.clear();
    this.shellGeo.dispose();
    this.ringGeo.dispose();
    for (const mat of Object.values(this.mats)) {
      mat.dispose();
    }
  }

  update(dt, time, track, racers, onHitRacer, sparks) {
    const halfLimit = track.roadWidth * 0.5 - 1.1;
    let playerLockedBySeeker = false;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.group);
        this.projectiles.splice(i, 1);
        continue;
      }

      // Update target for BLUE_APEX to always chase highest-progress rival (never self-lock)
      if (p.type === 'BLUE_APEX') {
        let leader = null;
        for (const r of racers) {
          if (r.index === p.ownerIndex) continue;
          if (!leader || r.totalProgress > leader.totalProgress) leader = r;
        }
        if (leader) p.targetIndex = leader.index;
      }

      if ((p.type === 'RED_SEEKER' || p.type === 'BLUE_APEX') && p.targetIndex >= 0) {
        const target = racers[p.targetIndex];
        if (target) {
          if (target.isPlayer) playerLockedBySeeker = true;
          const desiredLat = target.lateral;
          const steerGain = p.type === 'BLUE_APEX' ? 12.0 : 7.5;
          p.lateral = THREE.MathUtils.lerp(p.lateral, desiredLat, Math.min(1, dt * steerGain));
        }
      } else {
        p.lateral += p.lateralVel * dt;
        if (Math.abs(p.lateral) > halfLimit) {
          p.lateral = Math.sign(p.lateral) * halfLimit;
          p.lateralVel *= -1;
          p.bounces++;
          if (p.bounces > 4) {
            this.scene.remove(p.group);
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      }

      p.u = (p.u + (p.speed * dt) / track.length + 1) % 1;
      const frame = track.sampleFrame(p.u);
      const hoverY = p.type === 'BLUE_APEX' ? 1.85 : 0.85;
      p.pos.copy(frame.pos)
        .addScaledVector(frame.right, p.lateral)
        .addScaledVector(frame.up, hoverY);

      p.group.position.copy(p.pos);
      p.halo.rotation.z = time * 9;

      // Check collision with racers (expand longitudinal tolerance for fast frames)
      let detonated = false;
      const stepDist = Math.abs(p.speed * dt);
      const hitLongThreshold = Math.max(2.8, stepDist * 0.6 + 1.4);
      for (const r of racers) {
        if (r.index === p.ownerIndex && p.age < 0.6) continue;
        if (p.type === 'BLUE_APEX' && r.index !== p.targetIndex) continue;

        let du = Math.abs(r.u - p.u);
        if (du > 0.5) du = 1 - du;
        const distLong = du * track.length;
        const distLat = Math.abs(r.lateral - p.lateral);

        if (distLong < hitLongThreshold && distLat < 2.2 && r.airHeight < 2.4) {
          const hitColor = p.type === 'BLUE_APEX' ? 0x00f5ff : (p.type === 'RED_SEEKER' ? 0xff2a55 : 0x00ff88);
          sparks.emit(p.pos, frame.up, 28, hitColor);
          onHitRacer(r, p.type);
          detonated = true;
          break;
        }
      }

      if (detonated) {
        this.scene.remove(p.group);
        this.projectiles.splice(i, 1);
      }
    }

    return playerLockedBySeeker;
  }
}

export class NeonEnvironment {
  constructor(scene) {
    this.scene = scene;
    this.pulseEnergy = 0;
    this.impactFlash = 0;
  }
  triggerPulse(amount = 1.0) { this.pulseEnergy = Math.max(this.pulseEnergy, amount); }
  triggerImpact(amount = 1.0) { this.impactFlash = Math.max(this.impactFlash, amount); }
  update(dt, _time, isBoosting) {
    if (isBoosting) this.pulseEnergy = Math.min(1.0, this.pulseEnergy + dt * 3.0);
    else this.pulseEnergy = Math.max(0.0, this.pulseEnergy - dt * 2.2);
    this.impactFlash = Math.max(0.0, this.impactFlash - dt * 4.0);
  }
}

export class SparkSystem {
  constructor(scene, glowSpriteTex) {
    this.count = 140;
    this.particles = [];
    const positions = new Float32Array(this.count * 3);
    const colors = new Float32Array(this.count * 3);

    for (let i = 0; i < this.count; i++) {
      this.particles.push({
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        life: 0
      });
      positions[i * 3 + 1] = -999;
      colors[i * 3] = 1.0;
      colors[i * 3 + 1] = 0.85;
      colors[i * 3 + 2] = 0.2;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 1.35,
      map: glowSpriteTex,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    this.scene = scene;
    this.mat = mat;
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.cursor = 0;
  }

  dispose() {
    this.scene.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
  }

  emit(origin, normal, count = 24, colorHex = 0x00f5ff) {
    const c = new THREE.Color(colorHex);
    const colAttr = this.geo.attributes.color.array;
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      p.pos.copy(origin);
      p.vel.copy(normal).multiplyScalar(12 + Math.random() * 24);
      p.vel.x += (Math.random() - 0.5) * 26;
      p.vel.y += Math.random() * 18;
      p.vel.z += (Math.random() - 0.5) * 26;
      p.life = 0.35 + Math.random() * 0.35;

      const idx = this.cursor * 3;
      colAttr[idx] = c.r;
      colAttr[idx + 1] = c.g;
      colAttr[idx + 2] = c.b;

      this.cursor = (this.cursor + 1) % this.count;
    }
    this.geo.attributes.color.needsUpdate = true;
  }

  update(dt) {
    const posAttr = this.geo.attributes.position.array;
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vel.y -= 38 * dt;
        p.pos.addScaledVector(p.vel, dt);
        posAttr[i * 3] = p.pos.x;
        posAttr[i * 3 + 1] = p.pos.y;
        posAttr[i * 3 + 2] = p.pos.z;
      } else {
        posAttr[i * 3 + 1] = -999;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}


export class Racer {
  constructor(scene, config, index, track, glowSpriteTex, wheelTemplate = null) {
    this.config = config;
    this.index = index;
    this.isPlayer = !!config.isPlayer;
    this.bike = createCyberCycle(config, glowSpriteTex, wheelTemplate);
    scene.add(this.bike.mesh);

    // Exact Tron Lightcycle vertical plasma wall (center) + subtle lower tire-edge wake wisps
    const ribbonCol = config.primary;
    const accentCol = config.accent || config.primary;
    this.trailCenter = new LightRibbonTrail(scene, ribbonCol, 160, 0.96, true);
    this.trailLeft   = new LightRibbonTrail(scene, accentCol, 8, 0.05, false);
    this.trailRight  = new LightRibbonTrail(scene, accentCol, 8, 0.05, false);

    this.u = 0;
    this.lateral = 0;
    this.speed = 0;
    this.prevSpeed = 0;
    this.headingOffset = 0;
    this.steerValue = 0;
    this.driftAngle = 0;
    this.airHeight = 0;
    this.airVel = 0;
    this.airTime = 0;
    this.pitch = 0;
    this.onRamp = false;
    this.lastRampRef = null;
    this.isGrounded = true;
    this.boost = 100;
    this.isBoosting = false;
    this.overdriveTimer = 0;
    this.padCooldown = 0;
    this.isSlipstreaming = false;
    this.isWrongWay = false;
    this.obstacleCooldown = 0;
    this.statusMessage = '';
    this.statusTone = 'lime';
    this.statusTimer = 0;

    this.smoothRoll = 0;
    this.rollVel = 0;
    this.smoothSteerAngle = 0;
    this.smoothChassisPitch = 0;
    this.chassisPitchVel = 0;
    this.smoothDriftSlip = 0;
    this.driftSlipVel = 0;
    this.smoothRiderTuck = 0;
    this.riderTuckVel = 0;
    this.smoothRiderHang = 0;
    this.riderHangVel = 0;
    this.smoothAccelG = 0;
    this.smoothHeadYaw = 0;
    this.smoothHeadPitch = 0;
    this.hopPitch = 0;
    this.wasHopping = false;
    this.trackUpVec = new THREE.Vector3(0, 1, 0);
    this.suspensionOffset = 0;
    this.suspensionVel = 0;
    this.smoothScale = 1.0;
    this.smoothThrusterScale = 1.0;
    this.smoothAuraOpacity = 0.0;
    this.wheelSpinAngle = 0;
    this.wasGrounded = true;

    this.coins = 0;
    this.heldItem = null;
    this.rouletteTimer = 0;
    this.rouletteDisplayIndex = 0;
    this.goldenRushTimer = 0;
    this.starTimer = 0;
    this.shieldTimer = 0;
    this.spinOutTimer = 0;
    this.shrinkTimer = 0;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.hopOffset = 0;
    this.hopVel = 0;
    this.miniTurboTimer = 0;
    this.countdownThrottleTime = 0;
    this.aiItemTimer = 2.0 + index * 0.9;

    this.lap = 1;
    this.totalProgress = 0;
    this.lastU = 0;
    this.lapStartTime = 0;
    this.bestLapTime = Infinity;
    this.finished = false;
    this.finishTime = 0;

    this.aiTargetLane = ((index % 3) - 1) * 4.2;
    this.aiLaneTimer = 1 + index * 0.6;
    this.aiBoostCooldown = 2 + index;

    this.resetToGrid(track);
  }

  resetToGrid(track) {
    const row = Math.floor(this.index / 2);
    const col = this.index % 2 === 0 ? -1 : 1;
    const rowDu = 9.5 / track.length;
    const offsetDu = (row + 1) * rowDu;
    this.u = (1.0 - offsetDu) % 1.0;
    this.lastU = this.u;
    this.lateral = col * 4.6;
    this.speed = 0;
    this.prevSpeed = 0;
    this.headingOffset = 0;
    this.steerValue = 0;
    this.driftAngle = 0;
    this.airHeight = 0;
    this.airVel = 0;
    this.airTime = 0;
    this.pitch = 0;
    this.onRamp = false;
    this.lastRampRef = null;
    this.isGrounded = true;
    this.boost = 100;
    this.isBoosting = false;
    this.overdriveTimer = 0;
    this.padCooldown = 0;
    this.isSlipstreaming = false;
    this.isWrongWay = false;
    this.obstacleCooldown = 0;
    this.statusMessage = '';
    this.statusTone = 'lime';
    this.statusTimer = 0;

    this.smoothRoll = 0;
    this.rollVel = 0;
    this.smoothSteerAngle = 0;
    this.smoothChassisPitch = 0;
    this.chassisPitchVel = 0;
    this.smoothDriftSlip = 0;
    this.driftSlipVel = 0;
    this.smoothRiderTuck = 0;
    this.riderTuckVel = 0;
    this.smoothRiderHang = 0;
    this.riderHangVel = 0;
    this.smoothAccelG = 0;
    this.smoothHeadYaw = 0;
    this.smoothHeadPitch = 0;
    this.hopPitch = 0;
    this.wasHopping = false;
    this.suspensionOffset = 0;
    this.suspensionVel = 0;
    this.smoothScale = 1.0;
    this.smoothThrusterScale = 1.0;
    this.smoothAuraOpacity = 0.0;
    this.wasGrounded = true;

    this.coins = 0;
    this.heldItem = null;
    this.rouletteTimer = 0;
    this.rouletteDisplayIndex = 0;
    this.goldenRushTimer = 0;
    this.starTimer = 0;
    this.shieldTimer = 0;
    this.spinOutTimer = 0;
    this.shrinkTimer = 0;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.hopOffset = 0;
    this.hopVel = 0;
    this.miniTurboTimer = 0;
    this.countdownThrottleTime = 0;
    this.aiItemTimer = 2.5 + this.index * 0.8;

    this.lap = 1;
    this.totalProgress = -offsetDu;
    this.lapStartTime = 0;
    this.bestLapTime = Infinity;
    this.finished = false;
    this.finishTime = 0;

    this.syncTransform(track, 0.016, 0, true);
  }

  syncTransform(track, dt, time, resetTrail = false) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const frame = track.sampleFrame(this.u);
    const heightAboveDeck = 0.05 + this.airHeight + this.hopOffset;

    const worldPos = frame.pos.clone()
      .addScaledVector(frame.right, this.lateral)
      .addScaledVector(frame.up, heightAboveDeck);

    const spinProgress = this.spinOutTimer > 0 ? this.spinOutTimer : 0;
    const spinYaw = spinProgress > 0 ? (spinProgress * spinProgress * Math.PI * 5.0) : 0;

    // Fluid spring-driven Mario Kart drift slip angle (kicks the rear end out visibly on powerslides)
    const targetDriftSlip = this.driftDir !== 0
      ? (this.driftDir * 0.44 + this.steerValue * 0.18)
      : (this.driftAngle * 0.45);
    this.driftSlipVel = (this.driftSlipVel || 0) + (85 * (targetDriftSlip - this.smoothDriftSlip) - 12 * (this.driftSlipVel || 0)) * safeDt;
    this.smoothDriftSlip += this.driftSlipVel * safeDt;

    const yaw = this.headingOffset + this.smoothDriftSlip + spinYaw;

    const forward = frame.tan.clone()
      .multiplyScalar(Math.cos(yaw))
      .addScaledVector(frame.right, Math.sin(yaw))
      .normalize();

    const right = new THREE.Vector3().crossVectors(forward, frame.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();

    // Dynamic hop pitch: nose lifts on Spacebar hop takeoff, dips slightly before landing
    const isHopping = this.hopOffset > 0.01;
    const targetHopPitch = isHopping ? THREE.MathUtils.clamp(this.hopVel * 0.032, -0.10, 0.22) : 0;
    this.hopPitch = THREE.MathUtils.lerp(this.hopPitch, targetHopPitch, 1 - Math.exp(-safeDt * 18));

    const totalPitch = this.pitch + this.hopPitch;
    if (Math.abs(totalPitch) > 0.001) {
      const qPitch = new THREE.Quaternion().setFromAxisAngle(right, totalPitch);
      forward.applyQuaternion(qPitch).normalize();
      up.applyQuaternion(qPitch).normalize();
    }

    const leanScale = this.isGrounded ? 1.0 : 0.55;
    const steeringSpeedRatio = Math.min(1, Math.abs(this.speed) / 85);
    const headTerm = this.isPlayer ? 0 : this.headingOffset * 1.45;
    const steerGain = this.isPlayer ? 0.85 : 0.56;
    const driftLean = this.driftDir !== 0 ? (this.driftDir * 0.46 + this.steerValue * 0.24) : (this.driftAngle * 0.9);
    const targetLean = THREE.MathUtils.clamp(
      (headTerm + driftLean + this.steerValue * steeringSpeedRatio * steerGain) * leanScale,
      -0.98,
      0.98
    );
    // Expressive under-damped spring for fluid MotoGP / Mario Kart bike leaning
    this.rollVel = (this.rollVel || 0) + (78 * (targetLean - this.smoothRoll) - 10.5 * (this.rollVel || 0)) * safeDt;
    this.smoothRoll += this.rollVel * safeDt;

    const qRoll = new THREE.Quaternion().setFromAxisAngle(forward, this.smoothRoll);
    up.applyQuaternion(qRoll);
    right.applyQuaternion(qRoll);

    const basis = new THREE.Matrix4().makeBasis(right, up, forward.clone().negate());
    this.bike.mesh.position.copy(worldPos);
    this.bike.mesh.quaternion.setFromRotationMatrix(basis);

    if (!this.shadowHolder) {
      const holder = new THREE.Group();
      const blob = new THREE.Mesh(
        new THREE.PlaneGeometry(2.8, 5.4),
        new THREE.MeshBasicMaterial({ map: getBlobShadowTexture(), transparent: true, depthWrite: false, opacity: 0.6 })
      );
      blob.rotation.x = -Math.PI / 2;
      blob.renderOrder = 2;
      holder.add(blob);
      this.bike.mesh.add(holder);
      this.shadowHolder = holder;
      this.shadowMat = blob.material;
    }
    this.shadowHolder.rotation.z = -this.smoothRoll;
    this.shadowHolder.position.y = -(this.airHeight + this.hopOffset) + 0.02;
    this.shadowMat.opacity = 0.6 / (1 + (this.airHeight + this.hopOffset) * 0.25);

    const targetScale = this.shrinkTimer > 0 ? 0.62 : 1.0;
    this.smoothScale = THREE.MathUtils.lerp(this.smoothScale, targetScale, 1 - Math.exp(-safeDt * 10));
    this.bike.mesh.scale.setScalar(this.smoothScale);

    // Squash & bounce suspension on both ramp landings AND Spacebar hop landings
    if ((!this.wasGrounded && this.isGrounded) || (this.wasHopping && !isHopping)) {
      this.suspensionVel -= (!this.wasGrounded && this.isGrounded) ? 3.4 : 2.1;
    }
    this.wasGrounded = this.isGrounded;
    this.wasHopping = isHopping;

    const springForce = -92 * this.suspensionOffset - 11.5 * this.suspensionVel;
    this.suspensionVel += springForce * safeDt;
    this.suspensionOffset = THREE.MathUtils.clamp(
      this.suspensionOffset + this.suspensionVel * safeDt,
      -0.24,
      0.16
    );

    const accelRate = (this.speed - this.prevSpeed) / safeDt;
    this.prevSpeed = this.speed;
    const isHyper = this.isBoosting || this.overdriveTimer > 0 || this.miniTurboTimer > 0 || this.starTimer > 0 || this.goldenRushTimer > 0;
    // Expressive wheelie on mini-turbo/boost & forward nose-dive on braking
    const miniTurboWheelie = this.miniTurboTimer > 0 ? 0.16 : 0;
    const boostWheelie = isHyper ? 0.08 : 0;
    const targetChassisPitch = THREE.MathUtils.clamp(
      (accelRate * 0.0014) + boostWheelie + miniTurboWheelie,
      -0.11,
      0.24
    );
    this.chassisPitchVel = (this.chassisPitchVel || 0) + (70 * (targetChassisPitch - this.smoothChassisPitch) - 11 * (this.chassisPitchVel || 0)) * safeDt;
    this.smoothChassisPitch += this.chassisPitchVel * safeDt;

    if (this.bike.chassisGroup) {
      this.bike.chassisGroup.position.y = this.suspensionOffset;
      this.bike.chassisGroup.rotation.x = this.smoothChassisPitch;
    }
    if (this.bike.rearSwingarmGroup) {
      this.bike.rearSwingarmGroup.rotation.x = -this.suspensionOffset * 0.95;
    }

    // Realistic counter-steering during powerslides (front wheel turns slightly into the slide)
    const counterSteer = this.driftDir !== 0 ? (this.driftDir * 0.28 - this.steerValue * 0.14) : (-this.steerValue * 0.30);
    const targetSteerAngle = THREE.MathUtils.clamp(
      counterSteer - (this.isPlayer ? 0 : this.headingOffset * 0.06),
      -0.42,
      0.42
    );
    this.smoothSteerAngle = THREE.MathUtils.lerp(
      this.smoothSteerAngle,
      targetSteerAngle,
      1 - Math.exp(-safeDt * 14)
    );
    if (this.bike.frontSteeringGroup) {
      this.bike.frontSteeringGroup.rotation.y = this.smoothSteerAngle * (this.bike.steerVisualScale ?? 1);
    }

    // Fluid Spring-Damper + Analytical 2-Bone IK Cyber-Rider Animation (zero stiffness, zero clipping)
    const rider = this.bike.riderRig;
    if (rider) {
      const speedNorm = THREE.MathUtils.clamp(this.speed / 145, 0, 1.25);

      const targetTuck = isHyper ? 1.0 : THREE.MathUtils.clamp((speedNorm - 0.18) * 0.95, 0, 0.82);
      this.riderTuckVel = (this.riderTuckVel || 0) + (42 * (targetTuck - this.smoothRiderTuck) - 11.5 * (this.riderTuckVel || 0)) * safeDt;
      this.smoothRiderTuck = THREE.MathUtils.clamp(this.smoothRiderTuck + this.riderTuckVel * safeDt, -0.15, 1.15);

      const targetHang = THREE.MathUtils.clamp(this.smoothRoll * 0.92 + this.smoothDriftSlip * 0.34, -0.92, 0.92);
      this.riderHangVel = (this.riderHangVel || 0) + (56 * (targetHang - this.smoothRiderHang) - 12.2 * (this.riderHangVel || 0)) * safeDt;
      this.smoothRiderHang = THREE.MathUtils.clamp(this.smoothRiderHang + this.riderHangVel * safeDt, -1.0, 1.0);

      const targetAccelG = THREE.MathUtils.clamp(accelRate * 0.0022 + (isHyper ? 0.25 : 0), -0.35, 0.45);
      this.smoothAccelG = THREE.MathUtils.lerp(this.smoothAccelG || 0, targetAccelG, 1 - Math.exp(-safeDt * 9));

      const idleFactor = 1.0 - THREE.MathUtils.clamp(speedNorm * 2.5, 0, 1);
      const breathe = Math.sin(time * 2.4 + this.index * 1.7) * (0.009 * idleFactor + 0.003);
      const roadVib = Math.sin(time * (16 + speedNorm * 24) + this.index) * (0.002 + speedNorm * 0.0045);

      rider.group.position.set(
        this.smoothRiderHang * 0.045,
        this.suspensionOffset * 0.18,
        this.smoothAccelG * 0.03
      );
      rider.group.rotation.z = this.smoothRiderHang * 0.055;

      rider.upperBody.position.set(
        this.smoothRiderHang * 0.080,
        0.88 - this.smoothRiderTuck * 0.060 + breathe + roadVib + this.suspensionOffset * 0.20,
        0.26 - this.smoothRiderTuck * 0.035 + this.smoothAccelG * 0.030
      );
      rider.upperBody.rotation.set(
        -this.smoothRiderTuck * 0.16 - this.smoothChassisPitch * 0.28 - (!this.isGrounded ? 0.07 : 0),
        -this.smoothRiderHang * 0.14 + this.smoothSteerAngle * 0.08,
        this.smoothRiderHang * 0.18
      );

      rider.torso.rotation.x = breathe * 1.6 + this.smoothAccelG * 0.05;
      rider.torso.rotation.z = this.smoothRiderHang * 0.06;

      const idleScan = Math.sin(time * 1.15 + this.index * 2.3) * 0.12 * idleFactor;
      const targetHeadYaw = THREE.MathUtils.clamp(-this.smoothRiderHang * 0.44 + this.smoothSteerAngle * 0.24 + idleScan, -0.52, 0.52);
      const targetHeadPitch = THREE.MathUtils.clamp(-this.pitch * 0.22 + this.smoothRiderTuck * 0.24 + (!this.isGrounded ? -0.10 : 0), -0.26, 0.34);
      this.smoothHeadYaw = THREE.MathUtils.lerp(this.smoothHeadYaw || 0, targetHeadYaw, 1 - Math.exp(-safeDt * 12));
      this.smoothHeadPitch = THREE.MathUtils.lerp(this.smoothHeadPitch || 0, targetHeadPitch, 1 - Math.exp(-safeDt * 12));

      rider.head.rotation.set(
        this.smoothHeadPitch,
        this.smoothHeadYaw,
        -this.smoothRoll * 0.36
      );

      _invGroupQ.copy(rider.group.quaternion).invert();
      _invUpperQ.copy(rider.upperBody.quaternion).invert();

      for (const arm of rider.arms) {
        _wristTmp.copy(arm.gripLocal)
          .applyAxisAngle(RIDER_BONE_AXIS, this.smoothSteerAngle * (this.bike.steerVisualScale ?? 1))
          .add(this.bike.frontSteeringGroup.position)
          .sub(rider.group.position)
          .applyQuaternion(_invGroupQ)
          .sub(rider.upperBody.position)
          .applyQuaternion(_invUpperQ);

        const elbowOut = 0.78 - this.smoothRiderTuck * 0.24 + (arm.side === Math.sign(this.smoothRiderHang) ? Math.abs(this.smoothRiderHang) * 0.16 : 0);
        _ikPerp.set(arm.side * elbowOut, -0.64, 0.16).normalize();

        solveTwoBoneIK(arm.shoulder, _wristTmp, arm.upperArmLen, arm.forearmLen, _ikPerp, _elbowTmp);

        _ikPole.set(arm.side, 0.25, 0).normalize();
        poseSculptedLimb(arm.upperArm, arm.shoulder, _elbowTmp, _ikPole);
        poseSculptedLimb(arm.forearm, _elbowTmp, _wristTmp, _ikPole);
        arm.elbowJoint.position.copy(_elbowTmp);
        arm.glove.position.copy(_wristTmp);
        arm.glove.rotation.set(0.18, this.smoothSteerAngle * 0.65, arm.side * -0.18);
      }

      const turnSide = Math.sign(this.smoothRiderHang);
      const hangMag = Math.abs(this.smoothRiderHang);
      for (const leg of rider.legs) {
        const isInsideLeg = leg.side === turnSide && hangMag > 0.08;
        const airDrop = !this.isGrounded ? 0.04 : 0;
        _ankleTmp.set(
          leg.side * 0.285 - this.smoothRiderHang * 0.025,
          0.505 - airDrop - this.suspensionOffset * 0.12,
          0.640
        );

        const kneeFlare = isInsideLeg ? (0.58 + hangMag * 0.42) : 0.46;
        _ikPerp.set(leg.side * kneeFlare, -0.26 - (isInsideLeg ? hangMag * 0.14 : 0), -0.86).normalize();

        solveTwoBoneIK(leg.hip, _ankleTmp, leg.thighLen, leg.shinLen, _ikPerp, _kneeTmp);

        _ikPole.set(leg.side, 0.15, 0).normalize();
        poseSculptedLimb(leg.thigh, leg.hip, _kneeTmp, _ikPole);
        poseSculptedLimb(leg.shin, _kneeTmp, _ankleTmp, _ikPole);
        leg.kneeJoint.position.copy(_kneeTmp);
        leg.boot.position.set(_ankleTmp.x, _ankleTmp.y - 0.036, _ankleTmp.z + 0.02);
        leg.boot.rotation.set(0.44 + (isInsideLeg ? 0.08 : 0), leg.side * 0.08, leg.side * -0.10);
      }
    }

    this.wheelSpinAngle -= (this.speed * safeDt) / 0.58;
    this.bike.frontWheel.rotation.x = this.wheelSpinAngle;
    this.bike.rearWheel.rotation.x = this.wheelSpinAngle;

    if (this.bike.forwardChevrons && this.bike.forwardChevrons.length > 0) {
      for (const ch of this.bike.forwardChevrons) {
        const wave = 0.5 + 0.5 * Math.sin(time * 9.0 - ch.idx * 0.95);
        ch.mat.opacity = (isHyper ? 0.55 : 0.38) + wave * 0.52;
      }
    }

    if (this.bike.rivalMarker) {
      this.bike.rivalMarker.rotation.y = time * 2.4 + this.index;
      this.bike.rivalMarker.position.y = 2.05 + Math.sin(time * 4.0 + this.index) * 0.12;
    }

    if (this.bike.driftAura) {
      const wantAura = this.driftDir !== 0 && this.driftTier > 0;
      const targetAuraOpacity = wantAura ? (0.58 + Math.sin(time * 18) * 0.18) : 0.0;
      this.smoothAuraOpacity = THREE.MathUtils.lerp(this.smoothAuraOpacity, targetAuraOpacity, 1 - Math.exp(-safeDt * 16));
      if (this.smoothAuraOpacity > 0.02) {
        this.bike.driftAura.visible = true;
        const tierCol = this.driftTier === 3 ? 0xd946ef : (this.driftTier === 2 ? 0xff8800 : 0x00f5ff);
        this.bike.driftAuraMat.color.setHex(tierCol);
        this.bike.driftAuraMat.opacity = this.smoothAuraOpacity;
        this.bike.driftAura.scale.setScalar(0.95 + Math.max(1, this.driftTier) * 0.14);
      } else {
        this.bike.driftAura.visible = false;
      }
    }

    if (this.bike.shieldDome) {
      this.bike.shieldDome.visible = this.shieldTimer > 0;
      if (this.shieldTimer > 0) {
        this.bike.shieldDome.rotation.y = time * 1.8;
        this.bike.shieldMat.opacity = 0.34 + Math.sin(time * 9) * 0.12;
      }
    }

    if (this.bike.starShell) {
      this.bike.starShell.visible = this.starTimer > 0;
      if (this.starTimer > 0) {
        this.bike.starMat.color.setHSL((time * 1.4) % 1, 1.0, 0.58);
        this.bike.starShell.scale.setScalar(1.0 + Math.sin(time * 14) * 0.12);
      }
    }

    const targetThruster = isHyper
      ? (1.85 + Math.sin(time * 16) * 0.1)
      : (0.85 + (this.speed / 105) * 0.65);
    this.smoothThrusterScale = THREE.MathUtils.lerp(this.smoothThrusterScale, targetThruster, 1 - Math.exp(-safeDt * 14));
    this.bike.thrusterGlow.scale.set(0.36 * this.smoothThrusterScale, 0.94, 1);

    if (this.bike.exhaustFlames) {
      const speedNorm = THREE.MathUtils.clamp(this.speed / 145, 0, 1.3);
      const flicker = 0.88 + Math.sin(time * 48 + this.index * 3) * 0.14 + Math.cos(time * 73) * 0.08;
      const flameLen = isHyper
        ? (2.25 * flicker)
        : Math.max(0.28, (0.35 + speedNorm * 1.25) * flicker);
      const flameRad = isHyper ? 1.32 : (0.85 + speedNorm * 0.28);

      for (const fl of this.bike.exhaustFlames) {
        fl.scale.set(flameRad, flameRad, flameLen);
      }
      if (this.bike.flameConeMat) {
        this.bike.flameConeMat.opacity = isHyper ? 0.96 : Math.min(0.88, 0.25 + speedNorm * 0.6);
      }
    }

    const s = this.smoothScale;
    const baseLift = (0.04 + this.suspensionOffset * 0.28) * s;
    // Anchor the primary Tron Light Wall flush to the rear tire emitter slot
    const emitterShift = (this.bike.emitterZ ?? 2.22) - 2.22;
    const tailCenter = worldPos.clone()
      .addScaledVector(forward, -(2.21 + emitterShift) * s)
      .addScaledVector(up, baseLift);
    const tailLeft = worldPos.clone()
      .addScaledVector(forward, -(1.96 + emitterShift) * s)
      .addScaledVector(right, -0.34 * s)
      .addScaledVector(up, baseLift + 0.04 * s);
    const tailRight = worldPos.clone()
      .addScaledVector(forward, -(1.96 + emitterShift) * s)
      .addScaledVector(right, 0.34 * s)
      .addScaledVector(up, baseLift + 0.04 * s);

    // Tron Light Wall streams cleanly with speed and flares vividly during boost
    const speedRatioTrail = THREE.MathUtils.clamp(this.speed / 130, 0, 1.2);
    const boostFactor = isHyper ? 1.38 : (!this.isGrounded ? Math.max(0.72, speedRatioTrail) : speedRatioTrail);
    if (resetTrail) {
      this.trailCenter.reset(tailCenter);
      this.trailLeft.reset(tailLeft);
      this.trailRight.reset(tailRight);
    } else {
      this.trailCenter.update(tailCenter, up, boostFactor, safeDt);
      this.trailLeft.update(tailLeft, up, boostFactor, safeDt);
      this.trailRight.update(tailRight, up, boostFactor, safeDt);
    }

    this.worldPos = worldPos;
    this.forwardVec = forward;
    this.rightVec = right;
    this.upVec = up;
    this.trackUpVec.copy(frame.up);
  }

  dispose(scene) {
    scene.remove(this.bike.mesh);
    const disposedGeos = new Set();
    const disposedMats = new Set();

    this.bike.mesh.traverse((obj) => {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      }
    });

    if (Array.isArray(this.bike.ownedTextures)) {
      const disposedTex = new Set();
      for (const tex of this.bike.ownedTextures) {
        if (tex && !disposedTex.has(tex)) {
          disposedTex.add(tex);
          tex.dispose();
        }
      }
      this.bike.ownedTextures = [];
    }

    this.trailCenter.dispose(scene);
    this.trailLeft.dispose(scene);
    this.trailRight.dispose(scene);
  }
}
