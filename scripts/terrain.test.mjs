import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridFor, fillRings, fitWater, encodeHeights, encodeHeightsJson, sampleGrid, maskRuns, sampleDecks, groundUnderBuildings } from './terrain.mjs';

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
  const { seabed, ...stats } = fitWater(t, [sea, lake, stream]);
  assert.deepEqual(stats, { sea: 1, tidal: 0, lakes: 1, streams: 1, soundings: 0, filled: 0 });
  assert.equal(seabed.reduce((a, b) => a + b, 0), 0);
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

test('fitRoads: grid points beside a street take its lidar height, a driveway gives way, bridges are left alone', async () => {
  const { fitRoads } = await import('./terrain.mjs');
  // 5 x 5 grid, 20 m cells, all at 10 m; x0 = 0, z0 = -80 (world z = -north, so row j is at north 80 - 20 j)
  const t = { x0: 0, z0: -80, cell: 20, nx: 5, nz: 5, h: new Float32Array(25).fill(10) };
  // a street along north = 40 (row 2) whose lidar reads 15 m, a driveway along north = 80 (row 0)
  // reading 2 m, and a bridge along north = 0 (row 4) over a valley the lidar reads at 30 m
  const fine = (x, north) => (north > 70 ? 2 : north > 10 ? 15 : 30);
  const road = (north, k, f = 0) => ({ p: [0, north * 10, 800, north * 10], w: 8, k, f });
  const moved = fitRoads(t, [road(40, 'residential'), road(80, 'service'), road(0, 'primary', 2)], fine);
  assert.ok(moved > 0);
  const row = (j) => Array.from(t.h.slice(j * 5, j * 5 + 5));
  assert.deepEqual(row(2), [15, 15, 15, 15, 15]); // on the street
  assert.deepEqual(row(0), [2, 2, 2, 2, 2]); // on the driveway
  // 20 m from both the street and the driveway: the street wins, nearly fully (fading from 19 m)
  assert.ok(row(1).every((v) => Math.abs(v - 14.5) < 1e-6));
  assert.ok(row(3).every((v) => Math.abs(v - 14.5) < 1e-6));
  assert.deepEqual(row(4), [10, 10, 10, 10, 10]); // the bridge doesn't touch the ground
});

test('fitRails: track fits the ground after the streets; a bridge only where the lidar ground is the track (filled in)', async () => {
  const { fitRoads, fitRails } = await import('./terrain.mjs');
  // 9 columns x 5 rows of 20 m cells, all at 10 m; row j is at north 80 - 20 j
  const t = { x0: 0, z0: -80, cell: 20, nx: 9, nz: 5, h: new Float32Array(45).fill(10) };
  // a street along north = 0 (row 4) at 10 m; the track along north = 40 (row 2) at 20 m. The
  // track's bridge over x 80..160 crosses a valley in its east half (the lidar reads 0 m there)
  // and a filled-in embankment in its west half (the lidar reads the track, 20 m).
  const fine = (x, north) => (north < 10 ? 10 : x > 120 ? 0 : 20);
  fitRoads(t, [{ p: [0, 0, 1600, 0], w: 8, k: 'residential' }], fine);
  const rails = [{ p: [0, 400, 800, 400] }, { p: [800, 400, 1600, 400], b: 1 }];
  const decks = [{ k: 'rail', p: [800, 400, 1600, 400], h: [200, 200] }];
  const seabed = new Uint8Array(45);
  seabed[2 * 9 + 0] = 1; // harbour floor: left alone
  const moved = fitRails(t, rails, fine, decks, { seabed });
  assert.ok(moved > 0);
  const at = (i, j) => t.h[j * 9 + i];
  assert.equal(at(0, 2), 10); // seabed point
  assert.equal(at(2, 2), 20); // beside the track
  assert.equal(at(5, 2), 20); // the filled-in end of the bridge
  assert.equal(at(8, 2), 10); // over the valley the bridge leaves the ground alone
  assert.equal(at(2, 4), 10); // the street keeps its own points
});

