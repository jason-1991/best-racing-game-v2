// ai.js — pure-pursuit rival driver: lookahead steering, curvature braking,
// per-car lane + top speed, gentle rubber-banding to keep the pack fighting.

export class AIController {
  constructor({ lane = 0, topSpeed = 500, skill = 1 }) {
    this.lane = lane; // lateral offset from centerline (px)
    this.topSpeed = topSpeed;
    this.skill = skill; // 0..1, scales lookahead + braking nerve
  }

  // Returns { throttle, steer, brake, handbrake } for this car on this track.
  drive(car, track, player) {
    const speed = car.speed;
    // Lookahead grows with speed; skilled drivers look further.
    const look = 42 + speed * 0.32 * this.skill + speed * 0.1;
    const aheadIndex = this.indexAhead(car, track, look);
    const target = track.pointAt(aheadIndex);
    const tan = track.tangentAt(aheadIndex);
    const tx = target[0] + -tan[1] * this.lane;
    const ty = target[1] + tan[0] * this.lane;
    const dx = tx - car.x;
    const dy = ty - car.y;
    const want = Math.atan2(dy, dx);
    let diff = want - car.angle;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const steer = Math.max(-1, Math.min(1, diff * 2.4));

    // Corner speed: scan curvature ahead, brake if the bend is too fast for us.
    let cornerLimit = this.topSpeed;
    for (let k = 4; k <= 40; k += 4) {
      const idx = (car.sample + k) % track.count;
      const curv = track.curvature[idx];
      if (curv > 0.0004) {
        // v = sqrt(a_lat / curvature); lateral grip ~ 620 px/s^2.
        const v = Math.sqrt(620 / curv);
        cornerLimit = Math.min(cornerLimit, v * (0.92 + 0.08 * this.skill));
      }
    }

    // Rubber-band: chase a little harder when behind the player, ease off ahead.
    let targetSpeed = Math.min(this.topSpeed, cornerLimit);
    if (player && !player.finished) {
      const gap = player.progress - car.progress; // + = player ahead
      if (gap > 250) targetSpeed *= 1.06;
      else if (gap < -250) targetSpeed *= 0.94;
    }

    let throttle = 1;
    let brake = false;
    if (speed > targetSpeed) {
      throttle = 0;
      brake = speed > targetSpeed + 60;
    }
    // Stuck rescue: barely moving while on throttle -> reverse briefly.
    if (speed < 18 && Math.abs(diff) > 1.9) {
      return { throttle: -1, steer: -Math.sign(diff), brake: false, handbrake: false };
    }
    return { throttle, steer, brake, handbrake: false };
  }

  // Sample index `distance` px ahead of the car's current sample, by arc length.
  indexAhead(car, track, distance) {
    const step = Math.max(1, Math.round(distance / (track.length / track.count)));
    return (car.sample + step) % track.count;
  }
}
