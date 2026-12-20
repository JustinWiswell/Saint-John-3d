// Smooth paving where several streets meet (map.config.json smoothJunctions).
//
// Each street is normally drawn as its own strip, so where five of them meet (the foot of King
// Street at Market Square, Water Street and St Patrick Street) the strips overlap with octagon
// ends, steps where a 10 m street meets an 8 m one, sharp points on the islands and grass
// slivers between the road and the City's sidewalks. Inside a smoothJunctions box the streets
// are instead drawn as ONE shape, made the way a street is built:
//   1. every street at its width, with round ends (a 0.5 m grid),
//   2. a curb return at each corner (an arc tangent to both curbs, radius by street kind),
//   3. a taper where a wider street runs on into a narrower one,
//   4. the narrow grass gaps between the curb and the City's sidewalk paved (<= 4 m),
//   5. smoothed and traced as one outline, then laid on the ground.
// The sidewalks there are red brick from the curb back (Justin's satellite photo, Dec 20), so
// they follow the curb round every corner, with a curb face along the road.
import * as THREE from 'three';

const CELL = 0.5; // metres per grid cell
const PAD = 14; // streets are drawn this far past the box, so its edges come out straight
export const INSET = 3; // strips outside the box overlap the shape by this much
const BRICK = 4; // metres of red brick sidewalk from the curb

/** Boxes in world metres ({minX, maxX, minZ, maxZ}) from map.config.json smoothJunctions. */
export function junctionBoxes(list = [], origin) {
  if (!origin) return [];
  return list.map((b) => ({
    name: b.name,
    minX: (b.west - origin.lon) * origin.mLon,
    maxX: (b.east - origin.lon) * origin.mLon,
    minZ: -(b.north - origin.lat) * origin.mLat,
    maxZ: -(b.south - origin.lat) * origin.mLat,
    // polygons ([lat, lon] corners) paved as street, and islands left out of it
    paved: (b.paved || []).map((ring) => ring.map(([lat, lon]) => [(lon - origin.lon) * origin.mLon, -(lat - origin.lat) * origin.mLat])),
    islands: (b.islands || []).map((ring) => ring.map(([lat, lon]) => [(lon - origin.lon) * origin.mLon, -(lat - origin.lat) * origin.mLat])),
  }));
}

/** What covers (x, z) in a box's cover grid (smoothBox().cover): 0 nothing, 1 road, 2 brick. */
export function coverAt(c, x, z) {
  const i = Math.floor((x - c.x0) / c.cell); const j = Math.floor((z - c.z0) / c.cell);
  return i >= 0 && j >= 0 && i < c.nx && j < c.nz ? c.m[j * c.nx + i] : 0;
}

export function inBox(box, x, z, inset = 0) {
  return x > box.minX + inset && x < box.maxX - inset && z > box.minZ + inset && z < box.maxZ - inset;
}

/**
 * The parts of a polyline outside the box shrunk by `inset`: [[x, z], ...] runs, each cut exactly
 * at the box's edge. A road strip drawn from these overlaps the smooth shape by `inset` metres.
 */
export function outsideRuns(pts, box, inset = INSET) {
  const x0 = box.minX + inset; const x1 = box.maxX - inset; const z0 = box.minZ + inset; const z1 = box.maxZ - inset;
  const runs = [];
  let run = [];
  const flush = () => { if (run.length >= 2) runs.push(run); run = []; };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]; const [bx, bz] = pts[i + 1];
    // the part of the segment inside the box: t in [t0, t1] (Liang-Barsky)
    let t0 = 0; let t1 = 1;
    const dx = bx - ax; const dz = bz - az;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) { if (q < 0) { t0 = 1; t1 = 0; } continue; }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    }
    const at = (t) => [ax + dx * t, az + dz * t];
    if (t0 >= t1) { // all outside
      if (!run.length) run.push(pts[i]);
      run.push(pts[i + 1]);
      continue;
    }
    if (t0 > 0) { if (!run.length) run.push(pts[i]); run.push(at(t0)); }
    flush();
    if (t1 < 1) run.push(at(t1), pts[i + 1]);
  }
  flush();
  return runs;
}

