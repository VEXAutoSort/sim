// The machine as the parts feel it: every surface they can touch, taken from the
// CAD, and the five things that move. Rigid-body physics by Rapier.
//
// Everything here is in millimetres except inside Rapier, which gets centimetres.
import M from './machine-data.js';
import { CONFIG, BINS } from './config.js';
import { bucketful } from './pieces.js';
import { PI, DEG, sin, cos, clamp, random, mul, rotX, rotY, rotZ, apply, add, quat, matrix } from './detmath.js';
import { links } from './arm.js';
import { UP, TRAY, RING, BIN, binAngle, doorFrame, panFrame, rampFrames } from './motion.js';
export * from './motion.js';

const S = 0.1, PAD = 0.1;
export const DT = 1 / 240;
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// who touches whom
const PIECE = 1, MACHINE = 2, FINGER = 4, WALL = 8, QUERY = 16, BRUSH = 32, LIP = 64, GUARD = 128, SIDE = 256;
const group = (is, hits) => ((is << 16) | hits) >>> 0;
const MOUTH = [LIP | BRUSH, LIP, 0], G_PIECE = MOUTH.map((m) => group(PIECE, PIECE | MACHINE | FINGER | QUERY | GUARD | m)), G_SIDE = MOUTH.map((m) => group(SIDE, MACHINE | FINGER | QUERY | GUARD | m));
const G_MACHINE = group(MACHINE, PIECE | SIDE | QUERY);
const G_FINGER = group(FINGER, PIECE | SIDE), G_WALL = group(WALL, QUERY);
export const ASK_ALL = group(QUERY, PIECE | SIDE | MACHINE | WALL | LIP), ASK_SOLID = group(QUERY, MACHINE | WALL | LIP);

// --- places ----------------------------------------------------------------------
export const HOPPER = { x0: 558, x1: 685, y0: -6.85, y1: 107.45, floor: 152.58, top: 241, front: 551.5, lip: 527.5 };        // lip: the end of the spout
export const PLATFORM = { x: 1.4, y: 1.8, floor: 167.19 + UP };
export class World {
  constructor(R, { seed = 1, bucket = 1, start = null } = {}) {
    this.R = R; this.random = random(seed);
    const w = this.w = new R.World({ x: 0, y: 0, z: -981 });
    w.timestep = DT; w.lengthUnit = 5; w.numSolverIterations = 4;
    // Contacts are stiff springs. At the engine's own 30 Hz the bottom of a full bucket sinks
    // three or four millimetres into the door; at 120 it is half a millimetre at worst.
    w.integrationParameters.contact_natural_frequency = 120;
    this.steps = 0; this.parts = 1; this.movers = []; this.pieces = [];
    this.build();
    this.load(bucket, start);
  }

