// audio.js — tiny WebAudio bleeps, synthesized in code (no audio files).
// The context is created lazily on the first user gesture (browser autoplay rule).

export class Sfx {
  constructor() {
    this.ctx = null;
  }

  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  beep(freq, dur = 0.12, type = 'square', vol = 0.05, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  count() { this.beep(440, 0.12, 'square', 0.05); }
  go() { this.beep(880, 0.3, 'square', 0.06); }
  lap() { this.beep(660, 0.1, 'sine', 0.05); this.beep(880, 0.16, 'sine', 0.05, 0.1); }
  finish() {
    [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.18, 'triangle', 0.06, i * 0.13));
  }
}
