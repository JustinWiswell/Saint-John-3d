// Tax revenue per m²: how much property tax each lot pays a year for every square metre of land,
// split between the City of Saint John and the Province of New Brunswick. Drawn as a soft column
// of rising particles over each lot, like a jet engine flame: the flame's height is the revenue
// per m² (city part gold at the bottom, province part red on top).
//
// The yearly tax is the real tax levy on each account (Service New Brunswick). The data has no
// tax class, so scripts/tax-split.mjs works out each account's provincial share at build time from
// the official rates (see that file); accounts it can't work out are left out of the split.
import * as THREE from 'three';
import { onLot, lotShape, pointIn } from './parcels.js';

export const METRES_PER_DOLLAR = 3; // flame height: 3 m for every $1 of tax per m² of land each year
const CITY_COLOUR = new THREE.Color(0xffc93c); // gold: clear of magenta selection, orange vacant, blue water
const PROV_COLOUR = new THREE.Color(0xff2a1a); // red
const MAX_PARTICLES = 200_000; // keeps the layer light on a phone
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

// (the renderer uses a logarithmic depth buffer, so the shaders include three's log-depth chunks)
const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uTime;
  uniform float uPx;
  attribute vec3 aBase;   // a point on the lot, on the ground
  attribute vec2 aMid;    // the middle of the lot (x, z)
  attribute vec3 aH;      // city height, total height, seed
  varying vec3 vColour;
  varying float vAlpha;
  uniform vec3 uCity;
  uniform vec3 uProv;
  uniform vec3 uUnknown;
  void main() {
    float city = aH.x;
    float total = aH.y;
    float seed = aH.z;
    // rise time: quick, like an exhaust; tall columns take a little longer
    float rise = 1.6 + total / 90.0;
    float t = fract(uTime / rise + seed);
    float y = t * total;
    // taper in toward the middle of the lot as it rises, with a little flicker
    vec2 xz = mix(aBase.xz, aMid, 0.85 * pow(t, 0.7));
    float w = 0.4 + total * 0.003;
    xz += w * vec2(sin(uTime * 7.0 + seed * 40.0), cos(uTime * 6.0 + seed * 31.0)) * t;
    vec4 mv = modelViewMatrix * vec4(xz.x, aBase.y + y, xz.y, 1.0);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
    float size = (2.8 + total * 0.01) * (1.25 - 0.75 * t);
    gl_PointSize = clamp(size * uPx / -mv.z, 2.5, 64.0);
    vColour = city < 0.0 ? uUnknown : (y <= city ? mix(vec3(1.0, 0.97, 0.8), uCity, clamp(t * 3.0, 0.0, 1.0)) : uProv);
    vAlpha = smoothstep(0.0, 0.06, t) * pow(1.0 - t, 0.6);
  }
`;
const fragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColour;
  varying float vAlpha;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d) * 4.0;
    if (r2 > 1.0) discard;
    gl_FragColor = vec4(vColour, vAlpha * exp(-r2 * 2.5) * 0.6);
  }
`;

export class TaxLayer {
  constructor(scene, parcels, world) {
    this.id = 'tax';
    this.icon = '🔥';
    this.label = 'Tax revenue per m²';
    this.swatch = '#ff3a2e';
    this.swatchStyle = 'background:linear-gradient(0deg,#ffc93c 0 55%,#ff3a2e 55%);border:2px solid #fff';
    this.scene = scene;
    this.parcels = parcels;
    this.world = world;
    this.data = null;
    this.failed = false;
    this.places = null;
    this.points = null;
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
    return `${m(known - prov)} city · ${m(prov)} province a year · flame height = $ per m²`;
  }

  build() {
    const places = this.find();
    if (!places || this.points) return;
    // particles per place: more for tall flames and big lots, then scaled to fit the budget
    const want = places.map((g) => {
      const h = g.perM2 * METRES_PER_DOLLAR;
      return Math.min(160, 10 + h / 4);
    });
    const sum = want.reduce((t, v) => t + v, 0);
    const k = Math.min(1, MAX_PARTICLES / sum);
    const base = []; const mid = []; const hs = [];
    let rnd = 12345;
    const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
    places.forEach((g, i) => {
      const n = Math.max(6, Math.round(want[i] * k));
      const total = g.perM2 * METRES_PER_DOLLAR;
      const city = g.known ? (g.city / g.area) * METRES_PER_DOLLAR : -1;
      // triangles of the lot, to scatter the flame's base over it
      const tris = [];
      let areaSum = 0;
      for (const s of g.shapes) {
        let t;
        try { t = THREE.ShapeUtils.triangulateShape(s, []); } catch { continue; }
        for (const [a, b, c] of t) {
          const A = Math.abs((s[b].x - s[a].x) * (s[c].y - s[a].y) - (s[c].x - s[a].x) * (s[b].y - s[a].y)) / 2;
          if (A <= 0) continue;
          areaSum += A;
          tris.push([s[a], s[b], s[c], areaSum]);
        }
      }
      if (!tris.length) return;
      // middle of the lot: area-weighted centre of its triangles
      let mx = 0; let mz = 0; let prev = 0;
      for (const [a, b, c, cum] of tris) { const A = cum - prev; prev = cum; mx += ((a.x + b.x + c.x) / 3) * A; mz += ((a.y + b.y + c.y) / 3) * A; }
      mx /= areaSum; mz /= areaSum;
      // a focused jet from the middle of the lot: its base is at most about half the lot across
      const reach = Math.min(0.6, (3 + total * 0.03) / Math.sqrt(areaSum / Math.PI));
      for (let j = 0; j < n; j++) {
        const u = rand() * areaSum;
        const tri = tris.find((t) => t[3] >= u) || tris[tris.length - 1];
        let r1 = rand(); let r2 = rand();
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
        let x = tri[0].x + (tri[1].x - tri[0].x) * r1 + (tri[2].x - tri[0].x) * r2;
        let z = tri[0].y + (tri[1].y - tri[0].y) * r1 + (tri[2].y - tri[0].y) * r2;
        x = mx + (x - mx) * reach; z = mz + (z - mz) * reach;
        base.push(x, onLot(x, z), z);
        mid.push(mx, mz);
        hs.push(city, total, rand());
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(base, 3)); // for bounds only
    geo.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
    geo.setAttribute('aMid', new THREE.Float32BufferAttribute(mid, 2));
    geo.setAttribute('aH', new THREE.Float32BufferAttribute(hs, 3));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPx: { value: 800 },
        uCity: { value: CITY_COLOUR },
        uProv: { value: PROV_COLOUR },
        uUnknown: { value: new THREE.Color(0xd8d2c8) },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false; // particles rise far above their base points
    this.points.renderOrder = 5;
    this.points.visible = false;
    this.scene.add(this.points);
    this.count = base.length / 3;
  }

  setVisible(on) {
    if (on) this.build();
    if (this.points) this.points.visible = on;
  }

  get visible() { return !!this.points?.visible; }

  /** Animate (call each frame while drawn). px: the screen's height in pixels over the view's tangent. */
  update(time, px) {
    if (!this.points?.visible) return;
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uPx.value = px;
  }
}
