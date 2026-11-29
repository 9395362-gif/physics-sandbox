// parts.js — factories for every spawnable part in Tumbleworks.
// Each factory builds a body ({id, kind, label, points, constraints, ...})
// out of verlet points and distance constraints and registers it with the
// world. Bodies are plain data; physics.js does the moving.

import { makePoint, makeConstraint, sleepBody } from './physics.js';

let nextId = 1;

function register(world, body) {
  body.id = nextId++;
  for (const p of body.points) {
    p._body = body.id;
    world.points.push(p);
  }
  for (const c of body.constraints) world.constraints.push(c);
  world.bodies.push(body);
  return body;
}

/** The four corners of a rectangle, as verlet points.
 * `opts.mass` is the body's total mass, split evenly across the four corners. */
function rectPoints(cx, cy, w, h, opts = {}) {
  const hw = w / 2, hh = h / 2;
  const totalMass = opts.mass ?? (w * h) / 900;
  const cornerMass = totalMass / 4;
  const pts = [
    makePoint(cx - hw, cy - hh, { mass: cornerMass, r: opts.pr ?? 4 }),
    makePoint(cx + hw, cy - hh, { mass: cornerMass, r: opts.pr ?? 4 }),
    makePoint(cx + hw, cy + hh, { mass: cornerMass, r: opts.pr ?? 4 }),
    makePoint(cx - hw, cy + hh, { mass: cornerMass, r: opts.pr ?? 4 }),
  ];
  return pts;
}

/** Edge + diagonal constraints that keep a rectangle rigid. */
function rectConstraints(pts, opts = {}) {
  const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
  return edges.map(([a, b]) =>
    makeConstraint(pts[a], pts[b], { stiff: opts.stiff ?? 1, breakable: opts.breakable ?? false }));
}

/** A wooden box. */
export function spawnBox(world, x, y, w = 56, h = 56, opts = {}) {
  const pts = rectPoints(x, y, w, h, { mass: opts.mass ?? (w * h) / 700 });
  const body = {
    kind: 'box', label: 'Box', w, h,
    points: pts, constraints: rectConstraints(pts),
    color: opts.color || '#c98f4e', target: !!opts.target,
  };
  return register(world, body);
}

/** A long thin plank — the bridge and tower staple. */
export function spawnPlank(world, x, y, w = 120, h = 14, angle = 0, opts = {}) {
  const pts = rectPoints(x, y, w, h, { mass: (w * h) / 900, pr: 3 });
  if (angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const p of pts) {
      const dx = p.x - x, dy = p.y - y;
      p.x = x + dx * c - dy * s; p.y = y + dx * s + dy * c;
      p.px = p.x; p.py = p.y;
    }
  }
  const body = {
    kind: 'plank', label: 'Plank', w, h, angle,
    points: pts, constraints: rectConstraints(pts, { breakable: true }),
    color: opts.color || '#d9a860',
  };
  return register(world, body);
}

/** A bouncy ball. */
export function spawnBall(world, x, y, r = 18, opts = {}) {
  const p = makePoint(x, y, { mass: (r * r) / 300, r, vx: opts.vx || 0, vy: opts.vy || 0 });
  const body = {
    kind: 'ball', label: 'Ball', r,
    points: [p], constraints: [],
    color: opts.color || '#e2574c',
  };
  return register(world, body);
}

/** A free-rolling wheel (dark rubber tyre, metal hub). */
export function spawnWheel(world, x, y, r = 22, opts = {}) {
  const p = makePoint(x, y, { mass: (r * r) / 260, r });
  const body = {
    kind: 'wheel', label: 'Wheel', r, angle: 0,
    points: [p], constraints: [],
    color: opts.color || '#3a3f47',
  };
  return register(world, body);
}

/** A motor wheel: spins under its own power. drive -1/0/1 is set by input. */
export function spawnMotorWheel(world, x, y, r = 24, opts = {}) {
  const p = makePoint(x, y, { mass: (r * r) / 220, r });
  const body = {
    kind: 'motor', label: 'Motor wheel', r, angle: 0,
    points: [p], constraints: [],
    color: opts.color || '#4a7fb5',
  };
  register(world, body);
  const motor = { point: p, body, drive: 0, power: opts.power ?? 3000, angle: 0 };
  world.motors.push(motor);
  body.motor = motor;
  return body;
}

