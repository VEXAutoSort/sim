// Where everything is, measured off the Onshape assembly by tools/landmarks.py.
//
// Millimetres, in the frame assets/machine.glb is built in: the ramp hub at
// (0,0), the table top at z = 0, +Z up. Nothing here is chosen; it is all read
// off the model, so if the CAD moves, re-run the tool and these change with it.

import { BIN_ORDER } from './config.js';

const D2R = Math.PI / 180;

// The ramp turns about this, not about the hub's outside diameter.
export const PIVOT = { x: -23.3, y: 31.6, z: 152.3 };

// The chute runs out along +Y at yaw 0, so a bin's bearing is its azimuth
// about the pivot, less 90 degrees.
export const RAMP = {
  pointsAt: 90,
  lipRadius: 229.2,
  deckTopZ: 182.8,
  loweredDeg: 35,
};

// Seven bins, fanned anticlockwise. Widths differ because they are not all the
// same box and they are not all square to the radius.
const RING = [
  { x: -302.7, y:   -5.6, deg: 187.6, r: 281.8, w: 174.1, l: 109.3 },
  { x: -294.4, y:  126.1, deg: 160.8, r: 287.0, w: 183.1, l: 129.0 },
  { x: -208.1, y:  254.4, deg: 129.7, r: 289.5, w: 185.0, l: 185.0 },
  { x:  -79.9, y:  328.1, deg: 100.8, r: 301.9, w: 135.0, l: 185.4 },
  { x:   69.5, y:  339.4, deg:  73.2, r: 321.5, w: 135.0, l: 185.4 },
  { x:  196.1, y:  286.0, deg:  49.2, r: 336.0, w: 173.4, l: 190.9 },
  { x:  292.4, y:  187.9, deg:  26.3, r: 352.3, w: 190.9, l: 173.4 },
];

export const BIN = { h: 55.1, wall: 4, floorZ: 4.4 };

export const BINS = BIN_ORDER.map((label, i) => ({
  label, index: i, ...RING[i],
  rampDeg: RING[i].deg - RAMP.pointsAt,      // what the rotate servo is told
}));

export const TRAY = {
  x: 470.0, y: 50.5,
  w: 160.0, l: 160.0,          // the pan really is square
  deckZ: 92.4 - 30.7 + 6,      // inside floor
  rimZ: 92.4,
  wall: 6,
};

export const BUCKET = { x: 635.0, y: 50.3, w: 166.6, l: 152.4, h: 247.5, rimZ: 247.5 };

// Each head over its own stage. The ramp camera is the one that measures a
// piece, and at 158 mm it lands on 3.50 px/mm, near the 3.17 config.yaml was
// calibrated to. The tray camera only has to find a piece and a grasp, so it
// sits high and wide at 1.23 px/mm.
export const CAMS = {
  ramp: { at: { x: 0.8, y: 2.2, z: 340.6 }, look: { x: 0, y: 0, z: RAMP.deckTopZ },
          above: 158, pxPerMm: 3.50, fovH: 82 },
  tray: { at: { x: 466.9, y: -86.0, z: 543.0 }, look: { x: TRAY.x, y: TRAY.y, z: TRAY.rimZ },
          above: 451, pxPerMm: 1.23, fovH: 82 },
};

// The arm cannot reach the hub: it stands 316 mm away and its chain is 261 mm
// plus the tool. So the chute is swung round to face the arm to be loaded, the
// piece is set down part way along it, and only then does it turn to the bin.
// Facing the arm is yaw -101.9; at 150 mm out along the deck the arm is a
// comfortable 155 mm from the piece.
RAMP.loadDeg = -101.9;
RAMP.loadRadius = 150;
RAMP.rIn = 40;                 // nearest the pivot a piece ever sits
RAMP.rOut = RAMP.lipRadius;
RAMP.height = RAMP.deckTopZ;

export const RAMP_LOAD = {
  x: PIVOT.x + Math.cos((RAMP.loadDeg + RAMP.pointsAt) * D2R) * RAMP.loadRadius,
  y: PIVOT.y + Math.sin((RAMP.loadDeg + RAMP.pointsAt) * D2R) * RAMP.loadRadius,
  z: RAMP.deckTopZ + 10,
};

// Shims so the piece physics can keep talking about a bin as a box on a ring.
BIN.d = 170; BIN.w = 150;
export function binPos(bin) {
  return { x: bin.x, y: bin.y, a: bin.deg * D2R };
}
BUCKET.pivot = { x: 625.4, y: 47.5, z: 122.9 };   // trunnion, from tools/joints.py
BUCKET.floorZ = 12;            // inside the hopper
BUCKET.inner = { w: 150, l: 138, h: 225 };
BUCKET.yaw = 0;
TRAY.h = 30.7;

// Arducam B0495: 1/2.6" AR0234 global shutter, 960 x 600 at 80 fps, M12 lens
// at 95 (D) / 82 (H) degrees, 34 x 34 mm board. Amazon B0DBV8VFJZ, and the
// device path in config.yaml.
export const CAM = { pxW: 960, pxH: 600, fovH: 82, board: 34 };

// What one head covers on the stage below it.
export function coverage(which = 'ramp') {
  const c = CAMS[which];
  const w = 2 * c.above * Math.tan((CAM.fovH / 2) * D2R);
  const pxPerMm = CAM.pxW / w;
  return { w, l: CAM.pxH / pxPerMm, pxPerMm, vfovDeg: 2 * Math.atan((CAM.pxH / pxPerMm / 2) / c.above) / D2R };
}

export function binAt(label) {
  return BINS.find((b) => b.label === label) || BINS[BINS.length - 1];
}

// A point on the tray floor, +/- half its width from the centre.
export function trayPoint(u, v) {
  return { x: TRAY.x + u, y: TRAY.y + v };
}

export const TRAY_LONG = { x: 1, y: 0 };
export const TRAY_ACROSS = { x: 0, y: 1 };

export { D2R };
