import * as THREE from './three.module.js';
import { AudioManager } from './audio.js';

/* =========================================================
   SUBSPACE — Futuristic Parkour Runner
   Run, jump, slide, and dash through a neon city.
   ========================================================= */

/* -------------------- Constants -------------------- */
const GROUND_Y = 0;
const GRAVITY = 42;
const JUMP_VELOCITY = 15.5;
const JUMP_CUT_MULT = 0.45;       // release jump early = shorter hop
const DOUBLE_JUMP_VELOCITY = 13.5;
const MAX_FALL_SPEED = -28;

const BASE_SPEED = 10;
const MAX_SPEED = 24;
const SPEED_RAMP = 0.0018;        // per unit distance

const SLIDE_DURATION = 0.65;
const SLIDE_COOLDOWN = 0.1;

const DASH_SPEED_MULT = 1.8;
const DASH_DURATION = 0.28;
const DASH_COOLDOWN = 2.2;

const MAX_LIVES = 3;
const INVULN_TIME = 1.5;

const PLAYER_X = 0;               // player stays at fixed x in world space; world moves
const PLAYER_Z = 0;

const OBSTACLE_SPAWN_AHEAD = 55;
const OBSTACLE_DESPAWN_BEHIND = 14;

const ORB_SCORE = 25;

const STORAGE_KEY = 'subspace_v2_settings';
const BEST_KEY = 'subspace_v2_best';

const ZONES = [
  { name: 'ZONE 1 // NEON DISTRICT',   ground: 0x1a1f35, accent: 0x00f5ff, accent2: 0xff2d78, fog: 0x0b1020, sky: 0x0b1020 },
  { name: 'ZONE 2 // SUNSET STRIP',    ground: 0x2a1a2e, accent: 0xffb84a, accent2: 0xff5ea8, fog: 0x1a0f1f, sky: 0x1a0f1f },
  { name: 'ZONE 3 // SKYLINE RUN',     ground: 0x142235, accent: 0x7dffb0, accent2: 0x00f5ff, fog: 0x08141d, sky: 0x08141d },
  { name: 'ZONE 4 // MIDNIGHT GRID',   ground: 0x1c1430, accent: 0xc08bff, accent2: 0xff6fb1, fog: 0x0e0818, sky: 0x0e0818 },
];

/* -------------------- Utilities -------------------- */
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
function rand(min, max) { return Math.random() * (max - min) + min; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

/* -------------------- Settings -------------------- */
const defaultSettings = {
  view: '3d',       // '3d' | '2d'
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

const setView = document.getElementById('set-view');
const setMusic = document.getElementById('set-music');
const setSfx = document.getElementById('set-sfx');
const setMusicVal = document.getElementById('set-music-val');
const setSfxVal = document.getElementById('set-sfx-val');
const setShake = document.getElementById('set-shake');
const setQuality = document.getElementById('set-quality');
const setFps = document.getElementById('set-fps');

const touchControls = document.getElementById('touch-controls');
const btnJump = document.getElementById('btn-jump');
const btnSlide = document.getElementById('btn-slide');
const btnDash = document.getElementById('btn-dash');

/* -------------------- Audio -------------------- */
const audio = new AudioManager();

/* -------------------- Game State -------------------- */
const state = {
  mode: 'menu', // 'menu' | 'playing' | 'paused' | 'dead'
  score: 0,
  best: loadBest(),
  lives: MAX_LIVES,
  speed: BASE_SPEED,
  distance: 0,
  time: 0,

  // player
  px: 0,
  py: 0,
  vy: 0,
  onGround: true,
  canDoubleJump: true,
  jumpHeld: false,
  sliding: false,
  slideTimer: 0,
  dashing: false,
  dashTimer: 0,
  dashCooldown: 0,
  invuln: 0,

  // world
  shake: 0,
  shakeDecay: 6,
  zoneIndex: 0,
  lastZoneIndex: -1,
  spawnX: 30,
  orbSpawnX: 18,

  // input
  jumpQueued: false,
  slideQueued: false,
  dashQueued: false,

  // camera
  camX: 0,
  camY: 2,

  // fps
  fpsAccum: 0,
  fpsFrames: 0,
  fpsValue: 60,
};

/* -------------------- Three.js Setup -------------------- */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
scene.fog = new THREE.Fog(0x0b1020, 30, 120);

const perspectiveCamera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 260);
const orthoCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 260);

function getActiveCamera() {
  return settings.view === '2d' ? orthoCamera : perspectiveCamera;
}
let camera = getActiveCamera();

const renderer = new THREE.WebGLRenderer({
  antialias: settings.quality === 'high',
  powerPreference: 'high-performance',
  alpha: false,
  stencil: false,
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(getPixelRatio());
renderer.setClearColor(0x0b1020, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
root.appendChild(renderer.domElement);

function getPixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  return settings.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.5);
}

function applyQuality() {
  renderer.setPixelRatio(getPixelRatio());
}

function updateCameraProjection() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / h;

  perspectiveCamera.aspect = aspect;
  perspectiveCamera.updateProjectionMatrix();

  // Orthographic: keep a fixed vertical view size
  const viewH = 12;
  const viewW = viewH * aspect;
  orthoCamera.left = -viewW / 2;
  orthoCamera.right = viewW / 2;
  orthoCamera.top = viewH / 2;
  orthoCamera.bottom = -viewH / 2;
  orthoCamera.updateProjectionMatrix();

  renderer.setSize(w, h);
}

window.addEventListener('resize', updateCameraProjection);

/* -------------------- Lights -------------------- */
const ambient = new THREE.AmbientLight(0xffffff, 0.72);
scene.add(ambient);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
dirLight.position.set(6, 12, 8);
scene.add(dirLight);

const backGlow = new THREE.PointLight(0x00f5ff, 0.8, 80);
backGlow.position.set(0, 5, 5);
scene.add(backGlow);

function applyViewMode() {
  camera = getActiveCamera();
  updateCameraProjection();
  // In 2D mode, reduce fog a bit for clarity
  if (settings.view === '2d') {
    scene.fog.near = 60;
    scene.fog.far = 220;
  } else {
    scene.fog.near = 30;
    scene.fog.far = 140;
  }
}

/* -------------------- World / Ground -------------------- */
const worldGroup = new THREE.Group();
scene.add(worldGroup);

const groundGroup = new THREE.Group();
const bgGroup = new THREE.Group();
const obstacleGroup = new THREE.Group();
const orbGroup = new THREE.Group();
scene.add(groundGroup);
scene.add(bgGroup);
scene.add(obstacleGroup);
scene.add(orbGroup);

const groundSegments = [];
const bgBuildings = [];

function makeBox(w, h, d, color, opacity = 1) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity });
  return new THREE.Mesh(geo, mat);
}

function makeWireBox(w, h, d, color, opacity = 0.7) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const edges = new THREE.EdgesGeometry(geo);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const line = new THREE.LineSegments(edges, mat);
  line.userData._boxGeo = geo;
  return line;
}

