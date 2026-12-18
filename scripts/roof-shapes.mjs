// Roof shapes measured from the lidar surface model (NRCan HRDEM 2 m DSM, made from GeoNB
// lidar): flat, or a gable whose ridge runs the long or the short way of the building, and how
// high the eaves are. Real data, so a street of 1½-storey cottages gets its pitched roofs and an
// Uptown block its flat ones, whatever the neighbourhood rule of thumb would guess.
import { makeProjection } from './osm-process.mjs';
import { unproject } from './terrain.mjs';
import { splitHouses } from '../src/house-split.js';

const EPSG3979 = '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs';
const HRDEM = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-2m';
const tileUrl = (ex, ey) => `${HRDEM}/${Math.floor(ex / 500000) + 6}_${Math.floor(ey / 500000) + 3}-mosaic-2m-dsm.tif`;
const BLOCK = 1000; // metres of map read at a time

/** Smallest edge-aligned box around a ring [[x, y], …]: unit axes, centre and half sizes. */
export function boxOf(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]; const q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.5) continue;
    const ux = (q[0] - p[0]) / len; const uy = (q[1] - p[1]) / len;
    let a0 = Infinity; let a1 = -Infinity; let c0 = Infinity; let c1 = -Infinity;
    for (const [x, y] of ring) {
      const a = x * ux + y * uy; const c = -x * uy + y * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    const area = (a1 - a0) * (c1 - c0);
    if (!best || area < best.area) best = { ux, uy, a0, a1, c0, c1, area };
  }
  if (!best) return null;
  const { ux, uy, a0, a1, c0, c1 } = best;
  const long = a1 - a0 >= c1 - c0;
  // L = long axis, S = short axis
  return long
    ? { Lx: ux, Ly: uy, Lm: (a0 + a1) / 2, Lh: (a1 - a0) / 2, Sx: -uy, Sy: ux, Sm: (c0 + c1) / 2, Sh: (c1 - c0) / 2 }
    : { Lx: -uy, Ly: ux, Lm: (c0 + c1) / 2, Lh: (c1 - c0) / 2, Sx: ux, Sy: uy, Sm: (a0 + a1) / 2, Sh: (a1 - a0) / 2 };
}

