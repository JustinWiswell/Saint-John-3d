import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridFor, fillRings, fitWater, encodeHeights, sampleGrid } from './terrain.mjs';

const flat = (pts) => pts.flatMap(([x, north]) => [x * 10, north * 10]);

test('gridFor covers the map rectangle', () => {
  const g = gridFor({ minX: -1000, maxX: 1000, minY: -500, maxY: 500 }, 20);
  assert.deepEqual(g, { x0: -100, z0: -50, cell: 20, nx: 11, nz: 6 });
});

test('fillRings fills the inside of a polygon, minus its hole', () => {
  const g = { x0: 0, z0: 0, cell: 1, nx: 11, nz: 11 };
  const hit = new Set();
  fillRings(g, [[[0.5, 0.5], [9.5, 0.5], [9.5, 9.5], [0.5, 9.5]], [[3.5, 3.5], [6.5, 3.5], [6.5, 6.5], [3.5, 6.5]]], (i) => hit.add(i));
  assert.ok(hit.has(1 * 11 + 1));
  assert.ok(!hit.has(5 * 11 + 5)); // in the hole
  assert.ok(!hit.has(0)); // outside
  assert.equal(hit.size, 81 - 9);
});

test('fitWater: sea at 0 with the ground dug under it, a lake at its own level, a stream on the ground', () => {
  const nx = 30;
  const t = { x0: 0, z0: -29, cell: 1, nx, nz: 30, h: new Float32Array(nx * 30).fill(20) };
  const set = (x0, x1, z0, z1, f) => { for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) t.h[j * nx + i] = f(i, j); };
  set(0, 9, 0, 29, () => -0.5); // the sea (z = -29..0 world; rows 0..29)
  set(15, 20, 5, 10, () => 30); // a lake surface at 30 m
  set(24, 26, 0, 29, (i, j) => 10 + j); // a stream running downhill
  t.h[2 * nx + 2] = NaN; // a lidar gap at sea
  const sea = { p: flat([[0, 0], [9.5, 0], [9.5, 29], [0, 29]]) };
  const lake = { p: flat([[14.5, 18.5], [20.5, 18.5], [20.5, 24.5], [14.5, 24.5]]) };
  const stream = { p: flat([[23.5, 0], [26.5, 0], [26.5, 29], [23.5, 29]]) };
  const stats = fitWater(t, [sea, lake, stream]);
  assert.deepEqual(stats, { sea: 1, lakes: 1, streams: 1 });
  assert.equal(sea.y, undefined); // sea level 0
  assert.equal(lake.y, 30);
  assert.equal(stream.d, 1);
  assert.equal(t.h[2 * nx + 2], -1.5); // gap filled, then dug
  assert.equal(t.h[7 * nx + 17], 28.5);
  assert.equal(t.h[5 * nx + 25], 15); // streams leave the ground alone
});

test('encodeHeights stores decimetres as Int16', () => {
  const b = encodeHeights(Float32Array.from([0, 12.34, -2.7]));
  assert.deepEqual([b.readInt16LE(0), b.readInt16LE(2), b.readInt16LE(4)], [0, 123, -27]);
});

test('sampleGrid splits each cell along the same diagonal as the app', () => {
  const t = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, h: Float32Array.from([0, 10, 0, 0]) };
  // u >= v: h00 + u (h10 - h00) + v (h11 - h10) = 0 + 0.5 * 10 + 0.2 * -10
  assert.ok(Math.abs(sampleGrid(t, 5, 2) - 3) < 1e-6);
  // u < v: h00 + v (h01 - h00) + u (h11 - h01) = 0
  assert.ok(Math.abs(sampleGrid(t, 2, 5)) < 1e-6);
});
