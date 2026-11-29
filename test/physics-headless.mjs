// physics-headless.mjs — headless regression test for the Tumbleworks
// verlet solver. No DOM, no browser: imports the real game modules and
// steps the sim in Node.
//
//   node test/physics-headless.mjs
//
// Exit 0 = tower stands, exit 1 = instability detected.
//
// Checks, for a 5-box flush stack AND the real Tower scene:
//   - no NaN in any point, ever
//   - no box centre ever rises above its start height (+3px tolerance)
//   - after the first 60 settle steps, every point's |vx|,|vy| stays
//     under 1.5 px/step (90 px/s) — a resting stack must be at rest
//   - final box centres stay within 6px of where they started

import { stepPhysics } from '../game/src/physics.js';
import { createWorld } from '../game/src/world.js';
import { spawnBox, bodyCenter } from '../game/src/parts.js';
import { buildTower } from '../game/src/scenes.js';

const DT = 1 / 60;
const STEPS = 300;
const SETTLE = 60;
const V_MAX = 1.5; // px/step after settling
const RISE_MAX = 3; // px above start height, ever
const DRIFT_MAX = 6; // px from start centre after 300 steps

function velocity(p) {
  return { vx: p.x - p.px, vy: p.y - p.py };
}

function runStack(world, bodies, label) {
  const start = bodies.map((b) => bodyCenter(b));
  let maxVSettled = 0;
  let maxRise = 0;
  let nanAt = -1;
  let maxVStep = -1;
  for (let step = 0; step < STEPS; step++) {
    stepPhysics(world, DT);
    for (const p of world.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) ||
          !Number.isFinite(p.px) || !Number.isFinite(p.py)) {
        if (nanAt === -1) nanAt = step;
      }
    }
    for (let i = 0; i < bodies.length; i++) {
      const c = bodyCenter(bodies[i]);
      const rise = start[i].y - c.y; // y is down, so positive = launched up
      if (rise > maxRise) maxRise = rise;
    }
    if (step >= SETTLE) {
      for (const p of world.points) {
        const { vx, vy } = velocity(p);
        const m = Math.max(Math.abs(vx), Math.abs(vy));
        if (m > maxVSettled) { maxVSettled = m; maxVStep = step; }
      }
    }
  }
  let maxDrift = 0;
  for (let i = 0; i < bodies.length; i++) {
    const c = bodyCenter(bodies[i]);
    maxDrift = Math.max(maxDrift, Math.abs(c.x - start[i].x), Math.abs(c.y - start[i].y));
  }
  const fails = [];
  if (nanAt !== -1) fails.push(`NaN at step ${nanAt}`);
  if (maxRise > RISE_MAX) fails.push(`max rise ${maxRise.toFixed(2)}px > ${RISE_MAX}px`);
  if (maxVSettled > V_MAX) fails.push(`max settled |v| ${maxVSettled.toFixed(2)}px/step at step ${maxVStep} > ${V_MAX}`);
  if (maxDrift > DRIFT_MAX) fails.push(`max final drift ${maxDrift.toFixed(2)}px > ${DRIFT_MAX}px`);
  console.log(`[${label}] steps=${STEPS} maxRise=${maxRise.toFixed(2)}px ` +
    `maxSettledV=${maxVSettled.toFixed(2)}px/step@${maxVStep} ` +
    `finalDrift=${maxDrift.toFixed(2)}px nanAt=${nanAt} ` +
    (fails.length ? `FAIL: ${fails.join('; ')}` : 'PASS'));
  return fails.length === 0;
}

let ok = true;

// Case 1: five 56x56 boxes stacked exactly flush on the ground, same x.
{
  const world = createWorld(1280, 720);
  const boxes = [];
  for (let i = 0; i < 5; i++) {
    boxes.push(spawnBox(world, 640, world.groundY - 28 - i * 56, 56, 56));
  }
  ok = runStack(world, boxes, '5-box flush stack') && ok;
}

// Case 2: the real Tower scene (boxes + planks + crown, wrecker idle).
{
  const world = createWorld(1280, 720);
  const { parts } = buildTower(world);
  ok = runStack(world, parts, 'tower scene') && ok;
}

process.exit(ok ? 0 : 1);
