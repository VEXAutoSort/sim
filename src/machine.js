// The machine itself: base plate, bucket, vibrating tray, rotating ramp, the
// ring of bins, and the two camera posts. Everything is positioned from
// layout.js, which is positioned from the Onshape assembly.
//
// Returns handles for the three things that move -- the bucket's tip, the
// tray's shake, and the ramp's rotate and lower -- so the cycle can drive them.

import * as THREE from 'three';
import {
  BASE, HUB, RAMP, BIN, BINS, TRAY, ARM, BUCKET, CAMS, CAM, binPos,
} from './layout.js';

const D2R = Math.PI / 180;

export const BIN_COLOUR = {
  gear: 0x6f8f6a,
  standoff: 0x8c8f99,
  screw: 0x72829f,
  nut: 0xa38a69,
  spacer: 0x97809a,
  collar: 0x6e8c98,
  unknown: 0xc0574a,      // reject
};

function mat(colour, metalness, roughness, extra = {}) {
  return new THREE.MeshStandardMaterial({ color: colour, metalness, roughness, ...extra });
}

export function machineMaterials() {
  return {
    printed: mat(0xd7d4cd, 0.02, 0.62),
    printedDim: mat(0xb4b1aa, 0.02, 0.66),
    plate: mat(0x26282c, 0.12, 0.84),
    deck: mat(0xe6e4de, 0.02, 0.52),
    alu: mat(0xb2b6bc, 0.9, 0.36),
    dark: mat(0x1b1d21, 0.3, 0.52),
    pcb: mat(0x15301f, 0.1, 0.7),
    lens: mat(0x090a0c, 0.4, 0.1),
    glass: mat(0x1a2430, 0.6, 0.06),
  };
}

// A floor with four walls: bins and the tray are both this.
function openBox(w, l, h, wall, matFloor, matWall) {
  const g = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, l, wall), matFloor);
  floor.position.z = wall / 2;
  floor.receiveShadow = true;
  g.add(floor);
  const sides = [
    [w, wall, (l - wall) / 2, 0],
    [w, wall, -(l - wall) / 2, 0],
  ];
  for (const [sw, sd, py] of sides) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sd, h), matWall);
    m.position.set(0, py, h / 2);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  for (const px of [(w - wall) / 2, -(w - wall) / 2]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(wall, l - 2 * wall, h), matWall);
    m.position.set(px, 0, h / 2);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// --- Arducam B0495 on a cantilevered post ------------------------------------
function arducam(M) {
  const g = new THREE.Group();
  const b = CAM.board;

  const back = new THREE.Mesh(new THREE.BoxGeometry(b, b, CAM.cover), M.alu);
  back.position.z = CAM.cover / 2 + CAM.boardThick;
  g.add(back);

  const board = new THREE.Mesh(new THREE.BoxGeometry(b, b, CAM.boardThick), M.pcb);
  board.position.z = CAM.boardThick / 2;
  g.add(board);

  // M12 lens holder, then the barrel, then the aperture itself
  const holder = new THREE.Mesh(
    new THREE.BoxGeometry(CAM.holder, CAM.holder, 5), M.dark);
  holder.position.z = -2.5;
  g.add(holder);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(CAM.barrel / 2, CAM.barrel / 2, CAM.barrelLen, 32), M.dark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -5 - CAM.barrelLen / 2;
  g.add(barrel);

  // knurling on the focus ring
  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(CAM.barrel / 2 + 0.6, CAM.barrel / 2 + 0.6, 3.5, 24), M.lens);
  ring.rotation.x = Math.PI / 2;
  ring.position.z = -5 - CAM.barrelLen + 2.6;
  g.add(ring);

  const front = new THREE.Mesh(
    new THREE.CylinderGeometry(CAM.barrel / 2 - 1.4, CAM.barrel / 2 - 1.4, 1.2, 32), M.glass);
  front.rotation.x = Math.PI / 2;
  front.position.z = -5 - CAM.barrelLen - 0.3;
  g.add(front);

  // USB-C on one edge
  const usb = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 7), M.alu);
  usb.position.set(0, b / 2 + 1.4, CAM.cover / 2 + CAM.boardThick);
  g.add(usb);

  for (const m of g.children) m.castShadow = true;
  return g;
}

// Post with an arm reaching out to hold a camera over its stage.
function cameraRig(spec, M) {
  const g = new THREE.Group();
  const col = 22;

  const foot = new THREE.Mesh(new THREE.BoxGeometry(62, 62, 8), M.printedDim);
  foot.position.set(spec.post.x, spec.post.y, 4);
  g.add(foot);

  const mast = new THREE.Mesh(new THREE.BoxGeometry(col, col, spec.post.h), M.alu);
  mast.position.set(spec.post.x, spec.post.y, spec.post.h / 2 + 4);
  mast.castShadow = true;
  g.add(mast);

  // the cantilever out to the camera
  const dx = spec.head.x - spec.post.x, dy = spec.head.y - spec.post.y;
  const span = Math.hypot(dx, dy);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(span + col, 18, 14), M.alu);
  boom.position.set((spec.post.x + spec.head.x) / 2, (spec.post.y + spec.head.y) / 2,
                    spec.post.h - 3);
  boom.rotation.z = Math.atan2(dy, dx);
  boom.castShadow = true;
  g.add(boom);

  const cam = arducam(M);
  cam.position.set(spec.head.x, spec.head.y, spec.head.z);
  cam.rotation.x = Math.PI;                 // lens pointing down at the stage
  g.add(cam);

  return { group: g, cam };
}

