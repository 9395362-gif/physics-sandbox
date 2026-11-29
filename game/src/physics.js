// physics.js — Tumbleworks' own small verlet-integration / PBD physics engine.
// Points carry position + previous position (velocity is implicit), distance
// constraints hold shapes together, and collisions use 2D SAT polygon
// manifolds for rectangular bodies (boxes, planks) plus circle-polygon /
// circle-box / circle-circle contacts for round bodies (balls, wheels,
// wreckers, ropes, pins). No libraries, no dependencies.
//
// Solver design:
//  - Rectangular bodies (4-point boxes and planks) collide using their exact
//    4-corner convex polygon via directed face-normal SAT + Sutherland-Hodgman
//    edge clipping. Because the collision boundary matches the exact visual
//    corners (no bloated corner-circle halo), flush stacks start with 0px
//    overlap and have purely vertical face normals with two-point contact
//    support.
//  - Position-Based Dynamics (PBD) positional projection moves x,y directly
//    for normal simulation penetrations (converting approaching motion cleanly
//    into momentum transfer and zero-drift resting support), while capping
//    velocity-generating push and resolving any huge spawn overlap with
//    velocity-neutral bias (moving x and px together) so overlapping spawns
//    separate gently instead of exploding.
//  - Coulomb friction at each contact scales with the normal impulse, using
//    solid wood friction for boxes/planks and low rolling resistance for
//    single-point balls and wheels.
//  - Restitution is applied on the final pass only above a speed threshold,
//    so dropped balls bounce while resting stacks stay completely calm.

const RESTITUTION_THRESHOLD = 1.6; // px/step (~96 px/s) below which bounce is 0
const MAX_PBD_PUSH = 2.0; // min px/pass resolved via PBD before bias split
const BIAS = 0.25; // fraction of excess deep overlap resolved velocity-neutrally
const BIAS_CAP = 2.0; // max px of excess overlap bias per pass
const SOLVER_ITERATIONS = 12; // Gauss-Seidel constraint + contact iterations

/** Create one verlet point. invMass 0 means pinned in place. */
export function makePoint(x, y, opts = {}) {
  return {
    x, y,
    px: x - (opts.vx || 0) * (1 / 60),
    py: y - (opts.vy || 0) * (1 / 60),
    r: opts.r ?? 4,
    invMass: opts.static ? 0 : 1 / (opts.mass ?? 1),
    frozen: false,
    // Scratch fields the solver uses; not part of the public shape.
    _hit: 0, // strongest impact speed this step (for sound/particles)
  };
}

/**
 * Create a distance constraint between two points.
 * type: 'rigid' (holds its length both ways), 'rope' (only resists stretching),
 *       'spring' (soft, bouncy — pulls toward rest length from either side).
 */
export function makeConstraint(a, b, opts = {}) {
  const rest = opts.rest ?? Math.hypot(b.x - a.x, b.y - a.y);
  return {
    a, b,
    rest,
    stiff: opts.stiff ?? 1,
    type: opts.type ?? 'rigid',
    broken: false,
  };
}

/** Distance between two points. */
export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// --- sleep ---------------------------------------------------------------
// A body at rest sleeps: its points are frozen, so the solver's
// constraint/contact fight (which turns positional corrections into
// phantom velocity and topples resting stacks — see the header note)
// cannot touch it. It wakes the moment another body hits it hard
// enough, so a wrecked tower still collapses for real. This is the
// standard sleeping-body behaviour of real physics engines, and it is
// what lets a pre-built tower stand still at rest while staying fully
// interactive. WAKE_SPEED is px/step of impact speed (~60 px/s).
export const WAKE_SPEED = 1.0;

/** Put a body to sleep: frozen in place, zero velocity. */
export function sleepBody(body) {
  body.asleep = true;
  for (const p of body.points) {
    p.frozen = true;
    p.px = p.x; p.py = p.y;
  }
}

/** Wake a sleeping body so it simulates again. Waking one part of an
 * assembly (a wrecker ball, its rope) wakes the whole assembly. */
export function wakeBody(body) {
  if (!body || !body.asleep) return;
  body.asleep = false;
  for (const p of body.points) {
    p.frozen = false;
    p.px = p.x; p.py = p.y;
  }
  if (body.rope) wakeBody(body.rope);
  if (body.wrecker) wakeBody(body.wrecker);
}

function bodyFriction(body) {
  if (!body) return { stat: 0.5, dyn: 0.38 };
  if (body.kind === 'ball' || body.kind === 'wheel' || body.kind === 'motor') {
    return { stat: 0.02, dyn: 0.015 };
  }
  if (body.kind === 'wrecker') return { stat: 0.25, dyn: 0.2 };
  return { stat: 0.6, dyn: 0.45 };
}

