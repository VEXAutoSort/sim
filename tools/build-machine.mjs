// Onshape STL -> assets/machine.glb + src/machine-data.js
//
//     npm install
//     node tools/build-machine.mjs "~/Downloads/Full Assembly.stl"
//
// The export is one triangle soup of 94 parts. This splits it on exactly shared
// edges, checks every part against the triangle count it is supposed to have,
// groups the parts into the bodies that really move together, and writes each
// body in its own frame with the origin on its own pivot.
//
// Working frame ("machine frame"), millimetres: the ramp's axis of rotation at
// x = y = 0, the table top at z = 0, x and y as in Onshape.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { MeshoptSimplifier } from 'meshoptimizer';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const deg = (r) => (r * 180) / Math.PI;

// ---------------------------------------------------------------- the part list
// run number in the file : [triangles, body, material, name]
const PARTS = {
  0: [188, 'pan', 'motor', 'motor cable gland'], 1: [2912, 'platform', 'steel', 'tilt servo horn'],
  2: [1134, 'turntable', 'print', 'ramp shaft'], 3: [7608, 'shoulder', 'arm', 'Motor_holder_SO101_Base'],
  5: [1046, 'static', 'arm', 'WaveShare_Mounting_Plate'], 6: [3182, 'static', 'yellow', 'tray base lid'],
  8: [15538, 'upper', 'arm', 'Upper_arm_SO101'], 9: [9608, 'upper', 'servo', 'STS3215 elbow'],
  10: [28, 'bin6', 'print', 'bin'], 11: [380, 'static', 'steel', 'spring screw'],
  12: [2270, 'turntable', 'print', 'ramp frame'], 13: [19926, 'wrist', 'arm', 'Wrist_Roll_Pitch_SO101'],
  14: [596, 'ramphead', 'print', 'ramp camera arm'], 15: [796, 'pan', 'steel', 'motor feet'],
  16: [188, 'pan', 'steel', 'washer'], 17: [19196, 'fore', 'arm', 'Under_arm_SO101'],
  18: [380, 'pan', 'steel', 'motor screw'], 19: [28, 'bin4', 'print', 'bin'],
  27: [19728, 'turntable', 'servo', 'STS3215 tilt'], 32: [532, 'ramphead', 'print', 'ramp camera post'],
  33: [466, 'static', 'maroon', 'tray base box'], 34: [3696, 'static', 'camera', 'Arducam over the tray'],
  36: [8180, 'wrist', 'servo', 'STS3215 wrist roll'], 37: [1072, 'ramphead', 'print', 'ramp camera foot'],
  38: [3696, 'ramphead', 'camera', 'Arducam over the ramp'], 39: [972, 'turntable', 'print', 'chute'],
  40: [9608, 'fore', 'servo', 'STS3215 wrist flex'], 41: [28, 'bin0', 'print', 'bin'],
  42: [2482, 'static', 'print', 'hopper'], 43: [380, 'pan', 'steel', 'motor screw'],
  44: [2912, 'turntable', 'steel', 'rotate servo horn'], 45: [9042, 'static', 'arm', 'Base_motor_holder_SO101'],
  46: [1138, 'static', 'navy', 'tray camera mast, middle'], 47: [28, 'bin5', 'print', 'bin'],
  48: [3684, 'ramphead', 'orange', 'ramp pedestal'], 49: [12648, 'shoulder', 'arm', 'Rotation_Pitch_SO101'],
  50: [380, 'static', 'steel', 'spring screw'], 51: [380, 'static', 'steel', 'spring screw'],
  52: [188, 'pan', 'steel', 'washer'], 53: [28, 'bin3', 'print', 'bin'],
  54: [21550, 'static', 'arm', 'Base_SO101'], 55: [188, 'pan', 'steel', 'washer'],
  56: [1474, 'door', 'print', 'bucket door'], 57: [176, 'static', 'graphite', 'bucket stand'],
  58: [17040, 'gripper', 'arm', 'Wrist_Roll_Follower_SO101'], 59: [380, 'static', 'steel', 'spring screw'],
  60: [188, 'pan', 'steel', 'washer'], 61: [188, 'pan', 'motor', 'vibration motor'],
  62: [28, 'bin1', 'print', 'bin'], 63: [1092, 'ramphead', 'print', 'rotate servo bracket'],
  64: [9608, 'static', 'servo', 'STS3215 shoulder pan'], 65: [9608, 'gripper', 'servo', 'STS3215 gripper'],
  66: [4212, 'ramphead', 'print', 'ramp base flange'], 67: [380, 'pan', 'steel', 'motor screw'],
  68: [1392, 'static', 'mast', 'tray camera mast, top'], 69: [1808, 'turntable', 'print', 'shaft coupling'],
  72: [1444, 'ramphead', 'print', 'pedestal cap'], 73: [1712, 'platform', 'print', 'tipping platform'],
  74: [28, 'bin2', 'print', 'bin'], 75: [380, 'pan', 'steel', 'motor screw'],
  76: [7062, 'fore', 'arm', 'Motor_holder_SO101_Wrist'], 77: [9608, 'shoulder', 'servo', 'STS3215 shoulder lift'],
  85: [19728, 'ramphead', 'servo', 'STS3215 rotate'], 90: [3556, 'pan', 'tan', 'tray pan'],
  91: [972, 'static', 'mast', 'tray camera mast, foot'], 92: [80, 'jaw', 'arm', 'jaw rib'],
  93: [16420, 'jaw', 'arm', 'Moving_Jaw_SO101'],
};
// screw heads and label marks on the two ramp servos, a millimetre across
for (const r of [20, 21, 22, 23, 24, 25, 26, 28, 29, 30, 31]) PARTS[r] = [0, 'turntable', 'servo', 'tilt servo detail'];
for (const r of [78, 79, 80, 81, 82, 83, 84, 86, 87, 88, 89]) PARTS[r] = [0, 'ramphead', 'servo', 'rotate servo detail'];
// drawn by the page instead: the table, and four springs that are plain rods in the CAD
const DRAWN = { 70: 'table', 4: 'spring', 7: 'spring', 35: 'spring', 71: 'spring' };