class Grid {
  constructor(box) {
    this.x0 = box.minX - PAD; this.z0 = box.minZ - PAD;
    this.nx = Math.ceil((box.maxX - box.minX + 2 * PAD) / CELL);
    this.nz = Math.ceil((box.maxZ - box.minZ + 2 * PAD) / CELL);
    this.n = this.nx * this.nz;
  }
  mask() { return new Uint8Array(this.n); }
  // cell centre
  cx(i) { return this.x0 + (i + 0.5) * CELL; }
  cz(j) { return this.z0 + (j + 0.5) * CELL; }
  range(lo, hi, origin, n) {
    return [Math.max(0, Math.floor((lo - origin) / CELL)), Math.min(n - 1, Math.ceil((hi - origin) / CELL))];
  }
}

/** Mark the cells within r of segment a-b. */
function capsule(m, g, ax, az, bx, bz, r) {
  const [i0, i1] = g.range(Math.min(ax, bx) - r, Math.max(ax, bx) + r, g.x0, g.nx);
  const [j0, j1] = g.range(Math.min(az, bz) - r, Math.max(az, bz) + r, g.z0, g.nz);
  const dx = bx - ax; const dz = bz - az; const l2 = dx * dx + dz * dz || 1e-9;
  for (let j = j0; j <= j1; j++) {
    const z = g.cz(j);
    for (let i = i0; i <= i1; i++) {
      const x = g.cx(i);
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 <= r * r) m[j * g.nx + i] = 1;
    }
  }
}

/** Mark the cells whose centres are inside a polygon [[x, z], ...] (even-odd). */
function polygon(m, g, pts) {
  let z0 = Infinity; let z1 = -Infinity;
  for (const p of pts) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const [j0, j1] = g.range(z0, z1, g.z0, g.nz);
  for (let j = j0; j <= j1; j++) {
    const z = g.cz(j);
    const xs = [];
    for (let k = 0, l = pts.length - 1; k < pts.length; l = k++) {
      const [ax, az] = pts[l]; const [bx, bz] = pts[k];
      if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) * (bx - ax)) / (bz - az));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - g.x0) / CELL - 0.5));
      const i1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / CELL - 0.5));
      for (let i = i0; i <= i1; i++) m[j * g.nx + i] = 1;
    }
  }
}

/** Distance (metres) from each cell to the nearest marked cell (Felzenszwalb & Huttenlocher). */
function distance(m, g) {
  const { nx, nz } = g;
  const INF = 1e20;
  const d = new Float64Array(g.n);
  for (let k = 0; k < g.n; k++) d[k] = m[k] ? 0 : INF;
  const n = Math.max(nx, nz);
  const f = new Float64Array(n); const out = new Float64Array(n);
  const v = new Int32Array(n); const zz = new Float64Array(n + 1);
  const pass = (len) => {
    let k = 0; v[0] = 0; zz[0] = -Infinity; zz[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= zz[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; zz[k] = s; zz[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (zz[k + 1] < q) k++;
      out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) f[j] = d[j * nx + i];
    pass(nz);
    for (let j = 0; j < nz; j++) d[j * nx + i] = out[j];
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) f[i] = d[j * nx + i];
    pass(nx);
    for (let i = 0; i < nx; i++) d[j * nx + i] = out[i];
  }
  const r = new Float32Array(g.n);
  for (let k = 0; k < g.n; k++) r[k] = Math.sqrt(d[k]) * CELL;
  return r;
}

/** Mask grown by r then shrunk by r: gaps and notches narrower than 2r filled, rounded. */
function closing(m, g, r) {
  const grown = g.mask();
  const d = distance(m, g);
  for (let k = 0; k < g.n; k++) grown[k] = d[k] <= r ? 0 : 1; // grown = outside of the grown shape
  const e = distance(grown, g);
  const out = g.mask();
  for (let k = 0; k < g.n; k++) out[k] = e[k] > r ? 1 : 0;
  return out;
}

/**
 * Each 4-connected piece of cells equal to `value`: where drop(cells, touchesGridEdge) is true,
 * set them to `to` (or hand them to then()).
 */
function pieces(m, g, value, drop, to, then = null) {
  const seen = new Uint8Array(g.n);
  const stack = [];
  for (let s = 0; s < g.n; s++) {
    if (m[s] !== value || seen[s]) continue;
    const cells = [];
    let edge = false;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const k = stack.pop();
      cells.push(k);
      const i = k % g.nx; const j = (k - i) / g.nx;
      if (i === 0 || j === 0 || i === g.nx - 1 || j === g.nz - 1) edge = true;
      if (i > 0 && m[k - 1] === value && !seen[k - 1]) { seen[k - 1] = 1; stack.push(k - 1); }
      if (i < g.nx - 1 && m[k + 1] === value && !seen[k + 1]) { seen[k + 1] = 1; stack.push(k + 1); }
      if (j > 0 && m[k - g.nx] === value && !seen[k - g.nx]) { seen[k - g.nx] = 1; stack.push(k - g.nx); }
      if (j < g.nz - 1 && m[k + g.nx] === value && !seen[k + g.nx]) { seen[k + g.nx] = 1; stack.push(k + g.nx); }
    }
    if (drop(cells, edge)) { if (then) then(cells); else for (const k of cells) m[k] = to; }
  }
}

