// Property lines on the ground, and lookup of the property under a tap.
import { loadParcels } from './parcel-loader.js';
import { compactShapes } from './packed.js';
import * as THREE from 'three';
import { gpuOnly } from './gpu-only.js';
import { ground, onGround } from './ground.js';

const LINE_STEP = 20; // metres: lot lines are split this finely so they follow the hills (the ground's own grid step)
export const onLot = (x, z) => ground.heightAt(x, z) + 0.3;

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
    const {data:raw,...report}=await loadParcels(url);
    this.downloadReport=report;
    const data=compactShapes(raw,['parcels']);
    this.data = data;
    // straight into a typed array of exactly the right size (counted first): growing one, or a
    // plain array, held two or three copies at once, enough to tip an iPhone over
    const stepsOf = (ax, az, bx, bz) => (ground.ready ? Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / LINE_STEP)) : 1);
    let total = 0;
    for (const p of data.parcels) {
      const pts = p.p; const n = pts.length / 2;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        total += stepsOf(pts[k * 2] / 10, -pts[k * 2 + 1] / 10, pts[j * 2] / 10, -pts[j * 2 + 1] / 10);
      }
    }
    let pos = new Float32Array(total * 6);
    let n6 = 0;
    data.parcels.forEach((p, i) => {
      const pts = p.p;
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      const n = pts.length / 2;
      for (let k = 0; k < n; k++) {
        const x = pts[k * 2]; const y = pts[k * 2 + 1];
        const j = (k + 1) % n;
        const ax = x / 10; const az = -y / 10;
        const bx = pts[j * 2] / 10; const bz = -pts[j * 2 + 1] / 10;
        const steps = stepsOf(ax, az, bx, bz);
        let px = ax; let pz = az; let py = onLot(ax, az);
        for (let s = 1; s <= steps; s++) {
          const qx = ax + ((bx - ax) * s) / steps; const qz = az + ((bz - az) * s) / steps;
          const qy = onLot(qx, qz);
          pos[n6++] = px; pos[n6++] = py; pos[n6++] = pz; pos[n6++] = qx; pos[n6++] = qy; pos[n6++] = qz;
          px = qx; pz = qz; py = qy;
        }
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
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pos = null;
    this.lines = new THREE.LineSegments(gpuOnly(geo), onGround(new THREE.LineBasicMaterial({ color: 0xfff3c4 })));
    this.lines.visible = this.visible;
    this.scene.add(this.lines);

    this.highlight = new THREE.Group();
    this.raised = [];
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
  pick(x, z) {
    const px = x * 10;
    const py = -z * 10;
    const list = this.grid.get(`${Math.floor(px / CELL)},${Math.floor(py / CELL)}`) || [];
    let best = null;
    for (const i of list) {
      const p = this.data.parcels[i];
      const [minX, maxX, minY, maxY] = p.bb;
      if (px < minX || px > maxX || py < minY || py > maxY) continue;
      if (!pointIn(px, py, p.p)) continue;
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
    const shape = lotShape(p);
    const pos = [];
    lotFill(shape, pos);
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.highlight.add(new THREE.Mesh(fill, onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
      color: 0xff2bd6, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
    }))));
    this.lot = new Sparkle(this.highlight, shape, onLot);
    this.shape = shape;
    this.highlight.visible = true;
  }

  /**
   * Trace a building's roof outline: a slim white line, so it can't be mistaken for the magenta
   * property line (a building can span many lots). The property line itself rises to the roof, round
   * the part of the building that stands on this lot. lot: the ring is the lot itself, raised by the
   * tax layer, and keeps the lot's look.
   */
  showBuilding(ring, top, lot = false, peak = top) {
    if (this.building) { this.building.dispose(); this.building = null; }
    if (!ring || ring.length < 3) return;
    const shape = ring.map(([x, z]) => new THREE.Vector2(x, z));
    this.building = lot ? new Sparkle(this.highlight, shape, top) : new RoofLine(this.highlight, shape, top);
    this.highlight.visible = true;
    if (!lot && this.shape) this.raise(ring, peak ?? top, this.building);
  }

  /** Carry the property line up the building to its roof. */
  async raise(ring, top, building) {
    let cut;
    try { cut = (await import('./lot-on-roof.js')).lotOnRoof(this.shape.map((p) => [p.x, p.y]), ring); } catch { return; } // the line on the ground is still there
    if (this.building !== building || !cut.pieces.length) return; // another tap came first
    const walls = []; const roof = []; let own = false;
    const blockTop = top;
    for (const piece of cut.pieces) {
      const shape = piece.map(([x, z]) => new THREE.Vector2(x, z));
      // the detailed King Street has a building, with a roof of its own, on each lot
      const mid = shape.reduce((s, p) => s.addScaledVector(p, 1 / shape.length), new THREE.Vector2());
      const step = Math.ceil(shape.length / 6); // a few spots are plenty, however wavy the outline
      const spots = [mid, ...shape.filter((p, i) => i % step === 0).flatMap((p, i, all) => [p.clone().lerp(mid, 0.5), p.clone().lerp(all[(i + 1) % all.length], 0.5).lerp(mid, 0.08)])];
      const found = spots.map((p) => this.roofAt?.(p.x, p.y)).filter(Boolean); const street = found.filter((h) => h.own);
      const roofs = (street.length ? street : found).map((h) => h.y).sort((a, b) => a - b);
      if (street.length) own = true;
      // as high as the roof is drawn: the usual height of a flat one, the ridge of a pitched one
      top = !roofs.length ? blockTop : street.length ? roofs[roofs.length >> 1] + 0.3 : Math.min(blockTop + 0.5, roofs[roofs.length - 1] + 0.15);
      shape.forEach((a, i) => {
        const b = shape[(i + 1) % shape.length]; const ya = onLot(a.x, a.y); const yb = onLot(b.x, b.y);
        walls.push(a.x, ya, a.y, b.x, yb, b.y, b.x, top, b.y, a.x, ya, a.y, b.x, top, b.y, a.x, top, a.y);
      });
      for (const t of THREE.ShapeUtils.triangulateShape(shape, [])) for (const i of t) roof.push(shape[i].x, top + 0.1, shape[i].y);
      this.raised.push(new Sparkle(this.highlight, shape, top));
    }
    // one outline is enough where the lot holds the whole building
    if (cut.whole || own) { building.dispose(); this.building = null; }
    for (const [pos, opacity] of [[walls, 0.16], [roof, 0.3]]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.highlight.add(new THREE.Mesh(g, onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
        color: 0xff2bd6, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
      }))));
    }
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
    for (const r of this.raised) r.update(dt, w, pulse);
  }

  clearHighlight() {
    if (!this.highlight) return;
    this.highlight.visible = false;
    for (const o of this.highlight.children) {
      o.geometry?.dispose();
      o.material?.dispose();
    }
    this.highlight.clear();
    this.lot = this.shape = null;
    this.raised = [];
    this.building = null;
  }
}

