# AutoSort — simulation

A running model of the [AutoSort](https://github.com/VEXAutoSort/autosort) machine:
the bucket tips a dose onto the tray, the tray shakes it apart, the arm picks one
piece and sets it on the ramp, a camera measures it, and the ramp turns to that
bin and drops it in.

**[Open it](https://vexautosort.github.io/sim/)** — press Play.

Nothing is pre-recorded. The arm is solved with inverse kinematics from the link
lengths, the pieces are pushed around by the shake, and every label on screen
comes out of the same nearest-row match the machine runs.

## Why this and not `run.py --sim`

The repo already has a simulator. Its own docstring says what it leaves out:

> It does not simulate the camera or the IK, so it proves the sequencing and
> nothing about the optics or the geometry.

That is the gap this fills. `run.py --sim` answers "does the cycle sequence
correctly". This answers "does the machine, at its real dimensions, reach the
pieces, see them, and tell them apart".

## Where the numbers come from

Every constant is read off the real machine rather than chosen to look good.

| | | from |
|---|---|---|
| link lengths, joint poses | 116 / 135 / 105 mm | `config.yaml` `arm.ik` |
| pick, place | 10.4 s, 6.6 s | `config.yaml` `arm.timing` |
| dose, shake, settle | 15 pieces, 2.0 s at 12 Hz, 0.6 s | `config.yaml` `bucket`, `tray` |
| ramp | 120 deg/s, lower 0.6 s, dwell 0.4 s | `config.yaml` `ramp` |
| reject thresholds | distance 1.5, margin 0.35 | `config.yaml` `classifier` |
| the part table | 35 rows | `vex_parts.yaml`, unchanged |
| pick success | 92% | `hardware/sim.py` |
| what is in a bucket | 30% screws, 25% nuts, 5% gears | `hardware/sim.py` `MIX` |

Two things follow from the hardware rather than from a choice, and both check out:

**Camera height.** The Arducam B0495's lens covers 82 degrees across. Putting
960 px across an 82 degree field at the calibrated 3.17 px/mm requires the
camera to sit 174 mm above the stage, where one frame covers 303 × 189 mm. The
tray is 272 × 112. It fits, with margin at the edges, and that is where both
heads are mounted.

**Dwell.** Tipped to 35 degrees, a piece on the ramp accelerates at
g(sin 35 − 0.3 cos 35) ≈ 3200 mm/s² and clears the 190 mm deck in 0.34 s.
`dwell_s` is 0.4.

## What a run reports

A full bucket, 240 pieces, run to empty:

```
220 sorted in 68.7 min (18.7 s each, 192/hour)
  16 doses, 13 failed picks, 24 to the reject bin
  89.1% to the right bin
```

against a specification of 90% to the right bin and about 200 pieces an hour.
The 24 rejects break down as:

```
  14  a clump the gripper lifted as one piece
   9  a standoff standing on its end
   1  a misread under measurement noise
```

Both of the first two are the machine working as intended, not failing.

A standoff on its end shows only its hexagonal cross-section, 7.33 × 6.35 mm
with one hole, which is the same photograph as a low-profile hex nut. Both rows
are in the part table on purpose, so the margin collapses to zero and the piece
goes to reject rather than being guessed at. You can watch it happen: the
reading under the console reads `ambiguous`.

A clump is two pieces that settled touching. A silhouette cannot tell a touching
pair from one odd part, so the arm lifts both, the ramp measures something that
matches no row, and the pair is rejected. **This is the single largest loss in
the machine** — 14 of 24 rejects, about 6% of everything sorted — and it is a
singulation problem, not a vision one. Shaking longer, dosing fewer than 15, or
a second shake before the grasp would all move this number.

## Controls

Play, pause, reset. Speed runs the clock at 1× to 8× — 1× is real time, so one
piece takes about nineteen seconds. **Overlap** is the switch in `config.yaml`:
with it on, the ramp classifies and dispenses one piece while the arm fetches
the next, which is most of the throughput. Turn it off and watch the rate fall.

Drag to orbit, scroll to zoom. The two insets at the bottom left are the two
Arducams, rendered through the real lens angle at the real mounting height.

## Layout

```
index.html
styles.css
src/
  config.js      the machine's constants, ported from config.yaml
  catalog.js     the part table and nearest-row matching, ported from catalog.py
  layout.js      where everything sits, taken off the Onshape assembly
  geometry.js    real geometry for every row of the part table
  machine.js     base, bins, ramp, tray, bucket, the two camera rigs
  arm.js         the SO-101, and the inverse kinematics
  world.js       the pieces, and what happens to them
  cycle.js       the run loop, following cycle.py step for step
  scene.js       renderer, lighting, the two camera insets
  main.js        wiring
```

No build step and no dependencies to install. three.js comes from a CDN, and
the page is static — `python3 -m http.server` in this directory is enough.
