// Finer ground where the land is steep (Dec 19, Justin: sharper cliffs). The ground grid is 20 m
// (src/terrain-tiers.js), so a cliff, like the walls of the Reversing Falls gorge, came out as a
// gentle slope: a grid point on top and the next one at the bottom, 20 m apart. Where the lidar
// says the land does more than the 20 m grid shows, the ground is cut into TILE x TILE grid cells
// (160 m) and each such tile keeps its own 10 m grid ("patch"). Everywhere else nothing changes,
// so the phone only holds the extra heights where they matter.
//
// Patches meet the 20 m ground without cracks: a patch point on an edge shared with ordinary
// 20 m ground lies on that edge's straight line, and a 20 m grid point is only changed when every
// cell around it is in a patch. Each 10 m cell is split along its (0,0)-(1,1) diagonal, or the
// other one on the waterline (see fineFlips), the same way ground.heightAt and the drawn mesh do.
// Shared by the build (scripts/terrain-fine.mjs) and the app (src/ground.js, src/world.js).

export const TILE = 8;
/** 10 m points along a tile's side. */
export const SIDE = 2 * TILE + 1;
/** 10 m points in a tile. */
export const PER = SIDE * SIDE;

/** Tiles across and down for a grid of nx x nz points (only whole tiles can be patches). */
export function tileDims(nx, nz) {
  return { tnx: Math.floor((nx - 1) / TILE), tnz: Math.floor((nz - 1) / TILE) };
}

/**
 * Which way each 10 m cell of a patch is split. Normally along (0,0)-(1,1); on the waterline
 * (a cell with a corner below the water and one above) along whichever diagonal joins the two
 * closest heights, so the shore isn't cut in saw teeth. vals: heights of all patches (PER each).
 * Returns Uint8Array, (2*TILE)^2 per patch, 1 = split along (1,0)-(0,1).
 */
export function fineFlips(vals, n, sea = 0.5) {
  const C = 2 * TILE;
  const flip = new Uint8Array(n * C * C);
  for (let p = 0; p < n; p++) {
    const base = p * PER;
    for (let j = 0; j < C; j++) {
      for (let i = 0; i < C; i++) {
        const o = base + j * SIDE + i;
        const a = vals[o]; const b = vals[o + 1]; const c = vals[o + SIDE]; const d = vals[o + SIDE + 1];
        const lo = Math.min(a, b, c, d); const hi = Math.max(a, b, c, d);
        if (!(lo < sea && hi > sea)) continue;
        if (Math.abs(b - c) < Math.abs(a - d)) flip[p * C * C + j * C + i] = 1;
      }
    }
  }
  return flip;
}

/**
 * Height inside one patch at local 10 m coordinates (lx, lz), 0..2*TILE. Returns the height and
 * sets out.tri to the 10 m triangle's number within the patch (for ground.liftOver).
 */
export function patchHeight(vals, flips, p, lx, lz, out = null) {
  const C = 2 * TILE;
  let i = Math.floor(lx); let j = Math.floor(lz);
  if (i > C - 1) i = C - 1; else if (i < 0) i = 0;
  if (j > C - 1) j = C - 1; else if (j < 0) j = 0;
  const u = lx - i; const v = lz - j;
  const o = p * PER + j * SIDE + i;
  const h00 = vals[o]; const h11 = vals[o + SIDE + 1];
  const c = j * C + i;
  if (flips[p * C * C + c]) {
    const h10 = vals[o + 1]; const h01 = vals[o + SIDE];
    if (u + v <= 1) { if (out) out.tri = c * 2; return h00 + u * (h10 - h00) + v * (h01 - h00); }
    if (out) out.tri = c * 2 + 1;
    return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
  }
  if (u >= v) { if (out) out.tri = c * 2; return h00 + u * (vals[o + 1] - h00) + v * (h11 - vals[o + 1]); }
  if (out) out.tri = c * 2 + 1;
  return h00 + v * (vals[o + SIDE] - h00) + u * (h11 - vals[o + SIDE]);
}
