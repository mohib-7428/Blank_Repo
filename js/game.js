import * as THREE from './three.module.js';
import { AudioManager } from './audio.js';

/* =========================================================
   SUBSPACE — Main Game
   A first-person 3D endless runner through a fractal station.
   ========================================================= */

/* -------------------- Constants -------------------- */
const TUNNEL_HALF = 3.6;          // player movement bounds (x/y)
const TUNNEL_RADIUS = 5.2;        // visual tunnel radius
const TUNNEL_SIDES = 8;           // octagon
const RING_SPACING = 2.0;
const RINGS_AHEAD = 90;
const RINGS_BEHIND = 10;

const BASE_SPEED = 22;            // units/sec forward
const MAX_SPEED = 52;
const SPEED_RAMP = 0.28;          // speed gained per second
const STRAFE_SPEED = 11.5;        // units/sec lateral
const STRAFE_LERP = 12;           // smoothing
const BOUNDS = 2.85;              // player clamp

const BOOST_MULT = 2.1;
const BOOST_DURATION = 0.42;
const BOOST_COOLDOWN = 2.4;

const MAX_SHIELD = 3;
const INVULN_TIME = 1.6;

const SPAWN_AHEAD = 140;          // distance ahead of camera to spawn hazards
const DESPAWN_BEHIND = 12;        // distance behind camera to recycle

const ORB_SCORE = 50;
const ORB_RADIUS = 0.55;
const PICKUP_RADIUS = 1.35;

const SECTOR_LENGTH = 420;        // depth units per sector color shift

const STORAGE_KEY = 'subspace_v1_settings';
const BEST_KEY = 'subspace_v1_best';

const SECTORS = [
  { name: 'SECTOR 01 // CYAN VEIL',     color: 0x00f5ff, fog: 0x050a0f, accent: '#00f5ff' },
  { name: 'SECTOR 02 // VIOLET DRIFT',  color: 0xb06cff, fog: 0x090612, accent: '#b06cff' },
  { name: 'SECTOR 03 // AMBER BREACH',  color: 0xffb44a, fog: 0x100a04, accent: '#ffb44a' },
  { name: 'SECTOR 04 // CRIMSON DEEP',  color: 0xff4d6d, fog: 0x120608, accent: '#ff4d6d' },
  { name: 'SECTOR 05 // WHITE FRACTURE',color: 0xd8fbff, fog: 0x0a1012, accent: '#d8fbff' },
];

/* -------------------- Utilities -------------------- */
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
function rand(min, max) { return Math.random() * (max - min) + min; }
function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function easeOutQuad(t) { return 1 - (1 - t) * (1 - t); }

/* -------------------- Settings -------------------- */
const defaultSettings = {
  music: 0.6,
  sfx: 0.8,
  shake: 'on',      // 'on' | 'reduced' | 'off'
  quality: 'high',  // 'high' | 'low'
  showFps: false,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaultSettings };
    const parsed = JSON.parse(raw);
    return { ...defaultSettings, ...parsed };
  } catch {
    return { ...defaultSettings };
  }
}
function saveSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}
function loadBest() {
  try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; }
}
function saveBest(v) {
  try { localStorage.setItem(BEST_KEY, String(Math.floor(v))); } catch { /* ignore */ }
}

let settings = loadSettings();

/* -------------------- DOM -------------------- */
const root = document.getElementById('game-root');
const menuEl = document.getElementById('menu');
const settingsEl = document.getElementById('settings');
const pauseEl = document.getElementById('pause');
const gameoverEl = document.getElementById('gameover');
const hudEl = document.getElementById('hud');
const damageEl = document.getElementById('fx-damage');

const hudScore = document.getElementById('hud-score');
const hudBest = document.getElementById('hud-best');
const hudSector = document.getElementById('hud-sector');
const hudShield = document.getElementById('hud-shield');
const hudBoostBar = document.getElementById('hud-boost-bar');
const hudFps = document.getElementById('hud-fps');
const hudBoostHint = document.getElementById('hud-boost-hint');

const menuBest = document.getElementById('menu-best');
const goScore = document.getElementById('go-score');
const goBest = document.getElementById('go-best');
const goNewBest = document.getElementById('go-new-best');
const deathReason = document.getElementById('death-reason');

const btnPlay = document.getElementById('btn-play');
const btnSettings = document.getElementById('btn-settings');
const btnSettingsClose = document.getElementById('btn-settings-close');
const btnSettingsDone = document.getElementById('btn-settings-done');
const btnResetScore = document.getElementById('btn-reset-score');
const btnResume = document.getElementById('btn-resume');
const btnQuit = document.getElementById('btn-quit');
const btnRetry = document.getElementById('btn-retry');
const btnMenu = document.getElementById('btn-menu');

const setMusic = document.getElementById('set-music');
const setSfx = document.getElementById('set-sfx');
const setMusicVal = document.getElementById('set-music-val');
const setSfxVal = document.getElementById('set-sfx-val');
const setShake = document.getElementById('set-shake');
const setQuality = document.getElementById('set-quality');
const setFps = document.getElementById('set-fps');

const touchControls = document.getElementById('touch-controls');
const joystickZone = document.getElementById('joystick-zone');
const joystickBase = document.getElementById('joystick-base');
const joystickKnob = document.getElementById('joystick-knob');
const btnBoost = document.getElementById('btn-boost');

/* -------------------- Audio -------------------- */
const audio = new AudioManager();

/* -------------------- Game State -------------------- */
const state = {
  mode: 'menu', // 'menu' | 'playing' | 'paused' | 'dead'
  score: 0,
  displayScore: 0,
  best: loadBest(),
  shield: MAX_SHIELD,
  speed: BASE_SPEED,
  boostTimer: 0,
  boostCooldown: 0,
  invuln: 0,
  shake: 0,
  shakeDecay: 6,
  hitFlash: 0,
  time: 0,
  distance: 0,
  sectorIndex: 0,
  lastSectorIndex: -1,
  spawnZ: -40,         // next hazard spawn position (negative = ahead)
  orbSpawnZ: -30,
  startedAt: 0,
  deathReason: 'Hull integrity collapsed.',
  // player
  px: 0,
  py: 0,
  vx: 0,
  vy: 0,
  // camera roll
  roll: 0,
  // input
  inputX: 0,
  inputY: 0,
  boostQueued: false,
  // fps
  fpsAccum: 0,
  fpsFrames: 0,
  fpsValue: 60,
  fpsTimer: 0,
};

/* -------------------- Three.js Setup -------------------- */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05080d);
scene.fog = new THREE.FogExp2(0x05080d, 0.0125);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 220);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, -10);

const renderer = new THREE.WebGLRenderer({
  antialias: settings.quality === 'high',
  powerPreference: 'high-performance',
  alpha: false,
  stencil: false,
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(getPixelRatio());
renderer.setClearColor(0x05080d, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
root.appendChild(renderer.domElement);

function getPixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  return settings.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.5);
}

function applyQuality() {
  renderer.setPixelRatio(getPixelRatio());
  // Note: antialias can't be toggled post-creation; we accept the initial setting.
  // Particle counts are adjusted at spawn time.
}

window.addEventListener('resize', onResize);
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

/* -------------------- Lights -------------------- */
// Using MeshBasicMaterial throughout for performance and a stylized neon look.
// (No lights needed.)

/* -------------------- Shared materials / geometries -------------------- */
const matCyan = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.85 });
const matCyanDim = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.25 });
const matMagenta = new THREE.MeshBasicMaterial({ color: 0xff2d78, transparent: true, opacity: 0.9 });
const matOrange = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.9 });
const matWhite = new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.9 });
const matOrb = new THREE.MeshBasicMaterial({ color: 0x7fffff, transparent: true, opacity: 0.95 });
const matOrbGlow = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.18 });

const railMat = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.22 });
const ringMatBase = () => new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.35 });

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphereGeo = new THREE.SphereGeometry(1, 10, 10);
const octaGeo = new THREE.OctahedronGeometry(1, 0);
const torusGeo = new THREE.TorusGeometry(1, 0.06, 8, 24);

/* -------------------- Tunnel -------------------- */
const tunnelGroup = new THREE.Group();
scene.add(tunnelGroup);

const tunnel = {
  rings: [],
  rails: [],
  extraRings: [],
  lastColor: new THREE.Color(0x00f5ff),
  targetColor: new THREE.Color(0x00f5ff),
};

function makeOctagonPoints(radius, sides = TUNNEL_SIDES) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  return pts;
}

function makeRing(radius, color, opacity) {
  const pts = makeOctagonPoints(radius);
  pts.push(pts[0].clone());
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  return new THREE.Line(geo, mat);
}

function makeSquareRing(size, color, opacity) {
  const s = size;
  const pts = [
    new THREE.Vector3(-s, -s, 0),
    new THREE.Vector3(s, -s, 0),
    new THREE.Vector3(s, s, 0),
    new THREE.Vector3(-s, s, 0),
    new THREE.Vector3(-s, -s, 0),
  ];
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  return new THREE.Line(geo, mat);
}

