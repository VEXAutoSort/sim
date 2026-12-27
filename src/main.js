// Wiring: build the machine, run the cycle, draw it, and keep the console
// in step with what the machine is actually doing.

import * as THREE from 'three';
import { CONFIG, BIN_ORDER } from './config.js';
import { ARM, BUCKET, BINS, CAM, TRAY } from './layout.js';
import { buildScene } from './scene.js';
import { buildMachine, machineMaterials, BIN_COLOUR } from './machine.js';
import { buildArm } from './arm.js';
import { World } from './world.js';
import { Cycle } from './cycle.js';

const D2R = Math.PI / 180;
const $ = (id) => document.getElementById(id);

const canvas = $('view');
const view = buildScene(canvas);

const M = machineMaterials();
const machine = buildMachine(M);
view.scene.add(machine.root);

const arm = buildArm();
view.scene.add(arm.root);

const world = new World(7);
view.scene.add(world.group);

let cycle = null;
let speed = 1;
let playing = false;

// --- console ------------------------------------------------------------------
const tally = $('tally');
const rows = {};
for (const label of BIN_ORDER) {
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.label = label;
  row.innerHTML = `<span class="sw"></span><span class="nm"></span><span class="ct">0</span>`;
  row.querySelector('.sw').style.background = '#' + BIN_COLOUR[label].toString(16).padStart(6, '0');
  row.querySelector('.nm').textContent = label === 'unknown' ? 'reject' : label;
  tally.appendChild(row);
  rows[label] = row;
}

function newRun() {
  if (cycle) cycle.cancel();
  world.reset();
  cycle = new Cycle(world, arm, machine, onEvent);
  cycle.running = false;
  for (const label of BIN_ORDER) {
    rows[label].querySelector('.ct').textContent = '0';
    rows[label].classList.remove('live');
  }
  $('read').hidden = true;
  $('read').classList.remove('show');
  draw();
  paint();
}

let readTimer = null;
function onEvent(kind, data) {
  if (kind === 'read') {
    const el = $('read');
    const { m, label, count, why } = data;
    el.hidden = false;
    if (count > 1) {
      $('read-name').textContent = `${count} pieces together`;
      $('read-nums').textContent = m ? `d ${m.distance.toFixed(2)} · over ${CONFIG.classifier.maxDistance}` : '';
    } else {
      $('read-name').textContent = m ? m.entry.name : '—';
      $('read-nums').textContent = m
        ? `d ${m.distance.toFixed(2)} · margin ${m.margin.toFixed(2)}` : '';
    }
    $('read-label').textContent = label === 'unknown'
      ? (why === 'ambiguous' ? 'reject · ambiguous' : 'reject · no match') : label;
    el.classList.toggle('reject', label === 'unknown');
    el.classList.add('show');
    clearTimeout(readTimer);
    readTimer = setTimeout(() => el.classList.remove('show'), 3400);
  }
  if (kind === 'sorted') {
    const label = data.label;
    rows[label].querySelector('.ct').textContent = cycle.report.perLabel[label] || 0;
    for (const l of BIN_ORDER) rows[l].classList.toggle('live', l === label);
  }
  if (kind === 'done') setPlaying(false);
}

function setPlaying(on) {
  if (on && cycle.finished) newRun();
  playing = on;
  cycle.running = on;
  $('play').textContent = on ? 'Pause' : 'Play';
  if (on && !cycle.started) { cycle.started = true; cycle.run(); }
}

$('play').onclick = () => setPlaying(!playing);
$('reset').onclick = () => { newRun(); setPlaying(false); $('play').textContent = 'Play'; };

$('speed').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  speed = +b.dataset.v;
  for (const el of $('speed').children) el.classList.toggle('on', el === b);
};

$('overlap').onclick = () => {
  CONFIG.run.overlap = !CONFIG.run.overlap;
  const b = $('overlap');
  b.classList.toggle('on', CONFIG.run.overlap);
  b.setAttribute('aria-checked', String(CONFIG.run.overlap));
};

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function paint() {
  const r = cycle.report;
  // report.seconds is only filled in when the run ends, so take the rate off
  // the clock while it is still going
  const rate = r.sorted && cycle.now ? `${Math.round((3600 * r.sorted) / cycle.now)}/hr` : '—/hr';
  $('stats').innerHTML =
    `${cycle.status} · <b>${r.sorted}</b> sorted · ${r.rejected} reject · ${rate} · ${mmss(cycle.now)}`;
}

// --- camera inset labels sit over their viewports ------------------------------
function placeLabels() {
  const w = canvas.clientWidth;
  const iw = Math.round(Math.min(252, w * 0.21));
  const ih = Math.round((iw * CAM.pxH) / CAM.pxW);
  const pad = 22;
  const hide = w < 860;
  const seat = (name, bottom) => {
    $(`frm-${name}`).style.cssText = `left:${pad}px; bottom:${bottom}px; width:${iw}px; height:${ih}px;`;
    $(`lbl-${name}`).style.cssText = `left:${pad + 6}px; bottom:${bottom + ih - 21}px;`;
    $(`frm-${name}`).hidden = hide;
    $(`lbl-${name}`).hidden = hide;
  };
  seat('tray', pad);
  seat('ramp', pad + ih + 10);
  return !hide;
}

// --- draw the parts of the machine the cycle moves ------------------------------
function draw() {
  machine.rampYaw.rotation.z = (cycle.rampDeg + BINS[0].deg) * D2R;
  machine.rampTilt.rotation.y = cycle.rampTilt * D2R;
  machine.trayShake.rotation.set(0, cycle.shakeAngle * D2R, TRAY.yaw * D2R, 'ZYX');
  machine.bucketPivot.rotation.set(cycle.bucketDeg * D2R, 0, BUCKET.yaw * D2R, 'ZYX');
}

// --- loop -------------------------------------------------------------------------
const STEP = 1 / 120;
let acc = 0;
let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const wall = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (playing) {
    acc += wall * speed;
    let guard = 0;
    while (acc >= STEP && guard < 40) { cycle.tick(STEP); acc -= STEP; guard += 1; }
    if (guard >= 40) acc = 0;
    draw();
    paint();
  } else {
    // keep the pieces drawn where they are, so a paused frame still renders
    cycle.world.draw({
      rampDeg: cycle.rampDeg + BINS[0].deg,
      rampTilt: cycle.rampTilt,
      shakeAngle: cycle.shakeAngle,
      bucketDeg: cycle.bucketDeg,
      gripper: gripperFrame(),
    });
  }

  view.render(placeLabels());
}

function gripperFrame() {
  const t = arm.tip();
  return { x: t.x, y: t.y, z: t.z, yaw: (cycle.pose.shoulder_pan + ARM.yaw) * D2R, pitch: 0 };
}

newRun();
requestAnimationFrame(frame);

// a nudge for anyone poking at it from the console
window.autosort = { cycle: () => cycle, world, arm, machine, view, CONFIG };
