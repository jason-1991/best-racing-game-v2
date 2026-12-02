// car.js — arcade car physics (forward/lateral split, drift, grass) + drawing.
// One car = one body style; the player and the three AI rivals share this model.

import { TRACK_HALF } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;
const WHEELBASE = 34;

// Display scale: 560 px/s on the straight reads as ~200 km/h.
export const PX_PER_KMH = 560 / 200;

export class Car {
  constructor({ x, y, angle, color, style, name, isPlayer = false }) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.vx = 0;
    this.vy = 0;
    this.color = color;
    this.style = style; // 'wedge' | 'vintage' | 'gt' | 'open'
    this.name = name;
    this.isPlayer = isPlayer;
    // Race state, maintained by main.js.
    this.sample = 0; // nearest centerline sample
    this.lap = 0; // laps completed
    this.crossings = 0; // forward start-line crossings
    this.started = false; // first crossing done (lap 1 timing running)
    this.progress = 0; // (crossings - 1) * trackLength + arc length, for positions
    this.finished = false;
    this.finishTime = null;
    this.lapTimes = [];
    this.lastLapStart = 0;
    this.bestLap = null;
    this.off = false; // on grass
    this.steerVis = 0; // smoothed steering for drawing front wheels
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  get kmh() {
    return this.speed / PX_PER_KMH;
  }

  // One fixed physics step. input: { throttle: -1..1, steer: -1..1, brake, handbrake }.
  step(dt, input, track) {
    const fx = Math.cos(this.angle);
    const fy = Math.sin(this.angle);
    const rx = -fy;
    const ry = fx;
    let vf = this.vx * fx + this.vy * fy; // forward speed
    let vl = this.vx * rx + this.vy * ry; // lateral speed
    this.off = track.offTrack(this.x, this.y);

    // Longitudinal: engine / brake / drag. Grass caps speed hard (~1/5 of asphalt).
    const topSpeed = this.off ? 125 : 560;
    if (input.throttle > 0) {
      const accel = this.off ? 190 : 540;
      vf += accel * input.throttle * dt * Math.max(0, 1 - vf / topSpeed);
    } else if (input.throttle < 0) {
      if (vf > 12) vf -= 950 * dt; // brake while moving forward
      else vf = Math.max(-170, vf - 320 * dt); // reverse
    }
    if (input.brake) vf -= 950 * dt * Math.sign(vf || 1);
    vf -= vf * 0.22 * dt; // rolling drag
    if (Math.abs(vf) < 4 && input.throttle === 0) vf = 0;

    // Steering: yaw rate grows with forward speed, eases off at very high speed.
    const steerAuthority = Math.min(1, Math.abs(vf) / 120) * (1 - Math.min(0.35, Math.abs(vf) / 2200));
    const maxSteer = 0.62;
    const steerAngle = input.steer * maxSteer * steerAuthority;
    const yawRate = (vf / WHEELBASE) * Math.tan(steerAngle) * (this.off ? 0.75 : 1);
    this.angle += yawRate * dt * (vf >= 0 ? 1 : -1);
    this.steerVis += (input.steer - this.steerVis) * Math.min(1, dt * 10);

    // Lateral grip: asphalt bites, grass slides, handbrake drifts.
    const grip = input.handbrake ? 2.2 : this.off ? 3.6 : 8.5;
    vl -= vl * Math.min(1, grip * dt);
    if (input.handbrake) vf -= vf * 0.35 * dt;

    const nfx = Math.cos(this.angle);
    const nfy = Math.sin(this.angle);
    const nrx = -nfy;
    const nry = nfx;
    this.vx = nfx * vf + nrx * vl;
    this.vy = nfy * vf + nry * vl;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  // Simple circle collision between two cars: push apart, swap a little velocity.
  static collide(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const min = 26;
    if (d >= min || d === 0) return;
    const nx = dx / d;
    const ny = dy / d;
    const overlap = (min - d) / 2;
    a.x -= nx * overlap;
    a.y -= ny * overlap;
    b.x += nx * overlap;
    b.y += ny * overlap;
    const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rel < 0) {
      const imp = -rel * 0.55;
      a.vx -= nx * imp;
      a.vy -= ny * imp;
      b.vx += nx * imp;
      b.vy += ny * imp;
    }
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    const L = CAR_LENGTH;
    const W = CAR_WIDTH;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.roundRect(-L / 2 + 2, -W / 2 + 3, L, W, 7);
    ctx.fill();
    // Wheels (front pair steers visually).
    ctx.fillStyle = '#141414';
    const wy = W / 2 - 1;
    ctx.fillRect(-L / 2 + 5, -wy - 3, 11, 6);
    ctx.fillRect(-L / 2 + 5, wy - 3, 11, 6);
    ctx.save();
    ctx.translate(L / 2 - 12, -wy);
    ctx.rotate(this.steerVis * 0.3);
    ctx.fillRect(-5, -3, 11, 6);
    ctx.restore();
    ctx.save();
    ctx.translate(L / 2 - 12, wy);
    ctx.rotate(this.steerVis * 0.3);
    ctx.fillRect(-5, -3, 11, 6);
    ctx.restore();
    // Body by style.
    ctx.fillStyle = this.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (this.style === 'wedge') {
      ctx.moveTo(L / 2, -W / 2 + 6);
      ctx.lineTo(L / 2 - 6, -W / 2);
      ctx.lineTo(-L / 2 + 4, -W / 2);
      ctx.lineTo(-L / 2, -W / 2 + 5);
      ctx.lineTo(-L / 2, W / 2 - 5);
      ctx.lineTo(-L / 2 + 4, W / 2);
      ctx.lineTo(L / 2 - 6, W / 2);
      ctx.lineTo(L / 2, W / 2 - 6);
      ctx.closePath();
    } else if (this.style === 'vintage') {
      ctx.roundRect(-L / 2, -W / 2, L, W, 10);
    } else if (this.style === 'gt') {
      ctx.roundRect(-L / 2, -W / 2, L, W, 5);
    } else {
      ctx.roundRect(-L / 2, -W / 2, L, W, 8);
    }
    ctx.fill();
    ctx.stroke();
    // GT spoiler.
    if (this.style === 'gt') {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(-L / 2 - 2, -W / 2 - 1, 4, W + 2);
    }
    // Windshield + roof / cockpit.
    if (this.style === 'open') {
      ctx.fillStyle = '#20242a';
      ctx.beginPath();
      ctx.ellipse(2, 0, 11, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8b23a';
      ctx.beginPath();
      ctx.arc(-4, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(20,28,36,0.85)';
      ctx.beginPath();
      ctx.roundRect(2, -W / 2 + 4, 13, W - 8, 3);
      ctx.fill();
      ctx.fillStyle = this.shade(-28);
      ctx.beginPath();
      ctx.roundRect(-L / 2 + 8, -W / 2 + 4, 9, W - 8, 3);
      ctx.fill();
    }
    // Headlights + racing stripe for the player.
    ctx.fillStyle = '#fff8c9';
    ctx.fillRect(L / 2 - 2, -W / 2 + 3, 2, 4);
    ctx.fillRect(L / 2 - 2, W / 2 - 7, 2, 4);
    if (this.isPlayer) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-L / 2 + 2, -2.5, L - 4, 5);
    }
    ctx.restore();
  }

  shade(amount) {
    const n = parseInt(this.color.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amount));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amount));
    const b = Math.max(0, Math.min(255, (n & 0xff) + amount));
    return `rgb(${r},${g},${b})`;
  }
}

export { TRACK_HALF };