const MATERIALS = {            // colours read off the assembly in Onshape
  print:    { c: 0x9cc3da, m: 0.0,  r: 0.52 }, graphite: { c: 0x55585c, m: 0.05, r: 0.55 },
  orange:   { c: 0xef8219, m: 0.0,  r: 0.50 }, tan:      { c: 0xe3bd93, m: 0.0,  r: 0.62 },
  yellow:   { c: 0xe0a93a, m: 0.0,  r: 0.50 }, maroon:   { c: 0x7d434b, m: 0.0,  r: 0.55 },
  navy:     { c: 0x27427e, m: 0.0,  r: 0.50 }, mast:     { c: 0x8ea6b3, m: 0.0,  r: 0.52 },
  arm:      { c: 0xc3c4c4, m: 0.0,  r: 0.46 }, servo:    { c: 0x1b1c1f, m: 0.15, r: 0.42 },
  steel:    { c: 0xb9bdc3, m: 0.95, r: 0.32 }, motor:    { c: 0x3a3d42, m: 0.55, r: 0.42 },
  camera:   { c: 0x17181a, m: 0.1,  r: 0.40 }, bristle:  { c: 0x2a2b2e, m: 0.0,  r: 0.70 },
};

// ------------------------------------------------------------------ read + split
function readSTL(file) {
  const raw = fs.readFileSync(file);
  const n = raw.readUInt32LE(80);
  if (raw.length !== 84 + n * 50) throw new Error('not a binary STL');
  const f = new Float32Array(n * 9);
  for (let i = 0; i < n; i += 1) for (let k = 0; k < 9; k += 1) f[i * 9 + k] = raw.readFloatLE(84 + i * 50 + 12 + k * 4);
  return f;
}
function splitRuns(f) {
  const n = f.length / 9;
  const bits = new Uint32Array(f.buffer);
  const ids = new Map();
  const vid = new Uint32Array(n * 3);
  for (let v = 0; v < n * 3; v += 1) {
    const key = `${bits[v * 3]},${bits[v * 3 + 1]},${bits[v * 3 + 2]}`;
    let id = ids.get(key);
    if (id === undefined) { id = ids.size; ids.set(key, id); }
    vid[v] = id;
  }
  const up = new Int32Array(n).map((_, i) => i);
  const find = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  const edge = new Map();
  for (let t = 0; t < n; t += 1) for (let e = 0; e < 3; e += 1) {
    const a = vid[t * 3 + e], b = vid[t * 3 + ((e + 1) % 3)];
    const key = Math.min(a, b) * ids.size + Math.max(a, b);
    const o = edge.get(key);
    if (o === undefined) edge.set(key, t); else up[find(t)] = find(o);
  }
  const runs = [];
  for (let t = 0; t < n; t += 1) {
    const r = find(t);
    if (!runs.length || runs[runs.length - 1].root !== r) runs.push({ root: r, a: t, b: t });
    runs[runs.length - 1].b = t + 1;
  }
  return runs;
}

