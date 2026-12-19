// Real ground heights for the map: a regular height grid (metres above sea level) sampled from
// the free lidar bare-earth model HRDEM (Natural Resources Canada, CanElevation series), which in
// New Brunswick is built from the province's GeoNB lidar. It is read straight from the public
// cloud-optimised GeoTIFF on AWS (no account, no key), only the few MB around the map are fetched.
// Licence: Open Government Licence - Canada.
//
// The grid is shared by the app for drawing the ground and for putting everything on it, so a
// road, a building or a car sits exactly on the drawn ground.
import { makeProjection } from './osm-process.mjs';

export const TERRAIN_ATTRIBUTION = 'Elevation: HRDEM (NRCan, from GeoNB lidar), Open Government Licence – Canada';

// NAD83(CSRS) / Canada Atlas Lambert, the projection of the HRDEM mosaic
const EPSG3979 = '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs';
const HRDEM = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-2m';
// The mosaic is cut into 500 km tiles named <col>_<row> in its projection.
const tileUrl = (ex, ey, kind) => `${HRDEM}/${Math.floor(ex / 500000) + 6}_${Math.floor(ey / 500000) + 3}-mosaic-2m-${kind}.tif`;
const NODATA = -32767;

/** Local map metres (x east, y north) -> [lat, lon]; the inverse of makeProjection. */
export function unproject(proj, x, y) {
  return [proj.lat0 + y / proj.mLat, proj.lon0 + x / proj.mLon];
}

/** Grid layout for the map rectangle: vertex (i, j) is at x = x0 + i*cell, world z = z0 + j*cell (z = -north). */
export function gridFor(rect, cell) {
  const minX = rect.minX / 10; const maxX = rect.maxX / 10;
  const minY = rect.minY / 10; const maxY = rect.maxY / 10;
  const nx = Math.ceil((maxX - minX) / cell) + 1;
  const nz = Math.ceil((maxY - minY) / cell) + 1;
  return { x0: minX, z0: -maxY, cell, nx, nz };
}

/**
 * Download heights for every grid vertex. Each vertex gets the mean of the lidar cells within
 * half a grid cell of it (a fair height for the patch of ground the vertex stands for).
 * Returns the grid plus h: Float32Array (NaN where the lidar has no data).
 */
