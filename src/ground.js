import {grade} from './street-fit.js';
// The shape of the ground: real heights from lidar (public/data/terrain.json, made at build time
// by scripts/terrain.mjs), shared by everything that stands on it.
//
// The heights are a regular grid. The ground mesh is drawn from the same grid split into the
// same triangles that heightAt() interpolates, so anything placed with heightAt() sits exactly
// on the drawn ground. Without the file (older data) the ground is flat at y = 0.
//
// Bridges: the ground model is bare earth (bridges removed). Deck heights come with the data,
// measured from the lidar surface model (see sampleDecks in scripts/terrain.mjs); without them
// a deck runs straight from one end to the other. deckAt() finds a road or rail deck under a point.
import { fetchOnce } from './prefetch.js';
import * as THREE from 'three';
import { SUN } from './look.js';
import { blocks, eachStored, fillCoarse, storedCount } from './terrain-tiers.js';

const DECK_CELL = 40;
const RAMP = 0.07; // steepest climb onto a bridge (7 %)

/**
 * The Int16 height grid from a terrain file: terrain.json (base64 text inside JSON, so strict
 * networks that turn away "binary" files still let it through) or an older terrain.bin.
 */
async function heightsFrom(res, url) {
  if (!/\.json(\?|$)/.test(url)) return new Int16Array(await res.arrayBuffer());
  const j = await res.json();
  let bytes;
  if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(j.i16); // built in (Safari 18.2+), much faster
  else {
    const s = atob(j.i16);
    bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  }
  if (j.format === 'int16-delta-split-base64') {
    // change from the previous height, low bytes then high bytes (encodeHeightsDeltaJson)
    const n = bytes.length >> 1;
    const out = new Int16Array(n);
    let v = 0;
    for (let k = 0; k < n; k++) { v = (v + (bytes[k] | (bytes[n + k] << 8))) & 0xffff; out[k] = v; }
    return out;
  }
  // little-endian Int16, as written by scripts/terrain.mjs (every phone is little-endian)
  return new Int16Array(bytes.buffer);
}

const PATCH_N = 5; // a cut cell (ground.cellPatch) is drawn as PATCH_N x PATCH_N squares (4 m)

