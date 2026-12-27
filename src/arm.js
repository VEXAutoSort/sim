// The SO-101: five joints and a gripper, built and solved from the link
// geometry in config.yaml. Nothing here is learned -- a grasp is a point on
// the tray, and the joint angles come out of closed-form inverse kinematics,
// which is what replaced the ACT policy on the real machine.
//
// Joint names and signs match config.yaml, so a pose written there drops
// straight in:
//
//   shoulder_pan   about Z
//   shoulder_lift  about Y, negative lifts the upper arm up
//   elbow_flex     about Y, relative to the upper arm
//   wrist_flex     about Y, relative to the forearm
//   wrist_roll     about X
//   gripper        0 closed, 100 wide open

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { ARM } from './layout.js';

const IK = CONFIG.arm.ik;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export const POSES = {
  home:      { shoulder_pan: 0, shoulder_lift: -100, elbow_flex: 100, wrist_flex: 40, wrist_roll: 0, gripper: 50 },
  trayHover: { shoulder_pan: 0, shoulder_lift: -55, elbow_flex: 70, wrist_flex: 10, wrist_roll: 0, gripper: 60 },
};

// --- inverse kinematics -------------------------------------------------------
// Target is a point in the arm's own frame: +X forward, +Y left, +Z up from the
// base plate. The tool is held as close to vertical as the reach allows; past
// that it tips out, which is how the far corners of the tray stay in range.
export function solveIK(tx, ty, tz, wristRoll = 0) {
  const r = Math.hypot(tx, ty);
  const pan = Math.atan2(ty, tx);

  for (let deg = -90; deg <= -32; deg += 2) {
    const phi = deg * D2R;
    const wr = r - IK.toolLen * Math.cos(phi);
    const wz = tz - IK.toolLen * Math.sin(phi);
    const R = wr;
    const Z = wz - IK.baseHeight;
    const D = Math.hypot(R, Z);
    if (D > IK.link1 + IK.link2 - 0.5 || D < Math.abs(IK.link1 - IK.link2) + 0.5) continue;

    const cosA = (D * D + IK.link1 * IK.link1 - IK.link2 * IK.link2) / (2 * IK.link1 * D);
    if (cosA < -1 || cosA > 1) continue;
    const a1 = Math.atan2(Z, R) + Math.acos(cosA);          // elbow up
    const a2 = Math.atan2(Z - IK.link1 * Math.sin(a1), R - IK.link1 * Math.cos(a1));

    return {
      shoulder_pan: pan * R2D,
      shoulder_lift: -a1 * R2D,
      elbow_flex: -(a2 - a1) * R2D,
      wrist_flex: -(phi - a2) * R2D,
      wrist_roll: wristRoll,
      reach: r,
    };
  }
  return null;                                              // out of reach
}

// --- the model ----------------------------------------------------------------
function printed(colour, rough = 0.55) {
  return new THREE.MeshStandardMaterial({ color: colour, metalness: 0.05, roughness: rough });
}

// A 3D-printed link: a slab with a round boss at each pivot.
function link(len, w, h, mat) {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.BoxGeometry(len, w, h * 0.86), mat);
  bar.position.x = len / 2;
  g.add(bar);
  for (const x of [0, len]) {
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(h / 2, h / 2, w * 0.98, 28), mat);
    boss.rotation.x = Math.PI / 2;
    boss.position.x = x;
    g.add(boss);
  }
  return g;
}

function servo(mat, s = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(31 * s, 17 * s, 22 * s), mat);
  g.add(body);
  const horn = new THREE.Mesh(
    new THREE.CylinderGeometry(7.5 * s, 7.5 * s, 20 * s, 24), mat);
  horn.rotation.x = Math.PI / 2;
  g.add(horn);
  return g;
}

