// Run the whole machine with no page attached and check it at every step.
//     node tools/check-run.mjs [seed] [simulated seconds]
import fs from 'node:fs';
import R from '../vendor/rapier.mjs';
import { Cycle } from '../src/cycle.js';
import { BINS, CONFIG } from '../src/config.js';
import { DT, TRAY, RING, binAngle, BIN, HOPPER, ASK_SOLID } from '../src/world.js';
import { links, limits } from '../src/arm.js';
import { DEG } from '../src/detmath.js';
await R.init();
const seed = +(process.argv[2] || 1), limit = +(process.argv[3] || 1e9), verbose = process.argv.includes('-v');
const start = JSON.parse(fs.readFileSync(new URL(`../assets/bucket-${((seed - 1) % 3) + 1}.json`, import.meta.url)));
const log = []; const c = new Cycle(R, { seed, bucket: ((seed - 1) % 3) + 1, start, onEvent: (k, p, b) => { if (verbose && k !== 'sorted') console.log(c?.time?.toFixed(2).padStart(8), k, p ? `${p.type.name} #${p.id}` : '', b !== undefined ? BINS[b].name : ''); if (k === 'dose' && c) log.push(`dose@${c.time.toFixed(0)}s`); } });
const w = c.world, t0 = performance.now(), bad = new Map(); const flag = (k, m) => { const e = bad.get(k) || { n: 0, first: m }; e.n += 1; bad.set(k, e); };
const LINK = { finger: 'gripper', palm: 'gripper', jaw: 'jaw', knuckle: 'jaw', wrist: 'wrist', fore: 'fore', upper: 'upper', shoulder: 'shoulder' }, grazes = new Map();
const touched = (who, d, what) => { const k = `${who}, ${c.phase}`, g = grazes.get(k) || { n: 0, d: 0 }; g.n += 1; if (d > g.d) { g.d = d; g.at = `${what} at ${c.time.toFixed(1)}s`; } grazes.set(k, g); };
let was = null, calmAt = 0, restAt = 0, restless = 0, inHopper = null, brushed = 0; const jams = new Map(); const RATE = { door: 260, turn: 135, tip: 130 }; let prev = null, prevPos = new Map(), slowest = 0, peak = 0, jump = 0, jointMax = { pan: 0, t1: 0, t2: 0, phi: 0, roll: 0 };
while (!c.done && c.time < limit) {
  const s0 = performance.now(); c.step(); const ms = performance.now() - s0; slowest = Math.max(slowest, ms);
  { const now = { door: c.door, turn: c.turn / DEG, tip: c.tip / DEG }; if (was) for (const k in now) if (Math.abs(now[k] - was[k]) / DT > RATE[k]) flag(`the ${k} jerked`, `${c.time.toFixed(2)}s ${c.phase} ${(Math.abs(now[k] - was[k]) / DT).toFixed(0)} deg/s`); was = now; }
  const q = c.pose; if (!limits(q)) flag('arm past a joint stop', `${c.time.toFixed(1)}s ${c.phase} pan ${(q.pan/DEG).toFixed(0)} lift ${(76.03-q.t1/DEG).toFixed(0)} elbow ${((q.t1-q.t2)/DEG-73.8).toFixed(0)} wrist ${((q.t2-q.phi)/DEG-2.2).toFixed(0)} roll ${(q.roll/DEG).toFixed(0)}`);
  if (prev) for (const k in jointMax) jointMax[k] = Math.max(jointMax[k], Math.abs(q[k] - prev[k]) / DT / DEG); prev = q;
  for (const id of [...prevPos.keys()]) if (id !== c.active?.id && id !== c.rampPiece?.id) prevPos.delete(id);
  if (c.active || c.rampPiece) for (const p of [c.active, c.rampPiece]) if (p) { const a = w.pos(p), b = prevPos.get(p.id); if (b) { const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d > 9) flag('a part jumped', `${c.time.toFixed(2)}s #${p.id} ${d.toFixed(1)} mm`); jump = Math.max(jump, d); } prevPos.set(p.id, a); }
  if (w.steps % 60 === 0) for (const p of w.pieces) if (p.state === 'tray') { const a = w.pos(p), out = a[0] < TRAY.x0 - 2 || a[0] > TRAY.x1 + 2 || a[1] < TRAY.y0 - 2 || a[1] > TRAY.y1 + 2 || a[2] < 74; if (out && !p.offAt) { p.offAt = c.time; if (c.time - (p.offAt || 0) < 1) flag('left the tray', `${c.time.toFixed(1)}s ${c.phase} #${p.id} ${p.type.name} [${a.map((v) => v.toFixed(0))}]`); } else if (!out) p.offAt = 0; }
  if (w.steps % 60 === 0) for (const p of w.pieces) { const a = w.pos(p); if (a[2] < 2 && !p.lost) { p.lost = c.time; flag('dropped on the bench', `${c.time.toFixed(1)}s #${p.id} ${p.type.name} [${a.map((v) => v.toFixed(0))}] was ${p.state}`); } }
  // no link of the arm, nor the part in its grip, may pass through anything solid (a tenth is how
  // far things lying on the tray sink into it)
  if (w.steps % 6 === 0) {
    for (const k in LINK) { const d = w.inside(w.shapes[k], w.links[LINK[k]], ASK_SOLID); if (d > 0.12) touched('arm', d, k); }
    if (w.held) for (const k of w.held.colliders) { const d = w.through(k, ASK_SOLID); if (d > 0.12) touched('part in its grip', d, w.held.type.name); }
  }
  // nothing should sit inside anything else, keep twitching once it is left alone, or leave the bucket while the door is shut
  const calm = c.phase !== 'dosing' && c.phase !== 'shaking'; if (!calm) { calmAt = c.time; inHopper = null; }
  if (calm && w.steps % 24 === 0) { const awake = w.pieces.some((p) => p.state === 'hopper' && !p.body.isSleeping()); if (!awake) restAt = c.time; else { const s = c.time - Math.max(restAt, calmAt); restless = Math.max(restless, s); if (s > 3) flag('the heap in the bucket will not rest', `${c.time.toFixed(1)}s`); } }
  if (calm && w.steps % 240 === 0) {
    const now = w.pieces.filter((p) => p.state === 'hopper' && w.pos(p)[0] < HOPPER.lip).length; if (inHopper !== null && now > inHopper) { if (c.phase === 'picking' || c.phase === 'carrying') brushed += now - inHopper; else flag('crept out of the bucket', `${c.time.toFixed(1)}s`); } inHopper = now;
    for (const { d, p, q } of w.jammed(0.5)) { const where = p.state === 'bin' ? 'bins' : p.state === 'tray' || q.state === 'tray' ? 'tray' : 'bucket'; const k = `${p.id} ${q.id} ${where}`; if (!jams.has(k) || jams.get(k).d < d) jams.set(k, { d, where, at: c.time, a: p.type.name, b: q.type.name }); }
  }
}
const real = (performance.now() - t0) / 1000, right = w.pieces.filter((p) => { if (p.state !== 'bin') return false; const a = binAngle(p.bin) * DEG, [x, y, z] = w.pos(p), dx = x - RING.r * Math.cos(a), dy = y - RING.r * Math.sin(a), u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a); p.inBin = u > BIN.x0 - 1 && u < BIN.x1 + 1 && v > BIN.y0 - 1 && v < BIN.y1 + 1 && z < BIN.rim + 12; if (!p.inBin && c.time - p.landed > 1) flag('missed its bin', `#${p.id} ${p.type.name} for ${BINS[p.bin].name} at [${[x, y, z].map((n) => n.toFixed(0))}]`); return p.inBin; }).length;
const n = c.stats.sorted;
console.log(`seed ${seed}: ${c.done ? 'finished' : 'stopped'} at ${(c.time / 60).toFixed(1)} min simulated (${real.toFixed(0)} s real, ${((real / w.steps) * 1000).toFixed(3)} ms a step, worst ${slowest.toFixed(0)} ms)`);
console.log(`  sorted ${n}, in the right bin ${right}, still in hopper ${w.pieces.filter((p) => p.state === 'hopper').length}, on tray ${w.pieces.filter((p) => p.state === 'tray').length};  ${(c.time / Math.max(1, n)).toFixed(1)} s each`);
console.log(`  doses ${c.stats.doses.join(' ')}   nudges ${c.stats.nudges}   missed grabs ${c.stats.missed}   brushed off the spout ${brushed}   fastest joint ${Object.entries(jointMax).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' ')} deg/s   run ${w.hash()}`);
for (const [i, d] of c.stats.doses.entries()) if (d > CONFIG.bucket.dose[1] + 1 || (d < CONFIG.bucket.dose[0] - 1 && i < c.stats.doses.length - 1)) console.log(`  !! opening ${i + 1} let out ${d}`);
if (c.done) for (const p of w.pieces) if (p.state !== 'bin') console.log(`  !! left behind: #${p.id} ${p.type.name}, ${p.state}, at [${w.pos(p).map((v) => v.toFixed(1))}], since ${p.offAt ? p.offAt.toFixed(1) : '?'} s`);
for (const [k, e] of bad) console.log(`  !! ${k} x${e.n}, first: ${e.first}`);
console.log(`  arm or its part into the machine: ${[...grazes].map(([k, g]) => `${k} ${g.d.toFixed(2)} mm, ${(g.n / 40).toFixed(1)} s (${g.at})`).join('; ') || 'never'}`);
if ([...grazes].some(([k, g]) => g.d > (k.startsWith('arm') ? 0.3 : 1.5))) console.log('  !! something passed through the machine');        // a part squeezed against the tray gives a little
const deep = (where) => { const v = [...jams.values()].filter((j) => j.where === where).sort((x, y) => y.d - x.d); return `${where} ${v[0] ? `${v[0].d.toFixed(1)} mm` : 'under 0.5'} (${v.filter((j) => j.d > 1).length} over 1)`; };
console.log(`  parts pressed into each other, at worst: ${['bucket', 'tray', 'bins'].map(deep).join(', ')};  heap at rest within ${restless.toFixed(1)} s`);
for (const j of [...jams.values()].filter((x) => x.d > 2)) console.log(`  !! ${j.a} and ${j.b} overlap by ${j.d.toFixed(1)} mm in the ${j.where}, ${j.at.toFixed(0)}s`);
