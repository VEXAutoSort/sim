// Renderer, lighting, the studio view, and the two camera insets.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAM, CAMS, coverage } from './layout.js';

export function buildScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e0f12);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(700, -900, 1400);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const d = 760;
  Object.assign(key.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 200, far: 3200 });
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.6;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xc9d6e8, 0.42);
  fill.position.set(-520, 360, 520);
  scene.add(fill);
  scene.add(new THREE.HemisphereLight(0xdfe6f0, 0x15171a, 0.38));

  // --- studio camera ---
  const camera = new THREE.PerspectiveCamera(31, 1, 5, 9000);
  camera.up.set(0, 0, 1);
  // High enough to see into the bins and the tray, close enough that a 6 mm
  // screw is not one pixel. The table runs well past this on every side.
  camera.position.set(960, -780, 760);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(190, 110, 70);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 350;
  controls.maxDistance = 3400;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  // --- the two Arducams, each through its own lens at its own height ---
  const insets = {};
  for (const [name, spec] of Object.entries(CAMS)) {
    const c = new THREE.PerspectiveCamera(
      coverage(name).vfovDeg, CAM.pxW / CAM.pxH, 10, 2000);
    c.up.set(0, 0, 1);
    c.position.set(spec.at.x, spec.at.y, spec.at.z - 20);
    c.lookAt(spec.look.x, spec.look.y, spec.look.z);
    insets[name] = c;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width === w * renderer.getPixelRatio() && canvas.height === h * renderer.getPixelRatio()) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // Draw the studio view, then each camera into its own corner.
  function render(showInsets) {
    resize();
    controls.update();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.render(scene, camera);

    if (!showInsets) return;
    const iw = Math.round(Math.min(252, w * 0.21));
    const ih = Math.round((iw * CAM.pxH) / CAM.pxW);
    const pad = 22;
    const order = ['tray', 'ramp'];
    renderer.setScissorTest(true);
    order.forEach((name, i) => {
      const y = pad + i * (ih + 10);
      renderer.setViewport(pad, y, iw, ih);
      renderer.setScissor(pad, y, iw, ih);
      renderer.render(scene, insets[name]);
    });
    renderer.setScissorTest(false);
  }

  return { renderer, scene, camera, controls, insets, render };
}