function initTunnel() {
  // Clear existing
  for (const r of tunnel.rings) { tunnelGroup.remove(r); r.geometry.dispose(); r.material.dispose(); }
  for (const r of tunnel.extraRings) { tunnelGroup.remove(r); r.geometry.dispose(); r.material.dispose(); }
  for (const r of tunnel.rails) { tunnelGroup.remove(r); r.geometry.dispose(); r.material.dispose(); }
  tunnel.rings.length = 0;
  tunnel.extraRings.length = 0;
  tunnel.rails.length = 0;

  const total = RINGS_AHEAD + RINGS_BEHIND;
  for (let i = 0; i < total; i++) {
    const ring = makeRing(TUNNEL_RADIUS, 0x00f5ff, 0.28);
    ring.userData.baseOpacity = 0.28;
    tunnelGroup.add(ring);
    tunnel.rings.push(ring);
  }

  // Inner accent rings every 6 rings
  for (let i = 0; i < Math.floor(total / 6); i++) {
    const inner = makeRing(TUNNEL_RADIUS * 0.45, 0x00f5ff, 0.08);
    inner.userData.baseOpacity = 0.08;
    inner.userData.isInner = true;
    tunnelGroup.add(inner);
    tunnel.extraRings.push(inner);
  }

  // Longitudinal rails at octagon corners (pick 4)
  const railIndices = [0, 2, 4, 6];
  for (const idx of railIndices) {
    const a = (idx / TUNNEL_SIDES) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * TUNNEL_RADIUS;
    const y = Math.sin(a) * TUNNEL_RADIUS;
    const pts = [new THREE.Vector3(x, y, 0), new THREE.Vector3(x, y, -1)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.18 });
    const line = new THREE.Line(geo, mat);
    line.userData.railX = x;
    line.userData.railY = y;
    line.frustumCulled = false;
    tunnelGroup.add(line);
    tunnel.rails.push(line);
  }

  tunnel.lastColor.set(0x00f5ff);
  tunnel.targetColor.set(0x00f5ff);
}

function updateTunnel(cameraZ, sectorColor) {
  tunnel.targetColor.set(sectorColor);
  tunnel.lastColor.lerp(tunnel.targetColor, 0.03);

  const total = RINGS_AHEAD + RINGS_BEHIND;
  const startZ = Math.floor(cameraZ / RING_SPACING) * RING_SPACING + RINGS_BEHIND * RING_SPACING;

  for (let i = 0; i < total; i++) {
    const ring = tunnel.rings[i];
    const z = startZ - i * RING_SPACING;
    ring.position.set(0, 0, z);
    ring.material.color.copy(tunnel.lastColor);

    // Fade rings near camera and far away
    const dist = Math.abs(z - cameraZ);
    const fadeNear = clamp((dist - 1) / 6, 0, 1);
    const fadeFar = clamp(1 - (dist - 120) / 60, 0, 1);
    const pulse = 1 + 0.06 * Math.sin(state.time * 1.2 + z * 0.15);
    ring.material.opacity = ring.userData.baseOpacity * fadeNear * fadeFar * pulse;

    // Slight rotation for fractal feel
    ring.rotation.z = Math.sin(z * 0.03 + state.time * 0.15) * 0.04;
  }

  // Inner rings
  for (let i = 0; i < tunnel.extraRings.length; i++) {
    const ring = tunnel.extraRings[i];
    const z = startZ - i * 6 * RING_SPACING;
    ring.position.set(0, 0, z);
    ring.material.color.copy(tunnel.lastColor);
    const dist = Math.abs(z - cameraZ);
    const fadeNear = clamp((dist - 1) / 6, 0, 1);
    const fadeFar = clamp(1 - (dist - 120) / 60, 0, 1);
    ring.material.opacity = ring.userData.baseOpacity * fadeNear * fadeFar;
    ring.rotation.z = -state.time * 0.12 + z * 0.05;
  }

  // Rails
  const railFront = cameraZ + 10;
  const railBack = cameraZ - RINGS_AHEAD * RING_SPACING;
  for (const rail of tunnel.rails) {
    const x = rail.userData.railX;
    const y = rail.userData.railY;
    const pos = rail.geometry.attributes.position;
    pos.setXYZ(0, x, y, railFront);
    pos.setXYZ(1, x, y, railBack);
    pos.needsUpdate = true;
    rail.material.color.copy(tunnel.lastColor);
    rail.material.opacity = 0.16;
  }
}

/* -------------------- Starfield -------------------- */
const starGroup = new THREE.Group();
scene.add(starGroup);
let starPoints = null;

function initStars() {
  if (starPoints) {
    starGroup.remove(starPoints);
    starPoints.geometry.dispose();
    starPoints.material.dispose();
    starPoints = null;
  }
  const count = settings.quality === 'high' ? 600 : 260;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    // Place stars around the tunnel (outside the tube) and also far ahead
    const angle = Math.random() * Math.PI * 2;
    const radius = TUNNEL_RADIUS + 2 + Math.random() * 30;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.sin(angle) * radius;
    positions[i * 3 + 2] = camera.position.z - Math.random() * 220;
    const tint = 0.6 + Math.random() * 0.4;
    color.setRGB(tint * 0.7, tint * 0.9, tint);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: settings.quality === 'high' ? 0.12 : 0.16,
    vertexColors: true,
    transparent: true,
    opacity: 0.75,
    sizeAttenuation: true,
    fog: false,
  });
  starPoints = new THREE.Points(geo, mat);
  starPoints.frustumCulled = false;
  starGroup.add(starPoints);
}

function updateStars(cameraZ) {
  if (!starPoints) return;
  const pos = starPoints.geometry.attributes.position;
  const count = pos.count;
  for (let i = 0; i < count; i++) {
    let z = pos.getZ(i);
    // If star is behind camera, recycle it far ahead
    if (z > cameraZ + 20) {
      z = cameraZ - 180 - Math.random() * 40;
      const angle = Math.random() * Math.PI * 2;
      const radius = TUNNEL_RADIUS + 2 + Math.random() * 30;
      pos.setX(i, Math.cos(angle) * radius);
      pos.setY(i, Math.sin(angle) * radius);
    }
    // If star is too far ahead (shouldn't happen often), nudge
    if (z < cameraZ - 240) {
      z = cameraZ - 20 - Math.random() * 40;
    }
    pos.setZ(i, z);
  }
  pos.needsUpdate = true;
}

/* -------------------- Player reticle -------------------- */
const reticleGroup = new THREE.Group();
camera.add(reticleGroup);
scene.add(camera);

function buildReticle() {
  // Outer ring
  const ringGeo = new THREE.RingGeometry(0.22, 0.245, 32);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  reticleGroup.add(ring);

  // Inner dot
  const dotGeo = new THREE.CircleGeometry(0.025, 16);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const dot = new THREE.Mesh(dotGeo, dotMat);
  dot.position.z = 0.01;
  reticleGroup.add(dot);

  // Ticks
  const tickGeo = new THREE.PlaneGeometry(0.06, 0.012);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
  const offsets = [
    { x: 0.34, y: 0, r: 0 },
    { x: -0.34, y: 0, r: 0 },
    { x: 0, y: 0.34, r: Math.PI / 2 },
    { x: 0, y: -0.34, r: Math.PI / 2 },
  ];
  for (const o of offsets) {
    const t = new THREE.Mesh(tickGeo, tickMat.clone());
    t.position.set(o.x, o.y, 0);
    t.rotation.z = o.r;
    reticleGroup.add(t);
  }

  // Outer diamond corners (subtle)
  const cornerMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide });
  const cornerGeo = new THREE.PlaneGeometry(0.12, 0.012);
  const corners = [
    { x: 0.55, y: 0.55, r: Math.PI / 4 },
    { x: -0.55, y: 0.55, r: -Math.PI / 4 },
    { x: 0.55, y: -0.55, r: -Math.PI / 4 },
    { x: -0.55, y: -0.55, r: Math.PI / 4 },
  ];
  for (const c of corners) {
    const m = new THREE.Mesh(cornerGeo, cornerMat.clone());
    m.position.set(c.x, c.y, 0);
    m.rotation.z = c.r;
    reticleGroup.add(m);
  }

  reticleGroup.visible = false;
}

buildReticle();

function updateReticle() {
  // Reticle is a child of the camera: stays fixed on screen like a cockpit HUD
  reticleGroup.position.set(0, 0, -5);
  // Slight roll with player movement
  reticleGroup.rotation.z = -state.vx * 0.012;
  // Pulse
  const s = 1 + 0.03 * Math.sin(state.time * 2.5);
  reticleGroup.scale.set(s, s, s);
  // Color shift by sector
  const c = new THREE.Color(getSector().color);
  reticleGroup.children.forEach((ch) => {
    if (ch.material && ch.material.color) {
      ch.material.color.lerp(c, 0.05);
    }
  });
}

