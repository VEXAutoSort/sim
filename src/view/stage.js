// Renderer, light, floor and cameras.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { N8AOPass } from '../../vendor/n8ao.js';
import { studio } from './studio.js';
import { LAMP, softShadows } from './lamp.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const BACKDROP = 0xe7e9ec;
// What the overview has to keep in frame: the corners of the machine, roughly.
const EXTENT = [[-405, -90, 0], [-405, 60, 60], [-330, 330, 0], [0, 405, 0], [330, 250, 0], [691, -26, 0], [691, 126, 0], [691, -26, 248], [691, 126, 248], [469, -118, 592], [445, -62, 556], [495, -62, 556], [0, -150, 350]].map((p) => V(...p));
const ACROSS = V(0.1, 1, 1.06).normalize(), ALONG = V(-1, 0.25, 1.2).normalize(), CENTRE = V(146, 70, 96);

export class Stage {
  constructor(canvas) {
    const fine = devicePixelRatio >= 1.5; softShadows(fine); this.canvas = canvas; const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    const s = this.scene = new THREE.Scene(); s.background = new THREE.Color(BACKDROP); s.environment = studio(r); s.environmentIntensity = 0.55; s.environmentRotation.set(Math.PI / 2, 0, 0);

    // One big lamp up to the left, close enough that its light falls off across the machine
    const key = this.key = new THREE.SpotLight(0xfff8ee, 1, 0, LAMP.half, 0.7, 2); key.position.set(780, 900, 1560); key.target.position.set(150, 90, 40); key.intensity = 2.5 * key.position.distanceToSquared(key.target.position); key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096); key.shadow.camera.near = LAMP.near; key.shadow.camera.far = LAMP.far; key.shadow.normalBias = 0.4; s.add(key, key.target);