/** Gaussian-blurred 0..1 field of a mask (separable). */
function blur(m, g, sigma) {
  const rad = Math.ceil(sigma * 2.5 / CELL);
  const w = [];
  let sum = 0;
  for (let k = -rad; k <= rad; k++) { const v = Math.exp(-((k * CELL) ** 2) / (2 * sigma * sigma)); w.push(v); sum += v; }
  for (let k = 0; k < w.length; k++) w[k] /= sum;
  const { nx, nz } = g;
  const a = new Float32Array(g.n); const b = new Float32Array(g.n);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let s = 0;
      for (let k = -rad; k <= rad; k++) s += w[k + rad] * m[j * nx + Math.min(nx - 1, Math.max(0, i + k))];
      a[j * nx + i] = s;
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let s = 0;
      for (let k = -rad; k <= rad; k++) s += w[k + rad] * a[Math.min(nz - 1, Math.max(0, j + k)) * nx + i];
      b[j * nx + i] = s;
    }
  }
  return b;
}

/** Closed outlines where the field crosses 0.5 (marching squares), each [[x, z], ...]. */
function outlines(f, g) {
  const { nx, nz } = g;
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : f[j * nx + i]);
  // a point on the edge between two cell centres, keyed so neighbouring squares share it
  const pt = (i0, j0, i1, j1) => {
    const a = at(i0, j0); const b = at(i1, j1);
    const t = Math.abs(b - a) < 1e-9 ? 0.5 : (0.5 - a) / (b - a);
    return { key: `${i0},${j0},${i1},${j1}`, x: g.x0 + (i0 + 0.5 + (i1 - i0) * t) * CELL, z: g.z0 + (j0 + 0.5 + (j1 - j0) * t) * CELL };
  };
  const next = new Map();
  const where = new Map();
  const link = (p, q) => { next.set(p.key, q.key); where.set(p.key, p); where.set(q.key, q); };
  for (let j = -1; j < nz; j++) {
    for (let i = -1; i < nx; i++) {
      // corners: a (i,j) b (i+1,j) c (i+1,j+1) d (i,j+1); inside on the left going round
      const A = at(i, j) > 0.5; const B = at(i + 1, j) > 0.5; const C = at(i + 1, j + 1) > 0.5; const D = at(i, j + 1) > 0.5;
      const code = (A ? 1 : 0) | (B ? 2 : 0) | (C ? 4 : 0) | (D ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = () => pt(i, j, i + 1, j); const right = () => pt(i + 1, j, i + 1, j + 1);
      const bottom = () => pt(i, j + 1, i + 1, j + 1); const left = () => pt(i, j, i, j + 1);
      // each segment runs with the inside on its right (x right, z down): consistent winding
      switch (code) {
        case 1: link(left(), top()); break;
        case 2: link(top(), right()); break;
        case 3: link(left(), right()); break;
        case 4: link(right(), bottom()); break;
        case 5: link(left(), top()); link(right(), bottom()); break;
        case 6: link(top(), bottom()); break;
        case 7: link(left(), bottom()); break;
        case 8: link(bottom(), left()); break;
        case 9: link(bottom(), top()); break;
        case 10: link(top(), left()); link(bottom(), right()); break;
        case 11: link(bottom(), right()); break;
        case 12: link(right(), left()); break;
        case 13: link(right(), top()); break;
        case 14: link(top(), left()); break;
      }
    }
  }
  const rings = [];
  const used = new Set();
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const ring = [];
    let k = start;
    while (k && !used.has(k)) {
      used.add(k);
      const p = where.get(k);
      ring.push([p.x, p.z]);
      k = next.get(k);
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** Douglas-Peucker on a closed ring. */
function simplify(ring, tol) {
  if (ring.length < 8) return ring;
  // split at the two farthest-apart points so the closed ring has fixed ends
  let far = 0; let best = -1;
  for (let i = 1; i < ring.length; i++) { const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[far] = 1;
  const dp = (a, b) => {
    const stack = [[a, b]];
    while (stack.length) {
      const [s, e] = stack.pop();
      const [ax, az] = ring[s]; const [bx, bz] = ring[e % ring.length];
      const dx = bx - ax; const dz = bz - az; const l = Math.hypot(dx, dz) || 1e-9;
      let m = -1; let md = tol;
      for (let i = s + 1; i < e; i++) {
        const d = Math.abs((ring[i][0] - ax) * dz - (ring[i][1] - az) * dx) / l;
        if (d > md) { md = d; m = i; }
      }
      if (m >= 0) { keep[m] = 1; stack.push([s, m], [m, e]); }
    }
  };
  dp(0, far);
  dp(far, ring.length);
  return ring.filter((_, i) => keep[i]);
}

function signedArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}
function inside(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]; const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Outer rings with their holes: [{ outer, holes }], by how deep each ring is nested. */
function shapesOf(rings) {
  const info = rings.map((r) => ({ r, area: Math.abs(signedArea(r)) })).filter((o) => o.area > 0.3);
  info.sort((a, b) => b.area - a.area);
  const shapes = [];
  info.forEach((o, i) => {
    const hosts = info.slice(0, i).filter((h) => inside(o.r[0][0], o.r[0][1], h.r));
    o.depth = hosts.length;
    if (o.depth % 2 === 0) { o.shape = { outer: o.r, holes: [] }; shapes.push(o.shape); }
    else { const host = hosts[hosts.length - 1]; if (host.shape) host.shape.holes.push(o.r); }
  });
  return shapes;
}

/** Triangles [[ax, az, bx, bz, cx, cz], ...] covering the shapes, each edge <= maxEdge. */
export function triangles(shapes, maxEdge) {
  const out = [];
  for (const { outer, holes } of shapes) {
    const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const hv = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, hv); } catch { continue; }
    const all = contour.concat(...hv);
    const stack = [];
    for (const [i, j, k] of tris) {
      stack.push([all[i].x, all[i].y, all[j].x, all[j].y, all[k].x, all[k].y]);
      while (stack.length) {
        const t = stack.pop();
        const [ax, az, bx, bz, cx, cz] = t;
        const ab = (bx - ax) ** 2 + (bz - az) ** 2; const bc = (cx - bx) ** 2 + (cz - bz) ** 2; const ca = (ax - cx) ** 2 + (az - cz) ** 2;
        const m = Math.max(ab, bc, ca);
        if (m <= maxEdge * maxEdge) { out.push(t); continue; }
        if (m === ab) { const mx = (ax + bx) / 2; const mz = (az + bz) / 2; stack.push([ax, az, mx, mz, cx, cz], [mx, mz, bx, bz, cx, cz]); }
        else if (m === bc) { const mx = (bx + cx) / 2; const mz = (bz + cz) / 2; stack.push([ax, az, bx, bz, mx, mz], [ax, az, mx, mz, cx, cz]); }
        else { const mx = (cx + ax) / 2; const mz = (cz + az) / 2; stack.push([ax, az, bx, bz, mx, mz], [mx, mz, bx, bz, cx, cz]); }
      }
    }
  }
  return out;
}