/* -------------------- Hazards & Orbs -------------------- */
const hazardGroup = new THREE.Group();
scene.add(hazardGroup);

const orbGroup = new THREE.Group();
scene.add(orbGroup);

const hazards = [];
const orbs = [];

function clearHazards() {
  for (const h of hazards) {
    hazardGroup.remove(h.group);
    disposeGroup(h.group);
  }
  hazards.length = 0;
}
function clearOrbs() {
  for (const o of orbs) {
    orbGroup.remove(o.mesh);
    disposeGroup(o.mesh);
  }
  orbs.length = 0;
}

function disposeGroup(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.userData && child.userData._boxGeo) {
      child.userData._boxGeo.dispose();
      child.userData._boxGeo = null;
    }
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
      else child.material.dispose();
    }
  });
}

function makeGlowBox(w, h, d, color, opacity = 0.18) {
  // Solid glowing box
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity });
  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

function makeWireBox(w, h, d, color, opacity = 0.7) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const edges = new THREE.EdgesGeometry(geo);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const line = new THREE.LineSegments(edges, mat);
  line.userData._boxGeo = geo; // keep ref for disposal
  return line;
}

function makeLaserPlane(w, h, color, opacity = 0.12) {
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

function makeLaserFrameBar(w, h, d, color) {
  const group = new THREE.Group();
  // Core
  const core = makeGlowBox(w, h, d, color, 0.22);
  group.add(core);
  // Bright edges
  const wire = makeWireBox(w, h, d, color, 0.9);
  group.add(wire);
  // Inner glow line
  const inner = makeGlowBox(w * 0.96, h * 0.96, d * 1.05, 0xffffff, 0.06);
  group.add(inner);
  return group;
}

function spawnGate(z, gap, opts = {}) {
  const color = opts.color || 0xff335f;
  const accent = opts.accent || 0xff7a90;
  const thickness = opts.thickness || 0.25;
  const outer = 5.2;
  const { cx, cy, hw, hh } = gap;

  const group = new THREE.Group();
  group.position.z = z;

  // Four bars: top, bottom, left, right
  // Top bar
  const topH = outer - (cy + hh);
  if (topH > 0.05) {
    const bar = makeLaserFrameBar(outer * 2, topH, thickness, color);
    bar.position.set(0, cy + hh + topH / 2, 0);
    group.add(bar);
  }
  // Bottom bar
  const botH = (cy - hh) - (-outer);
  if (botH > 0.05) {
    const bar = makeLaserFrameBar(outer * 2, botH, thickness, color);
    bar.position.set(0, -outer + botH / 2, 0);
    group.add(bar);
  }
  // Left bar
  const leftW = (cx - hw) - (-outer);
  if (leftW > 0.05) {
    const bar = makeLaserFrameBar(leftW, hh * 2, thickness, color);
    bar.position.set(-outer + leftW / 2, cy, 0);
    group.add(bar);
  }
  // Right bar
  const rightW = outer - (cx + hw);
  if (rightW > 0.05) {
    const bar = makeLaserFrameBar(rightW, hh * 2, thickness, color);
    bar.position.set(cx + hw + rightW / 2, cy, 0);
    group.add(bar);
  }

  // Gap border glow (the safe window outline)
  const borderPts = [
    new THREE.Vector3(cx - hw, cy - hh, 0),
    new THREE.Vector3(cx + hw, cy - hh, 0),
    new THREE.Vector3(cx + hw, cy + hh, 0),
    new THREE.Vector3(cx - hw, cy + hh, 0),
    new THREE.Vector3(cx - hw, cy - hh, 0),
  ];
  const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
  const borderMat = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.9 });
  const border = new THREE.Line(borderGeo, borderMat);
  group.add(border);

  // Soft glow plane in the gap
  const glow = makeLaserPlane(hw * 2, hh * 2, 0x00f5ff, 0.04);
  glow.position.set(cx, cy, 0);
  group.add(glow);

  // Corner accents on the gap
  const cornerSize = Math.min(hw, hh) * 0.35;
  const corners = [
    [cx - hw, cy - hh, 0, 0],
    [cx + hw, cy - hh, 0, Math.PI / 2],
    [cx + hw, cy + hh, 0, Math.PI],
    [cx - hw, cy + hh, 0, -Math.PI / 2],
  ];
  for (const [x, y, z0, rot] of corners) {
    const cGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, cornerSize, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(cornerSize, 0, 0),
    ]);
    const cMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 });
    const c = new THREE.Line(cGeo, cMat);
    c.position.set(x, y, 0.02);
    c.rotation.z = rot;
    group.add(c);
  }

  // Hazard label: thin horizontal scan lines on the bars for texture
  for (let i = 0; i < 6; i++) {
    const y = -4.5 + i * 1.8;
    if (y > cy - hh - 0.2 && y < cy + hh + 0.2) continue;
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-5.2, y, thickness / 2 + 0.01),
      new THREE.Vector3(5.2, y, thickness / 2 + 0.01),
    ]);
    const lineMat = new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.18 });
    group.add(new THREE.Line(lineGeo, lineMat));
  }

  hazardGroup.add(group);

  const hazard = {
    type: 'gate',
    z,
    group,
    gap: { ...gap },
    color,
    passed: false,
    hit: false,
    // for moving gates
    move: opts.move || null,
    baseGap: { ...gap },
  };
  hazards.push(hazard);
  return hazard;
}

function spawnSpinner(z, opts = {}) {
  const arms = opts.arms || 2; // 2 or 4 blades (1 or 2 bars crossing)
  const barLen = opts.barLen || 10.5; // total length (covers tunnel)
  const barW = opts.barW || 0.55;
  const barD = opts.barD || 0.28;
  const speed = opts.speed || 1.2;
  const angle0 = opts.angle0 || 0;
  const color = opts.color || 0xff2d78;
  const hubR = opts.hubR || 0.55;

  const group = new THREE.Group();
  group.position.z = z;

  // Hub
  const hubGeo = new THREE.CylinderGeometry(hubR, hubR, barD + 0.1, 16);
  const hubMat = new THREE.MeshBasicMaterial({ color: 0xff7aa0, transparent: true, opacity: 0.5 });
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const hubRingGeo = new THREE.TorusGeometry(hubR + 0.08, 0.05, 8, 24);
  const hubRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  const hubRing = new THREE.Mesh(hubRingGeo, hubRingMat);
  group.add(hubRing);

  const armCount = arms; // number of full bars crossing center
  for (let i = 0; i < armCount; i++) {
    const a = (i / armCount) * Math.PI;
    const armGroup = new THREE.Group();
    armGroup.rotation.z = a;

    // The bar
    const bar = makeLaserFrameBar(barLen, barW, barD, color);
    armGroup.add(bar);

    // Glowing tip accents
    for (const sign of [-1, 1]) {
      const tipGeo = new THREE.BoxGeometry(0.25, barW * 1.15, barD * 1.2);
      const tipMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.set(sign * barLen * 0.48, 0, 0);
      armGroup.add(tip);
    }

    group.add(armGroup);
  }

  // Outer ring indicator
  const outerRingGeo = new THREE.TorusGeometry(TUNNEL_RADIUS - 0.2, 0.04, 8, 48);
  const outerRingMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.15 });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  group.add(outerRing);

  hazardGroup.add(group);

  const hazard = {
    type: 'spinner',
    z,
    group,
    arms: armCount,
    barLen,
    barW,
    barD,
    speed,
    angle: angle0,
    hubR,
    color,
    passed: false,
    hit: false,
  };
  hazards.push(hazard);
  return hazard;
}

/* -------------------- Collision -------------------- */
const PLAYER_RADIUS = 0.28;

function pointInRect(px, py, cx, cy, hw, hh) {
  return Math.abs(px - cx) <= hw && Math.abs(py - cy) <= hh;
}

function gateCollision(hazard, px, py) {
  // Safe if inside gap (with a small forgiveness margin)
  const g = hazard.gap;
  const margin = 0.2;
  const safe = pointInRect(px, py, g.cx, g.cy, g.hw - margin, g.hh - margin);
  return !safe;
}

function spinnerCollision(hazard, px, py) {
  // Rotate point into spinner local space
  const a = -hazard.angle;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const lx = px * cos - py * sin;
  const ly = px * sin + py * cos;

  const hw = hazard.barLen / 2;
  const hh = hazard.barW / 2 + PLAYER_RADIUS;

  // Check each arm
  for (let i = 0; i < hazard.arms; i++) {
    if (i === 0) {
      // Bar along X axis
      if (Math.abs(lx) < hw && Math.abs(ly) < hh) return true;
    } else {
      // Bar along Y axis (rotated 90 degrees)
      if (Math.abs(ly) < hw && Math.abs(lx) < hh) return true;
    }
  }
  // Hub collision (small center)
  const distCenter = Math.sqrt(lx * lx + ly * ly);
  if (distCenter < hazard.hubR * 0.45) {
    // Very center - treat as hit only if actually touching a bar (already handled)
    // But to be safe, allow the very center to be passable (it's a small gap between bars visually)
  }
  return false;
}