/** A lot's outline as world x/z points. */
export function lotShape(p) {
  const shape = [];
  for (let k = 0; k < p.p.length; k += 2) shape.push(new THREE.Vector2(p.p[k] / 10, -p.p[k + 1] / 10));
  return shape;
}

/**
 * Fill a lot with triangles lying on the ground, pushed onto pos (x, y, z per vertex).
 * Long sides are split into small triangles so the fill follows the hills.
 */
export function lotFill(shape, pos, lift = -0.1) {
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(shape, []); } catch { return; }
  const put = (x, z) => pos.push(x, onLot(x, z) + lift, z);
  const split = (ax, az, bx, bz, cx, cz) => {
    const ab = Math.hypot(bx - ax, bz - az); const bc = Math.hypot(cx - bx, cz - bz); const ca = Math.hypot(ax - cx, az - cz);
    const m = Math.max(ab, bc, ca);
    if (m <= LINE_STEP || !ground.ready) { put(ax, az); put(bx, bz); put(cx, cz); return; }
    if (m === ab) { const mx = (ax + bx) / 2; const mz = (az + bz) / 2; split(ax, az, mx, mz, cx, cz); split(mx, mz, bx, bz, cx, cz); }
    else if (m === bc) { const mx = (bx + cx) / 2; const mz = (bz + cz) / 2; split(ax, az, bx, bz, mx, mz); split(ax, az, mx, mz, cx, cz); }
    else { const mx = (cx + ax) / 2; const mz = (cz + az) / 2; split(ax, az, bx, bz, mx, mz); split(mx, mz, bx, bz, cx, cz); }
  };
  for (const [i, j, k] of tris) split(shape[i].x, shape[i].y, shape[j].x, shape[j].y, shape[k].x, shape[k].y);
}

