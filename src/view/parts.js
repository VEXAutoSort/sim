// The VEX hardware as it looks: threads, star-drive heads, knurls, gear teeth. Each
// kind is built once, along its own z axis like the physics shapes, and instanced.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2, IN = 25.4;
const MAT = {
  zinc: { color: 0xb9bdc3, metalness: 1, roughness: 0.27 }, thread: { color: 0x9a9ea5, metalness: 1, roughness: 0.38 },
  alu: { color: 0xd3d6da, metalness: 1, roughness: 0.38 }, collar: { color: 0x9da1a7, metalness: 1, roughness: 0.33 },
  dark: { color: 0x1c1d20, metalness: 0.4, roughness: 0.6 }, nylon: { color: 0xe6e3d8, metalness: 0, roughness: 0.46 },
  ring: { color: 0xe9e9e4, metalness: 0, roughness: 0.5 }, black: { color: 0x26272a, metalness: 0, roughness: 0.5 },
  gear: { color: 0x2b7d50, metalness: 0, roughness: 0.42 }, bearing: { color: 0x3a3d43, metalness: 0, roughness: 0.48 },
};

// --- shapes ----------------------------------------------------------------------
const pts = (list) => list.map(([x, y]) => new THREE.Vector2(x, y));
const circle = (r, n = 32, rev = false) => { if (plain) n = Math.max(8, Math.round(n * 0.4)); const o = []; for (let i = 0; i < n; i += 1) { const a = ((rev ? -i : i) / n) * TAU; o.push([r * Math.cos(a), r * Math.sin(a)]); } return o; };
const hexagon = (af, rev = false) => { const r = af / Math.sqrt(3), o = []; for (let i = 0; i < 6; i += 1) { const a = ((rev ? -i : i) * TAU) / 6; o.push([r * Math.cos(a), r * Math.sin(a)]); } return o; };
const square = (w, c = 0) => (c ? [[-w + c, -w], [-w, -w + c], [-w, w - c], [-w + c, w], [w - c, w], [w, w - c], [w, -w + c], [w - c, -w]] : [[-w, -w], [-w, w], [w, w], [w, -w]]);
const move = (list, dx, dy) => list.map(([x, y]) => [x + dx, y + dy]);
// profile [radius, z] spun about z
function spin(profile, n = 32, smooth = true) {
  if (plain) n = Math.max(10, Math.round(n * 0.4));
  const g = new THREE.LatheGeometry(pts(profile), n); g.rotateX(Math.PI / 2); g.scale(1, 1, 1);
  return smooth ? g : flat(g);
}
const flat = (g) => { const q = g.index ? g.toNonIndexed() : g; q.computeVertexNormals(); return q; };
// outline with holes, standing from z0 to z1, edges broken by `c`
function plate(outline, holes, z0, z1, c = 0.25, seg = 1) {
  if (plain) c = 0;
  const s = new THREE.Shape(pts(outline)); for (const h of holes) s.holes.push(new THREE.Path(pts(h)));
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * c, bevelEnabled: c > 0, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: seg, steps: 1 }); g.translate(0, 0, z0 + c); return g;
}
// A 60-degree helical thread from z0 to z1. Inside threads face the axis.
let plain = false;                                        // true while building the light versions for the wide view
function thread(major, pitch, z0, z1, { inside = false, n = 14, lead = 0.5, tail = 0 } = {}) {
  if (plain) { const g = new THREE.CylinderGeometry(major / 2 - pitch * 0.26, major / 2 - pitch * 0.26, z1 - z0, 8, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, (z0 + z1) / 2); if (inside) { g.index.array.reverse(); const m = g.attributes.normal; for (let i = 0; i < m.count * 3; i += 1) m.array[i] *= -1; } return g; }
  const depth = pitch * 0.58, per = inside ? 2 : 3, rows = Math.max(2, Math.round(((z1 - z0) / pitch) * per)), R = major / 2, pos = [], idx = [];
  for (let i = 0; i <= rows; i += 1) for (let k = 0; k <= n; k += 1) {
    const z = z0 + ((z1 - z0) * i) / rows, a = (k / n) * TAU; let u = (z / pitch - k / n) % 1; if (u < 0) u += 1;
    const tri = 1 - Math.abs(2 * u - 1), cut = Math.min(1, Math.max(0, 1 - (z - z0) / lead)) * depth * 0.9; let r = inside ? R - depth * tri * 0.8 : R - depth * (1 - tri) - cut; if (tail && z > z1 - tail) r = R - depth * 0.5;
    pos.push(r * Math.cos(a), r * Math.sin(a), z);
  }
  for (let i = 0; i < rows; i += 1) for (let k = 0; k < n; k += 1) { const a = i * (n + 1) + k, b = a + 1, c = a + n + 1, d = c + 1; if (inside) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const disc = (r, z, up = true, n = 32, hole = 0) => { const g = hole ? new THREE.RingGeometry(hole, r, n) : new THREE.CircleGeometry(r, n); if (!up) g.rotateX(Math.PI); g.translate(0, 0, z); return g; };
const star = (r, n = 6, k = 0.17) => { const o = []; for (let i = 0; i < n * 8; i += 1) { const a = (i / (n * 8)) * TAU; o.push([r * (1 - k + k * Math.cos(n * a)) * Math.cos(a), r * (1 - k + k * Math.cos(n * a)) * Math.sin(a)]); } return o; };

// 20-degree involute teeth, near enough, for a 24 diametral pitch gear
function toothed(teeth) {
  const pr = (teeth / 24 / 2) * IN, or = pr + IN / 24 - 0.1, rr = pr - (1.2 * IN) / 24, br = pr * Math.cos(20 / 57.2958), o = [], half = Math.PI / (2 * teeth), inv = (r) => { const c = Math.min(1, br / r), a = Math.acos(c); return Math.tan(a) - a; }, at = half + inv(pr);
  for (let t = 0; t < teeth; t += 1) {
    const a = (t / teeth) * TAU, side = [], k = plain ? 1 : 4; for (let i = 0; i <= k; i += 1) { const r = Math.max(br, rr) + ((or - Math.max(br, rr)) * i) / k; side.push([r, at - inv(r)]); }
    o.push([rr, a - Math.min(at, (Math.PI / teeth) * 0.86)]); for (const [r, w] of side) o.push([r, a - w]); for (const [r, w] of side.slice().reverse()) o.push([r, a + w]); o.push([rr, a + Math.min(at, (Math.PI / teeth) * 0.86)]);
  }
  return { outline: o.map(([r, a]) => [r * Math.cos(a), r * Math.sin(a)]), root: rr };
}

// --- one builder per look: returns [[material, geometry], ...] -------------------------
const LOOKS = {
  screw({ shank, head, headH, len }) {
    const L = len + headH, z = L / 2 - headH, r = head / 2, socket = 1.62;
    return [
      ['thread', thread(shank, IN / 32, -L / 2, z, { lead: 0.9, tail: 0.5 })], ['thread', disc(shank / 2 - 0.9, -L / 2, false, 18)],
      ['zinc', spin([[shank / 2 - 0.3, z], [r - 0.12, z], [r, z + 0.12], [r, z + headH * 0.3], [r * 0.965, z + headH * 0.5], [r * 0.87, z + headH * 0.72], [r * 0.73, z + headH * 0.88], [r * 0.55, z + headH * 0.98], [socket + 0.12, z + headH]], 36)],
      ['zinc', plateTop(circle(socket + 0.12, 36), star(1.5), z + headH)], ['dark', wall(star(1.5), z + headH - 1.35, z + headH)], ['dark', face(star(1.5), z + headH - 1.35)],
    ];
  },
  keps({ af, h }) {
    const b = -h / 2, t = h / 2, teeth = []; for (let i = 0; i < 40; i += 1) { const a = (i / 40) * TAU, r = i % 4 < 2 ? af / 2 + 0.42 : af / 2 - 0.45; teeth.push([r * Math.cos(a), r * Math.sin(a)]); }
    return [['zinc', nutBody(af, 4.17, b + 0.75, t)], ['zinc', flat(plate(teeth, [circle(2.5, 20, true)], b, b + 0.62, 0.08))], ['thread', thread(4.3, IN / 32, b, t, { inside: true, n: 12, lead: 0.01 })]];
  },
  nylock({ af, h }) {
    const b = -h / 2, t = h / 2, s = t - 1.7;
    return [['zinc', nutBody(af, 4.17, b, s)], ['zinc', spin([[af / 2 - 0.35, s - 0.1], [af / 2 - 0.42, t - 0.55], [af / 2 - 0.85, t - 0.12], [af / 2 - 1.25, t], [af / 2 - 1.45, t - 0.1]], 32)],
      ['ring', spin([[af / 2 - 1.4, t - 0.18], [2.35, t - 0.3], [2.0, t - 0.5], [2.0, t - 1.6]], 28)], ['thread', thread(4.3, IN / 32, b, s, { inside: true, n: 12, lead: 0.01 })]];
  },
  nylon({ d, h }) { return [['nylon', tube(d / 2, 2.35, h, 0.3)]]; },
  black({ d, h }) { return [['black', tube(d / 2, 2.7, h, 0.35)]]; },
  standoff({ af, h }) {
    const t = h / 2, hole = 1.95, deep = Math.min(9, h * 0.42), end = (up) => [['thread', thread(hole * 2 + 0.3, IN / 32, up ? t - deep : -t, up ? t : -t + deep, { inside: true, n: 12, lead: 0.01 })], ['dark', disc(hole, up ? t - deep : -t + deep, up, 14)]];
    return [['alu', nutBody(af, hole * 2 + 0.25, -t, t, 0.3)], ...end(true), ...end(false)];
  },
  collar({ d, h }) {
    const set = new THREE.CylinderGeometry(1.9, 1.9, 0.5, 20); set.translate(0, d / 2 - 0.15, 0); const key = new THREE.CylinderGeometry(0.95, 0.95, 0.1, 6); key.translate(0, d / 2 + 0.13, 0);
    return [['collar', tube(d / 2, 3.1, h, 0.6, 48)], ['dark', set], ['zinc', key]];
  },
  gear({ d, h }, { teeth }) {
    const { outline, root } = toothed(teeth), z = h / 2, bore = square(1.65, 0.25);
    if (teeth <= 14) return [['gear', flat(plate(outline, [bore], -z, z, 0.25))]];
    const rim = root - 2.0, hub = teeth > 30 ? 6.4 : 5.2, holes = [bore]; const n = teeth > 30 ? 6 : 0, at = (rim + hub) / 2; for (let i = 0; i < n; i += 1) { const a = ((i + 0.5) / n) * TAU; holes.push(move(circle(2.05, 16, true), at * Math.cos(a), at * Math.sin(a))); }
    return [['gear', flat(plate(outline, [circle(rim, 48, true)], -z, z, 0.25))], ['gear', flat(plate(circle(rim + 0.4, 48), holes, -z + 1.7, z - 1.7, 0))], ['gear', flat(plate(circle(hub, 28), [bore], -z, z, 0.25))]];
  },
  bearing({ x, y, z }) {
    const X = x / 2, Y = y / 2, c = 1.3, o = []; for (const [cx, cy, a0] of [[X - c, Y - c, 0], [-X + c, Y - c, 1], [-X + c, -Y + c, 2], [X - c, -Y + c, 3]]) for (let i = 0; i <= 5; i += 1) { const a = ((a0 + i / 5) * Math.PI) / 2; o.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]); }
    return [['bearing', flat(plate(o, [circle(3.2, 28, true), move(circle(2.15, 20, true), -12.7, 0), move(circle(2.15, 20, true), 12.7, 0)], -z / 2, z / 2, 0.3))]];
  },
};
// hex prism with its corners taken off by a cone at each end, and a round hole
function nutBody(af, hole, z0, z1, c = 0.55) {
  const R = af / Math.sqrt(3), n = plain ? 12 : 48, rows = [], idx = [], pos = []; const at = (a) => { const s = ((a % (TAU / 6)) + TAU / 6) % (TAU / 6) - TAU / 12; return af / 2 / Math.cos(s); };
  const lim = (r) => Math.max(0, ((r - af / 2) / (R - af / 2)) * c);
  rows.push((a) => [hole / 2, z0], (a) => [af / 2 - 0.05, z0], (a) => [at(a), z0 + 0.06 + lim(at(a))], (a) => [at(a), z1 - 0.06 - lim(at(a))], (a) => [af / 2 - 0.05, z1], (a) => [hole / 2, z1]);
  for (const row of rows) for (let k = 0; k <= n; k += 1) { const a = (k / n) * TAU, [r, z] = row(a); pos.push(r * Math.cos(a), r * Math.sin(a), z); }
  for (let i = 0; i < rows.length - 1; i += 1) for (let k = 0; k < n; k += 1) { const a = i * (n + 1) + k, b = a + 1, d = a + n + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return flat(g);
}
const tube = (R, r, h, c, n = 36) => spin([[r, -h / 2 + c * 0.6], [r + c * 0.6, -h / 2], [R - c, -h / 2], [R - c * 0.3, -h / 2 + c * 0.3], [R, -h / 2 + c], [R, h / 2 - c], [R - c * 0.3, h / 2 - c * 0.3], [R - c, h / 2], [r + c * 0.6, h / 2], [r, h / 2 - c * 0.6], [r, -h / 2 + c * 0.6]], n);
const face = (outline, z) => { const g = new THREE.ShapeGeometry(new THREE.Shape(pts(outline))); g.translate(0, 0, z); return g; };
const plateTop = (outline, hole, z) => { const s = new THREE.Shape(pts(outline)); s.holes.push(new THREE.Path(pts(hole.slice().reverse()))); const g = new THREE.ShapeGeometry(s); g.translate(0, 0, z); return g; };
const wall = (outline, z0, z1) => { const pos = [], n = outline.length; for (let i = 0; i < n; i += 1) { const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % n]; pos.push(ax, ay, z0, ax, ay, z1, bx, by, z0, bx, by, z0, ax, ay, z1, bx, by, z1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };

const materials = {};
const material = (name) => (materials[name] ||= new THREE.MeshStandardMaterial({ ...MAT[name], envMapIntensity: 1 }));

// one merged geometry per type, one group per material
export function buildPart(type, light = false) {
  plain = light; const by = new Map(); for (const [m, g] of LOOKS[type.look](type.shape, type)) { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); (by.get(m) || by.set(m, []).get(m)).push(q); }
  const names = [...by.keys()], merged = names.map((m) => mergeGeometries(by.get(m))), geometry = mergeGeometries(merged, true);
  geometry.computeBoundingSphere(); plain = false; return { geometry, materials: names.map(material) };
}
