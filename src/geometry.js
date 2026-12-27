// Real geometry for every row of the part table.
//
// Each part is built centred on the origin, already lying the way it rests on
// the tray, so placing one is a position and a yaw. `restZ` is how far its
// centre sits above whatever surface it is on.
//
// The silhouette the camera measures is deliberately NOT taken from the mesh:
// it is the catalog row's own length_mm and width_mm, which is what the real
// pipeline compares against.

import * as THREE from 'three';

const HALF_PI = Math.PI / 2;

// --- materials ---------------------------------------------------------------
export function materials() {
  const m = (c, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color: c, metalness, roughness, ...extra });
  return {
    steel:         m(0xb9bcc2, 1.0, 0.26),
    steelDark:     m(0x8d9298, 1.0, 0.34),
    aluminium:     m(0xc4c7cb, 0.92, 0.38),
    aluminiumDark: m(0x9ba0a6, 0.92, 0.44),
    nylon:         m(0x3b3e44, 0.0, 0.62),
    nylonGreen:    m(0x4c7a52, 0.0, 0.58),
    nylonWhite:    m(0xd9d6cd, 0.0, 0.70),
    plasticBlack:  m(0x25272b, 0.0, 0.66),
  };
}

// --- helpers -----------------------------------------------------------------
const EXTRUDE = { depth: 1, bevelEnabled: false, curveSegments: 48 };

function circleHole(r) {
  const p = new THREE.Path();
  p.absarc(0, 0, r, 0, Math.PI * 2, true);
  return p;
}

function squareHole(side) {
  const h = side / 2;
  const p = new THREE.Path();
  p.moveTo(-h, -h); p.lineTo(-h, h); p.lineTo(h, h); p.lineTo(h, -h); p.closePath();
  return p;
}

function hexShape(acrossFlats) {
  const r = acrossFlats / Math.sqrt(3);   // across flats -> across corners / 2
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  s.closePath();
  return s;
}

function circleShape(r) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, 0, Math.PI * 2, false);
  return s;
}

// Extrude a shape along +Z and recentre it on the origin.
function prism(shape, depth) {
  const g = new THREE.ExtrudeGeometry(shape, { ...EXTRUDE, depth });
  g.translate(0, 0, -depth / 2);
  return g;
}

// --- gear --------------------------------------------------------------------
// 24 diametral pitch. Trapezoidal teeth: not an involute, but the right count,
// the right outside diameter and the right root, so the silhouette measures
// the way the real one does.
function gearShape(od, teeth) {
  const pitchR = (teeth / 24) * 25.4 / 2;
  const tipR = od / 2;
  const rootR = ((teeth - 2.6) / 24) * 25.4 / 2;
  const step = (Math.PI * 2) / teeth;
  const tipHalf = step * 0.17;
  const rootHalf = step * 0.30;
  const s = new THREE.Shape();
  let first = true;
  for (let i = 0; i < teeth; i += 1) {
    const c = i * step;
    const pts = [
      [c - rootHalf, rootR],
      [c - (rootHalf + tipHalf) / 2, pitchR],
      [c - tipHalf, tipR],
      [c + tipHalf, tipR],
      [c + (rootHalf + tipHalf) / 2, pitchR],
      [c + rootHalf, rootR],
    ];
    for (const [a, r] of pts) {
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (first) { s.moveTo(x, y); first = false; } else { s.lineTo(x, y); }
    }
  }
  s.closePath();
  return s;
}

// --- one geometry per catalog row --------------------------------------------
export function buildPart(solid) {
  switch (solid.family) {
    case 'gear': {
      const s = gearShape(solid.od, solid.teeth);
      s.holes.push(squareHole(solid.bore));
      // a lightening ring on the bigger gears, as the real ones have
      if (solid.od > 50) {
        const ringR = solid.od * 0.3;
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2;
          const h = new THREE.Path();
          h.absarc(Math.cos(a) * ringR, Math.sin(a) * ringR, solid.od * 0.075, 0, Math.PI * 2, true);
          s.holes.push(h);
        }
      }
      return { geom: prism(s, solid.thick), restZ: solid.thick / 2 };
    }

    case 'hex': {                       // standoff lying on a flat
      const s = hexShape(solid.across);
      s.holes.push(circleHole(solid.bore / 2));
      const g = prism(s, solid.len);
      g.rotateX(HALF_PI);               // axis along Y
      g.rotateZ(HALF_PI);               // axis along X
      // resting on a flat, not a corner
      return { geom: g, restZ: solid.across / 2 };
    }

    case 'hexEnd': {                    // the same standoff stood on its end
      const s = hexShape(solid.across);
      s.holes.push(circleHole(solid.bore / 2));
      return { geom: prism(s, solid.len), restZ: solid.len / 2 };
    }

    case 'nut': {
      const s = hexShape(solid.across);
      s.holes.push(circleHole(solid.bore / 2));
      return { geom: prism(s, solid.thick), restZ: solid.thick / 2 };
    }

    case 'washer': {
      const s = circleShape(solid.od / 2);
      s.holes.push(circleHole(solid.bore / 2));
      return { geom: prism(s, solid.thick), restZ: solid.thick / 2 };
    }

    case 'tube': {                      // spacer lying on its side
      const s = circleShape(solid.od / 2);
      s.holes.push(circleHole(solid.bore / 2));
      const g = prism(s, solid.thick);
      g.rotateX(HALF_PI);               // axis along Y, disc standing up
      return { geom: g, restZ: solid.od / 2 };
    }

    case 'collar': {
      const s = circleShape(solid.od / 2);
      s.holes.push(squareHole(solid.bore));
      const body = prism(s, solid.thick);
      // the set-screw boss, which is what makes it longer than it is wide
      const bossLen = solid.boss - solid.od;
      const boss = new THREE.BoxGeometry(bossLen + 3, 7.4, solid.thick * 0.78);
      boss.translate(solid.od / 2 + bossLen / 2 - 1.5, 0, 0);
      return { geom: mergeGeoms([body, boss]), restZ: solid.thick / 2 };
    }

    case 'screw': {
      const shankLen = solid.len - solid.headThick;
      const shank = new THREE.CylinderGeometry(
        solid.shank / 2, solid.shank / 2, shankLen, 20);
      shank.rotateZ(HALF_PI);
      shank.translate(shankLen / 2 - solid.len / 2 + solid.headThick, 0, 0);
      const head = new THREE.CylinderGeometry(
        solid.head / 2, solid.head / 2 - 0.5, solid.headThick, 24);
      head.rotateZ(HALF_PI);
      head.translate(solid.headThick / 2 - solid.len / 2, 0, 0);
      return { geom: mergeGeoms([shank, head]), restZ: solid.head / 2 };
    }

    default:
      throw new Error(`unknown part family ${solid.family}`);
  }
}

// Minimal non-indexed merge, so the one extra import is not needed.
function mergeGeoms(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.computeBoundingSphere();
  return out;
}

export { mergeGeoms };