function isNearMissGate(hazard, px, py) {
  const g = hazard.gap;
  const margin = PLAYER_RADIUS;
  const innerHw = g.hw - margin;
  const innerHh = g.hh - margin;
  const outerHw = innerHw + 0.55;
  const outerHh = innerHh + 0.55;
  const insideOuter = pointInRect(px, py, g.cx, g.cy, outerHw, outerHh);
  const insideInner = pointInRect(px, py, g.cx, g.cy, innerHw, innerHh);
  return insideOuter && !insideInner;
}

/* -------------------- Spawning -------------------- */
function resetSpawning() {
  state.spawnZ = camera.position.z - 60; // first hazard a bit ahead
  state.orbSpawnZ = camera.position.z - 30;
}

function getDifficulty() {
  const d = state.distance;
  if (d < 200) return 0;
  if (d < 500) return 1;
  if (d < 900) return 2;
  if (d < 1500) return 3;
  return 4;
}

function spawnNextHazard() {
  const z = state.spawnZ;
  const diff = getDifficulty();
  const d = state.distance;

  // Decide type
  let type;
  const roll = Math.random();
  if (diff === 0) {
    type = 'gate';
  } else if (diff === 1) {
    type = roll < 0.65 ? 'gate' : 'spinner';
  } else if (diff === 2) {
    type = roll < 0.45 ? 'gate' : (roll < 0.8 ? 'spinner' : 'gate_move');
  } else if (diff === 3) {
    type = roll < 0.35 ? 'gate' : (roll < 0.65 ? 'spinner' : (roll < 0.85 ? 'gate_move' : 'double'));
  } else {
    type = roll < 0.25 ? 'gate' : (roll < 0.55 ? 'spinner' : (roll < 0.75 ? 'gate_move' : 'double'));
  }

  // Force the very first hazard to be an easy gate
  if (d < 30) type = 'gate';

  const sector = getSector();
  const dangerColor = 0xff335f;
  const accentColor = 0xff7a90;

  if (type === 'gate') {
    const isFirst = hazards.length === 0 && d < 30;
    const gapW = isFirst ? 2.1 : (diff === 0 ? rand(1.6, 2.0) : diff === 1 ? rand(1.25, 1.7) : diff === 2 ? rand(1.05, 1.45) : rand(0.95, 1.3));
    const gapH = isFirst ? 1.9 : (diff === 0 ? rand(1.5, 1.9) : diff === 1 ? rand(1.2, 1.6) : diff === 2 ? rand(1.0, 1.35) : rand(0.9, 1.2));
    const cx = isFirst ? 0 : rand(-1.6, 1.6);
    const cy = isFirst ? 0 : rand(-1.2, 1.2);
    spawnGate(z, { cx, cy, hw: gapW, hh: gapH }, { color: dangerColor, accent: accentColor });
  }
  else if (type === 'gate_move') {
    const gapW = diff <= 2 ? rand(1.2, 1.55) : rand(1.0, 1.35);
    const gapH = diff <= 2 ? rand(1.1, 1.45) : rand(0.95, 1.25);
    const cx = rand(-0.8, 0.8);
    const cy = rand(-0.6, 0.6);
    const axis = Math.random() < 0.5 ? 'x' : 'y';
    const amp = axis === 'x' ? rand(0.6, 1.2) : rand(0.5, 1.0);
    const speed = rand(0.6, 1.1) + diff * 0.1;
    spawnGate(z, { cx, cy, hw: gapW, hh: gapH }, {
      color: 0xff6633,
      accent: 0xffaa77,
      move: { axis, amp, speed, phase: Math.random() * Math.PI * 2 },
    });
  }
  else if (type === 'spinner') {
    const arms = (diff >= 3 && Math.random() < 0.35) ? 2 : (Math.random() < 0.5 ? 1 : 2);
    const speed = (rand(0.7, 1.3) + diff * 0.15) * (Math.random() < 0.5 ? -1 : 1);
    const barW = diff <= 1 ? 0.55 : diff === 2 ? 0.6 : 0.65;
    spawnSpinner(z, {
      arms,
      speed,
      barW,
      barD: 0.3,
      angle0: Math.random() * Math.PI * 2,
      color: 0xff2d78,
    });
  }
  else if (type === 'double') {
    // Two gates in quick succession with offset gaps
    const gapW = rand(1.1, 1.4);
    const gapH = rand(1.0, 1.3);
    const cx1 = rand(-1.5, -0.3);
    const cy1 = rand(-0.8, 0.8);
    spawnGate(z, { cx: cx1, cy: cy1, hw: gapW, hh: gapH }, { color: dangerColor, accent: accentColor });

    const cx2 = clamp(cx1 + rand(1.2, 2.4) * (Math.random() < 0.5 ? -1 : 1), -1.8, 1.8);
    const cy2 = clamp(-cy1 + rand(-0.5, 0.5), -1.2, 1.2);
    spawnGate(z - 18, { cx: cx2, cy: cy2, hw: gapW * 0.95, hh: gapH * 0.95 }, { color: 0xff4466, accent: accentColor });
    // Extra gap between the pair and next spawn
    state.spawnZ = z - 18;
  }

  // Next spawn distance
  let gap = rand(28, 42);
  if (diff === 0) gap = rand(34, 48);
  else if (diff === 1) gap = rand(28, 40);
  else if (diff === 2) gap = rand(24, 36);
  else if (diff === 3) gap = rand(22, 32);
  else gap = rand(20, 30);

  // Make it slightly tighter at higher speeds
  gap -= Math.min(6, d / 400);
  gap = Math.max(18, gap);

  state.spawnZ -= gap;

  // Spawn orbs near this hazard
  maybeSpawnOrbs(z, gap);
}

function maybeSpawnOrbs(hazardZ, gap) {
  // Place 1-3 orbs between hazards, in safe-ish positions
  const count = Math.random() < 0.7 ? (Math.random() < 0.4 ? 2 : 1) : 0;
  for (let i = 0; i < count; i++) {
    const oz = hazardZ + rand(6, Math.max(8, gap - 6));
    const ox = rand(-2.2, 2.2);
    const oy = rand(-1.8, 1.8);
    spawnOrb(oz, ox, oy);
  }
}

function getSector() {
  const idx = Math.floor(state.distance / SECTOR_LENGTH) % SECTORS.length;
  return SECTORS[idx];
}
function getSectorIndex() {
  return Math.floor(state.distance / SECTOR_LENGTH) % SECTORS.length;
}

function spawnOrb(z, x, y) {
  // Orb = glowing octahedron + ring
  const group = new THREE.Group();
  group.position.set(x, y, z);

  const coreGeo = new THREE.OctahedronGeometry(0.32, 0);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x9fffff, transparent: true, opacity: 0.95 });
  const core = new THREE.Mesh(coreGeo, coreMat);
  group.add(core);

  const shellGeo = new THREE.OctahedronGeometry(0.5, 0);
  const shellMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.18, wireframe: true });
  const shell = new THREE.Mesh(shellGeo, shellMat);
  group.add(shell);

  const ringGeo = new THREE.TorusGeometry(0.55, 0.035, 8, 20);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.45 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);

  // Glow sprite (simple plane)
  const glowGeo = new THREE.PlaneGeometry(1.8, 1.8);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0x00f5ff,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  group.add(glow);

  orbGroup.add(group);

  const orb = {
    z, x, y,
    mesh: group,
    collected: false,
    bobPhase: Math.random() * Math.PI * 2,
  };
  orbs.push(orb);
  return orb;
}

function spawnStarterOrbs() {
  // A welcoming line of orbs right in front of the player
  spawnOrb(camera.position.z - 15, 0, 0);
  spawnOrb(camera.position.z - 28, 0.8, 0.3);
  spawnOrb(camera.position.z - 42, -0.6, -0.2);
}

