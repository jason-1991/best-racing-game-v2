// main.js — game loop, race state machine, camera, wiring.
// States: title -> countdown -> racing -> finished. R restarts from racing/finished.

import { Track, WORLD_W, WORLD_H } from './track.js';
import { Car } from './car.js';
import { AIController } from './ai.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';

const LAPS = 3;
const params = new URLSearchParams(location.search);
const AUTO_PLAYER = params.get('auto') === '1'; // hidden test hook: AI drives the player

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const track = new Track();
const world = track.prerender();
const input = new Input();
const sfx = new Sfx();
const hud = new Hud();
input.onFirstGesture = () => sfx.unlock();

let vw = 0;
let vh = 0;
let dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  vw = window.innerWidth;
  vh = window.innerHeight;
  canvas.width = Math.floor(vw * dpr);
  canvas.height = Math.floor(vh * dpr);
  canvas.style.width = `${vw}px`;
  canvas.style.height = `${vh}px`;
}
window.addEventListener('resize', resize);
resize();

// ---- race setup ----
const RIVALS = [
  { name: 'Vex', color: '#e8801a', style: 'wedge', lane: -34, topSpeed: 505, skill: 0.96 },
  { name: 'Moss', color: '#1fae9c', style: 'vintage', lane: 30, topSpeed: 492, skill: 0.9 },
  { name: 'Juno', color: '#8a5cf6', style: 'gt', lane: 0, topSpeed: 518, skill: 1 },
];

let cars = [];
let player = null;
let ais = [];
let state = 'title'; // title | countdown | racing | finished
let countT = 0;
let lastCount = '';
let raceTime = 0;

function gridSlot(slot) {
  // Slots behind the start line, staggered two columns. Slot 0 = pole.
  const idx = (track.count - 8 - slot * 8) % track.count;
  const p = track.pointAt(idx);
  const t = track.tangentAt(idx);
  const lateral = slot % 2 === 0 ? -28 : 28;
  return {
    x: p[0] + -t[1] * lateral,
    y: p[1] + t[0] * lateral,
    angle: Math.atan2(t[1], t[0]),
    sample: idx,
  };
}

function buildRace() {
  cars = [];
  ais = [];
  const defs = [
    { ...RIVALS[0], isPlayer: false },
    { ...RIVALS[1], isPlayer: false },
    { name: 'YOU', color: '#e5322d', style: 'wedge', isPlayer: true },
    { ...RIVALS[2], isPlayer: false },
  ];
  defs.forEach((d, i) => {
    const s = gridSlot(i);
    const car = new Car({ x: s.x, y: s.y, angle: s.angle, color: d.color, style: d.style, name: d.name, isPlayer: d.isPlayer });
    car.sample = s.sample;
    car.progress = track.cum[s.sample] - track.length; // behind the line: negative progress
    cars.push(car);
    if (d.isPlayer) player = car;
    else ais.push({ car, ctrl: new AIController({ lane: d.lane, topSpeed: d.topSpeed, skill: d.skill }) });
  });
  raceTime = 0;
  state = 'countdown';
  countT = 0;
  lastCount = '';
}

function positionOf(car) {
  const order = [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  return order.indexOf(car) + 1;
}

const race = {
  get cars() { return cars; },
  get player() { return player; },
  get track() { return track; },
  get laps() { return LAPS; },
  get raceTime() { return raceTime; },
  positionOf,
};

function crossLine(car, prevSample) {
  // Crossing sample 0 forward: was in the last few samples, now in the first few.
  if (prevSample > track.count - 24 && car.sample < 24) {
    car.crossings += 1;
    if (!car.started) {
      car.started = true;
      car.lastLapStart = raceTime; // first crossing: lap 1 timing starts
      return;
    }
    const t = raceTime - car.lastLapStart;
    car.lapTimes.push(t);
    car.lastLapStart = raceTime;
    if (car.bestLap == null || t < car.bestLap) car.bestLap = t;
    car.lap += 1;
    if (car.isPlayer) sfx.lap();
    if (car.lap >= LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = raceTime;
      if (car.isPlayer) {
        sfx.finish();
        state = 'finished';
        statusEl.textContent = `Finished P${positionOf(player)} of ${cars.length}. Press R to race again.`;
      }
    }
  }
}

function stepPhysics(dt) {
  raceTime += dt;
  for (const { car, ctrl } of ais) {
    if (car.finished) continue;
    const prev = car.sample;
    car.step(dt, ctrl.drive(car, track, player), track);
    car.sample = track.nearest(car.x, car.y).index;
    car.progress = (car.crossings - 1) * track.length + track.cum[car.sample];
    crossLine(car, prev);
  }
  if (!player.finished) {
    const prev = player.sample;
    const inputState = AUTO_PLAYER
      ? new AIController({ lane: 0, topSpeed: 520, skill: 1 }).drive(player, track, player)
      : { throttle: input.throttle, steer: input.steer, brake: false, handbrake: input.handbrake };
    player.step(dt, inputState, track);
    player.sample = track.nearest(player.x, player.y).index;
    player.progress = (player.crossings - 1) * track.length + track.cum[player.sample];
    crossLine(player, prev);
  }
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) Car.collide(cars[i], cars[j]);
  }
}