export const ground = {
  ready: false,
  x0: 0, z0: 0, cell: 20, nx: 0, nz: 0,
  h: null,
  decks: new Map(), // grid key -> [deck segment]
  deckId: 0,
  levels: [], // level paved areas: [{ name, pts: [[x, z], ...], y, box }]

  /** Load the height grid described by meta = map.json "terrain". */
  async load(url, meta) {
    const res = await fetchOnce(url);
    if (!res.ok) throw new Error(`terrain ${res.status}`);
    const raw = await heightsFrom(res, url);
    const { nx, nz } = meta;
    const k = meta.scale || 0.1;
    const h = new Float32Array(nx * nz);
    // tiered grid (src/terrain-tiers.js): each block keeps every 1st, 2nd or 4th point
    const steps = meta.steps ? Uint8Array.from(atob(meta.steps), (c) => c.charCodeAt(0)) : null;
    if (steps) {
      if (raw.length !== storedCount(nx, nz, steps, meta.block)) throw new Error('terrain size mismatch');
      eachStored(nx, nz, steps, (g, f) => { h[g] = raw[f] * k; }, meta.block);
      fillCoarse(h, nx, nz, steps, meta.block);
    } else {
      if (raw.length !== nx * nz) throw new Error('terrain size mismatch');
      for (let i = 0; i < raw.length; i++) h[i] = raw[i] * k;
    }
    // grid points on the seabed under the tidal water (from the CHS soundings or filled between them)
    const runsOf = (runs = []) => {
      const m = new Uint8Array(nx * nz);
      for (let r = 0; r + 1 < runs.length; r += 2) m.fill(1, runs[r], runs[r] + runs[r + 1]);
      return m;
    };
    const seabed = runsOf(meta.seabed);
    // grid points outside the city limits (the ground there is greyed)
    const outside = meta.outside ? runsOf(meta.outside) : null;
    const flip = shoreDiagonals(h, seabed, nx, nz);
    // coarse blocks are drawn without shore diagonals: their cells stay split the usual way
    if (steps) for (const b of blocks(nx, nz, meta.block)) if (steps[b.k] > 1) for (let j = b.bj; j < b.j1; j++) flip.fill(0, j * nx + b.bi, j * nx + b.i1);
    Object.assign(this, { x0: meta.x0, z0: meta.z0, cell: meta.cell, nx, nz, h, seabed, flip, steps, block: meta.block, outside, ready: true });
  },

  /** Ground height at (x, z), on the same triangles the ground mesh draws. */
  heightAt(x, z) {
    if (!this.ready) return 0;
    const { nx, nz, cell, h } = this;
    let fx = (x - this.x0) / cell;
    let fz = (z - this.z0) / cell;
    fx = fx < 0 ? 0 : fx > nx - 1.0001 ? nx - 1.0001 : fx;
    fz = fz < 0 ? 0 : fz > nz - 1.0001 ? nz - 1.0001 : fz;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const o = j * nx + i;
    // level paved areas (the terminal deck), only looked for in the grid cells they touch
    if (this.levelCell?.[o]) {
      const y = this.levelAt(x, z);
      if (y != null) return y;
      if (this.cutCell?.[o]) return this.patchHeight(o, u, v);
    }
    const h00 = h[o];
    const h11 = h[o + nx + 1];
    // each cell is split along its (0,0)-(1,1) diagonal, or (1,0)-(0,1) on some shore cells
    if (this.flip?.[o]) {
      const h10 = h[o + 1]; const h01 = h[o + nx];
      if (u + v <= 1) return h00 + u * (h10 - h00) + v * (h01 - h00);
      return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
    }
    if (u >= v) return h00 + u * (h[o + 1] - h00) + v * (h11 - h[o + 1]);
    return h00 + v * (h[o + nx] - h00) + u * (h11 - h[o + nx]);
  },

  /**
   * world.js raiseAbove's work, done here where the grid is at hand: for each triangle (idx into
   * pos, x/y/z), how far its corners must go up so that every sample point W (barycentric u, v)
   * is at least `clear` above the ground. Returns the lift per corner (Float32Array of nv).
   * Same result as sampling heightAt() at every point, only faster: most triangles of a road or
   * park lie inside one triangle of the ground, where the ground is flat, so the gap is linear
   * across the triangle and the samples follow from the three corners alone.
   */
  liftOver(pos, idx, ni, nv, clear, W) {
    const up = new Float32Array(nv);
    if (!this.ready) return up;
    const { nx, nz, cell, h, flip, levelCell, x0, z0 } = this;
    const maxX = nx - 1.0001; const maxZ = nz - 1.0001;
    const nw = W.length;
    const wu = new Float64Array(nw); const wv = new Float64Array(nw);
    for (let k = 0; k < nw; k++) { wu[k] = W[k][0]; wv[k] = W[k][1]; }
    // ground under one point: height, and which ground triangle (-1 if a level area or off the grid)
    let tri = -1;
    const hAt = (x, z) => {
      let fx = (x - x0) / cell;
      let fz = (z - z0) / cell;
      let edge = false;
      if (fx < 0) { fx = 0; edge = true; } else if (fx > maxX) { fx = maxX; edge = true; }
      if (fz < 0) { fz = 0; edge = true; } else if (fz > maxZ) { fz = maxZ; edge = true; }
      const i = Math.floor(fx); const j = Math.floor(fz);
      const u = fx - i; const v = fz - j;
      const o = j * nx + i;
      if (levelCell?.[o]) {
        tri = -1;
        const y = this.levelAt(x, z);
        if (y != null) return y;
        if (this.cutCell?.[o]) return this.patchHeight(o, u, v);
      }
      const h00 = h[o];
      const h11 = h[o + nx + 1];
      if (flip?.[o]) {
        const h10 = h[o + 1]; const h01 = h[o + nx];
        if (u + v <= 1) { tri = edge || levelCell?.[o] ? -1 : o * 2; return h00 + u * (h10 - h00) + v * (h01 - h00); }
        tri = edge || levelCell?.[o] ? -1 : o * 2 + 1;
        return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      }
      if (u >= v) { tri = edge || levelCell?.[o] ? -1 : o * 2; return h00 + u * (h[o + 1] - h00) + v * (h11 - h[o + 1]); }
      tri = edge || levelCell?.[o] ? -1 : o * 2 + 1;
      return h00 + v * (h[o + nx] - h00) + u * (h11 - h[o + nx]);
    };
    // each corner's gap once (corners are shared by several triangles)
    const gap = new Float64Array(nv);
    const tris = new Int32Array(nv);
    for (let k = 0; k < nv; k++) { gap[k] = hAt(pos[k * 3], pos[k * 3 + 2]) + clear - pos[k * 3 + 1]; tris[k] = tri; }
    for (let t = 0; t < ni; t += 3) {
      const ka = idx[t]; const kb = idx[t + 1]; const kc = idx[t + 2];
      const a = ka * 3; const b = kb * 3; const c = kc * 3;
      let excess = 0;
      const ea = gap[ka]; const eb = gap[kb]; const ec = gap[kc];
      const ta = tris[ka]; const tb = tris[kb]; const tc = tris[kc];
      if (ta >= 0 && ta === tb && ta === tc) {
        // one flat piece of ground under the whole triangle: the gap is linear
        for (let k = 0; k < nw; k++) {
          const u = wu[k]; const v = wv[k];
          const e = ea * (1 - u - v) + eb * u + ec * v;
          if (e > excess) excess = e;
        }
      } else {
        const ax = pos[a]; const ay = pos[a + 1]; const az = pos[a + 2];
        const bx = pos[b]; const by = pos[b + 1]; const bz = pos[b + 2];
        const cx = pos[c]; const cy = pos[c + 1]; const cz = pos[c + 2];
        for (let k = 0; k < nw; k++) {
          const u = wu[k]; const v = wv[k]; const w = 1 - u - v;
          const e = hAt(ax * w + bx * u + cx * v, az * w + bz * u + cz * v) + clear - (ay * w + by * u + cy * v);
          if (e > excess) excess = e;
        }
      }
      if (excess > 0) {
        if (up[ka] < excess) up[ka] = excess;
        if (up[kb] < excess) up[kb] = excess;
        if (up[kc] < excess) up[kc] = excess;
      }
    }
    return up;
  },

  /**
   * Make areas level (the container terminal's concrete deck): the lidar is older than the
   * terminal, so it still has the old slips, a gravel pile and the harbour where the quay now is.
   * areas: [{ name, pts: [[x, z], ...], level? }]. Without a level, the area takes the usual
   * height of the dry ground inside it (the median of the lidar above 2 m). Grid points inside
   * are set to the level, and points just outside are never left above it (so no slope of the
   * old ground pokes up through the edge of the deck). Inside, heightAt() gives the level
   * exactly, right up to the edge. Returns the areas with their level (y).
   */
  addLevelAreas(areas) {
    if (!this.ready) return [];
    const { nx, nz, cell, h } = this;
    // first every area's outline and grid window, so each can tell where the others are
    const list = [];
    for (const a of areas) {
      const pts = a.pts;
      if (!pts || pts.length < 3) continue;
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, z] of pts) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
      const i0 = Math.max(0, Math.floor((box[0] - this.x0) / cell) - 2);
      const i1 = Math.min(nx - 1, Math.ceil((box[2] - this.x0) / cell) + 2);
      const j0 = Math.max(0, Math.floor((box[1] - this.z0) / cell) - 2);
      const j1 = Math.min(nz - 1, Math.ceil((box[3] - this.z0) / cell) + 2);
      list.push({ a, pts, box, i0, i1, j0, j1 });
    }
    // which area a grid point lies in (neighbouring waterfront decks meet each other)
    const inside = (i, j) => {
      const x = this.x0 + i * cell; const z = this.z0 + j * cell;
      for (const L of list) {
        const b = L.box;
        if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && pointInRing(L.pts, x, z)) return L;
      }
      return null;
    };
    // 1. each area's level, and the ground inside set to it
    for (const L of list) {
      const { a, pts, i0, i1, j0, j1 } = L;
      let y = a.level;
      if (y == null) {
        const dry = [];
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const v = h[j * nx + i];
          if (v > 2 && pointInRing(pts, this.x0 + i * cell, this.z0 + j * cell)) dry.push(v);
        }
        dry.sort((p, q) => p - q);
        y = dry.length ? Math.round(dry[Math.floor(dry.length / 2)] * 10) / 10 : 5;
      }
      L.y = y;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (pointInRing(pts, this.x0 + i * cell, this.z0 + j * cell)) h[j * nx + i] = y;
    }
    // 2. ground just outside an area is never left above it, so no slope of the old ground pokes
    // up through the edge of the deck (nor the ground under a higher deck beside it: hidden there)
    for (const L of list) {
      const { pts, y, i0, i1, j0, j1 } = L;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const o = j * nx + i;
          if (h[o] > y && inside(i, j) !== L && distToRing(pts, this.x0 + i * cell, this.z0 + j * cell) < cell * 1.5) h[o] = y;
        }
      }
    }
    const sea = this.seabed;
    const out = [];
    for (const L of list) {
      const { a, pts, box, y, i0, i1, j0, j1 } = L;
      // Old banks left outside the quay line (the lidar is older than the quay): ground just
      // outside the deck, well below it and beside the seabed, becomes seabed too, so the water
      // comes right up to the quay wall. Only low shore (below 3 m): higher ground beside a deck
      // is land behind it (a narrow waterfront deck has the town right behind it), never harbour.
      if (sea) {
        const bank = [];
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const o = j * nx + i;
            if (sea[o] || h[o] > Math.min(y - 1, 3) || inside(i, j) || distToRing(pts, this.x0 + i * cell, this.z0 + j * cell) > cell * 1.5) continue;
            let low = Infinity;
            for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
              const q = (j + b) * nx + i + a;
              if (j + b >= 0 && j + b < nz && i + a >= 0 && i + a < nx && sea[q]) low = Math.min(low, h[q]);
            }
            if (low < h[o]) bank.push([o, low]);
          }
        }
        for (const [o, low] of bank) { h[o] = low; sea[o] = 1; }
      }
      // On the water side, the ground just inside the edge drops to the seabed beside it, so the
      // slope from the deck down to the harbour floor is hidden under the deck and the quay wall
      // stands straight down into the water (no grassy or muddy bank bulging out below the edge).
      // Not where the point also has open land right behind it (a narrow waterfront strip):
      // dropping it would open a ditch between the deck and the town. Points under another deck
      // count as neither.
      const drop = [];
      const yf = Math.fround(y); // the grid holds 32-bit floats
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const o = j * nx + i;
          if (h[o] > yf || inside(i, j) !== L) continue;
          let low = h[o];
          let land = false;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const ii = i + a; const jj = j + b;
            if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || inside(ii, jj)) continue;
            const q = jj * nx + ii;
            if (sea?.[q]) { if (h[q] < low) low = h[q]; } else if (h[q] > y - 2) land = true;
          }
          if (low < h[o] && !land) drop.push([o, low]);
        }
      }
      for (const [o, low] of drop) h[o] = low;
      const area = { name: a.name, pts, y, box, boardwalk: a.boardwalk };
      this.levels.push(area);
      // grid cells a level area touches: heightAt looks for level areas only there
      if (!this.levelCell) this.levelCell = new Uint8Array(nx * nz);
      for (let j = j0; j <= j1; j++) this.levelCell.fill(1, j * nx + i0, j * nx + i1 + 1);
      out.push(area);
    }
    // grid cells a deck's outline runs through: the ground there is drawn cut along the quay
    // line (cellPatch), not as two big triangles sloping from the deck down to the seabed
    if (!this.cutCell) this.cutCell = new Uint8Array(nx * nz);
    for (const { pts } of list) {
      for (let k = 0; k < pts.length; k++) {
        const [ax, az] = pts[k];
        const [bx, bz] = pts[(k + 1) % pts.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1));
        for (let s = 0; s <= steps; s++) {
          const i = Math.floor((ax + ((bx - ax) * s) / steps - this.x0) / cell);
          const j = Math.floor((az + ((bz - az) * s) / steps - this.z0) / cell);
          if (i >= 0 && j >= 0 && i < nx - 1 && j < nz - 1) this.cutCell[j * nx + i] = 1;
        }
      }
    }
    return out;
  },

  /**
   * The ground of grid cell (i, j), which a deck's outline crosses, as a finer n x n mesh cut
   * along the quay line. Outside the deck each point takes its height only from the cell's
   * corners that are outside the deck too and that it can see without crossing the deck, so the
   * harbour side is seabed right up to the quay wall and the town side stays land, instead of one
   * slope from the deck's height out to the seabed poking out past the wall. Points under the
   * deck copy the nearest point outside it (hidden under the deck). Along the cell's sides the
   * heights run straight between the two corners, like the neighbouring cells, so they meet
   * without cracks. Returns { pos: [x, y, z, ...], idx, near: grid index whose colour to use }.
   */
  cellPatch(i, j, n = PATCH_N) {
    const { nx, cell, x0, z0, h } = this;
    const key = j * nx + i;
    const kept = this.patches?.get(key);
    if (kept) return kept;
    const inDeck = (x, z) => this.levelAt(x, z) != null;
    const C = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => {
      const x = x0 + a * cell; const z = z0 + b * cell;
      return { x, z, y: h[b * nx + a], o: b * nx + a, out: !inDeck(x, z) };
    });
    const sees = (c, x, z) => {
      if (!c.out) return false;
      const k = Math.ceil(Math.hypot(c.x - x, c.z - z) / 1.5);
      for (let s = 1; s < k; s++) if (inDeck(x + ((c.x - x) * s) / k, z + ((c.z - z) * s) / k)) return false;
      return true;
    };
    const m = n + 1;
    const pos = new Array(m * m * 3);
    const ys = new Float64Array(m * m).fill(NaN);
    const near = new Int32Array(m * m);
    const ins = new Uint8Array(m * m);
    for (let b = 0; b <= n; b++) {
      for (let a = 0; a <= n; a++) {
        const v = b * m + a;
        const x = C[0].x + (a / n) * cell; const z = C[0].z + (b / n) * cell;
        pos[v * 3] = x; pos[v * 3 + 2] = z;
        // colour from the nearest corner outside the deck (any corner if none is)
        let best = Infinity;
        for (const c of C) {
          const d = Math.hypot(c.x - x, c.z - z) + (c.out ? 0 : 1e6);
          if (d < best) { best = d; near[v] = c.o; }
        }
        if (inDeck(x, z)) { ins[v] = 1; continue; }
        // a side of the cell: straight between its two corners, as the neighbouring cell has it
        const side = b === 0 ? [C[0], C[1], a / n] : b === n ? [C[2], C[3], a / n] : a === 0 ? [C[0], C[2], b / n] : a === n ? [C[1], C[3], b / n] : null;
        if (side) {
          const [p, q, t] = side;
          const sp = sees(p, x, z); const sq = sees(q, x, z);
          if (sp && sq) { ys[v] = p.y + (q.y - p.y) * t; continue; }
          if (sp || sq) { ys[v] = sp ? p.y : q.y; continue; }
        }
        let w = 0; let sum = 0;
        for (const c of C) {
          if (!sees(c, x, z)) continue;
          const d2 = (c.x - x) ** 2 + (c.z - z) ** 2 + 1e-6;
          w += 1 / d2; sum += c.y / d2;
        }
        if (w) ys[v] = sum / w;
      }
    }
    // points under the deck (and any outside one no corner reaches): the nearest point that has a height
    const known = [];
    for (let v = 0; v < m * m; v++) if (!Number.isNaN(ys[v])) known.push(v);
    const fallback = Math.min(...C.map((c) => c.y));
    for (let v = 0; v < m * m; v++) {
      if (!Number.isNaN(ys[v])) continue;
      let best = Infinity; let y = fallback;
      for (const k of known) {
        const d = (pos[k * 3] - pos[v * 3]) ** 2 + (pos[k * 3 + 2] - pos[v * 3 + 2]) ** 2;
        if (d < best) { best = d; y = ys[k]; }
      }
      ys[v] = y;
    }
    for (let v = 0; v < m * m; v++) pos[v * 3 + 1] = ys[v];
    const idx = [];
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const p = b * m + a; const q = p + 1; const d = p + m; const e = d + 1;
        if (!(ins[p] && ins[q] && ins[e])) idx.push(p, q, e);
        if (!(ins[p] && ins[e] && ins[d])) idx.push(p, e, d);
      }
    }
    const patch = { pos, idx, near };
    (this.patches ||= new Map()).set(key, patch);
    return patch;
  },

  /** Height in a cut cell (cellPatch) at fractions (u, v) across it. */
  patchHeight(o, u, v) {
    const { pos } = this.cellPatch(o % this.nx, Math.floor(o / this.nx));
    const n = PATCH_N; const m = n + 1;
    const a = Math.min(n - 1, Math.floor(u * n)); const b = Math.min(n - 1, Math.floor(v * n));
    const fu = u * n - a; const fv = v * n - b;
    const y = (k) => pos[k * 3 + 1];
    const p = b * m + a;
    if (fu >= fv) return y(p) + fu * (y(p + 1) - y(p)) + fv * (y(p + m + 1) - y(p + 1));
    return y(p) + fv * (y(p + m) - y(p)) + fu * (y(p + m + 1) - y(p + m));
  },

  /** The level of a level area at (x, z), or null outside them all. */
  levelAt(x, z) {
    for (const a of this.levels) {
      const b = a.box;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      // most points are well inside or outside: a lookup, and the full test only near the edge
      const m = a.mask || (a.mask = levelMask(a.pts, b));
      const k = m.c[Math.floor((z - b[1]) / m.s) * m.nx + Math.floor((x - b[0]) / m.s)];
      if (k === 2) return a.y;
      if (k === 0) continue;
      if (pointInRing(a.pts, x, z)) return a.y;
    }
    return null;
  },

  /** Ground height at grid vertex (i, j). */
  at(i, j) {
    i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i;
    j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j;
    return this.h[j * this.nx + i];
  },

  /** Lighting for a point of the ground: 1 on flat ground, darker on slopes facing away from the sun. */
  shadeAt(x, z) {
    if (!this.ready) return 1;
    const d = this.cell;
    const gx = (this.heightAt(x + d, z) - this.heightAt(x - d, z)) / (2 * d);
    const gz = (this.heightAt(x, z + d) - this.heightAt(x, z - d)) / (2 * d);
    return shade(gx, gz);
  },

  /** Shade of grid vertex (i, j), from its neighbours. */
  shadeVertex(i, j, s = 1) {
    const d = 2 * this.cell * s;
    return shade((this.at(i + s, j) - this.at(i - s, j)) / d, (this.at(i, j + s) - this.at(i, j - s)) / d);
  },

  /**
   * Add bridge decks. lines: [{ pts: [[x, z], ...], kind: 'road' | 'rail', hw, ys? }]. With ys
   * (measured deck heights, one per point) the deck follows them; without, it runs straight from
   * the ground at one end to the ground at the other (lines already joined into whole bridges).
   */
  addDecks(lines) {
    // ends shared by two pieces of the same bridge stay as measured; the others ramp to the ground
    const endKey = (p, kind) => `${kind}:${Math.round(p[0])},${Math.round(p[1])}`;
    const ends = new Map();
    for (const { pts, kind } of lines) {
      if (pts.length < 2) continue;
      for (const p of [pts[0], pts[pts.length - 1]]) ends.set(endKey(p, kind), (ends.get(endKey(p, kind)) || 0) + 1);
    }
    const added = [];
    for (const line of lines) {
      const { pts, kind, hw } = line;
      if (pts.length < 2) continue;
      const id = ++this.deckId;
      let ys = line.ys && despike(line.ys);
      if (ys) ys = this.rampEnds(pts, ys, [0, pts.length - 1].map((k) => ends.get(endKey(pts[k], kind)) < 2 && !onOtherLine(lines, line, pts[k])));
      if (!ys) {
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const L = cum[cum.length - 1] || 1;
        const y0 = this.heightAt(pts[0][0], pts[0][1]);
        const y1 = this.heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        ys = pts.map((p, i) => Math.max(y0 + ((y1 - y0) * cum[i]) / L, this.heightAt(p[0], p[1]) + 0.3));
      }
      for (let i = 1; i < pts.length; i++) {
        const seg = { ax: pts[i - 1][0], az: pts[i - 1][1], ay: ys[i - 1], bx: pts[i][0], bz: pts[i][1], by: ys[i], kind, hw, id };
        const pad = hw + 2;
        const g = DECK_CELL;
        for (let a = Math.floor((Math.min(seg.ax, seg.bx) - pad) / g); a <= Math.floor((Math.max(seg.ax, seg.bx) + pad) / g); a++) {
          for (let b = Math.floor((Math.min(seg.az, seg.bz) - pad) / g); b <= Math.floor((Math.max(seg.az, seg.bz) + pad) / g); b++) {
            const k = `${a},${b}`;
            let list = this.decks.get(k);
            if (!list) this.decks.set(k, (list = []));
            list.push(seg);
          }
        }
        added.push(seg);
      }
    }
    // twin decks (two carriageways of one bridge, side by side): give both the average height so
    // they join into one level deck (see the bridge ribbon in world.js)
    const fixed = added.map((s) => {
      const dx = s.bx - s.ax; const dz = s.bz - s.az;
      const l = Math.hypot(dx, dz) || 1;
      const ta = this.twinDeck(s.ax, s.az, s.kind, dx / l, dz / l, s.id);
      const tb = this.twinDeck(s.bx, s.bz, s.kind, dx / l, dz / l, s.id);
      return [ta ? (s.ay + ta.y) / 2 : s.ay, tb ? (s.by + tb.y) / 2 : s.by];
    });
    added.forEach((s, i) => { [s.ay, s.by] = fixed[i]; });
  },

  /**
   * The other carriageway of a bridge beside (x, z): the nearest deck of this kind that is not
   * the one at (x, z) itself (or not `own`), runs the opposite way, lies right beside it
   * (at most 4 m of gap between the two decks' edges) and within 4 m of height. A ramp leaving
   * the bridge is further away than that as soon as it splits off, so it is not a twin.
   * Returns { d, x, z, y, s, own } or null.
   */
  twinDeck(x, z, kind, dx, dz, own = null) {
    const g = DECK_CELL;
    const cx = Math.floor(x / g); const cz = Math.floor(z / g);
    const near = [];
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) for (const s of this.decks.get(`${a},${b}`) || []) if (s.kind === kind) near.push(s);
    const proj = (s) => {
      const sx = s.bx - s.ax; const sz = s.bz - s.az;
      const l2 = sx * sx + sz * sz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * sx + (z - s.az) * sz) / l2));
      const px = s.ax + sx * t; const pz = s.az + sz * t;
      return { d: Math.hypot(x - px, z - pz), x: px, z: pz, y: s.ay + (s.by - s.ay) * t, s };
    };
    let self = null;
    if (own == null) {
      for (const s of near) { const p = proj(s); if (!self || p.d < self.d) self = p; }
      if (!self || self.d > 1) return null;
      own = self.s.id;
    } else {
      for (const s of near) if (s.id === own) { const p = proj(s); if (!self || p.d < self.d) self = p; }
    }
    // twins carry traffic in opposite directions (OSM draws one-way carriageways in their
    // direction of travel); a ramp splitting off runs the same way as its bridge
    if (self) {
      const sx = self.s.bx - self.s.ax; const sz = self.s.bz - self.s.az;
      const l = Math.hypot(sx, sz) || 1;
      dx = sx / l; dz = sz / l;
    }
    let best = null;
    for (const s of near) {
      if (s.id === own) continue;
      const sx = s.bx - s.ax; const sz = s.bz - s.az;
      const l = Math.hypot(sx, sz) || 1;
      if ((sx * dx + sz * dz) / l > -0.9) continue;
      const p = proj(s);
      if (p.d > (self ? self.s.hw : 0) + s.hw + 4 || p.d < 2) continue;
      if (self && Math.abs(p.y - self.y) > 4) continue;
      if (!best || p.d < best.d) best = { ...p, own };
    }
    return best;
  },

  /**
   * Blend a measured deck into the ground at its free ends: from the road on the ground, the deck
   * climbs at most RAMP (a steep highway grade) until it meets its measured height, so there is
   * never a step where a bridge starts (the lidar often reads an abutment or an approach viaduct
   * higher than the road beside it). free: [start is free, end is free].
   */
  rampEnds(pts, ys, free) {
    const out = ys.slice();
    const n = pts.length;
    for (const [k, dir] of [[0, 1], [n - 1, -1]]) {
      if (!free[k === 0 ? 0 : 1]) continue;
      const g = this.heightAt(pts[k][0], pts[k][1]);
      let d = 0;
      for (let i = k; i >= 0 && i < n; i += dir) {
        if (i !== k) d += Math.hypot(pts[i][0] - pts[i - dir][0], pts[i][1] - pts[i - dir][1]);
        const cap = g + RAMP * d;
        if (cap >= out[i] && d > 0) break;
        out[i] = Math.min(out[i], cap);
      }
    }
    // never under the ground
    return out.map((y, i) => Math.max(y, this.heightAt(pts[i][0], pts[i][1])));
  },

  /**
   * Height of a bridge deck of this kind over (x, z), or null. With near (a height), only a deck
   * within tol m of it counts, so a car under a bridge stays under it.
   */
  deckAt(x, z, kind, near = null, tol = 4) {
    const list = this.decks.get(`${Math.floor(x / DECK_CELL)},${Math.floor(z / DECK_CELL)}`);
    if (!list) return null;
    let best = null;
    let bestD = Infinity;
    for (const s of list) {
      if (s.kind !== kind) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
      if (d > s.hw + 1) continue;
      const y = s.ay + (s.by - s.ay) * t;
      if (near != null && Math.abs(y - near) > tol) continue;
      if (d < bestD) { bestD = d; best = y; }
    }
    return best;
  },

  /**
   * Height of the road surface at (x, z): a bridge deck (near a height, see deckAt), else the
   * ground. A deck is never under the ground: where a bridge comes down onto its approach road
   * the deck can sit a few cm below the ground beside its end, and the car would drop into it.
   * With near, only a deck within 2 m of it counts: a car climbs onto a bridge where its deck
   * meets the road, never straight up onto one passing a few metres over the street it is on.
   */
  roadY(x, z, near = null) {
    const g = this.ready ? grade(this,x,z)+0.15 : this.heightAt(x,z);
    const d = this.decks.size ? this.deckAt(x, z, 'road', near, 2) : null;
    return d != null && d > g ? d : g;
  },

  /** Height of the rails at (x, z): on a railway bridge, its deck, else the ground. */
  railY(x, z) {
    const d = this.decks.size ? this.deckAt(x, z, 'rail') : null;
    return d ?? this.heightAt(x, z);
  },

  /** Where a ray first meets the ground (or null). Marches in half-cell steps, then refines. */
  intersectRay(ray, out = new THREE.Vector3(), maxDist = 30000) {
    if (!this.ready) {
      if (Math.abs(ray.direction.y) < 1e-9) return null;
      const t = -ray.origin.y / ray.direction.y;
      return t > 0 ? ray.at(t, out) : null;
    }
    const o = ray.origin;
    const d = ray.direction;
    const step = this.cell / 2;
    let prev = 0;
    const above = (t) => o.y + d.y * t - this.heightAt(o.x + d.x * t, o.z + d.z * t);
    if (above(0) < 0) return null;
    for (let t = step; t < maxDist; t += step) {
      if (above(t) < 0) {
        let lo = prev; let hi = t;
        for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (above(m) < 0) hi = m; else lo = m; }
        return ray.at(hi, out);
      }
      prev = t;
      // past the lowest ground and heading up: no hit
      if (d.y >= 0 && o.y + d.y * t > 400) return null;
    }
    return null;
  },
};