const KEY = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
// curb-return radius at a corner, by the smaller of the two streets
const RADIUS = { motorway: 9, trunk: 9, primary: 8, secondary: 7, tertiary: 7, unclassified: 6, residential: 5.5, living_street: 4, service: 3 };

/** Point at distance d along a polyline from its start (or its end). */
function along(pts, d) {
  let left = d;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (l >= left) { const t = left / (l || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    left -= l;
  }
  return pts[pts.length - 1];
}
function lengthOf(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; }

/**
 * Where streets meet: per node shared by two or more streets (or three arms of one), its arms
 * { u: direction away, h: half width, len: metres to the arm's far end, k: kind }.
 */
function junctions(lines) {
  const nodes = new Map();
  lines.forEach((ln, li) => {
    ln.pts.forEach((p, i) => {
      const k = KEY(p);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { p, arms: [], roads: new Set() }));
      n.roads.add(li);
      if (i > 0) n.arms.push({ line: ln, pts: ln.pts.slice(0, i + 1).reverse() });
      if (i < ln.pts.length - 1) n.arms.push({ line: ln, pts: ln.pts.slice(i) });
    });
  });
  const out = [];
  for (const n of nodes.values()) {
    if (n.arms.length < 3 && n.roads.size < 2) continue;
    if (n.arms.length < 2) continue;
    const arms = n.arms.map((a) => {
      const len = lengthOf(a.pts);
      const q = along(a.pts, Math.min(8, len));
      const dx = q[0] - n.p[0]; const dz = q[1] - n.p[1]; const l = Math.hypot(dx, dz) || 1;
      return { u: [dx / l, dz / l], h: a.line.hw, len, k: a.line.k, ang: Math.atan2(dz, dx) };
    }).sort((a, b) => a.ang - b.ang);
    out.push({ p: n.p, arms });
  }
  return out;
}