test('fitWater: tidal sea gets the seabed from soundings, gaps filled between them, none = floor', () => {
  const nx = 20;
  const t = { x0: 0, z0: -19, cell: 1, nx, nz: 20, h: new Float32Array(nx * 20).fill(-2.8) };
  for (let j = 0; j < 20; j++) for (let i = 12; i < 20; i++) t.h[j * nx + i] = 8; // land east
  const sea = { p: flat([[0, 0], [11.5, 0], [11.5, 19], [0, 19]]) };
  const bed = new Float32Array(nx * 20).fill(NaN);
  for (let j = 0; j < 20; j++) { bed[j * nx + 0] = -10; bed[j * nx + 10] = -2; } // soundings on two lines
  const r = fitWater(t, [sea], { bed, tidal: () => true });
  assert.equal(sea.t, 1);
  assert.equal(r.tidal, 1);
  assert.ok(r.soundings >= 36, `${r.soundings}`);
  assert.equal(t.h[5 * nx], -10);
  assert.equal(t.h[5 * nx + 10], -2);
  const mid = t.h[5 * nx + 5];
  assert.ok(mid > -9 && mid < -3, `between the soundings: ${mid}`); // a smooth slope between them
  assert.equal(t.h[5 * nx + 15], 8); // land untouched
  assert.equal(r.seabed[5 * nx], 1);
  assert.equal(r.seabed[5 * nx + 5], 2);
  // no soundings at all: a flat floor below the lowest tide
  const t2 = { x0: 0, z0: -19, cell: 1, nx, nz: 20, h: new Float32Array(nx * 20).fill(-2.8) };
  const sea2 = { p: flat([[0, 0], [11.5, 0], [11.5, 19], [0, 19]]) };
  fitWater(t2, [sea2], { tidal: () => true, floor: -6 });
  assert.equal(t2.h[5 * nx + 5], -6);
  // not tidal (above the falls): dug just below its level as before
  const t3 = { x0: 0, z0: -19, cell: 1, nx, nz: 20, h: new Float32Array(nx * 20).fill(-0.5) };
  const river = { p: flat([[0, 0], [11.5, 0], [11.5, 19], [0, 19]]) };
  fitWater(t3, [river], { bed, tidal: () => false });
  assert.equal(river.t, undefined);
  assert.equal(t3.h[5 * nx + 5], -1.5);
});

test('maskRuns lists runs of set points', () => {
  assert.deepEqual(maskRuns(Uint8Array.from([0, 1, 2, 0, 0, 1])), [1, 2, 5, 1]);
});

test('encodeHeightsJson wraps the same Int16 bytes as base64 text', () => {
  const h = Float32Array.from([0, 12.34, -2.7, 300]);
  const j = JSON.parse(encodeHeightsJson(h));
  assert.equal(j.format, 'int16le-base64');
  assert.deepEqual(Buffer.from(j.i16, 'base64'), encodeHeights(h));
});

test('sampleDecks: a dropped lidar read is retried, so the overpasses keep their heights', async () => {
  const terrain = { x0: -100, z0: -100, cell: 20, nx: 11, nz: 11, h: new Float32Array(121).fill(5) };
  let calls = 0;
  const openTiff = async () => ({
    readRasters: async ({ width, height }) => {
      calls++;
      if (calls <= 2) throw new TypeError('fetch failed');
      return [new Float32Array(width * height).fill(12)]; // a deck 7 m over the ground
    },
  });
  const lines = [{ pts: [[-20, 0], [20, 0]], kind: 'road', hw: 5 }];
  const bbox = { south: 45.26, west: -66.07, north: 45.28, east: -66.05 };
  const [d] = await sampleDecks(bbox, lines, terrain, { openTiff, retryWait: 1, log: () => {} });
  assert.equal(calls, 3);
  assert.ok(d.h.every((h) => h === 120), `deck heights ${d.h}`);
  // giving up after the last try still fails loudly (the build stops rather than draw flat bridges)
  await assert.rejects(sampleDecks(bbox, lines, terrain, { openTiff: async () => ({ readRasters: async () => { throw new TypeError('fetch failed'); } }), retries: 2, retryWait: 1, log: () => {} }), /fetch failed/);
});

test('groundUnderBuildings: a building down a cliff keeps its measured roof; a tree over a house does not lift it', () => {
  // grid: the gorge (5 m) on the west half, the cliff top (25 m) on the east half
  const nx = 11; const nz = 11;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = i < 5 ? 5 : 25;
  const terrain = { x0: -100, z0: -100, cell: 20, nx, nz, h };
  const fine = (x) => (x < -2 ? 5 : 25);
  const sq = (x, y, s) => [x, y, x + s, y, x + s, y + s, x, y + s].map((v) => v * 10);
  // restaurant: from the gorge up onto the cliff top, roof measured 9 m over the cliff top
  const cliff = { p: sq(-15, 0, 20), z: 14, _roofY: 34 };
  // house on the cliff top under a tall tree: the surface model reads the tree
  const tree = { p: sq(30, 0, 10), z: 7, _roofY: 40 };
  // ordinary house: roof where the grid puts it
  const plain = { p: sq(30, 30, 10), z: 7, _roofY: 32 };
  const n = groundUnderBuildings([cliff, tree, plain], terrain, fine);
  assert.equal(n, 1);
  assert.equal(cliff.gy, 200); // roof 34 - height 14
  assert.equal(tree.gy, undefined);
  assert.equal(plain.gy, undefined);
  assert.ok(!('_roofY' in cliff) && !('_roofY' in tree) && !('_roofY' in plain));
});
