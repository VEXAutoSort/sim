// Where everything sits, in millimetres, laid out from the Onshape assembly.
//
// Origin is the ramp hub, +Z up out of the base plate. The bins fan around the
// hub; the arm stands off to one side of the gap with the tray in front of it,
// close enough that the swing from tray to ramp is the 78 degrees of shoulder
// pan that config.yaml records for the ramp_place pose.

import { BIN_ORDER, CONFIG } from './config.js';

const D2R = Math.PI / 180;

export const BASE = { x0: -380, x1: 430, y0: -265, y1: 385, thick: 14 };

export const HUB = { r: 54, h: 44 };

// The ramp: a chute pivoting at the hub, loaded at its inner end, which is the
// one point the arm has to reach on this side of the machine.
export const RAMP = {
  rIn: 24,
  rOut: 214,          // lip, just inside the bins
  width: 48,
  wall: 4,
  height: 62,         // deck height above the base plate at the pivot
};

export const BIN = { r: 272, w: 86, d: 124, h: 48, wall: 3.5 };

// Seven bins over 180 degrees, the fan facing away from the arm. The angle the
// rotate servo is commanded to is measured from the first bin.
export const BINS = BIN_ORDER.map((label, i) => ({
  label,
  index: i,
  deg: 70 + 30 * i,
  rampDeg: 30 * i,
}));

export const TRAY = {
  x: 250, y: -30,
  w: 112,             // toward the arm
  l: 272,             // across it
  h: 24,
  wall: 3,
  deckZ: 30,          // top face of the tray floor
  yaw: 134.2,         // long axis in the world
};

export const ARM = { x: 107, y: -169, yaw: 83.3 };

// Bucket: tips over the far edge of the tray.
export const BUCKET = {
  x: 316, y: 34,
  w: 100, l: 168, h: 82,
  yaw: TRAY.yaw,
  pivotZ: 136,
};

// Two Arducam B0495 heads, one over each stage.
//
//   Arducam B0495 - 1/2.6" AR0234, 2.3 MP global shutter, USB 3.0
//   960 x 600 at 80 fps, M12 manual-focus lens, 95 (D) / 82 (H) / 66 (V)
//   34 x 34 mm board.  (Amazon B0DBV8VFJZ; the device path in config.yaml)
//
// The mounting height is not a choice. config.yaml's calibrated px_per_mm is
// 3.17, and 960 px across an 82 degree field hits 3.17 px/mm at exactly
//
//     960 / 3.17 / (2 tan 41) = 174 mm
//
// above the stage, covering 303 x 189 mm. The tray is 272 x 112, so it fits
// with room at the edges. Both heads sit at that height over their own stage.
export const CAM = {
  board: 34, boardThick: 1.6, cover: 10,
  holder: 18, barrel: 14, barrelLen: 12,
  fovH: 82, fovV: 66, pxW: 960, pxH: 600,
  height: 174,                        // above the stage it images
};

export const CAMS = {
  // Finds a piece that is clear of its neighbours, and how to grab it. The arm
  // reaches in underneath and blocks this view mid-pick, which is exactly why
  // the grasp is planned from one frame before the arm moves.
  tray: {
    post: { x: 386, y: -186, h: TRAY.deckZ + CAM.height - 4 },
    head: { x: TRAY.x, y: TRAY.y, z: TRAY.deckZ + CAM.height },
    look: { x: TRAY.x, y: TRAY.y, z: TRAY.deckZ },
  },
  // Measures the piece the arm just set down, in millimetres.
  ramp: {
    post: { x: 66, y: -40, h: RAMP.height + CAM.height - 4 },
    head: { x: 0, y: 0, z: RAMP.height + CAM.height },
    look: { x: 0, y: 0, z: RAMP.height },
  },
};

// What one frame covers on the stage below it, in millimetres. The vertical
// span follows from the pixel aspect rather than the quoted 66 degrees: the
// datasheet figures are for the full 1920x1200 frame and are rounded, and
// px_per_mm is calibrated across the frame, not down it.
export function coverage() {
  const w = 2 * CAM.height * Math.tan((CAM.fovH / 2) * D2R);
  const pxPerMm = CAM.pxW / w;
  return { w, l: CAM.pxH / pxPerMm, pxPerMm };
}

export function binAt(label) {
  return BINS.find((b) => b.label === label) || BINS[BINS.length - 1];
}

export function binPos(bin) {
  const a = bin.deg * D2R;
  return { x: Math.cos(a) * BIN.r, y: Math.sin(a) * BIN.r, a };
}

// Where the arm lets go: the inner end of the ramp deck.
export const RAMP_LOAD = { x: 0, y: 0, z: RAMP.height + 6 };

export const REACH = CONFIG.arm.ik.link1 + CONFIG.arm.ik.link2;

// A point on the tray deck. `u` runs along the long axis, +/- l/2; `v` runs
// across it, +/- w/2, with +v the edge furthest from the arm.
const LONG = { x: Math.cos(TRAY.yaw * D2R), y: Math.sin(TRAY.yaw * D2R) };
const ACROSS = { x: Math.cos((TRAY.yaw - 90) * D2R), y: Math.sin((TRAY.yaw - 90) * D2R) };

export function trayPoint(u, v) {
  return {
    x: TRAY.x + LONG.x * u + ACROSS.x * v,
    y: TRAY.y + LONG.y * u + ACROSS.y * v,
  };
}

export { LONG as TRAY_LONG, ACROSS as TRAY_ACROSS };
