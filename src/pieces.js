// The VEX hardware in the bucket. Every part is modelled along its own z axis.
// Dimensions are the published ones the classifier's table is built from:
// #8-32 fasteners, 1/4" hex standoffs, 24 diametral pitch gears.
import { PI, cos, sin } from './detmath.js';

const IN = 25.4;
// Densities are drawn in toward each other. How a part falls, slides and rolls does not
// depend on them, but a solver lets steel press nylon into the floor if they differ sevenfold.
const steel = 3.6, alu = 2.4, nylon = 2.0, plastic = 2.0;
const screw = (n, w) => ({ cat: 'screw', name: `Screw ${n}"`, w, rho: steel, mu: 0.33, look: 'screw', shape: { k: 'screw', shank: 4.17, head: 6.6, headH: 2.3, len: n * IN } });
const standoff = (n, w) => ({ cat: 'standoff', name: `Standoff ${n}"`, w, rho: alu, mu: 0.33, look: 'standoff', shape: { k: 'hex', af: 6.35, h: n * IN } });
const disc = (cat, name, look, d, h, w, rho, extra = {}) => ({ cat, name, w, rho, mu: 0.3, look, shape: { k: 'cyl', d, h }, ...extra });

export const TYPES = [
  screw(0.25, 5), screw(0.375, 8), screw(0.5, 15), screw(0.75, 13), screw(1, 11), screw(1.25, 7), screw(1.5, 5),
  { cat: 'nut', name: 'Keps nut', w: 26, rho: steel, mu: 0.33, look: 'keps', shape: { k: 'hex', af: 8.73, h: 4.0 } },
  { cat: 'nut', name: 'Nylock nut', w: 24, rho: 3.4, mu: 0.33, look: 'nylock', shape: { k: 'hex', af: 8.73, h: 5.8 } },
  disc('spacer', 'Nylon spacer 1/4"', 'nylon', 9.52, 6.35, 14, nylon), disc('spacer', 'Nylon spacer 1/2"', 'nylon', 9.52, 12.7, 9, nylon),
  disc('spacer', 'Nylon spacer, wide', 'nylon', 12.7, 6.35, 6, nylon),
  disc('spacer', 'Spacer 4.6 mm', 'black', 10.2, 4.6, 9, nylon), disc('spacer', 'Spacer 8 mm', 'black', 10.2, 8.0, 7, nylon),
  standoff(0.5, 8), standoff(0.75, 6), standoff(1, 7), standoff(1.5, 4), standoff(2, 2),
  disc('collar', 'Shaft collar', 'collar', 19.25, 8.9, 15, 2.6, { mu: 0.33 }),
  disc('gear', 'Gear 12T', 'gear', 14.82, 9.5, 6, plastic, { teeth: 12 }), disc('gear', 'Gear 24T', 'gear', 27.52, 6.35, 4, plastic, { teeth: 24 }),
  disc('gear', 'Gear 36T', 'gear', 40.22, 6.35, 4, plastic, { teeth: 36 }),
  { cat: 'other', name: 'Flat bearing', w: 10, rho: plastic, mu: 0.3, look: 'bearing', shape: { k: 'box', x: 38.1, y: 12.7, z: 4.8 } },
];

const ring = (r, n, z, o, turn = 0) => { for (let i = 0; i < n; i += 1) { const a = turn + (i * 2 * PI) / n; o.push([r * cos(a), r * sin(a), z]); } };
// corners of the part, for its outline on the tray and its extent along any line
export function corners(t) {
  const s = t.shape, o = [];
  if (s.k === 'hex') for (const z of [-s.h / 2, s.h / 2]) ring(s.af / Math.sqrt(3), 6, z, o);
  if (s.k === 'cyl') for (const z of [-s.h / 2, s.h / 2]) ring(s.d / 2, 16, z, o);
  if (s.k === 'box') for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) o.push([(x * s.x) / 2, (y * s.y) / 2, (z * s.z) / 2]);
  if (s.k === 'screw') { const L = s.len + s.headH; ring(s.shank / 2, 8, -L / 2, o); ring(s.shank / 2, 8, L / 2 - s.headH, o); for (const z of [L / 2 - s.headH, L / 2]) ring(s.head / 2, 10, z, o); }
  return o;
}
for (const t of TYPES) { t.points = corners(t); t.size = Math.max(...t.points.map((p) => Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]))) * 2; }

export const bucketful = () => TYPES.flatMap((t) => Array.from({ length: t.w }, () => t));
