// world.js — the world: ground, gravity modes, particles, and the
// challenge logic (bridge crossing, tower stability, target knockdown).
// It owns the arrays physics.js steps and the result messages the HUD shows.

import { bodyCenter } from './parts.js';
import { wakeBody } from './physics.js';

export const GRAVITY_MODES = ['normal', 'low', 'zero', 'flipped'];
export const GRAVITY_VALUES = {
  normal: { x: 0, y: 1500 },
  low: { x: 0, y: 450 },
  zero: { x: 0, y: 0 },
  flipped: { x: 0, y: -1500 },
};
export const GRAVITY_LABELS = {
  normal: 'Normal',
  low: 'Low',
  zero: 'Zero-G',
  flipped: 'Flipped',
};

/** Build a fresh empty world for a canvas of the given size. */
export function createWorld(width, height) {
  const groundY = height - 70;
  const world = {
    width, height,
    groundY,
    points: [],
    constraints: [],
    bodies: [],
    motors: [],
    particles: [],
    rings: [], // expanding impact shockwave rings
    // Static boxes: the floor, side walls and any scene platforms.
    statics: [
      { x: -40, y: groundY, w: width + 80, h: 90, friction: 0.4, restitution: 0.2, kind: 'ground' },
      { x: -40, y: -200, w: 40, h: height + 270, friction: 0.2, restitution: 0.3, kind: 'wall' },
      { x: width, y: -200, w: 40, h: height + 270, friction: 0.2, restitution: 0.3, kind: 'wall' },
    ],
    gravityMode: 'normal',
    gravity: { ...GRAVITY_VALUES.normal },
    airDrag: 0.999,
    time: 0,
    paused: false,
    shake: 0,
    // Active challenge, or null. Set by scenes.js.
    challenge: null,
    // The message the status bar shows, e.g. "Bridge held! Ball crossed in 3.2s".
    result: '',
    resultAt: 0,
    drive: 0, // -1 / 0 / 1: motor-wheel throttle from the arrow keys
    knocked: 0, // targets knocked down so far
    targetTotal: 0,
  };
  return world;
}

/** Remove every body, particle, ring, scene platform and challenge, keeping ground and walls. */
export function clearWorld(world) {
  world.points = [];
  world.constraints = [];
  world.bodies = [];
  world.motors = [];
  world.particles = [];
  world.rings = [];
  world.statics = world.statics.filter((s) => s.kind === 'ground' || s.kind === 'wall');
  world.challenge = null;
  world.result = '';
  world.knocked = 0;
  world.targetTotal = 0;
  world.shake = 0;
  world.drive = 0;
}

/** Cycle gravity normal -> low -> zero -> flipped -> normal. */
export function cycleGravity(world) {
  const i = GRAVITY_MODES.indexOf(world.gravityMode);
  const next = GRAVITY_MODES[(i + 1) % GRAVITY_MODES.length];
  setGravity(world, next);
  return next;
}

export function setGravity(world, mode) {
  world.gravityMode = mode;
  world.gravity = { ...GRAVITY_VALUES[mode] };
  // A sleeping body must wake when gravity changes, or a tower would
  // hang frozen in mid-air under zero/flipped gravity.
  for (const b of world.bodies) wakeBody(b);
}

/** Spawn a burst of dust/debris particles at (x, y). */
export function spawnParticles(world, x, y, n, color, speed = 120) {
  const rand = world.rng || Math.random;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const v = (0.3 + rand() * 0.7) * speed;
    world.particles.push({
      x, y,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
      life: 0.45 + rand() * 0.4, age: 0,
      size: 2 + rand() * 4,
      color: color || '#cbb28a',
    });
  }
  if (world.particles.length > 400) {
    world.particles.splice(0, world.particles.length - 400);
  }
}

/** Spawn an expanding impact shockwave ring at (x, y). */
export function spawnImpactRing(world, x, y, strength = 1, color = '#fff3d1') {
  if (!world.rings) world.rings = [];
  world.rings.push({
    x, y,
    r: 6,
    maxR: 26 + Math.min(48, strength * 5),
    life: 0.28 + Math.min(0.18, strength * 0.015),
    age: 0,
    color,
  });
  if (world.rings.length > 32) world.rings.splice(0, world.rings.length - 32);
}

