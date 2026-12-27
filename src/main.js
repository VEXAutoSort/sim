import * as THREE from 'three';
import { Player } from './player.js';
import { TYPES } from './pieces.js';
import { BINS, RUNS } from './config.js';
import { Stage } from './view/stage.js';
import { RING, BIN, binAngle } from './motion.js';
import { loadMachine } from './view/machine.js';
import { Fleet } from './view/fleet.js';

const $ = (id) => document.getElementById(id), stage = new Stage($('view')), fleet = new Fleet(), sorted = BINS.map(() => 0);
const machine = await loadMachine(new URL('../assets/machine.glb', import.meta.url).href);
const tags = BINS.map((b, i) => {
  const el = document.createElement('span'), n = document.createElement('i'), a = (binAngle(i) * Math.PI) / 180, at = (u, v, z) => new THREE.Vector3((RING.r + u) * Math.cos(a) - v * Math.sin(a), (RING.r + u) * Math.sin(a) + v * Math.cos(a), z);
  el.textContent = b.name; el.append(n); $('bins').append(el); return { el, n, w: 0, h: 0, near: at(0, 0, 0), end: at(BIN.hx, 0, 0), corners: [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [0, BIN.rim].map((z) => at(x * BIN.hx, y * BIN.hy, z)))) };
});
const count = (i, n) => { const t = tags[i]; sorted[i] = n; t.n.textContent = n; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; $('sorted').textContent = sorted.reduce((x, y) => x + y); };
stage.scene.add(machine.root, fleet.root, fleet.ghost); fleet.ghost.layers.set(1);

// ---------------------------------------------------------------------- playback
let turnNo = Math.floor(Math.random() * RUNS.length), landed = null; const asked = +new URLSearchParams(location.search).get('seed');   // ?seed=7 plays bucket 7
const player = new Player({
  onParts(types) { $('total').textContent = types.length; },
  onEvent({ kind, id, bin }) {
    if (kind === 'read') read(TYPES[player.types[id]].name);
    if (kind === 'sorted') { count(bin, sorted[bin] + 1); read(); landed = { id, t: player.time }; }
  },
});
const read = (name) => { $('read').textContent = name || 'Ramp camera'; $('read').classList.toggle('found', !!name); };   // what the classifier makes of the part on the ramp
function restart() { BINS.forEach((_, i) => count(i, 0)); read(); landed = null; player.start(asked || RUNS[turnNo++ % RUNS.length]); play(true); }
function play(on) { player.playing = on; document.body.classList.toggle('paused', !on); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); }
const choose = (group, v, then) => { for (const b of $(group).children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); then(v); };
$('play').onclick = () => (player.complete ? restart() : play(!player.playing)); $('reset').onclick = restart;
$('speed').onclick = (e) => { if (e.target.dataset.v) choose('speed', e.target.dataset.v, (v) => { player.speed = +v; }); };
$('look').onclick = (e) => { if (e.target.dataset.v) choose('look', e.target.dataset.v, look); };
addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $('play').click(); } });