function updateHazards(dt, prevCamZ, camZ) {
  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];

    // Moving gate
    if (h.type === 'gate' && h.move) {
      const m = h.move;
      const t = state.time * m.speed + m.phase;
      const offset = Math.sin(t) * m.amp;
      if (m.axis === 'x') {
        h.group.position.x = offset;
      } else {
        h.group.position.y = offset;
      }
    }

    // Spinner rotation
    if (h.type === 'spinner') {
      h.angle += h.speed * dt;
      h.group.rotation.z = h.angle;
    }

    // Collision detection
    if (!h.hit && !h.passed && state.mode === 'playing' && state.invuln <= 0) {
      if (h.type === 'gate') {
        // Check crossing: prevCamZ was > h.z and camZ is <= h.z
        // (camera moves in negative direction)
        const crossed = (prevCamZ > h.z && camZ <= h.z) || (Math.abs(camZ - h.z) < 0.4);
        if (crossed) {
          // Adjust player position relative to gate group offset (for moving gates)
          const localPx = state.px - h.group.position.x;
          const localPy = state.py - h.group.position.y;
          if (gateCollision(h, localPx, localPy)) {
            h.hit = true;
            onPlayerHit(h);
          } else {
            // Near miss?
            if (isNearMissGate(h, localPx, localPy)) {
              onNearMiss();
            }
            h.passed = true;
          }
        }
        // Mark passed if we're well behind
        if (camZ < h.z - 1.5) h.passed = true;
      } else if (h.type === 'spinner') {
        const crossed = (prevCamZ > h.z && camZ <= h.z);
        const dz = Math.abs(camZ - h.z);
        if (crossed || dz < 0.7) {
          const localPx = state.px - h.group.position.x;
          const localPy = state.py - h.group.position.y;
          if (spinnerCollision(h, localPx, localPy)) {
            h.hit = true;
            onPlayerHit(h);
          } else if (crossed) {
            h.passed = true;
          }
        }
        if (camZ < h.z - 1.5) h.passed = true;
      }
    }

    // Recycle behind camera
    if (h.z > camZ + DESPAWN_BEHIND) {
      hazardGroup.remove(h.group);
      disposeGroup(h.group);
      hazards.splice(i, 1);
    }
  }
}

function updateOrbs(dt, prevCamZ, camZ) {
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    if (o.collected) {
      // animate collection (scale down)
      o.mesh.scale.multiplyScalar(0.85);
      o.mesh.rotation.y += dt * 8;
      if (o.mesh.scale.x < 0.05) {
        orbGroup.remove(o.mesh);
        disposeGroup(o.mesh);
        orbs.splice(i, 1);
      }
      continue;
    }

    // Bob and rotate
    o.mesh.rotation.y += dt * 1.8;
    o.mesh.rotation.x += dt * 0.8;
    o.mesh.position.y = o.y + Math.sin(state.time * 2.2 + o.bobPhase) * 0.12;
    o.mesh.position.x = o.x + Math.cos(state.time * 1.4 + o.bobPhase) * 0.04;

    // Make the glow face camera
    const glow = o.mesh.children.find(c => c.geometry && c.geometry.type === 'PlaneGeometry');
    if (glow) {
      glow.quaternion.copy(camera.quaternion);
    }

    // Pickup check
    if (state.mode === 'playing') {
      const dx = state.px - o.mesh.position.x;
      const dy = state.py - o.mesh.position.y;
      const xyDist = Math.sqrt(dx * dx + dy * dy);
      // Crossed the orb's z plane this frame?
      const crossed = (prevCamZ > o.z - 0.5 && camZ <= o.z + 0.5);
      const closeXY = xyDist < (PICKUP_RADIUS + 0.4);
      const dz = Math.abs(camZ - o.z);
      if ((crossed && closeXY) || (dz < 1.6 && xyDist < PICKUP_RADIUS)) {
        collectOrb(o);
      }
    }

    // Recycle behind camera
    if (o.z > camZ + DESPAWN_BEHIND) {
      orbGroup.remove(o.mesh);
      disposeGroup(o.mesh);
      orbs.splice(i, 1);
    }
  }
}

/* -------------------- Particles -------------------- */
const particleGroup = new THREE.Group();
scene.add(particleGroup);

const particles = [];
const MAX_PARTICLES = 500;
const particleGeo = new THREE.SphereGeometry(0.08, 6, 6);

