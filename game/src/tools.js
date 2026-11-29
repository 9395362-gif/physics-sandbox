// tools.js — the build/spawn toolbar tools and the grab/erase/freeze
// interactions. A tool is either a part to spawn on click, or a mode that
// changes what dragging on the canvas does.

import { makePoint, makeConstraint, wakeBody } from './physics.js';
import { spawnBox, spawnPlank, spawnBall, spawnWheel, spawnMotorWheel, spawnRope, spawnPin, spawnSpring, spawnWrecker, removeBody } from './parts.js';

/** The toolbar, in order. key: keyboard shortcut. spawn: part factory. */
export const TOOLS = [
  { id: 'grab', name: 'Grab', key: '1', hint: 'Drag parts, throw them' },
  { id: 'box', name: 'Box', key: '2', hint: 'Click to drop a wooden box', spawn: (w, x, y) => spawnBox(w, x, y) },
  { id: 'plank', name: 'Plank', key: '3', hint: 'Click to drop a plank', spawn: (w, x, y) => spawnPlank(w, x, y) },
  { id: 'ball', name: 'Ball', key: '4', hint: 'Click to drop a bouncy ball', spawn: (w, x, y) => spawnBall(w, x, y) },
  { id: 'wheel', name: 'Wheel', key: '5', hint: 'Click to drop a wheel', spawn: (w, x, y) => spawnWheel(w, x, y) },
  { id: 'motor', name: 'Motor wheel', key: '6', hint: 'Spins on its own — drive it with A / D', spawn: (w, x, y) => spawnMotorWheel(w, x, y) },
  { id: 'rope', name: 'Rope', key: '7', hint: 'Click to hang a rope from a pin', spawn: (w, x, y) => spawnRope(w, x, y, x, y + 110, 7) },
  { id: 'pin', name: 'Pin', key: '8', hint: 'Click to place a static anchor', spawn: (w, x, y) => spawnPin(w, x, y) },
  { id: 'spring', name: 'Spring', key: '9', hint: 'Click to drop a spring', spawn: (w, x, y) => spawnSpring(w, x, y) },
  { id: 'wrecker', name: 'Wrecker', key: '0', hint: 'Click to hang a wrecker ball', spawn: (w, x, y) => spawnWrecker(w, x, y) },
  { id: 'erase', name: 'Eraser', key: 'e', hint: 'Click a part to remove it' },
  { id: 'freeze', name: 'Freeze', key: 'f', hint: 'Click a part to freeze / unfreeze it' },
];

export function toolById(id) {
  return TOOLS.find((t) => t.id === id) || TOOLS[0];
}

export function toolByKey(key) {
  return TOOLS.find((t) => t.key === key);
}

/** Nearest point to (x, y) within maxDist, or null. */
export function nearestPoint(world, x, y, maxDist = 34) {
  let best = null, bestD = maxDist;
  for (const p of world.points) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** The body a point belongs to, or null (e.g. the mouse point). */
export function bodyOfPoint(world, point) {
  if (!point || point._body === undefined) return null;
  return world.bodies.find((b) => b.id === point._body) || null;
}

/**
 * Grab state: a mouse point (weightless, follows the cursor) joined to the
 * grabbed point by a spring constraint, so dragging feels elastic and
 * throwing works — fling the mouse and release.
 */
export function startGrab(world, point, x, y) {
  // Grabbing a sleeping body wakes it, or it would hang frozen on the
  // mouse spring.
  const body = bodyOfPoint(world, point);
  if (body) wakeBody(body);
  const mouse = makePoint(x, y, { static: true, r: 1 });
  mouse._body = undefined;
  world.points.push(mouse);
  const link = makeConstraint(mouse, point, { type: 'spring', stiff: 0.9, rest: 0 });
  world.constraints.push(link);
  return { mouse, link, point };
}

export function moveGrab(grab, x, y) {
  grab.mouse.x = x; grab.mouse.y = y;
  grab.mouse.px = x; grab.mouse.py = y;
}

export function endGrab(world, grab) {
  if (!grab) return;
  world.points = world.points.filter((p) => p !== grab.mouse);
  world.constraints = world.constraints.filter((c) => c !== grab.link);
}

/** Erase the body under (x, y), if any. Returns the body removed. */
export function eraseAt(world, x, y) {
  const p = nearestPoint(world, x, y, 40);
  const body = bodyOfPoint(world, p);
  if (body) removeBody(world, body);
  return body;
}

/** Freeze (or unfreeze) every point of the body under (x, y). */
export function freezeAt(world, x, y) {
  const p = nearestPoint(world, x, y, 40);
  const body = bodyOfPoint(world, p);
  if (!body) return null;
  const frozen = !body.points[0].frozen;
  for (const pt of body.points) pt.frozen = frozen;
  body.frozen = frozen;
  // Thawing a sleeping body wakes it; freezing one puts it to sleep.
  if (frozen) body.asleep = true;
  else wakeBody(body);
  return { body, frozen };
}

/** Spawn the current tool's part at (x, y), if the tool spawns one. */
export function spawnToolPart(world, tool, x, y) {
  if (!tool.spawn) return null;
  return tool.spawn(world, x, y);
}
