// What the machine does, in the order autosort/cycle.py does it.
//
//     arm    |--pick--|place|--pick--|place|--pick--|
//     ramp                  |-dispatch-|   |-dispatch-|
//
// The arm and the ramp are two programs running side by side. As soon as the arm has let
// go it heads straight for the next part, and the ramp starts once it is out of the way.
// The arm waits in one place only: it may not let go until the platform is empty and still.
// Both are
// written as generators that are resumed once per physics step, so nothing here
// depends on how fast the page is drawing.
import M from './machine-data.js';
import { CONFIG, BINS } from './config.js';
import { World, DT, HOPPER, TRAY, chuteTurn } from './world.js';
import { plan, replan, planPlace, along, lineLength, wayUp, liftFor, onto, off, over, leave, RELEASE, onTray, openFor } from './planner.js';
import { curve, links, TOOL } from './arm.js';
import { PI, DEG, sin, cos, ease, clamp, hypot } from './detmath.js';

const steps = (s) => Math.max(1, Math.round(s / DT));
function* wait(s) { for (let i = steps(s); i > 0; i -= 1) yield; }

// Resting pose: over the bench beside the tray, clear of the spout and the falling parts.
const IDLE = { pan: 62 * DEG, t1: 112 * DEG, t2: 12 * DEG, phi: -48 * DEG, roll: 0, open: openFor(16) };
const HOME = { pan: 100 * DEG, t1: 150 * DEG, t2: -4 * DEG, phi: -40 * DEG, roll: 0, open: openFor(4) };

export class Cycle {
  constructor(R, { seed = 1, bucket = 1, start = null, onEvent = () => {} } = {}) {
    this.world = new World(R, { seed, bucket, start }); this.say = onEvent;
    this.pose = { ...HOME }; this.turn = chuteTurn(3); this.tip = 0; this.door = 0; this.active = null;
    this.rampPiece = null; this.rampBusy = false; this.bins = BINS.map(() => []);
    this.stats = { sorted: 0, doses: [], missed: 0, nudges: 0, time: 0, byBin: BINS.map(() => 0) };
    this.phase = 'ready'; this.done = false;
    const w = this.world; w.setDoor(0); w.setPan(0, 0, 0); w.setRamp(this.turn, 0);
    const wake = (zone) => () => { for (const p of w.pieces) if (zone(p)) p.body.wakeUp(); };
    w.door.wake = wake((p) => p.state === 'hopper'); w.pan.wake = wake((p) => p.state === 'tray'); w.turn.wake = w.tip.wake = wake((p) => p.state === 'ramp' || p.state === 'chute');
    this.arm = this.runArm(); this.ramp = null; this.time = 0; this.shutAt = 0; for (const p of w.pieces) p.body.sleep(); this.bucketAsleep = true;
  }

  step() {
    if (!this.done && this.arm.next().done) this.done = true;
    if (this.ramp && this.ramp.next().done) this.ramp = null;
    this.world.step(this.pose); this.time += DT;
    if (this.phase === 'shaking' || this.phase === 'dosing') this.world.calm();
    if (this.world.steps % 12 === 0) this.stirred();
    if (this.world.steps % 60 === 0) this.settlePiles();
  }

  // A finger brushing a part that hangs out of the bucket's mouth wakes the whole heap behind
  // it, so look for that. And give the engine finer steps where parts press or strike hardest:
  // in the heap, on the shaking tray, and at the foot of the chute.
  stirred() {
    for (const p of this.world.pieces) if ((p.state === 'hopper' || p.state === 'tray') && !p.body.isSleeping()) { if (p.state === 'hopper') this.bucketAsleep = false; else this.trayAsleep = false; }
    this.world.split(this.rampPiece?.state === 'chute' ? 4 : !this.bucketAsleep || this.phase === 'shaking' ? 2 : 1);
  }

  settlePiles() {
    const w = this.world; if (this.phase !== 'shaking' && !w.fingersOn && !this.trayAsleep) this.trayAsleep = w.rest((p) => p.state === 'tray', w.pan, 0.3);
    // half a millimetre in a quarter of a second is as good as still; allow a little more if it takes its time
    const since = this.time - this.shutAt; if (this.phase !== 'dosing' && !this.bucketAsleep) this.bucketAsleep = w.rest((p) => p.state === 'hopper', w.door, since > 4 ? 3 : since > 2 ? 1 : 0.5);
    this.bins.forEach((b, i) => { const last = b[b.length - 1]; if (last && !last.asleep && this.time - last.landed > 1) last.asleep = w.rest((p) => p.state === 'bin' && p.bin === i); });
  }