const file = (process.argv[2] || '').replace(/^~/, process.env.HOME);
const f32 = readSTL(file);
let span = 0; for (const x of f32) span = Math.max(span, Math.abs(x));
const MM = span > 10 ? 10 : 1000;                       // exported in cm or in m
const runs = splitRuns(f32);
if (runs.length !== 94) throw new Error(`expected 94 parts, found ${runs.length}: the assembly has changed, re-check PARTS`);
for (const [r, [tris]] of Object.entries(PARTS)) if (tris && runs[r].b - runs[r].a !== tris) throw new Error(`part ${r} has ${runs[r].b - runs[r].a} triangles, expected ${tris}: re-check PARTS`);
for (let r = 0; r < 94; r += 1) if (!PARTS[r] && !DRAWN[r]) throw new Error(`part ${r} is not accounted for`);

const OFF = V(360.286, 20.8, 106.7166);                 // CAD -> machine frame
const soup = (r) => { const { a, b } = runs[r]; const o = new Float64Array((b - a) * 9); for (let i = 0; i < o.length; i += 3) { o[i] = f32[a * 9 + i] * MM + OFF.x; o[i + 1] = f32[a * 9 + i + 1] * MM + OFF.y; o[i + 2] = f32[a * 9 + i + 2] * MM + OFF.z; } return o; };

// ------------------------------------------------------------------- the arm axes
// The five horned servos are the same mesh, so any three matching corners give
// the exact rigid motion between them, and the pan servo's 14 mm bolt circle
// carries over to every other joint.
const corner = (r, i) => { const { a } = runs[r]; return V(f32[a * 9 + i * 3] * MM + OFF.x, f32[a * 9 + i * 3 + 1] * MM + OFF.y, f32[a * 9 + i * 3 + 2] * MM + OFF.z); };
const triad = (r, [i, j, k]) => { const p = corner(r, i), x = corner(r, j).sub(p).normalize(), z = x.clone().cross(corner(r, k).sub(p)).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(p); };
const PICK = [0, 9001, 20003];
const servoMotion = (r) => triad(r, PICK).multiply(triad(64, PICK).invert());
const PAN = V(247.933, -44.065, 0);
const shaft = V(247.933, -44.065, 65.148);
const axisOf = (r) => { const m = servoMotion(r); return { p: shaft.clone().applyMatrix4(m), d: V(0, 0, 1).transformDirection(m) }; };
const lift = axisOf(77), elbow = axisOf(9), flex = axisOf(40), grip = axisOf(65);

