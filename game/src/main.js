// main.js — Tumbleworks bootstrap: canvas + world setup, the game loop,
// mouse/keyboard wiring, impact feedback (particles, shake, sound), and
// the ?shot= mechanism that stages deterministic scenes for screenshots.
// Seeded RNG (mulberry32) makes every shot reproducible.

import { stepPhysics, wakeBody } from './physics.js';
import { createWorld, cycleGravity, clearWorld, spawnParticles, spawnImpactRing, updateParticles, updateChallenge, setResult, GRAVITY_LABELS } from './world.js';
import { SCENES } from './scenes.js';
import { toolById, toolByKey, nearestPoint, bodyOfPoint, startGrab, moveGrab, endGrab, eraseAt, freezeAt, spawnToolPart } from './tools.js';
import { createInput } from './input.js';
import { render } from './render.js';
import { buildUI } from './ui.js';
import { playThud, playClick, playPop, playChime, setMuted, isMuted, ensureAudio } from './audio.js';
import { removeBody, swingWrecker, bodyCenter } from './parts.js';

const WIDTH = 1280, HEIGHT = 720;
const DT = 1 / 60;

/** Small deterministic RNG (mulberry32) for seeded screenshots. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || '1') || 1;
const rng = mulberry32(seed);

const canvas = document.getElementById('game');
canvas.width = WIDTH;
canvas.height = HEIGHT;
const ctx = canvas.getContext('2d');

const world = createWorld(WIDTH, HEIGHT);
world.rng = rng;

let currentScene = 'starter';
let currentTool = toolById('grab');
let grab = null;
let grabbedBody = null;
let lastThudAt = 0;
let lastResult = '';
let fps = 60;
let showTitle = false;
let mouseOver = false;
const SNAP_GRID = 14;

function snapCoords(x, y) {
  const snapped = input.keys.has('shift');
  if (!snapped) return { x, y, snapped: false };
  return {
    x: Math.round(x / SNAP_GRID) * SNAP_GRID,
    y: Math.round(y / SNAP_GRID) * SNAP_GRID,
    snapped: true,
  };
}

// ---- scene loading -------------------------------------------------------

function loadScene(id, opts = {}) {
  const scene = SCENES.find((s) => s.id === id);
  if (!scene) return;
  currentScene = id;
  world.time = 0;
  scene.build(world, opts);
  ui.setActiveScene(id);
  if (world.result) ui.showResult(world.result);
  else ui.showResult('');
}

// ---- UI ------------------------------------------------------------------

const ui = buildUI({
  onTool: (id) => selectTool(id),
  onScene: (id) => { loadScene(id); playClick(); },
  onPause: () => togglePause(),
  onGravity: () => {
    const mode = cycleGravity(world);
    setResult(world, `Gravity: ${GRAVITY_LABELS[mode]}`);
    ui.showResult(world.result);
    playClick();
  },
  onReset: () => { loadScene(currentScene); playClick(); },
  onClear: () => { clearWorld(world); ui.showResult(''); playClick(); },
  onMute: () => {
    setMuted(!isMuted());
    ui.setMuted(isMuted());
  },
});

function selectTool(id) {
  currentTool = toolById(id);
  ui.setActiveTool(id);
  playClick();
}

function togglePause() {
  world.paused = !world.paused;
  ui.setPaused(world.paused);
}

// ---- input ---------------------------------------------------------------

const input = createInput(canvas);
canvas.addEventListener('mouseenter', () => { mouseOver = true; });
canvas.addEventListener('mouseleave', () => { mouseOver = false; });

input.onDown = (x, y) => {
  ensureAudio();
  if (currentTool.id === 'grab') {
    const point = nearestPoint(world, x, y, 40);
    if (point) {
      grab = startGrab(world, point, x, y);
      grabbedBody = bodyOfPoint(world, point);
    }
  } else if (currentTool.id === 'erase') {
    const removed = eraseAt(world, x, y);
    if (removed) {
      spawnParticles(world, x, y, 14, '#b08954', 90);
      playPop();
    }
  } else if (currentTool.id === 'freeze') {
    const res = freezeAt(world, x, y);
    if (res) {
      setResult(world, res.frozen ? `${res.body.label} frozen` : `${res.body.label} thawed`);
      ui.showResult(world.result);
      playClick();
    }
  } else if (currentTool.spawn) {
    const pos = snapCoords(x, y);
    const body = spawnToolPart(world, currentTool, pos.x, pos.y);
    if (body) {
      spawnParticles(world, pos.x, pos.y, 10, '#d9a860', 75);
      spawnImpactRing(world, pos.x, pos.y, 2, '#d9a860');
      playClick();
    }
  }
};

input.onMove = (x, y) => {
  if (grab) moveGrab(grab, x, y);
};

input.onUp = () => {
  if (grab) { endGrab(world, grab); grab = null; }
};

input.onKey = (key) => {
  if (key === ' ') { togglePause(); return; }
  if (key === 'g') { cycleGravity(world); ui.showResult(`Gravity: ${GRAVITY_LABELS[world.gravityMode]}`); playClick(); return; }
  if (key === 'r') { loadScene(currentScene); playClick(); return; }
  if (key === 'c') { clearWorld(world); ui.showResult(''); playClick(); return; }
  if (key === 'm') { setMuted(!isMuted()); ui.setMuted(isMuted()); return; }
  if (key === 'delete' || key === 'backspace') {
    if (grabbedBody) { removeBody(world, grabbedBody); grabbedBody = null; playPop(); }
    return;
  }
  const tool = toolByKey(key);
  if (tool) selectTool(tool.id);
};

// ---- simulation ----------------------------------------------------------

function driveMotors() {
  // Arrow keys / A,D set the throttle; every motor wheel follows it.
  // world.drive is the fallback (used by the vehicle screenshot staging).
  const drive = input.drive !== 0 ? input.drive : world.drive;
  for (const m of world.motors) m.drive = drive;
}

function stepWorld() {
  driveMotors();
  const impacts = stepPhysics(world, DT);
  world.time += DT;
  // Impact feedback: sawdust/sparks, shockwave ring, thud, shake — throttled
  // so a collapse is one visceral rumble, not a hundred clicks.
  let biggest = 0;
  for (const hit of impacts) {
    if (hit.speed > biggest) biggest = hit.speed;
    if (hit.speed > 3.2) {
      const count = Math.min(10, Math.round(hit.speed * 0.7));
      spawnParticles(world, hit.x, hit.y, count, hit.speed > 7 ? '#f0c784' : '#cbb28a', 75 + hit.speed * 8);
    }
    if (hit.speed > 5.2) {
      spawnImpactRing(world, hit.x, hit.y, hit.speed, '#fff4d4');
    }
  }
  if (biggest > 3.5) {
    world.shake = Math.min(10, world.shake + biggest * 0.35);
    const now = performance.now();
    if (now - lastThudAt > 90) {
      lastThudAt = now;
      playThud(Math.min(1, biggest / 14));
    }
  }
  // Roll the free wheels' spokes and maintain short motion trails on fast bodies.
  for (const body of world.bodies) {
    if ((body.kind === 'wheel' || body.kind === 'motor') && body.points[0]) {
      const p = body.points[0];
      const vx = (p.x - p.px) / DT;
      body.angle = (body.angle || 0) + (vx / body.r) * DT;
      if (body.motor) body.motor.angle = body.angle;
    }
    if (body.kind === 'rope' || body.kind === 'pin' || body.asleep) {
      body._trail = null;
      continue;
    }
    const c = bodyCenter(body);
    let vx = 0, vy = 0;
    for (const p of body.points) { vx += p.x - p.px; vy += p.y - p.py; }
    const speed = Math.hypot(vx / body.points.length, vy / body.points.length);
    const minSpeed = (body.kind === 'ball' || body.kind === 'wrecker' || body.isCarChassis) ? 1.8 : 2.8;
    const maxLen = (body.kind === 'ball' || body.kind === 'wrecker' || body.isCarChassis) ? 16 : 10;
    if (speed > minSpeed) {
      if (!body._trail) body._trail = [];
      body._trail.push({ x: c.x, y: c.y });
      if (body._trail.length > maxLen) body._trail.shift();
    } else if (body._trail && body._trail.length > 0) {
      body._trail.shift();
    }
  }
  updateParticles(world, DT);
  updateChallenge(world, DT);
  if (world.result && world.result !== lastResult) {
    lastResult = world.result;
    ui.showResult(world.result);
    if (/held|stood|down!|crossed/i.test(world.result)) playChime();
  }
  world.shake *= 0.88;
  if (world.shake < 0.2) world.shake = 0;
}

/** Run the sim forward N fixed steps without rendering (screenshot staging). */
function prerun(steps) {
  for (let i = 0; i < steps; i++) stepWorld();
}

