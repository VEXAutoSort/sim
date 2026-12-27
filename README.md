# AutoSort simulation

A physics simulation of [AutoSort](https://github.com/VEXAutoSort/autosort), our tabletop machine for sorting VEX hardware. It runs in the browser at https://vexautosort.github.io/sim/

The bucket starts with 225 mixed parts. It opens and drops 10 to 20 of them onto the tray, the tray shakes them apart, and the arm carries them one at a time to the ramp. While the ramp turns to the right bin and tips the part in, the arm is already fetching the next one. When the tray is nearly empty the bucket opens again. At normal speed a full bucket takes about 25 minutes, so there are 2x, 4x and 8x settings.

Drag to look around, scroll to zoom, space to pause. Follow keeps the camera on the part being sorted. Where something covers that part, it shows through in yellow.

## How it works

The machine is our Onshape assembly. `tools/build-machine.mjs` splits the exported STL into the bodies that move on their own, puts each one on its real pivot, and writes the model the page draws along with the dimensions the physics uses.

The parts are rigid bodies in [Rapier](https://rapier.rs), stepped 240 times a second, and up to four times finer where they press or strike hardest. None of their motion is animated. The door, tray, arm and ramp move the way their servos would, and the parts get pushed, shaken and dropped by them.

The arm is an SO-101 with its real link lengths and joint limits. Before each pick it checks that the open fingers fit around the part without touching the tray wall, the bucket or another part, and that the arm and the part can get all the way up again without catching on anything. If nothing on the tray can be reached, the tray gives a short shake and it looks again.

The order of operations and the angles follow `cycle.py` and `config.yaml` in the machine's own repo, and so do the timings of the bucket and the tray. The arm and the ramp are set to move at least twice as fast as they do there.

Runs are repeatable. The page picks from a list in `src/config.js`, and every run on it has been checked from the first part to the last with `tools/check-run.mjs`. Runs that fail a check are left off. In testing the heap has given way now and then, and let out more than 20 parts at once.

## What is simplified

- Each part's type is taken as known. The camera views show what the two Arducams would see, but no classifier is running on them, and the seven bins are a general set of categories for now.
- Once both fingers are touching a part, it is held rigidly until the gripper opens.
- The tray wall is 14 mm high. In testing, about one part in three thousand hopped over it while shaking, so the simulation carries the wall up a little further without drawing it.

## Where it differs from the CAD

These had to change for the machine to work in simulation. They are probably worth fixing on the real one.

- The ramp head and its camera stand on a 15 mm riser. As drawn, the end of the chute is lower than the rims of the bins.
- The bins sit on a circle around the ramp's axis. As drawn, the chute hits three of them and doesn't reach the other four.
- The chute is 3 mm lower and 1.4 mm further over, because its top edge stood above the tipped platform and stopped small parts.
- The bucket door has a 24 mm spout. Without it, parts fall down the gap between the bucket and the tray.
- The lip over the bucket's mouth is a strip brush. The printed one comes down on whatever is lying there, so the door can't close.
- The door is levelled by 0.3 degrees, and the arm's links are seated on their servo shafts.
- The ramp camera's plate has a hole for the lens.
- The tray's four springs are drawn as coils. The CAD has plain rods.

## Working on it

There is no build step. Serve the folder with `python3 -m http.server` and open it.

```
src/config.js        timings, bins, and the list of runs
src/cycle.js         what the machine does, in order
src/planner.js       which part to pick next and how to hold it
src/arm.js           the SO-101's kinematics
src/world.js         everything the parts can touch
src/pieces.js        the 24 kinds of part
src/sim.worker.js    runs the physics ahead of the display
src/player.js        plays it back
src/view/            drawing
```

The tools need `npm install` first.

```
npm run check -- 7                              run bucket 7 to the end and check it
npm run buckets                                 fill the three starting buckets again
npm run machine -- "path/to/Full Assembly.stl"  rebuild the model from a new export
```
