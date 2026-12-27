// Machine constants. Every value here is read straight out of the real
// machine's config.yaml, so the simulation runs on the numbers the hardware
// runs on. Changing one here changes the behaviour exactly as it would there.
//
// Lengths are millimetres, angles degrees, times seconds.

export const CONFIG = {
  run: {
    targetPieces: 240,     // config.yaml says 100; the bucket here holds more
    maxPickFailures: 6,
    overlap: true,         // arm fetches the next piece while the ramp dispenses
  },

  bucket: {
    dosePieces: 15,
    openDeg: 42,
    openS: 0.8,
    emptyDoses: 3,
  },

  tray: {
    vibrateS: 2.0,
    nudgeS: 0.7,
    settleS: 0.6,
    shakeDeg: 6.0,
    shakeHz: 12.0,
  },

  arm: {
    moveS: 2.8,            // one waypoint
    gripS: 1.0,            // gripper open or close
    pickS: 10.4,           // grip + 3 moves + grip
    placeS: 6.6,           // 2 moves + grip
    pickSuccess: 0.92,     // the rest are what the retry path is for
    ik: {
      link1: 116.0,        // shoulder pivot to elbow
      link2: 135.0,        // elbow to wrist pivot
      toolLen: 105.0,      // wrist pivot to gripper tip
      baseHeight: 120.0,   // shoulder pivot above the tray
      surfaceZ: 12.0,      // gripper-tip height at the grasp
      approachClearance: 60.0,
    },
  },

  camera: {
    pxPerMm: 3.17,         // scripts/calibrate_scale.py writes this
    noiseMm: 0.22,         // segmentation slop on top of pixel quantisation
  },

  classifier: {
    maxDistance: 1.5,      // nothing in the table this close -> unknown
    minConfidence: 0.35,   // two labels fit about equally well -> unknown
    settleS: 0.4,
  },

  ramp: {
    degPerS: 120.0,
    lowerS: 0.6,
    raiseS: 0.6,
    dwellS: 0.4,
    loweredDeg: 35,
  },

  // What a bucket of VEX hardware actually looks like, roughly, by count.
  mix: {
    screw: 0.30,
    nut: 0.25,
    spacer: 0.20,
    standoff: 0.12,
    collar: 0.08,
    gear: 0.05,
  },
};

// How often each row of the part table turns up inside its own label. A bucket
// is mostly short screws, standard keps nuts and small gears; the long
// standoffs and the 84 tooth gear are the ones you own a few of.
//
// This is a property of a lab's bucket, not of the part table, which is why it
// lives here and not in vex_parts.yaml. Anything unlisted is 1.
export const ROW_WEIGHT = {
  'gear 12T': 3, 'gear 1': 3, 'gear 36T': 2, 'gear 60T': 0.8, 'gear 84T': 0.4,

  'hex nut 11/32': 8, 'low-profile hex nut 1/4': 1,

  'nylon spacer 0.375" OD': 4, 'nylon spacer 0.5" OD': 2,
  'plastic spacer 4.6': 5, 'plastic spacer 8.0': 4,

  'screw 0.25"': 3, 'screw 0.375"': 4, 'screw 0.5"': 6, 'screw 0.625"': 4,
  'screw 0.75"': 4, 'screw 1"': 3, 'screw 1.25"': 2, 'screw 1.5"': 1.5,
  'screw 2"': 1, 'screw 2.25"': 0.6, 'screw 2.5"': 0.5,

  'standoff 0.25"': 2, 'standoff 0.5"': 4, 'standoff 0.75"': 3, 'standoff 1"': 4,
  'standoff 1.5"': 3, 'standoff 2"': 2.5, 'standoff 2.5"': 1.5, 'standoff 3"': 1.5,
  'standoff 4"': 1, 'standoff 5"': 0.6, 'standoff 6"': 0.5,
};

// Bin order around the ring, reject last. The ramp parks on reject.
export const BIN_ORDER = ['gear', 'standoff', 'screw', 'nut', 'spacer', 'collar', 'unknown'];