/** Is (x, z) inside the ring [[x, z], ...]? */
export function pointInRing(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * A coarse grid over a ring's box: 2 = square wholly inside, 0 = wholly outside, 1 = the edge
 * passes near (test exactly). Gives the same answers as pointInRing, much faster.
 */
export function levelMask(ring, box, s = 8) {
  const nx = Math.floor((box[2] - box[0]) / s) + 1;
  const nz = Math.floor((box[3] - box[1]) / s) + 1;
  const c = new Uint8Array(nx * nz);
  const e = 1e-6;
  const cl = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xa, za] = ring[i];
    const [xb, zb] = ring[j];
    // every square the edge could touch (all of its box: generous, never misses)
    const i0 = cl(Math.floor((Math.min(xa, xb) - e - box[0]) / s), nx); const i1 = cl(Math.floor((Math.max(xa, xb) + e - box[0]) / s), nx);
    const j0 = cl(Math.floor((Math.min(za, zb) - e - box[1]) / s), nz); const j1 = cl(Math.floor((Math.max(za, zb) + e - box[1]) / s), nz);
    const len = Math.hypot(xb - xa, zb - za);
    for (let q = j0; q <= j1; q++) {
      for (let p = i0; p <= i1; p++) {
        if (len > s) {
          // a long slanting edge: skip squares well away from its line
          const mx = box[0] + (p + 0.5) * s; const mz = box[1] + (q + 0.5) * s;
          const d = Math.abs((xb - xa) * (za - mz) - (xa - mx) * (zb - za)) / len;
          if (d > s * 0.75) continue; // half the square's diagonal is 0.71 s
        }
        c[q * nx + p] = 1;
      }
    }
  }
  for (let q = 0; q < nz; q++) {
    for (let p = 0; p < nx; p++) {
      const o = q * nx + p;
      if (!c[o]) c[o] = pointInRing(ring, box[0] + (p + 0.5) * s, box[1] + (q + 0.5) * s) ? 2 : 0;
    }
  }
  return { c, nx, s };
}

