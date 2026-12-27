// Where the bucket door, the tray and the ramp are, given what their motors are doing.
// The physics and the drawing both use these, so they cannot disagree.
import M from './machine-data.js';
import { PI, DEG, mul, rotX, rotY, rotZ, apply } from './detmath.js';

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const UP = M.riser;                               // everything on the ramp head sits this much higher than drawn
export const TRAY = { x0: 392.9, x1: 546.9, y0: -26.5, y1: 127.5, floor: 78.38, rim: 92.4, cx: 469.9, cy: 50.5 };

// Seven bins on a true ring about the ramp's axis, same fan and same order as the
// CAD. As drawn they sit on no common circle: the chute strikes three of them and
// cannot reach the other four.
export const RING = { r: 319.2, from: 181.05, step: -24.72 };
export const binAngle = (i) => RING.from + RING.step * i;
export const chuteTurn = (i) => (binAngle(i) - 90) * DEG;  // the chute runs out along +y at zero
export const BIN = { hx: 83.2, hy: 47.6, x0: -71.35, x1: 71.35, y0: -37.4, y1: 35.35, floor: 14.23, rim: 55.1 };

export const doorFrame = (deg) => ({ p: M.hinge, R: rotY(-deg * DEG) });
export function panFrame(x, y, z, a = 0, b = 0) {          // rocks about the middle of its floor
  const R = a || b ? mul(rotX(a), rotY(b)) : I3, c = [TRAY.cx, TRAY.cy, 74], r = apply(R, c);
  return { p: [c[0] - r[0] + x, c[1] - r[1] + y, c[2] - r[2] + z], R };
}
export function rampFrames(turn, tip) {
  const R = rotZ(turn); return { turn: { p: [0, 0, 0], R }, tip: { p: apply(R, [M.tilt[0], M.tilt[1], M.tilt[2] + UP]), R: mul(R, rotX(-tip)) } };
}
