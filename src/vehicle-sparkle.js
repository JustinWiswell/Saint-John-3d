// The selected ship or crane gets the same magenta glow and rising sparkles as a selected lot or
// building. Vehicles that support it give a footprint(): outlines in their own frame (x along,
// z across) and the matrix that places that frame in the world each frame, so the sparkle moves
// with them.
import * as THREE from 'three';
import { Sparkle } from './parcels.js';

export class VehicleSparkle {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
    scene.add(this.group);
    this.vehicle = null;
    this.sparkles = [];
  }

  /** Start sparkling around a vehicle (or stop, with null). */
  set(vehicle) {
    if (vehicle === this.vehicle) return;
    this.clear();
    const fp = vehicle?.footprint?.();
    if (!fp) return;
    this.vehicle = vehicle;
    this.sparkles = fp.rings.map(({ ring, y }) => new Sparkle(this.group, ring.map(([u, v]) => new THREE.Vector2(u, v)), y));
  }

  update(time, cameraDistance) {
    if (!this.vehicle) return;
    const fp = this.vehicle.footprint();
    this.group.visible = !!fp?.matrix;
    if (!fp?.matrix) return;
    this.group.matrix.copy(fp.matrix);
    this.group.matrixWorldNeedsUpdate = true;
    const w = Math.min(30, Math.max(1.2, cameraDistance * 0.012));
    const dt = Math.min(0.05, time - (this.lastTime ?? time));
    this.lastTime = time;
    const pulse = 0.55 + 0.15 * Math.sin(time * 3);
    for (const sp of this.sparkles) sp.update(dt, w, pulse);
  }

  clear() {
    for (const sp of this.sparkles) sp.dispose();
    this.sparkles = [];
    this.vehicle = null;
    this.group.visible = false;
  }
}