function clearGroup(group) {
  const children = [...group.children];
  for (const c of children) {
    group.remove(c);
    disposeObject(c);
  }
}

function disposeObject(obj) {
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

function spawnGroundSegment(x) {
  const w = 12;
  const h = 1.2;
  const d = 8;
  const g = new THREE.Group();
  g.position.set(x, -h / 2, 0);

  const base = makeBox(w, h, d, 0x141a2a, 1);
  g.add(base);

  // Top surface glow strip
  const top = makeBox(w, 0.06, d, 0x1f2a44, 1);
  top.position.y = h / 2;
  g.add(top);

  // Neon edge line on top
  const edgeGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-w/2, h/2 + 0.04, d/2 - 0.2),
    new THREE.Vector3(w/2, h/2 + 0.04, d/2 - 0.2),
  ]);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.55 });
  g.add(new THREE.Line(edgeGeo, edgeMat));

  const edgeGeo2 = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-w/2, h/2 + 0.04, -d/2 + 0.2),
    new THREE.Vector3(w/2, h/2 + 0.04, -d/2 + 0.2),
  ]);
  const edgeMat2 = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.25 });
  g.add(new THREE.Line(edgeGeo2, edgeMat2));

  // Some surface markings
  if (Math.random() < 0.6) {
    const mark = makeBox(rand(0.8, 2.5), 0.07, 0.18, 0x00f5ff, 0.25);
    mark.position.set(rand(-4, 4), h/2 + 0.01, rand(-2.5, 2.5));
    g.add(mark);
  }

  groundGroup.add(g);
  groundSegments.push({ mesh: g, x, w });
}

function spawnBuilding(x) {
  const w = rand(2, 5);
  const h = rand(4, 14);
  const d = rand(2, 5);
  const z = rand(-10, -5);
  const g = new THREE.Group();
  g.position.set(x, h / 2 - 0.6, z);

  const color = pick([0x141a2e, 0x1a1630, 0x111f2a, 0x1e1530]);
  const body = makeBox(w, h, d, color, 0.95);
  g.add(body);

  const wire = makeWireBox(w, h, d, 0x00f5ff, 0.12);
  g.add(wire);

  // Window lights
  const rows = Math.floor(h / 1.2);
  const cols = Math.max(1, Math.floor(w / 0.9));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (Math.random() < 0.35) continue;
      const win = makeBox(0.25, 0.35, 0.05, pick([0x00f5ff, 0xffb84a, 0xff6fb1, 0x8df7ff]), rand(0.15, 0.5));
      win.position.set(
        -w/2 + 0.5 + c * ((w - 1) / Math.max(1, cols - 1 || 1)),
        -h/2 + 1 + r * 1.1,
        d/2 + 0.03
      );
      g.add(win);
    }
  }

  bgGroup.add(g);
  bgBuildings.push({ mesh: g, x, w });
}

function initWorld() {
  clearGroup(groundGroup);
  clearGroup(bgGroup);
  clearGroup(obstacleGroup);
  clearGroup(orbGroup);
  groundSegments.length = 0;
  bgBuildings.length = 0;
  obstacles.length = 0;
  orbs.length = 0;

  // Ground
  for (let i = -2; i < 20; i++) {
    spawnGroundSegment(i * 12);
  }
  // Background buildings
  for (let i = -2; i < 25; i++) {
    spawnBuilding(i * 6 + rand(-1, 1));
  }
}

function updateWorld(playerX) {
  // Recycle ground segments
  for (const seg of groundSegments) {
    if (seg.x < playerX - 30) {
      const maxX = Math.max(...groundSegments.map(s => s.x));
      seg.x = maxX + seg.w;
      seg.mesh.position.x = seg.x;
    }
  }

  // Recycle buildings
  for (const b of bgBuildings) {
    if (b.x < playerX - 40) {
      const maxX = Math.max(...bgBuildings.map(s => s.x));
      b.x = maxX + rand(4, 9);
      b.mesh.position.x = b.x;
    }
  }
}

/* -------------------- Player Character -------------------- */
const playerGroup = new THREE.Group();
scene.add(playerGroup);

const playerParts = {};

function buildPlayer() {
  // Clear if rebuilt
  while (playerGroup.children.length) {
    const c = playerGroup.children[0];
    playerGroup.remove(c);
    disposeObject(c);
  }

  const accent = 0x00f5ff;
  const bodyColor = 0x2a3148;
  const dark = 0x1a2033;
  const limbColor = 0x242b40;

  // Torso
  const torso = makeBox(0.7, 0.8, 0.45, bodyColor, 1);
  torso.position.set(0, 1.35, 0);
  playerGroup.add(torso);
  playerParts.torso = torso;

  const torsoStripe = makeBox(0.72, 0.1, 0.47, accent, 0.9);
  torsoStripe.position.set(0, 1.35, 0);
  playerGroup.add(torsoStripe);
  playerParts.torsoStripe = torsoStripe;

  // Chest light
  const chest = makeBox(0.18, 0.18, 0.06, accent, 0.95);
  chest.position.set(0, 1.45, 0.22);
  playerGroup.add(chest);
  playerParts.chest = chest;

  // Head
  const head = makeBox(0.55, 0.5, 0.5, bodyColor, 1);
  head.position.set(0, 2.0, 0);
  playerGroup.add(head);
  playerParts.head = head;

  // Visor
  const visor = makeBox(0.45, 0.16, 0.08, 0x00f5ff, 0.95);
  visor.position.set(0, 2.03, 0.23);
  playerGroup.add(visor);
  playerParts.visor = visor;

  // Visor glow
  const visorGlow = makeBox(0.5, 0.22, 0.04, 0x00f5ff, 0.25);
  visorGlow.position.set(0, 2.03, 0.25);
  playerGroup.add(visorGlow);
  playerParts.visorGlow = visorGlow;

  // Backpack / jet pack detail
  const pack = makeBox(0.35, 0.45, 0.18, dark, 1);
  pack.position.set(0, 1.35, -0.28);
  playerGroup.add(pack);
  playerParts.pack = pack;

  // Arms
  const armGeo = new THREE.BoxGeometry(0.2, 0.7, 0.22);
  const armMat = new THREE.MeshLambertMaterial({ color: limbColor });

  const leftArm = new THREE.Mesh(armGeo, armMat);
  leftArm.position.set(-0.5, 1.25, 0);
  playerGroup.add(leftArm);
  playerParts.leftArm = leftArm;

  const rightArm = new THREE.Mesh(armGeo, armMat.clone());
  rightArm.position.set(0.5, 1.25, 0);
  playerGroup.add(rightArm);
  playerParts.rightArm = rightArm;

  // Hands/forearm accents
  const lHand = makeBox(0.22, 0.12, 0.24, accent, 0.7);
  lHand.position.set(-0.5, 0.92, 0);
  playerGroup.add(lHand);
  playerParts.lHand = lHand;

  const rHand = makeBox(0.22, 0.12, 0.24, accent, 0.7);
  rHand.position.set(0.5, 0.92, 0);
  playerGroup.add(rHand);
  playerParts.rHand = rHand;

  // Legs
  const legGeo = new THREE.BoxGeometry(0.24, 0.75, 0.26);
  const legMat = new THREE.MeshLambertMaterial({ color: limbColor });

  const leftLeg = new THREE.Mesh(legGeo, legMat);
  leftLeg.position.set(-0.18, 0.55, 0);
  playerGroup.add(leftLeg);
  playerParts.leftLeg = leftLeg;

  const rightLeg = new THREE.Mesh(legGeo, legMat.clone());
  rightLeg.position.set(0.18, 0.55, 0);
  playerGroup.add(rightLeg);
  playerParts.rightLeg = rightLeg;

  // Feet
  const lFoot = makeBox(0.26, 0.16, 0.42, dark, 1);
  lFoot.position.set(-0.18, 0.12, 0.06);
  playerGroup.add(lFoot);
  playerParts.lFoot = lFoot;

  const rFoot = makeBox(0.26, 0.16, 0.42, dark, 1);
  rFoot.position.set(0.18, 0.12, 0.06);
  playerGroup.add(rFoot);
  playerParts.rFoot = rFoot;

  // Foot glow strips
  const lGlow = makeBox(0.28, 0.04, 0.2, accent, 0.8);
  lGlow.position.set(-0.18, 0.05, 0.18);
  playerGroup.add(lGlow);
  playerParts.lGlow = lGlow;

  const rGlow = makeBox(0.28, 0.04, 0.2, accent, 0.8);
  rGlow.position.set(0.18, 0.05, 0.18);
  playerGroup.add(rGlow);
  playerParts.rGlow = rGlow;
}