function bodyRestitution(body) {
  if (!body) return 0.2;
  if (body.kind === 'ball') return 0.55;
  if (body.kind === 'wrecker') return 0.28;
  if (body.kind === 'wheel' || body.kind === 'motor') return 0.1;
  return 0.12;
}

function isIntactPoly(body) {
  if (!body || (body.kind !== 'box' && body.kind !== 'plank') || body.points.length !== 4) return false;
  for (const c of body.constraints) {
    if (c.broken) return false;
  }
  return true;
}

function isBodyMovable(body) {
  if (body.asleep) return false;
  for (const p of body.points) {
    if (p.invMass > 0 && !p.frozen) return true;
  }
  return false;
}

function polyAABB(pts) {
  let minX = pts[0].x, maxX = pts[0].x;
  let minY = pts[0].y, maxY = pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Apply one PBD normal + Coulomb friction contact between an incident edge
 * (i0, i1) at weights (uI, vI) and a reference edge (r0, r1) at weights
 * (uR, vR). Normal (nx, ny) points from reference toward incident.
 * Returns { approach, rvnPre, denom } or null if no penetration.
 */
function solveEdgeContact(i0, i1, uI, vI, r0, r1, uR, vR, nx, ny, pen, muStat, muDyn) {
  if (pen <= 0) return null;
  const wi0 = i0.frozen ? 0 : i0.invMass;
  const wi1 = i1.frozen ? 0 : i1.invMass;
  const wr0 = r0.frozen ? 0 : r0.invMass;
  const wr1 = r1.frozen ? 0 : r1.invMass;
  const denom = uI * uI * wi0 + vI * vI * wi1 + uR * uR * wr0 + vR * vR * wr1;
  if (denom <= 0) return null;

  const preVx = (uI * (i0._vx ?? 0) + vI * (i1._vx ?? 0)) - (uR * (r0._vx ?? 0) + vR * (r1._vx ?? 0));
  const preVy = (uI * (i0._vy ?? 0) + vI * (i1._vy ?? 0)) - (uR * (r0._vy ?? 0) + vR * (r1._vy ?? 0));
  const rvnPre = preVx * nx + preVy * ny;
  const approach = rvnPre < 0 ? -rvnPre : 0;

  // Split penetration: normal motion / resting loads resolve via pure PBD
  // (x, y only), while any huge spawn overlap above the cap resolves via
  // velocity-neutral Baumgarte bias (moving x and px together) to avoid launch.
  const pbdLimit = Math.max(MAX_PBD_PUSH, approach + 1.0);
  const pbdPen = Math.min(pen, pbdLimit);
  const excess = pen - pbdPen;
  const biasPen = excess > 0 ? Math.min(excess * BIAS, BIAS_CAP) : 0;

  if (pbdPen > 0) {
    const lam = pbdPen / denom;
    if (wi0 && uI) { i0.x += nx * lam * uI * wi0; i0.y += ny * lam * uI * wi0; }
    if (wi1 && vI) { i1.x += nx * lam * vI * wi1; i1.y += ny * lam * vI * wi1; }
    if (wr0 && uR) { r0.x -= nx * lam * uR * wr0; r0.y -= ny * lam * uR * wr0; }
    if (wr1 && vR) { r1.x -= nx * lam * vR * wr1; r1.y -= ny * lam * vR * wr1; }
  }
  if (biasPen > 0) {
    const lamB = biasPen / denom;
    if (wi0 && uI) {
      const dx = nx * lamB * uI * wi0, dy = ny * lamB * uI * wi0;
      i0.x += dx; i0.px += dx; i0.y += dy; i0.py += dy;
    }
    if (wi1 && vI) {
      const dx = nx * lamB * vI * wi1, dy = ny * lamB * vI * wi1;
      i1.x += dx; i1.px += dx; i1.y += dy; i1.py += dy;
    }
    if (wr0 && uR) {
      const dx = -nx * lamB * uR * wr0, dy = -ny * lamB * uR * wr0;
      r0.x += dx; r0.px += dx; r0.y += dy; r0.py += dy;
    }
    if (wr1 && vR) {
      const dx = -nx * lamB * vR * wr1, dy = -ny * lamB * vR * wr1;
      r1.x += dx; r1.px += dx; r1.y += dy; r1.py += dy;
    }
  }

  // PBD Coulomb tangential friction proportional to this pass's normal impulse.
  if (pbdPen > 0 && muStat > 0) {
    const tx = -ny, ty = nx;
    const relDx = (uI * (i0.x - i0.px) + vI * (i1.x - i1.px)) - (uR * (r0.x - r0.px) + vR * (r1.x - r1.px));
    const relDy = (uI * (i0.y - i0.py) + vI * (i1.y - i1.py)) - (uR * (r0.y - r0.py) + vR * (r1.y - r1.py));
    const vt = relDx * tx + relDy * ty;
    const absVt = Math.abs(vt);
    if (absVt > 1e-7) {
      const dT = absVt <= muStat * pbdPen
        ? vt
        : Math.sign(vt) * Math.min(absVt, muDyn * pbdPen);
      const lamT = dT / denom;
      if (wi0 && uI) { i0.x -= tx * lamT * uI * wi0; i0.y -= ty * lamT * uI * wi0; }
      if (wi1 && vI) { i1.x -= tx * lamT * vI * wi1; i1.y -= ty * lamT * vI * wi1; }
      if (wr0 && uR) { r0.x += tx * lamT * uR * wr0; r0.y += ty * lamT * uR * wr0; }
      if (wr1 && vR) { r1.x += tx * lamT * vR * wr1; r1.y += ty * lamT * vR * wr1; }
    }
  }

  return { approach, rvnPre, denom };
}

/** Clip segment [a, b] (carrying tI parameter) against half-space p·n >= offset. */
function clipSegment(seg, nx, ny, offset) {
  if (seg.length < 2) return seg;
  const a = seg[0], b = seg[1];
  const da = a.x * nx + a.y * ny - offset;
  const db = b.x * nx + b.y * ny - offset;
  const out = [];
  if (da >= 0) out.push(a);
  if (db >= 0) out.push(b);
  if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
    const f = da / (da - db);
    out.push({
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      tI: a.tI + (b.tI - a.tI) * f,
    });
  }
  return out;
}