function countdownLabel() {
  if (countT < 0.8) return '3';
  if (countT < 1.6) return '2';
  if (countT < 2.4) return '1';
  return 'GO!';
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Camera: player + capped velocity lookahead, clamped to the world.
  const lookX = Math.max(-60, Math.min(60, player ? player.vx * 0.12 : 0));
  const lookY = Math.max(-60, Math.min(60, player ? player.vy * 0.12 : 0));
  const cx = player ? player.x + lookX : WORLD_W / 2;
  const cy = player ? player.y + lookY : WORLD_H / 2;
  const camX = Math.max(vw / 2, Math.min(WORLD_W - vw / 2, cx));
  const camY = Math.max(vh / 2, Math.min(WORLD_H - vh / 2, cy));
  const ox = vw / 2 - camX;
  const oy = vh / 2 - camY;
  ctx.fillStyle = '#2c6e35';
  ctx.fillRect(0, 0, vw, vh);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.drawImage(world, 0, 0);
  // Draw AI behind player so the player is always visible on top.
  for (const c of cars) if (!c.isPlayer) c.draw(ctx);
  if (player) player.draw(ctx);
  ctx.restore();
  if (state === 'title') hud.drawTitle(ctx, vw, vh);
  else if (state === 'countdown') hud.drawCountdown(ctx, vw, vh, countdownLabel());
  else if (state === 'racing') hud.drawRace(ctx, vw, vh, race);
  else if (state === 'finished') {
    hud.drawRace(ctx, vw, vh, race);
    hud.drawFinish(ctx, vw, vh, race);
  }
}

// ---- main loop: fixed 1/120 s physics steps, render every frame ----
let last = performance.now();
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (input.consumeRestart() && (state === 'racing' || state === 'finished')) {
    buildRace();
    return;
  }
  if (state === 'title') {
    if (input.consumeStart()) {
      buildRace();
      statusEl.textContent = 'Race started. 3 laps, 3 rivals.';
    }
  } else if (state === 'countdown') {
    countT += dt;
    const label = countdownLabel();
    if (label !== lastCount) {
      lastCount = label;
      if (label === 'GO!') sfx.go(); else sfx.count();
    }
    if (countT >= 3.2) state = 'racing';
  } else if (state === 'racing' || state === 'finished') {
    if (state === 'racing') {
      acc += dt;
      const step = 1 / 120;
      let n = 0;
      while (acc >= step && n < 24) {
        stepPhysics(step);
        acc -= step;
        n++;
      }
      if (n === 24) acc = 0;
    }
  }
  render();
}

// Idle title backdrop: cars parked on the grid behind the title card.
buildRace();
state = 'title';
requestAnimationFrame(frame);

// Hidden test hook (not shown in UI): inspect race state, teleport the player.
window.__race = {
  get state() { return state; },
  get cars() { return cars; },
  get player() { return player; },
  get raceTime() { return raceTime; },
  get track() { return track; },
  teleport(x, y, angle = 0) {
    player.x = x; player.y = y; player.angle = angle;
    player.vx = 0; player.vy = 0;
    player.sample = track.nearest(x, y).index;
  },
  start() {
    if (state === 'title') buildRace();
  },
};
