// scenes.js — the pre-built scenes in the left panel. Each one clears the
// world, builds a structure out of parts, and (where it applies) arms a
// challenge in world.challenge. All coordinates are for the default
// 1280x720 playfield; main.js scales them to the real canvas.

import { makeConstraint, sleepBody } from './physics.js';
import { spawnBox, spawnPlank, spawnBall, spawnWheel, spawnMotorWheel, spawnRope, spawnPin, spawnSpring, spawnWrecker, swingWrecker } from './parts.js';
import { clearWorld, markHome } from './world.js';

function groundY(world) { return world.groundY; }

/** Tower: stacked boxes and planks, with a wrecker ball on the left.
 * Every layer sits GAP px above the one below it (never flush): boxes
 * spawned exactly flush have coincident corner points, and the solver's
 * first contact push fights the rigid-box constraints and launches /
 * topples the stack while it settles. A 3px drop is a ~1.6 px/step
 * impact — gentle — and the tower then rests on real contacts. */
export function buildTower(world, opts = {}) {
  clearWorld(world);
  const gy = groundY(world);
  const cx = world.width * 0.62;
  const parts = [];
  const GAP = 3;
  // Three storeys: two boxes, a plank, repeat — with a target box on top.
  let y = gy - GAP; // bottom of the ground-floor boxes; y is the top of the layer below
  for (let floor = 0; floor < 3; floor++) {
    const boxH = 52;
    const left = spawnBox(world, cx - 34, y - boxH / 2, 60, boxH);
    const right = spawnBox(world, cx + 34, y - boxH / 2, 60, boxH);
    parts.push(markHome(left), markHome(right));
    y -= boxH + GAP;
    const plank = spawnPlank(world, cx, y - 7, 190, 14);
    parts.push(markHome(plank));
    y -= 14 + GAP;
  }
  const crown = spawnBox(world, cx, y - 26, 52, 52, { color: '#e2574c', target: true });
  parts.push(markHome(crown));
  // The tower starts asleep (see physics.js): a resting stack cannot
  // settle in this solver without toppling, so it sleeps until the
  // wrecker — or anything else — actually hits it, then it wakes and
  // collapses for real.
  for (const b of parts) sleepBody(b);
  world.targetTotal = 1;
  // Hang the wrecker within genuine swing reach of the tower's lower-middle
  // floors so a swing brings the whole structure crashing down, while
  // keeping it well outside the 120px hit-detection radius at rest (145px).
  const wrecker = spawnWrecker(world, world.width * 0.48, 330, 250, 32);
  world.challenge = { type: 'tower', parts, group: parts, hitAt: null, stood: 0, done: false };
  if (opts.swing) swingWrecker(wrecker, opts.swing);
  world._wrecker = wrecker;
  return { parts, wrecker };
}

/**
 * Bridge: two cliffs with a gap, planks and ropes spanning it, and a ball
 * that rolls across from the left. The ball is given a push at load.
 */
