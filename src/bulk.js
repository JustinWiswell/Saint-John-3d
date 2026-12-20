// Bulk transactions: groups of properties that sold on the same day for the same price
// (one deal recorded against each property account). Found at build time by
// scripts/bulk-sales.mjs from the Service New Brunswick sales history; drawn here with
// each deal in its own colour.
import { fetchOnce } from './prefetch.js';
import * as THREE from 'three';
import { onGround } from './ground.js';
import { lotShape, lotFill, onLot, pointIn } from './parcels.js';

// Hues kept clear of the selection magenta (~315), water blue (~190-250) and vacant orange (~28).
const HUE_BANDS = [[0, 12], [44, 175], [255, 282], [338, 360]];
const HUE_SPAN = HUE_BANDS.reduce((t, [a, b]) => t + b - a, 0);

/** A colour for deal i: spread around the allowed hues by the golden ratio so neighbours differ. */
export function dealColour(i) {
  let u = ((i * 0.6180339887) % 1) * HUE_SPAN;
  let hue = 0;
  for (const [a, b] of HUE_BANDS) {
    if (u <= b - a) { hue = a + u; break; }
    u -= b - a;
  }
  const light = [0.52, 0.62, 0.44][i % 3];
  return new THREE.Color().setHSL(hue / 360, 0.85, light);
}

const UNIT_HALF = 3; // metres: condo units have no outline, so they get a small square

export class BulkLayer {
  constructor(scene, parcels, world = null) {
    this.world = world; // to colour the roofs of buildings standing on a deal's lots
    this.id = 'bulk';
    this.icon = '🟩';
    this.label = 'Bulk transactions';
    this.swatch = '#3ad16b';
    // several colours: each deal has its own
    this.swatchStyle = 'background:linear-gradient(135deg,#3ad16b 0 34%,#e8d21d 34% 67%,#8a5cff 67%);border:2px solid #fff';
    this.scene = scene;
    this.parcels = parcels;
    this.data = null;
    this.failed = false;
    this.group = null;
    this.mark = null;
    this.byPan = new Map(); // PAN -> [deal index], newest first
  }

  async load(url) {
    try {
      const res = await fetchOnce(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.data = await res.json();
      this.data.deals.forEach((d, i) => {
        for (const n of d.n) {
          if (!this.byPan.has(n)) this.byPan.set(n, []);
          this.byPan.get(n).push(i);
        }
      });
    } catch (err) {
      console.warn('No bulk sales data', err);
      this.failed = true;
    }
  }

  /** Deals a property account was part of, newest first. */
  dealsFor(pan) {
    return (this.byPan.get(pan) || []).map((i) => ({ ...this.data.deals[i], i, colour: '#' + dealColour(i).getHexString() }));
  }

  note() {
    if (this.failed) return 'Sales data not available';
    if (!this.data || !this.parcels.loaded) return 'Loading sales data…';
    const s = this.data.stats || {};
    return `${this.data.deals.length.toLocaleString('en-CA')} deals, ${(s.lotsOnMap ?? 0).toLocaleString('en-CA')} properties · same day, same price`;
  }

  /** The map shapes for one property account: its lot outlines, or a small square for a condo unit. */
  shapesFor(pan) {
    if (!this.shapes) {
      this.shapes = new Map();
      for (const p of this.parcels.data.parcels) {
        if (!this.byPan.has(p.n)) continue;
        if (!this.shapes.has(p.n)) this.shapes.set(p.n, []);
        this.shapes.get(p.n).push(lotShape(p));
      }
      for (const u of this.parcels.data.units) {
        if (!this.byPan.has(u.n) || this.shapes.has(u.n)) continue;
        const x = u.c[0] / 10; const z = -u.c[1] / 10; const h = UNIT_HALF;
        this.shapes.set(u.n, [[new THREE.Vector2(x - h, z - h), new THREE.Vector2(x + h, z - h), new THREE.Vector2(x + h, z + h), new THREE.Vector2(x - h, z + h)]]);
      }
    }
    return this.shapes.get(pan) || [];
  }

  /** Where a property is (centre of its first lot), for flying to it from the card. */
  placeOf(pan) {
    const s = this.shapesFor(pan)[0];
    if (!s) return null;
    // a point inside the lot: centre of its largest fill triangle
    let best = null; let bestA = -1;
    try {
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(s, [])) {
        const A = Math.abs((s[b].x - s[a].x) * (s[c].y - s[a].y) - (s[c].x - s[a].x) * (s[b].y - s[a].y));
        if (A > bestA) { bestA = A; best = [(s[a].x + s[b].x + s[c].x) / 3, (s[a].y + s[b].y + s[c].y) / 3]; }
      }
    } catch { /* fall back to the average below */ }
    if (best) return best;
    return [s.reduce((t, v) => t + v.x, 0) / s.length, s.reduce((t, v) => t + v.y, 0) / s.length];
  }