  // --- the arm's program ------------------------------------------------------------
  * runArm() {
    yield* wait(0.4); yield* this.move([IDLE], 0.8);
    let failures = 0, dry = 0, g = null;                  // grabs in a row that came to nothing, and doses; and what it is going for
    for (;;) {
      const w = this.world, left = onTray(w).length, more = dry < 4 && w.pieces.some((p) => p.state === 'hopper');
      if (left && !g) { this.phase = 'picking'; this.landed(); g = plan(w, [this.pose], { patience: failures }); }
      if (!g && (!left || (more && left <= CONFIG.tray.leave))) {
        while (this.rampBusy) yield;
        if (!more) break;
        yield* this.dose(); dry = this.stats.doses[this.stats.doses.length - 1] ? 0 : dry + 1; yield* this.spread(); failures = 0; continue;
      }
      if (!g) {
        failures += 1; this.stats.nudges += 1; if (failures > 40) break;
        // if nudging does not free anything, shake the whole tray up as after a dose
        if (failures % 8 === 0) yield* this.spread(); else yield* this.nudge(failures); continue;
      }
      const p = g.piece; if (!(yield* this.pick(g))) { g = null; failures += 1; this.stats.missed += 1; yield* this.move([{ ...IDLE, open: this.pose.open }], 0.8); if (failures > 1) yield* this.nudge(failures); continue; }   // out of the camera's way first
      failures = 0;
      g = yield* this.place(p);
      if (!CONFIG.overlap) while (this.rampBusy) yield;
    }
    while (this.rampBusy) yield;
    this.phase = 'finished'; yield* this.aim(chuteTurn(3)); yield* this.move([HOME], 1.2); this.say('done');       // the chute may be pointing at where the arm parks
  }

  // one smooth motion through the given poses, finishing at rest a little before its time is up
  * move(knots, seconds) { yield* this.run(curve([{ ...this.pose }, ...knots]), seconds); }
  * run(path, seconds, settle = 0.12) {
    const n = steps(seconds - settle); for (let i = 1; i <= n; i += 1) { this.pose = path(sweep(i / n)); yield; }
    yield* wait(settle);
  }
  * jaw(to, seconds, stop = () => false) {
    const a = this.pose.open, n = steps(seconds);
    for (let i = 1; i <= n; i += 1) { this.pose = { ...this.pose, open: a + (to - a) * ease(i / n) }; yield; if (stop()) return true; }
    return false;
  }

  * pick(g) {
    const { world: w } = this, p = g.piece, A = CONFIG.arm;
    if (this.active !== p) yield* this.goTo(g, [{ ...this.pose }]);
    { // look again from up here: if it has shifted since it was chosen, line up afresh
      const c = w.pos(p), d = hypot(c[0] - g.seen[0], c[1] - g.seen[1], c[2] - g.seen[2]);
      if (d > 0.6) { const n = replan(w, p, [this.pose]); if (!n) { this.active = null; return false; } g = n; yield* this.jaw(g.open, 0.15); yield* this.move([{ ...g.hover, open: g.open }], Math.max(0.45, turning(this.pose, g.hover) / (170 * DEG))); }
    }
    const len = lineLength(g.at, g.hover), down = (u) => along(g.at, (1 - ease(u)) * len, g.hover), up = (u) => wayUp(g.at, g.hover, g.lift, u);
    yield* this.slide(down, A.dipS, 0.35, true);
    // Close. The jaw pushes the part against the fixed finger; it is held once both are touching.
    const grip = yield* this.close(p), lift = liftFor(w, { ...g.at, open: this.pose.open }, g.hover, grip ? { type: p.type, ...p.hold } : null); if (lift !== null) g.lift = lift;      // go by how it is really held
    yield* this.slide(up, A.dipS, 0.65, false);
    const both = grip && w.pieces.some((q) => q !== p && q.state === 'tray' && w.pos(q)[2] > TRAY.rim + 15);
    if (both) {                                          // another part has come up with it: put them back and shake them apart
      yield* this.slide((u) => up(1 - u), A.dipS); w.release(p); p.state = 'tray'; this.trayAsleep = false;
      yield* this.jaw(g.open, A.gripS); yield* this.slide((u) => down(1 - u), A.dipS);
    }
    if (!grip || both) { this.active = null; p.slipped = true; return false; }
    return true;
  }
  // over to a part, opening up on the way
  * goTo(g, from) { this.active = g.piece; this.say('pick', g.piece); this.phase = 'picking'; yield* this.run(over(from, g.hover), CONFIG.arm.moveS); }
  * close(p) {
    const w = this.world, A = CONFIG.arm, t0 = this.time; let grip = false;
    p.body.wakeUp(); this.trayAsleep = false;
    yield* this.jaw(0, A.gripS, () => { const j = w.gap(w.jawC, p); grip = j < 0.12 && w.gap(w.fingerC, p) < 0.12; return grip || j < -0.7; });   // or the servo stalls against something jammed
    if (grip) { w.grab(p, links(this.pose).gripper); p.upAt = [0, 0, 1]; }
    while (this.time - t0 < A.gripS) yield;
    return grip;
  }
  // Down to a part or back up from it, `path` giving the pose at each moment. Past `touch` of the
  // way the loose parts start to feel the fingers going down, or stop coming up.
  * slide(path, seconds, touch = 2, on = false) {
    const w = this.world, n = steps(seconds - 0.1), open = this.pose.open;
    for (let i = 1; i <= n; i += 1) { if (ease(i / n) > touch && w.fingersOn !== on) w.fingers(on); this.pose = { ...path(i / n), open }; yield; }
    yield* wait(0.1);
  }