/**
 * A glowing magenta outline with sparkles that rise from it and fade, drifting along it.
 * Used for the selected lot (on the ground, or raised by the tax layer) and followed vehicles.
 * y: a height, or a function (x, z) -> height for an outline lying on the ground.
 */
export class Sparkle {
  constructor(group, shape, y) {
    this.group = group;
    if (typeof y === 'function') {
      // split long sides so the outline follows the hills
      const dense = [];
      for (let i = 0; i < shape.length; i++) {
        const a = shape[i];
        const b = shape[(i + 1) % shape.length];
        const n = ground.ready ? Math.max(1, Math.ceil(a.distanceTo(b) / LINE_STEP)) : 1;
        for (let k = 0; k < n; k++) dense.push(new THREE.Vector2(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
      }
      shape = dense;
      this.ys = shape.map((p) => y(p.x, p.y));
      this.y = 0;
    } else {
      this.ys = null;
      this.y = y;
    }
    this.shape = shape;
    this.glowWidth = 0; // rebuilt for the current zoom in update()
    this.glow = new THREE.Mesh(new THREE.BufferGeometry(), onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })));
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
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ toneMapped: false,
      map: sparkTexture(), size: 2, sizeAttenuation: true, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.frustumCulled = false;
    group.add(this.points);
  }

  update(dt, w, pulse) {
    if (Math.abs(w - this.glowWidth) > this.glowWidth * 0.15) {
      this.glow.geometry.dispose();
      this.glow.geometry = glowBand(this.shape, w, this.ys || this.y + 0.12);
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
      const base = this.ys ? this.ys[lo] + (this.ys[(lo + 1) % shape.length] - this.ys[lo]) * t : this.y;
      pos[i * 3 + 1] = base + 0.2 + p.life * rise;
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

/** The selected building's outline at roof height: one slim white line, no glow or sparkles. */
class RoofLine {
  constructor(group, shape, y) {
    Object.assign(this, { group, shape, y, width: 0 });
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
      vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide,
    })));
    group.add(this.line);
  }
  update(dt, w) {
    if (Math.abs(w - this.width) <= this.width * 0.15) return;
    this.line.geometry.dispose();
    this.line.geometry = glowBand(this.shape, w * 0.3, this.y + 0.12, WHITE, WHITE);
    this.width = w;
  }
  dispose() { this.group.remove(this.line); this.line.geometry.dispose(); this.line.material.dispose(); }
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
const MAGENTA = new THREE.Color(0xff1fcf), PINK = new THREE.Color(0xffd6f6), WHITE = new THREE.Color(0xffffff);
function glowBand(ring, w, yv, glow = MAGENTA, core = PINK) {
  const n = ring.length;
  const pos = [];
  const col = [];
  const idx = [];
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
      const x = p.x + mx * w * t * k;
      const z = p.y + my * w * t * k;
      // on the ground: each vertex on the ground under it, so a wide glow doesn't cut into a slope
      pos.push(x, Array.isArray(yv) ? ground.heightAt(x, z) + 0.4 : yv, z);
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