  /** Fill + outline triangles/lines for some shapes, with one colour per vertex. */
  static mesh(items, lift, fillOpacity, lineColour = null) {
    const fill = []; const fillC = []; const line = []; const lineC = [];
    for (const { shape, colour } of items) {
      const before = fill.length;
      lotFill(shape, fill, lift);
      for (let k = before; k < fill.length; k += 3) fillC.push(colour.r, colour.g, colour.b);
      const lc = lineColour || colour;
      const n = shape.length;
      for (let i = 0; i < n; i++) {
        const a = shape[i]; const b = shape[(i + 1) % n];
        const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 12));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps; const t1 = (s + 1) / steps;
          const x0 = a.x + (b.x - a.x) * t0; const z0 = a.y + (b.y - a.y) * t0;
          const x1 = a.x + (b.x - a.x) * t1; const z1 = a.y + (b.y - a.y) * t1;
          line.push(x0, onLot(x0, z0) + lift + 0.15, z0, x1, onLot(x1, z1) + lift + 0.15, z1);
          lineC.push(lc.r, lc.g, lc.b, lc.r, lc.g, lc.b);
        }
      }
    }
    const group = new THREE.Group();
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fill, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(fillC, 3));
    group.add(new THREE.Mesh(fg, onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
      vertexColors: true, transparent: true, opacity: fillOpacity, side: THREE.DoubleSide, depthWrite: false,
    }))));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lineC, 3));
    group.add(new THREE.LineSegments(lg, onGround(new THREE.LineBasicMaterial({ toneMapped: false, vertexColors: true }))));
    return group;
  }

  build() {
    if (this.group || !this.data || !this.parcels.loaded) return;
    const items = [];
    for (const pan of this.byPan.keys()) {
      const colour = dealColour(this.byPan.get(pan)[0]); // a property in several deals shows its newest
      for (const shape of this.shapesFor(pan)) items.push({ shape, colour });
    }
    this.group = BulkLayer.mesh(items, -0.04, 0.45);
    const roofs = this.roofs(items);
    if (roofs) this.group.add(roofs);
    this.group.visible = false;
    this.scene.add(this.group);
  }

  /**
   * Coloured lids on the buildings that stand on the lots (a lot's fill is mostly hidden under
   * its building when seen from further away). A building is on a lot if its middle is inside it.
   */
  roofs(items) {
    const grid = this.world?.bldGrid; const g = this.world?.gridSize;
    if (!grid) return null;
    const pos = []; const col = []; const done = new Set();
    for (const { shape, colour } of items) {
      let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
      const flat = [];
      for (const v of shape) { flat.push(v.x, v.y); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minZ = Math.min(minZ, v.y); maxZ = Math.max(maxZ, v.y); }
      for (let gx = Math.floor(minX / g); gx <= Math.floor(maxX / g); gx++) {
        for (let gz = Math.floor(minZ / g); gz <= Math.floor(maxZ / g); gz++) {
          for (const b of grid.get(`${gx},${gz}`) || []) {
            if (done.has(b)) continue;
            const n = b.pts.length / 2;
            let cx = 0; let cz = 0;
            for (let i = 0; i < n; i++) { cx += b.pts[i * 2]; cz += b.pts[i * 2 + 1]; }
            cx /= n; cz /= n;
            if (!pointIn(cx, cz, flat)) continue;
            done.add(b);
            const ring = [];
            for (let i = 0; i < n; i++) ring.push(new THREE.Vector2(b.pts[i * 2], b.pts[i * 2 + 1]));
            let tris;
            try { tris = THREE.ShapeUtils.triangulateShape(ring, []); } catch { continue; }
            const y = b.top + 0.35;
            for (const t of tris) for (const k of t) { pos.push(ring[k].x, y, ring[k].y); col.push(colour.r, colour.g, colour.b); }
          }
        }
      }
    }
    if (!pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
  }

  setVisible(on) {
    if (on) this.build();
    if (this.group) this.group.visible = on;
  }

  /** Outline every property in one deal in white (the tapped lot's deal), or clear it (null). */
  showDeal(i) {
    if (this.mark) {
      this.scene.remove(this.mark);
      this.mark.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      this.mark = null;
    }
    if (i == null || !this.data) return;
    const colour = dealColour(i);
    const items = [];
    for (const pan of this.data.deals[i].n) for (const shape of this.shapesFor(pan)) items.push({ shape, colour });
    if (!items.length) return;
    this.mark = BulkLayer.mesh(items, 0.02, 0.55, new THREE.Color(0xffffff));
    this.scene.add(this.mark);
  }
}
