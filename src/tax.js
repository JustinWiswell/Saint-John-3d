// Tax revenue per m²: how much property tax each lot pays a year for every square metre of land,
// split between the City of Saint John and the Province of New Brunswick. Drawn as a 3D bar chart:
// one bar in the middle of each lot, its height the revenue per m² (square-root scale, so Uptown's
// towers fit on screen), city part gold at the bottom, province part red on top.
//
// The yearly tax is the real tax levy on each account (Service New Brunswick). The data has no
// tax class, so scripts/tax-split.mjs works out each account's provincial share at build time from
// the official rates (see that file); accounts it can't work out are left out of the split.
import * as THREE from 'three';
import { onLot, lotShape, pointIn } from './parcels.js';

// Bar height: square-root scale, so $1/m² = 10 m, $4 = 20 m, $25 = 50 m, $100 = 100 m, $855 = 292 m.
// (Linear made Uptown's biggest tower a 2.5 km spike and the houses flat.) Within a bar the gold and
// red parts are split by their share of the tax, so their sizes compare honestly.
export const BAR_SCALE = 10;
export const barHeight = (perM2) => BAR_SCALE * Math.sqrt(perM2);
const CITY_COLOUR = new THREE.Color(0xf2b52c); // gold: clear of magenta selection, orange vacant, blue water
const PROV_COLOUR = new THREE.Color(0xd8281c); // red
const UNKNOWN_COLOUR = new THREE.Color(0x9a958c); // grey: split not known
const UNIT_CLUSTER = 60; // decimetres: condo units this close together are one building

/** Area of a lot ring stored as flat decimetre x, y pairs, in m². */
export function ringArea(p) {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return Math.abs(a) / 200;
}

/**
 * Group the property records into places that pay tax on one piece of land:
 * - an account's lot (an account can have several lot pieces: their areas add up, its tax counts once)
 * - condo units are pooled into the lot they stand in (the shared land of the building); units
 *   with no lot under them are pooled by building, using the building's footprint as their land.
 * buildingUnder(x, z) -> { ring: [[x, z]...] } | null (world metres).
 * split: PAN -> provincial fraction (0..1), or undefined when not known.
 * Returns [{ pans, area, tax, city, prov, shapes: [[Vector2...]], ... }].
 */
