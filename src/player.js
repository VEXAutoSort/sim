// Plays back what the worker has simulated. Holds the last two frames and gives the
// machine and every part a position in between, so motion is smooth at any speed.
import { F, HEAD, PART, POSE, PHASES } from './frames.js';

const AHEAD = 120;                                        // simulated seconds to keep in hand

// Every run gets a worker of its own. The physics engine repeats itself exactly only the first
// time it is used, and what plays here has to be the run that was checked. The next worker is
// loaded while this run plays, so starting over does not have to wait for it.
const engine = () => new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });

export class Player {
  constructor({ onParts, onEvent }) {
    this.worker = null; this.next = engine(); this.onParts = onParts; this.onEvent = onEvent;
    this.run = 0; this.speed = 1; this.playing = true; this.clear();
  }
  clear() { this.frames = []; this.events = []; this.at = 0; this.time = 0; this.until = 0; this.asked = 0; this.over = false; this.complete = false; this.a = null; this.b = null; this.moving = []; this.changed = new Set(); this.rate = 0; this.types = null; this.primed = false; this.f = null; this.g = null; }
  start(seed) {
    this.clear(); this.run += 1; this.worker?.terminate(); const w = this.worker = this.next || engine(); this.next = null;
    w.onmessage = ({ data }) => this.receive(data); w.onerror = () => { if (w === this.worker && !this.types) setTimeout(() => { if (w === this.worker) this.start(seed); }, 700); };      // it could not be loaded: try again
    w.postMessage({ start: { id: this.run, seed } }); this.ask();
  }
  ask() { const want = this.time + AHEAD; if (this.over || want - this.asked < 2) return; this.asked = want; this.worker.postMessage({ run: this.run, until: want }); }

  receive(m) {
    if (m.run !== this.run) return;
    if (m.parts) { this.types = m.parts; const n = m.parts.length * 7; this.a = new Float32Array(n); this.b = new Float32Array(n); this.asked = 0; this.onParts(m.parts); this.ask(); return; }
    let o = 0; for (let i = 0; i < m.frames; i += 1) { const n = m.data[o + F.moved]; this.frames.push({ d: m.data, o, n }); this.until = m.data[o]; o += HEAD + n * PART; }
    this.events.push(...m.events); if (m.done) this.over = true;
    if (!this.next) { const n = this.next = engine(); n.onerror = () => { if (n === this.next) this.next = null; }; }
    if (this.at === 0 && this.frames.length && !this.primed) { this.primed = true; this.load(this.frames[0]); this.settle(); if (this.frames.length > 1) this.load(this.frames[1]); }
  }
  // bring a frame's movements into `b`
  load(f) { this.moving = []; for (let i = 0, o = f.o + HEAD; i < f.n; i += 1, o += PART) { const id = f.d[o]; this.moving.push(id); this.b.set(f.d.subarray(o + 1, o + PART), id * 7); } }
  // `b` is now the past
  settle() { for (const id of this.moving) { const k = id * 7; for (let i = 0; i < 7; i += 1) this.a[k + i] = this.b[k + i]; this.changed.add(id); } this.moving = []; }

  // move on by `dt` real seconds. False until there is something to show.
  tick(dt) {
    if (!this.primed || this.frames.length < 2) return false;
    // if the simulation is still catching up, slow down rather than stop
    const spare = this.until - this.time, want = this.playing ? this.speed * (this.over ? 1 : Math.min(1, Math.max(0, (spare - 0.05) / (0.35 * this.speed)))) : 0;
    this.rate += (want - this.rate) * Math.min(1, dt * 14); if (!this.playing && this.rate < 0.02) this.rate = 0;
    this.time = Math.min(this.time + dt * this.rate, this.until);
    while (this.at + 2 < this.frames.length && this.frames[this.at + 1].d[this.frames[this.at + 1].o] <= this.time) { this.settle(); this.at += 1; this.load(this.frames[this.at + 1]); }
    if (this.at > 600) { this.frames.splice(0, this.at); this.at = 0; }
    while (this.events.length && this.events[0].t <= this.time) this.onEvent(this.events.shift());
    if (this.over && this.time >= this.until - 1e-3) this.complete = true;
    const f = this.frames[this.at], g = this.frames[this.at + 1], t0 = f.d[f.o], t1 = g.d[g.o]; this.f = f; this.g = g; this.u = t1 > t0 ? Math.min(1, Math.max(0, (this.time - t0) / (t1 - t0))) : 0;
    this.ask(); return true;
  }
  value(i) { return this.f.d[this.f.o + i] + (this.g.d[this.g.o + i] - this.f.d[this.f.o + i]) * this.u; }
  get door() { return this.value(F.door); } get turn() { return this.value(F.turn); } get tip() { return this.value(F.tip); }
  get pan() { return [0, 1, 2, 3, 4].map((i) => this.value(F.pan + i)); }
  get pose() { const o = {}; POSE.forEach((k, i) => { o[k] = this.value(F.pose + i); }); return o; }
  // the part the arm is after, the one on the ramp (-1 for none), and what the machine is doing
  get active() { return this.f ? this.f.d[this.f.o + F.active] : -1; } get onRamp() { return this.f ? this.f.d[this.f.o + F.ramp] : -1; } get phase() { return this.f ? PHASES[this.f.d[this.f.o + F.phase]] : 'ready'; }
  // where a part is right now: position and quaternion into `out`
  part(id, out) {
    const { a, b, u } = this, k = id * 7; if (!this.moving.includes(id)) { for (let i = 0; i < 7; i += 1) out[i] = a[k + i]; return out; }
    for (let i = 0; i < 3; i += 1) out[i] = a[k + i] + (b[k + i] - a[k + i]) * u;
    const s = a[k + 3] * b[k + 3] + a[k + 4] * b[k + 4] + a[k + 5] * b[k + 5] + a[k + 6] * b[k + 6] < 0 ? -1 : 1; let n = 0;
    for (let i = 3; i < 7; i += 1) { out[i] = a[k + i] + (s * b[k + i] - a[k + i]) * u; n += out[i] * out[i]; }
    n = Math.sqrt(n) || 1; for (let i = 3; i < 7; i += 1) out[i] /= n; return out;
  }
  // where a part will be `dt` simulated seconds from now, so the camera can lead it
  ahead(id, dt, out) {
    let hit = -1; const until = this.time + dt; let i = this.at + 1; for (; i < this.frames.length; i += 1) { const f = this.frames[i]; if (f.d[f.o] > until) break; for (let k = 0, o = f.o + HEAD; k < f.n; k += 1, o += PART) if (f.d[o] === id) { hit = o; out[0] = f.d[o + 1]; out[1] = f.d[o + 2]; out[2] = f.d[o + 3]; break; } }
    return hit < 0 ? this.part(id, out) : out;
  }
  // the parts to redraw: those that came to rest since last time, and those on the move
  dirty() { const ids = [...new Set([...this.changed, ...this.moving])]; this.changed.clear(); return ids; }
}
