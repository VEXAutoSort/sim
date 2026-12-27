// The physics runs here, a little ahead of what is on screen, so that a heavy moment
// like the bucket opening never holds up the drawing.
import RAPIER from '../vendor/rapier.mjs';
import { Cycle } from './cycle.js';
import { DT } from './world.js';
import { TYPES } from './pieces.js';
import { PHASES, POSE, HEAD, PART } from './frames.js';

const EVERY = 4, SLICE = 24;                              // steps to a frame, milliseconds to a turn
const ready = RAPIER.init();
let run = 0, cycle = null, until = 0, going = false, last = null, out = [], frames = 0, events = [];

onmessage = async ({ data }) => {
  await ready;
  if (data.start) begin(data.start);
  if (data.until !== undefined && data.run === run) { until = data.until; if (!going) turn(); }
};

// How the parts lie in each of the three starting buckets. Fetched at once and kept, so that
// starting over never waits for the network.
const lie = (n, tries = 5) => fetch(new URL(`../assets/bucket-${n}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`bucket ${n}: ${r.status}`); return r.text(); })
  .catch((e) => { if (tries < 2) throw e; return new Promise((go) => setTimeout(go, 700)).then(() => lie(n, tries - 1)); });
const starts = [1, 2, 3].map((n) => lie(n)); let wanted = 0;

async function begin({ id, seed }) {
  wanted = id; const bucket = 1 + ((seed - 1) % 3), start = JSON.parse(await starts[bucket - 1]);
  if (id !== wanted) return;                               // started over again in the meantime
  if (cycle) cycle.world.w.free();
  run = id; until = 0; out = []; frames = 0; events = [];
  cycle = new Cycle(RAPIER, { seed, bucket, start, onEvent: (kind, p, bin) => events.push({ t: cycle ? cycle.time : 0, kind, id: p ? p.id : -1, bin }) });
  last = new Float32Array(cycle.world.pieces.length * 7).fill(1e9);
  postMessage({ run, parts: cycle.world.pieces.map((p) => TYPES.indexOf(p.type)) }); frame(); flush();
}

const pose = new Float32Array(7);
function frame() {
  const c = cycle, w = c.world, at = out.length;
  out.push(c.time, c.door, ...(w.panAt || [0, 0, 0, 0, 0]), c.turn, c.tip, ...POSE.map((k) => c.pose[k]), c.active ? c.active.id : -1, c.rampPiece ? c.rampPiece.id : -1, PHASES.indexOf(c.phase), 0);
  let n = 0;
  for (const p of w.pieces) {
    const t = p.body.translation(), r = p.body.rotation(), k = p.id * 7;
    pose[0] = t.x * 10; pose[1] = t.y * 10; pose[2] = t.z * 10; pose[3] = r.x; pose[4] = r.y; pose[5] = r.z; pose[6] = r.w;
    let moved = false; for (let i = 0; i < 7; i += 1) if (Math.abs(pose[i] - last[k + i]) > (i < 3 ? 0.004 : 0.0004)) { moved = true; break; }
    if (moved) { last.set(pose, k); out.push(p.id, ...pose); n += 1; }
  }
  out[at + HEAD - 1] = n; frames += 1;
}
function flush(done = false) {
  if (!frames && !events.length && !done) return;
  const data = Float32Array.from(out); postMessage({ run, data, frames, events, done }, [data.buffer]); out = []; frames = 0; events = [];
}

const next = new MessageChannel(); next.port1.onmessage = () => turn();
function turn() {
  const id = run, t0 = performance.now(); going = false; if (!cycle) return;
  while (!cycle.done && cycle.time < until && performance.now() - t0 < SLICE) { for (let i = 0; i < EVERY && !cycle.done; i += 1) cycle.step(); frame(); }
  flush(cycle.done);
  if (!cycle.done && cycle.time < until && id === run) { going = true; next.port2.postMessage(0); }
}
