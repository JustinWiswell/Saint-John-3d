// Build side of the finer ground on steep land (see src/terrain-fine.js): works out which 160 m
// tiles of the 20 m ground need their own 10 m grid, and the heights of those 10 m grids.
import { fillRings, fitRoads, fitRails } from './terrain.mjs';
import { blocks } from '../src/terrain-tiers.js';
import { TILE, SIDE, PER, tileDims } from '../src/terrain-fine.js';

/** Height on a 20 m grid h at grid coordinates (fx, fz), on the (0,0)-(1,1) triangles. */
function interp(h, nx, nz, fx, fz) {
  if (fx > nx - 1.0001) fx = nx - 1.0001; if (fz > nz - 1.0001) fz = nz - 1.0001;
  const i = Math.floor(fx); const j = Math.floor(fz);
  const u = fx - i; const v = fz - j;
  const o = j * nx + i;
  const a = h[o]; const b = h[o + 1]; const c = h[o + nx]; const d = h[o + nx + 1];
  if ([a, b, c, d].some(Number.isNaN)) return NaN;
  if (u >= v) return a + u * (b - a) + v * (d - b);
  return a + v * (c - a) + u * (d - c);
}

/**
 * The patches. grid: { x0, z0, cell, nx, nz }; h: the finished 20 m heights (coarse blocks
 * already filled, as the app gets them; changed in place where a 20 m point lies inside patches);
 * raw: the 20 m heights as first read from the lidar (before any fitting); lidar(x, north): the
 * lidar's bare-earth height there, read at ~10 m; fine(x, north): the lidar height for fitting to
 * streets (see fitRoads); steps: the blocks' tiers (only full-detail blocks get patches);
 * roads (map.json roads), water (map.json water, after fitWater set y/t/d on them), rails and
 * decks (traffic.json, optional); avoid: [[minX, minZ, maxX, maxZ], ...] world boxes to leave
 * alone (level decks, which the app flattens on the 20 m grid). A tile becomes a patch where
 * at least `count` of its 10 m points differ from the 20 m ground by more than `over` m.
 * Returns { tiles: [tile index, ...] ascending, vals: Float32Array (PER per tile), stats }.
 */
