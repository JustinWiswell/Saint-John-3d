// Tax revenue per m²: how much property tax each lot pays a year for every square metre of land.
// Drawn as a heat-map 3D bar chart in the shape of each lot: the lot's outline raised to the
// revenue per m² on a true linear scale, shaded pale to deep red by it. The property card shows
// how each lot's tax splits between the City of Saint John and the Province of New Brunswick.
//
// The yearly tax is the real tax levy on each account (Service New Brunswick). The data has no
// tax class, so scripts/tax-split.mjs works out each account's provincial share at build time from
// the official rates (see that file); accounts it can't work out are left out of the split.
import { fetchOnce } from './prefetch.js';
import * as THREE from 'three';
import { PC } from './pc-look.js';
import { onLot, lotShape, pointIn } from './parcels.js';

const UNIT_CLUSTER = 60; // decimetres: condo units this close together are one building
const HARBOUR_SIZE = 5e6; // m²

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
  // only places that really pay tax, on land with a real size. Port and harbour accounts whose
  // parcel is the whole harbour (7 km² of water) are left out: their tax isn't per m² of that.
  return places.filter((g) => g.tax > 0 && g.area >= 20 && g.area < HARBOUR_SIZE);
}

export class TaxLayer {
  constructor(scene, parcels, world) {
    this.id = 'tax';
    this.icon = '📊';
    this.label = 'Tax revenue per m²';
    this.swatch = '#c8202a';
    this.swatchStyle = 'background:linear-gradient(0deg,#f2d8cc,#e0786a 40%,#c8202a 70%,#7d0a12);border:2px solid #fff';
    this.scene = scene;
    this.parcels = parcels;
    this.world = world;
    this.data = null;
    this.failed = false;
    this.places = null;
    this.heat = null;
    this.on = false;
    this.byPan = new Map();
  }