/** Curb returns and width tapers at one junction, as polygons. */
function cornerPieces(j) {
  const pieces = [];
  const { p, arms } = j;
  const [px, pz] = p;
  for (let i = 0; i < arms.length; i++) {
    const a = arms[i]; const b = arms[(i + 1) % arms.length];
    let th = b.ang - a.ang;
    if (arms.length === 1) continue;
    if (th <= 0) th += Math.PI * 2;
    const deg = (th * 180) / Math.PI;
    const na = [-a.u[1], a.u[0]]; // a's side facing b
    const nb = [b.u[1], -b.u[0]]; // b's side facing a
    if (deg >= 150 && deg <= 210) {
      // straight on: if one is wider, taper the narrower one out to meet it
      if (Math.abs(a.h - b.h) < 0.3) continue;
      const [w, n, nw, nn] = a.h > b.h ? [a, b, na, nb] : [b, a, nb, na];
      const L = Math.min(18, 0.6 * n.len);
      if (L < 2) continue;
      pieces.push([[px, pz], [px + nw[0] * w.h, pz + nw[1] * w.h], [px + n.u[0] * L + nn[0] * n.h, pz + n.u[1] * L + nn[1] * n.h], [px + n.u[0] * L, pz + n.u[1] * L]]);
      continue;
    }
    if (deg > 210) continue;
    if (deg < 60) {
      // two carriageways leaving side by side (a divided street, Market Square): the junction
      // itself is paved across, so the island between them ends in a blunt nose a few metres out
      const rn = Math.max(...arms.map((m) => m.h)) + 3.5;
      const poly = [[px, pz]];
      for (let s = 0; s <= 12; s++) { const ang = a.ang + (th * s) / 12; poly.push([px + Math.cos(ang) * rn, pz + Math.sin(ang) * rn]); }
      pieces.push(poly);
      continue;
    }
    // the two curb lines on this side, and where they cross
    const A = [px + na[0] * a.h, pz + na[1] * a.h];
    const B = [px + nb[0] * b.h, pz + nb[1] * b.h];
    const den = a.u[0] * b.u[1] - a.u[1] * b.u[0];
    if (Math.abs(den) < 1e-6) continue;
    const t = ((B[0] - A[0]) * b.u[1] - (B[1] - A[1]) * b.u[0]) / den;
    const X = [A[0] + a.u[0] * t, A[1] + a.u[1] * t];
    const half = th / 2;
    let r = Math.min(RADIUS[a.k] ?? 5, RADIUS[b.k] ?? 5);
    // the tangent points must stay on both arms (a narrow angle wants a long return)
    const reach = Math.min(16, 0.5 * a.len - Math.max(0, t), 0.5 * b.len);
    if (reach < 0.5) continue;
    r = Math.min(r, reach * Math.tan(half));
    const tl = r / Math.tan(half);
    const Ta = [X[0] + a.u[0] * tl, X[1] + a.u[1] * tl];
    const Tb = [X[0] + b.u[0] * tl, X[1] + b.u[1] * tl];
    const bis = [a.u[0] + b.u[0], a.u[1] + b.u[1]];
    const bl = Math.hypot(...bis) || 1;
    const O = [X[0] + (bis[0] / bl) * (r / Math.sin(half)), X[1] + (bis[1] / bl) * (r / Math.sin(half))];
    const a0 = Math.atan2(Ta[1] - O[1], Ta[0] - O[0]);
    let a1 = Math.atan2(Tb[1] - O[1], Tb[0] - O[0]);
    // the short way round (the arc bulges towards X)
    let sweep = a1 - a0;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;
    const poly = [X, Ta];
    const steps = Math.max(4, Math.ceil(Math.abs(sweep) / 0.12));
    for (let s = 1; s < steps; s++) { const ang = a0 + (sweep * s) / steps; poly.push([O[0] + Math.cos(ang) * r, O[1] + Math.sin(ang) * r]); }
    poly.push(Tb);
    // and the corner itself back to the junction, so it joins the strips
    poly.push(B, [px, pz], A);
    pieces.push(poly);
  }
  return pieces;
}