function spawnParticle(opts) {
  if (particles.length > MAX_PARTICLES) return null;
  const geo = particleGeo;
  const mat = new THREE.MeshBasicMaterial({
    color: opts.color || 0x00f5ff,
    transparent: true,
    opacity: opts.opacity ?? 0.9,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const size = opts.size || 1;
  mesh.scale.setScalar(size);
  mesh.userData.baseSize = size;
  mesh.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
  particleGroup.add(mesh);

  const p = {
    mesh,
    vx: opts.vx || 0,
    vy: opts.vy || 0,
    vz: opts.vz || 0,
    life: opts.life || 1,
    maxLife: opts.life || 1,
    drag: opts.drag ?? 0.98,
    gravity: opts.gravity ?? 0,
    shrink: opts.shrink ?? true,
  };
  particles.push(p);
  return p;
}

function spawnBurst({ x, y, z, count = 16, color = 0x00f5ff, speed = 4, life = 0.8, size = 1, spread = 1, additive = true }) {
  const actualCount = settings.quality === 'high' ? count : Math.max(4, Math.floor(count * 0.45));
  for (let i = 0; i < actualCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const sp = speed * (0.3 + Math.random() * 0.7) * spread;
    spawnParticle({
      x: x + (Math.random() - 0.5) * 0.3,
      y: y + (Math.random() - 0.5) * 0.3,
      z: z + (Math.random() - 0.5) * 0.3,
      vx: Math.sin(phi) * Math.cos(theta) * sp,
      vy: Math.sin(phi) * Math.sin(theta) * sp,
      vz: Math.cos(phi) * sp * 0.4,
      life: life * (0.5 + Math.random() * 0.7),
      size: size * (0.5 + Math.random() * 0.8),
      color,
      additive,
      drag: 0.96,
      gravity: 0,
    });
  }
}

function spawnRingBurst({ x, y, z, count = 18, color = 0x00f5ff, speed = 3, life = 0.7, size = 0.8 }) {
  const actualCount = settings.quality === 'high' ? count : Math.max(6, Math.floor(count * 0.5));
  for (let i = 0; i < actualCount; i++) {
    const a = (i / actualCount) * Math.PI * 2;
    const sp = speed * (0.7 + Math.random() * 0.4);
    spawnParticle({
      x, y, z,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: (Math.random() - 0.5) * 0.5,
      life: life * (0.7 + Math.random() * 0.4),
      size: size * (0.6 + Math.random() * 0.5),
      color,
      additive: true,
      drag: 0.95,
    });
  }
}

function spawnTrailParticle() {
  if (settings.quality === 'low' && Math.random() > 0.5) return;
  const spread = 0.25;
  spawnParticle({
    x: state.px + (Math.random() - 0.5) * spread,
    y: state.py + (Math.random() - 0.5) * spread,
    z: camera.position.z + 1.5 + Math.random() * 0.5,
    vx: (Math.random() - 0.5) * 0.6,
    vy: (Math.random() - 0.5) * 0.6,
    vz: rand(2, 5),
    life: rand(0.25, 0.55),
    size: rand(0.35, 0.7),
    color: 0x00f5ff,
    additive: true,
    drag: 0.94,
  });
}

function spawnBoostTrail() {
  const count = settings.quality === 'high' ? 6 : 2;
  for (let i = 0; i < count; i++) {
    spawnParticle({
      x: state.px + (Math.random() - 0.5) * 0.6,
      y: state.py + (Math.random() - 0.5) * 0.6,
      z: camera.position.z + 1.2 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 1.5 - state.vx * 0.05,
      vy: (Math.random() - 0.5) * 1.5 - state.vy * 0.05,
      vz: rand(6, 14),
      life: rand(0.25, 0.5),
      size: rand(0.5, 1.1),
      color: Math.random() < 0.5 ? 0x00f5ff : 0x88ffff,
      additive: true,
      drag: 0.93,
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particleGroup.remove(p.mesh);
      p.mesh.material.dispose();
      particles.splice(i, 1);
      continue;
    }
    p.vx *= p.drag;
    p.vy *= p.drag;
    p.vz *= p.drag;
    p.vy -= p.gravity * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;

    const t = p.life / p.maxLife;
    p.mesh.material.opacity = t * 0.9;
    if (p.shrink) {
      const s = Math.max(0.01, t);
      p.mesh.scale.setScalar(s * (p.mesh.userData.baseSize || 1));
    }
  }
}

function clearParticles() {
  for (const p of particles) {
    particleGroup.remove(p.mesh);
    p.mesh.material.dispose();
  }
  particles.length = 0;
}

/* -------------------- Game Events -------------------- */
function triggerShake(amount) {
  const setting = settings.shake;
  if (setting === 'off') return;
  const mult = setting === 'reduced' ? 0.35 : 1;
  state.shake = Math.min(1.2, state.shake + amount * mult);
}

function triggerDamageFlash() {
  state.hitFlash = 1;
  damageEl.classList.add('active');
  // Force reflow-like reset via timeout
  setTimeout(() => {
    damageEl.classList.remove('active');
  }, 90);
}

function onPlayerHit(hazard) {
  if (state.mode !== 'playing') return;
  if (state.invuln > 0) return;

  state.shield -= 1;
  state.invuln = INVULN_TIME;
  triggerShake(0.75);
  triggerDamageFlash();
  audio.playHit();
  updateShieldHud();

  // Burst particles at player position
  spawnBurst({
    x: state.px,
    y: state.py,
    z: camera.position.z - 2,
    count: 28,
    color: 0xff335f,
    speed: 6,
    life: 0.9,
    size: 1.1,
  });
  spawnBurst({
    x: state.px,
    y: state.py,
    z: camera.position.z - 2,
    count: 12,
    color: 0xffaa55,
    speed: 4,
    life: 0.6,
    size: 0.8,
  });

  // Push player slightly away from center of hazard gap danger
  state.vx *= -0.3;
  state.vy *= -0.3;

  if (state.shield <= 0) {
    killPlayer('Hull integrity collapsed.');
  }
}

function onNearMiss() {
  // Small reward/feedback
  triggerShake(0.12);
  audio.playNearMiss();
  spawnBurst({
    x: state.px,
    y: state.py,
    z: camera.position.z - 2.5,
    count: 6,
    color: 0xffcc66,
    speed: 2.5,
    life: 0.35,
    size: 0.5,
  });
}

function collectOrb(orb) {
  if (orb.collected) return;
  orb.collected = true;
  audio.playPickup();

  state.score += ORB_SCORE;
  // Heal 1 shield if not full
  if (state.shield < MAX_SHIELD) {
    state.shield += 1;
    updateShieldHud();
  }

  spawnBurst({
    x: orb.mesh.position.x,
    y: orb.mesh.position.y,
    z: orb.mesh.position.z,
    count: 18,
    color: 0x00f5ff,
    speed: 4,
    life: 0.7,
    size: 0.8,
  });
  spawnRingBurst({
    x: orb.mesh.position.x,
    y: orb.mesh.position.y,
    z: orb.mesh.position.z,
    count: 14,
    color: 0x88ffff,
    speed: 2.5,
    life: 0.5,
    size: 0.5,
  });
}

/* -------------------- HUD -------------------- */
function updateShieldHud() {
  const pips = hudShield.querySelectorAll('.pip');
  pips.forEach((pip, i) => {
    pip.classList.toggle('active', i < state.shield);
    pip.classList.toggle('lost', i >= state.shield);
  });
}

function updateBoostHud() {
  const ratio = 1 - clamp(state.boostCooldown / BOOST_COOLDOWN, 0, 1);
  hudBoostBar.style.transform = `scaleX(${ratio.toFixed(3)})`;
  hudBoostBar.classList.toggle('ready', ratio >= 0.999);
  btnBoost.classList.toggle('cooldown', ratio < 0.999);
}

function getScore() {
  return Math.floor(state.distance + state.score);
}

function updateHud() {
  const s = getScore();
  hudScore.textContent = String(s);
  hudBest.textContent = String(Math.floor(Math.max(state.best, s)));
  const sec = getSector();
  hudSector.textContent = sec.name;
  hudSector.style.color = sec.accent;
  hudSector.style.borderColor = sec.accent + '44';
}

function updateFpsHud(dt) {
  if (!settings.showFps) return;
  state.fpsAccum += dt;
  state.fpsFrames += 1;
  if (state.fpsAccum >= 0.35) {
    state.fpsValue = Math.round(state.fpsFrames / state.fpsAccum);
    state.fpsFrames = 0;
    state.fpsAccum = 0;
    hudFps.textContent = `${state.fpsValue} FPS`;
  }
}

function showHud(show) {
  hudEl.classList.toggle('hidden', !show);
}

function showMenu(show) {
  menuEl.classList.toggle('hidden', !show);
}

function showSettings(show) {
  settingsEl.classList.toggle('hidden', !show);
}

function showPause(show) {
  pauseEl.classList.toggle('hidden', !show);
}

function showGameover(show) {
  gameoverEl.classList.toggle('hidden', !show);
}

function syncMenuBest() {
  menuBest.textContent = `${Math.floor(state.best)} m`;
}

/* -------------------- Settings UI -------------------- */
function initSettingsUI() {
  // Sliders
  setMusic.value = String(Math.round(settings.music * 100));
  setSfx.value = String(Math.round(settings.sfx * 100));
  syncSlider(setMusic, setMusicVal);
  syncSlider(setSfx, setSfxVal);

  // Toggles
  syncToggle(setShake, settings.shake === 'off' ? 'off' : (settings.shake === 'reduced' ? 'reduced' : 'on'));
  syncToggle(setQuality, settings.quality === 'low' ? 'low' : 'high');
  syncToggle(setFps, settings.showFps ? 'on' : 'off');

  applySettingsToAudio();
  applyFpsVisibility();
}

function syncSlider(input, label) {
  const v = parseInt(input.value, 10);
  label.textContent = String(v);
  const pct = v + '%';
  input.style.setProperty('--pct', pct);
}

function syncToggle(btn, value) {
  btn.dataset.value = value;
  btn.setAttribute('aria-pressed', value === 'on' || value === 'high' ? 'true' : 'false');
  const label = btn.querySelector('.toggle-label');
  if (label) label.textContent = value.toUpperCase();
}

function applySettingsToAudio() {
  audio.setMusicVolume(settings.music);
  audio.setSfxVolume(settings.sfx);
}

function applyFpsVisibility() {
  hudFps.classList.toggle('hidden', !settings.showFps);
}

setMusic.addEventListener('input', () => {
  settings.music = parseInt(setMusic.value, 10) / 100;
  syncSlider(setMusic, setMusicVal);
  applySettingsToAudio();
  saveSettings();
});
setSfx.addEventListener('input', () => {
  settings.sfx = parseInt(setSfx.value, 10) / 100;
  syncSlider(setSfx, setSfxVal);
  applySettingsToAudio();
  saveSettings();
  audio.playMenuClick();
});

setShake.addEventListener('click', () => {
  // cycle: on -> reduced -> off -> on
  const order = ['on', 'reduced', 'off'];
  const idx = order.indexOf(settings.shake);
  settings.shake = order[(idx + 1) % order.length];
  syncToggle(setShake, settings.shake);
  saveSettings();
  audio.playMenuClick();
});

setQuality.addEventListener('click', () => {
  settings.quality = settings.quality === 'high' ? 'low' : 'high';
  syncToggle(setQuality, settings.quality);
  applyQuality();
  // Rebuild stars for quality
  initStars();
  saveSettings();
  audio.playMenuClick();
});

setFps.addEventListener('click', () => {
  settings.showFps = !settings.showFps;
  syncToggle(setFps, settings.showFps ? 'on' : 'off');
  applyFpsVisibility();
  saveSettings();
  audio.playMenuClick();
});

/* -------------------- Game Flow -------------------- */
function resetGame() {
  state.score = 0;
  state.displayScore = 0;
  state.shield = MAX_SHIELD;
  state.speed = BASE_SPEED;
  state.boostTimer = 0;
  state.boostCooldown = 0;
  state.invuln = 0;
  state.shake = 0;
  state.hitFlash = 0;
  state.time = 0;
  state.distance = 0;
  state.sectorIndex = 0;
  state.lastSectorIndex = -1;
  state.px = 0;
  state.py = 0;
  state.vx = 0;
  state.vy = 0;
  state.roll = 0;
  state.inputX = 0;
  state.inputY = 0;
  state.boostQueued = false;
  state.deathReason = 'Hull integrity collapsed.';

  camera.position.set(0, 0, 5);
  camera.rotation.set(0, 0, 0);
  camera.fov = 72;
  camera.updateProjectionMatrix();

  clearHazards();
  clearOrbs();
  clearParticles();
  initStars();

  resetSpawning();
  spawnStarterOrbs();

  // Pre-spawn a few hazards so the world is populated
  for (let i = 0; i < 8; i++) {
    spawnNextHazard();
  }

  updateShieldHud();
  updateBoostHud();
  updateHud();
  damageEl.classList.remove('active');
}

async function startGame() {
  await audio.resume();
  audio.playStart();
  audio.startMusic();

  resetGame();
  state.mode = 'playing';
  state.startedAt = performance.now();

  showMenu(false);
  showSettings(false);
  showPause(false);
  showGameover(false);
  showHud(true);
  showTouchControls(true);
  reticleGroup.visible = true;

  // Lock-like focus hint not needed; just keep pointer free
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  showPause(true);
  showTouchControls(false);
  audio.playMenuClick();
}

function resumeGame() {
  if (state.mode !== 'paused') return;
  state.mode = 'playing';
  showPause(false);
  showTouchControls(true);
  audio.playMenuClick();
}

function quitToMenu() {
  state.mode = 'menu';
  showPause(false);
  showGameover(false);
  showHud(false);
  showMenu(true);
  showTouchControls(false);
  reticleGroup.visible = false;
  audio.stopMusic();
  audio.playMenuClick();
  syncMenuBest();
  resetToMenuScene();
}

function resetToMenuScene() {
  // Keep a pretty background running; reset camera to a gentle drift position
  clearHazards();
  clearOrbs();
  clearParticles();
  camera.position.set(0, 0, 5);
  camera.rotation.set(0, 0, 0);
  camera.fov = 72;
  camera.updateProjectionMatrix();
  state.distance = 0;
  state.time = 0;
  state.px = 0;
  state.py = 0;
  state.vx = 0;
  state.vy = 0;
  state.roll = 0;
  state.lastSectorIndex = -1;
  initStars();
  resetSpawning();
  // Spawn some orbs and hazards for visual interest in menu background
  for (let i = 0; i < 5; i++) spawnNextHazard();
}

function killPlayer(reason) {
  if (state.mode !== 'playing') return;
  state.mode = 'dead';
  state.deathReason = reason || 'Hull integrity collapsed.';
  audio.playDeath();
  audio.stopMusic();
  triggerShake(1.0);

  // Big explosion burst
  spawnBurst({
    x: state.px, y: state.py, z: camera.position.z - 2,
    count: 50, color: 0xff335f, speed: 8, life: 1.2, size: 1.4,
  });
  spawnBurst({
    x: state.px, y: state.py, z: camera.position.z - 2,
    count: 30, color: 0xffaa44, speed: 5, life: 0.9, size: 1.0,
  });
  spawnBurst({
    x: state.px, y: state.py, z: camera.position.z - 2,
    count: 20, color: 0x00f5ff, speed: 3, life: 1.0, size: 0.7,
  });

  // Update best
  const finalScore = getScore();
  const isNewBest = finalScore > state.best;
  if (isNewBest) {
    state.best = finalScore;
    saveBest(state.best);
  }

  // Show gameover after a short delay
  setTimeout(() => {
    if (state.mode !== 'dead') return;
    showHud(false);
    showTouchControls(false);
    reticleGroup.visible = false;
    deathReason.textContent = state.deathReason;
    goScore.textContent = `${finalScore} m`;
    goBest.textContent = `${Math.floor(state.best)} m`;
    goNewBest.classList.toggle('hidden', !isNewBest);
    showGameover(true);
    syncMenuBest();
  }, 900);
}

function retryGame() {
  showGameover(false);
  startGame();
}

/* -------------------- Button Wiring -------------------- */
function bindButton(btn, fn) {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    fn();
  });
}

bindButton(btnPlay, () => { audio.resume(); startGame(); });
bindButton(btnSettings, () => {
  audio.resume();
  audio.playMenuClick();
  showSettings(true);
});
bindButton(btnSettingsClose, () => {
  audio.playMenuClick();
  showSettings(false);
});
bindButton(btnSettingsDone, () => {
  audio.playMenuClick();
  showSettings(false);
});
bindButton(btnResetScore, () => {
  state.best = 0;
  saveBest(0);
  syncMenuBest();
  updateHud();
  audio.playMenuClick();
});
bindButton(btnResume, () => { resumeGame(); });
bindButton(btnQuit, () => { quitToMenu(); });
bindButton(btnRetry, () => { retryGame(); });
bindButton(btnMenu, () => { quitToMenu(); });

// Global first-interaction audio unlock
window.addEventListener('pointerdown', () => audio.resume(), { once: false });
window.addEventListener('keydown', () => audio.resume(), { once: false });

// Prevent context menu on long press
window.addEventListener('contextmenu', (e) => e.preventDefault());

/* -------------------- Input -------------------- */
const keys = new Set();

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  keys.add(key);

  // Prevent page scrolling for game keys
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'shift', 'escape'].includes(key)) {
    e.preventDefault();
  }

  if (e.repeat) return;

  // Start / retry shortcuts
  if (key === 'enter') {
    if (state.mode === 'menu' && settingsEl.classList.contains('hidden')) {
      startGame();
    } else if (state.mode === 'dead' && !gameoverEl.classList.contains('hidden')) {
      retryGame();
    }
  }

  if (key === 'escape') {
    if (!settingsEl.classList.contains('hidden')) {
      showSettings(false);
      return;
    }
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
  }

  // Boost
  if (key === ' ' || key === 'shift') {
    if (state.mode === 'playing') tryBoost();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

function readKeyboardInput() {
  let x = 0;
  let y = 0;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) y += 1;
  if (keys.has('s') || keys.has('arrowdown')) y -= 1;

  // Normalize diagonal
  if (x !== 0 && y !== 0) {
    const inv = 1 / Math.sqrt(x * x + y * y);
    x *= inv;
    y *= inv;
  }
  return { x, y };
}