function inside(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Least squares z = k0 + k1 * t: returns { k1, rss }. */
function fit(ts, zs) {
  const n = ts.length;
  let st = 0; let sz = 0; let stt = 0; let stz = 0;
  for (let i = 0; i < n; i++) { st += ts[i]; sz += zs[i]; stt += ts[i] * ts[i]; stz += ts[i] * zs[i]; }
  const d = n * stt - st * st;
  const k1 = Math.abs(d) < 1e-9 ? 0 : (n * stz - st * sz) / d;
  const k0 = (sz - k1 * st) / n;
  let rss = 0;
  for (let i = 0; i < n; i++) rss += (zs[i] - k0 - k1 * ts[i]) ** 2;
  return { k0, k1, rss };
}

/**
 * Roof shape from lidar cells [{ x, y, z }] (same plane as ring), for a building ring:
 * { shape, rise } with shape 'f' (flat), 'g' (gable, ridge along the long side), 'x' (gable,
 * ridge across), 'p' (hip: sloping on all four sides), and rise the measured height of the
 * ridge over the eaves in metres. null when there are too few readings to tell.
 *
 * Each model says the roof rises in a straight line with the distance in from the walls: from
 * the long walls only (gable), the end walls only (gable across), or whichever is nearer (hip).
 * The one that fits the lidar best wins if it is a real slope.
 */
export function roofShape(cells, ring) {
  const box = boxOf(ring);
  if (!box || cells.length < 6) return null;
  const zs = cells.map((c) => c.z);
  const flat = fit(zs.map(() => 0), zs);
  const dS = cells.map((c) => box.Sh - Math.abs(c.x * box.Sx + c.y * box.Sy - box.Sm));
  const dL = cells.map((c) => box.Lh - Math.abs(c.x * box.Lx + c.y * box.Ly - box.Lm));
  const dP = dS.map((d, i) => Math.min(d, dL[i]));
  const models = [
    { shape: 'g', ...fit(dS, zs), half: box.Sh, d: dS },
    { shape: 'x', ...fit(dL, zs), half: box.Lh, d: dL },
    { shape: 'p', ...fit(dP, zs), half: box.Sh, d: dP },
  ];
  // a hip has to fit clearly better than the simpler gable to count
  models[2].score = models[2].rss / 0.85;
  models[0].score = models[0].rss; models[1].score = models[1].rss;
  const best = models.sort((p, q) => p.score - q.score)[0];
  const span = Math.max(...best.d) - Math.min(...best.d);
  const ratio = best.rss / Math.max(1e-6, flat.rss);
  // a real slope: steeper than about 1 in 5, rising at least 0.8 m across the readings, and
  // explaining most of the height differences (a block of flat roofs at different heights, a
  // chimney or a tree over one corner don't)
  if (best.k1 >= 0.2 && best.k1 * span >= 0.8 && ratio < 0.7) {
    return { shape: best.shape, rise: Math.round(Math.min(12, best.k1 * best.half) * 10) / 10 };
  }
  return { shape: 'f', rise: 0 };
}

/**
 * A row of attached houses (outline with `hs`): each house's own roof, read from its share of
 * the lidar cells. Sets b.hr = [[shape, rise dm, height dm] or null per house number] when at
 * least one house has a pitched roof; otherwise the row keeps its one roof.
 */
export function houseRoofs(it, cells) {
  const { b } = it;
  delete b.hr;
  const pieces = splitHouses(it.ring, b.hs);
  if (!pieces) return;
  // the same corners in the lidar's plane
  const key = (p) => `${p[0]},${p[1]}`;
  const toE = new Map(it.ring.map((p, i) => [key(p), it.e[i]]));
  const found = [];
  for (const pc of pieces) {
    const e = pc.ring.map((p) => toE.get(key(p)));
    const mine = cells.filter((c) => inside(c.x, c.y, e));
    if (mine.length < 4) { found.push({ house: pc.house, top: null, roof: null }); continue; }
    const zs = mine.map((c) => c.z).sort((p, q) => p - q);
    found.push({ house: pc.house, top: zs[Math.floor(zs.length * 0.9)], roof: roofShape(mine, e) });
  }
  if (!found.some((f) => f.roof && f.roof.shape !== 'f')) return;
  const tops = found.filter((f) => f.top != null).map((f) => f.top);
  const max = Math.max(...tops);
  const hr = [];
  for (const f of found) {
    const z = f.top == null ? b.z : Math.max(3, (b.m || 0) + 2.5, b.z - (max - f.top));
    // a house too small to read takes the row's roof
    const shape = f.roof ? f.roof.shape : b.r || 'f';
    const rise = f.roof ? f.roof.rise * 10 : b.q || 0;
    hr[f.house] = [shape, Math.round(rise), Math.round(z * 10)];
  }
  for (let i = 0; i < hr.length; i++) if (!hr[i]) hr[i] = null;
  b.hr = hr;
}

/**
 * Adds `r` ('f', 'g' or 'x') to buildings whose roof the lidar can read. Buildings: map.json
 * items (decimetre rings, y = north). Returns counts.
 */
export async function measureRoofs(buildings, bbox, { log = console.log } = {}) {
  const [{ fromUrl }, { default: proj4 }] = await Promise.all([import('geotiff'), import('proj4')]);
  const proj = makeProjection(bbox);
  const toLcc = proj4('EPSG:4326', EPSG3979);
  const lcc = (x, y) => { const [lat, lon] = unproject(proj, x, y); return toLcc.forward([lon, lat]); };
  // group buildings by block
  const blocks = new Map();
  for (const b of buildings) {
    if (!b.p || b.p.length < 6) continue;
    const ring = [];
    for (let i = 0; i < b.p.length; i += 2) ring.push([b.p[i] / 10, b.p[i + 1] / 10]);
    const area = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    if (area < 30 || area > 8000) continue; // sheds too small to read; malls and plants are flat
    const k = `${Math.floor(ring[0][0] / BLOCK)},${Math.floor(ring[0][1] / BLOCK)}`;
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push({ b, ring });
  }
  const tiffs = new Map();
  const counts = { f: 0, g: 0, x: 0, p: 0, none: 0 };
  const shifts = [];
  let failed = 0;
  let done = 0;
  for (const list of blocks.values()) {
    let ex0 = Infinity; let ey0 = Infinity; let ex1 = -Infinity; let ey1 = -Infinity;
    for (const it of list) {
      it.e = it.ring.map(([x, y]) => lcc(x, y));
      for (const [ex, ey] of it.e) { ex0 = Math.min(ex0, ex); ex1 = Math.max(ex1, ex); ey0 = Math.min(ey0, ey); ey1 = Math.max(ey1, ey); }
    }
    ex0 = Math.floor(ex0 / 2) * 2 - 4; ey0 = Math.floor(ey0 / 2) * 2 - 4; ex1 = Math.ceil(ex1 / 2) * 2 + 4; ey1 = Math.ceil(ey1 / 2) * 2 + 4;
    const url = tileUrl(ex0, ey0);
    const W = Math.round((ex1 - ex0) / 2); const H = Math.round((ey1 - ey0) / 2);
    // the lidar is read in many small requests; retry each, and skip a block that still fails
    // (its buildings keep the guessed roof) rather than lose every roof in the city
    let band = null;
    for (let attempt = 1; attempt <= 5 && !band; attempt++) {
      try {
        if (!tiffs.has(url)) tiffs.set(url, await fromUrl(url));
        [band] = await tiffs.get(url).readRasters({ bbox: [ex0, ey0, ex1, ey1], width: W, height: H, resampleMethod: 'nearest', fillValue: -32767 });
      } catch (err) {
        tiffs.delete(url);
        if (attempt === 5) log(`  Roof shapes: skipped a block of ${list.length} buildings (${err.message})`);
        else await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
    if (!band) { failed++; counts.none += list.length; continue; }
    const zAt = (x, y) => {
      const r = Math.floor((ey1 - y) / 2); const c = Math.floor((x - ex0) / 2);
      if (r < 0 || r >= H || c < 0 || c >= W) return NaN;
      const z = band[r * W + c];
      return z > -1000 && z < 10000 ? z : NaN;
    };
    // points every 2 m inside each outline, at least 1 m in from its edge
    for (const it of list) {
      it.pts = [];
      const box = boxOf(it.e);
      if (!box) continue;
      for (let a = -box.Lh + 1; a <= box.Lh - 1 + 1e-6; a += 2) {
        for (let c = -box.Sh + 1; c <= box.Sh - 1 + 1e-6; c += 2) {
          const x = (box.Lm + a) * box.Lx + (box.Sm + c) * box.Sx;
          const y = (box.Lm + a) * box.Ly + (box.Sm + c) * box.Sy;
          if (inside(x, y, it.e)) it.pts.push([x, y]);
        }
      }
    }
    // The building outlines and the surface model can sit a metre or two apart. Line them up:
    // the shift that makes small roofs least bumpy (roof edges no longer falling on the street).
    const probe = list.filter((it) => it.pts.length >= 6 && it.pts.length <= 80).slice(0, 80);
    let best = [0, 0]; let bestScore = Infinity;
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        let score = 0;
        for (const it of probe) {
          const zs = it.pts.map(([x, y]) => zAt(x + dx, y + dy)).filter((z) => !Number.isNaN(z)).sort((p, q) => p - q);
          if (zs.length < 4) continue;
          score += zs[Math.floor(zs.length * 0.85)] - zs[Math.floor(zs.length * 0.15)];
        }
        if (score < bestScore) { bestScore = score; best = [dx, dy]; }
      }
    }
    shifts.push(best);
    for (const it of list) {
      const cells = [];
      for (const [x, y] of it.pts) {
        const z = zAt(x + best[0], y + best[1]);
        if (!Number.isNaN(z)) cells.push({ x, y, z });
      }
      const roof = roofShape(cells, it.e);
      if (roof) {
        it.b.r = roof.shape;
        if (roof.rise) it.b.q = Math.round(roof.rise * 10); // decimetres
        counts[roof.shape]++;
      } else counts.none++;
      if (it.b.hs) houseRoofs(it, cells);
      // the roof's measured height above sea level (for buildings on cliffs, see groundUnderBuildings)
      if (cells.length >= 3) {
        const zs = cells.map((c) => c.z).sort((p, q) => p - q);
        it.b._roofY = zs[Math.floor(zs.length * 0.9)];
      }
      if (it.b.g != null && cells.length >= 3) {
        const zs = cells.map((c) => c.z).sort((p, q) => p - q);
        it.b._top = zs[Math.floor(zs.length * 0.9)];
      }
    }
    done += list.length;
    if (blocks.size > 20 && done % 5000 < list.length) log(`  Roof shapes: ${done} buildings`);
  }
  // pieces of a row split by lot lines: each house its own height. The row's height belongs to
  // its tallest house; the others are lower by as much as the lidar says their roofs are.
  const rows = new Map();
  for (const b of buildings) {
    if (b.g == null) continue;
    if (!rows.has(b.g)) rows.set(b.g, []);
    rows.get(b.g).push(b);
  }
  for (const list of rows.values()) {
    const tops = list.filter((b) => b._top != null);
    if (tops.length) {
      const max = Math.max(...tops.map((b) => b._top));
      for (const b of tops) {
        const z = b.z - (max - b._top);
        b.z = Math.round(Math.max(3, (b.m || 0) + 2.5, z) * 10) / 10;
      }
    }
    for (const b of list) delete b._top;
  }
  const mean = (i) => (shifts.reduce((t, s) => t + s[i], 0) / Math.max(1, shifts.length)).toFixed(1);
  log(`Roof shapes: lidar lined up with the outlines by ${mean(0)} m east, ${mean(1)} m north on average`);
  if (failed > blocks.size / 2) throw new Error(`lidar unreachable for ${failed} of ${blocks.size} blocks`);
  return counts;
}