buildPlayer();

function resetPlayerPose() {
  const p = playerParts;
  for (const k of Object.keys(p)) {
    const obj = p[k];
    if (obj.rotation) obj.rotation.set(0, 0, 0);
  }
  p.leftArm.position.set(-0.5, 1.25, 0);
  p.rightArm.position.set(0.5, 1.25, 0);
  p.lHand.position.set(-0.5, 0.92, 0);
  p.rHand.position.set(0.5, 0.92, 0);
  p.leftLeg.position.set(-0.18, 0.55, 0);
  p.rightLeg.position.set(0.18, 0.55, 0);
  p.lFoot.position.set(-0.18, 0.12, 0.06);
  p.rFoot.position.set(0.18, 0.12, 0.06);
  p.lGlow.position.set(-0.18, 0.05, 0.18);
  p.rGlow.position.set(0.18, 0.05, 0.18);
  p.torso.position.set(0, 1.35, 0);
  p.torsoStripe.position.set(0, 1.35, 0);
  p.chest.position.set(0, 1.45, 0.22);
  p.head.position.set(0, 2.0, 0);
  p.visor.position.set(0, 2.03, 0.23);
  p.visorGlow.position.set(0, 2.03, 0.25);
  p.pack.position.set(0, 1.35, -0.28);
  playerGroup.rotation.set(0, 0, 0);
  playerGroup.position.y = 0;
}

function animatePlayer(dt, runPhase) {
  resetPlayerPose();

  const p = playerParts;
  const running = state.onGround && !state.sliding;
  const airborne = !state.onGround;
  const sliding = state.sliding;
  const dashing = state.dashing;

  if (running) {
    const swing = Math.sin(runPhase) * 0.85;
    const swing2 = Math.sin(runPhase + Math.PI) * 0.85;
    // Legs
    p.leftLeg.rotation.x = swing;
    p.rightLeg.rotation.x = swing2;
    p.lFoot.rotation.x = swing * 0.4;
    p.rFoot.rotation.x = swing2 * 0.4;
    p.lFoot.position.z = 0.06 + Math.sin(runPhase) * 0.18;
    p.rFoot.position.z = 0.06 + Math.sin(runPhase + Math.PI) * 0.18;
    p.lFoot.position.y = 0.12 + Math.max(0, Math.sin(runPhase + Math.PI)) * 0.1;
    p.rFoot.position.y = 0.12 + Math.max(0, Math.sin(runPhase)) * 0.1;
    p.lGlow.position.z = p.lFoot.position.z + 0.12;
    p.rGlow.position.z = p.rFoot.position.z + 0.12;
    p.lGlow.position.y = p.lFoot.position.y - 0.07;
    p.rGlow.position.y = p.rFoot.position.y - 0.07;
    // Arms (opposite to legs)
    p.leftArm.rotation.x = swing2 * 0.7;
    p.rightArm.rotation.x = swing * 0.7;
    p.lHand.position.y = 0.92 - Math.sin(swing2) * 0.08;
    p.rHand.position.y = 0.92 - Math.sin(swing) * 0.08;
    p.lHand.position.z = Math.sin(swing2) * 0.2;
    p.rHand.position.z = Math.sin(swing) * 0.2;
    // Body bob
    const bob = Math.abs(Math.sin(runPhase)) * 0.06;
    p.torso.position.y += bob;
    p.torsoStripe.position.y += bob;
    p.chest.position.y += bob;
    p.head.position.y += bob;
    p.visor.position.y += bob;
    p.visorGlow.position.y += bob;
    p.pack.position.y += bob;
  }

  if (airborne) {
    // Jump pose: legs tucked slightly, arms up
    p.leftLeg.rotation.x = -0.4;
    p.rightLeg.rotation.x = 0.35;
    p.leftArm.rotation.x = -1.2;
    p.rightArm.rotation.x = -1.2;
    p.leftArm.rotation.z = -0.2;
    p.rightArm.rotation.z = 0.2;
    p.lHand.position.y = 1.45;
    p.rHand.position.y = 1.45;
    p.lHand.position.z = -0.15;
    p.rHand.position.z = -0.15;
    p.lFoot.position.y = 0.2;
    p.rFoot.position.y = 0.05;
    p.lGlow.position.y = 0.13;
    p.rGlow.position.y = -0.02;
    if (dashing) {
      // Dash pose: lean forward
      p.torso.rotation.x = 0.35;
      p.head.position.y -= 0.1;
      p.head.position.z += 0.1;
      p.visor.position.z += 0.1;
      p.visorGlow.position.z += 0.1;
      p.leftArm.rotation.x = -0.6;
      p.rightArm.rotation.x = -0.6;
    }
  }

  if (sliding) {
    // Slide pose: crouch low
    p.torso.rotation.x = -0.25;
    p.head.position.y -= 0.05;
    p.head.position.z += 0.15;
    p.visor.position.z += 0.15;
    p.visorGlow.position.z += 0.15;
    p.leftLeg.rotation.x = -1.25;
    p.rightLeg.rotation.x = -1.35;
    p.leftLeg.position.z = 0.25;
    p.rightLeg.position.z = 0.25;
    p.leftLeg.position.y = 0.45;
    p.rightLeg.position.y = 0.45;
    p.lFoot.position.set(-0.18, 0.25, 0.55);
    p.rFoot.position.set(0.18, 0.25, 0.55);
    p.lGlow.position.set(-0.18, 0.18, 0.67);
    p.rGlow.position.set(0.18, 0.18, 0.67);
    p.leftArm.rotation.x = 0.4;
    p.rightArm.rotation.x = 0.4;
    p.leftArm.rotation.z = 0.3;
    p.rightArm.rotation.z = -0.3;
  }
}

