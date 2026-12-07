// Soft floating neighbourhood names (Uptown, North End, West Side…). Plain HTML text placed over
// the 3D view each frame: crisp on any screen and nearly free to draw. They fade out as you zoom
// in close (you're in the neighbourhood by then) and give way to each other when they'd overlap.
import * as THREE from 'three';
import { NEIGHBOURHOODS } from './neighbourhoods.js';
import { ground } from './ground.js';

const NEAR_HIDE = 380; // metres from the camera: gone
const NEAR_FULL = 750; // fully shown from here out
const FAR_FULL = 6500; // and fading again towards the fog
const FAR_HIDE = 9000;
const LOW_HIDE = 90; // camera height above the ground (m): names gone below this
const LOW_FULL = 180;
const TOP_UI = 120; // px kept clear for the title and buttons
const BOTTOM_UI = 150; // and for the ship's telegraph

export class NeighbourhoodLabels {
  constructor(canvas, origin) {
    this.el = document.createElement('div');
    this.el.id = 'labels';
    canvas.after(this.el); // over the 3D view, under the buttons
    const v = new THREE.Vector3();
    this.items = NEIGHBOURHOODS.map((n) => {
      const x = (n.lon - origin.lon) * origin.mLon;
      const z = -(n.lat - origin.lat) * origin.mLat;
      const div = document.createElement('div');
      div.className = `nb-label${n.park ? ' park' : ''} rank${n.rank}`;
      div.textContent = n.name;
      this.el.appendChild(div);
      return { n, div, pos: new THREE.Vector3(x, ground.heightAt(x, z) + 25, z), w: 0, h: 0, shown: -1, x: 0, y: 0 };
    });
    this.tmp = v;
    this.visible = true;
  }

  setVisible(on) {
    this.visible = on;
    this.el.classList.toggle('hidden', !on);
  }

  update(camera, width, height) {
    if (!this.visible) return;
    const placed = [];
    const list = [];
    // down among the buildings the names would float through walls: show them only from above
    const above = camera.position.y - ground.heightAt(camera.position.x, camera.position.z);
    const high = Math.min(1, Math.max(0, (above - LOW_HIDE) / (LOW_FULL - LOW_HIDE)));
    for (const it of this.items) {
      const d = camera.position.distanceTo(it.pos);
      let a = high * Math.min(1, Math.max(0, (d - NEAR_HIDE) / (NEAR_FULL - NEAR_HIDE)));
      a *= Math.min(1, Math.max(0, (FAR_HIDE - d) / (FAR_HIDE - FAR_FULL)));
      this.tmp.copy(it.pos).project(camera);
      if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.2 || Math.abs(this.tmp.y) > 1.2) a = 0;
      it.x = (this.tmp.x * 0.5 + 0.5) * width;
      it.y = (-this.tmp.y * 0.5 + 0.5) * height;
      it.a = a;
      it.d = d;
      list.push(it);
    }
    // most important first, then nearest; a label overlapping one already placed is hidden
    list.sort((p, q) => p.n.rank - q.n.rank || p.d - q.d);
    for (const it of list) {
      if (!it.w) { it.w = it.div.offsetWidth || it.n.name.length * 8; it.h = it.div.offsetHeight || 18; }
      let a = it.a;
      if (a > 0.02) {
        const r = { x0: it.x - it.w / 2 - 6, x1: it.x + it.w / 2 + 6, y0: it.y - it.h / 2 - 4, y1: it.y + it.h / 2 + 4 };
        // keep clear of the screen edges and the buttons along the top and bottom
        if (r.x0 < 0 || r.x1 > width || r.y0 < TOP_UI || r.y1 > height - BOTTOM_UI) a = 0;
        else if (placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0)) a = 0;
        else placed.push(r);
      } else a = 0;
      const op = Math.round(a * 20) / 20;
      if (op !== it.shown) { it.div.style.opacity = op; it.shown = op; }
      if (op > 0) it.div.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }
}
