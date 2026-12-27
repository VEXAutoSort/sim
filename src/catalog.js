// The VEX part table, and matching a measured shape against it.
//
// A direct port of autosort/vision/catalog.py and the rows of vex_parts.yaml.
// Every VEX fastener is #8-32 and every gear is 24 diametral pitch, so part
// sizes land on a known lattice: identifying a piece is snapping a measurement
// to the nearest row. Nothing here is learned.
//
// The dimension fields (length_mm, width_mm, extent, circularity, solidity,
// holes) are what the camera compares. The `solid` block is extra: the real
// part's three-dimensional shape, which the camera never sees but this
// simulation has to draw and tumble.

// How far a field may stray before it counts as one unit of distance.
export const TOLERANCE = {
  length_mm: 1.0,
  width_mm: 1.0,
  extent: 0.08,
  circularity: 0.08,
  solidity: 0.08,
  holes: 0.5,
};

// family: how it is built and how it rests.
//   gear      flat disc with teeth, lies on a face
//   hex       hex prism (standoff), lies on a flat
//   hexEnd    hex prism stood on its end
//   screw     shank plus a button head, lies on its side
//   nut       hex prism with a bore, lies on a face
//   washer    round disc with a bore, lies on a face
//   tube      round disc with a bore, lying on its side
//   collar    shaft collar with a set-screw boss, lies on a face
const R = (label, name, dims, solid) => ({ label, name, dims, solid });