const h = lift.d.clone(); h.z = 0; h.normalize();
const fwd = V(-h.y, h.x, 0), lat = h.clone().negate();   // along the arm's reach, and to its left
const UP = V(0, 0, 1);
const inPlane = (p) => ({ x: p.clone().sub(PAN).dot(fwd), z: p.z });
const at = (x, z) => PAN.clone().addScaledVector(fwd, x).addScaledVector(UP, z);
// centres of each link's own horn bolt pattern. The CAD mates sit 0.8-1.8 mm off
// the shafts they belong on; seating each link here puts them back.
const SEAT = { upper: at(30.76, 119.16), fore: at(123.43, 190.83), wrist: at(240.51, 254.65) };
const L1 = Math.hypot(inPlane(elbow.p).x - 30.76, elbow.p.z - 119.16);
const L2 = Math.hypot(inPlane(flex.p).x - 123.43, flex.p.z - 190.83);
const dirU = at(inPlane(elbow.p).x, elbow.p.z).sub(SEAT.upper).normalize();
const dirF = at(inPlane(flex.p).x, flex.p.z).sub(SEAT.fore).normalize();
const g = grip.d.clone(), a = h.clone().cross(g).normalize(); if (a.z > 0) a.negate();
const c = g.clone().cross(a).normalize();
const kv = a.clone().cross(h);
// The roll servo's shaft is 19.6 mm across and 1.4 mm along from the wrist pivot.
// In the CAD the gripper's centre bore sits 7.9 mm away from it; on the real arm
// it is bolted to that shaft, so the gripper is measured from its own bore.
const bore = flex.p.clone().addScaledVector(h, -19.6 + 5.42).addScaledVector(kv, 1.4 + 5.80);
bore.addScaledVector(a, SEAT.wrist.clone().sub(bore).dot(a));
const frame = (o, x, y) => new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(o);
const jawSeat = grip.p.clone().addScaledVector(a, -0.64).addScaledVector(c, -0.84);
const inBore = (p) => { const d = p.clone().sub(bore); return [d.dot(a), d.dot(c), d.dot(g)]; };

// ------------------------------------------------------------- where bodies pivot
const HINGE = V(708.8, 50.3, 183.2), TILT = V(0, 36.25, 164.34), RISER = 15;
// As drawn the chute's square-cut head stands 2.6 mm proud of the platform once that has
// tipped 35 degrees, and sits 1.4 mm off its centre line: small parts slide into it and stop.
const CHUTE = [1.4, 0, -3];
const BIN_FRAMES = { 0: [-175, -302.7, -5.6], 1: [167.456, -294.4, 126.1], 2: [135, -208.1, 254.4], 3: [105, -79.9, 328.1], 4: [75, 69.5, 339.4], 5: [55, 196.1, 286.0], 6: [35, 292.4, 187.9] };
const FRAMES = {
  static: new THREE.Matrix4(), ramphead: new THREE.Matrix4(), turntable: new THREE.Matrix4(), pan: new THREE.Matrix4(),
  platform: new THREE.Matrix4().makeTranslation(TILT), door: new THREE.Matrix4().makeTranslation(HINGE),
  shoulder: frame(PAN, fwd, lat), upper: frame(SEAT.upper, dirU, lat), fore: frame(SEAT.fore, dirF, lat),
  wrist: frame(SEAT.wrist, a, lat), gripper: frame(bore, a, c), jaw: frame(jawSeat, a, c),
};
{ // the bucket door is drawn 0.3 degrees off level in the CAD; level it about its hinge
  const n = V(0.00576, 0, 0.99998); FRAMES.door.multiply(new THREE.Matrix4().makeRotationY(Math.atan2(n.x, n.z)));
}

// ------------------------------------------------------------------ gather bodies
const bodies = {};                                      // body -> material -> [soup in body frame]
const put = (body, mat, tri) => ((bodies[body] ||= {})[mat] ||= []).push(tri);
const into = (tri, m) => { const o = new Float64Array(tri.length), v = V(0, 0, 0); for (let i = 0; i < tri.length; i += 3) { v.set(tri[i], tri[i + 1], tri[i + 2]).applyMatrix4(m); o[i] = v.x; o[i + 1] = v.y; o[i + 2] = v.z; } return o; };
const fromGeom = (geo) => { const q = geo.index ? geo.toNonIndexed() : geo; return Float64Array.from(q.attributes.position.array); };

function cut(tri, tool) {
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(tri), 3)); geo.computeVertexNormals();
  const A = new Brush(geo), B = new Brush(tool.toNonIndexed()); for (const b of [A, B]) { b.geometry.deleteAttribute('uv'); b.updateMatrixWorld(); }
  const ev = new Evaluator(); ev.attributes = ['position', 'normal']; ev.useGroups = false; return fromGeom(ev.evaluate(A, B, SUBTRACTION).geometry);
}
const LIP = { y0: 14.7, y1: 85.9, top: 173 };           // the printed tongue that hangs over the bucket's mouth