/* -------------------- Obstacles -------------------- */
const obstacles = [];
const orbs = [];

function spawnHurdle(x) {
  const g = new THREE.Group();
  g.position.set(x, 0, 0);

  // Base block
  const body = makeBox(0.7, 1.1, 1.6, 0x2a1a2e, 1);
  body.position.y = 0.55;
  g.add(body);

  const wire = makeWireBox(0.7, 1.1, 1.6, 0xff2d78, 0.75);
  wire.position.y = 0.55;
  g.add(wire);

  // Top warning stripe
  const stripe = makeBox(0.75, 0.12, 1.65, 0xff2d78, 0.9);
  stripe.position.y = 1.1;
  g.add(stripe);

  // Glow
  const glow = makeBox(0.9, 0.2, 1.8, 0xff2d78, 0.12);
  glow.position.y = 0.55;
  g.add(glow);

  obstacleGroup.add(g);
  obstacles.push({
    type: 'hurdle',
    x,
    mesh: g,
    passed: false,
    hit: false,
    // hitbox
    hw: 0.35,
    yMin: 0,
    yMax: 1.1,
  });
}

function spawnTallBlock(x) {
  const g = new THREE.Group();
  g.position.set(x, 0, 0);

  const body = makeBox(0.9, 2.0, 1.8, 0x2a1a2e, 1);
  body.position.y = 1.0;
  g.add(body);

  const wire = makeWireBox(0.9, 2.0, 1.8, 0xff6a3d, 0.75);
  wire.position.y = 1.0;
  g.add(wire);

  const stripe = makeBox(0.95, 0.12, 1.85, 0xff8a4a, 0.9);
  stripe.position.y = 2.0;
  g.add(stripe);

  const glow = makeBox(1.1, 0.3, 2.0, 0xff6a3d, 0.1);
  glow.position.y = 1.0;
  g.add(glow);

  obstacleGroup.add(g);
  obstacles.push({
    type: 'tall',
    x,
    mesh: g,
    passed: false,
    hit: false,
    hw: 0.45,
    yMin: 0,
    yMax: 2.0,
  });
}

function spawnLowBar(x) {
  const g = new THREE.Group();
  g.position.set(x, 0, 0);

  // Posts
  const postL = makeBox(0.18, 2.8, 0.18, 0x2a2f45, 1);
  postL.position.set(-0.7, 1.4, 0);
  g.add(postL);
  const postR = makeBox(0.18, 2.8, 0.18, 0x2a2f45, 1);
  postR.position.set(0.7, 1.4, 0);
  g.add(postR);

  // The bar (the thing you must slide under)
  const bar = makeBox(1.7, 0.55, 1.8, 0x3a1a3a, 1);
  bar.position.y = 1.75;
  g.add(bar);

  const barWire = makeWireBox(1.7, 0.55, 1.8, 0xc86bff, 0.8);
  barWire.position.y = 1.75;
  g.add(barWire);

  // Warning glow on bar
  const glow = makeBox(1.9, 0.7, 2.0, 0xc86bff, 0.12);
  glow.position.y = 1.75;
  g.add(glow);

  // Bottom edge stripe (shows the clearance)
  const stripe = makeBox(1.75, 0.06, 1.85, 0xd89aff, 0.9);
  stripe.position.y = 1.47;
  g.add(stripe);

  obstacleGroup.add(g);
  obstacles.push({
    type: 'lowBar',
    x,
    mesh: g,
    passed: false,
    hit: false,
    hw: 0.5,
    yMin: 1.45,  // bar bottom
    yMax: 2.2,    // bar top
  });
}

function spawnOrb(x, y) {
  const g = new THREE.Group();
  g.position.set(x, y, 0);

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshBasicMaterial({ color: 0x9fffff, transparent: true, opacity: 0.95 })
  );
  g.add(core);

  const shell = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.18, wireframe: true })
  );
  g.add(shell);

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 1.6),
    new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  g.add(glow);

  orbGroup.add(g);
  orbs.push({
    x, y,
    mesh: g,
    collected: false,
    bobPhase: Math.random() * Math.PI * 2,
  });
}

function clearObstacles() {
  for (const o of obstacles) { obstacleGroup.remove(o.mesh); disposeObject(o.mesh); }
  obstacles.length = 0;
}
function clearOrbs() {
  for (const o of orbs) { orbGroup.remove(o.mesh); disposeObject(o.mesh); }
  orbs.length = 0;
}

/* -------------------- Spawning -------------------- */
function resetSpawning() {
  state.spawnX = state.px + 25;
}

function getDifficulty() {
  const d = state.distance;
  if (d < 80) return 0;
  if (d < 200) return 1;
  if (d < 400) return 2;
  if (d < 700) return 3;
  return 4;
}

function spawnNextObstacle() {
  const x = state.spawnX;
  const diff = getDifficulty();

  let typeRoll = Math.random();
  let type;
  if (diff === 0) {
    type = 'hurdle';
  } else if (diff === 1) {
    type = typeRoll < 0.6 ? 'hurdle' : 'lowBar';
  } else if (diff === 2) {
    type = typeRoll < 0.4 ? 'hurdle' : (typeRoll < 0.75 ? 'lowBar' : 'tall');
  } else {
    type = typeRoll < 0.3 ? 'hurdle' : (typeRoll < 0.6 ? 'lowBar' : (typeRoll < 0.85 ? 'tall' : 'combo'));
  }

  if (type === 'hurdle') {
    spawnHurdle(x);
  } else if (type === 'lowBar') {
    spawnLowBar(x);
  } else if (type === 'tall') {
    spawnTallBlock(x);
  } else if (type === 'combo') {
    spawnHurdle(x);
    spawnLowBar(x + 4.5);
    state.spawnX = x + 4.5;
  }

  // Spacing
  let gap = rand(12, 18);
  if (diff === 0) gap = rand(16, 22);
  else if (diff === 1) gap = rand(13, 18);
  else if (diff === 2) gap = rand(11, 16);
  else if (diff === 3) gap = rand(10, 15);
  else gap = rand(9, 13);

  state.spawnX += gap;

  // Orbs
  spawnOrbLine(x, gap);
}