export async function downloadTerrain(bbox, cell, { log = console.log } = {}) {
  const [{ fromUrl }, { default: proj4 }] = await Promise.all([import('geotiff'), import('proj4')]);
  const proj = makeProjection(bbox);
  const grid = gridFor({ minX: proj.rect.minX * 10, maxX: proj.rect.maxX * 10, minY: proj.rect.minY * 10, maxY: proj.rect.maxY * 10 }, cell);
  const toLcc = proj4('EPSG:4326', EPSG3979);

  // the map corners in the mosaic's projection, with a margin
  let ex0 = Infinity; let ey0 = Infinity; let ex1 = -Infinity; let ey1 = -Infinity;
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) {
    const [lat, lon] = unproject(proj, grid.x0 + x * (grid.nx - 1) * cell, -grid.z0 - y * (grid.nz - 1) * cell);
    const [ex, ey] = toLcc.forward([lon, lat]);
    ex0 = Math.min(ex0, ex); ex1 = Math.max(ex1, ex); ey0 = Math.min(ey0, ey); ey1 = Math.max(ey1, ey);
  }
  ex0 -= 2 * cell; ey0 -= 2 * cell; ex1 += 2 * cell; ey1 += 2 * cell;

  const url = tileUrl(ex0, ey0, 'dtm');
  if (url !== tileUrl(ex1, ey1, 'dtm')) throw new Error('map area straddles two HRDEM tiles (not handled)');
  log(`Reading lidar elevation from ${url}`);
  let tiff = await fromUrl(url);
  // read at about a quarter of a grid cell (geotiff picks the matching overview level); the same
  // heights are kept for fitting the ground to the streets (fitRoads). (Reading at 4 m made the
  // file server drop the connection from GitHub's runners.)
  const res = Math.max(2, cell / 4);
  const W = Math.ceil((ex1 - ex0) / res);
  const H = Math.ceil((ey1 - ey0) / res);
  ex1 = ex0 + W * res; ey0 = ey1 - H * res;
  // read in pieces of at most TILE x TILE readings (the whole city at once is ~50 M readings)
  const band = new Float32Array(W * H);
  const TILE = 1200;
  for (let r0 = 0; r0 < H; r0 += TILE) {
    for (let c0 = 0; c0 < W; c0 += TILE) {
      const w = Math.min(TILE, W - c0); const hh = Math.min(TILE, H - r0);
      const bb = [ex0 + c0 * res, ey1 - (r0 + hh) * res, ex0 + (c0 + w) * res, ey1 - r0 * res];
      let part;
      for (let attempt = 1; ; attempt++) {
        try { [part] = await tiff.readRasters({ bbox: bb, width: w, height: hh, resampleMethod: 'nearest', fillValue: NODATA }); break; } catch (err) {
          if (attempt >= 8) throw err;
          log(`  lidar piece failed (${err.message}${err.cause ? `: ${err.cause.message || err.cause}` : ''}), retrying (${attempt})`);
          await new Promise((r) => setTimeout(r, 3000 * attempt));
          // the file server sometimes drops a connection: start again with fresh ones
          try { tiff = await fromUrl(url); } catch { /* next attempt retries */ }
        }
      }
      for (let b = 0; b < hh; b++) band.set(part.subarray(b * w, b * w + w), (r0 + b) * W + c0);
    }
  }

  const h = new Float32Array(grid.nx * grid.nz);
  const r = Math.max(1, Math.round(cell / 2 / res));
  let missing = 0;
  for (let j = 0; j < grid.nz; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const [lat, lon] = unproject(proj, grid.x0 + i * cell, -(grid.z0 + j * cell));
      const [ex, ey] = toLcc.forward([lon, lat]);
      const pc = Math.floor((ex - ex0) / res);
      const pr = Math.floor((ey1 - ey) / res);
      let sum = 0; let n = 0;
      for (let b = pr - r; b <= pr + r; b++) {
        if (b < 0 || b >= H) continue;
        for (let a = pc - r; a <= pc + r; a++) {
          if (a < 0 || a >= W) continue;
          const v = band[b * W + a];
          if (v > -1000 && v < 10000) { sum += v; n++; }
        }
      }
      h[j * grid.nx + i] = n ? sum / n : NaN;
      if (!n) missing++;
    }
  }
  log(`Elevation grid ${grid.nx} x ${grid.nz} at ${cell} m, ${missing} points without lidar data`);
  // the lidar height at a point (x, north metres): median of the 3 x 3 readings around it
  const fine = (x, north) => {
    const [lat, lon] = unproject(proj, x, north);
    const [ex, ey] = toLcc.forward([lon, lat]);
    const pc = Math.floor((ex - ex0) / res);
    const pr = Math.floor((ey1 - ey) / res);
    const v = [];
    for (let b = pr - 1; b <= pr + 1; b++) {
      if (b < 0 || b >= H) continue;
      for (let a = pc - 1; a <= pc + 1; a++) {
        if (a < 0 || a >= W) continue;
        const z = band[b * W + a];
        if (z > -1000 && z < 10000) v.push(z);
      }
    }
    if (v.length < 5) return NaN;
    v.sort((p, q) => p - q);
    return v[v.length >> 1];
  };
  // the lidar height at a point by straight-line blending of the four readings around it (for
  // the 10 m ground on steep land, scripts/terrain-fine.mjs)
  const lidar = (x, north) => {
    const [lat, lon] = unproject(proj, x, north);
    const [ex, ey] = toLcc.forward([lon, lat]);
    const fc = (ex - ex0) / res - 0.5;
    const fr = (ey1 - ey) / res - 0.5;
    const a = Math.floor(fc); const b = Math.floor(fr);
    if (a < 0 || b < 0 || a + 1 >= W || b + 1 >= H) return NaN;
    const u = fc - a; const v = fr - b;
    const q = [band[b * W + a], band[b * W + a + 1], band[(b + 1) * W + a], band[(b + 1) * W + a + 1]];
    if (q.some((z) => !(z > -1000 && z < 10000))) return NaN;
    return (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[2] * (1 - u) + q[3] * u) * v;
  };
  // raw: the heights as read, before any fitting (the 10 m ground adds what they smoothed away)
  return { ...grid, h, raw: Float32Array.from(h), fine, lidar };
}