  async load(url) {
    try {
      const res = await fetchOnce(url);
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
    // (the buildings, for each lot's floor area, may still be filling in just after startup)
    if (!this.places && this.parcels.loaded && (this.data || this.failed) && !this.world?.buildingsLoading) {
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
    return `${m(known - prov)} city · ${m(prov)} province a year · height = $ per m² of land`;
  }

  /** Lot shapes raised to their tax per m², shaded pale to deep red by it. */
  build() {
    const places = this.find();
    if (!places || this.heat) return;
    // Each lot's own outline raised to its height, like a heat-map 3D bar chart in the shape of the
    // lot. Flat tops; the walls are shaded by which way they face (baked into the colours, so the
    // mesh needs no normals and stays light).
    const pos = []; const col = [];
    const owner = []; // place index for every triangle, for taps
    this.inside = []; // a point inside each place's lot, for taps
    this.tops = []; // each place's raised outlines: [{ ring: [[x, z]...], top }], for the selection sparkle
    const LIGHT = new THREE.Vector2(0.6, 0.8);
    const put = (x, y, z, c, k) => { pos.push(x, y, z); col.push(c.r * k * 255, c.g * k * 255, c.b * k * 255); };
    const wall = (a, b, ya0, yb0, y1, c) => {
      const nx = b.y - a.y; const nz = a.x - b.x; const len = Math.hypot(nx, nz) || 1;
      const k = 0.6 + 0.35 * Math.abs((nx * LIGHT.x + nz * LIGHT.y) / len);
      put(a.x, ya0, a.y, c, k); put(b.x, yb0, b.y, c, k); put(b.x, y1, b.y, c, k);
      put(a.x, ya0, a.y, c, k); put(b.x, y1, b.y, c, k); put(a.x, y1, a.y, c, k);
    };
    places.forEach((g, gi) => {
      g.index = gi;
      this.tops[gi] = [];
      const h = g.perM2 * HEAT_METRES_PER_DOLLAR;
      const hot = heatColour(g.perM2);
      let bestA = -1;
      for (const s of g.shapes) {
        let tris;
        try { tris = THREE.ShapeUtils.triangulateShape(s, []); } catch { continue; }
        const n = s.length; // after triangulating: it drops a repeated closing point in place
        if (n < 3) continue;
        const gy = s.map((v) => onLot(v.x, v.y) - 0.3);
        const ref = Math.max(...gy) + 0.3; // flat levels measured from the lot's highest corner
        this.tops[gi].push({ ring: s.map((v) => [v.x, v.y]), top: ref + h });
        for (let i = 0; i < n; i++) wall(s[i], s[(i + 1) % n], gy[i], gy[(i + 1) % n], ref + h, hot);
        for (const [a, b, c] of tris) {
          for (const k of [a, c, b]) put(s[k].x, ref + h, s[k].y, hot, 1);
          const A = Math.abs((s[b].x - s[a].x) * (s[c].y - s[a].y) - (s[c].x - s[a].x) * (s[b].y - s[a].y));
          if (A > bestA) { bestA = A; this.inside[gi] = [(s[a].x + s[b].x + s[c].x) / 3, (s[a].y + s[b].y + s[c].y) / 3]; }
        }
        while (owner.length < pos.length / 9) owner.push(gi);
      }
    });
    this.owner = Int32Array.from(owner);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Uint8BufferAttribute(Uint8Array.from(col, (v) => Math.min(255, Math.round(v))), 3, true));
    this.heat = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true, side: THREE.DoubleSide }));
    this.heat.visible = false;
    this.scene.add(this.heat);
    this.count = pos.length / 9; // triangles
  }

  setVisible(on) {
    this.on = on;
    if (on) this.build();
    if (this.heat) this.heat.visible = on;
    // the raised lots would clip through the buildings: hide them while the layer is on
    this.world?.setBuildingsHidden?.(on && !!this.heat);
  }

  get visible() { return !!this.heat?.visible; }

  /** The raised outline (biggest piece) of an account's lot, as { ring, top }, while the layer is on. */
  barOf(pan) {
    if (!this.visible) return null;
    const g = this.byPan.get(pan);
    const tops = g && this.tops?.[g.index];
    if (!tops?.length) return null;
    return tops.reduce((a, b) => (b.ring.length > a.ring.length ? b : a));
  }

  /**
   * The lot a tapped ray hits first (its side or top), as { x, z, distance } with (x, z) a point
   * inside the lot, or null.
   */
  pick(raycaster) {
    if (!this.visible) return null;
    const hit = raycaster.intersectObject(this.heat, false)[0];
    if (!hit) return null;
    const at = this.inside[this.owner[hit.faceIndex]];
    return at ? { x: at[0], z: at[1], distance: hit.distance } : null;
  }
}

// True linear height (no squashing), 1 m for every $1 of tax per m² of land a
// year, coloured pale blush (low) -> red -> deep red (high) by that height, like a heat-map bar chart.
export const HEAT_METRES_PER_DOLLAR = 1;
const HEAT_FULL = 150; // $/m² at which the colour reaches the deepest red
// PeopleCity look: the standard's one-hue scale, pale red > red > deep red (second stop halfway)
const HEAT_STOPS = PC.on
  ? [new THREE.Color(0xfce3df), new THREE.Color(0xfce3df).lerp(new THREE.Color(0xd63f28), 0.5), new THREE.Color(0xd63f28), new THREE.Color(0x8a2414)]
  : [new THREE.Color(0xf2d8cc), new THREE.Color(0xe0786a), new THREE.Color(0xc8202a), new THREE.Color(0x7d0a12)];
export function heatColour(perM2, out = new THREE.Color()) {
  const x = Math.min(0.9999, Math.sqrt(Math.max(0, perM2) / HEAT_FULL)) * (HEAT_STOPS.length - 1);
  const i = Math.floor(x);
  return out.copy(HEAT_STOPS[i]).lerp(HEAT_STOPS[i + 1], x - i);
}