    // The bench: a pool of light that fades into the background, with the shadows laid over it.
    const pool = document.createElement('canvas'); pool.width = pool.height = 512; { const x = pool.getContext('2d'), g = x.createRadialGradient(256, 256, 0, 256, 256, 256), hex = (n) => `#${n.toString(16).padStart(6, '0')}`; g.addColorStop(0, '#f6f7f8'); g.addColorStop(0.45, '#eff0f2'); g.addColorStop(1, hex(BACKDROP)); x.fillStyle = g; x.fillRect(0, 0, 512, 512); }
    const tex = new THREE.CanvasTexture(pool); tex.colorSpace = THREE.SRGBColorSpace; const glow = new THREE.Mesh(new THREE.PlaneGeometry(2900, 2900), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); glow.position.set(140, 90, -0.6); glow.renderOrder = -2; s.add(glow);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.ShadowMaterial({ color: 0x1b2028, opacity: 0.24 })); floor.receiveShadow = true; floor.material.depthWrite = true; floor.renderOrder = -1; s.add(floor);

    const c = this.camera = new THREE.PerspectiveCamera(27, 1, 20, 16000); c.up.set(0, 0, 1); c.layers.enable(1);
    const o = this.controls = new OrbitControls(c, canvas); o.enableDamping = true; o.dampingFactor = 0.08; o.minDistance = 160; o.maxDistance = 9000; o.maxPolarAngle = Math.PI * 0.495; o.zoomSpeed = 0.7; o.rotateSpeed = 0.7; o.target.copy(CENTRE);

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); this.composer = new EffectComposer(r, target);
    const ao = this.ao = new N8AOPass(s, c, 4, 4); ao.configuration.aoRadius = 34; ao.configuration.distanceFalloff = 0.6; ao.configuration.intensity = 2.4; ao.configuration.color = new THREE.Color(0x0b0d12); ao.configuration.gammaCorrection = false; ao.configuration.halfRes = true; ao.configuration.depthAwareUpsampling = true; ao.setQualityMode('Medium'); ao.configuration.denoiseRadius = 8; ao.configuration.denoiseIterations = 2; ao.beautyRenderTarget.samples = 4;
    if (fine) { ao.configuration.aoSamples = 8; ao.configuration.denoiseSamples = 4; }
    ao.configuration.transparencyAware = false;           // or it draws the scene twice more with nearly everything hidden, and that is the shadow map the next picture gets
    this.composer.addPass(ao); this.composer.addPass(new OutputPass());

    this.quality = 1; this.speed = { late: 0, mean: 0, since: 0, steps: 0, was: 0, climbing: false, slips: 0, capped: false }; this.eyes = {
      tray: this.eye([466.9, -75.9, 523], [0, 0.4226, -0.9063], [0, -0.9063, -0.4226], [469.9, 50.5, 80], 0.36),
      ramp: this.eye([0.83, 2.2, 324], [0, 0, -1], [0, -1, 0], [0, 14, 182], 0.66),
    };
    this.resize();
  }
  // One of the two Arducams, 82 by 66 degrees. The feed shows the part of its picture round
  // `at` that the software works on, `share` of the full width.
  eye(pos, along, up, at, share) {
    const c = new THREE.PerspectiveCamera(66, 4 / 3, 6, 2000); c.position.set(...pos); c.up.set(...up); c.lookAt(pos[0] + along[0], pos[1] + along[1], pos[2] + along[2]); c.updateMatrixWorld(); c.updateProjectionMatrix();
    const q = V(...at).project(c), W = 4000, H = 3000; c.setViewOffset(W, H, ((q.x + 1) / 2 - share / 2) * W, ((1 - q.y) / 2 - share / 2) * H, W * share, H * share); c.updateProjectionMatrix(); return c;
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight, d = Math.min(devicePixelRatio || 1, 2) * this.quality;
    this.renderer.setPixelRatio(d); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(d); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h;
  }

  // Camera position that shows the whole machine as large as it will go without running
  // behind anything on the page: above `foot`, and clear of the title in one top corner and
  // the `cards` in the other. `boxes` is given a way to turn a point on the bench into
  // pixels, and returns what has to show besides the machine.
  overview({ boxes = () => [], title, cards, foot = this.h, from = this.w / this.h < 0.85 ? ALONG : ACROSS }) {
    const c = this.camera, f = from.clone().negate(), right = V(0, 0, 0).crossVectors(f, V(0, 0, 1)).normalize(), up = V(0, 0, 0).crossVectors(right, f), mm = Math.tan((c.fov * Math.PI) / 360) * 2 / this.h, E = 14; let best = null;
    const fit = (l, r, t, b) => {                        // slide and back off until it all just fits this box
      const at = CENTRE.clone(); let d = 1500, clear = true; if (r - l < 80 || b - t < 80) return;
      for (let k = 0; k < 16; k += 1) {
        const eye = at.clone().addScaledVector(f, -d), px = (p) => { const q = p.clone().sub(eye), z = q.dot(f) * mm; return [this.w / 2 + q.dot(right) / z, this.h / 2 - q.dot(up) / z]; };
        const all = [...EXTENT.map((p) => { const [x, y] = px(p); return [x, x, y, y]; }), ...boxes(px)], x0 = Math.min(...all.map((q) => q[0])), x1 = Math.max(...all.map((q) => q[1])), y0 = Math.min(...all.map((q) => q[2])), y1 = Math.max(...all.map((q) => q[3]));
        clear = !all.some((q) => [title, cards].some((o) => o && q[1] > o.left - 12 && q[0] < o.right + 12 && q[2] < o.bottom + 12));
        at.addScaledVector(right, ((x0 + x1 - l - r) / 2) * d * mm).addScaledVector(up, ((t + b - y0 - y1) / 2) * d * mm); d *= Math.max((x1 - x0) / (r - l), (y1 - y0) / (b - t));
      }
      if (!best || (clear && !best.clear) || (clear === best.clear && d < best.d)) best = { target: at, position: at.clone().addScaledVector(f, -d), d, clear };
    };
    for (const l of [E, title && title.right + E]) for (const r of [this.w - E, cards && cards.left - E]) for (const t of [E, title && title.bottom + E, cards && cards.bottom + E]) if (l && r && t) fit(l, r, t, foot - E);
    return best;
  }

  // Draw what one of the machine's own cameras sees onto a small 2D canvas.
  feed(eye, canvas) {
    const r = this.renderer, w = canvas.width, h = canvas.height, x = canvas.getContext('2d'), d = r.getPixelRatio(), auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(null); r.setScissorTest(true); r.setViewport(0, 0, w / d, h / d); r.setScissor(0, 0, w / d, h / d); r.render(this.scene, eye); r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h); r.shadowMap.autoUpdate = auto;
    x.drawImage(r.domElement, 0, r.domElement.height - h, w, h, 0, 0, w, h);
  }

  draw(dt) {
    this.controls.update(dt); this.renderer.info.reset();
    // A pixel far away covers more of the bench. Without this much slack, a flat floor shades itself.
    this.ao.configuration.biasOffset = (this.camera.position.distanceTo(this.controls.target) * 1.1) / (this.h * this.renderer.getPixelRatio()); this.composer.render(dt);
  }

  // If this computer cannot keep up, draw fewer pixels rather than fewer frames, and try for
  // more again later. If fewer pixels change nothing, it is the browser holding back, to save
  // the battery say, so leave the picture sharp. `dt` is how long the last frame really took.
  pace(dt) {
    const s = this.speed; if (s.capped) return;
    s.late += ((dt > 0.024 ? 1 : 0) - s.late) * Math.min(1, dt / 1.5); s.mean = s.mean ? s.mean + (dt - s.mean) * Math.min(1, dt / 0.6) : dt; s.since += dt;
    if (s.late > 0.25 && this.quality > 0.5) {
      if (s.climbing) { s.climbing = false; s.slips += 1; } if (!s.steps) s.was = s.mean; s.steps += 1; s.capped = s.steps === 5 && s.mean > s.was * 0.93; this.sharpness(s.capped ? 1 : this.quality * 0.88);
    } else if (this.quality < 1 && s.since > 10 && s.late < 0.01 && s.slips < 2) { s.climbing = true; s.steps = 0; this.sharpness(this.quality / 0.88); }
  }
  sharpness(q) { this.quality = Math.min(1, Math.max(0.5, q)); this.speed.late = 0; this.speed.since = 0; this.resize(); }
}
