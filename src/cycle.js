// The run loop, and the machine state the renderer draws.
//
// This follows autosort/cycle.py step for step. The arm and the ramp overlap:
// the ramp classifies and dispenses one piece while the arm fetches the next.
// The one hard ordering is that the ramp must be clear before the arm places
// on it, so the cycle waits there and nowhere else.
//
//     arm    |--pick--||place|--pick--||place|--pick--|
//     ramp             |---dispatch---||---dispatch---|
//
// The sequencing is written as plain async code against a clock the renderer
// advances, so a dispatch running alongside a pick is one un-awaited promise,
// the same shape as the Future the Python uses.

import { CONFIG } from './config.js';
import { POSES, blend, solveIK, applyPose, tipOf, FORWARD_DEG } from './arm.js';
import { BINS, RAMP, RAMP_LOAD, TRAY, binAt } from './layout.js';

const CANCELLED = Symbol('cancelled');

export class Report {
  constructor() {
    this.sorted = 0; this.rejected = 0; this.doses = 0; this.pickFailures = 0;
    this.perLabel = {}; this.seconds = 0;
  }
  get perHour() { return this.seconds ? (3600 * this.sorted) / this.seconds : 0; }
  get secondsPerPiece() { return this.sorted ? this.seconds / this.sorted : 0; }
}

export class Cycle {
  constructor(world, machine, onEvent) {
    this.world = world; this.machine = machine;
    this.onEvent = onEvent || (() => {});
    this.now = 0;
    this.timers = [];
    this.generation = 0;
    this.running = false;
    this.finished = false;

    this.pose = { ...POSES.home };
    this.anim = null;
    this.rampDeg = RAMP.loadDeg;        // parked facing the arm, ready to be loaded
    this.rampTarget = this.rampDeg;
    this.rampTilt = 0;
    this.tiltTarget = 0;
    this.bucketDeg = 0;
    this.bucketTarget = 0;
    this.shaking = false;
    this.shakeAngle = 0;
    this.shakePhase = 0;
    this.report = new Report();
    this.held = [];
    this.onRamp = [];
    this.status = 'idle';
    this.lastRead = null;
    applyPose(this.machine, this.pose);
  }

