// Loads assets/machine.glb -- the Onshape assembly, one node per moving group --
// and hangs it on the joints measured in rig.js.
//
// Every mesh in the file is already in machine co-ordinates, so a joint is made
// by putting an empty at the bearing centre and giving its mesh the opposite
// offset. Nesting then composes correctly: a joint sits at its own centre minus
// its parent's, and at rest the whole chain sums back to zero.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RIG } from './rig.js';
import { BIN_ORDER } from './config.js';

// Takes either [x, y, z] or a Vector3. Without the second case a Vector3 falls
// through to Vector3's own defaults and silently becomes the origin, which
// leaves every joint carrying its parent's offset twice over.
const V = (a) => (a && a.isVector3 ? a.clone() : new THREE.Vector3(a[0], a[1], a[2]));

// Finish per group, so the machine reads as the thing it is rather than one
// grey lump: printed parts matte, brackets and posts aluminium, servos dark.
export const BIN_COLOUR = {
  gear: 0x6f8f6a, standoff: 0x8c8f99, screw: 0x72829f, nut: 0xa38a69,
  spacer: 0x97809a, collar: 0x6e8c98, unknown: 0xc0574a,
};

const FINISH = {
  table:          { c: 0x2e3034, m: 0.08, r: 0.9 },
  hub_fixed:      { c: 0xc2c5c9, m: 0.72, r: 0.42 },
  ramp:           { c: 0xdcd9d2, m: 0.04, r: 0.56 },
  arm_base:       { c: 0x33363b, m: 0.22, r: 0.52 },
  arm_upper:      { c: 0x33363b, m: 0.22, r: 0.52 },
  arm_fore:       { c: 0x33363b, m: 0.22, r: 0.52 },
  arm_wrist:      { c: 0x3c4046, m: 0.24, r: 0.50 },
  arm_gripper:    { c: 0x4a4e55, m: 0.40, r: 0.42 },
  tray:           { c: 0xe3e0d9, m: 0.05, r: 0.50 },
  tray_stand:     { c: 0xb9bcc1, m: 0.70, r: 0.44 },
  tray_drive:     { c: 0x2b2d31, m: 0.30, r: 0.52 },
  bucket:         { c: 0xcfccc4, m: 0.05, r: 0.58 },
  bucket_mount:   { c: 0xb9bcc1, m: 0.72, r: 0.42 },
  cam_ramp_post:  { c: 0xb4b7bc, m: 0.76, r: 0.40 },
  cam_tray_post:  { c: 0xb4b7bc, m: 0.76, r: 0.40 },
  cam_ramp_head:  { c: 0x202227, m: 0.35, r: 0.44 },
  cam_tray_head:  { c: 0x202227, m: 0.35, r: 0.44 },
};

function material(name) {
  // A bin is tinted toward the label it holds -- enough to tell them apart
  // across the table, not so much that the machine turns into a colour chart.
  const bin = name.match(/^bin_(\d)$/);
  if (bin) {
    const c = new THREE.Color(BIN_COLOUR[BIN_ORDER[+bin[1]]] ?? 0xd4d1ca);
    c.lerp(new THREE.Color(0xd9d6cf), 0.62);
    return new THREE.MeshStandardMaterial({ color: c, metalness: 0.03, roughness: 0.6 });
  }
  const f = FINISH[name] || { c: 0xb8b8ba, m: 0.3, r: 0.55 };
  return new THREE.MeshStandardMaterial({ color: f.c, metalness: f.m, roughness: f.r });
}

// An empty at `at`, turning about `axis`, holding whatever rides on it.
function makeJoint(parent, parentAt, at, axis) {
  const g = new THREE.Group();
  g.position.copy(V(at)).sub(V(parentAt));
  g.userData.axis = V(axis).normalize();
  g.userData.at = V(at);
  parent.add(g);
  return g;
}

export function setJoint(g, radians) {
  g.setRotationFromAxisAngle(g.userData.axis, radians);
}

export async function loadMachine(url = 'assets/machine.glb') {
  const gltf = await new GLTFLoader().loadAsync(url);
  const groups = {};
  for (const o of [...gltf.scene.children]) {
    if (!o.isMesh) continue;
    o.material = material(o.name);
    o.castShadow = true;
    o.receiveShadow = true;
    groups[o.name] = o;
  }

  const root = new THREE.Group();
  const ORIGIN = [0, 0, 0];
  const attach = (joint, names) => {
    for (const n of names) {
      const m = groups[n];
      if (!m) continue;
      m.position.copy(V(ORIGIN)).sub(joint.userData.at);
      joint.add(m);
    }
  };

  // --- things that never move ---
  for (const n of RIG.static) if (groups[n]) root.add(groups[n]);

  // --- ramp: turns about the hub, then tips ---
  const rampYaw = makeJoint(root, ORIGIN, RIG.ramp.rotate.at, RIG.ramp.rotate.axis);
  const rampTilt = makeJoint(rampYaw, RIG.ramp.rotate.at, RIG.ramp.tilt.at, RIG.ramp.tilt.axis);
  attach(rampTilt, RIG.ramp.groups);

  // --- hopper: tips on its trunnion ---
  const bucketTip = makeJoint(root, ORIGIN, RIG.bucket.tip.at, RIG.bucket.tip.axis);
  attach(bucketTip, RIG.bucket.groups);

  // --- tray: shaken about the axis across it ---
  const trayShake = makeJoint(root, ORIGIN, RIG.tray.shake.at, RIG.tray.shake.axis);
  attach(trayShake, RIG.tray.groups);

  // --- the arm ---
  const armJoints = {};
  for (const j of RIG.arm.joints) {
    const parent = j.parent ? armJoints[j.parent] : root;
    const parentAt = j.parent ? armJoints[j.parent].userData.at : ORIGIN;
    armJoints[j.name] = makeJoint(parent, parentAt, j.at, j.axis);
  }
  for (const [joint, names] of Object.entries(RIG.arm.links)) attach(armJoints[joint], names);

  return { root, groups, rampYaw, rampTilt, bucketTip, trayShake, arm: armJoints };
}

// Where the gripper's jaws are, in machine millimetres.
export function gripperTip(armJoints) {
  const roll = armJoints.wrist_roll;
  roll.updateWorldMatrix(true, false);
  return new THREE.Vector3(0, 0, -RIG.arm.tipFromRoll)
    .applyMatrix4(new THREE.Matrix4().extractRotation(roll.matrixWorld))
    .add(new THREE.Vector3().setFromMatrixPosition(roll.matrixWorld));
}