  // --- colliders --------------------------------------------------------------------
  hang(desc, body, { at = [0, 0, 0], R = I3, mu = 0.35, e = 0.08, g = G_MACHINE } = {}) {
    return this.w.createCollider(desc.setTranslation(at[0] * S, at[1] * S, at[2] * S).setRotation(quat(R)).setFriction(mu).setRestitution(e).setCollisionGroups(g), body);
  }
  // an axis-aligned box in its body's own frame, given by its limits
  box(body, x0, x1, y0, y1, z0, z1, o = {}) {
    return this.hang(this.R.ColliderDesc.cuboid(((x1 - x0) / 2) * S, ((y1 - y0) / 2) * S, ((z1 - z0) / 2) * S), body, { ...o, at: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] });
  }
  hull(body, pts, o) { return this.hang(this.R.ColliderDesc.convexHull(Float32Array.from(pts.flat(), (v) => v * S)), body, o); }
  // a polygon in x-z, pushed along y
  slab(body, poly, y0, y1, o) { return this.hull(body, poly.flatMap(([x, z]) => [[x, y0, z], [x, y1, z]]), o); }

  mover(p, R = I3) {
    const body = this.w.createRigidBody(this.R.RigidBodyDesc.kinematicPositionBased().setTranslation(p[0] * S, p[1] * S, p[2] * S).setRotation(quat(R)));
    const m = { body, p, R, still: true, next: null }; this.movers.push(m); return m;
  }
  // Parts have no rolling resistance in the engine; the angular damping they carry stands in for it.
  // ask for a new pose. It is reached at the end of the next step, at a real velocity.
  drive(m, p, R) { m.next = { p, R }; }

  build() {
    const { R } = this, fixed = this.fixed = this.w.createRigidBody(R.RigidBodyDesc.fixed());
    const b = (...a) => this.box(fixed, ...a), wall = { g: G_WALL };
    b(-480, 1074, -539, 610, -40, 0, { mu: 0.5 });                                       // table

    // bucket stand and hopper. The brush hanging into the door's notch is what holds the parts back.
    b(551.6, 691.4, -25.9, -13.2, 0, 241.4); b(551.6, 691.4, 115.1, 126.5, 0, 241.4); b(551.6, 691.4, -13.2, 115.1, 0, 12.7);
    this.lip = b(551.6, 558, -13.2, 113.8, 184, 247.5, { g: group(LIP, PIECE | SIDE | QUERY) }); this.brush = b(551.6, 558, 14.7, 85.9, HOPPER.floor + 0.5, 184, { g: group(BRUSH, PIECE | SIDE) });
    b(685, 691.3, -13.2, 113.8, 184, 247.5); b(551.6, 691.3, -13.2, -6.85, 184, 247.5); b(551.6, 691.3, 107.45, 113.8, 184, 247.5);
    b(389.9, 549.9, -29.5, 130.5, 0, 34.4);                                              // tray base

    // door: pivots at the back, so its front swings down toward the tray
    const [hx, hy, hz] = M.hinge, sp = M.spout, door = this.door = this.mover([hx, hy, hz]);
    const d = (x0, x1, y0, y1, z0, z1, mu = 0.3) => this.box(door.body, x0 - hx, x1 - hx, y0 - hy, y1 - hy, z0 - hz, z1 - hz, { mu });
    const df = HOPPER.floor; d(551.5, 691.2, -13.2, 113.8, 143.5, df, 0.12);
    d(551.5, 691.2, -13.2, -6.85, df, 183.6); d(551.5, 691.2, 107.45, 113.8, df, 183.6); d(684.9, 691.2, -13.2, 113.8, df, 183.4);
    for (const [corner, inner] of [[-6.85, 12.1], [107.45, 88.5]]) this.hull(door.body, [df, 183.6].flatMap((z) => [[551.5, inner], [551.5, corner], [559.2, corner]].map(([x, y]) => [x - hx, y - hy, z - hz])), { mu: 0.3 });
    const x1 = sp.front, x0 = x1 - sp.len, z = sp.floor;
    this.slab(door.body, [[x0, z - 3.4], [x1, z - 6.4], [x1 + 20, z - 6.4], [x1 + 20, z], [x0, z]], sp.y0 - sp.wall, sp.y1 + sp.wall, { mu: 0.12 });   // runs on under the door, so there is no seam to be forced into
    for (const [a, c] of [[sp.y0 - sp.wall, sp.y0], [sp.y1, sp.y1 + sp.wall]]) this.slab(door.body, [[x0, z - 3.4], [x1, z - 6.4], [x1, z + 24], [x0, z + 10]], a, c, { mu: 0.3 });

    // tray pan, on its springs
    const pan = this.pan = this.mover([0, 0, 0]), t = TRAY, q = (...a) => this.box(pan.body, ...a);
    q(389.9, 549.9, -29.5, 130.5, 70.4, t.floor);
    q(389.9, t.x0, -29.5, 130.5, 70.4, t.rim); q(t.x1, 549.9, -29.5, 130.5, 70.4, t.rim); q(389.9, 549.9, -29.5, t.y0, 70.4, t.rim); q(389.9, 549.9, t.y1, 130.5, 70.4, t.rim);
    for (const [cx, sx] of [[t.x0, 1], [t.x1, -1]]) for (const [cy, sy] of [[t.y0, 1], [t.y1, -1]]) this.hull(pan.body, [t.floor, t.rim].flatMap((h) => [[cx, cy, h], [cx + sx * 4.1, cy, h], [cx, cy + sy * 4.1, h]]), {});
    // About one part in three thousand hops clear over the tray's 14 mm wall while it shakes. This
    // carries the wall up a little further, unseen, for the loose parts and nothing else. Under
    // the spout there is only room for a few millimetres of it.
    const guard = (x0_, x1_, y0_, y1_, top) => this.box(pan.body, x0_, x1_, y0_, y1_, t.rim, top, { g: group(GUARD, PIECE | SIDE), mu: 0.1, e: 0 });
    guard(386.9, t.x0, -32.5, 133.5, t.rim + 34); guard(386.9, 549.9, -32.5, t.y0, t.rim + 34); guard(386.9, 549.9, t.y1, 133.5, t.rim + 34); guard(t.x1, 549.9, -32.5, 133.5, t.rim + 5.5);
    for (const x of [443.7, 496.2]) for (const y of [23.1, 77.8]) this.hang(R.ColliderDesc.cylinder(0.2, 0.25), pan.body, { at: [x, y, 78.4], R: rotX(PI / 2) });  // motor screws, 2 mm proud of the floor

    // ramp head: shaft, frame and chute turn together; only the platform tips
    const turn = this.turn = this.mover([0, 0, 0]), n = [0, 0.4789, 0.8779], dn = 165.28 + UP * n[2], slope = rotX(-CHUTE), along = [0, 0.8779, -0.4789];
    const chute = (cx, hw, s0, s1, h0, h1) => { const s = (s0 + s1) / 2, h = (h0 + h1) / 2; this.hang(R.ColliderDesc.cuboid(hw * S, ((s1 - s0) / 2) * S, ((h1 - h0) / 2) * S), turn.body, { at: [cx + M.chute[0], along[1] * s + n[1] * (dn + h) + M.chute[1], along[2] * s + n[2] * (dn + h) + M.chute[2]], R: slope, mu: 0.2 }); };
    const lift = -UP * 0.4789, s0 = -35 + lift, s1 = 193.8 + lift;
    chute(-0.1, 38, s0, s1, -6, 0); chute(-35.1, 3, s0, s1, 0, 23.9); chute(34.9, 3, s0, s1, 0, 23.9);
    const f = (...a) => this.box(turn.body, ...a.slice(0, 4), a[4] + UP, a[5] + UP);
    f(-76, 76, -40, 84, 108.3, 116.2); f(-108.8, -57, -13.1, 51.7, 116.2, 182.3); f(66.1, 75.5, 15, 51.7, 116.2, 182.3); f(-20, 20, -20, 20, 116.2, 130.2);

    const [tx, ty, tz] = M.tilt, tip = this.tip = this.mover([tx, ty, tz + UP]);
    const g = (x0_, x1_, y0_, y1_, z0_, z1_) => this.box(tip.body, x0_ - tx, x1_ - tx, y0_ - ty, y1_ - ty, z0_ - tz, z1_ - tz, { mu: 0.26, e: 0.02 });
    g(-36.6, 39.4, -52.8, 45.1, 152.6, 167.19); g(-36.6, -29.8, -52.8, 45.1, 167.19, 172.5); g(32.6, 39.4, -52.8, 45.1, 167.19, 172.5); g(-36.6, 39.4, -52.8, -41.5, 167.19, 172.5);

    for (let i = 0; i < BINS.length; i += 1) {
      const a = binAngle(i) * DEG, Rb = rotZ(a), c = [RING.r * cos(a), RING.r * sin(a), 0];
      const s = (x0_, x1_, y0_, y1_, z0_, z1_) => this.hang(R.ColliderDesc.cuboid(((x1_ - x0_) / 2) * S, ((y1_ - y0_) / 2) * S, ((z1_ - z0_) / 2) * S), fixed, { at: add(c, apply(Rb, [(x0_ + x1_) / 2, (y0_ + y1_) / 2, (z0_ + z1_) / 2])), R: Rb, mu: 0.45, e: 0.03 });
      const B = BIN; s(-B.hx, B.hx, -B.hy, B.hy, 0, B.floor); s(-B.hx, B.x0, -B.hy, B.hy, 0, B.rim); s(B.x1, B.hx, -B.hy, B.hy, 0, B.rim); s(-B.hx, B.hx, -B.hy, B.y0, 0, B.rim); s(-B.hx, B.hx, B.y1, B.hy, 0, B.rim);
    }

    // things only the arm has to keep clear of
    b(-15, 15, -163, -137, 0, 350 + UP, wall); b(-15, 15, -150, -30, 309.4 + UP, 323 + UP, wall); b(-36.2, 36.2, -36.1, 36.2, 309.4 + UP, 345 + UP, wall);   // ramp camera
    b(450.7, 487.3, -134.8, -97.4, 0, 560, wall); b(422.5, 515.5, -134.8, -97.4, 0, 14, wall);                                                         // tray camera mast
    this.hang(R.ColliderDesc.cylinder(5.1, 7.2), fixed, { at: [0, 0, 51 + UP], R: rotX(PI / 2), ...wall });

    // the gripper's two fingers. They only exist for the parts while the arm is down among them.
    const H = M.hulls, far = [0, 0, 900], fg = { mu: 0.8, e: 0, g: G_FINGER };
    this.finger = this.mover(far); this.jaw = this.mover(far);
    this.fingerC = this.hull(this.finger.body, H.finger, fg); this.jawC = this.hull(this.jaw.body, H.jaw, fg); this.palmC = this.hull(this.finger.body, H.palm, fg);
    this.fingers(false);
    // the same shapes for asking "would the arm fit here?". Left to itself the engine works each
    // one out again from its corners at every question, so keep hold of them.
    // `padded` is the same arm 0.6 mm fatter all round, for the ways between one place and another.
    const keep = (s) => { const raw = s.intoRaw(); raw.free = () => {}; s.intoRaw = () => raw; return s; }, corners = (pts) => Float32Array.from(pts.flat(), (v) => v * S);
    this.shapes = {}; this.padded = {}; for (const k in H) { this.shapes[k] = keep(new R.ConvexPolyhedron(corners(H[k]), null)); this.padded[k] = keep(new R.RoundConvexPolyhedron(corners(H[k]), null, 0.6 * S)); }
    const solids = new Map(); this.solid = (type) => { if (!solids.has(type)) solids.set(type, { exact: keep(new R.ConvexPolyhedron(corners(type.points), null)), padded: keep(new R.RoundConvexPolyhedron(corners(type.points), null, 0.6 * S)) }); return solids.get(type); };
  }

  // Put the fingers exactly where the arm is before the parts can feel them. Simply
  // enabling them would sweep them there from their last position in one step.
  fingers(on) {
    if (on && !this.fingersOn && this.links) {
      for (const [m, l] of [[this.finger, this.links.gripper], [this.jaw, this.links.jaw]]) { m.p = l.p; m.R = l.R; m.body.setTranslation({ x: l.p[0] * S, y: l.p[1] * S, z: l.p[2] * S }, false); m.body.setRotation(quat(l.R), false); }
    }
    this.fingersOn = on; for (const c of [this.fingerC, this.jawC, this.palmC]) c.setEnabled(on);
  }

  // --- parts ------------------------------------------------------------------------
  // `start` is where every part lay after bucket number `bucket` was poured; the number also
  // fixes the order they are listed in, so the two always belong together.
  load(bucket, start) {
    const { R, w } = this, D = R.ColliderDesc, list = bucketful(), rnd = random(bucket);
    for (let i = list.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    list.forEach((type, i) => {
      const s = type.shape, at = start ? start.slice(i * 7, i * 7 + 7) : [600, 50, 400 + i * 45, 0, 0, 0, 1];
      const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(at[0] * S, at[1] * S, at[2] * S).setRotation({ x: at[3], y: at[4], z: at[5], w: at[6] })
        .setLinearDamping(0.15).setAngularDamping(3).setCcdEnabled(true));
      // Two quirks of the engine to work round. A true cylinder lying on its side rolls for ever,
      // because its contacts are a third of a percent out, so round parts are many-sided. And a flat
      // face is only held up at the first four of its corners, so a many-sided gear lying on another
      // balances on a sliver of its rim, rocks and sinks in. So inside every round part is a true
      // cylinder, a tenth of a millimetre longer, for it to lie flat on; and the ends of anything
      // six-sided stand that much proud inside four of its corners.
      const cs = [], put = (desc, { rho = type.rho, side = false } = {}) => { const c = w.createCollider(desc.setDensity(rho).setFriction(type.mu).setRestitution(0.12).setCollisionGroups((side ? G_SIDE : G_PIECE)[0]), body); c.side = side; cs.push(c); };
      const hull = (pts) => D.convexHull(Float32Array.from(pts.flat(), (v) => v * S));
      const round = (d, n, z0, z1, ends = true) => {
        const r = (d / 2) * (2 / (1 + cos(PI / n))), o = [], pad = ends ? PAD : 0;
        for (const z of [z0 + pad, z1 - pad]) for (let k = 0; k < n; k += 1) { const a = ((k + 0.5) * 2 * PI) / n; o.push([r * cos(a), r * sin(a), z]); }
        put(hull(o), { side: ends }); if (ends) put(D.cylinder(((z1 - z0) / 2) * S, r * cos(PI / n) * 0.99 * S).setTranslation(0, 0, ((z0 + z1) / 2) * S).setRotation(quat(rotX(PI / 2))), { rho: 0 });
      };
      if (s.k === 'hex') { const r = s.af / Math.sqrt(3), o = []; for (const e of [-1, 1]) for (let k = 0; k < 6; k += 1) { const x = r * cos((k * PI) / 3), y = r * sin((k * PI) / 3); o.push([x, y, e * (s.h / 2 - PAD)]); if (k % 3 < 2) o.push([x * 0.95, y * 0.95, (e * s.h) / 2]); } put(hull(o)); }
      if (s.k === 'cyl') round(s.d - (type.teeth ? 0.5 : 0), type.teeth ? Math.min(type.teeth, 24) : s.d > 15 ? 16 : 12, -s.h / 2, s.h / 2);
      if (s.k === 'box') put(D.cuboid((s.x / 2) * S, (s.y / 2) * S, (s.z / 2) * S));
      if (s.k === 'screw') { const L = s.len + s.headH; round(s.shank, 10, -L / 2, L / 2 - s.headH, false); round(s.head, 10, L / 2 - s.headH, L / 2); }
      this.pieces.push({ id: i, type, body, colliders: cs, state: 'hopper' });
    });
  }
  pos(p) { const t = p.body.translation(); return [t.x / S, t.y / S, t.z / S]; }
  rot(p) { return matrix(p.body.rotation()); }
  velocity(p) { const v = p.body.linvel(); return [v.x / S, v.y / S, v.z / S]; }
  speed(p) { const v = p.body.linvel(); return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) / S; }
  outline(p) { const c = this.pos(p), Rp = this.rot(p); return p.type.points.map((v) => add(c, apply(Rp, v))); }

  // hold a part rigidly in the gripper, exactly as it was when both fingers met it
  grab(p, frame) {
    const Rp = this.rot(p), c = this.pos(p), t = frame.R, d = [c[0] - frame.p[0], c[1] - frame.p[1], c[2] - frame.p[2]];
    const inv = [t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]];
    p.hold = { p: apply(inv, d), R: mul(inv, Rp) }; p.state = 'held'; this.held = p;
    p.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
  }
  release(p) { p.body.setBodyType(this.R.RigidBodyType.Dynamic, true); this.firm(p, false); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); p.body.setAngvel({ x: 0, y: 0, z: 0 }, true); p.hold = null; this.held = null; }

  // Rolling resistance. The engine has none, so a screw on a level tray would roll for
  // ever; real ones stop within a turn. Loose while things shake, firm once they are still.
  firm(p, on) { const pile = p.state === 'hopper'; p.body.setLinearDamping(on ? (pile ? 40 : 5) : 0.15); p.body.setAngularDamping(on ? (pile ? 100 : 16) : 3); }

  // Put a pile that has stopped to sleep. Parts pressed together tremble for ever, and an
  // awake pile costs forty times as much, so what counts is whether anything has got
  // anywhere since the last look. All of it or none of it: a part put to sleep beside
  // moving ones is no longer held up by its neighbours.
  rest(test, floor, moved = 0.5) {
    let still = !floor || floor.still;
    for (const p of this.pieces) if (test(p)) { const c = this.pos(p), a = p.was; if (!a || Math.abs(c[0] - a[0]) > moved || Math.abs(c[1] - a[1]) > moved || Math.abs(c[2] - a[2]) > moved) still = false; p.was = c; }
    if (still) for (const p of this.pieces) if (test(p)) p.body.sleep();
    return still;
  }

  // The solver can spit out a part it finds squeezed at half a metre a second, enough to
  // clear the tray's 14 mm rim. Nothing between the bucket's mouth and the tray can really
  // be going faster than this: up 0.4 m/s (an 8 mm hop), sideways 0.3, down the door 0.55.
  calm() {
    for (const p of this.pieces) if (p.state === 'tray' || p.state === 'hopper') {
      if (p.body.translation().x > 56) continue; const v = p.body.linvel();
      if (v.z > 40 || Math.abs(v.y) > 30 || Math.abs(v.x) > 55) p.body.setLinvel({ x: clamp(v.x, -55, 55), y: clamp(v.y, -30, 30), z: Math.min(v.z, 40) }, true);
    }
  }

  // smallest gap between a finger and a part, in mm; Infinity when they are not near each other
  gap(c, p) {
    let g = Infinity;
    for (const k of p.colliders) this.w.contactPair(c, k, (m) => { for (let i = 0; i < m.numContacts(); i += 1) g = Math.min(g, m.contactDist(i) / S); });
    return g;
  }
  // is this part standing in the bucket's mouth, squeezed between the door and the solid edge over the brush?
  pinched(p) {
    let edge = false; for (const k of p.colliders) this.w.contactPair(this.lip, k, (m) => { if (Math.abs(m.normal().z) > 0.5) for (let i = 0; i < m.numContacts(); i += 1) if (m.contactDist(i) / S < -0.3) edge = true; });
    if (!edge) return false; const z = this.outline(p).map((v) => v[2]); return Math.max(...z) - Math.min(...z) > 27;
  }
  // does this shape, put here, touch anything in `ask` other than the listed parts?
  hits(shape, frame, ask, except) {
    let hit = null;
    this.w.intersectionsWithShape({ x: frame.p[0] * S, y: frame.p[1] * S, z: frame.p[2] * S }, quat(frame.R), shape, (c) => { if (except && c.parent() && except.body.handle === c.parent().handle) return true; hit = c; return false; }, undefined, ask);
    return hit;
  }

  // the deepest it goes into any of them, in mm
  inside(shape, frame, ask, except) { return this.depth(shape, { x: frame.p[0] * S, y: frame.p[1] * S, z: frame.p[2] * S }, quat(frame.R), ask, except && except.body); }
  through(collider, ask) { return this.depth(collider.shape, collider.translation(), collider.rotation(), ask, collider.parent()); }
  depth(shape, at, q, ask, own) {
    let d = 0; const near = []; this.w.intersectionsWithShape(at, q, shape, (c) => { if (!own || !c.parent() || own.handle !== c.parent().handle) near.push(c); return true; }, undefined, ask);
    for (const c of near) { const k = c.contactShape(shape, at, q, 0); d = Math.max(d, k ? -k.distance / S : 0.001); } return d;
  }

  // Nearest approach of a shape to one part: how far apart, and which way the shape would push it.
  touch(shape, frame, p, reach = 6) {
    let best = null; const at = { x: frame.p[0] * S, y: frame.p[1] * S, z: frame.p[2] * S }, q = quat(frame.R);
    for (const c of p.colliders) { const k = c.contactShape(shape, at, q, reach * S); if (k && (!best || k.distance < best.gap * S)) best = { gap: k.distance / S, push: [-k.normal1.x, -k.normal1.y, -k.normal1.z], z: k.point1.z / S }; }
    return best;
  }

  // What the bucket's mouth is to one part. 0: a wall. 1: the brush gives way to it, because
  // the door is closing on it. 2: so does the edge above, for a long part caught standing up.
  // It is a wall again once the part has gone through.
  mouth(p, gives) { if ((p.mouth || 0) === gives) return; p.mouth = gives; for (const c of p.colliders) c.setCollisionGroups((c.side ? G_SIDE : G_PIECE)[gives]); }

  // A part dropping off the chute covers 6 mm in a step, and the door lifts a kilo of parts at
  // once. For moments like those, split the step up and make the contacts stiffer.
  split(n) { if (this.parts === n) return; this.parts = n; this.w.timestep = DT / n; this.w.integrationParameters.contact_natural_frequency = n > 1 ? 480 : 120; }

  // --- one tick -----------------------------------------------------------------------
  // `pose` is the arm's pose for the end of this step.
  step(pose) {
    const L = this.links = links(pose), to = [];
    if (this.fingersOn) { this.drive(this.finger, L.gripper.p, L.gripper.R); this.drive(this.jaw, L.jaw.p, L.jaw.R); }
    for (const m of this.movers) {
      const n = m.next; let moved = false;
      if (n) { for (let i = 0; i < 3 && !moved; i += 1) moved = n.p[i] !== m.p[i]; for (let i = 0; i < 9 && !moved; i += 1) moved = n.R[i] !== m.R[i]; }
      if (moved) {
        if (m.still) { m.still = false; if (m.wake) m.wake(); }
        to.push([m.body, n.p, quat(n.R)]); m.p = n.p; m.R = n.R;
      } else m.still = true;
      m.next = null;
    }
    if (this.held) { const h = this.held.hold, g = L.gripper; to.push([this.held.body, add(g.p, apply(g.R, h.p)), quat(mul(g.R, h.R))]); }
    const from = to.map(([body]) => [body.translation(), body.rotation()]);
    for (let k = 1; k < this.parts; k += 1) {
      const u = k / this.parts;
      to.forEach(([body, p, q], i) => {
        const [a, r] = from[i], v = r.x * q.x + r.y * q.y + r.z * q.z + r.w * q.w < 0 ? -u : u, h = [r.x * (1 - u) + q.x * v, r.y * (1 - u) + q.y * v, r.z * (1 - u) + q.z * v, r.w * (1 - u) + q.w * v], l = Math.sqrt(h[0] * h[0] + h[1] * h[1] + h[2] * h[2] + h[3] * h[3]);
        body.setNextKinematicTranslation({ x: a.x + (p[0] * S - a.x) * u, y: a.y + (p[1] * S - a.y) * u, z: a.z + (p[2] * S - a.z) * u }); body.setNextKinematicRotation({ x: h[0] / l, y: h[1] / l, z: h[2] / l, w: h[3] / l });
      });
      this.w.step();
    }
    for (const [body, p, q] of to) { body.setNextKinematicTranslation({ x: p[0] * S, y: p[1] * S, z: p[2] * S }); body.setNextKinematicRotation(q); }
    this.w.step(); this.steps += 1;
  }
  // every pair of parts pressed into each other by more than `limit` mm, deepest first
  jammed(limit = 0) {
    const by = new Map(), of = new Map(this.pieces.map((p) => [p.body.handle, p]));
    for (const p of this.pieces) for (const a of p.colliders) this.w.contactPairsWith(a, (b) => {
      const q = of.get(b.parent()?.handle); if (!q || q.id <= p.id) return;
      this.w.contactPair(a, b, (m) => { for (let i = 0; i < m.numContacts(); i += 1) { const d = -m.contactDist(i) / S, k = `${p.id} ${q.id}`; if (d > limit && d > (by.get(k)?.d || 0)) by.set(k, { d, p, q }); } });
    });
    return [...by.values()].sort((x, y) => y.d - x.d);
  }

  // --- the mechanisms, by the quantity their servo sets ---------------------------------
  setDoor(deg) { const f = doorFrame(deg); this.drive(this.door, f.p, f.R); }
  setPan(x, y, z, a = 0, b = 0) { this.panAt = [x, y, z, a, b]; const f = panFrame(x, y, z, a, b); this.drive(this.pan, f.p, f.R); }
  setRamp(turn, tip) { const f = rampFrames(turn, tip); this.drive(this.turn, f.turn.p, f.turn.R); this.drive(this.tip, f.tip.p, f.tip.R); }
  hash() { let h = 2166136261; const f = new Float32Array(3), u = new Uint32Array(f.buffer); for (const p of this.pieces) { const t = p.body.translation(); f[0] = t.x; f[1] = t.y; f[2] = t.z; for (const x of u) { h ^= x; h = Math.imul(h, 16777619); } } return (h >>> 0).toString(16); }
}
const CHUTE = 0.49939;                                     // 28.6 degrees
export { clamp };