function tryBoost() {
  if (state.mode !== 'playing') return;
  if (state.boostCooldown > 0) return;
  if (state.boostTimer > 0) return;
  state.boostTimer = BOOST_DURATION;
  state.boostCooldown = BOOST_COOLDOWN;
  audio.playBoost();
  triggerShake(0.18);
  // Burst of particles
  spawnBurst({
    x: state.px,
    y: state.py,
    z: camera.position.z + 0.5,
    count: 16,
    color: 0x00f5ff,
    speed: 5,
    life: 0.5,
    size: 0.9,
  });
}

/* -------------------- Touch / Joystick -------------------- */
const joystick = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  dx: 0,
  dy: 0,
  maxRadius: 42,
};

function setJoystickKnob(dx, dy) {
  joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
}

function resetJoystick() {
  joystick.active = false;
  joystick.pointerId = null;
  joystick.dx = 0;
  joystick.dy = 0;
  setJoystickKnob(0, 0);
}

joystickZone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.resume();
  joystick.active = true;
  joystick.pointerId = e.pointerId;
  joystickZone.setPointerCapture(e.pointerId);
  const rect = joystickBase.getBoundingClientRect();
  joystick.startX = rect.left + rect.width / 2;
  joystick.startY = rect.top + rect.height / 2;
  updateJoystickFromPointer(e.clientX, e.clientY);
});

joystickZone.addEventListener('pointermove', (e) => {
  if (!joystick.active || e.pointerId !== joystick.pointerId) return;
  e.preventDefault();
  updateJoystickFromPointer(e.clientX, e.clientY);
});

joystickZone.addEventListener('pointerup', (e) => {
  if (e.pointerId !== joystick.pointerId) return;
  e.preventDefault();
  resetJoystick();
});
joystickZone.addEventListener('pointercancel', (e) => {
  if (e.pointerId !== joystick.pointerId) return;
  resetJoystick();
});

function updateJoystickFromPointer(clientX, clientY) {
  const dx = clientX - joystick.startX;
  const dy = clientY - joystick.startY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const maxR = joystick.maxRadius;
  const clampedDist = Math.min(dist, maxR);
  const nx = dist > 0 ? dx / dist : 0;
  const ny = dist > 0 ? dy / dist : 0;
  joystick.dx = nx * (clampedDist / maxR);
  joystick.dy = ny * (clampedDist / maxR);
  setJoystickKnob(nx * clampedDist, ny * clampedDist);
}

function readJoystickInput() {
  if (!joystick.active) return { x: 0, y: 0 };
  // Screen Y is inverted: dragging up means negative dy but we want positive y (up)
  return { x: joystick.dx, y: -joystick.dy };
}

/* Boost button */
btnBoost.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  audio.resume();
  btnBoost.classList.add('pressed');
  tryBoost();
  btnBoost.setPointerCapture(e.pointerId);
});
btnBoost.addEventListener('pointerup', (e) => {
  e.preventDefault();
  btnBoost.classList.remove('pressed');
});
btnBoost.addEventListener('pointercancel', () => {
  btnBoost.classList.remove('pressed');
});
btnBoost.addEventListener('pointerleave', () => {
  btnBoost.classList.remove('pressed');
});

function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}
function showTouchControls(show) {
  const shouldShow = show && isTouchDevice();
  touchControls.classList.toggle('hidden', !shouldShow);
}

// Prevent page scroll/zoom gestures during gameplay, but allow scrolling inside panels.
document.addEventListener('touchmove', (e) => {
  if (e.target && e.target.closest && e.target.closest('.panel')) return;
  e.preventDefault();
}, { passive: false });