// ------------------------------------------------------------------------- views
const { camera, controls } = stage, focus = new THREE.Vector3(470, 50, 90), aim = new THREE.Vector3(), NEAR = new THREE.Vector3(0.18, 1, 0.92).normalize(), closeUp = () => 430 * Math.max(1, 0.95 / Math.min(1, stage.w / stage.h));
let view = 'overview', glide = null; const xyz = new Float32Array(7);
const whole = (from) => {
  const box = (p) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))];
  const boxes = (px) => [...spots(px).map(([x, y], i) => [x - tags[i].w / 2, x + tags[i].w / 2, y - tags[i].h / 2, y + tags[i].h / 2]), ...tags.map((t) => box(t.corners.map(px)))];
  const at = (q) => document.querySelector(q).getBoundingClientRect();
  return stage.overview({ boxes, from, title: at('h1'), cards: at('.feeds'), foot: at('.console').top });
};
function home() { const o = whole(); camera.position.copy(o.position); controls.target.copy(o.target); }
function look(v) {
  if (v === view) return; view = v; const o = v === 'overview' ? whole() : { target: focus.clone(), position: focus.clone().addScaledVector(NEAR, closeUp()) };
  glide = { t: 0, from: { target: controls.target.clone(), away: camera.position.clone().sub(controls.target) }, to: { target: o.target, away: o.position.clone().sub(o.target) } }; controls.enabled = false;
}
// the part to watch: on the ramp until it is in its bin, and a moment there, then whatever the arm is after
const watched = () => (landed && player.time - landed.t < 0.35 ? landed.id : player.onRamp >= 0 && player.onRamp !== landed?.id ? player.onRamp : player.active);
function steer(dt) {
  const id = watched(), lag = 0.24; if (id >= 0) { player.ahead(id, lag * player.rate, xyz); aim.set(xyz[0], xyz[1], xyz[2]); } else if (player.phase !== 'finished') aim.set(480, 50, 95);
  focus.lerp(aim, 1 - Math.exp(-dt / lag));
  if (glide) {
    glide.t = Math.min(1, glide.t + dt / 1.1); const u = glide.t * glide.t * (3 - 2 * glide.t), to = view === 'follow' ? focus : glide.to.target;
    const a = new THREE.Spherical().setFromVector3(turnUp(glide.from.away)), b = new THREE.Spherical().setFromVector3(turnUp(glide.to.away)); let d = b.theta - a.theta; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    const away = turnBack(new THREE.Vector3().setFromSpherical(new THREE.Spherical(Math.exp(Math.log(a.radius) + (Math.log(b.radius) - Math.log(a.radius)) * u), a.phi + (b.phi - a.phi) * u, a.theta + d * u)));
    controls.target.lerpVectors(glide.from.target, to, u); camera.position.copy(controls.target).add(away); if (glide.t === 1) { glide = null; controls.enabled = true; }
  } else if (view === 'follow') { camera.position.add(aim.copy(focus).sub(controls.target)); controls.target.copy(focus); }
  overWall(id >= 0 && (landed?.id === id || (id === player.onRamp && player.tip > 0.02)), dt);
}
// Once a part is on its way down the chute, rise to look over the near wall of the bin it is bound
// for, and come back down afterwards. Whatever angle the view has been dragged to is kept underneath.
const STEEP = (22 * Math.PI) / 180; let rise = 0, lifted = 0;
function overWall(on, dt) {
  if (glide || view !== 'follow') { rise = lifted = 0; return; }
  rise += ((on ? 1 : 0) - rise) * (1 - Math.exp(-dt / 0.32)); if (!on && rise < 0.002) rise = 0; if (!rise && !lifted) return;
  const a = new THREE.Spherical().setFromVector3(turnUp(camera.position.clone().sub(controls.target))), own = a.phi + lifted;
  lifted = rise * Math.max(0, own - STEEP); a.phi = own - lifted; camera.position.copy(controls.target).add(turnBack(new THREE.Vector3().setFromSpherical(a)));
}
const turnUp = (v) => new THREE.Vector3(v.x, v.z, -v.y), turnBack = (v) => new THREE.Vector3(v.x, -v.z, v.y);

// ------------------------------------------------------------------ camera feeds
const point = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);
function outline(canvas, eye, id) {
  player.part(id, xyz); M.compose(point.set(xyz[0], xyz[1], xyz[2]), Q.set(xyz[3], xyz[4], xyz[5], xyz[6]), ONE); const w = canvas.width, h = canvas.height;
  const pts = TYPES[player.types[id]].points.map((v) => { point.set(...v).applyMatrix4(M).project(eye); return [((point.x + 1) / 2) * w, ((1 - point.y) / 2) * h]; }), c = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
  if (c[0] < -20 || c[0] > w + 20 || c[1] < -20 || c[1] > h + 20) return;
  const ring = hull(pts), x = canvas.getContext('2d'); x.beginPath(); for (const p of ring) { const dx = p[0] - c[0], dy = p[1] - c[1], l = Math.hypot(dx, dy) || 1; x.lineTo(p[0] + (dx / l) * 6, p[1] + (dy / l) * 6); } x.closePath(); x.lineWidth = 3; x.lineJoin = 'round'; x.strokeStyle = '#ffd23e'; x.stroke();
}
function hull(p) { const s = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l) => { const o = []; for (const q of l) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(s), ...half(s.reverse())]; }
let turnOf = 0;
function feeds() {                                        // thirty frames a second each, like the real ones
  turnOf ^= 1; if (turnOf) { stage.feed(stage.eyes.tray, $('tray')); if (player.active >= 0) outline($('tray'), stage.eyes.tray, player.active); } else { stage.feed(stage.eyes.ramp, $('ramp')); if (player.onRamp >= 0) outline($('ramp'), stage.eyes.ramp, player.onRamp); }
}