/**
 * Fit the ground to the streets. Each grid point stands for 20 m of ground, so on a hillside, at a
 * cliff edge or at the end of a bridge over a gorge the grid is often metres above or below the
 * street running past it (at the Reversing Falls bridge the approaches read 3 to 7 m low, so the
 * bridge dipped into the ground at both ends). Read the real street height from the lidar every
 * few metres along each street (fine(x, north) -> metres, see downloadTerrain), and move the grid
 * points beside it to that height: fully within `full` m of the street's edge (3/4 of a cell, so
 * every corner of every grid triangle the street crosses is on it), fading out to `fade` m. A point near several streets follows the nearest
 * (a driveway or parking lane counts as a cell further away than it is, so a street wins). Bridges, tunnels and footpaths are
 * left out (a bridge has its own deck; the lidar is bare earth, so it reads the valley under it).
 * roads: map.json roads ({ p: [x, north, ...] dm, w, f }). Changes terrain.h in place; returns
 * the number of grid points moved.
 */
export function fitRoads(terrain, roads, fine, { step = 4, full = 0.75 * terrain.cell, fade = 1.25 * terrain.cell, dist = null, keep = null, skip = null } = {}) {
  const { nx, nz, cell, x0, z0, h } = terrain;
  const target = new Float32Array(h.length).fill(NaN);
  const weight = new Float32Array(h.length);
  // how far each grid point is from the street it was fitted to (a later call with this keeps
  // those points for whichever line is nearer, see fitRails)
  if (!dist) dist = new Float32Array(h.length).fill(Infinity);
  terrain.fitDist = dist;
  for (const r of roads) {
    const f = r.f || 0;
    if ((f & (2 | 4 | 8) && !keep) || r.p.length < 4) continue;
    // points every `step` m along the street, with their lidar heights
    const pts = [];
    for (let i = 0; i < r.p.length; i += 2) {
      const q = [r.p[i] / 10, r.p[i + 1] / 10];
      const p = pts[pts.length - 1];
      if (p) {
        const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step);
        for (let k = 1; k < n; k++) pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
      }
      pts.push(q);
    }
    let raw = pts.map(([x, y]) => fine(x, y));
    // only the points that pass `keep` (see fitRails)
    if (keep) raw = raw.map((y, k) => (keep(r, pts[k][0], pts[k][1], y) ? y : NaN));
    // a running median of 5 (20 m) along the street: a culvert, a parked truck's shadow or the
    // edge of a retaining wall is not the street
    const ys = raw.map((_, i) => {
      const w = raw.slice(Math.max(0, i - 2), i + 3).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
      return w.length ? w[w.length >> 1] : NaN;
    });
    const hw = r.w / 2;
    const reach = hw + fade;
    // a driveway or parking-lot lane gives way to a street within a cell of it
    const minor = r.k === 'service' || r.k === 'track' ? cell : 0;
    for (let k = 0; k < pts.length; k++) {
      const y = ys[k];
      if (Number.isNaN(y) || Number.isNaN(raw[k])) continue;
      const x = pts[k][0]; const z = -pts[k][1];
      const i0 = Math.max(0, Math.ceil((x - reach - x0) / cell)); const i1 = Math.min(nx - 1, Math.floor((x + reach - x0) / cell));
      const j0 = Math.max(0, Math.ceil((z - reach - z0) / cell)); const j1 = Math.min(nz - 1, Math.floor((z + reach - z0) / cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(x0 + i * cell - x, z0 + j * cell - z);
          if (d > reach) continue;
          const o = j * nx + i;
          if (skip?.[o]) continue;
          const w = d <= hw + full ? 1 : (reach - d) / (fade - full);
          // the nearest street wins (between two at different heights, each keeps its side)
          if (d + minor < dist[o]) { dist[o] = d + minor; target[o] = y; weight[o] = w; }
        }
      }
    }
  }
  let moved = 0;
  for (let o = 0; o < h.length; o++) {
    if (Number.isNaN(target[o]) || Number.isNaN(h[o])) continue;
    const d = weight[o] * (target[o] - h[o]);
    if (Math.abs(d) > 0.05) moved++;
    h[o] += d;
  }
  return moved;
}

