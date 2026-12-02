// input.js — keyboard state: WASD/arrows to drive, Space handbrake, R restart,
// any key/click to start from the title screen.

export class Input {
  constructor() {
    this.keys = new Set();
    this.anyPressed = false; // set on keydown, consumed by main.js
    this.restartPressed = false; // latched: a quick R tap must survive to the next frame
    this.anyClicked = false;
    this.onFirstGesture = null; // called once, for lazy audio unlock
    this._gestured = false;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.anyPressed = true;
      if (e.key.toLowerCase() === 'r') this.restartPressed = true;
      this.keys.add(e.key.toLowerCase());
      this._gesture();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('pointerdown', () => {
      this.anyClicked = true;
      this._gesture();
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  _gesture() {
    if (!this._gestured) {
      this._gestured = true;
      if (this.onFirstGesture) this.onFirstGesture();
    }
  }

  consumeStart() {
    const v = this.anyPressed || this.anyClicked;
    this.anyPressed = false;
    this.anyClicked = false;
    return v;
  }

  consumeRestart() {
    const v = this.restartPressed;
    this.restartPressed = false;
    return v;
  }

  get throttle() {
    const up = this.keys.has('w') || this.keys.has('arrowup');
    const down = this.keys.has('s') || this.keys.has('arrowdown');
    return (up ? 1 : 0) - (down ? 1 : 0);
  }

  get steer() {
    const left = this.keys.has('a') || this.keys.has('arrowleft');
    const right = this.keys.has('d') || this.keys.has('arrowright');
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  get handbrake() {
    return this.keys.has(' ');
  }
}