export function buildArm() {
  const shell = printed(0x2a2c31);
  const trim = printed(0x4a4d55, 0.45);
  const metal = new THREE.MeshStandardMaterial({ color: 0xa8acb3, metalness: 0.95, roughness: 0.3 });

  const root = new THREE.Group();
  root.position.set(ARM.x, ARM.y, 0);
  root.rotation.z = ARM.yaw * D2R;

  // base
  const plate = new THREE.Mesh(new THREE.BoxGeometry(82, 72, 10), trim);
  plate.position.z = 5;
  root.add(plate);
  const column = new THREE.Mesh(new THREE.BoxGeometry(56, 56, 30), shell);
  column.position.z = 25;
  root.add(column);

  const pan = new THREE.Group();
  pan.position.z = 40;
  root.add(pan);

  const panServo = servo(shell, 0.95);
  panServo.rotation.z = Math.PI / 2;
  panServo.position.z = 10;
  pan.add(panServo);

  const lift = new THREE.Group();
  lift.position.z = IK.baseHeight - 40;
  pan.add(lift);
  const liftServo = servo(shell, 0.85);
  lift.add(liftServo);

  const upper = link(IK.link1, 21, 31, shell);
  lift.add(upper);

  const elbow = new THREE.Group();
  elbow.position.x = IK.link1;
  lift.add(elbow);
  elbow.add(servo(shell, 0.85));
  const fore = link(IK.link2, 18, 26, shell);
  elbow.add(fore);

  const wrist = new THREE.Group();
  wrist.position.x = IK.link2;
  elbow.add(wrist);
  wrist.add(servo(shell, 0.7));

  const roll = new THREE.Group();
  wrist.add(roll);

  // gripper: a fixed finger and a moving one, tip at toolLen
  const palm = new THREE.Mesh(new THREE.BoxGeometry(26, 22, 19), trim);
  palm.position.x = 20;
  roll.add(palm);

  const jaws = [];
  for (const side of [1, -1]) {
    const jaw = new THREE.Group();
    const arm0 = new THREE.Mesh(new THREE.BoxGeometry(IK.toolLen - 36, 6, 17), shell);
    arm0.position.x = 36 + (IK.toolLen - 36) / 2 - 18;
    jaw.add(arm0);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(22, 3.4, 13), metal);
    pad.position.set(IK.toolLen - 29, side * -2.2, 0);
    jaw.add(pad);
    jaw.position.y = side * 9;
    roll.add(jaw);
    jaws.push({ jaw, side });
  }

  const joints = { pan, lift, elbow, wrist, roll };
  const state = { ...POSES.home };

  function apply(pose) {
    Object.assign(state, pose);
    pan.rotation.z = state.shoulder_pan * D2R;
    lift.rotation.y = state.shoulder_lift * D2R;
    elbow.rotation.y = state.elbow_flex * D2R;
    wrist.rotation.y = state.wrist_flex * D2R;
    roll.rotation.x = state.wrist_roll * D2R;
    const open = 3 + (state.gripper / 100) * 16;            // half-separation, mm
    for (const { jaw, side } of jaws) jaw.position.y = side * open;
  }
  apply(state);

  // Where the gripper tip is, in world millimetres.
  const tipLocal = new THREE.Vector3(IK.toolLen, 0, 0);
  function tip() {
    roll.updateWorldMatrix(true, false);
    return tipLocal.clone().applyMatrix4(roll.matrixWorld);
  }

  // Point in world millimetres -> the arm's own frame.
  function toLocal(x, y, z) {
    const c = Math.cos(-ARM.yaw * D2R), s = Math.sin(-ARM.yaw * D2R);
    const dx = x - ARM.x, dy = y - ARM.y;
    return { x: dx * c - dy * s, y: dx * s + dy * c, z };
  }

  return { root, joints, state, apply, tip, toLocal, carrier: roll, tipLocal };
}

// Smooth joint-space interpolation: what a servo-interpolated move looks like.
export function blend(from, to, t) {
  const e = t * t * (3 - 2 * t);
  const out = {};
  for (const k of ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper']) {
    const a = from[k] ?? 0, b = to[k] ?? a;
    out[k] = a + (b - a) * e;
  }
  return out;
}
