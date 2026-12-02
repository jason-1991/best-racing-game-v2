// track.js — closed-loop spline circuit: geometry, sampling, lookup, prerender.
// Pure geometry is DOM-free so it can be unit-checked in Node; rendering lives in
// prerender() which only runs in the browser.

export const WORLD_W = 3400;
export const WORLD_H = 2600;
export const TRACK_HALF = 85; // asphalt half-width (px)
export const KERB = 12; // kerb band width (px)

// Control points of the loop (clockwise). Spans ~2150 x 1500 px, lap ~6.4k px.
const CONTROL = [
  [720, 860], [1150, 600], [1800, 550], [2400, 650],
  [2750, 1000], [2700, 1500], [2400, 1850], [1900, 2050],
  [1300, 2000], [850, 1850], [480, 1420], [500, 1020],
];

const SAMPLES_PER_SEGMENT = 67; // 12 segments -> 804 samples

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Deterministic PRNG (mulberry32) so decor is identical every load.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  constructor() {
    const n = CONTROL.length;
    this.points = [];
    for (let i = 0; i < n; i++) {
      const p0 = CONTROL[(i - 1 + n) % n];
      const p1 = CONTROL[i];
      const p2 = CONTROL[(i + 1) % n];
      const p3 = CONTROL[(i + 2) % n];
      for (let k = 0; k < SAMPLES_PER_SEGMENT; k++) {
        this.points.push(catmullRom(p0, p1, p2, p3, k / SAMPLES_PER_SEGMENT));
      }
    }
    this.count = this.points.length;
    // Tangents, cumulative arc length, curvature per sample.
    this.tangent = [];
    this.cum = [0];
    this.curvature = [];
    for (let i = 0; i < this.count; i++) {
      const a = this.points[(i - 1 + this.count) % this.count];
      const b = this.points[(i + 1) % this.count];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      this.tangent.push([dx / len, dy / len]);
      if (i > 0) this.cum.push(this.cum[i - 1] + Math.hypot(this.points[i][0] - this.points[i - 1][0], this.points[i][1] - this.points[i - 1][1]));
    }
    this.length = this.cum[this.count - 1] + Math.hypot(this.points[0][0] - this.points[this.count - 1][0], this.points[0][1] - this.points[this.count - 1][1]);
    for (let i = 0; i < this.count; i++) {
      const a = Math.atan2(this.tangent[i][1], this.tangent[i][0]);
      const b = Math.atan2(this.tangent[(i + 4) % this.count][1], this.tangent[(i + 4) % this.count][0]);
      let d = b - a;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const ahead = this.cum[(i + 4) % this.count] - this.cum[i] || 1;
      this.curvature.push(Math.abs(d) / Math.max(1, Math.abs(ahead)));
    }
    // Spatial grid: cell 256 px -> sample indices, for fast nearest-sample lookup.
    this.cell = 256;
    this.grid = new Map();
    for (let i = 0; i < this.count; i++) {
      const key = this.cellKey(this.points[i][0], this.points[i][1]);
      let arr = this.grid.get(key);
      if (!arr) { arr = []; this.grid.set(key, arr); }
      arr.push(i);
    }
  }

  cellKey(x, y) {
    return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
  }

  // Nearest centerline sample to (x, y). Returns { index, dist }.
  nearest(x, y) {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    let best = -1;
    let bestD = Infinity;
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const arr = this.grid.get(`${gx},${gy}`);
        if (!arr) continue;
        for (const i of arr) {
          const dx = this.points[i][0] - x;
          const dy = this.points[i][1] - y;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
    }
    if (best < 0) {
      for (let i = 0; i < this.count; i++) {
        const dx = this.points[i][0] - x;
        const dy = this.points[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return { index: best, dist: Math.sqrt(bestD) };
  }

  // Signed lateral offset from centerline: + = left of travel direction.
  lateral(x, y, sampleIndex) {
    const p = this.points[sampleIndex];
    const t = this.tangent[sampleIndex];
    const dx = x - p[0];
    const dy = y - p[1];
    return dx * -t[1] + dy * t[0];
  }

  offTrack(x, y) {
    return this.nearest(x, y).dist > TRACK_HALF;
  }

  pointAt(index) {
    return this.points[((index % this.count) + this.count) % this.count];
  }

  tangentAt(index) {
    return this.tangent[((index % this.count) + this.count) % this.count];
  }

  // Arc-length distance forward from sample i to sample j (wrapping).
  arcForward(i, j) {
    const a = ((i % this.count) + this.count) % this.count;
    const b = ((j % this.count) + this.count) % this.count;
    if (b >= a) return this.cum[b] - this.cum[a];
    return this.length - this.cum[a] + this.cum[b];
  }

  // Prerender the whole world to an offscreen canvas: grass, decor, kerbs, asphalt.
  prerender() {
    const cv = document.createElement('canvas');
    cv.width = WORLD_W;
    cv.height = WORLD_H;
    const ctx = cv.getContext('2d');
    // Grass base + mowing stripes.
    ctx.fillStyle = '#3f9e4d';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.fillStyle = '#37913f';
    for (let x = 0; x < WORLD_W; x += 340) ctx.fillRect(x, 0, 170, WORLD_H);
    // Decor: palms and bushes, kept clear of the asphalt.
    const rand = mulberry32(20261202);
    for (let i = 0; i < 260; i++) {
      const x = rand() * WORLD_W;
      const y = rand() * WORLD_H;
      if (this.nearest(x, y).dist < TRACK_HALF + 130) continue;
      if (rand() < 0.45) this.drawPalm(ctx, x, y, 14 + rand() * 10, rand());
      else this.drawBush(ctx, x, y, 12 + rand() * 14);
    }
    // Kerbs: alternating red/white dashes along the loop.
    const kerbW = TRACK_HALF + KERB;
    for (let i = 0; i < this.count; i += 2) {
      const a = this.points[i];
      const b = this.points[(i + 2) % this.count];
      ctx.strokeStyle = (Math.floor(i / 14) % 2 === 0) ? '#e8452c' : '#f4f1e6';
      ctx.lineWidth = kerbW * 2;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    // Asphalt.
    ctx.strokeStyle = '#33373d';
    ctx.lineWidth = TRACK_HALF * 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.points[0][0], this.points[0][1]);
    for (let i = 1; i <= this.count; i++) {
      const p = this.points[i % this.count];
      ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.strokeStyle = '#3d424a';
    ctx.lineWidth = TRACK_HALF * 2 - 10;
    ctx.stroke();
    // Start/finish checkered band at sample 0 + gantry posts.
    const p0 = this.points[0];
    const t0 = this.tangent[0];
    const nx = -t0[1];
    const ny = t0[0];
    const cols = 8;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (c + r) % 2 === 0 ? '#f4f1e6' : '#151515';
        const off = -TRACK_HALF + (c * TRACK_HALF * 2) / cols;
        const fwd = (r - 1) * 9;
        ctx.save();
        ctx.translate(p0[0] + nx * off + t0[0] * fwd, p0[1] + ny * off + t0[1] * fwd);
        ctx.rotate(Math.atan2(t0[1], t0[0]));
        ctx.fillRect(-4.5, -(TRACK_HALF * 2) / cols / 2, 9, (TRACK_HALF * 2) / cols);
        ctx.restore();
      }
    }
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#2b6cb0';
      ctx.beginPath();
      ctx.arc(p0[0] + nx * s * (TRACK_HALF + KERB + 8), p0[1] + ny * s * (TRACK_HALF + KERB + 8), 9, 0, Math.PI * 2);
      ctx.fill();
    }
    return cv;
  }

  drawPalm(ctx, x, y, r, seed) {
    ctx.strokeStyle = '#7a4a21';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 3, y - r * 0.9);
    ctx.stroke();
    ctx.strokeStyle = '#2f7d32';
    ctx.lineWidth = 3;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + seed * 3;
      ctx.beginPath();
      ctx.moveTo(x + 3, y - r * 0.9);
      ctx.quadraticCurveTo(x + 3 + Math.cos(a) * r * 0.7, y - r * 0.9 + Math.sin(a) * r * 0.7 - 4, x + 3 + Math.cos(a) * r, y - r * 0.9 + Math.sin(a) * r + 5);
      ctx.stroke();
    }
  }

  drawBush(ctx, x, y, r) {
    ctx.fillStyle = '#2c7a35';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#35853d';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
}