export const CATALOG = [
  // --- gears: 24 diametral pitch, OD = (teeth + 2) / 24 inches ---------------
  R('gear', 'gear 12T', { length_mm: 14.82, width_mm: 14.82 },
    { family: 'gear', od: 14.82, teeth: 12, thick: 6.0, bore: 4.8, mat: 'nylon' }),
  R('gear', 'gear 36T', { length_mm: 40.22, width_mm: 40.22 },
    { family: 'gear', od: 40.22, teeth: 36, thick: 6.0, bore: 4.8, mat: 'nylon' }),
  R('gear', 'gear 60T', { length_mm: 65.62, width_mm: 65.62 },
    { family: 'gear', od: 65.62, teeth: 60, thick: 6.0, bore: 4.8, mat: 'nylonGreen' }),
  R('gear', 'gear 84T', { length_mm: 91.02, width_mm: 91.02 },
    { family: 'gear', od: 91.02, teeth: 84, thick: 6.0, bore: 4.8, mat: 'nylonGreen' }),

  // --- standoffs: #8-32, hex 6.35 mm across flats. Lying on a flat it
  //     projects to a full rectangle, hence extent near 1 --------------------
  ...[0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6].map((inches) =>
    R('standoff', `standoff ${inches}"`,
      { length_mm: +(inches * 25.4).toFixed(2), width_mm: 6.35, extent: 0.97, holes: 0 },
      { family: 'hex', across: 6.35, len: inches * 25.4, bore: 4.2, mat: 'aluminium' })),

  // --- screws: #8-32. length = nominal + 2 mm for the head; width_mm IS the
  //     head diameter because minAreaRect wraps it. A screw is nearly as wide
  //     as a standoff, so the low extent -- a thin shank in a wide box -- is
  //     what actually separates the two ---------------------------------------
  ...[['0.25', 8.35], ['0.375', 11.52], ['0.5', 14.70], ['0.625', 17.88],
      ['0.75', 21.05], ['1', 27.40], ['1.25', 33.75], ['1.5', 40.10],
      ['2', 52.80], ['2.25', 59.15], ['2.5', 65.50]].map(([nom, len]) =>
    R('screw', `screw ${nom}"`,
      { length_mm: len, width_mm: 6.60, extent: 0.68, holes: 0 },
      { family: 'screw', head: 6.60, headThick: 2.1, shank: 4.17, len, mat: 'steel' })),

  // Standing on end a standoff shows only its hex cross-section, so its length
  // is invisible and one row covers every length. This is deliberately
  // identical to the low-profile nut below: two labels at the same dimensions
  // collapse the margin, so the piece lands in the reject bin to be
  // re-presented instead of being guessed.
  R('standoff', 'standoff on end', { length_mm: 7.33, width_mm: 6.35, holes: 1 },
    { family: 'hexEnd', across: 6.35, len: 25.4, bore: 4.2, mat: 'aluminium' }),

  // --- nuts: keps / nylock / plain hex all share 8.73 mm across flats --------
  R('nut', 'hex nut 11/32', { length_mm: 10.08, width_mm: 8.73, holes: 1 },
    { family: 'nut', across: 8.73, thick: 3.3, bore: 4.2, mat: 'steel' }),
  R('nut', 'low-profile hex nut 1/4', { length_mm: 7.33, width_mm: 6.35, holes: 1 },
    { family: 'nut', across: 6.35, thick: 2.4, bore: 4.2, mat: 'steelDark' }),

  // --- spacers: nylon ODs are published; resting on a face you see the
  //     full circle ----------------------------------------------------------
  R('spacer', 'nylon spacer 0.375" OD', { length_mm: 9.52, width_mm: 9.52, holes: 1 },
    { family: 'washer', od: 9.52, thick: 6.35, bore: 4.6, mat: 'nylonWhite' }),
  R('spacer', 'nylon spacer 0.5" OD', { length_mm: 12.70, width_mm: 12.70, holes: 1 },
    { family: 'washer', od: 12.70, thick: 6.35, bore: 4.6, mat: 'nylonWhite' }),

  // Black plastic spacers, 4.6 mm and 8.0 mm thick, lying on their side
  R('spacer', 'plastic spacer 4.6', { length_mm: 10.20, width_mm: 4.60, holes: 0 },
    { family: 'tube', od: 10.20, thick: 4.60, bore: 4.8, mat: 'plasticBlack' }),
  R('spacer', 'plastic spacer 8.0', { length_mm: 10.20, width_mm: 8.00, holes: 0 },
    { family: 'tube', od: 10.20, thick: 8.00, bore: 4.8, mat: 'plasticBlack' }),

  // Two rows measured off the real machine rather than off a drawing.
  R('gear', 'gear 1',
    { length_mm: 26.06, width_mm: 25.49, extent: 0.78, circularity: 0.72, solidity: 0.95, holes: 0 },
    { family: 'gear', od: 26.06, teeth: 24, thick: 6.0, bore: 4.8, mat: 'nylon' }),
  R('collar', 'collar 1',
    { length_mm: 20.91, width_mm: 19.25, extent: 0.78, circularity: 0.88, solidity: 0.98, holes: 0 },
    { family: 'collar', od: 19.25, boss: 20.91, thick: 8.0, bore: 4.8, mat: 'aluminiumDark' }),
];

// RMS tolerance-units away, over the fields this entry specifies.
export function distance(entry, shape) {
  let total = 0, n = 0;
  for (const [field, want] of Object.entries(entry.dims)) {
    if (shape[field] === undefined) continue;
    const d = (shape[field] - want) / TOLERANCE[field];
    total += d * d;
    n += 1;
  }
  return n ? Math.sqrt(total / n) : Infinity;
}

// Nearest row, plus the nearest row carrying a *different* label.
export function match(shape) {
  const ranked = CATALOG
    .map((entry) => ({ entry, d: distance(entry, shape) }))
    .sort((a, b) => a.d - b.d);
  const best = ranked[0];
  const other = ranked.slice(1).find((r) => r.entry.label !== best.entry.label);
  const runnerUp = other ? other.d : Infinity;
  // 0 when two labels fit equally well, approaching 1 when one clearly wins.
  let margin;
  if (runnerUp === Infinity) margin = 1;
  else if (runnerUp <= 0) margin = 0;
  else margin = Math.max(0, 1 - best.d / runnerUp);
  return { entry: best.entry, distance: best.d, runnerUp, margin };
}
