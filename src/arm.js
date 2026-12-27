// The SO-101, solved the way its controller has to solve it.
//
// A pose is six angles in radians. t1, t2 and phi are how far the upper arm, the
// forearm and the gripper point above the horizontal, so phi = -60 degrees is a
// gripper leaning well over and -90 would be straight down, which this wrist
// cannot do above the tray. roll turns the gripper about its own length. At
// roll 0 the jaws close sideways, with the fixed finger on the left.
import M from './machine-data.js';
import { PI, DEG, sin, cos, atan2, acos, hypot, mul, rotX, rotY, rotZ, apply, add } from './detmath.js';

const A = M.arm;
export const PAN = A.pan, TOOL = A.tool, PAD = A.pad;
export const JAW_AT = A.jaw, CLOSED = A.closed;

// Joint limits from the SO-101 description, a degree or two inside the stops.
const BASE_FACES = 90 * DEG;
export function limits(q) {
  const lift = 76.03 * DEG - q.t1, elbow = q.t1 - q.t2 - 73.82 * DEG, wrist = q.t2 - q.phi - 2.21 * DEG;
  let pan = q.pan - BASE_FACES; while (pan > PI) pan -= 2 * PI; while (pan < -PI) pan += 2 * PI;
  return Math.abs(pan) < 108 * DEG && Math.abs(lift) < 98 * DEG && Math.abs(elbow) < 95 * DEG && Math.abs(wrist) < 94 * DEG
    && q.roll > -251 * DEG && q.roll < 66 * DEG;
}
export const wrapRoll = (r) => { while (r > 66 * DEG) r -= 2 * PI; while (r < -251 * DEG) r += 2 * PI; return r; };

// orientation of the gripper: columns are its approach, its closing direction, its jaw axis
export const gripperR = (pan, phi, roll) => mul(rotZ(pan), mul(rotY(-phi), rotX(roll)));

// joint angles that put the wrist pivot at `w` with the gripper pitched at phi; null if it cannot
export function reach(w, phi, roll) {
  const dx = w[0] - PAN[0], dy = w[1] - PAN[1], r = hypot(dx, dy) - A.lift[0], z = w[2] - A.lift[1], d = hypot(r, z);
  if (d > A.L1 + A.L2 - 1 || d < 40) return null;
  const t1 = atan2(z, r) + acos((d * d + A.L1 * A.L1 - A.L2 * A.L2) / (2 * A.L1 * d));
  const t2 = atan2(z - A.L1 * sin(t1), r - A.L1 * cos(t1));
  const q = { pan: atan2(dy, dx), t1, t2, phi, roll };
  return limits(q) ? q : null;
}

// where every link is
export function links(q) {
  const Rp = rotZ(q.pan), P = [PAN[0], PAN[1], 0], out = {};
  out.shoulder = { p: P, R: Rp };
  out.upper = { p: add(P, apply(Rp, [A.lift[0], 0, A.lift[1]])), R: mul(Rp, rotY(-q.t1)) };
  out.fore = { p: add(out.upper.p, apply(out.upper.R, [A.L1, 0, 0])), R: mul(Rp, rotY(-q.t2)) };
  out.wrist = { p: add(out.fore.p, apply(out.fore.R, [A.L2, 0, 0])), R: mul(Rp, rotY(-q.phi)) };
  out.gripper = { p: out.wrist.p, R: gripperR(q.pan, q.phi, q.roll) };
  out.jaw = { p: add(out.gripper.p, apply(out.gripper.R, JAW_AT)), R: mul(out.gripper.R, rotZ(CLOSED - q.open)) };
  return out;
}

export const mix = (a, b, u) => ({ pan: a.pan + (b.pan - a.pan) * u, t1: a.t1 + (b.t1 - a.t1) * u, t2: a.t2 + (b.t2 - a.t2) * u, phi: a.phi + (b.phi - a.phi) * u, roll: a.roll + (b.roll - a.roll) * u, open: a.open + (b.open - a.open) * u });
const KEYS = ['pan', 't1', 't2', 'phi', 'roll'];
// a smooth curve through several poses, so a carry is one motion rather than a chain of stops
export function curve(knots) {
  const n = knots.length, s = [0];
  for (let i = 1; i < n; i += 1) { let d = 0.02; for (const k of KEYS) d = Math.max(d, Math.abs(knots[i][k] - knots[i - 1][k])); s.push(s[i - 1] + d); }
  const slope = knots.map((_, i) => { const o = {}; for (const k of KEYS) o[k] = i === 0 ? (knots[1][k] - knots[0][k]) / (s[1] - s[0]) : i === n - 1 ? (knots[i][k] - knots[i - 1][k]) / (s[i] - s[i - 1]) : (() => { const a = (knots[i][k] - knots[i - 1][k]) / (s[i] - s[i - 1]), b = (knots[i + 1][k] - knots[i][k]) / (s[i + 1] - s[i]); return a * b <= 0 ? 0 : (2 * a * b) / (a + b); })(); return o; });
  return (u) => {
    const x = u * s[n - 1]; let i = 0; while (i < n - 2 && x > s[i + 1]) i += 1;
    const h = s[i + 1] - s[i], t = (x - s[i]) / h, t2 = t * t, t3 = t2 * t, o = { open: knots[i].open + (knots[i + 1].open - knots[i].open) * t };
    for (const k of KEYS) o[k] = (2 * t3 - 3 * t2 + 1) * knots[i][k] + (t3 - 2 * t2 + t) * h * slope[i][k] + (3 * t2 - 2 * t3) * knots[i + 1][k] + (t3 - t2) * h * slope[i + 1][k];
    return o;
  };
}
