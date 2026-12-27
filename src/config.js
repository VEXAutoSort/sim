// The numbers the machine runs on. Timings and angles are the ones in
// autosort/config.yaml, except that the arm and the ramp are quicker here;
// anything with no counterpart there says why. Millimetres, degrees, seconds.

export const CONFIG = {
  pieces: 225,                 // what the hopper is loaded with
  overlap: true,               // the arm goes straight for the next piece while the ramp sorts this one

  bucket: {
    dose: [10, 20],            // pieces per opening
    aim: [13, 16],             // how many it tries for
    closeS: 0.13,              // parts still come over the lip for about this long once it starts to shut
    crackDeg: 5,               // the door swings to here at once, then creeps
    creepDegPerS: 4,
    steady: 2,                 // and stops creeping while this many are on their way out
    maxDeg: 17.5,              // any further and the spout would dip below the tray rim
    jiggleDeg: 0.6,            // the servo dithers so parts cannot bridge across the gap
    lastDeg: 1.6,              // and harder for the last few, which have nothing behind them
    jiggleHz: 11,
    shutDegPerS: 70, stallDeg: 1.5,       // if it catches a long part standing in the mouth it stalls, and shakes by this much
  },
  tray: {
    vibrateS: 2.0, nudgeS: 0.7, settleS: 0.6, shakeHz: 12, shakeDeg: 6,
    hornMm: 24,                // servo horn: six degrees of it is 2.5 mm of throw
    heave: 1.15, slide: 0.6, rock: 0.7,   // how the springs share that out: up, across, and how much further the edges travel
    turnover: 0.45, carry: { walk: [-1, -0.1], gather: -0.8 }, settle: { walk: [0, -0.05], gather: 0.55 },
    leave: 3,                  // this few awkward parts can wait for the next dose to be shaken in with them
    nudge: { strength: 1.35, more: 0.05, gather: 0.6, pull: 35, to: [450, 42] },
  },
  arm: {
    moveS: 1.4, dipS: 1.0, gripS: 0.5,    // there, down, close, up, back and let go: 5.8 s a part
    clearance: 60,             // hover this far back along the approach
    maxGrasp: 44,              // widest part the jaw is asked to straddle
  },
  classifier: { settleS: 0.4 },
  ramp: { degPerS: 240, easeS: 0.175, loweredDeg: 35, lowerS: 0.3, dwellS: 0.4, raiseS: 0.3 },
};

// Ring order, starting furthest round. Generic for now: one bin per kind of part,
// and one for anything that is not a kind the machine knows.
export const BINS = [
  { id: 'gear', name: 'Gears', colour: 0x5f9e6e }, { id: 'standoff', name: 'Standoffs', colour: 0x8a93a3 },
  { id: 'screw', name: 'Screws', colour: 0x4f7fc4 }, { id: 'nut', name: 'Nuts', colour: 0xd39a3c },
  { id: 'spacer', name: 'Spacers', colour: 0x9a77b8 }, { id: 'collar', name: 'Collars', colour: 0x3f9da6 },
  { id: 'other', name: 'Other', colour: 0xc2584a },
];

// The buckets the page plays, one after another. The physics is exactly repeatable, and each of
// these has been run from the first part to the last with tools/check-run.mjs: all 225 in the
// right bin, 10 to 20 out at every opening, nothing dropped or left behind, no joint past its
// stop, and the arm never touching the machine. Change anything a run depends on and they all
// need running again.
export const RUNS = [1, 2, 5, 7, 9, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 23];