// ---- ?shot= staging ------------------------------------------------------
// Each shot builds a scene, runs the sim a fixed number of steps so the
// frame is good with no user input, then pauses so the frame holds still.

function stageShot(name) {
  if (name === 'start') {
    loadScene('tower');
    showTitle = true;
    // Pull the wrecker back and swing it into frame so the cover shows
    // live parts in motion bearing down on the intact tower.
    const wrecker = world._wrecker;
    if (wrecker) {
      wakeBody(wrecker);
      for (const p of wrecker.rope.points) { if (p.invMass === 0) continue; p.x -= 190; p.y -= 60; p.px = p.x; p.py = p.y; }
      for (const p of wrecker.points) { p.x -= 190; p.y -= 60; p.px = p.x; p.py = p.y; }
      swingWrecker(wrecker, 560);
    }
    prerun(16); // mid-swing with motion trail, right before smashing the tower
  } else if (name === 'play') {
    loadScene('bridge');
    prerun(118); // ball crosses the flexing suspension deck past the checkered flag
  } else if (name === 'collapse') {
    loadScene('tower');
    const wrecker = world._wrecker;
    if (wrecker) {
      wakeBody(wrecker);
      for (const p of wrecker.rope.points) { if (p.invMass === 0) continue; p.x -= 170; p.y -= 50; p.px = p.x; p.py = p.y; }
      for (const p of wrecker.points) { p.x -= 170; p.y -= 50; p.px = p.x; p.py = p.y; }
      swingWrecker(wrecker, 700);
    }
    prerun(48); // peak mid-collapse: blocks & planks flying through dust + shockwaves
  } else if (name === 'vehicle') {
    loadScene('car');
    world.drive = 1;
    prerun(78); // peak mid-flight: 115px airborne off the ramp lip
    world.drive = 0;
  } else {
    loadScene('starter');
    return;
  }
  world.paused = true;
  ui.setPaused(true);
}