/**
 * Fit the ground to the railway track too, after the streets (fitRoads) and the water: the 20 m
 * grid reads a track on a ledge or an embankment metres too low or high (at the Reversing Falls
 * the track west of the truss read 4 to 16 m low), so the trains ran into the ground or floated.
 * A grid point stays with a street that is nearer than the track, and the harbour floor is left
 * alone. A railway bridge counts only where the lidar's bare earth is the track itself (an old
 * trestle since filled in, like the approach at the Reversing Falls, rebuilt as an earth embankment
 * in 2022): there the ground is raised to it; over a river or a street it is left alone.
 * rails: traffic.json rail ({ p: [x, north, ...] dm, b: bridge }); decks: sampled rail decks
 * (traffic.json decks, see sampleDecks). Changes terrain.h in place; returns grid points moved.
 */
export function fitRails(terrain, rails, fine, decks = [], { seabed = null, full, fade } = {}) {
  const deckY = (x, north) => {
    let best = null; let bd = 6;
    for (const d of decks) {
      for (let i = 2; i < d.p.length; i += 2) {
        const ax = d.p[i - 2] / 10; const ay = d.p[i - 1] / 10; const bx = d.p[i] / 10; const by = d.p[i + 1] / 10;
        const dx = bx - ax; const dy = by - ay; const l2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (north - ay) * dy) / l2));
        const dd = Math.hypot(x - ax - dx * t, north - ay - dy * t);
        if (dd < bd) { bd = dd; best = (d.h[i / 2 - 1] + (d.h[i / 2] - d.h[i / 2 - 1]) * t) / 10; }
      }
    }
    return best;
  };
  const lines = rails.map((r) => ({ p: r.p, w: 4, k: r.s ? 'service' : 'rail', f: r.b ? 2 : 0 }));
  return fitRoads(terrain, lines, fine, {
    ...(full != null ? { full, fade } : {}),
    dist: terrain.fitDist,
    skip: seabed,
    keep: (r, x, north, y) => {
      if (!r.f) return true;
      const d = deckY(x, north);
      return d != null && Math.abs(d - y) < 1.5;
    },
  });
}

/** Even-odd scanline fill of polygons on the grid. rings: arrays of [x, worldZ]. Calls fn(index). */
export function fillRings(grid, rings, fn) {
  let zMin = Infinity; let zMax = -Infinity;
  for (const ring of rings) for (const p of ring) { zMin = Math.min(zMin, p[1]); zMax = Math.max(zMax, p[1]); }
  const j0 = Math.max(0, Math.ceil((zMin - grid.z0) / grid.cell));
  const j1 = Math.min(grid.nz - 1, Math.floor((zMax - grid.z0) / grid.cell));
  for (let j = j0; j <= j1; j++) {
    const z = grid.z0 + j * grid.cell;
    const xs = [];
    for (const ring of rings) {
      for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
        const [ax, az] = ring[m]; const [bx, bz] = ring[k];
        if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - grid.x0) / grid.cell));
      const i1 = Math.min(grid.nx - 1, Math.floor((xs[k + 1] - grid.x0) / grid.cell));
      for (let i = i0; i <= i1; i++) fn(j * grid.nx + i);
    }
  }
}

/** Decimetre flat [x, north, ...] -> [[x, worldZ], ...] in metres. */
const ringXZ = (flat) => {
  const out = [];
  for (let k = 0; k < flat.length; k += 2) out.push([flat[k] / 10, -flat[k + 1] / 10]);
  return out;
};