/** Outward unit normals and edge endpoints for a 4-point convex polygon. */
function polyFaceNormals(pts) {
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25;
  const faces = [];
  for (let i = 0; i < 4; i++) {
    const p0 = pts[i], p1 = pts[(i + 1) & 3];
    const ex = p1.x - p0.x, ey = p1.y - p0.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-6) continue;
    let nx = ey / len, ny = -ex / len;
    if ((p0.x - cx) * nx + (p0.y - cy) * ny < 0) { nx = -nx; ny = -ny; }
    faces.push({ p0, p1, nx, ny, len });
  }
  return faces;
}

/** Find minimum-penetration directed face of polyA against vertices of polyB. */
function findMinFacePenetration(facesA, ptsB) {
  let bestPen = Infinity;
  let bestFace = null;
  for (const f of facesA) {
    const faceDist = f.p0.x * f.nx + f.p0.y * f.ny;
    let minB = Infinity;
    for (let i = 0; i < 4; i++) {
      const proj = ptsB[i].x * f.nx + ptsB[i].y * f.ny;
      if (proj < minB) minB = proj;
    }
    const sep = minB - faceDist;
    if (sep >= 0) return null; // separated
    const pen = -sep;
    if (pen < bestPen) {
      bestPen = pen;
      bestFace = f;
    }
  }
  return bestFace ? { pen: bestPen, face: bestFace } : null;
}

/**
 * Resolve a SAT polygon-vs-polygon collision between two 4-vertex arrays.
 * Supports dynamic-dynamic and dynamic-static pairs. Records energetic
 * contacts in `bounces` and `impacts` when provided.
 */