export function buildBridge(world, opts = {}) {
  clearWorld(world);
  const gy = groundY(world);
  const gapL = world.width * 0.38, gapR = world.width * 0.62;
  // Cliffs: static boxes rising from the floor on either side of the gap.
  world.statics.push(
    { x: 0, y: gy - 90, w: gapL, h: 90, friction: 0.5, restitution: 0.1, kind: 'cliff' },
    { x: gapR, y: gy - 90, w: world.width - gapR, h: 90, friction: 0.5, restitution: 0.1, kind: 'cliff' },
  );
  const deckY = gy - 90;
  // Deck planks flush with the cliff tops, joined end-to-end and hung by
  // evenly spaced suspension cables from pins above.
  const n = 4;
  const span = gapR - gapL;
  const planks = [];
  for (let i = 0; i < n; i++) {
    const cx = gapL + (span * (i + 0.5)) / n;
    const pw = span / n - 2;
    const plank = spawnPlank(world, cx, deckY + 6, pw, 12);
    markHome(plank);
    planks.push(plank);
    if (i > 0) {
      const prev = planks[i - 1];
      world.constraints.push(
        makeConstraint(prev.points[1], plank.points[0], { type: 'rigid', stiff: 1 }),
        makeConstraint(prev.points[2], plank.points[3], { type: 'rigid', stiff: 1 }),
      );
    }
  }
  // Five suspension cables: one at each cliff abutment and one at each seam.
  // Cables run along the side of the bridge deck, so rolling balls pass freely.
  for (let i = 0; i <= n; i++) {
    const px = gapL + (span * i) / n;
    spawnPin(world, px, deckY - 155);
    const rope = spawnRope(world, px, deckY - 155, px, deckY - 6, 3);
    rope.noCollide = true;
    const ropeEnd = rope.points[rope.points.length - 1];
    if (i > 0) {
      world.constraints.push(makeConstraint(ropeEnd, planks[i - 1].points[1], { type: 'rope', stiff: 1 }));
    }
    if (i < n) {
      world.constraints.push(makeConstraint(ropeEnd, planks[i].points[0], { type: 'rope', stiff: 1 }));
    }
  }
  const ball = spawnBall(world, gapL - 90, deckY - 20, 17, { vx: opts.push ?? 260 });
  world.challenge = {
    type: 'bridge', ball, goalX: gapR + 30, startX: ball.points[0].x,
    startTime: world.time, done: false,
  };
  return { ball };
}

/** Catapult: a lever plank on a fulcrum pin, with a ball on the long end. */
export function buildCatapult(world) {
  clearWorld(world);
  const gy = groundY(world);
  const fx = world.width * 0.45;
  spawnPin(world, fx, gy - 46);
  // Tilted slightly down on the right so the ball rides the throwing end
  // and launches up-and-right toward the target stack when the weight drops.
  const lever = spawnPlank(world, fx + 34, gy - 58, 260, 14, 0.14);
  const ball = spawnBall(world, fx + 138, gy - 62, 16);
  // A heavy steel weight on the short end: drops (or grab + slam it) to fire.
  const weight = spawnBox(world, fx - 105, gy - 190, 54, 54, { color: '#5b6470', mass: 16 });
  markHome(weight);
  // Target stack to knock down on the right.
  const targets = [];
  for (let i = 0; i < 3; i++) {
    const t = spawnBox(world, world.width * 0.72, gy - 26 - i * 52, 48, 48, {
      color: '#e2574c', target: true,
    });
    targets.push(markHome(t));
  }
  for (const t of targets) sleepBody(t);
  world.targetTotal = 3;
  world.challenge = { type: 'targets', group: targets };
  return { lever, ball, weight, targets };
}

/** Domino run: a row of standing planks, with a ball to tip the first. */
export function buildDomino(world) {
  clearWorld(world);
  const gy = groundY(world);
  const startX = world.width * 0.18;
  const spacing = 62;
  const dominos = [];
  for (let i = 0; i < 12; i++) {
    const x = startX + i * spacing;
    const d = spawnBox(world, x, gy - 42, 12, 84, { color: i % 2 ? '#d9a860' : '#e2574c' });
    dominos.push(markHome(d));
  }
  const ball = spawnBall(world, startX - 110, gy - 18, 17, { vx: 320 });
  // A little block at the end for the last domino to fall onto.
  spawnBox(world, startX + 12 * spacing + 40, gy - 20, 90, 40, { color: '#8a94a6' });
  return { dominos, ball };
}

