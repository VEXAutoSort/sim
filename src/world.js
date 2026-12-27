// Every piece in the machine, and what happens to it.
//
// A piece is in exactly one state at a time:
//
//   bucket    waiting, not drawn
//   falling   tipped out of the bucket, in the air above the tray
//   tray      lying on the tray, pushed around by the shake
//   held      in the gripper
//   ramp      set down on the ramp deck, waiting to be measured
//   sliding   the ramp has tilted and it is on its way to the lip
//   dropping  off the lip, in the air above a bin
//   binned    settled in the heap
//
// The tray is solved in two dimensions, which is what it really is: flat
// pieces on a flat surface, separated by a vibration. Everything in the air is
// ballistic. Nothing here is tuned to make the machine look good -- the shake
// amplitude, the dose and the dwell are the numbers in config.yaml.

import * as THREE from 'three';
import { CONFIG, ROW_WEIGHT } from './config.js';
import { CATALOG, match } from './catalog.js';
import { buildPart, materials } from './geometry.js';
import {
  TRAY, RAMP, BIN, BUCKET, PIVOT, binAt, binPos, trayPoint, TRAY_LONG, TRAY_ACROSS,
} from './layout.js';

const G = 9810;                 // mm/s^2
const SPREAD = 4.0;             // mm of daylight the shake opens between pieces
const TOUCHING = 0.4;           // closer than this and they come up as one
const COLS = 9, ROWS = 6;       // how finely a bin's heap is tracked
const D2R = Math.PI / 180;

// How the silhouette of each family measures, beyond its length and width.
// These are the values the catalog rows were written against.
const FAMILY_SHAPE = {
  gear:   { extent: 0.78, circularity: 0.72, solidity: 0.95, holes: 0 },
  hex:    { extent: 0.97, circularity: null, solidity: 0.99, holes: 0 },
  hexEnd: { extent: 0.83, circularity: 0.90, solidity: 0.99, holes: 1 },
  nut:    { extent: 0.75, circularity: 0.89, solidity: 0.99, holes: 1 },
  washer: { extent: 0.785, circularity: 1.00, solidity: 1.00, holes: 1 },
  tube:   { extent: 0.95, circularity: null, solidity: 0.99, holes: 0 },
  collar: { extent: 0.78, circularity: 0.88, solidity: 0.98, holes: 0 },
  screw:  { extent: 0.68, circularity: null, solidity: 0.95, holes: 0 },
};

const rectCircularity = (l, w) => (Math.PI * l * w) / ((l + w) * (l + w));

export class World {
  constructor(seed = 1) {
    this.rng = mulberry(seed);
    this.M = materials();
    this.group = new THREE.Group();
    this.pieces = [];
    this.binHeights = {};
    this.build();
  }

