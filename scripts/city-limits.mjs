// The City of Saint John's limits (city-boundary.json): the map shows what is inside them. Justin,
// Dec 12: "The map footprint should be the same as the tax base of Saint John proper", which takes
// in Lorneville, Spruce Lake, Martinon, Loch Lomond, Mispec and Red Head as well as the old city.
// Buildings, streets, parks and lots outside the limits are left out; the ground outside is drawn
// but greyed (see outsideMask), so the city's shape stands out.
import { readFile } from 'node:fs/promises';
import polygonClipping from 'polygon-clipping';

/** Read the boundary file: [[lat, lon], ...]. */
export async function readBoundary(file) {
  return JSON.parse(await readFile(file, 'utf8')).ring;
}

/**
 * The limits in map metres. ring: [[x, north], ...]. Point tests use the edges sorted into
 * 250 m bands of north, so a test looks at a handful of edges, not all of them.
 */
export function cityLimits(ringLL, project) {
  const ring = ringLL.map(([lat, lon]) => project(lat, lon));
  const BAND = 250;
  let minY = Infinity; let maxY = -Infinity;
  for (const [, y] of ring) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const bands = Array.from({ length: Math.ceil((maxY - minY) / BAND) + 1 }, () => []);
  const edges = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]; const b = ring[(i + 1) % ring.length];
    const e = [a[0], a[1], b[0], b[1]];
    edges.push(e);
    const lo = Math.floor((Math.min(a[1], b[1]) - minY) / BAND);
    const hi = Math.floor((Math.max(a[1], b[1]) - minY) / BAND);
    for (let k = lo; k <= hi; k++) bands[k].push(e);
  }
  const bandOf = (y) => bands[Math.floor((y - minY) / BAND)] || [];

  /** Is (x, north) inside the limits? */
  const inside = (x, y) => {
    if (y < minY || y > maxY) return false;
    let c = false;
    for (const [x1, y1, x2, y2] of bandOf(y)) {
      if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) c = !c;
    }
    return c;
  };

  /** Where the boundary crosses y = north: sorted x values (for filling a row of a grid). */
  const crossings = (y) => {
    const xs = [];
    for (const [x1, y1, x2, y2] of bandOf(y)) {
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
    }
    return xs.sort((p, q) => p - q);
  };

  /** Fraction t along a->b where it first crosses the boundary after t0 (or null). */
  const cross = (a, b) => {
    const ts = [];
    const lo = Math.min(a[1], b[1]); const hi = Math.max(a[1], b[1]);
    const seen = new Set();
    for (let k = Math.floor((lo - minY) / BAND); k <= Math.floor((hi - minY) / BAND); k++) {
      for (const e of bands[k] || []) {
        if (seen.has(e)) continue;
        seen.add(e);
        const [x1, y1, x2, y2] = e;
        const dx = b[0] - a[0]; const dy = b[1] - a[1]; const ex = x2 - x1; const ey = y2 - y1;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((x1 - a[0]) * ey - (y1 - a[1]) * ex) / den;
        const u = ((x1 - a[0]) * dy - (y1 - a[1]) * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
    }
    return ts.sort((p, q) => p - q);
  };

  /** Cut a line ([[x, north], ...]) to the pieces inside the limits. */
  const clipLine = (pts) => {
    const pieces = [];
    let cur = inside(pts[0][0], pts[0][1]) ? [pts[0]] : null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]; const b = pts[i];
      for (const t of cross(a, b)) {
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (cur) { cur.push(p); pieces.push(cur); cur = null; } else cur = [p];
      }
      if (cur) cur.push(b);
    }
    if (cur && cur.length > 1) pieces.push(cur);
    return pieces.filter((p) => p.length > 1);
  };

  return { ring, inside, crossings, clipLine, box: { minY, maxY } };
}

const unflat = (p) => { const out = []; for (let k = 0; k < p.length; k += 2) out.push([p[k] / 10, p[k + 1] / 10]); return out; };
const flatDm = (pts) => pts.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
const centroid = (p) => { let x = 0; let y = 0; const n = p.length / 2; for (let k = 0; k < p.length; k += 2) { x += p[k]; y += p[k + 1]; } return [x / n / 10, y / n / 10]; };

/**
 * Keep only what is inside the limits: streets cut at the boundary, buildings whose middle is
 * inside, parks and green areas cut to the boundary. Water and the land between it are left whole
 * (the harbour, the bay and the rivers run past the limits). Returns counts for the build log.
 */
export function clipMapToCity(map, limits) {
  const n0 = { roads: map.roads.length, buildings: map.buildings.length, green: map.green?.length || 0 };
  const roads = [];
  for (const r of map.roads) {
    const pts = unflat(r.p);
    if (pts.every(([x, y]) => limits.inside(x, y))) { roads.push(r); continue; }
    for (const piece of limits.clipLine(pts)) {
      const len = piece.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - piece[i - 1][0], p[1] - piece[i - 1][1]) : 0), 0);
      if (len > 1) roads.push({ ...r, p: flatDm(piece) });
    }
  }
  map.roads = roads;
  map.buildings = map.buildings.filter((b) => { const [x, y] = centroid(b.p); return limits.inside(x, y); });
  const cityPoly = [limits.ring.map(([x, y]) => [x, y])];
  const clipAreas = (list) => {
    const out = [];
    for (const a of list || []) {
      const pts = unflat(a.p);
      if (pts.every(([x, y]) => limits.inside(x, y))) { out.push(a); continue; }
      if (!pts.some(([x, y]) => limits.inside(x, y)) && pts.length > 2) {
        // wholly outside unless the boundary passes through it (a big park the line crosses)
        const [cx, cy] = centroid(a.p);
        if (!limits.inside(cx, cy) && !limits.ring.some(([x, y]) => inRing(pts, x, y))) continue;
      }
      try {
        const holes = (a.h || []).map((h) => close(unflat(h)));
        const cut = polygonClipping.intersection([close(pts), ...holes], cityPoly);
        for (const poly of cut) {
          const [outer, ...inner] = poly.map((r) => r.slice(0, -1));
          if (outer.length < 3) continue;
          const item = { ...a, p: flatDm(outer) };
          delete item.h;
          if (inner.length) item.h = inner.map(flatDm);
          out.push(item);
        }
      } catch { /* a broken outline: leave it out */ }
    }
    return out;
  };
  if (map.green) map.green = clipAreas(map.green);
  return {
    roads: `${n0.roads} -> ${map.roads.length}`,
    buildings: `${n0.buildings} -> ${map.buildings.length}`,
    green: `${n0.green} -> ${map.green?.length || 0}`,
  };
}

function close(pts) { return [...pts, pts[0]]; }
function inRing(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]; const [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Grid points outside the limits (1) for the ground grid { x0, z0, cell, nx, nz } (z = -north):
 * the app greys the ground there. Filled row by row from the boundary's crossings.
 */
export function outsideMask(grid, limits) {
  const { x0, z0, cell, nx, nz } = grid;
  const out = new Uint8Array(nx * nz).fill(1);
  for (let j = 0; j < nz; j++) {
    const xs = limits.crossings(-(z0 + j * cell));
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / cell));
      const i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / cell));
      if (i1 >= i0) out.fill(0, j * nx + i0, j * nx + i1 + 1);
    }
  }
  return out;
}
