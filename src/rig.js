// The machine's kinematics, measured off the Onshape assembly.
//
// Joint centres and axes come from tools/joints.py, which finds the bearing
// surface where two links meet and fits a cylinder to it. Everything is in
// millimetres in the frame assets/machine.glb is built in: the ramp hub at
// (0,0), the table top at z = 0, +Z up.
//
// The shoulder carries two joints at one point, pan about Z and lift about the
// horizontal, which is how the arm is built. The three joints after it all turn
// about the same horizontal direction, square to the arm's reach -- a planar
// arm swung round by the pan.

const PLANAR = [-0.4265, 0.9044, 0];     // mean of the fitted elbow/wrist axes

export const RIG = {
  arm: {
    shoulder: { at: [275.4, -31.1, 89.0] },
    joints: [
      { name: 'shoulder_pan',  at: [275.4, -31.1, 89.0],  axis: [0, 0, 1],  parent: null },
      { name: 'shoulder_lift', at: [275.4, -31.1, 89.0],  axis: PLANAR,     parent: 'shoulder_pan' },
      { name: 'elbow_flex',    at: [343.3,  -6.1, 206.0], axis: PLANAR,     parent: 'shoulder_lift' },
      { name: 'wrist_flex',    at: [448.8,  47.3, 241.8], axis: PLANAR,     parent: 'elbow_flex' },
      { name: 'wrist_roll',    at: [462.2,  72.1, 211.4], axis: PLANAR,     parent: 'wrist_flex' },
    ],
    // which group rides on which joint
    links: {
      shoulder_lift: ['arm_upper'],
      elbow_flex: ['arm_fore'],
      wrist_flex: ['arm_wrist'],
      wrist_roll: ['arm_gripper'],
    },
    // measured between the fitted centres, not taken from config.yaml
    link1: 137.6,          // shoulder to elbow   (config.yaml says 116)
    link2: 123.9,          // elbow to wrist      (config.yaml says 135)
    wristToRoll: 42.5,
    tipFromRoll: 125.0,    // roll centre down to the jaw tips
  },

  ramp: {
    rotate: { at: [-23.3, 31.6, 152.3], axis: [0, 0, 1] },
    // the chute runs out along +Y from the hub, so it tips about X
    tilt:   { at: [-23.3, 31.6, 152.3], axis: [1, 0, 0] },
    groups: ['ramp'],
  },

  bucket: {
    // The trunnion runs along Y, so the hopper tips toward -X and pours onto
    // the tray. Fitting it with an X seed scores worse and would pour it
    // sideways into nothing.
    tip: { at: [625.4, 47.5, 122.9], axis: [0, 1, 0] },
    groups: ['bucket'],
  },

  tray: {
    // the pan sits on its stand and is shaken; it tips about the axis across it
    shake: { at: [470.0, 50.5, 73.0], axis: [1, 0, 0] },
    groups: ['tray', 'tray_drive'],
  },

  // everything that never moves
  static: ['table', 'hub_fixed', 'arm_base', 'tray_stand', 'bucket_mount',
           'cam_ramp_post', 'cam_ramp_head', 'cam_tray_post', 'cam_tray_head',
           'bin_0', 'bin_1', 'bin_2', 'bin_3', 'bin_4', 'bin_5', 'bin_6'],
};

export const PLANAR_AXIS = PLANAR;
