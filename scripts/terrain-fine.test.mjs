import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finePatches } from './terrain-fine.mjs';
import { TILE, SIDE, PER, tileDims, fineFlips, patchHeight } from '../src/terrain-fine.js';

// a 20 m grid of 3 x 3 tiles with a sharp 30 m cliff running north-south through the middle tile
function cliffGrid() {
  const n = 3 * TILE + 1;
  const grid = { x0: 0, z0: 0, cell: 20, nx: n, nz: n };
  const cliffX = 1.5 * TILE * 20 + 5;
  const lidar = (x) => (x < cliffX ? 30 : 0);
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    // the 20 m grid averages 25 m of ground: the cliff becomes a slope
    const x = i * 20; let s = 0; for (let k = -12; k <= 12; k++) s += lidar(x + k); h[j * n + i] = s / 25;
  }
  return { grid, h, lidar };
}

test('a cliff gets a 10 m patch that is sharper, and meets the 20 m ground without cracks', () => {
  const { grid, h, lidar } = cliffGrid();
  const raw = Float32Array.from(h);
  const before = Float32Array.from(h);
  const fp = finePatches(grid, h, raw, { lidar: (x) => lidar(x), fine: () => NaN, steps: Uint8Array.of(1), over: 3, count: 3 });
  const { tnx } = tileDims(grid.nx, grid.nz);
  assert.ok(fp.tiles.length >= 1);
  assert.ok(fp.tiles.every((t) => t % tnx === 1), 'only the middle column of tiles is steep');
  assert.equal(fp.vals.length, fp.tiles.length * PER);
  const flips = fineFlips(fp.vals, fp.tiles.length);
  fp.tiles.forEach((t, p) => {
    const ti = t % tnx; const tj = Math.floor(t / tnx);
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const v = fp.vals[p * PER + j * SIDE + i];
        const gi = ti * TILE + i / 2; const gj = tj * TILE + j / 2;
        const westEdge = i === 0; const eastEdge = i === SIDE - 1;
        if (westEdge || eastEdge) {
          // an edge beside ordinary ground lies on the 20 m straight line
          const a = before[Math.floor(gj) * grid.nx + gi]; const b = before[Math.ceil(gj) * grid.nx + gi];
          assert.ok(Math.abs(v - (a + b) / 2) < 1e-4 || Number.isInteger(gj), `edge point ${i},${j}`);
          if (Number.isInteger(gj)) assert.ok(Math.abs(v - before[gj * grid.nx + gi]) < 1e-4);
        }
      }
    }
    // inside, the cliff is steeper than the 20 m slope: 10 m either side of it differs by > 20 m
    const mid = TILE; // middle row
    const y0 = patchHeight(fp.vals, flips, p, TILE - 0.5, mid); const y1 = patchHeight(fp.vals, flips, p, TILE + 1.5, mid);
    assert.ok(y0 - y1 > 20, `cliff ${y0} -> ${y1}`);
  });
});