// ------------------------------------------------------------------- bin labels
// Each sits past the outer end of its bin, moved out until it stands clear of the bin.
function spots(px) {
  return tags.map((t) => {
    const ring = hull(t.corners.map(px)), a = px(t.near), b = px(t.end), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; let lo = 0, hi = 200;
    for (let k = 0; k < 10; k += 1) { const s = (lo + hi) / 2; if (apart(ring, b[0] + u[0] * s, b[1] + u[1] * s, t.w / 2 + 7, t.h / 2 + 3)) hi = s; else lo = s; }
    return [b[0] + u[0] * hi, b[1] + u[1] * hi];
  });
}
// is a box, given by its middle and half its size, clear of a convex outline?
function apart(ring, x, y, hw, hh) {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]); if (x - hw > Math.max(...xs) || x + hw < Math.min(...xs) || y - hh > Math.max(...ys) || y + hh < Math.min(...ys)) return true;
  const cx = xs.reduce((p, q) => p + q) / ring.length, cy = ys.reduce((p, q) => p + q) / ring.length;
  return ring.some((p, i) => { const q = ring[(i + 1) % ring.length]; let nx = q[1] - p[1], ny = p[0] - q[0]; if ((cx - p[0]) * nx + (cy - p[1]) * ny > 0) { nx = -nx; ny = -ny; } return (x - p[0]) * nx + (y - p[1]) * ny - Math.abs(nx) * hw - Math.abs(ny) * hh > 0; });
}
const spot = new THREE.Vector3(), toPixels = (p) => { spot.copy(p).project(camera); return [((spot.x + 1) / 2) * stage.w, ((1 - spot.y) / 2) * stage.h]; };
let panels = null;                                        // the title, the cameras and the controls: a label that would run under one, or off the edge, is left out
function label() {
  panels ||= ['h1', '.feeds', '.console'].map((q) => document.querySelector(q).getBoundingClientRect());
  const at = spots(toPixels); tags.forEach((t, i) => {
    const [x, y] = at[i], x0 = x - t.w / 2 - 4, x1 = x + t.w / 2 + 4, y0 = y - t.h / 2 - 2, y1 = y + t.h / 2 + 2, behind = spot.copy(t.end).project(camera).z > 1;
    const seen = !behind && x0 > 0 && x1 < stage.w && y0 > 0 && y1 < stage.h && !panels.some((r) => x1 > r.left && x0 < r.right && y1 > r.top && y0 < r.bottom);
    t.el.style.opacity = seen ? 1 : 0; if (!behind) t.el.style.transform = `translate(${(x - t.w / 2).toFixed(1)}px, ${(y - t.h / 2).toFixed(1)}px)`;
  });
}

// ------------------------------------------------------------------------- frame
let last = performance.now(), shown = false;
function frame(now) {
  requestAnimationFrame(frame); const took = (now - last) / 1000, dt = Math.min(0.1, Math.max(0.001, took)); last = now;
  if (player.tick(document.hidden ? 0 : dt)) {           // until a new run has something to show, the last picture stays up
    if (fleet.types !== player.types) fleet.load(player.types);
    machine.pose(player); for (const id of player.dirty()) fleet.place(id, player.part(id, xyz));
    const id = watched(); fleet.mark(id, id >= 0 ? player.part(id, xyz) : null);
    if (!shown) { shown = true; home(); document.body.classList.add('ready'); } if (player.complete && player.playing) play(false);
  }
  if (!shown) return; steer(dt); fleet.detail(camera.position.distanceTo(controls.target) < 1000); feeds(); stage.draw(dt); label(); if (took < 0.5) stage.pace(took);       // longer than that and the page was just out of sight
}
addEventListener('resize', () => { stage.resize(); panels = null; if (view === 'overview' && !glide) home(); });
export const app = { player, stage, fleet, machine, look, restart, whole };
restart(); requestAnimationFrame(frame);
