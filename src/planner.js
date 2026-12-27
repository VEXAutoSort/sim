// Which part to take next, and exactly how to take hold of it.
//
// Same rules as autosort/vision/locate.py: grasp across the narrow way, prefer a
// part with clear space round it, biggest first. On top of that every candidate
// is tried against the real shapes of the fingers, the tray walls, the bucket and
// the other parts, so a grasp that is returned is one that physically fits.
import { CONFIG } from './config.js';
import { TRAY, PLATFORM, ASK_ALL, ASK_SOLID } from './world.js';
import { TOOL, PAD, JAW_AT, CLOSED, PAN, gripperR, reach, links, curve, wrapRoll } from './arm.js';
import M from './machine-data.js';
import { PI, DEG, sin, cos, atan2, hypot, apply, applyT, add, sub, mul, rotZ, transpose, clamp, ease } from './detmath.js';

const JAW_REACH = 80;                                     // jaw axis to the middle of its pad
export const openFor = (mm) => clamp(mm / JAW_REACH, 0, 1.45);
const PAD_HALF = 5.0;                                     // half the width of the finger pads
const tipsFixed = M.hulls.finger.filter((p) => p[0] > TOOL - 12), tipsJaw = M.hulls.jaw.filter((p) => p[0] > M.arm.jawTip - 12);

// The arm pose that brings the fixed finger's pad against the point `side`, closing
// along heading `h`, gripper pitched at `phi`, lowest fingertip at height `low`.
//
// Everything follows from the pan angle: it fixes the roll that makes the jaws close
// along h, which fixes where the wrist has to be, which in turn has to lie on the
// bearing we started from. So it is one equation in one unknown, solved by secant.
export function poseAt(side, h, phi, low, open) {
  const s = sin(CLOSED - open), co = cos(CLOSED - open); let R, roll, W, hold;
  const miss = (pan) => {
    const X = -sin(pan) * h[0] + cos(pan) * h[1], Y = cos(pan) * h[0] + sin(pan) * h[1];
    roll = atan2(Y / -sin(phi), X); R = gripperR(pan, phi, roll);
    const a = [R[0], R[3], R[6]], c = [R[1], R[4], R[7]], g = [R[2], R[5], R[8]];
    let drop = 1e9; for (const p of tipsFixed) drop = Math.min(drop, R[6] * p[0] + R[7] * p[1] + R[8] * p[2]);
    for (const p of tipsJaw) drop = Math.min(drop, R[6] * (JAW_AT[0] + p[0] * co - p[1] * s) + R[7] * (JAW_AT[1] + p[0] * s + p[1] * co) + R[8] * (JAW_AT[2] + p[2]));
    const Wz = low - drop;
    // the stretch of the pad that is level with the part, and its middle
    const el = hypot(c[1], c[0]) || 1, e = [-c[1] / el, c[0] / el, 0], ea = e[0] * a[0] + e[1] * a[1], eg = e[0] * g[0] + e[1] * g[1];
    // the point of the pad plane at the part's height, straight along the gripper from its axis
    const a0 = (side[2] - Wz - PAD * c[2]) / a[2]; let lo = -60, hi = 60;
    const cut = (v0, dv, lim) => { if (Math.abs(dv) < 1e-6) return; const t = (lim - v0) / dv; if (dv > 0) hi = Math.min(hi, t); else lo = Math.max(lo, t); };
    cut(a0, ea, TOOL - 1.2); cut(-a0, -ea, -(TOOL - 16)); cut(0, eg, PAD_HALF); cut(0, -eg, PAD_HALF);
    const t = lo <= hi ? (lo + hi) / 2 : clamp(0, hi, lo); hold = [a0 + t * ea, PAD, t * eg];
    const off = apply(R, hold); W = [side[0] - off[0], side[1] - off[1], Wz];
    let d = atan2(W[1] - PAN[1], W[0] - PAN[0]) - pan; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d;
  };
  let x0 = atan2(side[1] - PAN[1], side[0] - PAN[0]), f0 = miss(x0), x1 = x0 + clamp(f0 * 0.5, -0.3, 0.3) + 1e-4, f1 = miss(x1), k = 0;
  for (; k < 24 && Math.abs(f1) > 1e-11; k += 1) { const m = (f1 - f0) / (x1 - x0), dx = clamp(Math.abs(m) < 1e-6 ? f1 : -f1 / m, -0.35, 0.35); x0 = x1; f0 = f1; x1 += dx; f1 = miss(x1); }
  if (Math.abs(f1) > 1e-9 || hold[0] > TOOL - 0.8 || hold[0] < TOOL - 18 || Math.abs(hold[2]) > PAD_HALF + 0.5) return null;
  const q = reach(W, phi, wrapRoll(roll)); if (!q) return null;
  q.open = open; return q;
}

