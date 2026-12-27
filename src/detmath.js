// Trigonometry that gives the same bits in every browser.
//
// The physics engine is WebAssembly, which is exact by definition. Math.sin and
// friends are not: each JavaScript engine rounds them its own way, and in a
// simulation of 225 tumbling parts one wrong last bit is a different run a few
// seconds later. These use only + - * / and sqrt, which IEEE 754 pins down, so
// the run that tools/check-run.mjs verifies is the run everybody sees.

export const PI = 3.141592653589793;
export const DEG = PI / 180;
const HALF = PI / 2;
const HALF_LO = 6.123233995736766e-17;

function sinK(x) {
  const z = x * x;
  return x + x * z * (-0.16666666666666632 + z * (0.00833333333332249 + z * (-0.0001984126982985795
    + z * (0.0000027557313707070068 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)))));
}
function cosK(x) {
  const z = x * x;
  return 1 - 0.5 * z + z * z * (0.0416666666666666 + z * (-0.001388888888887411 + z * (0.00002480158728947673
    + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 - z * 1.1359647557788195e-11)))));
}
export function sin(x) {
  const n = Math.round(x / HALF), r = x - n * HALF - n * HALF_LO, q = ((n % 4) + 4) % 4;
  return q === 0 ? sinK(r) : q === 1 ? cosK(r) : q === 2 ? -sinK(r) : -cosK(r);
}
export function cos(x) {
  const n = Math.round(x / HALF), r = x - n * HALF - n * HALF_LO, q = ((n % 4) + 4) % 4;
  return q === 0 ? cosK(r) : q === 1 ? -sinK(r) : q === 2 ? -cosK(r) : sinK(r);
}
const AT = [0.3333333333333293, -0.19999999999876483, 0.14285714272503466, -0.11111110405462356,
  0.09090887133436507, -0.0769187620504483, 0.06661073137387531, -0.058335701337905735,
  0.049768779946159324, -0.036531572744216916, 0.016285820115365782];
function atan(x) {
  const neg = x < 0; let t = neg ? -x : x, base = 0;
  if (t > 2.4375) { base = HALF; t = -1 / t; } else if (t > 1.1875) { base = 0.982793723247329; t = (t - 1.5) / (1 + 1.5 * t); } else if (t > 0.6875) { base = PI / 4; t = (t - 1) / (t + 1); } else if (t > 0.4375) { base = 0.4636476090008061; t = (2 * t - 1) / (2 + t); }
  const z = t * t; let s = 0;
  for (let i = 10; i >= 0; i -= 1) s = s * z + AT[i];
  const r = base + (t - t * z * s);
  return neg ? -r : r;
}
export function atan2(y, x) {
  if (x === 0 && y === 0) return 0;
  if (x === 0) return y > 0 ? HALF : -HALF;
  const r = atan(y / x);
  return x > 0 ? r : y >= 0 ? r + PI : r - PI;
}
export const acos = (x) => (x >= 1 ? 0 : x <= -1 ? PI : atan2(Math.sqrt((1 - x) * (1 + x)), x));
export const hypot = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// starts and ends at rest, with no jerk at either end
export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));

// mulberry32: a small, repeatable random source
export function random(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- small 3x3 rotation and quaternion kit. A rotation is nine numbers, row by row.
export const mul = (A, B) => [
  A[0] * B[0] + A[1] * B[3] + A[2] * B[6], A[0] * B[1] + A[1] * B[4] + A[2] * B[7], A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
  A[3] * B[0] + A[4] * B[3] + A[5] * B[6], A[3] * B[1] + A[4] * B[4] + A[5] * B[7], A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
  A[6] * B[0] + A[7] * B[3] + A[8] * B[6], A[6] * B[1] + A[7] * B[4] + A[8] * B[7], A[6] * B[2] + A[7] * B[5] + A[8] * B[8]];
export const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
export const applyT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
export const transpose = (R) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
export const rotX = (t) => { const c = cos(t), s = sin(t); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const rotY = (t) => { const c = cos(t), s = sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
export const rotZ = (t) => { const c = cos(t), s = sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export function quat(R) {
  const t = R[0] + R[4] + R[8]; let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (R[7] - R[5]) / s; y = (R[2] - R[6]) / s; z = (R[3] - R[1]) / s; } else if (R[0] > R[4] && R[0] > R[8]) { const s = Math.sqrt(1 + R[0] - R[4] - R[8]) * 2; w = (R[7] - R[5]) / s; x = s / 4; y = (R[1] + R[3]) / s; z = (R[2] + R[6]) / s; } else if (R[4] > R[8]) { const s = Math.sqrt(1 + R[4] - R[0] - R[8]) * 2; w = (R[2] - R[6]) / s; x = (R[1] + R[3]) / s; y = s / 4; z = (R[5] + R[7]) / s; } else { const s = Math.sqrt(1 + R[8] - R[0] - R[4]) * 2; w = (R[3] - R[1]) / s; x = (R[2] + R[6]) / s; y = (R[5] + R[7]) / s; z = s / 4; }
  return { x, y, z, w };
}
export function matrix(q) {
  const { x, y, z, w } = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