// --- the whole machine --------------------------------------------------------
export function buildMachine(M) {
  const root = new THREE.Group();

  // base plate
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(BASE.x1 - BASE.x0, BASE.y1 - BASE.y0, BASE.thick), M.plate);
  base.position.set((BASE.x0 + BASE.x1) / 2, (BASE.y0 + BASE.y1) / 2, -BASE.thick / 2);
  base.receiveShadow = true;
  root.add(base);

  // --- bins ---
  const binGroups = {};
  for (const bin of BINS) {
    const p = binPos(bin);
    const g = openBox(BIN.d, BIN.w, BIN.h, BIN.wall, M.printedDim, M.printed);
    g.position.set(p.x, p.y, 0);
    g.rotation.z = p.a;
    // a band of colour around the rim, so a bin reads at a glance -- four
    // strips on the wall tops, not a lid over the opening
    const bandMat = mat(BIN_COLOUR[bin.label], 0.05, 0.5);
    const t = BIN.wall + 1.2;
    for (const [w, l, px, py] of [
      [BIN.d + 1.2, t, 0, (BIN.w - BIN.wall) / 2],
      [BIN.d + 1.2, t, 0, -(BIN.w - BIN.wall) / 2],
      [t, BIN.w - BIN.wall, (BIN.d - BIN.wall) / 2, 0],
      [t, BIN.w - BIN.wall, -(BIN.d - BIN.wall) / 2, 0],
    ]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, l, 3), bandMat);
      strip.position.set(px, py, BIN.h - 1.5);
      g.add(strip);
    }
    root.add(g);
    binGroups[bin.label] = g;
  }

  // --- ramp hub ---
  const hubBody = new THREE.Mesh(
    new THREE.CylinderGeometry(HUB.r, HUB.r + 5, HUB.h, 44), M.printedDim);
  hubBody.rotation.x = Math.PI / 2;
  hubBody.position.z = HUB.h / 2;
  hubBody.castShadow = true;
  root.add(hubBody);

  const rampYaw = new THREE.Group();
  rampYaw.position.z = RAMP.height;
  root.add(rampYaw);

  const rampTilt = new THREE.Group();
  rampYaw.add(rampTilt);

  const len = RAMP.rOut - RAMP.rIn;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(len, RAMP.width, 3.5), M.deck);
  deck.position.set(RAMP.rIn + len / 2, 0, -1.75);
  deck.castShadow = true; deck.receiveShadow = true;
  rampTilt.add(deck);
  for (const side of [1, -1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(len, RAMP.wall, 15), M.printed);
    w.position.set(RAMP.rIn + len / 2, side * (RAMP.width / 2 - RAMP.wall / 2), 4);
    w.castShadow = true;
    rampTilt.add(w);
  }
  // a stop at the loading end, so a piece set down stays put until it tips
  const stop = new THREE.Mesh(new THREE.BoxGeometry(RAMP.wall, RAMP.width, 13), M.printed);
  stop.position.set(RAMP.rIn, 0, 3);
  rampTilt.add(stop);

  // the two servos at the hub: rotate and lower
  for (const [pos, rot] of [[[0, 34, -14], 0], [[0, -34, -14], 0]]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(34, 20, 26), M.dark);
    s.position.set(...pos);
    s.rotation.z = rot;
    rampYaw.add(s);
  }

  // --- tray ---
  const trayShake = new THREE.Group();
  trayShake.position.set(TRAY.x, TRAY.y, TRAY.deckZ - TRAY.wall);
  trayShake.rotation.z = TRAY.yaw * D2R;
  root.add(trayShake);
  trayShake.add(openBox(TRAY.l, TRAY.w, TRAY.h, TRAY.wall, M.deck, M.printed));

  const trayStand = new THREE.Mesh(
    new THREE.BoxGeometry(TRAY.l - 40, TRAY.w - 24, TRAY.deckZ - TRAY.wall), M.printedDim);
  trayStand.position.set(TRAY.x, TRAY.y, (TRAY.deckZ - TRAY.wall) / 2);
  trayStand.rotation.z = TRAY.yaw * D2R;
  root.add(trayStand);

  // --- bucket ---
  const bucketPivot = new THREE.Group();
  bucketPivot.position.set(BUCKET.x, BUCKET.y, BUCKET.pivotZ);
  bucketPivot.rotation.z = BUCKET.yaw * D2R;
  root.add(bucketPivot);

  const hopper = openBox(BUCKET.l, BUCKET.w, BUCKET.h, 3.5, M.printedDim, M.printedDim);
  hopper.position.z = -BUCKET.h;
  bucketPivot.add(hopper);

  for (const side of [1, -1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(14, 14, BUCKET.pivotZ), M.alu);
    leg.position.set(
      BUCKET.x - Math.sin(BUCKET.yaw * D2R) * side * (BUCKET.w / 2 + 16),
      BUCKET.y + Math.cos(BUCKET.yaw * D2R) * side * (BUCKET.w / 2 + 16),
      BUCKET.pivotZ / 2);
    leg.castShadow = true;
    root.add(leg);
  }

  // --- cameras ---
  const trayRig = cameraRig(CAMS.tray, M);
  const rampRig = cameraRig(CAMS.ramp, M);
  root.add(trayRig.group, rampRig.group);

  return {
    root,
    bins: binGroups,
    rampYaw,
    rampTilt,
    trayShake,
    bucketPivot,
    cams: { tray: trayRig, ramp: rampRig },
  };
}