function spawnOrbLine(obstacleX, gap) {
  // Place a few orbs in the gap
  const count = Math.random() < 0.6 ? 3 : 2;
  const start = obstacleX + 3;
  const end = obstacleX + gap - 2;
  if (end <= start) return;
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const ox = start + (end - start) * t;
    const oy = rand(1.0, 2.2);
    spawnOrb(ox, oy);
  }
}

function spawnStarterOrbs() {
  for (let i = 0; i < 5; i++) {
    spawnOrb(state.px + 8 + i * 3, 1.5);
  }
}

/* -------------------- Collision & Pickups -------------------- */
function getPlayerHitbox() {
  const height = state.sliding ? 0.95 : 2.1;
  const hw = 0.3;
  return {
    minX: state.px - hw,
    maxX: state.px + hw,
    minY: state.py,
    maxY: state.py + height,
    hw,
    height,
  };
}

function updateObstacles(dt) {
  const p = getPlayerHitbox();

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];

    // collision
    if (!o.hit && !o.passed && state.mode === 'playing' && state.invuln <= 0) {
      const overlapX = Math.abs(state.px - o.x) < (p.hw + o.hw);
      if (overlapX) {
        let collided = false;
        if (o.type === 'hurdle' || o.type === 'tall') {
          // Ground obstacle: hits if player bottom is below obstacle top
          if (p.minY < o.yMax - 0.05) {
            collided = true;
          }
        } else if (o.type === 'lowBar') {
          // Overhead obstacle: hits if player top is above bar bottom
          if (p.maxY > o.yMin + 0.05) {
            collided = true;
          }
        }

        if (collided) {
          o.hit = true;
          onPlayerHit(o);
        }
      }

      // passed
      if (state.px > o.x + o.hw + p.hw + 0.2) {
        o.passed = true;
      }
    }

    // recycle
    if (o.x < state.px - OBSTACLE_DESPAWN_BEHIND) {
      obstacleGroup.remove(o.mesh);
      disposeObject(o.mesh);
      obstacles.splice(i, 1);
    }
  }
}

function updateOrbs(dt) {
  const p = getPlayerHitbox();
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    if (o.collected) {
      o.mesh.scale.multiplyScalar(0.85);
      o.mesh.rotation.y += dt * 8;
      if (o.mesh.scale.x < 0.05) {
        orbGroup.remove(o.mesh);
        disposeObject(o.mesh);
        orbs.splice(i, 1);
      }
      continue;
    }

    // bob + rotate
    o.mesh.rotation.y += dt * 1.8;
    o.mesh.rotation.x += dt * 0.8;
    o.mesh.position.y = o.y + Math.sin(state.time * 2.2 + o.bobPhase) * 0.12;

    // pickup
    if (state.mode === 'playing') {
      const dx = Math.abs(state.px - o.x);
      const dy = Math.abs((p.minY + p.height * 0.5) - o.mesh.position.y);
      if (dx < 0.8 && dy < 1.2) {
        collectOrb(o);
      }
    }

    // recycle
    if (o.x < state.px - OBSTACLE_DESPAWN_BEHIND) {
      orbGroup.remove(o.mesh);
      disposeObject(o.mesh);
      orbs.splice(i, 1);
    }
  }
}

/* -------------------- Particles -------------------- */
const particleGroup = new THREE.Group();
scene.add(particleGroup);

const particles = [];
const MAX_PARTICLES = 450;
const particleGeo = new THREE.SphereGeometry(0.08, 6, 6);

function spawnParticle(opts) {
  if (particles.length > MAX_PARTICLES) return null;
  const mat = new THREE.MeshBasicMaterial({
    color: opts.color || 0x00f5ff,
    transparent: true,
    opacity: opts.opacity ?? 0.9,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(particleGeo, mat);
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
    });
  }
}

function spawnLandingDust(x, y, z) {
  const count = settings.quality === 'high' ? 10 : 5;
  for (let i = 0; i < count; i++) {
    spawnParticle({
      x: x + (Math.random() - 0.5) * 0.8,
      y: y + 0.05,
      z: z + (Math.random() - 0.5) * 0.5,
      vx: (Math.random() - 0.5) * 2.5,
      vy: rand(0.5, 2.0),
      vz: (Math.random() - 0.5) * 1.5,
      life: rand(0.25, 0.55),
      size: rand(0.5, 1.0),
      color: 0xbfd8ff,
      additive: false,
      drag: 0.92,
      gravity: 4,
    });
  }
}