export function finePatches(grid, h, raw, { lidar, fine, steps, roads = [], water = [], rails = null, decks = [], avoid = [], over = 3, count = 8, log = () => {} }) {
  const { nx, nz, cell } = grid;
  const { tnx, tnz } = tileDims(nx, nz);
  // the 10 m grid covers the full-detail blocks only
  let ci0 = Infinity; let cj0 = Infinity; let ci1 = -1; let cj1 = -1;
  for (const b of blocks(nx, nz)) {
    if (steps[b.k] !== 1) continue;
    ci0 = Math.min(ci0, b.bi); cj0 = Math.min(cj0, b.bj); ci1 = Math.max(ci1, b.i1); cj1 = Math.max(cj1, b.j1);
  }
  if (ci1 < 0) return { tiles: [], vals: new Float32Array(0), stats: { tiles: 0 } };
  // whole tiles only
  ci0 = Math.ceil(ci0 / TILE) * TILE; cj0 = Math.ceil(cj0 / TILE) * TILE;
  ci1 = Math.min(Math.floor(ci1 / TILE), tnx) * TILE; cj1 = Math.min(Math.floor(cj1 / TILE), tnz) * TILE;
  const G = { x0: grid.x0 + ci0 * cell, z0: grid.z0 + cj0 * cell, cell: cell / 2, nx: 2 * (ci1 - ci0) + 1, nz: 2 * (cj1 - cj0) + 1 };
  const N = G.nx * G.nz;
  const base = new Float32Array(N); // the 20 m ground at each 10 m point
  G.h = new Float32Array(N);
  const detail = new Float32Array(N);
  for (let j = 0; j < G.nz; j++) {
    for (let i = 0; i < G.nx; i++) {
      const o = j * G.nx + i;
      const fx = ci0 + i / 2; const fz = cj0 + j / 2;
      const b = interp(h, nx, nz, fx, fz);
      const r = interp(raw, nx, nz, fx, fz);
      const l = lidar(G.x0 + i * G.cell, -(G.z0 + j * G.cell));
      base[o] = b;
      // what the lidar shows that the 20 m grid smoothed away (cliff tops and feet)
      detail[o] = Number.isNaN(l) || Number.isNaN(r) ? 0 : l - r;
      G.h[o] = b + detail[o];
    }
  }
  // water: tidal water keeps its harbour floor (only ever deeper by the lidar's sharper shore),
  // lakes, ponds and the river above the falls stay 1.5 m under their surface, as on the 20 m grid
  const seabed = new Uint8Array(N);
  const ringXZ = (flat) => { const out = []; for (let k = 0; k < flat.length; k += 2) out.push([flat[k] / 10, -flat[k + 1] / 10]); return out; };
  for (const w of water) {
    if (w.d) continue;
    const rings = [ringXZ(w.p), ...(w.h || []).map(ringXZ)];
    if (w.t) fillRings(G, rings, (o) => { G.h[o] = base[o] + Math.min(0, detail[o]); seabed[o] = 1; });
    else { const y = (w.y || 0) - 1.5; fillRings(G, rings, (o) => { if (G.h[o] > y) G.h[o] = y; }); }
  }
  // streets and the railway sit on their own lidar heights, as on the 20 m grid
  const fitted = fitRoads(G, roads, fine, { full: 0.75 * cell, fade: 1.25 * cell });
  if (rails) fitRails(G, rails, fine, decks, { seabed, full: 0.75 * cell, fade: 1.25 * cell });

  // which tiles need their 10 m grid
  const lt = (ci1 - ci0) / TILE;
  const ltz = (cj1 - cj0) / TILE;
  const patch = new Uint8Array(tnx * tnz);
  const tiles = [];
  for (let tj = 0; tj < ltz; tj++) {
    for (let ti = 0; ti < lt; ti++) {
      const gi = ci0 / TILE + ti; const gj = cj0 / TILE + tj;
      // every cell of the tile in a full-detail block (blocks are a whole number of tiles)
      const bi = Math.floor((gi * TILE) / 48); const bj = Math.floor((gj * TILE) / 48);
      const nbx = Math.ceil((nx - 1) / 48);
      if (steps[bj * nbx + bi] !== 1) continue;
      const x0 = grid.x0 + gi * TILE * cell; const z0 = grid.z0 + gj * TILE * cell;
      const x1 = x0 + TILE * cell; const z1 = z0 + TILE * cell;
      if (avoid.some((a) => x1 >= a[0] && x0 <= a[2] && z1 >= a[1] && z0 <= a[3])) continue;
      let n = 0;
      for (let j = 0; j < SIDE && n < count; j++) {
        for (let i = 0; i < SIDE; i++) {
          const o = (tj * 2 * TILE + j) * G.nx + ti * 2 * TILE + i;
          if (Math.abs(G.h[o] - base[o]) > over && ++n >= count) break;
        }
      }
      if (n < count) continue;
      patch[gj * tnx + gi] = 1;
      tiles.push(gj * tnx + gi);
    }
  }
  tiles.sort((a, b) => a - b);
  // A 10 m point keeps its own height only where every 20 m cell touching it is in a patch;
  // elsewhere it lies on the 20 m ground, so the patch meets ordinary ground without a crack.
  const inPatch = (ci, cj) => {
    if (ci < 0 || cj < 0) return false;
    const ti = Math.floor(ci / TILE); const tj = Math.floor(cj / TILE);
    return ti < tnx && tj < tnz && patch[tj * tnx + ti] === 1;
  };
  const free = (fi, fj) => { // global 10 m indices
    const ci = fi >> 1; const cj = fj >> 1;
    const ex = fi & 1; const ez = fj & 1;
    if (ex && ez) return inPatch(ci, cj);
    if (ex) return inPatch(ci, cj) && inPatch(ci, cj - 1);
    if (ez) return inPatch(ci, cj) && inPatch(ci - 1, cj);
    return inPatch(ci, cj) && inPatch(ci - 1, cj) && inPatch(ci, cj - 1) && inPatch(ci - 1, cj - 1);
  };
  const vals = new Float32Array(tiles.length * PER);
  let moved = 0; let maxUp = 0; let maxDown = 0;
  tiles.forEach((t, p) => {
    const gi = t % tnx; const gj = Math.floor(t / tnx);
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const fi = gi * 2 * TILE + i; const fj = gj * 2 * TILE + j;
        const o = (fj - 2 * cj0) * G.nx + (fi - 2 * ci0);
        let v = free(fi, fj) ? G.h[o] : base[o];
        if (Number.isNaN(v)) v = base[o];
        vals[p * PER + j * SIDE + i] = v;
        const d = v - base[o];
        if (Math.abs(d) > 0.5) moved++;
        if (d > maxUp) maxUp = d; if (d < maxDown) maxDown = d;
        // a 20 m point inside the patches takes its 10 m height too (the app colours and shades
        // the ground from the 20 m grid; no ordinary cell touches this point)
        if (!(fi & 1) && !(fj & 1) && free(fi, fj)) h[(fj >> 1) * nx + (fi >> 1)] = v;
      }
    }
  });
  const stats = { tiles: tiles.length, of: lt * ltz, points: tiles.length * PER, moved, maxUp, maxDown, fitted };
  log(`Finer ground on steep land: ${tiles.length} of ${lt * ltz} tiles (${TILE * cell} m) at ${cell / 2} m, ${moved} points moved > 0.5 m (up to +${maxUp.toFixed(1)} / ${maxDown.toFixed(1)} m)`);
  return { tiles, vals, stats };
}