  // --- setup ------------------------------------------------------------------
  build() {
    // Draw a bucket's worth from the real mix, then pick a catalog row inside
    // the chosen label. Standoffs come up as "on end" according to how stubby
    // they are, which is what puts them in the reject bin.
    const byLabel = {};
    for (const e of CATALOG) (byLabel[e.label] ||= []).push(e);

    // Draw the bucket stratified rather than independently, so a run really
    // does hold 30 per cent screws and 5 per cent gears instead of whatever
    // one seed happened to produce.
    const rows = [];
    for (const [label, share] of Object.entries(CONFIG.mix)) {
      const n = Math.round(share * CONFIG.run.targetPieces);
      const choices = byLabel[label];
      const flats = label === 'standoff'
        ? choices.filter((e) => e.solid.family === 'hex') : choices;
      const onEnd = choices.find((e) => e.solid.family === 'hexEnd');
      const weights = flats.map((x) => ROW_WEIGHT[x.name] ?? 1);
      for (let i = 0; i < n; i += 1) {
        const e = pick(this.rng, flats, weights);
        // a stubby standoff is about as happy on its end as on a flat, and on
        // its end it measures the same as a low-profile nut, so it is rejected
        if (onEnd && this.rng() < 1 / (1 + e.solid.len / e.solid.across)) rows.push(onEnd);
        else rows.push(e);
      }
    }
    shuffle(this.rng, rows);

    // one InstancedMesh per catalog row
    this.meshes = new Map();
    const counts = new Map();
    for (const r of rows) counts.set(r, (counts.get(r) || 0) + 1);
    for (const [row, n] of counts) {
      const { geom, restZ } = buildPart(row.solid);
      const mesh = new THREE.InstancedMesh(geom, this.M[row.solid.mat], n);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = n;
      this.meshes.set(row, { mesh, restZ, next: 0 });
      this.group.add(mesh);
    }

    const dummy = new THREE.Object3D();
    this.dummy = dummy;

    for (const row of rows) {
      const slot = this.meshes.get(row);
      const p = {
        row,
        slot: slot.next++,
        restZ: slot.restZ,
        state: 'bucket',
        // tray coordinates: u along the long axis, v across it
        u: 0, v: 0, yaw: 0, vu: 0, vv: 0, vyaw: 0,
        x: 0, y: 0, z: -9999, vx: 0, vy: 0, vz: 0,
        pitch: 0, roll: 0, spin: 0,
        r: Math.hypot(row.dims.length_mm, row.dims.width_mm) / 2,   // for walls
        hl: row.dims.length_mm / 2,
        hw: row.dims.width_mm / 2,
      };
      this.pieces.push(p);
    }
    this.fillBucket();
  }

  // Heap the untouched pieces inside the hopper, so the machine starts loaded
  // rather than empty. Positions are in the bucket's own frame; draw() carries
  // them through whatever angle the bucket is tipped to.
  // Heap the untouched pieces inside the hopper. Offsets are kept relative to
  // the trunnion, so tipping is one rotation about it and the pieces ride round
  // with the walls instead of falling through the table.
  fillBucket() {
    const cols = 6, rows = 5;
    const h = new Float32Array(cols * rows);
    let i = 0;
    for (const p of this.pieces) {
      const cx = i % cols, cy = Math.floor(i / cols) % rows;
      i += 1;
      const cell = cy * cols + cx;
      // a piece has to fit between the walls, which matters for an 84 tooth gear
      const lx = Math.max(0, BUCKET.inner.w / 2 - p.r);
      const ly = Math.max(0, BUCKET.inner.l / 2 - p.r);
      const ox = clamp(((cx + 0.5) / cols - 0.5) * BUCKET.inner.w + rand(this.rng, -7, 7), -lx, lx);
      const oy = clamp(((cy + 0.5) / rows - 0.5) * BUCKET.inner.l + rand(this.rng, -7, 7), -ly, ly);
      p.bx = BUCKET.x + ox - BUCKET.pivot.x;
      p.by = BUCKET.y + oy - BUCKET.pivot.y;
      p.bz = BUCKET.floorZ + h[cell] + p.restZ - BUCKET.pivot.z;
      p.byaw = this.rng() * Math.PI * 2;
      p.bpitch = this.rng() < 0.25 ? rand(this.rng, -0.4, 0.4) : 0;
      h[cell] += p.restZ * 1.9;
    }
  }

