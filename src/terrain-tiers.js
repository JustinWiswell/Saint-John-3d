// The ground grid in tiers (Dec 12, when the map grew to the whole city): one grid of 20 m cells
// covers the map, cut into square blocks of BLOCK cells. Blocks over the old city keep every
// grid point (step 1); blocks in the rest of the city keep every 2nd (40 m), blocks outside the
// city limits every 4th (80 m). Points between a coarse block's kept points lie on the flat
// triangles between them (split along the same diagonal as everywhere else), so the drawn ground
// and ground.heightAt agree everywhere. Shared by the build (scripts/terrain.mjs) and the app.

export const BLOCK = 48;

/** The kept rows or columns of a block from a to b (grid indices) at step s: a, a+s, ..., b. */
export function lattice(a, b, s) {
  const out = [];
  for (let i = a; i < b; i += s) out.push(i);
  out.push(b);
  return out;
}

/** Every block as { bi, bj, i1, j1, k } (k = index into steps), row by row. */
export function blocks(nx, nz, B = BLOCK) {
  const out = [];
  for (let bj = 0, kj = 0; bj < nz - 1; bj += B, kj++) {
    for (let bi = 0, ki = 0; bi < nx - 1; bi += B, ki++) {
      out.push({ bi, bj, i1: Math.min(nx - 1, bi + B), j1: Math.min(nz - 1, bj + B), k: out.length });
    }
  }
  return out;
}

/**
 * Fill the points between a coarse block's kept points in h (Float32Array, nx wide) from the kept
 * ones. First every edge between two blocks follows the coarser block's straight edge (so the two
 * meet without cracks), then each coarse block's inside is filled from its kept points.
 */
export function fillCoarse(h, nx, nz, steps, B = BLOCK) {
  const list = blocks(nx, nz, B);
  const nbx = Math.ceil((nx - 1) / B);
  const stepAt = (k) => (k >= 0 && k < steps.length ? steps[k] : 0);
  // 1. edges: along each block edge, at the larger step of the two blocks that share it
  const edge = (fixed, a, b, s, horizontal) => {
    const at = (t) => (horizontal ? fixed * nx + t : t * nx + fixed);
    const keep = lattice(a, b, s);
    for (let q = 0; q + 1 < keep.length; q++) {
      const p0 = keep[q]; const p1 = keep[q + 1];
      const v0 = h[at(p0)]; const v1 = h[at(p1)];
      for (let t = p0 + 1; t < p1; t++) h[at(t)] = v0 + ((t - p0) / (p1 - p0)) * (v1 - v0);
    }
  };
  for (const b of list) {
    const s = steps[b.k];
    const ki = b.k % nbx;
    const up = b.bj > 0 ? stepAt(b.k - nbx) : 0;
    const down = b.j1 < nz - 1 ? stepAt(b.k + nbx) : 0;
    const left = ki > 0 ? stepAt(b.k - 1) : 0;
    const right = b.i1 < nx - 1 ? stepAt(b.k + 1) : 0;
    if (Math.max(s, up) > 1) edge(b.bj, b.bi, b.i1, Math.max(s, up), true);
    if (Math.max(s, down) > 1) edge(b.j1, b.bi, b.i1, Math.max(s, down), true);
    if (Math.max(s, left) > 1) edge(b.bi, b.bj, b.j1, Math.max(s, left), false);
    if (Math.max(s, right) > 1) edge(b.i1, b.bj, b.j1, Math.max(s, right), false);
  }
  // 2. the inside of each coarse block, on the flat triangles between its kept points
  for (const b of list) {
    const s = steps[b.k];
    if (s <= 1) continue;
    const cols = lattice(b.bi, b.i1, s);
    const rows = lattice(b.bj, b.j1, s);
    for (let r = 0; r + 1 < rows.length; r++) {
      const ja = rows[r]; const jb = rows[r + 1];
      for (let c = 0; c + 1 < cols.length; c++) {
        const ia = cols[c]; const ib = cols[c + 1];
        const h00 = h[ja * nx + ia]; const h10 = h[ja * nx + ib];
        const h01 = h[jb * nx + ia]; const h11 = h[jb * nx + ib];
        for (let j = ja; j <= jb; j++) {
          const v = (j - ja) / (jb - ja);
          for (let i = ia; i <= ib; i++) {
            if ((i === ia || i === ib) && (j === ja || j === jb)) continue; // a kept point
            if ((j === b.bj || j === b.j1 || i === b.bi || i === b.i1)) continue; // block edge: done above
            const u = (i - ia) / (ib - ia);
            // split along the (0,0)-(1,1) diagonal, like ground.heightAt
            h[j * nx + i] = u >= v ? h00 + u * (h10 - h00) + v * (h11 - h10) : h00 + v * (h01 - h00) + u * (h11 - h01);
          }
        }
      }
    }
  }
}

/** Number of stored heights for these steps (the kept points of every block, edges repeated). */
export function storedCount(nx, nz, steps, B = BLOCK) {
  let n = 0;
  for (const b of blocks(nx, nz, B)) n += lattice(b.bi, b.i1, steps[b.k]).length * lattice(b.bj, b.j1, steps[b.k]).length;
  return n;
}

/** Visit the kept points of every block in file order: fn(gridIndex, fileIndex). */
export function eachStored(nx, nz, steps, fn, B = BLOCK) {
  let n = 0;
  for (const b of blocks(nx, nz, B)) {
    const s = steps[b.k];
    const cols = lattice(b.bi, b.i1, s);
    for (const j of lattice(b.bj, b.j1, s)) for (const i of cols) fn(j * nx + i, n++);
  }
}
