// Pour a bucketful into the closed hopper, let it settle, and save where every part
// came to rest. The page starts from this, so it opens on a full, still bucket.
//     node tools/fill-hopper.mjs [seed ...]
import fs from 'node:fs';
import R from '../vendor/rapier.mjs';
import { World, DT, HOPPER as H } from '../src/world.js';
await R.init();
const LIMIT = 0.3;        // no two parts may end up further than this into each other, in mm
for (const seed of process.argv.slice(2).map(Number)) {
  const w = new World(R, { seed, bucket: seed }), pose = { pan: 1, t1: 2.4, t2: 0, phi: -0.7, roll: 0, open: 0.1 }, run = (s) => { for (let i = 0; i < s / DT; i += 1) w.step(pose); };
  const zero = { x: 0, y: 0, z: 0 }, inside = new Set(), of = (p) => p.type.size / 2 + 1;
  const place = (p, x, y, z) => {
    const q = [0, 0, 0, 0].map(() => w.random() - 0.5), n = Math.sqrt(q.reduce((s, v) => s + v * v, 0)); w.firm(p, false); inside.add(p);
    p.body.setTranslation({ x: x / 10, y: y / 10, z: z / 10 }, true); p.body.setRotation({ x: q[0] / n, y: q[1] / n, z: q[2] / n, w: q[3] / n }, true); p.body.setLinvel(zero, true); p.body.setAngvel(zero, true);
  };
  const top = () => Math.max(H.floor, ...[...inside].map((p) => Math.max(...w.outline(p).map((q) => q[2]))));
  // let a few go from just above the pile, one over the other with air in between
  const drop = (some) => { let z = Math.max(top(), 200) + 4; for (const p of some) { const r = of(p), at = (a, b) => a + 4 + r + w.random() * (b - a - 8 - 2 * r); z += r; place(p, at(H.x0, H.x1), at(H.y0, H.y1), z); z += r; } run(0.3); };
  const knock = (s) => { for (let i = 0; i < s / DT; i += 1) { w.w.gravity.x = 220 * Math.sin(i * DT * 2 * Math.PI * 7); w.w.gravity.y = 180 * Math.sin(i * DT * 2 * Math.PI * 5); w.step(pose); } w.w.gravity.x = 0; w.w.gravity.y = 0; };

  w.split(2); w.w.numSolverIterations = 8; w.setDoor(0); w.setPan(0, 0, 0); w.setRamp(0, 0);
  for (const p of w.pieces) { p.body.setTranslation({ x: 200 + (p.id % 15) * 8, y: -300 + Math.floor(p.id / 15) * 8, z: -60 }, false); p.body.sleep(); }
  for (let i = 0; i < w.pieces.length; i += 5) drop(w.pieces.slice(i, i + 5));
  // a few knocks on the side, as anyone does, so nothing is left balanced on an edge
  knock(1); run(1);
  // a part that bounced out, or got squeezed into its neighbour, goes back in on top
  const missed = () => w.pieces.filter((p) => { const c = w.pos(p); return c[0] < H.front || c[0] > H.x1 || c[1] < H.y0 || c[1] > H.y1 || c[2] < 150 || c[2] > H.top; });
  const settle = () => { for (const p of w.pieces) w.firm(p, true); w.w.numSolverIterations = 4; run(3); };
  let rounds = 0; for (; rounds < 60; rounds += 1) {
    const out = new Set(missed()); for (const { p, q } of w.jammed(LIMIT)) if (!out.has(p) && !out.has(q)) out.add(p.body.mass() < q.body.mass() ? p : q);
    if (!out.size) { settle(); if (!w.jammed(LIMIT).length && !missed().length) break; continue; }
    w.w.numSolverIterations = 8; for (const p of w.pieces) { w.firm(p, false); if (out.has(p)) inside.delete(p); } drop([...out].slice(0, 3)); run(0.4);
  }

  const sunk = w.pieces.map((p) => { const o = w.outline(p), lo = (k) => Math.min(...o.map((q) => q[k])), hi = (k) => Math.max(...o.map((q) => q[k])); return Math.max(H.floor - lo(2), H.y0 - lo(1), hi(1) - H.y1, hi(0) - H.x1); });
  const pairs = w.jammed(), a = w.pieces.map((p) => w.pos(p)), high = top(), out = missed().length;
  const flat = w.pieces.flatMap((p) => { const t = p.body.translation(), r = p.body.rotation(); return [...[t.x, t.y, t.z].map((v) => +(v * 10).toFixed(3)), ...[r.x, r.y, r.z, r.w].map((v) => +v.toFixed(5))]; });
  fs.writeFileSync(new URL(`../assets/bucket-${seed}.json`, import.meta.url), JSON.stringify(flat));
  run(1); const moved = w.pieces.map((p, i) => { const b = w.pos(p); return Math.hypot(b[0] - a[i][0], b[1] - a[i][1], b[2] - a[i][2]); });
  console.log(`bucket ${seed}: ${w.pieces.length} parts, ${out} outside the hopper, ${(high - H.floor).toFixed(0)} mm deep, ${rounds} rounds of putting jammed ones back; deepest into a wall ${Math.max(...sunk).toFixed(2)} mm, into each other ${pairs[0]?.d.toFixed(2)} mm (${pairs.filter((e) => e.d > LIMIT).length} over ${LIMIT}); left alone for a second, ${moved.filter((m) => m > 0.5).length} moved more than half a millimetre, at most ${Math.max(...moved).toFixed(1)}`);
}