/** Advance particles and impact rings; call once per simulated step. */
export function updateParticles(world, dt) {
  for (const p of world.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 500 * dt;
    p.vx *= 0.98;
  }
  world.particles = world.particles.filter((p) => p.age < p.life);
  if (world.rings) {
    for (const r of world.rings) {
      r.age += dt;
      const t = Math.min(1, r.age / r.life);
      r.r = 6 + (r.maxR - 6) * (1 - (1 - t) * (1 - t));
    }
    world.rings = world.rings.filter((r) => r.age < r.life);
  }
}

/** Show a result message in the HUD (and keep it until replaced). */
export function setResult(world, text) {
  world.result = text;
  world.resultAt = world.time;
}

/**
 * Per-frame challenge checks. Scenes set world.challenge to one of:
 *  {type:'bridge', ball, goalX, startTime}
 *  {type:'tower', parts, hitAt, stoodUntil}
 *  {type:'targets'} (knockdown counting runs on every body with target:true)
 */
export function updateChallenge(world, dt) {
  const ch = world.challenge;
  if (!ch) return;

  // A hit on one part of a structure wakes the whole structure: the
  // solver only wakes the body actually touched, and the parts below
  // it would otherwise stay frozen and act as a static scaffold
  // holding the hit parts up, so a struck tower would never fall.
  if (ch.group && ch.group.some((b) => !b.asleep)) {
    for (const b of ch.group) wakeBody(b);
  }

  if (ch.type === 'bridge' && !ch.done) {
    const c = bodyCenter(ch.ball);
    if (c.x >= ch.goalX && c.y < world.groundY - 10) {
      ch.done = true;
      const t = (world.time - ch.startTime).toFixed(1);
      setResult(world, `Bridge held! Ball crossed in ${t}s`);
    } else if (c.y > world.groundY + 30 || c.x < ch.startX - 200) {
      ch.done = true;
      setResult(world, 'Bridge failed — the ball fell. Rebuild and try again!');
    }
  }

  if (ch.type === 'jump' && ch.chassis) {
    const c = bodyCenter(ch.chassis);
    const height = Math.max(0, world.groundY - 62 - c.y);
    if (height > ch.peakHeight) ch.peakHeight = height;
    if (!ch.launched && c.x > ch.rampEndX - 20 && height > 65) {
      ch.launched = true;
      setResult(world, `Ramp launch! ${Math.round(height)}px airborne!`);
    }
  }

  if (ch.type === 'tower') {
    if (ch.hitAt === null) {
      // A "hit" is ONLY a wrecker-ball impact: the ball must actually
      // come within contact range of a tower part. The old check — any
      // part drifting >26px from home — fired on a self-collapse, so a
      // tower toppling at rest reported "Tower stood … after the hit!"
      // with no hit at all. Wrecker at rest hangs ~600px away, so this
      // cannot false-fire; a swung ball passes well inside 120px.
      const w = world._wrecker;
      if (w) {
        const wc = bodyCenter(w);
        for (const b of ch.parts) {
          const c = bodyCenter(b);
          if (Math.hypot(c.x - wc.x, c.y - wc.y) < 120) {
            ch.hitAt = world.time;
            break;
          }
        }
      }
    } else if (!ch.done) {
      // Time since impact; the tower "stands" until its first part
      // touches the ground outside its home footprint.
      const stood = world.time - ch.hitAt;
      ch.stood = stood;
      for (const b of ch.parts) {
        const c = bodyCenter(b);
        if (c.y > world.groundY - 12) {
          ch.done = true;
          setResult(world, `Tower stood ${stood.toFixed(1)}s after the hit!`);
          break;
        }
      }
    }
  }

  // Knockdown counting, for any challenge or free play with targets.
  if (world.targetTotal > 0) {
    let knocked = 0;
    for (const b of world.bodies) {
      if (!b.target) continue;
      const c = bodyCenter(b);
      if (Math.abs(c.x - b._homeX) > 40 || Math.abs(c.y - b._homeY) > 40) knocked++;
    }
    if (knocked !== world.knocked) {
      world.knocked = knocked;
      // Tower targets only count as "down" after a wrecker hit: without
      // the gate a self-collapse announced "All 1 targets down!" with
      // zero wrecker contact. Other scenes keep the old behaviour.
      const towerNoHit = ch && ch.type === 'tower' && ch.hitAt === null;
      if (knocked >= world.targetTotal && !towerNoHit) {
        setResult(world, `All ${world.targetTotal} targets down! Nice wrecking.`);
      }
    }
  }
}

/** Mark a body's home position (used by tower/target checks). */
export function markHome(body) {
  const c = bodyCenter(body);
  body._homeX = c.x;
  body._homeY = c.y;
  return body;
}