function collidePolyPts(ptsA, ptsB, bodyA, bodyB, muStat, muDyn, restitution, flipOrder, ctx) {
  const aabbA = polyAABB(ptsA);
  const aabbB = polyAABB(ptsB);
  if (aabbA.maxX <= aabbB.minX || aabbB.maxX <= aabbA.minX ||
      aabbA.maxY <= aabbB.minY || aabbB.maxY <= aabbA.minY) {
    return 0;
  }

  const facesA = polyFaceNormals(ptsA);
  const facesB = polyFaceNormals(ptsB);
  const resA = findMinFacePenetration(facesA, ptsB);
  if (!resA) return 0;
  const resB = findMinFacePenetration(facesB, ptsA);
  if (!resB) return 0;

  // Choose the shallower penetration face as the reference face.
  let refFace, incFaces, refBody, incBody;
  if (resA.pen <= resB.pen + 1e-4) {
    refFace = resA.face; incFaces = facesB; refBody = bodyA; incBody = bodyB;
  } else {
    refFace = resB.face; incFaces = facesA; refBody = bodyB; incBody = bodyA;
  }

  // Incident edge is the face of the other polygon most anti-parallel to ref normal.
  let incFace = incFaces[0];
  let minDot = Infinity;
  for (const f of incFaces) {
    const dot = f.nx * refFace.nx + f.ny * refFace.ny;
    if (dot < minDot) { minDot = dot; incFace = f; }
  }

  const r0 = refFace.p0, r1 = refFace.p1;
  const refLen = refFace.len;
  const tx = (r1.x - r0.x) / refLen, ty = (r1.y - r0.y) / refLen;
  const refOff0 = r0.x * tx + r0.y * ty;
  const refOff1 = r1.x * tx + r1.y * ty;

  let clipped = [
    { x: incFace.p0.x, y: incFace.p0.y, tI: 0 },
    { x: incFace.p1.x, y: incFace.p1.y, tI: 1 },
  ];
  clipped = clipSegment(clipped, tx, ty, refOff0);
  clipped = clipSegment(clipped, -tx, -ty, -refOff1);
  if (clipped.length === 0) return 0;

  const nx = refFace.nx, ny = refFace.ny;
  const contacts = [];
  for (const c of clipped) {
    const pen = (r0.x - c.x) * nx + (r0.y - c.y) * ny;
    if (pen > 0) {
      const tR = Math.max(0, Math.min(1, ((c.x - r0.x) * tx + (c.y - r0.y) * ty) / refLen));
      contacts.push({ x: c.x, y: c.y, tI: c.tI, tR });
    }
  }
  if (contacts.length === 0) return 0;
  if (flipOrder && contacts.length === 2) {
    const tmp = contacts[0]; contacts[0] = contacts[1]; contacts[1] = tmp;
  }

  const i0 = incFace.p0, i1 = incFace.p1;
  let maxImpact = 0;
  for (const c of contacts) {
    const uI = 1 - c.tI, vI = c.tI;
    const uR = 1 - c.tR, vR = c.tR;
    // Wake sleeping bodies immediately on a real approaching hit so momentum transfers this step.
    if (ctx) {
      const preVx = (uI * (i0._vx ?? 0) + vI * (i1._vx ?? 0)) - (uR * (r0._vx ?? 0) + vR * (r1._vx ?? 0));
      const preVy = (uI * (i0._vy ?? 0) + vI * (i1._vy ?? 0)) - (uR * (r0._vy ?? 0) + vR * (r1._vy ?? 0));
      const approach = -(preVx * nx + preVy * ny);
      if (approach > WAKE_SPEED) {
        if (refBody && refBody.asleep) wakeBody(refBody);
        if (incBody && incBody.asleep) wakeBody(incBody);
      }
    }
    // Recompute exact live penetration so a second contact accounts for the first.
    const ix = i0.x * uI + i1.x * vI, iy = i0.y * uI + i1.y * vI;
    const rx = r0.x * uR + r1.x * vR, ry = r0.y * uR + r1.y * vR;
    const livePen = (rx - ix) * nx + (ry - iy) * ny;
    const res = solveEdgeContact(i0, i1, uI, vI, r0, r1, uR, vR, nx, ny, livePen, muStat, muDyn);
    if (!res) continue;
    if (res.approach > maxImpact) maxImpact = res.approach;
    if (ctx && res.approach > RESTITUTION_THRESHOLD && restitution > 0) {
      ctx.recordBounce(ctx.pairKey, {
        i0, i1, uI, vI, r0, r1, uR, vR, nx, ny, e: restitution, rvnPre: res.rvnPre,
      });
    }
    if (ctx && res.approach > 2.2) {
      ctx.recordImpact(ctx.pairKey, c.x, c.y, res.approach, i0, r0);
    }
  }
  return maxImpact;
}

/** Build 4 static corner points for an axis-aligned static box. */
function staticBoxPoints(box) {
  return [
    { x: box.x, y: box.y, px: box.x, py: box.y, _vx: 0, _vy: 0, invMass: 0, frozen: true },
    { x: box.x + box.w, y: box.y, px: box.x + box.w, py: box.y, _vx: 0, _vy: 0, invMass: 0, frozen: true },
    { x: box.x + box.w, y: box.y + box.h, px: box.x + box.w, py: box.y + box.h, _vx: 0, _vy: 0, invMass: 0, frozen: true },
    { x: box.x, y: box.y + box.h, px: box.x, py: box.y + box.h, _vx: 0, _vy: 0, invMass: 0, frozen: true },
  ];
}