function spawnDashTrail() {
  const count = settings.quality === 'high' ? 4 : 2;
  for (let i = 0; i < count; i++) {
    spawnParticle({
      x: state.px - 0.4 - Math.random() * 0.4,
      y: state.py + 0.8 + (Math.random() - 0.5) * 0.8,
      z: (Math.random() - 0.5) * 0.4,
      vx: -rand(2, 5),
      vy: (Math.random() - 0.5) * 1.5,
      vz: (Math.random() - 0.5) * 1.0,
      life: rand(0.2, 0.45),
      size: rand(0.5, 1.0),
      color: Math.random() < 0.5 ? 0x00f5ff : 0xb388ff,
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

/* -------------------- Events -------------------- */
function triggerShake(amount) {
  const setting = settings.shake;
  if (setting === 'off') return;
  const mult = setting === 'reduced' ? 0.35 : 1;
  state.shake = Math.min(1.2, state.shake + amount * mult);
}

function triggerDamageFlash() {
  damageEl.classList.add('active');
  setTimeout(() => { damageEl.classList.remove('active'); }, 90);
}

function onPlayerHit(obstacle) {
  if (state.mode !== 'playing' || state.invuln > 0) return;
  if (state.dashing) return; // dash gives brief protection

  state.lives -= 1;
  state.invuln = INVULN_TIME;
  triggerShake(0.7);
  triggerDamageFlash();
  audio.playHit();
  updateLivesHud();

  spawnBurst({
    x: state.px, y: state.py + 1.0, z: 0,
    count: 24, color: 0xff335f, speed: 5, life: 0.8, size: 1.0,
  });
  spawnBurst({
    x: state.px, y: state.py + 1.0, z: 0,
    count: 10, color: 0xffaa55, speed: 3.5, life: 0.6, size: 0.8,
  });

  if (state.lives <= 0) {
    killPlayer('You hit an obstacle. Shake it off!');
  }
}

function collectOrb(orb) {
  if (orb.collected) return;
  orb.collected = true;
  audio.playPickup();
  state.score += ORB_SCORE;

  if (state.lives < MAX_LIVES && Math.random() < 0.12) {
    state.lives += 1;
    updateLivesHud();
  }

  spawnBurst({
    x: orb.mesh.position.x, y: orb.mesh.position.y, z: orb.mesh.position.z,
    count: 14, color: 0x00f5ff, speed: 3.5, life: 0.6, size: 0.7,
  });
}

function onLanding() {
  spawnLandingDust(state.px, 0, 0);
  triggerShake(0.08);
  // small thump sound
  audio.playNearMiss();
}

/* -------------------- HUD -------------------- */
function updateLivesHud() {
  const pips = hudShield.querySelectorAll('.pip');
  pips.forEach((pip, i) => {
    pip.classList.toggle('active', i < state.lives);
    pip.classList.toggle('lost', i >= state.lives);
  });
}

function updateDashHud() {
  const ratio = 1 - clamp(state.dashCooldown / DASH_COOLDOWN, 0, 1);
  hudBoostBar.style.transform = `scaleX(${ratio.toFixed(3)})`;
  hudBoostBar.classList.toggle('ready', ratio >= 0.999);
  if (btnDash) btnDash.classList.toggle('cooldown', ratio < 0.999);
}

function getScore() {
  return Math.floor(state.distance + state.score);
}

function getZone() {
  const idx = Math.min(ZONES.length - 1, Math.floor(state.distance / 300));
  return ZONES[idx];
}
function getZoneIndex() {
  return Math.min(ZONES.length - 1, Math.floor(state.distance / 300));
}

function updateHud() {
  const s = getScore();
  hudScore.textContent = String(s);
  hudBest.textContent = String(Math.floor(Math.max(state.best, s)));
  const zone = getZone();
  hudSector.textContent = zone.name;
  const hex = '#' + zone.accent.toString(16).padStart(6, '0');
  hudSector.style.color = hex;
  hudSector.style.borderColor = hex + '44';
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

function showHud(show) { hudEl.classList.toggle('hidden', !show); }
function showMenu(show) { menuEl.classList.toggle('hidden', !show); }
function showSettings(show) { settingsEl.classList.toggle('hidden', !show); }
function showPause(show) { pauseEl.classList.toggle('hidden', !show); }
function showGameover(show) { gameoverEl.classList.toggle('hidden', !show); }

function syncMenuBest() { menuBest.textContent = `${Math.floor(state.best)}`; }

/* -------------------- Settings UI -------------------- */
function initSettingsUI() {
  setMusic.value = String(Math.round(settings.music * 100));
  setSfx.value = String(Math.round(settings.sfx * 100));
  syncSlider(setMusic, setMusicVal);
  syncSlider(setSfx, setSfxVal);

  syncToggle(setShake, settings.shake === 'off' ? 'off' : (settings.shake === 'reduced' ? 'reduced' : 'on'));
  syncToggle(setQuality, settings.quality === 'low' ? 'low' : 'high');
  syncToggle(setFps, settings.showFps ? 'on' : 'off');
  syncToggle(setView, settings.view === '2d' ? '2d' : '3d');

  applySettingsToAudio();
  applyFpsVisibility();
}

function syncSlider(input, label) {
  const v = parseInt(input.value, 10);
  label.textContent = String(v);
  input.style.setProperty('--pct', v + '%');
}

function syncToggle(btn, value) {
  btn.dataset.value = value;
  const on = (value === 'on' || value === 'high' || value === '3d');
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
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

setView.addEventListener('click', () => {
  settings.view = settings.view === '3d' ? '2d' : '3d';
  syncToggle(setView, settings.view);
  applyViewMode();
  updateCamera(0.016, true);
  saveSettings();
  audio.playMenuClick();
});

/* -------------------- Game Flow -------------------- */
function resetGame() {
  state.score = 0;
  state.lives = MAX_LIVES;
  state.speed = BASE_SPEED;
  state.distance = 0;
  state.time = 0;
  state.px = 0;
  state.py = 0;
  state.vy = 0;
  state.onGround = true;
  state.canDoubleJump = true;
  state.jumpHeld = false;
  state.sliding = false;
  state.slideTimer = 0;
  state.dashing = false;
  state.dashTimer = 0;
  state.dashCooldown = 0;
  state.invuln = 0;
  state.shake = 0;
  state.zoneIndex = 0;
  state.lastZoneIndex = -1;
  state.jumpQueued = false;
  state.slideQueued = false;
  state.dashQueued = false;
  state.camX = 0;
  state.camY = 2;

  clearObstacles();
  clearOrbs();
  clearParticles();
  initWorld();
  buildPlayer();
  resetSpawning();
  spawnStarterOrbs();

  // pre-spawn a few obstacles
  for (let i = 0; i < 6; i++) {
    spawnNextObstacle();
  }

  updateLivesHud();
  updateDashHud();
  updateHud();
  damageEl.classList.remove('active');
  applyViewMode();
  updateCamera(0.016, true);
}

async function startGame() {
  await audio.resume();
  audio.playStart();
  audio.startMusic();

  resetGame();
  state.mode = 'playing';

  showMenu(false);
  showSettings(false);
  showPause(false);
  showGameover(false);
  showHud(true);
  showTouchControls(true);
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
  audio.stopMusic();
  audio.playMenuClick();
  syncMenuBest();
  resetToMenuScene();
}

function resetToMenuScene() {
  clearObstacles();
  clearOrbs();
  clearParticles();
  initWorld();
  buildPlayer();
  state.px = 0;
  state.py = 0;
  state.vy = 0;
  state.distance = 0;
  state.score = 0;
  state.time = 0;
  state.speed = 6;
  state.onGround = true;
  state.sliding = false;
  state.dashing = false;
  state.dashCooldown = 0;
  state.invuln = 0;
  state.shake = 0;
  resetSpawning();
  for (let i = 0; i < 4; i++) spawnNextObstacle();
  applyViewMode();
  updateCamera(0.016, true);
}

function killPlayer(reason) {
  if (state.mode !== 'playing') return;
  state.mode = 'dead';
  audio.playDeath();
  audio.stopMusic();
  triggerShake(1.0);

  spawnBurst({
    x: state.px, y: state.py + 1.0, z: 0,
    count: 40, color: 0xff335f, speed: 7, life: 1.0, size: 1.2,
  });
  spawnBurst({
    x: state.px, y: state.py + 1.0, z: 0,
    count: 20, color: 0x00f5ff, speed: 4, life: 0.8, size: 0.8,
  });

  const finalScore = getScore();
  const isNewBest = finalScore > state.best;
  if (isNewBest) {
    state.best = finalScore;
    saveBest(state.best);
  }

  setTimeout(() => {
    if (state.mode !== 'dead') return;
    showHud(false);
    showTouchControls(false);
    deathReason.textContent = reason || 'You hit an obstacle. Shake it off!';
    goScore.textContent = `${finalScore}`;
    goBest.textContent = `${Math.floor(state.best)}`;
    goNewBest.classList.toggle('hidden', !isNewBest);
    showGameover(true);
    syncMenuBest();
  }, 900);
}

function retryGame() {
  showGameover(false);
  startGame();
}

function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}
function showTouchControls(show) {
  const shouldShow = show && isTouchDevice();
  touchControls.classList.toggle('hidden', !shouldShow);
}

/* -------------------- Camera -------------------- */
function placeCamera(snap = false) {
  const targetX = state.px;
  const targetY = state.py;

  let camPos, lookPos;
  if (settings.view === '2d') {
    // Side view, orthographic
    camPos = new THREE.Vector3(targetX + 3.5, Math.max(3.2, targetY + 2.5), 30);
    lookPos = new THREE.Vector3(targetX + 3.5, Math.max(2.0, targetY + 1.5), 0);
  } else {
    // 3D perspective
    camPos = new THREE.Vector3(targetX - 5.5, Math.max(3.0, targetY + 3.2), 8.5);
    lookPos = new THREE.Vector3(targetX + 4.0, Math.max(1.2, targetY + 1.2), 0);
  }

  if (snap) {
    camera.position.copy(camPos);
    state.camX = camera.position.x;
    state.camY = camera.position.y;
  } else {
    camera.position.x = damp(camera.position.x, camPos.x, 5, 1/60);
    camera.position.y = damp(camera.position.y, camPos.y, 5, 1/60);
    camera.position.z = damp(camera.position.z, camPos.z, 5, 1/60);
  }

  // We'll use lookAt each frame in update
  camera.userData.lookTarget = lookPos;
}

function updateCamera(dt, snap = false) {
  const targetX = state.px;
  const targetY = state.py;

  let desiredPos, desiredLook;
  if (settings.view === '2d') {
    desiredPos = { x: targetX + 3.5, y: Math.max(3.5, targetY + 2.8), z: 30 };
    desiredLook = { x: targetX + 3.5, y: Math.max(2.2, targetY + 1.8), z: 0 };
  } else {
    desiredPos = { x: targetX - 5.5, y: Math.max(3.2, targetY + 3.5), z: 8.5 };
    desiredLook = { x: targetX + 5.0, y: Math.max(1.2, targetY + 1.0), z: 0 };
  }

  if (snap) {
    camera.position.set(desiredPos.x, desiredPos.y, desiredPos.z);
    camera.userData.lookX = desiredLook.x;
    camera.userData.lookY = desiredLook.y;
    camera.userData.lookZ = desiredLook.z;
  } else {
    camera.position.x = damp(camera.position.x, desiredPos.x, 6, dt);
    camera.position.y = damp(camera.position.y, desiredPos.y, 4, dt);
    camera.position.z = damp(camera.position.z, desiredPos.z, 4, dt);
    camera.userData.lookX = damp(camera.userData.lookX ?? desiredLook.x, desiredLook.x, 6, dt);
    camera.userData.lookY = damp(camera.userData.lookY ?? desiredLook.y, desiredLook.y, 4, dt);
    camera.userData.lookZ = damp(camera.userData.lookZ ?? desiredLook.z, desiredLook.z, 4, dt);
  }

  camera.lookAt(camera.userData.lookX, camera.userData.lookY, camera.userData.lookZ);

  // Shake
  if (state.shake > 0) {
    state.shake = Math.max(0, state.shake - dt * state.shakeDecay);
  }
  const s = state.shake * state.shake;
  const mult = settings.shake === 'off' ? 0 : (settings.shake === 'reduced' ? 0.35 : 1);
  const amount = s * 0.5 * mult;
  if (amount > 0.0005) {
    camera.position.x += (Math.random() * 2 - 1) * amount;
    camera.position.y += (Math.random() * 2 - 1) * amount;
  }
}

/* -------------------- Input -------------------- */
const keys = new Set();

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  keys.add(key);

  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'w', 'a', 's', 'd'].includes(key)) {
    e.preventDefault();
  }

  if (e.repeat) return;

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

  if (state.mode === 'playing') {
    if (key === ' ' || key === 'w' || key === 'arrowup') {
      triggerJump();
    }
    if (key === 's' || key === 'arrowdown') {
      triggerSlide();
    }
    if (key === 'shift' || key === 'd' || key === 'arrowright') {
      triggerDash();
    }
  }
});

window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  keys.delete(key);
  if (key === ' ' || key === 'w' || key === 'arrowup') {
    state.jumpHeld = false;
  }
});

