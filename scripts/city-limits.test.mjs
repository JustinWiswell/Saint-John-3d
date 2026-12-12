import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityLimits, clipMapToCity, outsideMask } from './city-limits.mjs';
import { blocks, lattice, fillCoarse, eachStored, storedCount } from '../src/terrain-tiers.js';

// a 1 km square "city" in map metres (project is the identity on [north, east])
const ring = [[0, 0], [0, 1000], [1000, 1000], [1000, 0]];
const limits = cityLimits(ring, (lat, lon) => [lon, lat]);

test('inside the city limits', () => {
  assert.equal(limits.inside(500, 500), true);
  assert.equal(limits.inside(1500, 500), false);
  assert.equal(limits.inside(500, -10), false);
});

test('streets are cut at the city limits', () => {
  const map = {
    roads: [{ k: 'primary', w: 8, p: [-5000, 5000, 15000, 5000] }, { k: 'residential', w: 6, p: [1000, 1000, 2000, 2000] }],
    buildings: [{ p: [1000, 1000, 1100, 1000, 1100, 1100] }, { p: [20000, 1000, 20100, 1000, 20100, 1100] }],
    green: [{ p: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000] }],
  };
  clipMapToCity(map, limits);
  assert.equal(map.roads.length, 2);
  assert.deepEqual(map.roads[0].p, [0, 5000, 10000, 5000]);
  assert.equal(map.buildings.length, 1);
  assert.equal(map.green.length, 1);
  const xs = map.green[0].p.filter((_, i) => i % 2 === 0);
  assert.equal(Math.min(...xs), 0);
});

test('ground grid points outside the limits', () => {
  const m = outsideMask({ x0: -100, z0: -1100, cell: 100, nx: 13, nz: 13 }, limits);
  assert.equal(m[6 * 13 + 6], 0); // (500, north 500)
  assert.equal(m[0], 1);
});

test('coarse ground blocks lie flat between their kept points and meet finer ones', () => {
  const nx = 9; const nz = 5; const B = 4;
  const steps = Uint8Array.from([1, 2]);
  assert.equal(blocks(nx, nz, B).length, 2);
  assert.deepEqual(lattice(4, 8, 2), [4, 6, 8]);
  const h = new Float32Array(nx * nz).map((_, k) => (k * 7919) % 13);
  const kept = new Float32Array(storedCount(nx, nz, steps, B));
  fillCoarse(h, nx, nz, steps, B);
  eachStored(nx, nz, steps, (g, f) => { kept[f] = h[g]; }, B);
  const h2 = new Float32Array(nx * nz);
  eachStored(nx, nz, steps, (g, f) => { h2[g] = kept[f]; }, B);
  fillCoarse(h2, nx, nz, steps, B);
  for (let k = 0; k < h.length; k++) assert.ok(Math.abs(h[k] - h2[k]) < 1e-5);
  // the shared edge (column 4) is straight between the coarse block's kept points
  assert.ok(Math.abs(h[1 * nx + 4] - (h[0 * nx + 4] + h[2 * nx + 4]) / 2) < 1e-5);
  // a point inside a coarse cell is on the plane of its triangle
  const i = 5; const j = 1; // u = v = 0.5: on the diagonal
  assert.ok(Math.abs(h[j * nx + i] - (h[0 * nx + 4] + h[2 * nx + 6]) / 2) < 1e-5);
});
