// The light the machine stands in: a pale room with one large soft panel overhead and
// two at the sides, baked once into an environment map for reflections.
import * as THREE from 'three';

export function studio(renderer) {
  const scene = new THREE.Scene(), add = (geo, colour, k, p, look = [0, 0, 0]) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(...look); scene.add(m); };
  const room = new THREE.SphereGeometry(50, 48, 24), c = [], a = room.attributes.position, floor = new THREE.Color(0.46, 0.46, 0.47), wall = new THREE.Color(0.62, 0.63, 0.65), top = new THREE.Color(0.34, 0.35, 0.37), mix = new THREE.Color();
  for (let i = 0; i < a.count; i += 1) { const h = a.getY(i) / 50; if (h < 0) mix.lerpColors(wall, floor, Math.min(1, -h * 3)); else mix.lerpColors(wall, top, Math.min(1, h * 1.6)); c.push(mix.r, mix.g, mix.b); }
  room.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); scene.add(new THREE.Mesh(room, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  add(new THREE.PlaneGeometry(34, 22), 0xffffff, 7.5, [-6, 34, 6]);                  // overhead
  add(new THREE.PlaneGeometry(8, 30), 0xfff6ea, 5.0, [-38, 12, 14]);                 // warm side
  add(new THREE.PlaneGeometry(7, 26), 0xe8f1ff, 4.0, [38, 14, -4]);                  // cool side
  add(new THREE.PlaneGeometry(30, 5), 0xffffff, 3.0, [4, 16, -40]);                  // behind
  add(new THREE.PlaneGeometry(26, 6), 0x000000, 0, [10, 5, 42]);                     // something dark, so metal has an edge to it
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(scene, 0.012, 0.1, 200); pm.dispose(); return rt.texture;
}