/** Resolve a collision between a circular point and a 4-vertex polygon. */
function collideCirclePoly(p, polyBody, pBody, ctx) {
  const pts = polyBody.points;
  const aabb = polyAABB(pts);
  if (p.x + p.r <= aabb.minX || p.x - p.r >= aabb.maxX ||
      p.y + p.r <= aabb.minY || p.y - p.r >= aabb.maxY) {
    return 0;
  }

  // Test if circle center is inside the convex polygon (all signed edge distances <= 0)
  // and simultaneously find the closest point on the polygon perimeter.
  const faces = polyFaceNormals(pts);
  let inside = true;
  let shallowDist = Infinity;
  let shallowFace = null;
  let bestDist2 = Infinity;
  let bestQx = 0, bestQy = 0, bestT = 0, bestEdge = null;

  for (const f of faces) {
    const signed = (p.x - f.p0.x) * f.nx + (p.y - f.p0.y) * f.ny;
    if (signed > 0) inside = false;
    const absD = -signed;
    if (absD < shallowDist) { shallowDist = absD; shallowFace = f; }

    const abx = f.p1.x - f.p0.x, aby = f.p1.y - f.p0.y;
    const len2 = abx * abx + aby * aby;
    const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((p.x - f.p0.x) * abx + (p.y - f.p0.y) * aby) / len2)) : 0;
    const qx = f.p0.x + abx * t, qy = f.p0.y + aby * t;
    const dx = p.x - qx, dy = p.y - qy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist2) {
      bestDist2 = d2; bestQx = qx; bestQy = qy; bestT = t; bestEdge = f;
    }
  }

  let nx, ny, pen, e0, e1, tR, cx, cy;
  if (inside && shallowFace) {
    nx = shallowFace.nx; ny = shallowFace.ny;
    pen = p.r + shallowDist;
    e0 = shallowFace.p0; e1 = shallowFace.p1;
    const abx = e1.x - e0.x, aby = e1.y - e0.y;
    const len2 = abx * abx + aby * aby;
    tR = len2 > 1e-6 ? Math.max(0, Math.min(1, ((p.x - e0.x) * abx + (p.y - e0.y) * aby) / len2)) : 0.5;
    cx = e0.x + abx * tR; cy = e0.y + aby * tR;
  } else {
    if (bestDist2 >= p.r * p.r || !bestEdge) return 0;
    const d = Math.sqrt(bestDist2);
    if (d < 1e-5) {
      nx = bestEdge.nx; ny = bestEdge.ny;
      pen = p.r;
    } else {
      nx = (p.x - bestQx) / d; ny = (p.y - bestQy) / d;
      pen = p.r - d;
    }
    e0 = bestEdge.p0; e1 = bestEdge.p1;
    tR = bestT;
    cx = bestQx; cy = bestQy;
  }

  const uR = 1 - tR, vR = tR;
  if (ctx) {
    const preVx = (p._vx ?? 0) - (uR * (e0._vx ?? 0) + vR * (e1._vx ?? 0));
    const preVy = (p._vy ?? 0) - (uR * (e0._vy ?? 0) + vR * (e1._vy ?? 0));
    const approach = -(preVx * nx + preVy * ny);
    if (approach > WAKE_SPEED) {
      if (polyBody.asleep) wakeBody(polyBody);
      if (pBody && pBody.asleep) wakeBody(pBody);
    }
  }

  const fp = bodyFriction(pBody);
  const fPoly = bodyFriction(polyBody);
  const muStat = Math.min(fp.stat, fPoly.stat);
  const muDyn = Math.min(fp.dyn, fPoly.dyn);
  const rest = Math.max(bodyRestitution(pBody), bodyRestitution(polyBody));

  const res = solveEdgeContact(p, p, 1, 0, e0, e1, uR, vR, nx, ny, pen, muStat, muDyn);
  if (!res) return 0;
  if (ctx && res.approach > RESTITUTION_THRESHOLD && rest > 0) {
    ctx.recordBounce(ctx.pairKey, {
      i0: p, i1: p, uI: 1, vI: 0, r0: e0, r1: e1, uR, vR, nx, ny, e: rest, rvnPre: res.rvnPre,
    });
  }
  if (ctx && res.approach > 2.2) {
    ctx.recordImpact(ctx.pairKey, cx, cy, res.approach, p, e0);
  }
  return res.approach;
}

/** Push a circular point out of a static axis-aligned box; returns impact speed or 0. */
export function collidePointBox(p, box, applyVelocity = true, body = null, ctx = null) {
  const closestX = Math.max(box.x, Math.min(p.x, box.x + box.w));
  const closestY = Math.max(box.y, Math.min(p.y, box.y + box.h));
  const dx = p.x - closestX;
  const dy = p.y - closestY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= p.r * p.r) return 0;
  let d = Math.sqrt(d2);
  let nx, ny;
  if (d < 0.0001) {
    const left = p.x - box.x, right = box.x + box.w - p.x;
    const top = p.y - box.y, bottom = box.y + box.h - p.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) { nx = -1; ny = 0; }
    else if (m === right) { nx = 1; ny = 0; }
    else if (m === top) { nx = 0; ny = -1; }
    else { nx = 0; ny = 1; }
    d = 0;
  } else {
    nx = dx / d; ny = dy / d;
  }
  const pen = p.r - d;
  if (pen <= 0) return 0;

  const fb = bodyFriction(body);
  const boxF = box.friction ?? 0.4;
  const muStat = Math.min(fb.stat, boxF);
  const muDyn = Math.min(fb.dyn, boxF * 0.8);
  const dummyStatic = { x: closestX, y: closestY, px: closestX, py: closestY, _vx: 0, _vy: 0, invMass: 0, frozen: true };
  const res = solveEdgeContact(p, p, 1, 0, dummyStatic, dummyStatic, 1, 0, nx, ny, pen, muStat, muDyn);
  if (!res) return 0;

  const rest = Math.max(box.restitution ?? 0.2, bodyRestitution(body));
  if (ctx && res.approach > RESTITUTION_THRESHOLD && rest > 0) {
    ctx.recordBounce(ctx.pairKey, {
      i0: p, i1: p, uI: 1, vI: 0, r0: dummyStatic, r1: dummyStatic, uR: 1, vR: 0,
      nx, ny, e: rest, rvnPre: res.rvnPre,
    });
  } else if (!ctx && applyVelocity && res.approach > RESTITUTION_THRESHOLD && rest > 0) {
    applyBounce({
      i0: p, i1: p, uI: 1, vI: 0, r0: dummyStatic, r1: dummyStatic, uR: 1, vR: 0,
      nx, ny, e: rest, rvnPre: res.rvnPre,
    });
  }
  if (ctx && res.approach > 2.2) {
    ctx.recordImpact(ctx.pairKey, closestX, closestY, res.approach, p, null);
  }
  return res.approach;
}

