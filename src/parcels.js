// Property lines on the ground, and lookup of the property under a tap.
import * as THREE from 'three';

const CELL = 500; // decimetres (50 m) per index cell

export class ParcelLayer {
  constructor(scene) {
    this.scene = scene;
    this.loaded = false;
    this.visible = false;
    this.grid = new Map();
    this.unitGrid = new Map();
  }

  async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Property data not found (${res.status})`);
    const data = await res.json();
    this.data = data;
    const pos = [];
    data.parcels.forEach((p, i) => {
      const pts = p.p;
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      const n = pts.length / 2;
      for (let k = 0; k < n; k++) {
        const x = pts[k * 2]; const y = pts[k * 2 + 1];
        const j = (k + 1) % n;
        pos.push(x / 10, 0.05, -y / 10, pts[j * 2] / 10, 0.05, -pts[j * 2 + 1] / 10);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      p.bb = [minX, maxX, minY, maxY];
      for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
        for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
          const k = `${gx},${gy}`;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(i);
        }
      }
    });
    for (const u of data.units) {
      const k = `${Math.floor(u.c[0] / CELL)},${Math.floor(u.c[1] / CELL)}`;
      if (!this.unitGrid.has(k)) this.unitGrid.set(k, []);
      this.unitGrid.get(k).push(u);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xfff3c4 }));
    this.lines.visible = this.visible;
    this.scene.add(this.lines);

    this.highlight = new THREE.Group();
    this.highlight.visible = false;
    this.scene.add(this.highlight);
    this.loaded = true;
  }

  setVisible(on) {
    this.visible = on;
    if (this.lines) this.lines.visible = on;
    if (!on && this.highlight) this.highlight.visible = false;
  }

  /** Property at world point (x, z), with any condo units inside it. */
  /** skip(parcel) -> true leaves a lot out of this pick (see the harbour waterlots in main.js). */
  pick(x, z, skip = null) {
    const px = x * 10;
    const py = -z * 10;
    const list = this.grid.get(`${Math.floor(px / CELL)},${Math.floor(py / CELL)}`) || [];
    let best = null;
    for (const i of list) {
      const p = this.data.parcels[i];
      const [minX, maxX, minY, maxY] = p.bb;
      if (px < minX || px > maxX || py < minY || py > maxY) continue;
      if (!pointIn(px, py, p.p)) continue;
      if (skip && skip(p)) continue;
      // nested lots: prefer the smallest one containing the point
      const area = (maxX - minX) * (maxY - minY);
      if (!best || area < best.area) best = { parcel: p, area };
    }
    if (!best) return null;
    const p = best.parcel;
    const [minX, maxX, minY, maxY] = p.bb;
    const units = [];
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
        for (const u of this.unitGrid.get(`${gx},${gy}`) || []) {
          if (pointIn(u.c[0], u.c[1], p.p)) units.push(u);
        }
      }
    }
    this.show(p);
    return { parcel: p, units };
  }

  /** Highlight a lot: a soft magenta fill, a glowing outline and rising sparkles. */
  show(p) {
    this.clearHighlight();
    const shape = [];
    for (let k = 0; k < p.p.length; k += 2) shape.push(new THREE.Vector2(p.p[k] / 10, -p.p[k + 1] / 10));
    const tris = THREE.ShapeUtils.triangulateShape(shape, []);
    const pos = [];
    for (const t of tris) for (const i of t) pos.push(shape[i].x, 0.06, shape[i].y);
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.highlight.add(new THREE.Mesh(fill, new THREE.MeshBasicMaterial({
      color: 0xff2bd6, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
    })));
    this.lot = new Sparkle(this.highlight, shape, 0);
    this.highlight.visible = true;
  }

  /** Trace a building's roof outline with the same glow and sparkles as the lot. */
  showBuilding(ring, top) {
    if (this.building) { this.building.dispose(); this.building = null; }
    if (!ring || ring.length < 3) return;
    this.building = new Sparkle(this.highlight, ring.map(([x, z]) => new THREE.Vector2(x, z)), top);
    this.highlight.visible = true;
  }

  /** Keep the glow a similar size on screen at any zoom, and make it pulse gently. */
  update(time, cameraDistance) {
    if (!this.highlight?.visible) return;
    const w = Math.min(30, Math.max(1.2, cameraDistance * 0.012));
    const dt = Math.min(0.05, time - (this.lastTime ?? time));
    this.lastTime = time;
    const pulse = 0.55 + 0.15 * Math.sin(time * 3);
    this.lot?.update(dt, w, pulse);
    this.building?.update(dt, w, pulse);
  }

  clearHighlight() {
    if (!this.highlight) return;
    this.highlight.visible = false;
    for (const o of this.highlight.children) {
      o.geometry?.dispose();
      o.material?.dispose();
    }
    this.highlight.clear();
    this.lot = null;
    this.building = null;
  }
}

/**
 * A glowing magenta outline with sparkles that rise from it and fade, drifting along it.
 * Used for the selected lot (on the ground) and the selected building (at roof height).
 */
class Sparkle {
  constructor(group, shape, y) {
    this.group = group;
    this.shape = shape;
    this.y = y;
    this.glowWidth = 0; // rebuilt for the current zoom in update()
    this.glow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    group.add(this.glow);

    const n = shape.length;
    const cum = [0];
    for (let i = 0; i < n; i++) {
      const a = shape[i];
      const b = shape[(i + 1) % n];
      cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
    }
    this.cum = cum;
    this.perimeter = cum[n] || 1;
    const count = Math.max(40, Math.min(220, Math.round(this.perimeter / 2)));
    this.sparks = Array.from({ length: count }, () => ({
      s: Math.random() * this.perimeter, // position along the outline
      life: Math.random(), // 0..1, staggered so they don't pulse together
      speed: 0.35 + Math.random() * 0.4,
      drift: (Math.random() - 0.5) * 2,
      jx: (Math.random() - 0.5), jz: (Math.random() - 0.5),
    }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 4), 4));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      map: sparkTexture(), size: 2, sizeAttenuation: true, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.frustumCulled = false;
    group.add(this.points);
  }

  update(dt, w, pulse) {
    if (Math.abs(w - this.glowWidth) > this.glowWidth * 0.15) {
      this.glow.geometry.dispose();
      this.glow.geometry = glowBand(this.shape, w, this.y + 0.12);
      this.glowWidth = w;
    }
    this.glow.material.opacity = pulse;

    const { shape, cum, perimeter } = this;
    const pts = this.points;
    const pos = pts.geometry.attributes.position.array;
    const col = pts.geometry.attributes.color.array;
    const rise = w * 2.2; // how high a spark climbs before it fades out
    pts.material.size = w * 0.8;
    this.sparks.forEach((p, i) => {
      p.life += dt * p.speed;
      if (p.life >= 1) {
        p.life -= 1;
        p.s = Math.random() * perimeter;
        p.jx = Math.random() - 0.5; p.jz = Math.random() - 0.5;
      }
      p.s = (p.s + p.drift * w * 0.3 * dt + perimeter) % perimeter;
      // find the segment containing s (binary search)
      let lo = 0; let hi = shape.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= p.s) lo = mid; else hi = mid - 1; }
      const a = shape[lo];
      const b = shape[(lo + 1) % shape.length];
      const len = cum[lo + 1] - cum[lo] || 1;
      const t = (p.s - cum[lo]) / len;
      pos[i * 3] = a.x + (b.x - a.x) * t + p.jx * w * 0.4;
      pos[i * 3 + 1] = this.y + 0.2 + p.life * rise;
      pos[i * 3 + 2] = a.y + (b.y - a.y) * t + p.jz * w * 0.4;
      const fade = Math.sin(Math.PI * p.life); // fade in, then out
      col[i * 4] = 1; col[i * 4 + 1] = 0.45 - p.life * 0.35; col[i * 4 + 2] = 0.9 - p.life * 0.1; col[i * 4 + 3] = fade;
    });
    pts.geometry.attributes.position.needsUpdate = true;
    pts.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    for (const o of [this.glow, this.points]) {
      this.group.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
  }
}

let sparkTex = null;
function sparkTexture() {
  if (sparkTex) return sparkTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,150,235,0.8)');
  grad.addColorStop(1, 'rgba(255,30,210,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  sparkTex = new THREE.CanvasTexture(c);
  return sparkTex;
}

/**
 * A band along a closed ring: bright in the middle (on the property line),
 * fading to nothing on both sides, so it reads as a soft glow.
 */
function glowBand(ring, w, y) {
  const n = ring.length;
  const pos = [];
  const col = [];
  const idx = [];
  const glow = new THREE.Color(0xff1fcf);
  const core = new THREE.Color(0xffd6f6);
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const a = ring[(i + n - 1) % n];
    const b = ring[(i + 1) % n];
    let n1x = -(p.y - a.y); let n1y = p.x - a.x;
    let n2x = -(b.y - p.y); let n2y = b.x - p.x;
    const l1 = Math.hypot(n1x, n1y) || 1; const l2 = Math.hypot(n2x, n2y) || 1;
    n1x /= l1; n1y /= l1; n2x /= l2; n2y /= l2;
    let mx = n1x + n2x; let my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
    const k = Math.min(3, 1 / Math.max(0.33, mx * n1x + my * n1y));
    // five rows across the band: edge, soft, core, soft, edge
    const rows = [[-1, glow, 0], [-0.18, glow, 0.55], [0, core, 1], [0.18, glow, 0.55], [1, glow, 0]];
    for (const [t, c, alpha] of rows) {
      pos.push(p.x + mx * w * t * k, y, p.y + my * w * t * k);
      col.push(c.r, c.g, c.b, alpha);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = i * 5;
    const b = ((i + 1) % n) * 5;
    for (let r = 0; r < 4; r++) idx.push(a + r, b + r, b + r + 1, a + r, b + r + 1, a + r + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

export function pointIn(x, y, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]; const yi = pts[i * 2 + 1];
    const xj = pts[j * 2]; const yj = pts[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