/** Distance from (x, z) to the edge of the ring. */
function distToRing(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const dx = ring[i][0] - ax;
    const dz = ring[i][1] - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/**
 * Measured deck heights without single-reading spikes (a lamp post, a sign gantry or a truck in
 * the lidar): a running median of 5, ends kept as measured so joined pieces still meet.
 */
function despike(ys) {
  const n = ys.length;
  if (n < 5) return ys.slice();
  const out = ys.slice();
  for (let i = 1; i < n - 1; i++) {
    const r = Math.min(2, i, n - 1 - i);
    const w = ys.slice(i - r, i + r + 1).sort((a, b) => a - b);
    out[i] = w[r];
  }
  return out;
}

/** Lighting of a surface with slopes gx = dy/dx, gz = dy/dz (as ground.shadeAt gives the ground). */
export function shadeSlope(gx, gz) { return shade(gx, gz); }

// Same light as the scene (main.js): hemisphere sky + the afternoon sun (src/look.js).
const FLAT = 0.45 + 0.55 * SUN.y;
function shade(gx, gz) {
  // slopes are shaded as if twice as steep, so hills read clearly from above
  gx *= 2; gz *= 2;
  // surface normal of y = h(x, z) is (-gx, 1, -gz) normalised
  const l = Math.hypot(gx, 1, gz);
  const ndl = (-gx * SUN.x + SUN.y - gz * SUN.z) / l;
  const sky = 0.45 * (0.6 + 0.4 / l); // steeper slopes see less sky
  return Math.min(1.25, (sky + 0.55 * Math.max(0, ndl)) / FLAT);
}

/**
 * Make a material draw on top of the ground it lies on: pulls every vertex towards the camera
 * by a small fraction of its distance (the picture doesn't change, only the depth), so a road
 * or a park never flickers into the ground under it, near or far.
 */
export function onGround(material, f = 0.0025) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\nmvPosition.xyz *= ${(1 - f).toFixed(5)};\ngl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => `onGround${f}`;
  return material;
}