  * place(p) {
    const w = this.world, A = CONFIG.arm; while (this.rampBusy) { this.phase = 'waiting'; yield; }     // the part before is long gone by now; if ever it is not, wait for it here
    this.phase = 'carrying'; const to = planPlace(w, p, this.pose, IDLE), path = onto(this.pose, to), n = steps(A.moveS - 0.1); p.lean = to.lean;
    for (let i = 1; i <= n; i += 1) { this.pose = path(sweep(i / n)); yield; }
    yield* wait(0.1);
    w.fingers(false); w.release(p); p.state = 'ramp'; this.phase = 'placing';
    yield* this.jaw(this.pose.open + RELEASE, A.gripS);
    this.active = null; this.rampPiece = p; this.ramp = this.dispatch(p); this.rampBusy = true;
    // From here the arm is out of the tray camera's way, so it can pick out the next part now and
    // go straight there. With nothing to go for it gets out from under the bucket.
    this.landed(); const way = leave(to, this.pose.open), next = CONFIG.overlap ? plan(w, way) : null;
    if (next) yield* this.goTo(next, way); else yield* this.run(off(to, this.pose.open, IDLE), A.moveS);
    return next;
  }
  // are the fingers still over the ramp, in its camera's way and in the way of it turning?
  overRamp() { const { p, R } = links(this.pose).gripper; return hypot(p[0] + R[0] * TOOL, p[1] + R[3] * TOOL) < 120; }

  // --- the ramp's program ------------------------------------------------------------
  * aim(b) {
    const a = this.turn, E = CONFIG.ramp.easeS, rate = CONFIG.ramp.degPerS * DEG, T = Math.max(0.05, Math.abs(b - a) / rate + E), n = steps(T);
    if (Math.abs(b - a) > 1e-9) for (let i = 1; i <= n; i += 1) { this.turn = a + (b - a) * swing(i / n, E / T); this.world.setRamp(this.turn, 0); yield; }
    this.turn = b; this.world.setRamp(b, 0);
  }
  * dispatch(p) {
    const w = this.world, C = CONFIG.ramp; yield* wait(CONFIG.classifier.settleS); while (this.overRamp()) yield;
    const bin = BINS.findIndex((b) => b.id === p.type.cat); this.say('read', p, bin);
    const b = chuteTurn(bin); yield* this.aim(b); yield* wait(0.08);
    const up = steps(C.lowerS); for (let i = 1; i <= up; i += 1) { this.tip = C.loweredDeg * DEG * ease(i / up); w.setRamp(b, this.tip); yield; }
    p.state = 'chute'; w.split(4); let t = 0;
    const gone = () => { const c = w.pos(p); return hypot(c[0], c[1]) > 262 || c[2] < 62; };
    let told = false; const tell = () => { if (told || !gone()) return; told = true; this.stats.sorted += 1; this.stats.byBin[bin] += 1; this.say('sorted', p, bin); };
    while (t < C.dwellS || (!gone() && t < 4)) { yield; t += DT; tell(); }
    if (!told) { told = true; this.stats.sorted += 1; this.stats.byBin[bin] += 1; this.say('sorted', p, bin); }
    const dn = steps(C.raiseS); for (let i = 1; i <= dn; i += 1) { this.tip = C.loweredDeg * DEG * (1 - ease(i / dn)); w.setRamp(b, this.tip); yield; }
    this.tip = 0; w.setRamp(b, 0); p.state = 'bin'; p.landed = this.time; p.bin = bin; this.bins[bin].push(p); this.rampPiece = null; this.rampBusy = false;
  }