  hideAll() {
    for (const p of this.pieces) this.place(p, 0, 0, -9999, 0, 0, 0);
    for (const { mesh } of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true;
  }

  place(p, x, y, z, yaw, pitch = 0, roll = 0) {
    const d = this.dummy;
    d.position.set(x, y, z);
    d.rotation.set(roll, pitch, yaw, 'ZYX');
    d.updateMatrix();
    this.meshes.get(p.row).mesh.setMatrixAt(p.slot, d.matrix);
  }

  // --- the bucket ---------------------------------------------------------------
  get inBucket() { return this.pieces.filter((p) => p.state === 'bucket'); }
  get onTray() { return this.pieces.filter((p) => p.state === 'tray'); }

  releaseDose() {
    const waiting = this.inBucket;
    const n = Math.min(CONFIG.bucket.dosePieces, waiting.length);
    for (let i = 0; i < n; i += 1) {
      const p = waiting[i];
      p.state = 'falling';
      const lip = trayPoint(rand(this.rng, -60, 60), TRAY.w / 2 - 18);
      p.x = lip.x + rand(this.rng, -8, 8);
      p.y = lip.y + rand(this.rng, -8, 8);
      p.z = BUCKET.pivot.z + rand(this.rng, -30, 10);
      p.vx = -rand(this.rng, 60, 150);        // thrown toward the tray, -X
      p.vy = rand(this.rng, -40, 40);
      p.vz = rand(this.rng, -60, 20);
      p.pitch = rand(this.rng, 0, 6); p.roll = rand(this.rng, 0, 6);
      p.spin = rand(this.rng, -14, 14);
      p.delay = i * 0.035;
    }
    return n;
  }

  // --- tray ---------------------------------------------------------------------
  // Clusters of pieces that are actually touching. The camera cannot tell a
  // touching pair from one odd part, so a cluster is what it offers as a grasp
  // and a cluster is what the gripper lifts. Two pieces a couple of millimetres
  // apart are two silhouettes and the gripper takes one of them, so only real
  // contact merges them.
  clusters() {
    const on = this.onTray;
    const seen = new Set();
    const out = [];
    for (const p of on) {
      if (seen.has(p)) continue;
      const group = [p];
      seen.add(p);
      for (let i = 0; i < group.length; i += 1) {
        for (const q of on) {
          if (seen.has(q)) continue;
          if (contact(group[i], q).gap < TOUCHING) { group.push(q); seen.add(q); }
        }
      }
      out.push(group);
    }
    return out;
  }

  // The real find_grasp wants a piece clear of its neighbours. Returns the
  // cluster with the most room around it, or null, which is what makes the
  // cycle nudge the tray and try again.
  findGrasp() {
    const groups = this.clusters();
    if (!groups.length) return null;
    let best = null, bestGap = -Infinity;
    for (const g of groups) {
      let gap = Infinity;
      for (const h of groups) {
        if (h === g) continue;
        for (const x of g) for (const y of h) gap = Math.min(gap, contact(x, y).gap);
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = { group: g, u: avg(g.map((p) => p.u)), v: avg(g.map((p) => p.v)) };
      }
    }
    if (bestGap < 6 && groups.length > 1) return null;   // nothing clear enough
    const w = trayPoint(best.u, best.v);
    return { ...best, x: w.x, y: w.y, z: TRAY.deckZ + 2 };
  }

  // --- measurement ----------------------------------------------------------------
  // What the ramp camera reports. One piece measures as its catalog row plus
  // noise; a cluster measures as the box around the whole lot, which matches
  // nothing and lands in reject.
  measure(group) {
    const n = CONFIG.camera.noiseMm;
    if (group.length === 1) {
      const { dims, solid } = group[0].row;
      const f = FAMILY_SHAPE[solid.family];
      const l = dims.length_mm + gauss(this.rng) * n;
      const w = dims.width_mm + gauss(this.rng) * n;
      let holes = f.holes;
      if (this.rng() < 0.02) holes = holes ? 0 : 1;        // a miscounted bore
      return {
        length_mm: l,
        width_mm: w,
        extent: f.extent + gauss(this.rng) * 0.025,
        circularity: (f.circularity ?? rectCircularity(l, w)) + gauss(this.rng) * 0.025,
        solidity: f.solidity + gauss(this.rng) * 0.02,
        holes,
      };
    }
    let l = 0, w = 0;
    for (const p of group) { l += p.row.dims.length_mm; w = Math.max(w, p.row.dims.width_mm); }
    return {
      length_mm: l * 0.8 + gauss(this.rng) * n,
      width_mm: w * 1.25 + gauss(this.rng) * n,
      extent: 0.55, circularity: 0.4, solidity: 0.82, holes: 0,
    };
  }

  classify(group) {
    const shape = this.measure(group);
    const m = match(shape);
    const { maxDistance, minConfidence } = CONFIG.classifier;
    if (m.distance > maxDistance) return { label: 'unknown', why: 'no match', shape, m };
    if (m.margin < minConfidence) return { label: 'unknown', why: 'ambiguous', shape, m };
    return { label: m.entry.label, why: null, shape, m };
  }

  // --- stepping -------------------------------------------------------------------
  step(dt, ctx) {
    const { shaking, rampDeg, rampTilt } = ctx;
    const amp = shaking ? CONFIG.tray.shakeDeg : 0;

    for (const p of this.pieces) {
      switch (p.state) {
        case 'falling': {
          if (p.delay > 0) { p.delay -= dt; break; }
          p.vz -= G * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          p.pitch += p.spin * dt; p.roll += p.spin * 0.7 * dt;
          if (p.z <= TRAY.deckZ + p.restZ) {
            // land, and convert to tray coordinates
            const dx = p.x - TRAY.x, dy = p.y - TRAY.y;
            p.u = clamp(dx * TRAY_LONG.x + dy * TRAY_LONG.y, -TRAY.l / 2 + p.r, TRAY.l / 2 - p.r);
            p.v = clamp(dx * TRAY_ACROSS.x + dy * TRAY_ACROSS.y, -TRAY.w / 2 + p.r, TRAY.w / 2 - p.r);
            p.yaw = this.rng() * Math.PI * 2;
            p.vu = rand(this.rng, -30, 30); p.vv = rand(this.rng, -60, -10);
            p.vyaw = rand(this.rng, -4, 4);
            p.pitch = 0; p.roll = 0;
            p.state = 'tray';
          }
          break;
        }

        case 'tray': {
          if (amp > 0) {
            const kick = amp * 11;
            p.vu += gauss(this.rng) * kick * dt * 10;
            p.vv += gauss(this.rng) * kick * dt * 10;
            p.vyaw += gauss(this.rng) * 7 * dt * 10;
          }
          const damp = Math.exp(-(amp > 0 ? 2.4 : 9.0) * dt);
          p.vu *= damp; p.vv *= damp; p.vyaw *= damp;
          p.u += p.vu * dt; p.v += p.vv * dt; p.yaw += p.vyaw * dt;
          const lu = TRAY.l / 2 - TRAY.wall - p.r, lv = TRAY.w / 2 - TRAY.wall - p.r;
          if (p.u < -lu) { p.u = -lu; p.vu = Math.abs(p.vu) * 0.4; }
          if (p.u > lu) { p.u = lu; p.vu = -Math.abs(p.vu) * 0.4; }
          if (p.v < -lv) { p.v = -lv; p.vv = Math.abs(p.vv) * 0.4; }
          if (p.v > lv) { p.v = lv; p.vv = -Math.abs(p.vv) * 0.4; }
          break;
        }

        case 'sliding': {
          // the ramp has tilted past the angle it lets go at
          const th = rampTilt * D2R;
          const a = G * (Math.sin(th) - 0.30 * Math.cos(th));
          p.sv = Math.max(0, (p.sv || 0) + a * dt);
          p.sr += p.sv * dt;
          if (p.sr >= RAMP.rOut) {
            const a2 = rampDeg * D2R;
            p.x = PIVOT.x + Math.cos(a2) * RAMP.rOut;
            p.y = PIVOT.y + Math.sin(a2) * RAMP.rOut;
            p.z = RAMP.height - Math.sin(th) * (RAMP.rOut - RAMP.rIn);
            p.vx = Math.cos(a2) * p.sv * Math.cos(th);
            p.vy = Math.sin(a2) * p.sv * Math.cos(th);
            p.vz = -p.sv * Math.sin(th);
            p.spin = rand(this.rng, -16, 16);
            p.state = 'dropping';
          }
          break;
        }

        case 'dropping': {
          p.vz -= G * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          p.pitch += p.spin * dt; p.roll += p.spin * 0.6 * dt;
          const rest = this.heapZ(p);
          if (p.z <= rest) {
            p.z = rest;
            p.pitch = Math.round(p.pitch / Math.PI) * Math.PI;
            p.roll = 0;
            p.yaw = this.rng() * Math.PI * 2;
            p.state = 'binned';
          }
          break;
        }
        default: break;
      }
    }

    if (amp > 0 || this.onTray.length) this.separate(amp > 0);
    this.draw(ctx);
  }

  // Push pieces apart. While the tray is shaking it does not stop at "not
  // overlapping" but opens a real gap between them, which is the whole job of
  // the vibrate step: spread a dose into pieces the gripper can take one at a
  // time. The tray only ever holds a dose or two, so the pairwise pass is cheap.
  separate(shaking) {
    const want = shaking ? SPREAD : 0;
    const on = this.onTray;
    for (let i = 0; i < on.length; i += 1) {
      for (let j = i + 1; j < on.length; j += 1) {
        const a = on[i], b = on[j];
        const c = contact(a, b);
        if (c.gap > want) continue;
        const push = Math.min(want - c.gap, 4) / 2;
        const nu = c.nx, nv = c.ny;
        a.u -= nu * push; a.v -= nv * push;
        b.u += nu * push; b.v += nv * push;
        const sep = (a.vu - b.vu) * nu + (a.vv - b.vv) * nv;
        if (sep > 0) {
          a.vu -= nu * sep * 0.5; a.vv -= nv * sep * 0.5;
          b.vu += nu * sep * 0.5; b.vv += nv * sep * 0.5;
        }
      }
    }
  }

  // --- bins ----------------------------------------------------------------------
  // Every piece leaves the ramp lip from the same place, so left alone they
  // would stack into a column. A real heap fills its low spots first: find the
  // lowest part of the bin and settle there, with enough jitter that the pile
  // looks poured rather than stacked.
  heapZ(p) {
    const key = p.binLabel;
    const grid = (this.binHeights[key] ||= new Float32Array(COLS * ROWS));
    let cell = 0, lowest = Infinity;
    for (let i = 0; i < grid.length; i += 1) {
      const h = grid[i] + this.rng() * 1.5;      // break ties, and look poured
      if (h < lowest) { lowest = h; cell = i; }
    }
    const ix = cell % COLS, iy = Math.floor(cell / COLS);
    const lu = ((ix + 0.5) / COLS - 0.5) * (BIN.d - BIN.wall * 2 - p.row.dims.length_mm * 0.5);
    const lv = ((iy + 0.5) / ROWS - 0.5) * (BIN.w - BIN.wall * 2 - p.row.dims.length_mm * 0.5);

    const b = binPos(binAt(key));
    const ca = Math.cos(b.a), sa = Math.sin(b.a);
    p.x = b.x + lu * ca - lv * sa + rand(this.rng, -3, 3);
    p.y = b.y + lu * sa + lv * ca + rand(this.rng, -3, 3);

    const z = BIN.wall + grid[cell] + p.restZ;
    grid[cell] += p.restZ * 1.25;
    // a piece leans on its neighbours rather than sitting in its own column
    for (const n of [cell - 1, cell + 1, cell - COLS, cell + COLS]) {
      if (n >= 0 && n < grid.length) grid[n] = Math.max(grid[n], grid[cell] - p.restZ * 1.4);
    }
    return z;
  }

  // --- drawing --------------------------------------------------------------------
  draw(ctx) {
    const { rampDeg, rampTilt, gripper, shakeAngle } = ctx;
    const th = rampTilt * D2R;
    const ra = rampDeg * D2R;

    for (const p of this.pieces) {
      switch (p.state) {
        case 'bucket': {
          // riding inside the hopper, through whatever angle it is tipped to.
          // The trunnion lies along Y, so this turns in the x-z plane.
          const t = (ctx.bucketDeg || 0) * D2R;
          const c = Math.cos(t), si = Math.sin(t);
          const x = BUCKET.pivot.x + p.bx * c + p.bz * si;
          const z = BUCKET.pivot.z - p.bx * si + p.bz * c;
          this.place(p, x, BUCKET.pivot.y + p.by, z, p.byaw, p.bpitch, -t);
          break;
        }

        case 'tray': {
          // the tray is tilting back and forth under them
          const w = trayPoint(p.u, p.v);
          const lift = Math.sin(shakeAngle * D2R) * p.u;
          this.place(p, w.x, w.y, TRAY.deckZ + p.restZ + lift, p.yaw);
          break;
        }

        case 'held': {
          const g = gripper;
          this.place(p, g.x, g.y, g.z, g.yaw, g.pitch, 0);
          break;
        }

        case 'ramp':
        case 'sliding': {
          const r = p.sr ?? RAMP.loadRadius;
          const x = PIVOT.x + Math.cos(ra) * r, y = PIVOT.y + Math.sin(ra) * r;
          const z = RAMP.height + p.restZ - Math.sin(th) * (r - RAMP.rIn);
          this.place(p, x, y, z, ra + Math.PI / 2, 0, -th);
          break;
        }

        default:
          this.place(p, p.x, p.y, p.z, p.yaw, p.pitch, p.roll);
      }
    }
    for (const { mesh } of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.binHeights = {};
    for (const p of this.pieces) {
      p.state = 'bucket';
      p.sr = undefined; p.sv = 0;
      p.pitch = 0; p.roll = 0; p.vu = 0; p.vv = 0; p.delay = 0;
    }
  }
}

// Separation between two pieces, treated as the oriented rectangles the camera
// would see. A bounding circle is far too generous for a 6 inch standoff: it
// would read as touching everything within 40 mm of it, and every one of those
// would be lifted as a pair and rejected.
//
// Returns the gap in millimetres when they are apart (a lower bound on the true
// distance), or a negative depth and the axis to push along when they overlap.
function contact(a, b) {
  const ax = Math.cos(a.yaw), ay = Math.sin(a.yaw);
  const bx = Math.cos(b.yaw), by = Math.sin(b.yaw);
  const axes = [[ax, ay], [-ay, ax], [bx, by], [-by, bx]];
  const du = b.u - a.u, dv = b.v - a.v;
  let gap = -Infinity, best = null, depth = Infinity, axis = null;
  for (const [nx, ny] of axes) {
    const pa = Math.abs(a.hl * (ax * nx + ay * ny)) + Math.abs(a.hw * (-ay * nx + ax * ny));
    const pb = Math.abs(b.hl * (bx * nx + by * ny)) + Math.abs(b.hw * (-by * nx + bx * ny));
    const dist = Math.abs(du * nx + dv * ny);
    const sep = dist - pa - pb;
    if (sep > gap) { gap = sep; best = [nx, ny]; }
    if (-sep < depth) { depth = -sep; axis = [nx, ny]; }
  }
  if (gap > 0) return { gap, nx: best[0], ny: best[1] };
  const sign = (du * axis[0] + dv * axis[1]) < 0 ? -1 : 1;
  return { gap, depth, nx: axis[0] * sign, ny: axis[1] * sign };
}

// --- small helpers ----------------------------------------------------------------
function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = (rng, a, b) => a + rng() * (b - a);
const gauss = (rng) => (rng() + rng() + rng() + rng() + rng() + rng() - 3) / 1.2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function shuffle(rng, a) {
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}
function pick(rng, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i += 1) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}
