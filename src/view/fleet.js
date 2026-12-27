// Every loose part, one instanced mesh per kind.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { buildPart } from './parts.js';
import { TYPES } from '../pieces.js';

const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);

export class Fleet {
  constructor() {
    this.root = new THREE.Group(); this.fine = TYPES.map((t) => buildPart(t)); this.light = TYPES.map((t) => buildPart(t, true)); this.close = false; this.meshes = []; this.where = [];
    // The part being handled also gets a flat silhouette that shows only where something
    // stands in front of it, so it can be followed the whole way.
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffd23e, transparent: true, opacity: 0.6, depthFunc: THREE.GreaterDepth, depthWrite: false, toneMapped: false })); // pulled 4 mm toward the eye, so a part never counts as hidden by itself or by what it rests on
    this.ghost.material.onBeforeCompile = (x) => { x.vertexShader = x.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition.xyz -= normalize(mvPosition.xyz) * 4.0; vec4 nearer = projectionMatrix * mvPosition; gl_Position.z = nearer.z / nearer.w * gl_Position.w;'); };
    this.ghost.matrixAutoUpdate = false; this.ghost.visible = false; this.ghost.renderOrder = 10;
    this.hulls = TYPES.map((t) => new ConvexGeometry(t.points.map((v) => new THREE.Vector3(...v))));
  }
  load(types) {
    for (const x of this.meshes) if (x) { this.root.remove(x); x.dispose(); }
    this.types = types; const n = TYPES.map(() => 0); this.where = types.map((t) => [t, n[t]++]);
    this.meshes = TYPES.map((_, i) => { if (!n[i]) return null; const { geometry, materials } = (this.close ? this.fine : this.light)[i], x = new THREE.InstancedMesh(geometry, materials, n[i]); x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); x.castShadow = x.receiveShadow = true; x.frustumCulled = false; this.root.add(x); return x; });
  }
  // full detail close up, a tenth of the triangles from across the bench
  detail(close) { if (close === this.close) return; this.close = close; this.meshes.forEach((x, i) => { if (x) x.geometry = (close ? this.fine : this.light)[i].geometry; }); }
  place(id, v) { const [t, i] = this.where[id]; m.compose(p.set(v[0], v[1], v[2]), q.set(v[3], v[4], v[5], v[6]), one); this.meshes[t].setMatrixAt(i, m); this.meshes[t].instanceMatrix.needsUpdate = true; return m; }
  mark(id, v) { this.ghost.visible = id >= 0; if (id < 0) return; this.ghost.geometry = this.hulls[this.types[id]]; this.ghost.matrix.compose(p.set(v[0], v[1], v[2]), q.set(v[3], v[4], v[5], v[6]), one); this.ghost.matrixWorldNeedsUpdate = true; }
}