  // --- the bucket --------------------------------------------------------------------
  * dose(again = 0, from = null) {
    const w = this.world, B = CONFIG.bucket; this.phase = 'dosing'; this.bucketAsleep = false; w.split(2); if (!again) this.say('dose'); for (const p of w.pieces) if (p.state === 'hopper') w.firm(p, false);
    const inside = from || w.pieces.filter((p) => p.state === 'hopper'), left = inside.length, last = left <= B.dose[1];
    const pick = B.aim[0] + Math.floor(w.random() * (B.aim[1] - B.aim[0] + 1)), aim = last ? left : left - pick < B.dose[0] + 2 ? Math.floor(left / 2) : pick;      // never leave a mere handful for the end
    // The tray camera counts parts as they drop off the end of the spout. The door takes a
    // moment to shut, so count the ones already sliding that will be over the lip by then.
    // How far a part has got is measured along the door, whatever angle that is at.
    let flow = 0;
    const count = () => {
      const a = this.door * DEG, ca = cos(a), sa = sin(a); let n = 0; flow = 0;
      for (const p of inside) {
        const c = w.pos(p), v = w.velocity(p), at = M.hinge[0] + (c[0] - M.hinge[0]) * ca + (c[2] - M.hinge[2]) * sa, vx = -(v[0] * ca + v[2] * sa);
        if (at < HOPPER.lip || c[2] < 98) { n += 1; continue; }
        if (!last && at < HOPPER.front + 6 && at - HOPPER.lip < vx * B.closeS) n += 1;
        if (at < HOPPER.front + 14 && vx > 45) flow += 1;
      }
      return n;
    };
    // Open until parts start to come, then hold there while they do.
    const phase = w.random() * 2 * PI; let deg = 0, t = 0, shaking = 0;
    while (t < (last ? 6 : 9)) {
      const n = count(); if (n >= (last ? left : aim) && deg >= B.crackDeg) break;
      deg = deg < B.crackDeg ? Math.min(B.crackDeg, deg + 40 * DT) : flow < B.steady || last ? Math.min(B.maxDeg, deg + (last ? 7 : B.creepDegPerS) * DT) : deg;
      if (deg >= B.crackDeg) shaking = Math.min(1, shaking + DT / 0.18);                 // the dither fades in: a jump here would kick the whole pile
      this.door = Math.max(0, deg + shaking * (last ? B.lastDeg : B.jiggleDeg) * sin(2 * PI * B.jiggleHz * t + phase)); w.setDoor(this.door); yield; t += DT;
      if (w.steps % 24 === 0) for (const p of inside) if (p.mouth) { const x = w.pos(p)[0]; if (x < 551.6 - p.type.size / 2 || x > 558 + p.type.size / 2) w.mouth(p, 0); }
    }
    yield* this.shut(inside); yield* wait(0.35);
    // fewer than it wanted: crack the door again rather than run a thin tray
    const now = inside.filter((p) => { const c = w.pos(p); return c[0] < HOPPER.front - 8 && c[2] < 140; }).length; if (!last && now < B.dose[0] && again < 3) { yield* this.dose(again + 1, inside); return; }
    this.stats.doses.push(this.landed());
  }
  // parts that have left the bucket belong to the tray now
  landed() { let n = 0; for (const p of this.world.pieces) if (p.state === 'hopper') { const c = this.world.pos(p); if (c[0] < HOPPER.front - 4 && c[2] < 140) { p.state = 'tray'; this.world.mouth(p, 0); n += 1; } } return n; }