function percentile(values, q) {
  if (!values.length) return NaN;
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

/**
 * Give every water area its surface height and dig the ground under it, so water lies flat and
 * the shore rises out of it:
 *  - sea, harbour and tidal river (lowest lidar ground in it near sea level): y = 0 (mean water)
 *    The ones `tidal(item)` says rise and fall with the tide get t = 1, and the ground under them
 *    becomes the real seabed: `bed` (heights from the CHS soundings, NaN where none), with gaps
 *    between soundings filled smoothly from the soundings around them. Without any soundings the
 *    floor is put at `floor`, below the lowest tide, so no made-up banks ever show.
 *  - lakes and ponds: the lidar water surface (a low percentile of the heights inside)
 *  - narrow streams running downhill (heights inside spread more than `slopeSpread`): d = 1,
 *    drawn on the ground instead of flat
 * Holes (islands) are left alone. Missing lidar heights become sea level first.
 * Sets w.y, w.d or w.t on each water item, and changes terrain.h in place. Returns counts and
 * `seabed`: the grid points now on the seabed (Uint8Array, 1 = sounding, 2 = filled between).
 */
export function fitWater(terrain, water, { below = 1.5, slopeSpread = 4, seaLevel = 1.5, bed = null, tidal = () => false, floor = -6 } = {}) {
  const { h } = terrain;
  for (let k = 0; k < h.length; k++) if (Number.isNaN(h[k])) h[k] = 0;
  const stats = { sea: 0, tidal: 0, lakes: 0, streams: 0, soundings: 0, filled: 0 };
  const seabed = new Uint8Array(h.length);
  for (const w of water) {
    const rings = [ringXZ(w.p), ...(w.h || []).map(ringXZ)];
    const idx = [];
    fillRings(terrain, rings, (i) => idx.push(i));
    const vals = idx.map((i) => h[i]);
    const low = percentile(vals, 0.1);
    const high = percentile(vals, 0.9);
    let level;
    if (!idx.length) { w.d = 1; stats.streams++; continue; } // too small to sample: lies on the ground
    if (low < seaLevel) { level = 0; stats.sea++; } // sea, harbour, tidal river
    else if (high - low > slopeSpread) { w.d = 1; stats.streams++; continue; }
    else { level = Math.round(low * 10) / 10; stats.lakes++; }
    if (level) w.y = level;
    if (level === 0 && tidal(w)) {
      w.t = 1;
      stats.tidal++;
      for (const i of idx) seabed[i] = 2;
      continue;
    }
    for (const i of idx) if (h[i] > level - below) h[i] = level - below;
  }
  // the seabed under the tidal water: soundings where there are some, smooth fill between
  const todo = [];
  for (let k = 0; k < h.length; k++) {
    if (!seabed[k]) continue;
    if (bed && !Number.isNaN(bed[k])) { h[k] = bed[k]; seabed[k] = 1; stats.soundings++; } else todo.push(k);
  }
  stats.filled = fillBetween(terrain, seabed, todo, floor);
  return { ...stats, seabed };
}

/**
 * Fill grid points `todo` (seabed = 2) smoothly from the seabed soundings around them (seabed = 1):
 * repeated averaging of seabed neighbours (a Laplace fill), so a gap takes the shape of the
 * soundings at its edges. Points with no sounding anywhere in their patch get `floor`.
 * Returns how many points were filled from soundings.
 */
export function fillBetween(terrain, seabed, todo, floor) {
  const { h, nx } = terrain;
  if (!todo.length) return 0;
  // which gaps touch soundings: spread out from the soundings through the gap points
  const reach = new Uint8Array(h.length);
  let front = [];
  for (const k of todo) {
    const i = k % nx;
    for (const n of [k - 1, k + 1, k - nx, k + nx]) {
      if (n < 0 || n >= h.length || (Math.abs((n % nx) - i) > 1)) continue;
      if (seabed[n] === 1) { reach[k] = 1; front.push(k); break; }
    }
  }
  while (front.length) {
    const next = [];
    for (const k of front) {
      const i = k % nx;
      for (const n of [k - 1, k + 1, k - nx, k + nx]) {
        if (n < 0 || n >= h.length || (Math.abs((n % nx) - i) > 1)) continue;
        if (seabed[n] === 2 && !reach[n]) { reach[n] = 1; next.push(n); }
      }
    }
    front = next;
  }
  const live = todo.filter((k) => reach[k]);
  for (const k of todo) h[k] = floor;
  // start from the mean of the soundings, then relax
  let sum = 0; let n = 0;
  for (let k = 0; k < h.length; k++) if (seabed[k] === 1) { sum += h[k]; n++; }
  for (const k of live) h[k] = n ? sum / n : floor;
  for (let it = 0; it < 400; it++) {
    let change = 0;
    for (const k of live) {
      const i = k % nx;
      let s = 0; let c = 0;
      for (const m of [k - 1, k + 1, k - nx, k + nx]) {
        if (m < 0 || m >= h.length || (Math.abs((m % nx) - i) > 1) || !seabed[m]) continue;
        if (seabed[m] === 2 && !reach[m]) continue;
        s += h[m]; c++;
      }
      if (!c) continue;
      const v = h[k] + 1.6 * (s / c - h[k]); // over-relaxed Gauss-Seidel
      change = Math.max(change, Math.abs(v - h[k]));
      h[k] = v;
    }
    if (change < 0.01) break;
  }
  return live.length;
}

/** Run-length list of a 0/1 mask: [start, length, start, length, ...] of the runs of 1s. */
export function maskRuns(mask) {
  const out = [];
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue;
    const a = k;
    while (k < mask.length && mask[k]) k++;
    out.push(a, k - a);
  }
  return out;
}