/**
 * Does p lie on the centre line of another deck of the same kind (within 1 m)? A ramp that joins
 * a bridge part-way along ends there, in mid-air, and must not be brought down to the ground.
 */
export function onOtherLine(lines, self, p) {
  for (const o of lines) {
    if (o === self || o.kind !== self.kind) continue;
    const P = o.pts;
    for (let i = 0; i < P.length - 1; i++) {
      const dx = P[i + 1][0] - P[i][0]; const dz = P[i + 1][1] - P[i][1];
      const l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((p[0] - P[i][0]) * dx + (p[1] - P[i][1]) * dz) / l2));
      if (Math.hypot(p[0] - P[i][0] - dx * t, p[1] - P[i][1] - dz * t) < 1) return true;
    }
  }
  return false;
}

/** Decks as stored in map.json / traffic.json ({ k, w, p: [x, north] dm, h: dm }) -> addDecks lines. */
export function decksFromData(list = []) {
  return list.map((d) => {
    const pts = [];
    for (let i = 0; i < d.p.length; i += 2) pts.push([d.p[i] / 10, -d.p[i + 1] / 10]);
    return { pts, ys: d.h.map((h) => h / 10), kind: d.k, hw: d.w };
  });
}

/**
 * Which way to split each grid cell along the shore. Every cell is normally split along its
 * (0,0)-(1,1) diagonal; where the land meets the harbour floor (a fall of 15-20 m within one 20 m
 * cell) that makes the waterline zig-zag in saw teeth wherever the shore runs the other way. There
 * the cell is split along whichever diagonal joins the two closest heights, so the shore is cut
 * along its own direction. 1 = split along (1,0)-(0,1). Only cells touching the seabed change.
 */
export function shoreDiagonals(h, seabed, nx, nz) {
  const flip = new Uint8Array(nx * nz);
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const o = j * nx + i;
      if (!(seabed[o] || seabed[o + 1] || seabed[o + nx] || seabed[o + nx + 1])) continue;
      if (Math.abs(h[o + 1] - h[o + nx]) < Math.abs(h[o] - h[o + nx + 1])) flip[o] = 1;
    }
  }
  return flip;
}