/** A static anchor bolt: a point that never moves, for ropes and springs. */
export function spawnPin(world, x, y) {
  const p = makePoint(x, y, { static: true, r: 7 });
  const body = {
    kind: 'pin', label: 'Pin', r: 7,
    points: [p], constraints: [],
    color: '#8a94a6',
  };
  return register(world, body);
}

/**
 * A rope (chain of points) hanging from (x1, y1) to (x2, y2). The first
 * point is pinned, so a rope spawned from the toolbar hangs in the air
 * until it is attached to something — grab its end and drag it.
 */
export function spawnRope(world, x1, y1, x2, y2, segments = 8) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = makePoint(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, {
      mass: 0.35, r: 3, static: i === 0,
    });
    pts.push(p);
  }
  const constraints = [];
  for (let i = 0; i < segments; i++) {
    constraints.push(makeConstraint(pts[i], pts[i + 1], { type: 'rope', stiff: 1 }));
  }
  const body = {
    kind: 'rope', label: 'Rope',
    points: pts, constraints,
    color: '#a9803e',
  };
  return register(world, body);
}

/**
 * A spring between two small anchor balls. Stretch it and it pulls back;
 * attach it between parts by dragging an end onto them (grab tool).
 */
export function spawnSpring(world, x, y, len = 90) {
  const a = makePoint(x - len / 2, y, { mass: 0.6, r: 6 });
  const b = makePoint(x + len / 2, y, { mass: 0.6, r: 6 });
  const c = makeConstraint(a, b, { type: 'spring', stiff: 0.55, rest: len });
  const body = {
    kind: 'spring', label: 'Spring',
    points: [a, b], constraints: [c],
    color: '#7fb069',
  };
  return register(world, body);
}

/**
 * A wrecker ball: a pinned anchor, a rope, and a heavy steel ball.
 * Swing it into a tower and watch the tower answer.
 */
export function spawnWrecker(world, x, y, ropeLen = 190, ballR = 30) {
  const rope = spawnRope(world, x, y, x, y + ropeLen, 9);
  const end = rope.points[rope.points.length - 1];
  const ball = makePoint(x, y + ropeLen + ballR * 0.4, { mass: 9, r: ballR });
  const link = makeConstraint(end, ball, { type: 'rope', stiff: 1 });
  world.constraints.push(link);
  const body = {
    kind: 'wrecker', label: 'Wrecker ball', r: ballR,
    points: [ball], constraints: [link],
    color: '#5b6470',
  };
  body.id = nextId++;
  ball._body = body.id;
  world.points.push(ball);
  world.bodies.push(body);
  // Keep a handle on the rope so the scene can swing the whole assembly.
  body.rope = rope;
  body.anchor = rope.points[0];
  rope.wrecker = body;
  // A hanging wrecker is a resting assembly: it sleeps until grabbed
  // (or staged), or its rope would bounce on its own weight forever.
  sleepBody(rope);
  sleepBody(body);
  return body;
}

/** Swing a wrecker: give every free point the same sideways velocity. */
export function swingWrecker(wrecker, vx) {
  for (const p of wrecker.rope.points) {
    if (p.invMass === 0) continue;
    p.px = p.x - vx * (1 / 60);
  }
  for (const p of wrecker.points) {
    p.px = p.x - vx * (1 / 60);
  }
}

/** Centre of a body, for HUD maths and challenge checks. */
export function bodyCenter(body) {
  let x = 0, y = 0;
  for (const p of body.points) { x += p.x; y += p.y; }
  return { x: x / body.points.length, y: y / body.points.length };
}

/** Remove a body (and its points, constraints and motor) from the world. */
export function removeBody(world, body) {
  world.bodies = world.bodies.filter((b) => b !== body);
  world.points = world.points.filter((p) => p._body !== body.id);
  const doomed = new Set(body.constraints);
  if (body.rope) for (const c of body.rope.constraints) doomed.add(c);
  world.constraints = world.constraints.filter((c) => !doomed.has(c));
  // Any constraint touching one of the body's points (e.g. a grab link or a
  // rope attached to it) goes too, so nothing dangles.
  const gone = new Set(body.points);
  world.constraints = world.constraints.filter((c) => !gone.has(c.a) && !gone.has(c.b));
  if (body.motor) world.motors = world.motors.filter((m) => m !== body.motor);
  if (body.rope) removeBody(world, body.rope);
}