/**
 * The smooth shapes for one box. lines: the drivable street lines near it [{ pts, hw, k, wide }]
 * (wide: already paved out to its sidewalks outside the box, src/sidewalks.js curb profiles);
 * walks: the City's sidewalk lines [{ pts, w }]. Returns { road, walk } outlines ({ outer, holes }),
 * clipped to the box, and the junction discs where centre lines stop ({ x, z, r }).
 */
export function smoothBox(box, lines, walks) {
  const g = new Grid(box);
  const near = (pts) => pts.some(([x, z]) => x > g.x0 - 30 && z > g.z0 - 30 && x < g.x0 + g.nx * CELL + 30 && z < g.z0 + g.nz * CELL + 30);
  lines = lines.filter((l) => near(l.pts));
  walks = walks.filter((w) => near(w.pts));
  // 1. the streets
  const road = g.mask();
  for (const l of lines) for (let i = 1; i < l.pts.length; i++) capsule(road, g, ...l.pts[i - 1], ...l.pts[i], l.hw);
  // 2-3. curb returns and tapers
  const quiet = [];
  for (const j of junctions(lines)) {
    for (const poly of cornerPieces(j)) polygon(road, g, poly);
    if (j.arms.length >= 3) quiet.push({ x: j.p[0], z: j.p[1], r: Math.max(...j.arms.map((a) => a.h)) + 1.5, streets: j.arms.filter((a) => a.k !== 'service').length });
  }
  // pin-holes and hairline notches left between pieces
  const shut = closing(road, g, 0.6);
  // 4. pave the grass gap between the curb and a sidewalk along the street (sidewalks draw over
  // the road): from the street's centre line out to the sidewalk's, wherever the grass between
  // is at most GAP wide; less near the box's edges, so it tapers into the plain strips outside
  const GAP = 9;
  const paved = shut.slice();
  const segs = [];
  for (const l of lines) for (let i = 1; i < l.pts.length; i++) segs.push([...l.pts[i - 1], ...l.pts[i], l.hw, !!l.wide]);
  // the street a sidewalk point runs beside: [foot on the centre line, grass gap] or null
  const beside = (x, z, ux, uz) => {
    let best = null;
    for (const [px, pz, qx, qz, hw, wide] of segs) {
      const dx = qx - px; const dz = qz - pz; const l2 = dx * dx + dz * dz || 1e-9;
      if (Math.abs(ux * dx + uz * dz) / Math.sqrt(l2) < 0.94) continue;
      const t = Math.max(0, Math.min(1, ((x - px) * dx + (z - pz) * dz) / l2));
      const fx = px + dx * t; const fz = pz + dz * t;
      const d = Math.hypot(x - fx, z - fz);
      if (d > hw + GAP + 0.5) continue;
      if (!best || d < best.d) best = { fx, fz, d, gap: d - hw, wide };
    }
    return best;
  };
  const edge = (x, z) => Math.min(x - box.minX, box.maxX - x, z - box.minZ, box.maxZ - z);
  for (const w of walks) {
    for (let i = 1; i < w.pts.length; i++) {
      const [ax, az] = w.pts[i - 1]; const [bx, bz] = w.pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) continue;
      const ux = (bx - ax) / L; const uz = (bz - az) / L;
      const n = Math.ceil(L);
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n; const z = az + ((bz - az) * k) / n;
        const s = beside(x, z, ux, uz);
        // (a street paved out to its sidewalks outside the box too, like King Street, keeps it)
        const limit = s?.wide ? GAP : GAP * Math.max(0, Math.min(1, (edge(x, z) - INSET) / 12));
        let ok = null;
        if (s && s.gap > 0 && s.gap <= GAP) {
          // out to the sidewalk, or (near the box's edge) part way
          const f = Math.min(1, (s.d - s.gap + Math.min(s.gap, limit)) / s.d);
          ok = { x: s.fx + (x - s.fx) * f, z: s.fz + (z - s.fz) * f, fx: s.fx, fz: s.fz };
        }
        if (ok && prev) polygon(paved, g, [[prev.x, prev.z], [ok.x, ok.z], [ok.fx, ok.fz], [prev.fx, prev.fz]]);
        prev = ok;
      }
    }
  }
  for (const ring of box.paved || []) polygon(paved, g, ring);
  const roadShape = closing(paved, g, 0.7);
  // little unpaved pockets out in the road (left between the strips) are road too
  const holes = g.mask();
  for (let k = 0; k < g.n; k++) holes[k] = roadShape[k] ? 0 : 1;
  pieces(holes, g, 1, (cells, edge) => !edge && cells.length * CELL * CELL < 40, 0, (cells) => { for (const k of cells) roadShape[k] = 1; });
  if (box.islands?.length) {
    const island = g.mask();
    for (const ring of box.islands) polygon(island, g, ring);
    for (let k = 0; k < g.n; k++) if (island[k]) roadShape[k] = 0;
  }
  // 5. the sidewalks: red brick from every curb, BRICK metres wide, so each sidewalk follows
  // its curb round the corners (as on the real streets); the City's sidewalk lines further
  // back still show beyond it
  const dPave = distance(roadShape, g);
  const brick = g.mask();
  // (not round parking lots: only where a street, not a service lane, is the nearer)
  const streets = g.mask(); const lanes = g.mask();
  for (const l of lines) for (let i = 1; i < l.pts.length; i++) capsule(l.k === 'service' ? lanes : streets, g, ...l.pts[i - 1], ...l.pts[i], l.hw);
  const dStreet = distance(streets, g); const dLane = distance(lanes, g);
  for (let k = 0; k < g.n; k++) brick[k] = !roadShape[k] && dPave[k] <= BRICK && dStreet[k] <= dLane[k] ? 1 : 0;
  // no stray blobs of brick, and no little islands of grass left inside it (Justin, Dec 20)
  pieces(brick, g, 1, (cells) => cells.length * CELL * CELL < 14, 0);
  const grass = g.mask();
  for (let k = 0; k < g.n; k++) grass[k] = !brick[k] && !roadShape[k] ? 1 : 0;
  pieces(grass, g, 1, (cells, edge) => !edge && cells.length * CELL * CELL < 30, 0, (cells) => { for (const k of cells) brick[k] = 1; });
  // only inside the box (strips outside overlap from INSET)
  const clip = (f) => {
    for (let j = 0; j < g.nz; j++) {
      for (let i = 0; i < g.nx; i++) {
        if (!inBox(box, g.cx(i), g.cz(j))) f[j * g.nx + i] = 0;
      }
    }
    return f;
  };
  // (crumbs under 2 m2 left out)
  const shape = (m, sigma, tol) => shapesOf(outlines(clip(blur(m, g, sigma)), g).map((r) => simplify(r, tol)).filter((r) => r.length >= 3)).filter((sh) => Math.abs(signedArea(sh.outer)) >= 2);
  return {
    road: shape(roadShape, 0.7, 0.06),
    walk: shape(brick, 0.5, 0.06),
    quiet,
    // the page trims the City's sidewalks with this: 1 = road, 2 = brick (inside the box only)
    cover: { x0: g.x0, z0: g.z0, nx: g.nx, nz: g.nz, cell: CELL, box, m: (() => {
      const c = g.mask();
      for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
        const k = j * g.nx + i;
        if (inBox(box, g.cx(i), g.cz(j))) c[k] = roadShape[k] ? 1 : brick[k] ? 2 : 0;
      }
      return c;
    })() },
    // is (x, z) on the smooth road (for the curb face along the brick)
    onRoad: (x, z) => {
      const i = Math.floor((x - g.x0) / CELL); const j = Math.floor((z - g.z0) / CELL);
      return i >= 0 && j >= 0 && i < g.nx && j < g.nz && roadShape[j * g.nx + i] === 1;
    },
  };
}
