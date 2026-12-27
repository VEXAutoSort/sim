// Inverse kinematics for the arm as it is actually built.
//
// The shoulder carries a turntable about Z and, at the same point, a pitch
// joint. Everything after it turns about one horizontal direction, so from the
// pan onwards the arm is planar: solve it in two dimensions in the plane the
// pan has swung to, exactly as the real controller does.
//
// Link lengths are the distances between the bearing centres tools/joints.py
// found, not the figures in config.yaml, which belong to a different arm.

import * as THREE from 'three';
import { RIG, PLANAR_AXIS } from './rig.js';
import { setJoint } from './machine.js';

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export const SHOULDER = RIG.arm.shoulder.at;
export const L1 = RIG.arm.link1;          // 137.6
export const L2 = RIG.arm.link2;          // 123.9
export const TOOL = 158.3;                // wrist_flex bearing down to the jaws

// At pan = 0 the arm reaches along this bearing: square to the pitch axis.
export const FORWARD_DEG = Math.atan2(-PLANAR_AXIS[0], PLANAR_AXIS[1]) * R2D;

// Rotating about the pitch axis by a positive angle pitches the arm DOWN, so
// every pitch below comes out negated -- which is also how config.yaml writes
// shoulder_lift.
export function solveIK(x, y, z) {
  const dx = x - SHOULDER[0], dy = y - SHOULDER[1];
  const az = Math.atan2(dy, dx) * R2D;
  const r = Math.hypot(dx, dy);
  const zz = z - SHOULDER[2];

  for (let deg = -90; deg <= -28; deg += 2) {
    const phi = deg * D2R;
    const wr = r - TOOL * Math.cos(phi);        // wrist_flex bearing, in-plane
    const wz = zz - TOOL * Math.sin(phi);
    const D = Math.hypot(wr, wz);
    if (D > L1 + L2 - 0.5 || D < Math.abs(L1 - L2) + 0.5) continue;

    const c = (D * D + L1 * L1 - L2 * L2) / (2 * L1 * D);
    if (c < -1 || c > 1) continue;
    const a1 = Math.atan2(wz, wr) + Math.acos(c);          // elbow up
    const a2 = Math.atan2(wz - L1 * Math.sin(a1), wr - L1 * Math.cos(a1));

    return {
      shoulder_pan: az - FORWARD_DEG,
      shoulder_lift: -a1 * R2D,
      elbow_flex: -(a2 - a1) * R2D,
      wrist_flex: -(phi - a2) * R2D,
      wrist_roll: 0,
      toolPitch: deg,
      reach: r,
    };
  }
  return null;
}

export const POSES = {
  home:      { shoulder_pan: 0, shoulder_lift: -96, elbow_flex: 104, wrist_flex: 42, wrist_roll: 0, gripper: 50 },
  trayHover: { shoulder_pan: 0, shoulder_lift: -58, elbow_flex: 72, wrist_flex: 14, wrist_roll: 0, gripper: 60 },
};

const KEYS = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];

// Smooth joint-space interpolation: what a servo-interpolated move looks like.
export function blend(from, to, t) {
  const e = t * t * (3 - 2 * t);
  const out = {};
  for (const k of KEYS) {
    const a = from[k] ?? 0, b = to[k] ?? a;
    out[k] = a + (b - a) * e;
  }
  return out;
}

// Drive the loaded machine's joints from a pose.
export function applyPose(machine, pose) {
  for (const k of KEYS) {
    if (k === 'gripper') continue;
    const j = machine.arm[k];
    if (j) setJoint(j, (pose[k] ?? 0) * D2R);
  }
}

const TIP_LOCAL = new THREE.Vector3();
export function tipOf(machine) {
  const w = machine.arm.wrist_flex;
  w.updateWorldMatrix(true, false);
  const rot = new THREE.Matrix4().extractRotation(w.matrixWorld);
  const pos = new THREE.Vector3().setFromMatrixPosition(w.matrixWorld);
  return TIP_LOCAL.set(0, 0, -TOOL).applyMatrix4(rot).add(pos).clone();
}