for (const [r, [, body, mat, name]] of Object.entries(PARTS)) {
  if (body.startsWith('bin')) { if (body !== 'bin0') continue; const [ang, x, y] = BIN_FRAMES[0]; put('bin', mat, into(soup(r), new THREE.Matrix4().makeRotationZ((ang * Math.PI) / 180).setPosition(x, y, 4.37).invert())); continue; }
  let tri = soup(r); if (name === 'chute') for (let i = 0; i < tri.length; i += 1) tri[i] += CHUTE[i % 3];
  if (name === 'ramp camera arm') {                     // the CAD plate is solid under the lens: open it up
    const hole = new THREE.LatheGeometry([[0, 300], [14, 300], [10.5, 313], [10.5, 330], [0, 330]].map(([x, y]) => new THREE.Vector2(x, y)), 48); hole.rotateX(Math.PI / 2); hole.translate(0.83, 2.2, 0); tri = cut(tri, hole);
  }
  if (name === 'hopper') {                              // cut back the lip over the mouth to take a brush
    const slot = new THREE.BoxGeometry(12, LIP.y1 - LIP.y0 + 2, 30); slot.translate(554.8, (LIP.y0 + LIP.y1) / 2, LIP.top - 15); tri = cut(tri, slot);
  }
  put(body, mat, into(tri, FRAMES[body].clone().invert()));
}

{ // riser under the ramp head and its camera: as drawn, the chute lip is below the bin rims
  const s = new THREE.Shape(), t0 = Math.atan2(-Math.sqrt(95 ** 2 - 38 ** 2), 38);
  s.moveTo(38, 95 * Math.sin(t0)); s.absarc(0, 0, 95, t0, Math.PI - t0 + 0, false); s.lineTo(-38, -198); s.lineTo(38, -198); s.closePath();
  put('static', 'graphite', fromGeom(new THREE.ExtrudeGeometry(s, { depth: RISER, bevelEnabled: false, curveSegments: 96 })));
}
{ // The lip as drawn is solid and comes down flat on whatever is lying in the mouth, so the door
  // can never shut. A strip brush holds the pile back and lets the door close on the parts.
  const box = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return fromGeom(g); };
  put('static', 'graphite', box(551.2, 558.4, LIP.y0, LIP.y1, LIP.top - 4, LIP.top)); let k = 7; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647 - 0.5; };
  for (let row = 0; row < 4; row += 1) for (let y = LIP.y0 + 0.8 + (row % 2) * 0.5; y < LIP.y1 - 0.5; y += 1) {
    const x = 552.3 + row * 1.65, foot = V(x + rnd() * 0.5, y + rnd() * 0.3, LIP.top - 3.5), tip = V(x + rnd() * 2.2, y + rnd() * 1.6, 153.0 + rnd() * 0.8), len = foot.distanceTo(tip);
    const g = new THREE.CylinderGeometry(0.2, 0.24, len, 4, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), tip.clone().sub(foot).normalize())); g.translate((foot.x + tip.x) / 2, (foot.y + tip.y) / 2, (foot.z + tip.z) / 2); put('static', 'bristle', fromGeom(g));
  }
}
// spout on the bucket door: as drawn, parts drop down the gap between bucket and tray
const SPOUT = { len: 24, y0: 12.1 - HINGE.y, y1: 88.5 - HINGE.y, wall: 4, front: 551.5 - HINGE.x, floor: 152.58 - HINGE.z };   // flush with the inside of the door
{
  const { len, y0, y1, wall, front: x1, floor: z } = SPOUT, x0 = x1 - len;
  const slab = (pts, ya, yb) => { const sh = new THREE.Shape(pts.map(([x, zz]) => new THREE.Vector2(x, zz))); const e = new THREE.ExtrudeGeometry(sh, { depth: yb - ya, bevelEnabled: false }); e.rotateX(Math.PI / 2); e.translate(0, yb, 0); return fromGeom(e); };
  put('door', 'print', slab([[x0, z - 3.4], [x1 + 0.2, z - 6.4], [x1 + 0.2, z], [x0, z]], y0 - wall, y1 + wall));
  const rail = [[x0, z - 3.4], [x1 + 0.2, z - 6.4], [x1 + 0.2, z + 24], [x0, z + 10]];
  put('door', 'print', slab(rail, y0 - wall, y0)); put('door', 'print', slab(rail, y1, y1 + wall));
}