  // Shut the door. Parts are lying right through the mouth when it does, so the lip above
  // it is a brush: whatever it comes down on stays where it is, bristles round it, and is
  // first out next time. A long part standing on end is taller than the mouth, and would be
  // caught between the door and the solid edge over the brush: the servo stalls there and
  // shakes until it topples, or after three goes just pulls the door to.
  * shut(inside) {
    const w = this.world, B = CONFIG.bucket; this.stalls = 0;
    for (;;) {
      const from = Math.max(0, this.door), n = steps(from / B.shutDegPerS + 0.12); let caught = false;
      for (let i = 1; i <= n && !caught; i += 1) {
        const deg = from * (1 - ease(i / n)); this.door = deg; w.setDoor(deg); yield;
        if (deg < 8) for (const p of inside) { const c = w.pos(p); if (c[0] < 520 || c[0] > 582) continue; if (!p.mouth && c[0] > 530 && c[2] < 172 && w.gap(w.brush, p) < -0.05) w.mouth(p, 1); if (p.mouth !== 2 && w.pinched(p)) { if (this.stalls < 3 && deg < B.crackDeg) caught = true; else w.mouth(p, 2); } }
      }
      if (!caught) break;
      const at = this.door, by = clamp(B.crackDeg - 0.5 - at, 0.4, B.stallDeg), m = steps(2 / B.jiggleHz); this.stalls += 1;     // not far enough to start the pile moving
      for (let i = 1; i <= m; i += 1) { const s = sin(PI * B.jiggleHz * i * DT); this.door = Math.max(0, at + by * s * s); w.setDoor(this.door); yield; }
    }
    this.door = 0; w.setDoor(0); this.shutAt = this.time; for (const p of w.pieces) if (p.state === 'hopper' && w.pos(p)[0] > HOPPER.front + 12) w.firm(p, true);
  }

  // --- the tray ----------------------------------------------------------------------
  // A 12 Hz servo under a pan on four springs. The pan heaves, slides and rocks a couple
  // of millimetres, and the timing between those decides where hopping parts go. Sliding
  // LEAD ahead of the heave walks everything one way; a quarter turn later it walks them
  // nowhere, unless the pan also rocks, which shifts the timing differently on each side
  // of the middle and so draws parts in from the walls or fans them out.
  // `walk` is x and y, -1 to 1. `gather` is 1 for toward the middle, -1 for outward.
  * shake(seconds, strength, steer) {
    const w = this.world, T = CONFIG.tray, W = 2 * PI * T.shakeHz, A = T.hornMm * sin(T.shakeDeg * DEG) * strength, n = steps(seconds), LEAD = 18 * DEG;
    this.phase = 'shaking'; this.trayAsleep = false; w.split(2); for (const p of w.pieces) if (p.state === 'tray') w.firm(p, false);
    for (let i = 1; i <= n; i += 1) {
      const t = i * DT, k = A * Math.max(0, Math.min(1, t / 0.12, (seconds - t) / 0.2)), { walk, gather } = steer(i / n), g = Math.abs(gather);
      const on = sin(W * t + LEAD), off = cos(W * t + LEAD), tilt = ((k * T.heave * T.rock * gather) / 77) * cos(W * t);
      w.setPan(k * T.slide * (walk[0] * on - g * off), k * T.slide * (walk[1] * on - g * off), k * T.heave * sin(W * t), tilt, -tilt); yield;
    }
    w.setPan(0, 0, 0); yield* wait(0.2); this.landed(); for (const p of w.pieces) if (p.state === 'tray') { w.firm(p, true); p.slipped = false; }
    yield* wait(T.settleS - 0.2); this.trayAsleep = false;
  }
  // After a dose: carry the heap away from the bucket and fan it out across the pan.
  spread() { const { carry, settle, turnover } = CONFIG.tray; return this.shake(CONFIG.tray.vibrateS, 1, (u) => (u < turnover ? carry : settle)); }
  // Between picks: turn over whatever is left and bring it back within easy reach. The arm
  // leans over to get to the far side and can only take a thin part there if it happens to
  // lie the right way; on its own side it can take one lying any way at all.
  nudge(tries) {
    const N = CONFIG.tray.nudge, left = this.world.pieces.filter((p) => p.state === 'tray').map((p) => this.world.pos(p)), to = [0, 1].map((k) => clamp((N.to[k] - left.reduce((s, c) => s + c[k], 0) / left.length) / N.pull, -1, 1));
    return this.shake(CONFIG.tray.nudgeS, N.strength + N.more * Math.min(tries, 5), () => ({ walk: to, gather: N.gather }));
  }
}
// how the arm swings across: gently away, gently in, and no more hurry in between than it needs
const sweep = (u) => u * u * (3 - 2 * u);
// constant speed with soft ends
const swing = (u, e) => { const k = clamp(e, 0.02, 0.5), v = 1 / (1 - k), r = (x) => (v * x * x) / (2 * k); return u <= 0 ? 0 : u >= 1 ? 1 : u < k ? r(u) : u > 1 - k ? 1 - r(1 - u) : r(k) + v * (u - k); };
const turning = (a, b) => Math.max(...['pan', 't1', 't2', 'phi', 'roll'].map((k) => Math.abs(a[k] - b[k])));   // the furthest any one joint has to go