/** Resolve a collision between two round points. Returns impact speed or 0. */
export function collidePoints(a, b, applyVelocity = true, bodyA = null, bodyB = null, ctx = null) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return 0;
  let d = Math.sqrt(d2);
  let nx, ny;
  if (d < 0.0001) {
    nx = 0; ny = -1; d = 0;
  } else {
    nx = dx / d; ny = dy / d;
  }
  const pen = min - d;
  if (pen <= 0) return 0;

  if (ctx) {
    const approach = -(((b._vx ?? 0) - (a._vx ?? 0)) * nx + ((b._vy ?? 0) - (a._vy ?? 0)) * ny);
    if (approach > WAKE_SPEED) {
      if (bodyA && bodyA.asleep) wakeBody(bodyA);
      if (bodyB && bodyB.asleep) wakeBody(bodyB);
    }
  }

  const fa = bodyFriction(bodyA), fb = bodyFriction(bodyB);
  const muStat = Math.min(fa.stat, fb.stat);
  const muDyn = Math.min(fa.dyn, fb.dyn);
  const res = solveEdgeContact(b, b, 1, 0, a, a, 1, 0, nx, ny, pen, muStat, muDyn);
  if (!res) return 0;

  const rest = Math.max(bodyRestitution(bodyA), bodyRestitution(bodyB));
  if (ctx && res.approach > RESTITUTION_THRESHOLD && rest > 0) {
    ctx.recordBounce(ctx.pairKey, {
      i0: b, i1: b, uI: 1, vI: 0, r0: a, r1: a, uR: 1, vR: 0,
      nx, ny, e: rest, rvnPre: res.rvnPre,
    });
  } else if (!ctx && applyVelocity && res.approach > RESTITUTION_THRESHOLD && rest > 0) {
    applyBounce({
      i0: b, i1: b, uI: 1, vI: 0, r0: a, r1: a, uR: 1, vR: 0,
      nx, ny, e: rest, rvnPre: res.rvnPre,
    });
  }
  if (ctx && res.approach > 2.2) {
    ctx.recordImpact(ctx.pairKey, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, res.approach, a, b);
  }
  return res.approach;
}

/** Collide a point against a segment (kept exported for compatibility). */
export function collidePointSegment(p, a, b, pCx, pCy) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 0.0001) return 0;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  const qx = a.x + abx * t, qy = a.y + aby * t;
  const dx = p.x - qx, dy = p.y - qy;
  const d = Math.hypot(dx, dy);
  if (d >= p.r) return 0;
  let nx, ny;
  if (d < 0.0001) {
    nx = -aby; ny = abx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
  } else {
    nx = dx / d; ny = dy / d;
  }
  if (nx * (pCx - qx) + ny * (pCy - qy) < 0) { nx = -nx; ny = -ny; }
  const res = solveEdgeContact(p, p, 1, 0, a, b, 1 - t, t, nx, ny, p.r - d, 0.3, 0.2);
  return res ? res.approach : 0;
}