// back the gripper straight out along its own axis
export function backOff(q, mm, phi = q.phi) {
  const R = gripperR(q.pan, q.phi, q.roll), W = links(q).wrist.p, w = [W[0] - R[0] * mm, W[1] - R[3] * mm, W[2] - R[6] * mm];
  const o = reach(w, phi, q.roll); if (o) o.open = q.open; return o;
}
// The approach is a straight line from `hover` down to the grasp. How long it is, and the pose
// `mm` back from the grasp, with the pitch turning evenly if it differs at the two ends.
export const lineLength = (a, b) => { const p = links(a).wrist.p, q = links(b).wrist.p; return hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
export const along = (q, mm, other) => (mm < 1e-6 ? q : backOff(q, mm, q.phi + (other.phi - q.phi) * Math.min(1, mm / Math.max(1e-6, lineLength(q, other)))));

// The way up with a part in hand, `u` from 0 to 1: back along the approach, which slopes. With
// `lift`, that many millimetres straight up first, for a part lying close beside a wall.
export function wayUp(at, hover, lift, u) {
  const q = along(at, lineLength(at, hover) * ease(lift ? (u - 0.2) / 0.8 : u), hover); if (!q || !lift) return q;
  const z = lift * (ease(u / 0.4) - ease((u - 0.4) / 0.6)); return z < 1e-6 ? q : raised(q, z);
}
const raised = (q, z) => { const w = links(q).wrist.p, o = reach([w[0], w[1], w[2] + z], q.phi, q.roll); if (o) o.open = q.open; return o; };
// on to the platform with the part, and off it again once the jaw has opened by `RELEASE`
export const RELEASE = openFor(12);
export const onto = (from, to) => curve([from, ...(to.via ? [to.via] : []), { ...to.back, open: from.open }, { ...to.at, open: from.open }]);
export const leave = (to, open) => [{ ...to.at, open }, { ...to.back, open }];
export const off = (to, open, rest) => curve([...leave(to, open), { ...rest, open }]);
// to over the next part, by way of the poses in `from`: where it is, or its way off the platform
export const over = (from, hover) => curve([...from, hover]);

export function clears(world, q, ask, except, s = world.shapes) {
  const L = links(q);
  if (world.hits(s.finger, L.gripper, ask, except) || world.hits(s.jaw, L.jaw, ask, except)) return false;
  return !(world.hits(s.palm, L.gripper, ask, except) || world.hits(s.knuckle, L.jaw, ask, except) || world.hits(s.wrist, L.wrist, ask, except) || world.hits(s.fore, L.fore, ask, except));
}

// Looks along a way are spaced by this: closest together at its two ends, where things are near.
const soft = (u) => u * u * (3 - 2 * u);
// On its way somewhere: clear of everything solid with a little to spare, and so is what it is holding.
const free = (world, q, part, fat = 'exact') => clears(world, q, ASK_SOLID, null, world.padded) && misses(world, q, part, fat);
const misses = (world, q, part, fat = 'exact') => { if (!part) return true; const g = links(q).gripper; return !world.hits(world.solid(part.type)[fat], { p: add(g.p, apply(g.R, part.p)), R: mul(g.R, part.R) }, ASK_SOLID, null); };

const inTray = (c) => c[0] > TRAY.x0 - 2 && c[0] < TRAY.x1 + 2 && c[1] > TRAY.y0 - 2 && c[1] < TRAY.y1 + 2 && c[2] > 74 && c[2] < 125;
export const onTray = (world) => world.pieces.filter((p) => p.state === 'tray' && inTray(world.pos(p)));

const span = (pts, d) => { let lo = 1e9, hi = -1e9; for (const p of pts) { const v = p[0] * d[0] + p[1] * d[1]; if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
// smallest gap between two convex outlines, over the directions that could separate them
function between(A, B, dirs) { let best = -1e9; for (const d of dirs) { const a = span(A, d), b = span(B, d); best = Math.max(best, b[0] - a[1], a[0] - b[1]); } return best; }
const DIRS = Array.from({ length: 24 }, (_, i) => [cos((i * PI) / 24), sin((i * PI) / 24)]);

// Is another part lying on this one? Lift it and that one comes too, to fall off who knows where.
export function covered(world, p) {
  const on = (q) => p.colliders.some((a) => q.colliders.some((b) => { let up = false; world.w.contactPair(a, b, (m, flip) => { if (m.numContacts() && m.normal().z * (flip ? -1 : 1) > 0.3) up = true; }); return up; }));
  return world.pieces.some((q) => q !== p && q.state === 'tray' && on(q));
}

// `from` is the way the arm will be coming from: one pose, or its way off the platform.
export function plan(world, from, { patience = 0, why } = {}) {
  const list = onTray(world).filter((p) => !p.slipped && !covered(world, p)).map((p) => { const pts = world.outline(p); let z0 = 1e9, z1 = -1e9; for (const q of pts) { z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); } return { p, pts, z0, z1, c: world.pos(p) }; });
  if (!list.length) return null;
  for (const a of list) { a.gap = 60; for (const b of list) if (a !== b) a.gap = Math.min(a.gap, between(a.pts, b.pts, DIRS)); a.rank = (a.gap > 4 ? 1000 : a.gap * 100) + a.p.type.size - Math.max(0, a.z0 - TRAY.floor - 1) * 200; }
  list.sort((a, b) => b.rank - a.rank || a.p.id - b.p.id);
  for (const it of list) { const w = {}, g = grasp(world, it, from, patience, w); if (g) return g; if (why) why.push([it.p, w]); }
  return null;
}

// How far the part reaches along d within the strip the pads cover: `mid` across, HALF each side.
const HALF = 6.5;
function under(pieces, d, mid) {
  let lo = 1e9, hi = -1e9; const take = (v) => { if (v < lo) lo = v; if (v > hi) hi = v; };
  for (const pts of pieces) {
    const uv = pts.map((p) => [p[0] * d[0] + p[1] * d[1], -p[0] * d[1] + p[1] * d[0] - mid]);
    for (let i = 0; i < uv.length; i += 1) {
      const [u, v] = uv[i]; if (Math.abs(v) <= HALF) take(u);
      for (let j = i + 1; j < uv.length; j += 1) { const w = uv[j][1]; for (const e of [-HALF, HALF]) if ((v - e) * (w - e) < 0) take(u + ((uv[j][0] - u) * (e - v)) / (w - v)); }
    }
  }
  return [lo, hi];
}

// The ways the pads can close and sit flat on a part: across a standoff or a screw,
// flat to flat on a nut, any way round on a washer-shaped part lying flat. `end` marks
// taking a long part by its two ends, which only short ones allow.
function across(world, p) {
  const R = world.rot(p), s = p.type.shape, ax = [R[2], R[5], R[8]], out = [], lying = Math.abs(ax[2]) < 0.6;
  const flat = (v, end = false) => { const l = hypot(v[0], v[1]); if (l > 0.93) out.push({ d: [v[0] / l, v[1] / l], end }); };
  if (s.k === 'box') { flat([R[1], R[4], R[7]]); flat(ax); flat([R[0], R[3], R[6]], true); return out; }
  if (lying) { const l = hypot(ax[0], ax[1]); flat([-ax[1] / l, ax[0] / l, 0]); flat(ax, true); return out; }
  if (s.k === 'hex') for (const k of [1, 3, 5]) { const a = (k * PI) / 6; flat(apply(R, [cos(a), sin(a), 0])); }
  else for (const d of DIRS) out.push({ d, end: false });
  return out;
}

function grasp(world, it, from, patience, why = {}) {
  const no = (k) => { why[k] = (why[k] || 0) + 1; };
  const { p, pts, c, z0, z1 } = it, s = p.type.shape, Rp = world.rot(p), ax = [Rp[2], Rp[5], Rp[8]], lying = s.k !== 'box' && Math.abs(ax[2]) < 0.6;
  const solids = s.k === 'screw' ? [pts.slice(0, 16), pts.slice(16)] : [pts];
  const long = s.k === 'screw' ? s.len + s.headH : s.k === 'hex' || s.k === 'cyl' ? s.h : 0, options = [], away = hypot(c[0] - PAN[0], c[1] - PAN[1]);
  for (const { d: d0, end } of across(world, p)) {
    if (end && (s.k === 'box' ? 38 : long) > (patience > 3 ? CONFIG.arm.maxGrasp : 15)) continue;
    for (const yaw of lying || s.k !== 'cyl' ? [0, -8, 8, -16, 16] : [0]) {
      const cy = cos(yaw * DEG), sy = sin(yaw * DEG), d = [d0[0] * cy - d0[1] * sy, d0[0] * sy + d0[1] * cy];
      for (const slip of !end && lying && long > 16 ? [0, -0.16, 0.16, -0.28, 0.28] : [0]) {
        const at = [c[0] + ax[0] * slip * long, c[1] + ax[1] * slip * long, c[2] + ax[2] * slip * long];
        const [lo, hi] = under(solids, d, -at[0] * d[1] + at[1] * d[0]), w = hi - lo; if (w > CONFIG.arm.maxGrasp) continue;
        // the jaw tip has to come down past the middle of a part lying on its side, or well onto the side of one lying flat
        const reachDown = lying && !end ? at[2] - 0.15 : z1 - Math.min(1.5, (z1 - z0) * 0.4);
        for (const side of [1, -1]) {
          const h = [d[0] * side, d[1] * side], edge = side > 0 ? hi : -lo, m = at[0] * h[0] + at[1] * h[1];
          const q = [at[0] + h[0] * (edge - m + GAP), at[1] + h[1] * (edge - m + GAP), Math.min(z0 + 4.5, (z0 + z1) / 2, lying && !end ? at[2] : 1e9)];
          const out = (h[0] * (at[0] - PAN[0]) + h[1] * (at[1] - PAN[1])) / away;         // +1: closing away from the arm
          for (const deg of PITCH) {
            const cp = cos(deg * DEG), sp = -sin(deg * DEG), dz = (out / sp) * cp / Math.sqrt(1 - out * out + (out / sp) * (out / sp)); // rise of the closing direction
            if (dz > 0.04) continue;                      // keep the fixed finger the lower of the two
            if (tipRise(q, h, deg * DEG, openFor(w + GAP + 6.5), openFor(w * 0.8)) + Math.max(TRAY.floor, z0) + 0.5 > reachDown + 0.4) { no('tip height'); continue; }
            options.push({ q, h, w, deg, reachDown, cost: Math.abs(yaw) * 0.35 + Math.abs(slip) * 12 + (end ? 8 : 0) + Math.abs(deg + 64) * 0.25 - dz * w * 1.2 });
          }
        }
      }
    }
  }
  options.sort((x, y) => x.cost - y.cost);
  const most = patience > 2 ? 600 : 260;
  for (let i = 0; i < options.length && i < most; i += 1) {
    const o = options[i], low = Math.max(TRAY.floor, z0) + 0.5, open = openFor(o.w + GAP + 6.5), shut = openFor(o.w * 0.8);
    const at = poseAt(o.q, o.h, o.deg * DEG, low, open); if (!at) { no('reach'); continue; }
    const L = links(at), tip = jawLow(L.gripper, shut); if (tip.z + L.gripper.p[2] > o.reachDown || tip.z + L.gripper.p[2] < TRAY.floor + 0.15) { no('tip height'); continue; }
    if (!clears(world, at, ASK_ALL, null)) { no('fit'); continue; }
    // the jaw sweeps this ground as it closes: only the part itself may be in it
    if (!sweeps(world, p, at, open, shut)) { no('sweep'); continue; }
    const grip = squeezes(world, p, at, open, o.h); if (!grip) { no('squeeze'); continue; }
    const hover = backOff(at, CONFIG.arm.clearance) || [-74, -68, -62, -56, -50].map((d) => backOff(at, CONFIG.arm.clearance, Math.max(at.phi, d * DEG))).find(Boolean); if (!hover) { no('hover'); continue; }
    if (!clears(world, hover, ASK_ALL, null) || !wayDown(world, at, hover)) { no('way down'); continue; }
    const g = L.gripper, part = { type: p.type, p: applyT(g.R, sub(add(c, grip.push), g.p)), R: mul(transpose(g.R), Rp) }, lift = liftFor(world, { ...at, open: grip.open }, hover, part);
    if (lift === null || !comesUp(world, { ...at, open: grip.open + SLACK }, hover, lift, null) || !comesUp(world, { ...at, open: Math.max(0, grip.open - SLACK) }, hover, lift, null)) { no('way up'); continue; }
    if (!comesOver(world, from, hover)) { no('way over'); continue; }
    return { piece: p, at, hover, lift, width: o.w, open, seen: c };
  }
  return null;
}
// Does the open gripper fit all the way down? Close steps near the parts, longer ones above.
function wayDown(world, at, hover) {
  const len = lineLength(at, hover);
  for (let mm = 3; mm < len; mm += mm < 30 ? 4 : 7) { const q = along(at, mm, hover); if (!q || !clears(world, q, ASK_ALL, null) || !free(world, q)) return false; }
  return true;
}
// Does it get there from where it is, as wide open as it will be by the end? Leaving the
// platform it starts out with its fingers round a part, so close quarters are all right at first.
function comesOver(world, from, hover) {
  const off = from.length > 1, way = over(off ? from : [{ ...from[0], open: hover.open }], hover), n = off ? 60 : 40;
  for (let i = off ? 1 : 0; i <= n; i += 1) { const q = way(soft(i / n)); if (off && i < 8 ? !clears(world, q, ASK_SOLID, null) : !free(world, q)) return false; }
  return true;
}
// Does the jaw close without meeting anything but the part?
function sweeps(world, p, at, open, shut) {
  const n = Math.max(2, Math.ceil(((open - shut) * JAW_REACH) / 2.5));
  for (let k = 1; k <= n; k += 1) { const j = links({ ...at, open: open + ((shut - open) * k) / n }).jaw; if (world.hits(world.shapes.jaw, j, ASK_ALL, p) || world.hits(world.shapes.knuckle, j, ASK_ALL, p)) return false; }
  return true;
}
// Does it get back up again, closed on the part and with the part in it? The part starts out
// touching the tray, so not counting the first millimetre and a half.
const LIFTS = [0, 12, 20, 30], SLACK = 0.03;               // SLACK: how far off the jaw may end up from where it was expected to stop
export function liftFor(world, at, hover, part) { for (const l of LIFTS) if (comesUp(world, at, hover, l, part)) return l; return null; }
function comesUp(world, at, hover, lift, part) {
  const z = links(at).wrist.p[2] + 1.5;
  for (let i = 1; i <= 26; i += 1) { const q = wayUp(at, hover, lift, i / 26); if (!q) return false; if (links(q).wrist.p[2] > z && !free(world, q, part)) return false; }
  return true;
}
// Close the jaw on paper and look at how it first meets the part. It has to push
// sideways: a tip that comes down on top of a part just rides over it.
function squeezes(world, p, at, open, h) {
  let lo = 0, hi = open, k = null;
  for (let i = 0; i < 9; i += 1) { const mid = (lo + hi) / 2; k = world.touch(world.shapes.jaw, links({ ...at, open: mid }).jaw, p); if (k && k.gap <= 0) lo = mid; else hi = mid; }
  k = world.touch(world.shapes.jaw, links({ ...at, open: hi }).jaw, p); if (!k || k.gap > 1 || k.push[0] * h[0] + k.push[1] * h[1] < SQUARE) return null;
  // and the same for the fixed finger, once the part has been pushed across to it
  const g = links(at).gripper; let slide = 0, f = null;
  for (let i = 0; i < 6; i += 1) { f = world.touch(world.shapes.finger, { p: [g.p[0] - h[0] * slide, g.p[1] - h[1] * slide, g.p[2]], R: g.R }, p, 14); if (!f || f.gap < 0.15) break; const c = -(f.push[0] * h[0] + f.push[1] * h[1]); if (c < 0.2) return null; slide += f.gap / c; }
  return f && slide < 6 && f.push[0] * h[0] + f.push[1] * h[1] < -SQUARE ? { open: Math.max(0, hi - slide / JAW_REACH), push: [h[0] * slide, h[1] * slide, 0] } : null;
}
const SQUARE = 0.82;
const PITCH = [-62, -66, -58, -70, -54, -74, -50, -78, -46, -82, -85], GAP = 1.2;
// how far above the lowest fingertip the jaw's tip ends up, near enough to rule a pose out
function tipRise(q, h, phi, open, shut) {
  const pan = atan2(q[1] - PAN[1], q[0] - PAN[0]), R = gripperR(pan, phi, atan2((cos(pan) * h[0] + sin(pan) * h[1]) / -sin(phi), -sin(pan) * h[0] + cos(pan) * h[1]));
  let low = jawLow({ R }, open).z; for (const p of tipsFixed) low = Math.min(low, R[6] * p[0] + R[7] * p[1] + R[8] * p[2]);
  return jawLow({ R }, shut).z - low;
}
const jawLow = (g, open) => { const s = sin(CLOSED - open), co = cos(CLOSED - open), R = g.R; let z = 1e9; for (const p of tipsJaw) z = Math.min(z, R[6] * (JAW_AT[0] + p[0] * co - p[1] * s) + R[7] * (JAW_AT[1] + p[0] * s + p[1] * co) + R[8] * (JAW_AT[2] + p[2])); return { z }; };
// the same part again, from where it is now
export function replan(world, p, from) {
  const pts = world.outline(p); let z0 = 1e9, z1 = -1e9; for (const q of pts) { z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  return grasp(world, { p, pts, z0, z1, c: world.pos(p) }, from, 0);
}

// Where to let go: the part's middle on the platform's axis, its lowest corner just
// off the floor, tilted as little as the arm allows from how it lay on the tray.
export function planPlace(world, held, from, rest) {
  const upG = applyT(gripperR(from.pan, from.phi, from.roll), held.upAt);              // the part's "up", seen from the gripper
  const part = { type: held.type, p: held.hold.p, R: held.hold.R }, vias = [null, raised(from, 22), raised(from, 45)].filter((q, i) => q || !i); let spare = null;
  const search = (degs, rolls, lift) => {
    const found = [];
    for (const deg of degs) for (const dr of rolls) {
      const phi = deg * DEG, roll = wrapRoll(from.roll + dr * DEG); let pan = 169.5 * DEG, W = null, low = 0;
      for (let k = 0; k < 6; k += 1) {
        const R = gripperR(pan, phi, roll), mid = apply(R, held.hold.p); low = 1e9;
        const Rp = mul(R, held.hold.R); for (const v of held.type.points) low = Math.min(low, mid[2] + apply(Rp, v)[2]);
        W = [PLATFORM.x - mid[0], PLATFORM.y - mid[1], PLATFORM.floor + 1.6 + lift - low]; pan = atan2(W[1] - PAN[1], W[0] - PAN[0]); if (pan < 0) pan += 2 * PI;
      }
      const q = reach(W, phi, roll); if (!q) continue; if (q.pan < 0) q.pan += 2 * PI; q.open = from.open;
      const u = apply(gripperR(q.pan, phi, roll), upG), cost = (1 - u[2]) * 100 + Math.abs(roll - from.roll) * 1.2 + Math.abs(deg + 48) * 0.05, back = backOff(q, 48);
      if (back) { if (back.pan < 0) back.pan += 2 * PI; found.push({ cost, at: q, back, lean: u[2] }); }
    }
    for (const to of found.sort((a, b) => a.cost - b.cost)) {
      if (!clears(world, to.at, ASK_SOLID, null) || !clears(world, to.back, ASK_SOLID, null)) continue;
      spare = spare || to; for (const via of vias) { to.via = via; if (setsDown(world, from, to, part, rest)) return to; }      // straight there, or up a bit first if something is in the way
    }
    return null;
  };
  const by = (a, b, d) => Array.from({ length: Math.floor((b - a) / d) + 1 }, (_, i) => a + i * d);
  return search(by(-52, -34, 2), by(-40, 40, 10), 0) || search(by(-60, -28, 4), by(-105, 105, 15), 0) || search(by(-60, -28, 4), by(-180, 165, 15), 7) || spare;
}
// All the way there with the part, letting go, and all the way back: is it clear?
function setsDown(world, from, to, part, rest) {
  const into = onto(from, to), open = from.open + RELEASE, away = off(to, open, rest), ok = (q) => clears(world, q, ASK_SOLID, null);
  for (let i = 1; i <= 60; i += 1) { const u = i / 60, q = into(soft(u)); if (i > 53 ? !ok(q) || !misses(world, q, part) : !free(world, q, part, u < 0.12 ? 'exact' : 'padded')) return false; }
  for (let i = 1; i <= 4; i += 1) if (!ok({ ...to.at, open: from.open + (RELEASE * i) / 4 })) return false;
  for (let i = 1; i <= 50; i += 1) { const q = away(soft(i / 50)); if (i < 7 ? !ok(q) : !free(world, q)) return false; }
  return true;
}
