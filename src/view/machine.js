// The machine itself: the CAD model, with every body that moves on its own pivot.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import M from '../machine-data.js';
import { links } from '../arm.js';
import { BINS } from '../config.js';
import { UP, RING, BIN, binAngle, doorFrame, panFrame, rampFrames } from '../motion.js';

const LOOK = {
  print: { roughness: 0.5 }, graphite: { roughness: 0.55 }, orange: { roughness: 0.48 }, tan: { roughness: 0.55 }, yellow: { roughness: 0.5 }, maroon: { roughness: 0.5 }, navy: { roughness: 0.48 }, mast: { roughness: 0.5 },
  arm: { roughness: 0.46 }, servo: { roughness: 0.4, metalness: 0.05 }, steel: { roughness: 0.3, metalness: 1 }, motor: { roughness: 0.4, metalness: 0.5 }, camera: { roughness: 0.42, metalness: 0.05 }, bristle: { roughness: 0.75 },
};
const PRINTED = new Set(['print', 'orange', 'tan', 'yellow', 'maroon', 'navy', 'mast', 'arm', 'graphite']);
// Printed parts are built up in 0.2 mm layers. Close up that shows as fine ribbing on
// anything but a top face; it fades out before it could shimmer.
function layers(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLay; varying vec3 vUpn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLay = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vUpn = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLay; varying vec3 vUpn;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float lz = vLay.z / 0.28, px = fwidth(lz), k = 1.0 - smoothstep(0.18, 0.5, px); vec3 up = normalize(vUpn); float side = 1.0 - abs(dot(normal, up)); normal = normalize(normal + up * sin(lz * 6.28318) * 0.2 * k * side); }`);
  };
}
const put = (o, p, R) => { o.matrix.set(R[0], R[1], R[2], p[0], R[3], R[4], R[5], p[1], R[6], R[7], R[8], p[2], 0, 0, 0, 1); o.matrixWorldNeedsUpdate = true; };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export async function loadMachine(url) {
  const { scene } = await new GLTFLoader().loadAsync(url), root = new THREE.Group(), at = {};
  const seen = new Set(); scene.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; const m = o.material; if (seen.has(m)) return; seen.add(m); Object.assign(m, LOOK[m.name] || {}); if (PRINTED.has(m.name)) { m.color.multiplyScalar(m.name === 'graphite' ? 0.9 : 0.86); layers(m); } });
  for (const o of [...scene.children]) { at[o.name] = o; o.matrixAutoUpdate = false; if (o.name !== 'bin') root.add(o); }
  put(at.static, [0, 0, 0], I3); put(at.ramphead, [0, 0, UP], I3);

  const bins = BINS.map((b, i) => {
    const o = at.bin.clone(), a = (binAngle(i) * Math.PI) / 180; o.matrixAutoUpdate = false;
    put(o, [RING.r * Math.cos(a), RING.r * Math.sin(a), 0], [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]); root.add(o); return o;
  });
  const springs = coils(); root.add(springs);

  return {
    root, bins, at,
    // put every body where `s` (a Player) says it is
    pose(s) {
      const L = links(s.pose); for (const k of ['shoulder', 'upper', 'fore', 'wrist', 'gripper', 'jaw']) put(at[k], L[k].p, L[k].R);
      const d = doorFrame(s.door), p = panFrame(...s.pan), r = rampFrames(s.turn, s.tip);
      put(at.door, d.p, d.R); put(at.pan, p.p, p.R); put(at.turntable, [0, 0, UP], r.turn.R); put(at.platform, r.tip.p, r.tip.R);
      springs.material.userData.top.value.copy(at.pan.matrix); return L;
    },
  };
}

// The tray's four springs are left out of the CAD. Wire on a helix between the bosses
// they sit over; the top of each follows the pan, the bottom stays put.
function coils() {
  const r = 6.2, wire = 0.65, z0 = 34.4, z1 = 70.4, turns = 6.5, n = 260, m = 8, list = [];
  for (const x of [410, 530]) for (const y of [-9.5, 110.5]) {
    const pos = [], nor = [], idx = [], rise = [];
    for (let i = 0; i <= n; i += 1) {
      const u = i / n, e = Math.min(1, Math.max(0, (u - 0.09) / 0.82)), a = u * turns * 2 * Math.PI, z = z0 + wire + (z1 - z0 - 2 * wire) * e, slope = Math.atan2((z1 - z0) / turns, 2 * Math.PI * r);
      const o = [Math.cos(a), Math.sin(a), 0], up = [Math.sin(a) * Math.sin(slope), -Math.cos(a) * Math.sin(slope), Math.cos(slope)];
      for (let k = 0; k <= m; k += 1) { const b = (k / m) * 2 * Math.PI, d = [0, 1, 2].map((j) => o[j] * Math.cos(b) + up[j] * Math.sin(b)); pos.push(x + o[0] * r + d[0] * wire, y + o[1] * r + d[1] * wire, z + d[2] * wire); nor.push(...d); rise.push(e); }
    }
    for (let i = 0; i < n; i += 1) for (let k = 0; k < m; k += 1) { const a = i * (m + 1) + k, b = a + 1, c = a + m + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('rise', new THREE.Float32BufferAttribute(rise, 1)); g.setIndex(idx); list.push(g);
  }
  const top = { value: new THREE.Matrix4() }, bend = (s) => { s.uniforms.top = top; s.vertexShader = `attribute float rise; uniform mat4 top;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = mix(transformed, (top * vec4(transformed, 1.0)).xyz, rise);'); };
  const mat = new THREE.MeshStandardMaterial({ color: 0xc3c7cc, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }); mat.onBeforeCompile = bend; mat.userData.top = top;
  const mesh = new THREE.Mesh(mergeGeometries(list), mat); mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); mesh.customDepthMaterial.onBeforeCompile = bend; return mesh;
}