function triggerJump() {
  if (state.mode !== 'playing') return;
  if (state.sliding) {
    // cancel slide into jump
    state.sliding = false;
    state.slideTimer = 0;
  }
  if (state.onGround) {
    state.vy = JUMP_VELOCITY;
    state.onGround = false;
    state.canDoubleJump = true;
    state.jumpHeld = true;
    audio.playBoost(); // reuse whoosh as jump sound
    spawnBurst({
      x: state.px, y: 0.2, z: 0,
      count: 8, color: 0x00f5ff, speed: 2.5, life: 0.4, size: 0.6,
    });
  } else if (state.canDoubleJump) {
    state.vy = DOUBLE_JUMP_VELOCITY;
    state.canDoubleJump = false;
    state.jumpHeld = true;
    audio.playBoost();
    spawnBurst({
      x: state.px, y: state.py + 0.5, z: 0,
      count: 10, color: 0x7dffea, speed: 3, life: 0.45, size: 0.7,
    });
  }
}

function triggerSlide() {
  if (state.mode !== 'playing') return;
  if (!state.onGround) {
    // fast-fall / drop
    state.vy = Math.min(state.vy, -18);
    return;
  }
  if (state.sliding) return;
  state.sliding = true;
  state.slideTimer = SLIDE_DURATION;
  audio.playMenuClick();
}

function triggerDash() {
  if (state.mode !== 'playing') return;
  if (state.dashCooldown > 0 || state.dashing) return;
  state.dashing = true;
  state.dashTimer = DASH_DURATION;
  state.dashCooldown = DASH_COOLDOWN;
  audio.playBoost();
  triggerShake(0.15);
  spawnBurst({
    x: state.px, y: state.py + 0.8, z: 0,
    count: 12, color: 0xb388ff, speed: 4, life: 0.4, size: 0.8,
  });
}

/* -------------------- Touch Buttons -------------------- */
function bindPressButton(btn, onPress, onRelease) {
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    audio.resume();
    btn.classList.add('pressed');
    btn.setPointerCapture(e.pointerId);
    onPress();
  });
  btn.addEventListener('pointerup', (e) => {
    e.preventDefault();
    btn.classList.remove('pressed');
    if (onRelease) onRelease();
  });
  btn.addEventListener('pointercancel', () => {
    btn.classList.remove('pressed');
    if (onRelease) onRelease();
  });
  btn.addEventListener('pointerleave', () => {
    btn.classList.remove('pressed');
  });
}

bindPressButton(btnJump, () => triggerJump(), () => { state.jumpHeld = false; });
bindPressButton(btnSlide, () => triggerSlide(), null);
bindPressButton(btnDash, () => triggerDash(), null);

/* -------------------- Button Wiring -------------------- */
function bindButton(btn, fn) {
  btn.addEventListener('click', (e) => { e.preventDefault(); fn(); });
}

