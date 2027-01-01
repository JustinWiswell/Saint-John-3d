// Looking and walking by touch, mouse or keys, three set views, and a slow hands-free stroll.
import * as THREE from 'three';
import { surface, keepIn } from './layout.js';

const EYE = 1.68;
export const VIEWS = {
  street: { x: 6, z: -1.1, eye: 1.55, yaw: 0, pitch: .075 }, walk: { x: 21.5, z: -12, eye: 1.68, yaw: .16, pitch: .06 }, above: { x: -21, z: 2.5, eye: 15, yaw: .0, pitch: -.13 },
  square: { x: -187, z: 5.8, eye: 1.68, yaw: 3.0, pitch: .10, still: true }, charlotte: { x: -128, z: -1.1, eye: 1.6, yaw: 0, pitch: .05 }, slip: { x: 236, z: 2, eye: 1.68, yaw: .10, pitch: .05, far: 70 },
};
export class Walk {
  constructor(camera, el, pad) {
    this.on = true; this.c = camera; this.keys = new Set(); this.touch = new Map(); this.move = [0, 0]; this.pad = pad; this.pos = new THREE.Vector3(); this.stroll = true; this.go('street');
    const stick = pad.firstElementChild;
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); this.stop(); drag(e); });
    const drag = (e) => { const b = pad.getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / (b.width / 2), y = (e.clientY - b.top - b.height / 2) / (b.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.move = [x, -y]; stick.style.transform = `translate(${x * 26}px,${y * 26}px)`; };
    pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) drag(e); }); const up = () => { this.move = [0, 0]; stick.style.transform = ''; }; pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
    el.addEventListener('pointerdown', (e) => { if (!this.on) return; el.setPointerCapture(e.pointerId); this.touch.set(e.pointerId, [e.clientX, e.clientY]); this.stop(); });
    el.addEventListener('pointermove', (e) => { const p = this.touch.get(e.pointerId); if (!p) return; const k = 2.4 / Math.min(innerWidth, innerHeight) * .55; this.yaw -= (e.clientX - p[0]) * k; this.pitch = Math.max(-1.2, Math.min(1.3, this.pitch + (e.clientY - p[1]) * k)); p[0] = e.clientX; p[1] = e.clientY; });
    const end = (e) => this.touch.delete(e.pointerId); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    addEventListener('keydown', (e) => { if (this.on && /^(Arrow|Key[WASD])/.test(e.code)) { this.keys.add(e.code); this.stop(); } }); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
  }
  stop() { if (this.stroll) { this.stroll = false; this.changed?.(false); } }
  go(name) { const v = VIEWS[name]; this.name = name; this.eye = v.eye; this.pos.set(v.x, surface(v.x, v.z) + v.eye, v.z); this.yaw = v.yaw; this.pitch = v.pitch; this.t = 0; this.stroll = true; this.changed?.(true); }
  set(x, y, z, yaw, pitch) { this.stroll = false; this.eye = y; this.pos.set(x, surface(x, z) + y, z); this.yaw = yaw; this.pitch = pitch; }
  update(dt) {
    const p = this.pos; let [sx, sy] = this.move; const k = this.keys; if (k.has('KeyW') || k.has('ArrowUp')) sy = 1; if (k.has('KeyS') || k.has('ArrowDown')) sy = -1; if (k.has('KeyA') || k.has('ArrowLeft')) sx = -1; if (k.has('KeyD') || k.has('ArrowRight')) sx = 1;
    const v = VIEWS[this.name];
    if (this.stroll) { this.t += dt; const far = v.still ? 0 : v.far ?? (this.name === 'above' ? 60 : 105), s = (1 - Math.cos(Math.min(this.t * .012, 1) * Math.PI)) / 2; p.x = v.x + far * s; this.yaw = v.yaw + Math.sin(this.t * .09) * .13; this.pitch = v.pitch + Math.sin(this.t * .07) * .02; if (this.t > 86) this.go(this.name); }
    else if (sx || sy) {
      const f = 4.2 * dt * (this.eye > 5 ? 2.4 : 1), c = Math.cos(this.yaw), s = Math.sin(this.yaw); const x = p.x + (c * sy + s * sx) * f, z = p.z + (-s * sy + c * sx) * f; [p.x, p.z] = keepIn(x, z);
    }
    const g = surface(p.x, p.z) + this.eye + (this.lift ? this.lift(p.x, p.z) : 0); p.y += (g - p.y) * Math.min(1, dt * 9 + (this.t === 0 ? 1 : 0));
    this.c.position.copy(p); const c = Math.cos(this.pitch); this.c.lookAt(p.x + Math.cos(this.yaw) * c, p.y + Math.sin(this.pitch), p.z - Math.sin(this.yaw) * c); this.c.updateMatrixWorld();
  }
}
export { EYE };