/** Heights as little-endian Int16 decimetres, the app's terrain.bin. */
export function encodeHeights(h) {
  const buf = Buffer.alloc(h.length * 2);
  for (let k = 0; k < h.length; k++) buf.writeInt16LE(Math.max(-32000, Math.min(32000, Math.round(h[k] * 10))), k * 2);
  return buf;
}

/**
 * The app's terrain.json: the same Int16 heights, written as text (base64) inside a plain JSON
 * file. Strict work networks sometimes refuse files labelled "binary" (.bin is sent as
 * application/octet-stream); a .json file is ordinary page data, like map.json.
 */
export function encodeHeightsJson(h) {
  return JSON.stringify({ format: 'int16le-base64', i16: encodeHeights(h).toString('base64') });
}

/**
 * The same, packed smaller (Dec 12, the whole city): each height as the change from the one
 * before it, low bytes first then high bytes (most high bytes are 0 or 255), so the file
 * compresses to about 80 % of the plain one on the way to the phone.
 */
export function encodeHeightsDeltaJson(h, extra = {}) {
  return JSON.stringify({ format: 'int16-delta-split-base64', i16: deltaBase64(h), ...extra });
}

/** Heights (metres) as decimetre steps from the one before, low bytes then high bytes, base64. */
export function deltaBase64(h) {
  const n = h.length;
  const out = Buffer.alloc(n * 2);
  let prev = 0;
  for (let k = 0; k < n; k++) {
    const v = Math.max(-32000, Math.min(32000, Math.round(h[k] * 10)));
    const d = (v - prev) & 0xffff;
    prev = v;
    out[k] = d & 0xff;
    out[n + k] = d >> 8;
  }
  return out.toString('base64');
}

/**
 * Bridge deck heights, measured: the lidar surface model (DSM, which keeps bridges, unlike the
 * bare-earth model) read along each bridge's centre line. lines: [{ pts: [[x, north], ...] metres,
 * kind, hw }]. Returns [{ k: kind, w: hw, p: [x, north, ...] decimetres every ~step m, h: [deck
 * height dm, ...] }]. Where the DSM has no reading, or reads below the ground, the deck runs
 * straight between its neighbours (or meets the ground at an end).
 */
