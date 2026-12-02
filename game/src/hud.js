// hud.js — screen-space overlays: race HUD (corners only), title card,
// countdown, finish standings, and the minimap. Nothing covers the road.

const PANEL = 'rgba(8,22,11,0.74)';
const YELLOW = '#ffd94a';
const WHITE = '#f5f7f2';
const DIM = '#b9c4b2';

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function fmtTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.---';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export class Hud {
  // Race HUD: top-left lap/pos, top-right times, bottom-right speedo, minimap.
  drawRace(ctx, vw, vh, race) {
    const player = race.player;
    const pos = race.positionOf(player);
    ctx.textBaseline = 'alphabetic';
    // Top-left: LAP + POS.
    panel(ctx, 16, 16, 168, 74);
    ctx.fillStyle = WHITE;
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(player.lap + 1, race.laps)}/${race.laps}`, 30, 46);
    ctx.fillStyle = YELLOW;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText(`POS ${pos}/${race.cars.length}`, 30, 74);
    // Top-right: times.
    panel(ctx, vw - 224, 16, 208, 96);
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillStyle = WHITE;
    ctx.fillText(`TIME  ${fmtTime(race.raceTime)}`, vw - 210, 42);
    ctx.fillStyle = DIM;
    ctx.fillText(`LAST  ${fmtTime(player.lapTimes[player.lapTimes.length - 1])}`, vw - 210, 68);
    ctx.fillStyle = YELLOW;
    ctx.fillText(`BEST  ${fmtTime(player.bestLap)}`, vw - 210, 94);
    // Bottom-right: speedometer.
    panel(ctx, vw - 168, vh - 88, 152, 72);
    ctx.fillStyle = WHITE;
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(player.kmh)), vw - 56, vh - 32);
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = DIM;
    ctx.fillText('km/h', vw - 30, vh - 32);
    ctx.textAlign = 'left';
    // Bottom-left: minimap.
    this.drawMinimap(ctx, 16, vh - 168, 208, 152, race);
  }

  drawMinimap(ctx, x, y, w, h, race) {
    panel(ctx, x, y, w, h);
    const track = race.track;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of track.points) {
      minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]);
    }
    const pad = 16;
    const sx = (w - pad * 2) / (maxX - minX);
    const sy = (h - pad * 2) / (maxY - minY);
    const s = Math.min(sx, sy);
    const ox = x + pad + ((w - pad * 2) - (maxX - minX) * s) / 2;
    const oy = y + pad + ((h - pad * 2) - (maxY - minY) * s) / 2;
    const map = (px, py) => [ox + (px - minX) * s, oy + (py - minY) * s];
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    track.points.forEach((p, i) => {
      const [mx, my] = map(p[0], p[1]);
      if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of race.cars) {
      const [mx, my] = map(car.x, car.y);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(mx, my, car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  drawTitle(ctx, vw, vh) {
    ctx.fillStyle = 'rgba(6,26,10,0.62)';
    ctx.fillRect(0, 0, vw, vh);
    ctx.textAlign = 'center';
    ctx.fillStyle = YELLOW;
    ctx.font = '800 72px system-ui, sans-serif';
    ctx.fillText('PALM CIRCUIT GP', vw / 2, vh / 2 - 90);
    ctx.fillStyle = WHITE;
    ctx.font = '400 24px system-ui, sans-serif';
    ctx.fillText('Top-down grand prix racing under the palms', vw / 2, vh / 2 - 40);
    ctx.font = '400 20px system-ui, sans-serif';
    ctx.fillStyle = DIM;
    ctx.fillText('Drive: WASD or Arrow Keys      Handbrake: Space      Restart: R', vw / 2, vh / 2 + 8);
    ctx.fillText('3 laps against 3 rival drivers. Stay off the grass — it bites.', vw / 2, vh / 2 + 40);
    ctx.fillStyle = YELLOW;
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.fillText('Press any key or click to race', vw / 2, vh / 2 + 96);
    ctx.textAlign = 'left';
  }

  drawCountdown(ctx, vw, vh, n) {
    ctx.fillStyle = 'rgba(6,26,10,0.30)';
    ctx.fillRect(0, 0, vw, vh);
    ctx.textAlign = 'center';
    ctx.fillStyle = n === 'GO!' ? '#7dffa8' : YELLOW;
    ctx.font = '800 120px system-ui, sans-serif';
    ctx.fillText(n, vw / 2, vh / 2 + 40);
    ctx.fillStyle = WHITE;
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(n === 'GO!' ? 'GO!' : 'Get ready…', vw / 2, vh / 2 + 96);
    ctx.textAlign = 'left';
  }

  drawFinish(ctx, vw, vh, race) {
    ctx.fillStyle = 'rgba(6,26,10,0.72)';
    ctx.fillRect(0, 0, vw, vh);
    ctx.textAlign = 'center';
    ctx.fillStyle = YELLOW;
    ctx.font = '800 54px system-ui, sans-serif';
    const playerPos = race.positionOf(race.player);
    ctx.fillText(playerPos === 1 ? 'YOU WIN!' : `FINISH — P${playerPos}`, vw / 2, vh / 2 - 130);
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillStyle = WHITE;
    const order = [...race.cars].sort((a, b) => (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity));
    order.forEach((car, i) => {
      const line = `${i + 1}.  ${car.name}   ${fmtTime(car.finishTime)}${car.isPlayer ? '   ← YOU' : ''}`;
      ctx.fillStyle = car.isPlayer ? YELLOW : WHITE;
      ctx.fillText(line, vw / 2, vh / 2 - 70 + i * 36);
    });
    ctx.fillStyle = DIM;
    ctx.font = '400 20px system-ui, sans-serif';
    ctx.fillText('Press R to race again', vw / 2, vh / 2 + 110);
    ctx.textAlign = 'left';
  }
}

export { fmtTime };
