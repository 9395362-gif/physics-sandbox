// render.js — everything drawn on the canvas: the warm workshop backdrop
// (sky gradient, rafters, wooden ground, grid), goal markers, motion trails,
// materials (wood grain & corner nails, shaded metal, rubber tyres),
// suspension struts, ropes, springs, particles, shockwave rings, placement
// ghost previews, grab line, and title/result overlays.

/** Draw the whole frame. view: {shakeX, shakeY, title, result, grabLine, hover}. */
export function render(world, ctx, view = {}) {
  const w = world.width, h = world.height;
  ctx.save();
  if (view.shakeX || view.shakeY) ctx.translate(view.shakeX || 0, view.shakeY || 0);

  drawSky(ctx, w, h);
  drawGround(ctx, world, w, h);
  drawStatics(ctx, world);
  drawGoalMarker(ctx, world);
  drawMotionTrails(ctx, world);
  drawStruts(ctx, world);
  drawBodies(ctx, world);
  drawImpactRings(ctx, world);
  drawParticles(ctx, world);
  if (view.hover) drawPlacementPreview(ctx, view.hover);
  if (view.grabLine) drawGrabLine(ctx, view.grabLine);
  if (view.title) drawTitle(ctx, w, h, view.title);
  if (view.result) drawResultBanner(ctx, w, view.result);
  ctx.restore();
}

function drawSky(ctx, w, h) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#f8ebd0');
  sky.addColorStop(0.55, '#f2d9a4');
  sky.addColorStop(1, '#e6c486');
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, w + 40, h + 40);
  // Soft workshop sun glow in the top-right corner.
  const sun = ctx.createRadialGradient(w - 140, 95, 10, w - 140, 95, 160);
  sun.addColorStop(0, 'rgba(255, 248, 215, 0.92)');
  sun.addColorStop(1, 'rgba(255, 244, 200, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(w - 310, -60, 320, 320);
  // Subtle workshop ceiling beam along the top.
  ctx.fillStyle = '#8f653b';
  ctx.fillRect(-20, 0, w + 40, 14);
  ctx.fillStyle = '#6f4c29';
  ctx.fillRect(-20, 14, w + 40, 3);
  // Faint drafting grid on the workshop wall.
  ctx.strokeStyle = 'rgba(120, 84, 40, 0.085)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 40; x < w; x += 40) { ctx.moveTo(x, 17); ctx.lineTo(x, h); }
  for (let y = 40; y < h; y += 40) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}

function drawGround(ctx, world, w, h) {
  const gy = world.groundY;
  // Wooden workbench floor: planks with grain lines and top trim.
  const floorGrad = ctx.createLinearGradient(0, gy, 0, h);
  floorGrad.addColorStop(0, '#b08254');
  floorGrad.addColorStop(1, '#93673c');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(-20, gy, w + 40, h - gy + 20);
  ctx.fillStyle = '#7e5730';
  ctx.fillRect(-20, gy, w + 40, 6);
  ctx.fillStyle = 'rgba(255, 232, 190, 0.25)';
  ctx.fillRect(-20, gy + 6, w + 40, 2);
  ctx.strokeStyle = 'rgba(80, 50, 20, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 20; x < w; x += 90) { ctx.moveTo(x, gy + 6); ctx.lineTo(x, h); }
  for (let y = gy + 26; y < h; y += 22) {
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + 3, w * 0.6, y - 3, w, y);
  }
  ctx.stroke();
  // Subtle ruler ticks along the top edge of the workbench.
  ctx.strokeStyle = 'rgba(255, 238, 204, 0.35)';
  ctx.beginPath();
  for (let x = 40; x < w; x += 40) {
    const tickH = x % 160 === 0 ? 7 : 4;
    ctx.moveTo(x, gy); ctx.lineTo(x, gy + tickH);
  }
  ctx.stroke();
}

function drawStatics(ctx, world) {
  for (const box of world.statics) {
    if (box.kind === 'ground' || box.kind === 'wall') continue;
    // Cliffs and ramps: stone masonry with timber cap.
    const grad = ctx.createLinearGradient(box.x, box.y, box.x, box.y + box.h);
    if (box.kind === 'cliff') {
      grad.addColorStop(0, '#a69881');
      grad.addColorStop(1, '#847660');
    } else {
      grad.addColorStop(0, '#c0a686');
      grad.addColorStop(1, '#967c5e');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    // Warm highlight strip on top surface.
    ctx.fillStyle = box.kind === 'ramp' ? '#d4a66a' : '#b8aa92';
    ctx.fillRect(box.x, box.y, box.w, 5);
    ctx.strokeStyle = 'rgba(65, 48, 28, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.strokeStyle = 'rgba(65, 48, 28, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = box.x + 44; x < box.x + box.w; x += 44) {
      ctx.moveTo(x, box.y + 5); ctx.lineTo(x, box.y + box.h);
    }
    for (let y = box.y + 30; y < box.y + box.h; y += 28) {
      ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w, y);
    }
    ctx.stroke();
  }
}