// ----------------------------------------------- weld, simplify, smooth, quantise
await MeshoptSimplifier.ready;
function finish(list, tolerance) {
  const total = list.reduce((n, t) => n + t.length, 0); const pos = [], ids = new Map(), idx = new Uint32Array(total / 3); let k = 0;
  for (const t of list) for (let i = 0; i < t.length; i += 3) {
    const key = `${Math.round(t[i] * 500)},${Math.round(t[i + 1] * 500)},${Math.round(t[i + 2] * 500)}`; let id = ids.get(key);
    if (id === undefined) { id = ids.size; ids.set(key, id); pos.push(t[i], t[i + 1], t[i + 2]); } idx[k++] = id;
  }
  const P = Float32Array.from(pos); let I = idx.filter((_, i) => { const t = i - (i % 3); return idx[t] !== idx[t + 1] && idx[t + 1] !== idx[t + 2] && idx[t] !== idx[t + 2]; });
  if (tolerance) [I] = MeshoptSimplifier.simplify(I, P, 3, 0, tolerance, ['ErrorAbsolute']);
  const nT = I.length / 3, fn = new Float32Array(I.length), area = new Float32Array(nT), touch = Array.from({ length: P.length / 3 }, () => []);
  for (let t = 0; t < nT; t += 1) {
    const p = [0, 1, 2].map((q) => V(P[I[t * 3 + q] * 3], P[I[t * 3 + q] * 3 + 1], P[I[t * 3 + q] * 3 + 2])); const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])); area[t] = n.length() / 2; n.normalize(); fn.set([n.x, n.y, n.z], t * 3);
    for (let q = 0; q < 3; q += 1) touch[I[t * 3 + q]].push(t);
  }
  const op = [], on = [], oi = new Uint32Array(I.length), seen = new Map(), CREASE = Math.cos((32 * Math.PI) / 180);
  for (let i = 0; i < I.length; i += 1) {
    const t = Math.floor(i / 3), v = I[i], n = V(0, 0, 0);
    for (const u of touch[v]) if (fn[t * 3] * fn[u * 3] + fn[t * 3 + 1] * fn[u * 3 + 1] + fn[t * 3 + 2] * fn[u * 3 + 2] > CREASE) n.add(V(fn[u * 3], fn[u * 3 + 1], fn[u * 3 + 2]).multiplyScalar(area[u]));
    n.normalize(); const key = `${v},${Math.round(n.x * 400)},${Math.round(n.y * 400)},${Math.round(n.z * 400)}`; let id = seen.get(key);
    if (id === undefined) { id = op.length / 3; seen.set(key, id); op.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); on.push(n.x, n.y, n.z); } oi[i] = id;
  }
  return { p: op, n: on, i: oi };
}
const bin = [], gltf = { asset: { version: '2.0', generator: 'autosort build-machine' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{}] };
let bytes = 0; const view = (arr, target, stride) => { const pad = (4 - (bytes % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); bytes += pad; } const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); gltf.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: b.length, target, ...(stride ? { byteStride: stride } : {}) }); bin.push(b); bytes += b.length; return gltf.bufferViews.length - 1; };
const matIndex = {}; const lin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
for (const [name, m] of Object.entries(MATERIALS)) { matIndex[name] = gltf.materials.length; gltf.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [lin(m.c >> 16), lin((m.c >> 8) & 255), lin(m.c & 255), 1], metallicFactor: m.m, roughnessFactor: m.r } }); }
const FINE = { servo: 0.09, camera: 0.05, arm: 0.045, bristle: 0 }; let tris = 0; const report = [];
for (const [body, mats] of Object.entries(bodies)) {
  const parts = Object.entries(mats).map(([m, l]) => [m, finish(l, FINE[m] ?? 0.012)]); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const [, q] of parts) for (let i = 0; i < q.p.length; i += 1) { lo[i % 3] = Math.min(lo[i % 3], q.p[i]); hi[i % 3] = Math.max(hi[i % 3], q.p[i]); }
  const mid = lo.map((x, i) => (x + hi[i]) / 2), half = Math.max(...lo.map((x, i) => (hi[i] - x) / 2)) || 1; const prims = []; let nt = 0;
  for (const [m, q] of parts) {
    const n = q.p.length / 3, ip = new Int16Array(n * 4), inn = new Int16Array(n * 4); for (let i = 0; i < n; i += 1) for (let k = 0; k < 3; k += 1) { ip[i * 4 + k] = Math.round(((q.p[i * 3 + k] - mid[k]) / half) * 32767); inn[i * 4 + k] = Math.round(q.n[i * 3 + k] * 32767); }
    const mn = [32767, 32767, 32767], mx = [-32767, -32767, -32767]; for (let i = 0; i < n; i += 1) for (let k = 0; k < 3; k += 1) { mn[k] = Math.min(mn[k], ip[i * 4 + k]); mx[k] = Math.max(mx[k], ip[i * 4 + k]); }
    const A = gltf.accessors.length; gltf.accessors.push({ bufferView: view(ip, 34962, 8), componentType: 5122, normalized: true, count: n, type: 'VEC3', min: mn, max: mx }, { bufferView: view(inn, 34962, 8), componentType: 5122, normalized: true, count: n, type: 'VEC3' });
    const ix = n < 65536 ? Uint16Array.from(q.i) : q.i; gltf.accessors.push({ bufferView: view(ix, 34963), componentType: n < 65536 ? 5123 : 5125, count: ix.length, type: 'SCALAR' });
    prims.push({ attributes: { POSITION: A, NORMAL: A + 1 }, indices: A + 2, material: matIndex[m] }); nt += q.i.length / 3;
  }
  gltf.meshes.push({ name: body, primitives: prims }); gltf.nodes.push({ name: `${body}-mesh`, mesh: gltf.meshes.length - 1, translation: mid, scale: [half, half, half] }); gltf.nodes.push({ name: body, children: [gltf.nodes.length - 1] }); gltf.scenes[0].nodes.push(gltf.nodes.length - 1); tris += nt; report.push(`${body} ${nt}`);
}
gltf.buffers[0].byteLength = bytes; let js = Buffer.from(JSON.stringify(gltf)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]); const bb = Buffer.concat([...bin, Buffer.alloc((4 - (bytes % 4)) % 4)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + bb.length, 8); const ch = (n, t) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(t, 4); return b; };
fs.writeFileSync(path.join(HERE, '../assets/machine.glb'), Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(bb.length, 0x004e4942), bb]));