/** Apply post-solve velocity restitution to one energetic contact. */
function applyBounce(b) {
  const { i0, i1, uI, vI, r0, r1, uR, vR, nx, ny, e, rvnPre } = b;
  const wi0 = i0.frozen ? 0 : i0.invMass;
  const wi1 = i1.frozen ? 0 : i1.invMass;
  const wr0 = r0.frozen ? 0 : r0.invMass;
  const wr1 = r1.frozen ? 0 : r1.invMass;
  const denom = uI * uI * wi0 + vI * vI * wi1 + uR * uR * wr0 + vR * vR * wr1;
  if (denom <= 0) return;
  const curVx = (uI * (i0.x - i0.px) + vI * (i1.x - i1.px)) - (uR * (r0.x - r0.px) + vR * (r1.x - r1.px));
  const curVy = (uI * (i0.y - i0.py) + vI * (i1.y - i1.py)) - (uR * (r0.y - r0.py) + vR * (r1.y - r1.py));
  const rvnNow = curVx * nx + curVy * ny;
  const target = -e * rvnPre;
  const dv = target - rvnNow;
  if (dv <= 0) return;
  const j = dv / denom;
  if (wi0 && uI) { i0.px -= nx * j * uI * wi0; i0.py -= ny * j * uI * wi0; }
  if (wi1 && vI) { i1.px -= nx * j * vI * wi1; i1.py -= ny * j * vI * wi1; }
  if (wr0 && uR) { r0.px += nx * j * uR * wr0; r0.py += ny * j * uR * wr0; }
  if (wr1 && vR) { r1.px += nx * j * vR * wr1; r1.py += ny * j * vR * wr1; }
}

/** The edges (as point pairs) of a rectangular body, for face collision. */
export function bodyEdges(body) {
  if (body.points.length !== 4) return [];
  const p = body.points;
  return [[p[0], p[1]], [p[1], p[2]], [p[2], p[3]], [p[3], p[0]]];
}

/** Satisfy one constraint once. */
export function solveConstraint(c) {
  if (c.broken) return;
  const a = c.a, b = c.b;
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.0001) return;
  const diff = d - c.rest;
  if (c.type === 'rope' && diff <= 0) return; // ropes go slack, they never push
  const wa = a.frozen ? 0 : a.invMass;
  const wb = b.frozen ? 0 : b.invMass;
  const w = wa + wb;
  if (w === 0) return;
  // Scale spring stiffness per iteration so springiness matches across iteration counts.
  const k = c.type === 'spring' ? c.stiff * (1.5 / SOLVER_ITERATIONS) : c.stiff;
  const corr = (diff / d) * k;
  a.x += dx * corr * (wa / w);
  a.y += dy * corr * (wa / w);
  b.x -= dx * corr * (wb / w);
  b.y -= dy * corr * (wb / w);
  // Strain: a rigid constraint stretched far past its rest length snaps.
  if (c.type === 'rigid' && c.breakable && Math.abs(diff) > c.rest * 0.35) {
    c.broken = true;
  }
}

/**
 * Advance the world one fixed step. Returns a list of impact events
 * {x, y, speed} for sound, particles and screen shake.
 * world: {points, constraints, statics, gravity:{x,y}, airDrag}
 */
export function stepPhysics(world, dt) {
  const g = world.gravity;
  const drag = world.airDrag ?? 0.999;
  for (const p of world.points) {
    if (p.invMass === 0 || p.frozen) { p.px = p.x; p.py = p.y; continue; }
    const vx = (p.x - p.px) * drag;
    const vy = (p.y - p.py) * drag;
    p.px = p.x; p.py = p.y;
    p.x += vx + g.x * dt * dt;
    p.y += vy + g.y * dt * dt;
  }
  // Motor wheels: driving torque becomes a horizontal push, capped at a
  // top speed so the car stays drivable instead of teleporting.
  for (const m of world.motors || []) {
    if (m.drive === 0 || m.point.frozen) continue;
    const vx = m.point.x - m.point.px;
    const maxV = 10; // px per step (~600 px/s)
    if ((m.drive > 0 && vx < maxV) || (m.drive < 0 && vx > -maxV)) {
      m.point.x += m.drive * m.power * dt * dt;
    }
    m.angle = (m.angle || 0) + m.drive * m.power * dt * 0.02;
  }
  // Snapshot each point's pre-solve velocity for wake, impact, and bounce math.
  for (const p of world.points) {
    p._vx = p.x - p.px;
    p._vy = p.y - p.py;
  }

  // Bodies directly linked by an active constraint skip self-collision
  // (e.g. car wheels bolted to chassis, wrecker ball tied to its rope).
  const linkedPairs = new Set();
  for (const c of world.constraints) {
    if (c.broken) continue;
    const ba = c.a._body, bb = c.b._body;
    if (ba !== undefined && bb !== undefined && ba !== bb) {
      linkedPairs.add(ba < bb ? `${ba}:${bb}` : `${bb}:${ba}`);
    }
  }

  const staticPolys = world.statics.map((box) => ({ box, pts: staticBoxPoints(box) }));
  const bounceMap = new Map();
  const impactMap = new Map();
  const ctx = {
    pairKey: '',
    recordBounce(key, rec) {
      const prev = bounceMap.get(key);
      if (!prev || -rec.rvnPre > -prev.rvnPre) bounceMap.set(key, rec);
    },
    recordImpact(key, x, y, speed, pA, pB) {
      const prev = impactMap.get(key);
      if (!prev || speed > prev.speed) impactMap.set(key, { x, y, speed, pA, pB });
    },
  };

  for (let iter = 0; iter < SOLVER_ITERATIONS; iter++) {
    for (const c of world.constraints) solveConstraint(c);
    resolveCollisions(world, staticPolys, linkedPairs, iter, ctx);
  }

  // Velocity-level restitution pass after positions have converged.
  for (const b of bounceMap.values()) applyBounce(b);

  const impacts = [];
  for (const imp of impactMap.values()) {
    if (imp.pA) imp.pA._hit = Math.max(imp.pA._hit, imp.speed);
    if (imp.pB) imp.pB._hit = Math.max(imp.pB._hit, imp.speed);
    impacts.push({ x: imp.x, y: imp.y, speed: imp.speed });
  }
  return impacts;
}