export async function sampleDecks(bbox, lines, terrain, { step = 8, log = console.log, retries = 8, retryWait = 3000, openTiff = null } = {}) {
  if (!lines.length) return [];
  const [{ fromUrl }, { default: proj4 }] = await Promise.all([import('geotiff'), import('proj4')]);
  const open = openTiff || fromUrl;
  const proj = makeProjection(bbox);
  const toLcc = proj4('EPSG:4326', EPSG3979);
  const tiffs = new Map();
  const out = [];
  const groundAt = (x, north) => sampleGrid(terrain, x, -north);
  for (const line of lines) {
    // points every `step` metres along the line
    const pts = [];
    for (let i = 0; i < line.pts.length; i++) {
      const q = line.pts[i];
      const p = pts[pts.length - 1];
      if (p) {
        const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step);
        for (let k = 1; k < n; k++) pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
      }
      pts.push(q);
    }
    const lcc = pts.map(([x, y]) => { const [lat, lon] = unproject(proj, x, y); return toLcc.forward([lon, lat]); });
    let ex0 = Infinity; let ey0 = Infinity; let ex1 = -Infinity; let ey1 = -Infinity;
    for (const [ex, ey] of lcc) { ex0 = Math.min(ex0, ex); ex1 = Math.max(ex1, ex); ey0 = Math.min(ey0, ey); ey1 = Math.max(ey1, ey); }
    ex0 = Math.floor(ex0 / 2) * 2 - 6; ey0 = Math.floor(ey0 / 2) * 2 - 6; ex1 = Math.ceil(ex1 / 2) * 2 + 6; ey1 = Math.ceil(ey1 / 2) * 2 + 6;
    const url = tileUrl(ex0, ey0, 'dsm');
    const W = Math.round((ex1 - ex0) / 2);
    const H = Math.round((ey1 - ey0) / 2);
    // The file server sometimes drops a request from GitHub's runners ("fetch failed"). One failed
    // read used to lose every bridge's height, so the overpasses were drawn flat on the ground:
    // retry each read, reopening the file, before giving up.
    let band;
    for (let attempt = 1; ; attempt++) {
      try {
        if (!tiffs.has(url)) tiffs.set(url, await open(url));
        [band] = await tiffs.get(url).readRasters({ bbox: [ex0, ey0, ex1, ey1], width: W, height: H, resampleMethod: 'nearest', fillValue: NODATA });
        break;
      } catch (err) {
        if (attempt >= retries) throw err;
        log(`  bridge lidar read failed (${err.message}${err.cause ? `: ${err.cause.message || err.cause}` : ''}), retrying (${attempt})`);
        tiffs.delete(url);
        await new Promise((r) => setTimeout(r, retryWait * attempt));
      }
    }
    // median of the 3 x 3 lidar cells (6 m) at each point: the deck, not a lamp post or the water beside it
    const hs = lcc.map(([ex, ey], i) => {
      const c = Math.floor((ex - ex0) / 2);
      const r = Math.floor((ey1 - ey) / 2);
      const v = [];
      for (let b = r - 1; b <= r + 1; b++) for (let a = c - 1; a <= c + 1; a++) {
        const z = band[b * W + a];
        if (b >= 0 && b < H && a >= 0 && a < W && z > -1000 && z < 10000) v.push(z);
      }
      if (v.length < 5) return NaN;
      v.sort((p, q) => p - q);
      const z = v[v.length >> 1];
      const g = groundAt(pts[i][0], pts[i][1]);
      return z < g + 0.3 ? NaN : z;
    });
    // ends with no reading sit on the ground; gaps filled in a straight line; a light running
    // median for noise. (An end can be in mid-air: OSM often splits one bridge into pieces.)
    if (Number.isNaN(hs[0])) hs[0] = groundAt(pts[0][0], pts[0][1]);
    if (Number.isNaN(hs[hs.length - 1])) hs[hs.length - 1] = groundAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    let missing = 0;
    for (let i = 1; i < hs.length - 1; i++) {
      if (!Number.isNaN(hs[i])) continue;
      missing++;
      let j = i + 1;
      while (Number.isNaN(hs[j])) j++;
      const a = hs[i - 1];
      hs[i] = a + (hs[j] - a) / (j - i + 1);
    }
    const sm = hs.map((h, i) => {
      if (i === 0 || i === hs.length - 1) return h;
      const w = hs.slice(Math.max(0, i - 2), i + 3).sort((p, q) => p - q);
      return w[w.length >> 1];
    });
    // A railway is never humped: its deck runs straight between the track heights at its ends.
    // (Over a through truss, like the Reversing Falls rail bridge, the surface model reads the
    // top of the truss, 7 m above the rails.) Each end takes the bare-earth height of the track
    // just beyond the bridge; an end in mid-air (OSM splits a bridge) keeps its deck reading.
    if (line.kind === 'rail' && terrain.fine && pts.length > 1) {
      const endY = (k, dir) => {
        const p = pts[k]; const q = pts[k - dir];
        const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
        const v = [6, 10, 14, 18].map((d) => terrain.fine(p[0] + ((p[0] - q[0]) * d) / l, p[1] + ((p[1] - q[1]) * d) / l)).filter((y) => !Number.isNaN(y)).sort((a, b) => a - b);
        const y = v.length ? v[v.length >> 1] : NaN;
        const meas = Number.isNaN(hs[k]) ? sm[k] : hs[k];
        return Number.isNaN(y) || y < meas - 3 ? meas : y;
      };
      const n = pts.length;
      const y0 = endY(0, -1); const y1 = endY(n - 1, 1);
      const cum = [0];
      for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      for (let i = 0; i < n; i++) sm[i] = y0 + ((y1 - y0) * cum[i]) / (cum[n - 1] || 1);
    }
    out.push({
      k: line.kind, w: Math.round(line.hw * 10) / 10,
      p: pts.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]),
      h: sm.map((h) => Math.round(h * 10)),
      missing,
    });
  }
  log(`Bridge decks from the lidar surface model: ${out.length} bridges, highest ${Math.max(...out.map((d) => Math.max(...d.h) / 10)).toFixed(0)} m`);
  return out.map(({ missing, ...d }) => d);
}