// ---- boot ----------------------------------------------------------------

loadScene('starter');
ui.setActiveTool('grab');
ui.setPaused(false);
ui.setMuted(false);
if (shotName) stageShot(shotName);

// ---- main loop -----------------------------------------------------------

let lastT = performance.now();
function frame(now) {
  const elapsed = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  fps = fps * 0.95 + (1 / Math.max(elapsed, 0.001)) * 0.05;
  if (!world.paused) stepWorld();
  const shakeX = !world.paused && world.shake ? (rng() - 0.5) * world.shake : 0;
  const shakeY = !world.paused && world.shake ? (rng() - 0.5) * world.shake : 0;
  let hover = null;
  if (mouseOver && !grab && !shotName) {
    const pos = snapCoords(input.mouse.x, input.mouse.y);
    const hoveredPt = !currentTool.spawn ? nearestPoint(world, input.mouse.x, input.mouse.y, 40) : null;
    hover = {
      x: pos.x, y: pos.y,
      tool: currentTool,
      snapped: pos.snapped,
      hoveredBody: hoveredPt ? bodyOfPoint(world, hoveredPt) : null,
    };
  }
  render(world, ctx, {
    shakeX, shakeY,
    title: showTitle ? 'Tumbleworks' : null,
    result: world.result || null,
    hover,
    grabLine: grab ? {
      fromX: grab.mouse.x, fromY: grab.mouse.y,
      toX: grab.point.x, toY: grab.point.y,
    } : null,
  });
  ui.updateStatus({
    parts: world.bodies.length,
    fps: Math.round(fps),
    gravity: world.gravityMode,
    paused: world.paused,
    knocked: world.knocked,
    targetTotal: world.targetTotal,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