export function taxPlaces(parcels, units, split, buildingUnder = () => null) {
  const byPan = new Map();
  const lots = [];
  for (const p of parcels) {
    let g = byPan.get(p.n);
    if (!g) {
      g = { pans: [p.n], area: 0, tax: p.x || 0, known: split(p.n) != null, prov: (p.x || 0) * (split(p.n) ?? 0), shapes: [], units: 0 };
      byPan.set(p.n, g);
    }
    g.area += ringArea(p.p);
    g.shapes.push(lotShape(p));
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let k = 0; k < p.p.length; k += 2) {
      minX = Math.min(minX, p.p[k]); maxX = Math.max(maxX, p.p[k]);
      minY = Math.min(minY, p.p[k + 1]); maxY = Math.max(maxY, p.p[k + 1]);
    }
    lots.push({ p, g, bb: [minX, maxX, minY, maxY], a: ringArea(p.p) });
  }
  // condo units: into the smallest lot that holds them
  const CELL = 500;
  const grid = new Map();
  for (const l of lots) {
    for (let gx = Math.floor(l.bb[0] / CELL); gx <= Math.floor(l.bb[1] / CELL); gx++) {
      for (let gy = Math.floor(l.bb[2] / CELL); gy <= Math.floor(l.bb[3] / CELL); gy++) {
        const k = `${gx},${gy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(l);
      }
    }
  }
  const loose = [];
  const addUnit = (g, u) => {
    g.pans.push(u.n);
    g.tax += u.x || 0;
    g.prov += (u.x || 0) * (split(u.n) ?? 0);
    if (split(u.n) == null && u.x) g.known = false;
    g.units++;
  };
  for (const u of units) {
    let best = null;
    for (const l of grid.get(`${Math.floor(u.c[0] / CELL)},${Math.floor(u.c[1] / CELL)}`) || []) {
      const [x0, x1, y0, y1] = l.bb;
      if (u.c[0] < x0 || u.c[0] > x1 || u.c[1] < y0 || u.c[1] > y1) continue;
      if (pointIn(u.c[0], u.c[1], l.p.p) && (!best || l.a < best.a)) best = l;
    }
    if (best) addUnit(best.g, u); else loose.push(u);
  }
  // units with no lot under them: one place per building (cluster of units close together)
  const clusters = [];
  for (const u of loose) {
    let c = clusters.find((k) => Math.hypot(k.c[0] - u.c[0], k.c[1] - u.c[1]) < UNIT_CLUSTER);
    if (!c) { c = { c: u.c, list: [] }; clusters.push(c); }
    c.list.push(u);
  }
  const places = [...byPan.values()];
  for (const c of clusters) {
    const b = buildingUnder(c.c[0] / 10, -c.c[1] / 10);
    if (!b) continue; // no land we know of: left out
    const flat = b.ring.flatMap(([x, z]) => [x * 10, -z * 10]);
    const g = { pans: [], area: ringArea(flat), tax: 0, known: true, prov: 0, shapes: [b.ring.map(([x, z]) => new THREE.Vector2(x, z))], units: 0, building: true };
    for (const u of c.list) addUnit(g, u);
    places.push(g);
  }
  for (const g of places) {
    g.city = g.tax - g.prov;
    g.perM2 = g.area > 0 ? g.tax / g.area : 0;
  }
  // only places that really pay tax, on land with a real size
  return places.filter((g) => g.tax > 0 && g.area >= 20);
}

export class TaxLayer {
  constructor(scene, parcels, world) {
    this.id = 'tax';
    this.icon = '📊';
    this.label = 'Tax revenue per m²';
    this.swatch = '#d8281c';
    this.swatchStyle = 'background:linear-gradient(0deg,#f2b52c 0 55%,#d8281c 55%);border:2px solid #fff';
    this.scene = scene;
    this.parcels = parcels;
    this.world = world;
    this.data = null;
    this.failed = false;
    this.places = null;
    this.mesh = null;
    this.byPan = new Map();
  }

  async load(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.data = await res.json();
    } catch (err) {
      console.warn('No tax split data', err);
      this.failed = true;
    }
  }

  /** Provincial share of an account's tax (0..1), or undefined if not known. */
  provShare(pan) { return this.data?.pans?.[pan]; }

  find() {
    if (!this.places && this.parcels.loaded && (this.data || this.failed)) {
      const d = this.parcels.data;
      this.places = taxPlaces(d.parcels, d.units, (n) => this.provShare(n), (x, z) => this.world?.buildingUnder(x, z));
      for (const g of this.places) for (const n of g.pans) this.byPan.set(n, g);
    }
    return this.places;
  }

  /** The place (lot + any condo units) an account pays tax on, for the property card. */
  placeOf(pan) { this.find(); return this.byPan.get(pan) || null; }

  note() {
    const places = this.find();
    if (!places) return 'Loading tax data…';
    const tot = places.reduce((t, g) => t + g.tax, 0);
    const prov = places.reduce((t, g) => t + (g.known ? g.prov : 0), 0);
    const known = places.reduce((t, g) => t + (g.known ? g.tax : 0), 0);
    const m = (v) => `$${(v / 1e6).toFixed(1)}M`;
    if (!known) return `${m(tot)} a year · city/province split not available`;
    return `${m(known - prov)} city · ${m(prov)} province a year · bar height = $ per m² of land`;
  }

  build() {
    const places = this.find();
    if (!places || this.mesh) return;
    // one bar per place, standing in the middle of its lot: a gold block (city) with a red block
    // (province) on top, or one grey block when the split isn't known
    const segs = [];
    for (const g of places) {
      const at = middleOf(g.shapes);
      if (!at) continue;
      const h = barHeight(g.perM2);
      const w = Math.min(9, Math.max(3, Math.sqrt(g.area) * 0.18));
      const y0 = onLot(at[0], at[1]) - 0.3;
      if (!g.known) { segs.push([at, w, y0, h, UNKNOWN_COLOUR]); continue; }
      const hc = h * (g.city / g.tax);
      if (hc > 0.01) segs.push([at, w, y0, hc, CITY_COLOUR]);
      if (h - hc > 0.01) segs.push([at, w, y0 + hc, h - hc, PROV_COLOUR]);
    }
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 });
    this.mesh = new THREE.InstancedMesh(box, mat, segs.length);
    const m = new THREE.Matrix4();
    segs.forEach(([[x, z], w, y, h, colour], i) => {
      m.makeScale(w, h, w).setPosition(x, y, z);
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, colour);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    this.mesh.visible = false;
    this.scene.add(this.mesh);
    this.count = segs.length;
  }

  setVisible(on) {
    if (on) this.build();
    if (this.mesh) this.mesh.visible = on;
  }

  get visible() { return !!this.mesh?.visible; }
}

/** A point well inside the lot (the middle of its biggest triangle), as [x, z]. */
function middleOf(shapes) {
  let best = null; let bestA = -1;
  for (const s of shapes) {
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(s, []); } catch { continue; }
    for (const [a, b, c] of tris) {
      const A = Math.abs((s[b].x - s[a].x) * (s[c].y - s[a].y) - (s[c].x - s[a].x) * (s[b].y - s[a].y));
      if (A > bestA) { bestA = A; best = [(s[a].x + s[b].x + s[c].x) / 3, (s[a].y + s[b].y + s[c].y) / 3]; }
    }
  }
  return best;
}