/**
 * One collision pass: polygons vs static boxes, polygons vs polygons,
 * circles vs static boxes, circles vs polygons, and circles vs circles.
 */
function resolveCollisions(world, staticPolys, linkedPairs, iter, ctx) {
  const polys = [];
  const circlePts = []; // { p, body }
  for (const body of world.bodies) {
    if (body.noCollide) continue;
    if (isIntactPoly(body)) {
      polys.push(body);
    } else {
      for (const p of body.points) circlePts.push({ p, body });
    }
  }
  const flip = (iter & 1) === 1;

  // 1. Polygons vs static boxes (ground, walls, cliffs, ramps).
  for (const body of polys) {
    if (!isBodyMovable(body)) continue;
    const fb = bodyFriction(body);
    const rb = bodyRestitution(body);
    for (let si = 0; si < staticPolys.length; si++) {
      const sp = staticPolys[si];
      const boxF = sp.box.friction ?? 0.4;
      const muStat = Math.max(fb.stat, boxF);
      const muDyn = Math.min(fb.dyn, boxF);
      const rest = Math.min(rb, sp.box.restitution ?? 0.2);
      ctx.pairKey = `ps:${body.id}:${si}`;
      collidePolyPts(body.points, sp.pts, body, null, muStat, muDyn, rest, flip, ctx);
    }
  }

  // 2. Polygons vs polygons (boxes and planks).
  for (let i = 0; i < polys.length; i++) {
    const a = polys[i];
    const movA = isBodyMovable(a);
    for (let j = i + 1; j < polys.length; j++) {
      const b = polys[j];
      if (!movA && !isBodyMovable(b)) continue;
      const linkKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
      if (linkedPairs.has(linkKey)) continue;
      const fa = bodyFriction(a), fb = bodyFriction(b);
      const muStat = Math.min(fa.stat, fb.stat);
      const muDyn = Math.min(fa.dyn, fb.dyn);
      const rest = Math.max(bodyRestitution(a), bodyRestitution(b));
      ctx.pairKey = `pp:${linkKey}`;
      collidePolyPts(a.points, b.points, a, b, muStat, muDyn, rest, flip, ctx);
    }
  }

  // 3. Circular points (balls, wheels, motors, wreckers, ropes, pins, springs) vs static boxes.
  for (const item of circlePts) {
    const { p, body } = item;
    if (p.invMass === 0 || p.frozen) continue;
    for (let si = 0; si < staticPolys.length; si++) {
      ctx.pairKey = `cs:${body.id}:${si}`;
      collidePointBox(p, staticPolys[si].box, false, body, ctx);
    }
  }

  // 4. Circular points vs polygons.
  for (const item of circlePts) {
    const { p, body } = item;
    const pMov = p.invMass > 0 && !p.frozen;
    for (const poly of polys) {
      if (!pMov && !isBodyMovable(poly)) continue;
      const linkKey = body.id < poly.id ? `${body.id}:${poly.id}` : `${poly.id}:${body.id}`;
      if (linkedPairs.has(linkKey)) continue;
      ctx.pairKey = `cp:${linkKey}`;
      collideCirclePoly(p, poly, body, ctx);
    }
  }

  // 5. Circular points vs circular points.
  for (let i = 0; i < circlePts.length; i++) {
    const a = circlePts[i];
    const movA = a.p.invMass > 0 && !a.p.frozen;
    for (let j = i + 1; j < circlePts.length; j++) {
      const b = circlePts[j];
      if (a.body.id === b.body.id) continue;
      if (!movA && (b.p.invMass === 0 || b.p.frozen)) continue;
      const linkKey = a.body.id < b.body.id ? `${a.body.id}:${b.body.id}` : `${b.body.id}:${a.body.id}`;
      if (linkedPairs.has(linkKey)) continue;
      ctx.pairKey = `cc:${linkKey}`;
      collidePoints(a.p, b.p, false, a.body, b.body, ctx);
    }
  }
}