  // --- clock ------------------------------------------------------------------
  wait(seconds) {
    const gen = this.generation;
    if (seconds <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.timers.push({ at: this.now + seconds, resolve, reject, gen });
    });
  }

  cancel() {
    this.generation += 1;
    for (const t of this.timers) t.reject(CANCELLED);
    this.timers = [];
  }

  advanceClock(dt) {
    this.now += dt;
    if (!this.timers.length) return;
    const due = this.timers.filter((t) => t.at <= this.now);
    if (!due.length) return;
    this.timers = this.timers.filter((t) => t.at > this.now);
    for (const t of due) t.resolve();
  }

  // --- motion ------------------------------------------------------------------
  moveTo(target, seconds) {
    this.anim = { from: { ...this.pose }, to: { ...this.pose, ...target }, t: 0, dur: seconds };
    return this.wait(seconds);
  }

  grip(value) {
    return this.moveTo({ gripper: value }, CONFIG.arm.gripS);
  }

  // Joint angles that put the gripper at a point in machine millimetres.
  poseFor(x, y, z, extra = {}) {
    const s = solveIK(x, y, z);
    return s ? { ...s, ...extra } : null;
  }

  // --- the run ------------------------------------------------------------------
  async run() {
    const cfg = CONFIG;
    const started = this.now;
    let emptyDoses = 0;
    let failures = 0;
    let pending = null;

    const settle = async (p) => {
      if (!p) return;
      const r = await p;
      this.report.sorted += 1;
      this.report.perLabel[r.label] = (this.report.perLabel[r.label] || 0) + 1;
      if (r.label === 'unknown') this.report.rejected += 1;
      this.onEvent('sorted', r);
    };

    try {
      while (this.report.sorted < cfg.run.targetPieces) {
        if (failures >= cfg.run.maxPickFailures) {
          this.finish('too many failed picks'); return;
        }

        // 1. Restock. Dosing shakes the tray, so the ramp must be done first
        //    or the piece on it walks off.
        if (this.world.onTray.length === 0) {
          await settle(pending); pending = null;
          if (emptyDoses >= cfg.bucket.emptyDoses) { this.finish('bucket empty'); return; }
          if (!this.world.inBucket.length && !this.world.onTray.length) {
            this.finish('bucket empty'); return;
          }
          this.status = 'dosing';
          this.bucketTarget = cfg.bucket.openDeg;
          this.world.releaseDose();
          this.report.doses += 1;
          await this.wait(cfg.bucket.openS);
          this.bucketTarget = 0;
          await this.vibrate(cfg.tray.vibrateS);
          emptyDoses = this.world.onTray.length === 0 ? emptyDoses + 1 : 0;
          continue;
        }
        emptyDoses = 0;

        // 2. Find a piece that is clear of its neighbours.
        this.status = 'looking';
        const grasp = this.world.findGrasp();
        if (!grasp) {
          await this.vibrate(cfg.tray.nudgeS);
          failures += 1;
          continue;
        }

        // 3. Pick it. The long step, and the one the ramp overlaps.
        this.status = 'picking';
        const ok = await this.pick(grasp);
        if (!ok) {
          await this.vibrate(cfg.tray.nudgeS);
          failures += 1;
          this.report.pickFailures += 1;
          this.onEvent('pickfail');
          continue;
        }
        failures = 0;

        // 4. The ramp has to be clear, and swung round to face the arm,
        //    before the arm can let go onto it.
        await settle(pending); pending = null;
        this.status = 'placing';
        await this.toRamp(RAMP.loadDeg);
        await this.place();

        // 5. Classify and dispense while the arm goes back for the next piece.
        pending = this.dispatch();
        if (!cfg.run.overlap) { await settle(pending); pending = null; }
      }
      await settle(pending);
      this.finish('target reached');
    } catch (e) {
      if (e !== CANCELLED) throw e;
    } finally {
      this.report.seconds = this.now - started;
    }
  }

  finish(why) {
    this.running = false;
    this.finished = true;
    this.status = why;
    this.onEvent('done', { why, report: this.report });
  }

  async vibrate(seconds) {
    this.status = 'shaking';
    this.shaking = true;
    await this.wait(seconds);
    this.shaking = false;
    await this.wait(CONFIG.tray.settleS);
  }

  // open, hover, descend, close, lift  ==  grip + 3 moves + grip  ==  pick_s
  async pick(grasp) {
    const ik = CONFIG.arm.ik;
    const hover = this.poseFor(grasp.x, grasp.y, TRAY.deckZ + ik.approachClearance);
    const down = this.poseFor(grasp.x, grasp.y, TRAY.deckZ + 6);
    if (!hover || !down) return false;         // out of reach

    await this.grip(70);
    await this.moveTo({ ...hover, gripper: 70 }, CONFIG.arm.moveS);
    await this.moveTo({ ...down, gripper: 70 }, CONFIG.arm.moveS);

    // the gripper closes on whatever is actually there
    const got = this.world.onTray.includes(grasp.group[0])
      && this.world.rng() < CONFIG.arm.pickSuccess;
    await this.grip(got ? 22 : CONFIG.arm.gripperEmptyPos ?? 5);
    if (got) {
      this.held = grasp.group.slice();
      for (const p of this.held) p.state = 'held';
    }
    await this.moveTo({ ...hover, gripper: got ? 22 : 5 }, CONFIG.arm.moveS);
    return got;
  }

  // traverse, open, return  ==  2 moves + grip  ==  place_s
  async place() {
    const load = this.poseFor(RAMP_LOAD.x, RAMP_LOAD.y, RAMP_LOAD.z + 8);
    await this.moveTo({ ...load, gripper: 22 }, CONFIG.arm.moveS);
    await this.grip(70);
    this.onRamp = this.held;
    this.held = [];
    for (let i = 0; i < this.onRamp.length; i += 1) {
      const p = this.onRamp[i];
      p.state = 'ramp';
      p.sr = RAMP.loadRadius + i * 9;
      p.sv = 0;
    }
    await this.moveTo({ ...POSES.trayHover, gripper: 70 }, CONFIG.arm.moveS);
  }

  // Swing the chute to an angle and wait out the travel.
  async toRamp(deg) {
    const delta = Math.abs(deg - this.rampDeg);
    this.rampTarget = deg;
    await this.wait(delta / CONFIG.ramp.degPerS);
    this.rampDeg = deg;
  }

  // Measure what is on the ramp, turn to its bin, and tip it in.
  async dispatch() {
    const group = this.onRamp;
    this.onRamp = [];
    await this.wait(CONFIG.classifier.settleS);

    const read = group.length ? this.world.classify(group) : { label: 'unknown', shape: null, m: null, why: 'nothing on the ramp' };
    this.lastRead = { ...read, count: group.length };
    this.onEvent('read', this.lastRead);

    const bin = binAt(read.label);
    await this.toRamp(bin.rampDeg);
    for (const p of group) p.binLabel = read.label;

    // lower, let it slide, raise
    this.tiltTarget = CONFIG.ramp.loweredDeg;
    await this.wait(CONFIG.ramp.lowerS);
    for (const p of group) if (p.state === 'ramp') p.state = 'sliding';
    await this.wait(CONFIG.ramp.dwellS);
    this.tiltTarget = 0;
    await this.wait(CONFIG.ramp.raiseS);
    await this.toRamp(RAMP.loadDeg);      // back round for the next piece
    return { label: read.label, read, group };
  }

  // --- per-frame ------------------------------------------------------------------
  tick(dt) {
    if (!this.running) return;
    this.advanceClock(dt);

    if (this.anim) {
      this.anim.t = Math.min(1, this.anim.t + dt / this.anim.dur);
      this.pose = blend(this.anim.from, this.anim.to, this.anim.t);
      if (this.anim.t >= 1) this.anim = null;
    }
    applyPose(this.machine, this.pose);

    const step = CONFIG.ramp.degPerS * dt;
    this.rampDeg += clamp(this.rampTarget - this.rampDeg, -step, step);
    const tiltRate = CONFIG.ramp.loweredDeg / (this.tiltTarget > this.rampTilt
      ? CONFIG.ramp.lowerS : CONFIG.ramp.raiseS);
    this.rampTilt += clamp(this.tiltTarget - this.rampTilt, -tiltRate * dt, tiltRate * dt);
    this.bucketDeg += clamp(this.bucketTarget - this.bucketDeg, -90 * dt, 90 * dt);

    if (this.shaking) {
      this.shakePhase += dt * CONFIG.tray.shakeHz * Math.PI * 2;
      this.shakeAngle = Math.sin(this.shakePhase) * CONFIG.tray.shakeDeg;
    } else {
      this.shakeAngle *= Math.exp(-14 * dt);
    }

    // where the gripper is, for whatever it is carrying
    const tip = tipOf(this.machine);
    const ctx = {
      shaking: this.shaking,
      shakeAngle: this.shakeAngle,
      rampDeg: this.rampDeg + RAMP.pointsAt,   // commanded angle -> world azimuth
      rampTilt: this.rampTilt,
      bucketDeg: this.bucketDeg,
      gripper: {
        x: tip.x, y: tip.y, z: tip.z,
        yaw: (this.pose.shoulder_pan + FORWARD_DEG) * (Math.PI / 180),
        pitch: 0,
      },
    };
    this.world.step(dt, ctx);
    this.frame = ctx;
  }
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