/** Draw a checkered finish flag for Bridge and Car jump goals. */
function drawGoalMarker(ctx, world) {
  const ch = world.challenge;
  if (!ch || !ch.goalX) return;
  const x = ch.goalX;
  const baseY = ch.type === 'bridge' ? world.groundY - 90 : world.groundY;
  ctx.save();
  // Flagpole
  ctx.strokeStyle = '#5c4022';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x, baseY - 68);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(x, baseY - 70, 4, 0, Math.PI * 2); ctx.fill();
  // Checkered pennant
  const fw = 36, fh = 22, cell = 6;
  const fx = x + 1, fy = baseY - 66;
  ctx.fillStyle = '#fff';
  ctx.fillRect(fx, fy, fw, fh);
  ctx.fillStyle = ch.done || ch.launched ? '#3d9956' : '#e2574c';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      if ((r + c) % 2 === 0) {
        ctx.fillRect(fx + c * cell, fy + r * (fh / 3), cell, fh / 3);
      }
    }
  }
  ctx.strokeStyle = '#4a3219';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.restore();
}

/** Tapered motion ribbons behind fast-moving parts so force reads in stills. */
function drawMotionTrails(ctx, world) {
  for (const body of world.bodies) {
    const tr = body._trail;
    if (!tr || tr.length < 2) continue;
    ctx.save();
    const isWarm = body.kind === 'ball' || body.target;
    const isBlue = body.isCarChassis || body.kind === 'motor';
    const baseRgb = isWarm ? '226, 87, 76' : isBlue ? '74, 127, 181' : '110, 78, 42';
    ctx.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1], b = tr[i];
      const frac = i / tr.length;
      ctx.strokeStyle = `rgba(${baseRgb}, ${(frac * 0.34).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, (body.r ? body.r * 0.85 : 14) * frac);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Metallic suspension struts connecting car chassis to wheel axles. */
function drawStruts(ctx, world) {
  ctx.save();
  ctx.strokeStyle = '#49525e';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (const c of world.constraints) {
    if (!c.isStrut || c.broken) continue;
    ctx.beginPath();
    ctx.moveTo(c.a.x, c.a.y);
    ctx.lineTo(c.b.x, c.b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Soft shadow under a body, from its lowest point to the ground. */
function drawShadow(ctx, world, body) {
  let lowest = -Infinity, cx = 0;
  for (const p of body.points) { lowest = Math.max(lowest, p.y); cx += p.x; }
  cx /= body.points.length;
  const heightAbove = Math.max(0, world.groundY - lowest);
  if (heightAbove > 280) return;
  const alpha = 0.22 * (1 - heightAbove / 300);
  const spread = 28 + body.points.length * 6;
  ctx.fillStyle = `rgba(60, 40, 15, ${alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(cx, world.groundY + 8, spread, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawBodies(ctx, world) {
  for (const body of world.bodies) {
    if (body.kind !== 'rope' && body.kind !== 'pin') drawShadow(ctx, world, body);
    if (body.kind === 'rope') drawRope(ctx, body);
    else if (body.kind === 'spring') drawSpring(ctx, body);
    else if (body.kind === 'ball' || body.kind === 'wheel' || body.kind === 'motor' || body.kind === 'wrecker') drawBallBody(ctx, body);
    else if (body.kind === 'pin') drawPin(ctx, body);
    else drawRectBody(ctx, body);
  }
}

function polyPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawRectBody(ctx, body) {
  const pts = body.points;
  const cx = (pts[0].x + pts[2].x) / 2, cy = (pts[0].y + pts[2].y) / 2;
  const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);

  polyPath(ctx, pts);
  ctx.fillStyle = body.color;
  ctx.fill();

  // Local-space bevel, wood grain, corner nails, or racer stripe.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const hw = body.w / 2, hh = body.h / 2;

  // Top bevel highlight + bottom shade for tactile 3D weight.
  ctx.fillStyle = 'rgba(255, 250, 230, 0.22)';
  ctx.fillRect(-hw + 2, -hh + 2, body.w - 4, Math.min(6, body.h * 0.28));
  ctx.fillStyle = 'rgba(35, 20, 5, 0.16)';
  ctx.fillRect(-hw + 2, hh - Math.min(6, body.h * 0.28) - 2, body.w - 4, Math.min(6, body.h * 0.28));

  if (body.isCarChassis) {
    // Workshop racer stripe + cabin highlight.
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-hw + 6, -3, body.w - 12, 6);
    ctx.fillStyle = '#2d5378';
    ctx.fillRect(-hw + 36, -hh - 10, 52, 12);
    ctx.fillStyle = 'rgba(225, 245, 255, 0.72)';
    ctx.fillRect(-hw + 42, -hh - 7, 38, 7);
    ctx.strokeStyle = 'rgba(30, 50, 75, 0.7)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-hw + 36, -hh - 10, 52, 12);
  } else if ((body.kind === 'box' || body.kind === 'plank') && body.color !== '#5b6470' && body.color !== '#8a94a6') {
    ctx.strokeStyle = 'rgba(110, 68, 22, 0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const half = Math.max(2, hw - 6);
    for (const off of [-body.h / 5, 0, body.h / 5]) {
      ctx.moveTo(-half, off);
      ctx.bezierCurveTo(-half / 2, off + 2, half / 2, off - 2, half, off);
    }
    ctx.stroke();
    // Tiny dark iron corner nails on wooden boxes/planks.
    if (body.w >= 30 && body.h >= 12) {
      ctx.fillStyle = 'rgba(55, 35, 12, 0.55)';
      const nx = hw - 6, ny = Math.max(2, hh - 5);
      for (const [x, y] of [[-nx, -ny], [nx, -ny], [nx, ny], [-nx, ny]]) {
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();

  polyPath(ctx, pts);
  ctx.strokeStyle = 'rgba(55, 34, 12, 0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Rivets on heavy steel boxes.
  if (body.color === '#5b6470' || body.color === '#8a94a6') {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (const p of pts) {
      ctx.beginPath(); ctx.arc(p.x + (cx - p.x) * 0.16, p.y + (cy - p.y) * 0.16, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (body.target) {
    // Red target box gets a crisp white bullseye so the goal reads when shrunk.
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  if (body.frozen) {
    ctx.fillStyle = 'rgba(120, 180, 255, 0.25)';
    polyPath(ctx, pts); ctx.fill();
    ctx.strokeStyle = '#7fb2ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    polyPath(ctx, pts); ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawBallBody(ctx, body) {
  const p = body.points[0];
  const r = body.r;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  if (body.kind === 'wrecker' || body.kind === 'ball') {
    const grad = ctx.createRadialGradient(p.x - r * 0.3, p.y - r * 0.35, r * 0.1, p.x, p.y, r);
    if (body.kind === 'wrecker') {
      grad.addColorStop(0, '#8d98a6');
      grad.addColorStop(0.55, '#58626e');
      grad.addColorStop(1, '#333942');
    } else {
      grad.addColorStop(0, '#ff867c');
      grad.addColorStop(0.6, body.color);
      grad.addColorStop(1, '#a32e25');
    }
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = body.color;
  }
  ctx.fill();
  ctx.strokeStyle = 'rgba(35, 22, 10, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (body.kind === 'wheel' || body.kind === 'motor') {
    const angle = body.motor ? body.motor.angle : (body.angle || 0);
    // Tyre tread notches + metallic hub + spinning spokes.
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = '#d3d7df'; ctx.fill();
    ctx.strokeStyle = '#4e5763'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#4e5763';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = angle + (i * Math.PI) / 2;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a) * r * 0.52, p.y + Math.sin(a) * r * 0.52);
    }
    ctx.stroke();
    if (body.kind === 'motor') {
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (body.kind === 'wrecker') {
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath(); ctx.arc(p.x - r * 0.32, p.y - r * 0.36, r * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2f343b';
    ctx.beginPath(); ctx.arc(p.x, p.y - r + 2, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#9aa3b0'; ctx.lineWidth = 1.5; ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(p.x - r * 0.3, p.y - r * 0.35, r * 0.22, 0, Math.PI * 2); ctx.fill();
  }
  if (body.frozen) {
    ctx.strokeStyle = '#7fb2ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawRope(ctx, body) {
  ctx.strokeStyle = '#6f4e22';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(body.points[0].x, body.points[0].y);
  for (let i = 1; i < body.points.length; i++) ctx.lineTo(body.points[i].x, body.points[i].y);
  ctx.stroke();
  ctx.strokeStyle = body.color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // Anchor bolt at the pinned end.
  const p0 = body.points[0];
  ctx.fillStyle = '#7b8594';
  ctx.beginPath(); ctx.arc(p0.x, p0.y, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3b424d'; ctx.lineWidth = 1.5; ctx.stroke();
}

function drawSpring(ctx, body) {
  const a = body.points[0], b = body.points[1];
  const coils = 7;
  const dx = (b.x - a.x) / coils, dy = (b.y - a.y) / coils;
  const nx = -dy, ny = dx;
  const len = Math.hypot(dx, dy) || 1;
  const amp = 10;
  ctx.strokeStyle = body.color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i < coils; i++) {
    const off = (i % 2 === 0 ? 1 : -1) * amp;
    ctx.lineTo(a.x + dx * i + (nx / len) * off, a.y + dy * i + (ny / len) * off);
  }
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  for (const p of body.points) {
    ctx.fillStyle = '#5b6470';
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill();
  }
}

function drawPin(ctx, body) {
  const p = body.points[0];
  ctx.fillStyle = '#8a94a6';
  ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3f4754'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#5b6470';
  ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(p.x, p.y, 6, -2.4, -1.2); ctx.stroke();
}

function drawImpactRings(ctx, world) {
  if (!world.rings) return;
  for (const r of world.rings) {
    const alpha = Math.max(0, 1 - r.age / r.life);
    ctx.save();
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = alpha * 0.78;
    ctx.lineWidth = 2 + 2.5 * alpha;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticles(ctx, world) {
  for (const p of world.particles) {
    const alpha = 1 - p.age / p.life;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * alpha + 0.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Translucent placement preview + snap guide for precise building. */
function drawPlacementPreview(ctx, hover) {
  const { x, y, tool, snapped, hoveredBody } = hover;
  ctx.save();
  if (tool.spawn) {
    ctx.strokeStyle = snapped ? 'rgba(226, 87, 76, 0.85)' : 'rgba(90, 58, 22, 0.55)';
    ctx.fillStyle = 'rgba(217, 168, 96, 0.25)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    if (tool.id === 'box') {
      ctx.fillRect(x - 28, y - 28, 56, 56);
      ctx.strokeRect(x - 28, y - 28, 56, 56);
    } else if (tool.id === 'plank') {
      ctx.fillRect(x - 60, y - 7, 120, 14);
      ctx.strokeRect(x - 60, y - 7, 120, 14);
    } else if (tool.id === 'ball' || tool.id === 'wheel' || tool.id === 'motor') {
      const r = tool.id === 'ball' ? 18 : tool.id === 'wheel' ? 22 : 24;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (tool.id === 'pin') {
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (tool.id === 'rope') {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 110); ctx.stroke();
    } else if (tool.id === 'spring') {
      ctx.beginPath(); ctx.moveTo(x - 45, y); ctx.lineTo(x + 45, y); ctx.stroke();
    } else if (tool.id === 'wrecker') {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 190); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y + 202, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.setLineDash([]);
    // Subtle alignment crosshair when snapping to grid.
    if (snapped) {
      ctx.strokeStyle = 'rgba(226, 87, 76, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 18, y); ctx.lineTo(x + 18, y);
      ctx.moveTo(x, y - 18); ctx.lineTo(x, y + 18);
      ctx.stroke();
    }
  } else if (hoveredBody && hoveredBody.points.length > 0) {
    ctx.strokeStyle = tool.id === 'erase' ? 'rgba(226, 87, 76, 0.85)' : 'rgba(74, 127, 181, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    if (hoveredBody.points.length === 4) {
      polyPath(ctx, hoveredBody.points);
      ctx.stroke();
    } else {
      const p = hoveredBody.points[0];
      ctx.beginPath(); ctx.arc(p.x, p.y, (hoveredBody.r || 12) + 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawGrabLine(ctx, grab) {
  ctx.strokeStyle = 'rgba(60, 60, 60, 0.75)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(grab.fromX, grab.fromY);
  ctx.lineTo(grab.toX, grab.toY);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawTitle(ctx, w, h, title) {
  ctx.save();
  const bx = w / 2, by = 112;
  ctx.fillStyle = 'rgba(46, 29, 12, 0.86)';
  roundRect(ctx, bx - 245, by - 58, 490, 114, 14);
  ctx.fill();
  ctx.strokeStyle = '#d9a860';
  ctx.lineWidth = 3;
  roundRect(ctx, bx - 245, by - 58, 490, 114, 14);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6df';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.fillText(title, bx, by + 4);
  ctx.font = '18px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('Build it. Break it. Build it better.', bx, by + 36);
  ctx.restore();
}

function drawResultBanner(ctx, w, text) {
  ctx.save();
  ctx.font = 'bold 24px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const x = (w - tw) / 2 - 22, y = 44;
  ctx.fillStyle = 'rgba(38, 24, 8, 0.88)';
  roundRect(ctx, x, y, tw + 44, 46, 11);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, tw + 44, 46, 11);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, y + 31);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