// ------------------------------------------------- fingertip pads, jaw closed angle
const verts = (body) => { const o = []; for (const l of Object.values(bodies[body])) for (const t of l) for (let i = 0; i < t.length; i += 3) o.push([t[i], t[i + 1], t[i + 2]]); return o; };
const J = inBore(grip.p); const fixedTip = Math.max(...verts('gripper').map((p) => p[0]));
// inner face of the fixed finger over the last 9 mm: normal is -c, so it is the smallest y there
const padVerts = verts('gripper').filter((p) => p[0] > fixedTip - 9 && Math.abs(p[2]) < 5); const pad = Math.min(...padVerts.map((p) => p[1]));
const jawV = verts('jaw').filter((p) => p[0] > 60);
const jawTouch = (q) => { let m = -1e9; for (const p of jawV) { const x = J[0] + p[0] * Math.cos(q) - p[1] * Math.sin(q), y = J[1] + p[0] * Math.sin(q) + p[1] * Math.cos(q); if (x > fixedTip - 9.5) m = Math.max(m, y); } return m; };
let q0 = 0, q1 = 1; for (let i = 0; i < 60; i += 1) { const m = (q0 + q1) / 2; if (jawTouch(m) < pad) q0 = m; else q1 = m; }
const r3 = (x) => +x.toFixed(3);
// Convex shells the physics uses for the gripper: each finger, and the body behind them.
const { ConvexHull } = await import('three/addons/math/ConvexHull.js');
const shell = (pts, cap) => {                            // hull corners, thinned to at most `cap`
  let grid = 0.5, out;
  do {
    const seen = new Map(); for (const p of pts) seen.set(p.map((x) => Math.round(x / grid)).join(), p);
    const hull = new ConvexHull().setFromPoints([...seen.values()].map((p) => V(...p))); const keep = new Map();
    for (const f of hull.faces) { let e = f.edge; do { const q = e.head().point; keep.set(`${q.x},${q.y},${q.z}`, [r3(q.x), r3(q.y), r3(q.z)]); e = e.next; } while (e !== f.edge); }
    out = [...keep.values()]; grid *= 1.25;
  } while (out.length > cap); return out;
};
const G = verts('gripper'), K = verts('jaw'), Wr = verts('wrist'), Fo = verts('fore');
const hulls = { finger: shell(G.filter((p) => p[0] > 124), 40), palm: shell(G.filter((p) => p[0] < 126), 40), jaw: shell(K.filter((p) => p[0] > 34), 40), knuckle: shell(K.filter((p) => p[0] < 36), 30), wrist: shell(Wr, 40), fore: shell(Fo, 40), upper: shell(verts('upper'), 40), shoulder: shell(verts('shoulder'), 40) };
const band = (pts, lo, hi, test) => { const q = pts.filter((p) => p[0] >= lo && p[0] <= hi && test(p)); return [Math.min(...q.map((p) => p[2])), Math.max(...q.map((p) => p[2]))].map(r3); };
console.log('fixed pad width by distance from the tip:', [[0, 3], [3, 6], [6, 9], [9, 14], [14, 20]].map(([a0, a1]) => band(G, fixedTip - a1, fixedTip - a0, (p) => p[1] < pad + 6).join('..')).join('  '));
console.log('jaw pad width:', [[0, 3], [3, 6], [6, 9], [9, 14]].map(([a0, a1]) => band(K, 82.657 - a1, 82.657 - a0, () => true).join('..')).join('  ')); const lv = (m) => [m.x, m.y, m.z].map(r3);
const rollCAD = Math.atan2(c.dot(a.clone().cross(lat)), c.dot(lat));
const data = {
  arm: { pan: [r3(PAN.x), r3(PAN.y)], lift: [r3(inPlane(lift.p).x), r3(lift.p.z)], L1: r3(L1), L2: r3(L2), tool: r3(fixedTip), jaw: J.map(r3), pad: r3(pad), jawTip: r3(Math.max(...jawV.map((p) => p[0]))), closed: r3(q0),
    cad: { pan: r3(deg(Math.atan2(fwd.y, fwd.x))), upper: r3(deg(Math.atan2(dirU.z, dirU.dot(fwd)))), fore: r3(deg(Math.atan2(dirF.z, dirF.dot(fwd)))), approach: r3(deg(Math.atan2(a.z, a.dot(fwd)))), roll: r3(deg(rollCAD)) } },
  hinge: lv(HINGE), tilt: lv(TILT), riser: RISER, chute: CHUTE, spout: SPOUT, hulls,
};
fs.writeFileSync(path.join(HERE, '../src/machine-data.js'), `// Written by tools/build-machine.mjs from the Onshape assembly. Do not edit.\n// Millimetres and radians unless a name says otherwise.\nexport default ${JSON.stringify(data, null, 2)};\n`);
console.log(`${tris} triangles, ${(fs.statSync(path.join(HERE, '../assets/machine.glb')).size / 1e6).toFixed(2)} MB\n${report.join(', ')}`); console.log(JSON.stringify(data.arm)); console.log('hull corners', Object.entries(hulls).map(([k, v]) => `${k} ${v.length}`).join(', '));
