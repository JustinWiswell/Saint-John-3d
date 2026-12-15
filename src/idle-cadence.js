// Limit idle work by elapsed time, not callback count. Keep a small phase remainder
// to avoid dropping to 24 FPS on a 60 Hz display due to timestamp jitter.
export class IdleCadence {
  constructor(fps = 30) {
    this.period = 1000 / fps;
    this.next = null;
  }
  shouldRender(now, idle) {
    if (!idle) {
      this.next = null;
      return true;
    }
    if (this.next === null) {
      this.next = now + this.period;
      return true;
    }
    // Up to 1 ms early is normal rAF jitter. Never accumulate missed frames.
    if (now + 1 < this.next) return false;
    this.next += this.period;
    if (this.next <= now) this.next = now + this.period;
    return true;
  }
}