/** Height of the terrain grid at world (x, z) (same triangles as the app's ground.heightAt). */
export function sampleGrid(t, x, z) {
  let fx = Math.max(0, Math.min(t.nx - 1.0001, (x - t.x0) / t.cell));
  let fz = Math.max(0, Math.min(t.nz - 1.0001, (z - t.z0) / t.cell));
  const i = Math.floor(fx); const j = Math.floor(fz);
  const u = fx - i; const v = fz - j;
  const o = j * t.nx + i;
  const h = t.h;
  if (u >= v) return h[o] + u * (h[o + 1] - h[o]) + v * (h[o + t.nx + 1] - h[o + 1]);
  return h[o] + v * (h[o + t.nx] - h[o]) + u * (h[o + t.nx + 1] - h[o + t.nx]);
}

/**
 * Buildings on a cliff edge, kept at their real height. A building's height (z) counts from the
 * lowest ground it stands on, and the app stands it on the 20 m grid. Where a building steps down
 * a cliff (the Reversing Falls restaurant: its top floor at Bridge Road, the rest down the rock to
 * the river) or the grid averages a cliff top with the gorge below, its roof ended up metres under
 * the street beside it. Each building's roof height measured by the lidar surface model
 * (b._roofY, metres above sea level, from measureRoofs) says where the roof really is: where the
 * grid would put it more than `over` m lower, the ground it counts from is stored as `gy`
 * (decimetres) = roof - z, and the app puts the roof there and runs the walls down to the grid.
 * Only where some corner of the building really stands on ground that high (fine(x, north): lidar
 * bare earth), so a tree over a house doesn't lift it. Most buildings carry nothing extra. Removes _roofY. Returns how many buildings got a `gy`.
 */
export function groundUnderBuildings(buildings, terrain, fine, { over = 1.5 } = {}) {
  let n = 0;
  for (const b of buildings) {
    const roofY = b._roofY;
    delete b._roofY;
    delete b.gy;
    const p = b.p;
    if (roofY == null || !p || p.length < 6) continue;
    let grid = Infinity; let high = -Infinity; let cx = 0; let cy = 0;
    const k = p.length / 2;
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i] / 10; const north = p[i + 1] / 10;
      cx += x / k; cy += north / k;
      grid = Math.min(grid, sampleGrid(terrain, x, -north));
      const y = fine(x, north);
      if (!Number.isNaN(y)) high = Math.max(high, y);
    }
    grid = Math.min(grid, sampleGrid(terrain, cx, -cy));
    const z = Math.max((b.m || 0) + 2, b.z || 8);
    const g = roofY - z;
    if (!Number.isFinite(grid) || g - grid <= over) continue;
    // the building must really reach ground that high (a tree over a house on flat ground reads
    // as a taller roof, but no corner of the house stands up there)
    if (!(g <= high + 0.5)) continue;
    b.gy = Math.round(g * 10);
    n++;
  }
  return n;
}