bindButton(btnPlay, () => { audio.resume(); startGame(); });
bindButton(btnSettings, () => { audio.resume(); audio.playMenuClick(); showSettings(true); });
bindButton(btnSettingsClose, () => { audio.playMenuClick(); showSettings(false); });
bindButton(btnSettingsDone, () => { audio.playMenuClick(); showSettings(false); });
bindButton(btnResetScore, () => { state.best = 0; saveBest(0); syncMenuBest(); updateHud(); audio.playMenuClick(); });
bindButton(btnResume, () => { resumeGame(); });
bindButton(btnQuit, () => { quitToMenu(); });
bindButton(btnRetry, () => { retryGame(); });
bindButton(btnMenu, () => { quitToMenu(); });

window.addEventListener('pointerdown', () => audio.resume(), { once: false });
window.addEventListener('keydown', () => audio.resume(), { once: false });
window.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('touchmove', (e) => {
  if (e.target && e.target.closest && e.target.closest('.panel')) return;
  e.preventDefault();
}, { passive: false });

/* -------------------- Update -------------------- */
function update(dt) {
  updateFpsHud(dt);

  if (state.mode === 'paused') return;
  if (state.mode === 'menu') { updateMenuIdle(dt); return; }
  if (state.mode === 'dead') { updateDead(dt); return; }
  if (state.mode !== 'playing') return;

  state.time += dt;

  // Speed ramp
  const targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + state.distance * SPEED_RAMP);
  state.speed = damp(state.speed, targetSpeed, 0.8, dt);

  // Dash
  let speedMult = 1;
  if (state.dashing) {
    state.dashTimer -= dt;
    speedMult = DASH_SPEED_MULT;
    spawnDashTrail();
    if (state.dashTimer <= 0) {
      state.dashing = false;
      state.dashTimer = 0;
    }
  }
  if (state.dashCooldown > 0) {
    state.dashCooldown -= dt;
    if (state.dashCooldown < 0) state.dashCooldown = 0;
  }

  // Slide
  if (state.sliding) {
    state.slideTimer -= dt;
    if (state.slideTimer <= 0) {
      state.sliding = false;
      state.slideTimer = 0;
    }
  }

  // Jump / gravity
  const wasOnGround = state.onGround;
  if (!state.onGround) {
    state.vy -= GRAVITY * dt;
    // variable jump height: if released early while going up, cut velocity
    if (!state.jumpHeld && state.vy > 0) {
      state.vy -= GRAVITY * (1 / JUMP_CUT_MULT - 1) * dt * 0.6;
    }
    if (state.vy < MAX_FALL_SPEED) state.vy = MAX_FALL_SPEED;
    state.py += state.vy * dt;
    if (state.py <= 0) {
      state.py = 0;
      state.vy = 0;
      state.onGround = true;
      state.canDoubleJump = true;
      if (!wasOnGround) onLanding();
    }
  }

  // Move forward
  const move = state.speed * speedMult * dt;
  state.px += move;
  state.distance += move;

  // Spawn
  while (state.spawnX < state.px + OBSTACLE_SPAWN_AHEAD) {
    spawnNextObstacle();
  }

  // Update entities
  updateObstacles(dt);
  updateOrbs(dt);
  updateParticles(dt);

  // World
  updateWorld(state.px);

  // Player animation
  const runPhase = state.time * state.speed * 1.2;
  animatePlayer(dt, runPhase);
  playerGroup.position.x = state.px;
  const crouchOffset = state.sliding ? -0.75 : 0;
  playerGroup.position.y = state.py + crouchOffset;
  // Face forward (+X). Our character is built facing +Z by default; rotate to face +X.
  playerGroup.rotation.y = Math.PI / 2;

  // Camera
  updateCamera(dt);

  // HUD
  updateHud();
  updateDashHud();

  // Invuln
  if (state.invuln > 0) {
    state.invuln -= dt;
    if (state.invuln < 0) state.invuln = 0;
    // flicker player
    playerGroup.visible = Math.floor(state.time * 18) % 2 === 0;
  } else {
    playerGroup.visible = true;
  }

  // Zone
  const zoneIdx = getZoneIndex();
  if (zoneIdx !== state.lastZoneIndex) {
    if (state.lastZoneIndex !== -1) {
      onZoneChange(zoneIdx);
    }
    state.lastZoneIndex = zoneIdx;
  }

  // Music intensity
  const intensity = clamp((state.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED), 0, 1);
  audio.setMusicIntensity(intensity);

  // Scene color
  updateSceneColor(dt);
}

function updateMenuIdle(dt) {
  state.time += dt;
  state.px += 3.5 * dt;
  state.distance += 3.5 * dt;

  updateWorld(state.px);
  const runPhase = state.time * 6;
  animatePlayer(dt, runPhase);
  playerGroup.position.x = state.px;
  playerGroup.position.y = 0;
  playerGroup.rotation.y = Math.PI / 2;
  playerGroup.visible = true;

  // spawn obstacles to make background interesting
  while (state.spawnX < state.px + OBSTACLE_SPAWN_AHEAD) {
    spawnNextObstacle();
  }
  // recycle
  for (let i = obstacles.length - 1; i >= 0; i--) {
    if (obstacles[i].x < state.px - OBSTACLE_DESPAWN_BEHIND) {
      obstacleGroup.remove(obstacles[i].mesh);
      disposeObject(obstacles[i].mesh);
      obstacles.splice(i, 1);
    }
  }
  for (let i = orbs.length - 1; i >= 0; i--) {
    if (orbs[i].x < state.px - OBSTACLE_DESPAWN_BEHIND) {
      orbGroup.remove(orbs[i].mesh);
      disposeObject(orbs[i].mesh);
      orbs.splice(i, 1);
    }
  }
  updateParticles(dt);
  updateCamera(dt);

  // keep player in a safe spot in menu (no collisions)
  updateSceneColor(dt);
}

function updateDead(dt) {
  state.time += dt;
  updateParticles(dt);
  updateCamera(dt);
  playerGroup.visible = true;
  updateSceneColor(dt);
}

function onZoneChange(idx) {
  audio.playSector();
  triggerShake(0.12);
  spawnBurst({
    x: state.px, y: state.py + 1.5, z: 0,
    count: 18, color: ZONES[idx].accent, speed: 4, life: 0.9, size: 0.8,
  });
}

function updateSceneColor(dt) {
  const zone = getZone();
  const targetFog = new THREE.Color(zone.fog);
  scene.fog.color.lerp(targetFog, 0.03);
  scene.background.lerp(targetFog, 0.03);
  backGlow.color.lerp(new THREE.Color(zone.accent), 0.03);
}

/* -------------------- Visibility -------------------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') pauseGame();
});
window.addEventListener('blur', () => {
  if (state.mode === 'playing') pauseGame();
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
  applyViewMode();
  resetToMenuScene();
  showMenu(true);
  showHud(false);
  showSettings(false);
  showPause(false);
  showGameover(false);
  showTouchControls(false);

  requestAnimationFrame((now) => {
    lastTime = now;
    requestAnimationFrame(frame);
  });
}

boot();