/** Car: a chassis box on two motor wheels, plus a launch ramp and landing targets. */
export function buildCar(world, opts = {}) {
  clearWorld(world);
  const gy = groundY(world);
  const cx = world.width * 0.2;
  const chassis = spawnBox(world, cx, gy - 62, 150, 34, { color: '#4a7fb5', mass: 5.2 });
  chassis.isCarChassis = true;
  const wheelL = spawnMotorWheel(world, cx - 52, gy - 24, 24, { power: 4400 });
  const wheelR = spawnMotorWheel(world, cx + 52, gy - 24, 24, { power: 4400 });
  // Axle links: each wheel is triangulated to TWO chassis corners at
  // full stiffness so the suspension stays solid during high-speed jumps.
  const struts = [
    makeConstraint(chassis.points[3], wheelL.points[0], { type: 'rigid', stiff: 1 }),
    makeConstraint(chassis.points[0], wheelL.points[0], { type: 'rigid', stiff: 1 }),
    makeConstraint(chassis.points[2], wheelR.points[0], { type: 'rigid', stiff: 1 }),
    makeConstraint(chassis.points[1], wheelR.points[0], { type: 'rigid', stiff: 1 }),
  ];
  for (const s of struts) { s.isStrut = true; world.constraints.push(s); }
  // A 6-step launch ramp in the middle of the yard so the car builds speed,
  // climbs cleanly, and launches high into mid-flight off the lip.
  const rampX = world.width * 0.45;
  const steps = [];
  for (let i = 0; i < 6; i++) {
    const h = 15 * (i + 1);
    const step = {
      x: rampX + i * 38, y: gy - h, w: 38, h,
      friction: 0.25, restitution: 0.08, kind: 'ramp',
    };
    world.statics.push(step);
    steps.push(step);
  }
  // Landing target boxes past the ramp to smash through on touchdown.
  const targets = [];
  const tx = world.width * 0.87;
  for (let i = 0; i < 2; i++) {
    const t = spawnBox(world, tx, gy - 24 - i * 48, 46, 46, { color: '#e2574c', target: true });
    targets.push(markHome(t));
  }
  for (const t of targets) sleepBody(t);
  world.targetTotal = targets.length;
  world.challenge = {
    type: 'jump', chassis, rampEndX: rampX + 6 * 38, goalX: tx - 60,
    group: targets, launched: false, peakHeight: 0, done: false,
  };
  const ramp = steps[steps.length - 1];
  if (opts.drive) world.drive = opts.drive;
  return { chassis, wheelL, wheelR, ramp, targets };
}

/** The starter scene: a small tower plus a few loose parts to play with. */
export function buildStarter(world) {
  clearWorld(world);
  const gy = groundY(world);
  const cx = world.width * 0.55;
  const towerParts = [
    spawnBox(world, cx - 30, gy - 26, 56, 52),
    spawnBox(world, cx + 30, gy - 26, 56, 52),
    spawnPlank(world, cx, gy - 59, 170, 14),
    spawnBox(world, cx, gy - 92, 52, 52, { color: '#e2574c', target: true }),
  ];
  for (const b of towerParts) sleepBody(b);
  world.targetTotal = 1;
  spawnBall(world, world.width * 0.2, gy - 60, 20);
  spawnWheel(world, world.width * 0.82, gy - 22, 22);
  spawnSpring(world, world.width * 0.85, gy - 160);
  world.challenge = { type: 'targets', group: towerParts };
  return {};
}

export const SCENES = [
  { id: 'starter', name: 'Starter yard', build: buildStarter, hint: 'A small tower and loose parts — knock it over!' },
  { id: 'tower', name: 'Tower + wrecker', build: buildTower, hint: 'Swing the wrecker (grab it!) into the tower.' },
  { id: 'bridge', name: 'Bridge challenge', build: buildBridge, hint: 'Get the ball across the gap. Planks + ropes hold it.' },
  { id: 'catapult', name: 'Catapult', build: buildCatapult, hint: 'Drop the weight on the lever to launch the ball.' },
  { id: 'domino', name: 'Domino run', build: buildDomino, hint: 'The ball tips the first domino — watch them fall.' },
  { id: 'car', name: 'Car + ramp', build: buildCar, hint: 'Drive with A / D or arrow keys. Launch off the ramp!' },
];