/* -------------------- Update -------------------- */
function update(dt) {
  // Always update FPS
  updateFpsHud(dt);

  if (state.mode === 'paused') {
    // Keep rendering but don't advance gameplay
    return;
  }

  if (state.mode === 'menu') {
    updateMenuIdle(dt);
    return;
  }

  if (state.mode === 'dead') {
    updateDead(dt);
    return;
  }

  if (state.mode !== 'playing') return;

  state.time += dt;

  // Input
  const kb = readKeyboardInput();
  const js = readJoystickInput();
  let ix = clamp(kb.x + js.x, -1, 1);
  let iy = clamp(kb.y + js.y, -1, 1);

  // Deadzone for joystick noise
  const mag = Math.sqrt(ix * ix + iy * iy);
  if (mag < 0.08) { ix = 0; iy = 0; }
  else if (mag > 1) { ix /= mag; iy /= mag; }

  // Smooth velocity
  const targetVx = ix * STRAFE_SPEED;
  const targetVy = iy * STRAFE_SPEED;
  state.vx = damp(state.vx, targetVx, STRAFE_LERP, dt);
  state.vy = damp(state.vy, targetVy, STRAFE_LERP, dt);

  state.px += state.vx * dt;
  state.py += state.vy * dt;

  // Clamp to bounds
  state.px = clamp(state.px, -BOUNDS, BOUNDS);
  state.py = clamp(state.py, -BOUNDS, BOUNDS);

  // Boost
  if (state.boostTimer > 0) {
    state.boostTimer -= dt;
    if (state.boostTimer < 0) state.boostTimer = 0;
    spawnBoostTrail();
  }
  if (state.boostCooldown > 0) {
    state.boostCooldown -= dt;
    if (state.boostCooldown < 0) state.boostCooldown = 0;
  }

  // Speed
  const boostActive = state.boostTimer > 0;
  const targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + state.distance * 0.0045);
  state.speed = damp(state.speed, targetSpeed, 0.8, dt);
  const effectiveSpeed = state.speed * (boostActive ? BOOST_MULT : 1);

  // Move forward
  const prevCamZ = camera.position.z;
  camera.position.z -= effectiveSpeed * dt;
  state.distance += effectiveSpeed * dt;

  // Camera position follows player
  camera.position.x = state.px;
  camera.position.y = state.py;

  // Camera roll based on lateral movement
  const targetRoll = -state.vx * 0.018;
  state.roll = damp(state.roll, targetRoll, 6, dt);
  camera.rotation.z = state.roll;

  // FOV kick
  const targetFov = boostActive ? 84 : 72;
  camera.fov = damp(camera.fov, targetFov, 8, dt);
  camera.updateProjectionMatrix();

  // Invulnerability timer
  if (state.invuln > 0) {
    state.invuln -= dt;
    if (state.invuln < 0) state.invuln = 0;
  }

  // Spawn ahead
  while (state.spawnZ > camera.position.z - SPAWN_AHEAD) {
    spawnNextHazard();
  }

  // Update hazards & orbs
  updateHazards(dt, prevCamZ, camera.position.z);
  updateOrbs(dt, prevCamZ, camera.position.z);

  // Ambient trail particles (light)
  if (Math.random() < (settings.quality === 'high' ? 0.4 : 0.15)) {
    spawnTrailParticle();
  }

  // Particles
  updateParticles(dt);

  // Shake
  updateShake(dt);

  // Sector change
  const secIdx = getSectorIndex();
  if (secIdx !== state.lastSectorIndex) {
    if (state.lastSectorIndex !== -1) {
      onSectorChange(secIdx);
    }
    state.lastSectorIndex = secIdx;
  }

  // HUD
  updateHud();
  updateBoostHud();

  // Music intensity
  const intensity = clamp((state.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED), 0, 1);
  audio.setMusicIntensity(intensity);

  // World
  const sector = getSector();
  updateTunnel(camera.position.z, sector.color);
  updateStars(camera.position.z);
  updateReticle();

  // Background color / fog follow sector
  updateSceneColor(sector, dt);
}

function updateMenuIdle(dt) {
  state.time += dt;
  // Slow forward drift
  camera.position.z -= 6 * dt;
  // Gentle sway
  camera.position.x = Math.sin(state.time * 0.35) * 0.8;
  camera.position.y = Math.cos(state.time * 0.28) * 0.5;
  camera.rotation.z = Math.sin(state.time * 0.25) * 0.015;
  camera.fov = damp(camera.fov, 72, 2, dt);
  camera.updateProjectionMatrix();

  // Keep spawning/recycling for endless background
  while (state.spawnZ > camera.position.z - SPAWN_AHEAD) {
    spawnNextHazard();
  }

  // Animate hazards (spinners / moving gates) and recycle
  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    if (h.type === 'spinner') {
      h.angle += h.speed * dt;
      h.group.rotation.z = h.angle;
    }
    if (h.type === 'gate' && h.move) {
      const m = h.move;
      const t = state.time * m.speed + m.phase;
      const offset = Math.sin(t) * m.amp;
      if (m.axis === 'x') h.group.position.x = offset;
      else h.group.position.y = offset;
    }
    if (h.z > camera.position.z + DESPAWN_BEHIND) {
      hazardGroup.remove(h.group);
      disposeGroup(h.group);
      hazards.splice(i, 1);
    }
  }

  // Animate orbs and recycle
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    o.mesh.rotation.y += dt * 1.8;
    o.mesh.rotation.x += dt * 0.8;
    o.mesh.position.y = o.y + Math.sin(state.time * 2.2 + o.bobPhase) * 0.12;
    o.mesh.position.x = o.x + Math.cos(state.time * 1.4 + o.bobPhase) * 0.04;
    const glow = o.mesh.children.find(c => c.geometry && c.geometry.type === 'PlaneGeometry');
    if (glow) glow.quaternion.copy(camera.quaternion);
    if (o.z > camera.position.z + DESPAWN_BEHIND) {
      orbGroup.remove(o.mesh);
      disposeGroup(o.mesh);
      orbs.splice(i, 1);
    }
  }

  // Ambient particles
  if (Math.random() < 0.08) {
    spawnParticle({
      x: rand(-3, 3),
      y: rand(-2.5, 2.5),
      z: camera.position.z - rand(10, 60),
      vx: rand(-0.2, 0.2),
      vy: rand(0.1, 0.4),
      vz: rand(1, 3),
      life: rand(1.5, 3),
      size: rand(0.2, 0.5),
      color: 0x00f5ff,
      additive: true,
      drag: 0.99,
    });
  }
  updateParticles(dt);
  updateShake(dt);

  const sector = SECTORS[0];
  updateTunnel(camera.position.z, sector.color);
  updateStars(camera.position.z);
  updateSceneColor(sector, dt);
}

function updateDead(dt) {
  state.time += dt;
  // Slow drift forward
  camera.position.z -= 2 * dt;
  // Gently settle toward center
  state.px = damp(state.px, 0, 1.5, dt);
  state.py = damp(state.py, 0, 1.5, dt);
  camera.position.x = state.px;
  camera.position.y = state.py;

  updateShake(dt);
  updateParticles(dt);

  // Gentle camera settle
  camera.rotation.z = damp(camera.rotation.z, 0, 2, dt);
  camera.fov = damp(camera.fov, 68, 2, dt);
  camera.updateProjectionMatrix();

  const sector = getSector();
  updateTunnel(camera.position.z, sector.color);
  updateStars(camera.position.z);
  updateSceneColor(sector, dt);
}

function updateShake(dt) {
  if (state.shake > 0) {
    state.shake = Math.max(0, state.shake - dt * state.shakeDecay);
  }
  const s = state.shake * state.shake; // quadratic falloff
  const mult = settings.shake === 'off' ? 0 : (settings.shake === 'reduced' ? 0.35 : 1);
  const amount = s * 0.55 * mult;
  if (amount > 0.0005) {
    const ox = (Math.random() * 2 - 1) * amount;
    const oy = (Math.random() * 2 - 1) * amount;
    camera.position.x += ox;
    camera.position.y += oy;
    // subtle roll shake
    camera.rotation.z += (Math.random() * 2 - 1) * amount * 0.05;
  }
}

function updateSceneColor(sector, dt) {
  const targetFog = new THREE.Color(sector.fog);
  scene.fog.color.lerp(targetFog, 0.04);
  scene.background.lerp(targetFog, 0.04);
}

function onSectorChange(idx) {
  state.sectorIndex = idx;
  audio.playSector();
  // A little celebratory burst
  spawnBurst({
    x: state.px,
    y: state.py,
    z: camera.position.z - 6,
    count: 20,
    color: SECTORS[idx].color,
    speed: 4,
    life: 1.0,
    size: 0.9,
  });
  // Brief shake
  triggerShake(0.15);
}

/* -------------------- Visibility / Pause on blur -------------------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') {
    pauseGame();
  }
});

window.addEventListener('blur', () => {
  // On desktop, pause when window loses focus during play
  if (state.mode === 'playing') {
    pauseGame();
  }
});

/* -------------------- Main Loop -------------------- */
let lastTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);

  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  update(dt);
  renderer.render(scene, camera);
}

/* -------------------- Boot -------------------- */
function boot() {
  initSettingsUI();
  syncMenuBest();
  initTunnel();
  initStars();
  resetToMenuScene();
  showMenu(true);
  showHud(false);
  showSettings(false);
  showPause(false);
  showGameover(false);
  showTouchControls(false);

  // Start the render loop
  requestAnimationFrame((now) => {
    lastTime = now;
    requestAnimationFrame(frame);
  });
}

boot();
