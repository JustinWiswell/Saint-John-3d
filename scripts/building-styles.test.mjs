import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyBuildings } from './building-styles.mjs';
import { useOf, styleFor } from '../src/building-style.js';
import { addKitBuilding, orientedBox, wallRuns, T, STYLES } from '../src/building-kit.js';
import { makeProjection } from './osm-process.mjs';

const proj = makeProjection({ south: 45.225, west: -66.135, north: 45.315, east: -65.985 }).project;
// a w x d rectangle centred at metres (x, y), as a decimetre ring
const rect = (x, y, w, d) => [x - w / 2, y - d / 2, x + w / 2, y - d / 2, x + w / 2, y + d / 2, x - w / 2, y + d / 2].map((v) => Math.round(v * 10));

test('assessment descriptions: houses, apartments, industry', () => {
  assert.equal(useOf('RESIDENCE, GARAGE & LOT'), 'res');
  assert.equal(useOf('Garden Home & Lot'), 'res');
  assert.equal(useOf('APT BLDG & LOT'), 'apt');
  assert.equal(useOf('OFFICE,WAREHOUSE & LOT'), 'ind');
  assert.equal(useOf('CHURCH & LOT'), 'other');
  assert.equal(useOf(''), null);
});

test('style rules', () => {
  assert.equal(styleFor({ area: 120, height: 8, use: 'res', core: null }), 'h');
  assert.equal(styleFor({ area: 120, height: 8, use: null, core: 'wood' }), 'w');
  assert.equal(styleFor({ area: 600, height: 15, use: 'other', core: 'brick' }), 'b');
  assert.equal(styleFor({ area: 900, height: 60, use: 'other', core: 'brick' }), 'c'); // towers
  assert.equal(styleFor({ area: 5000, height: 10, use: null, core: null }), 'i');
  assert.equal(styleFor({ area: 3000, height: 9, use: 'res', core: null }), 'c'); // big, but somebody's home
  assert.equal(styleFor({ area: 300, height: 7, use: 'ind', core: null }), 'i');
});

test('buildings take the style of their lot and area', () => {
  const [ux, uy] = proj(45.2727, -66.0612); // Uptown
  const [sx, sy] = proj(45.3005, -66.08); // Millidgeville
  const buildings = [
    { p: rect(ux, uy, 20, 30), z: 14 },
    { p: rect(sx, sy, 10, 12), z: 8 },
    { p: rect(sx + 200, sy, 30, 40), z: 9 },
  ];
  const parcels = [
    { p: rect(sx, sy, 30, 40), d: 'RESIDENCE & LOT' },
    { p: rect(sx + 200, sy, 60, 60), d: 'WAREHOUSE & LOT' },
  ];
  const counts = classifyBuildings(buildings, parcels, proj);
  assert.deepEqual(buildings.map((b) => b.k), ['b', 'h', 'i']);
  assert.deepEqual(counts, { b: 1, h: 1, i: 1 });
});

test('oriented box finds the long side of a turned rectangle', () => {
  const a = Math.PI / 6;
  const pts = [[-10, -4], [10, -4], [10, 4], [-10, 4]].map(([x, z]) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]);
  const box = orientedBox(pts);
  assert.ok(Math.abs(box.length - 20) < 1e-6 && Math.abs(box.half - 4) < 1e-6);
  assert.ok(Math.abs(Math.abs(box.ax * Math.cos(a) + box.az * Math.sin(a)) - 1) < 1e-6);
});

function collect() {
  const v = [];
  const t = [];
  return { v, t, get nv() { return v.length; }, vert(x, y, z, c, u, w, tile) { v.push({ x, y, z, u, tile }); return v.length - 1; }, tri(a, b, c) { t.push([a, b, c]); } };
}

test('a house gets a gable roof: ridge at the top, eaves below, all roof faces point up', () => {
  const b = collect();
  // walls facing out: clockwise in x-z (as World.addBuilding orders them)
  const ring = [[0, 0], [0, 8], [12, 8], [12, 0]];
  const { eave } = addKitBuilding(b, ring, [], { bottom: 0, top: 8, base: 0, style: 'h', hash: 1 });
  assert.ok(eave < 8 && eave >= 5);
  const ys = b.v.map((p) => p.y);
  assert.equal(Math.max(...ys), 8);
  const roof = b.t.filter(([i]) => b.v[i].tile === 6);
  assert.ok(roof.length >= 4);
  for (const [i, j, k] of roof) {
    const A = b.v[i]; const B = b.v[j]; const C = b.v[k];
    const ny = (B.z - A.z) * (C.x - A.x) - (B.x - A.x) * (C.z - A.z);
    assert.ok(ny > 0, 'roof triangle faces up');
  }
});

test('rowhouse cornice stands out from the walls', () => {
  const b = collect();
  const ring = [[0, 0], [0, 8], [12, 8], [12, 0]];
  addKitBuilding(b, ring, [], { bottom: 0, top: 10, base: 0, style: 'w', hash: 3 });
  const xs = b.v.map((p) => p.x);
  assert.ok(Math.min(...xs) < -0.3 && Math.max(...xs) > 12.3);
});

test('lidar roofs: pitched old-city houses become cottages, flat ones stay rowhouses', () => {
  assert.equal(styleFor({ area: 110, height: 9, use: 'res', core: 'wood', roof: 'g' }), 'o');
  assert.equal(styleFor({ area: 110, height: 9, use: 'res', core: 'wood', roof: 'f' }), 'w');
  assert.equal(styleFor({ area: 110, height: 9, use: 'res', core: null, roof: 'x' }), 'h');
  assert.equal(styleFor({ area: 110, height: 9, use: 'res', core: null, roof: 'f' }), 'w');
  assert.equal(styleFor({ area: 110, height: 5, use: 'res', core: null, roof: 'f' }), 'h');
});

test('street details: door, steps and a bay window on the wall facing the street', async () => {
  const { addHouseDetails, frontWall } = await import('../src/building-details.js');
  const b = collect();
  // 7 m wide, 12 m deep rowhouse; the street runs along z = -8 (in front of the z = 0 wall)
  const outer = [[0, 0], [0, 12], [7, 12], [7, 0]];
  const road = (x) => ({ x, z: -8 });
  const f = frontWall(outer, road);
  assert.ok(f && Math.abs(f.nz + 1) < 1e-9, 'front faces the street');
  assert.ok(addHouseDetails(b, { outer, style: 'w', hash: 5, eave: 9, top: 9, bottom: 0, floorH: 3, wallHex: 0xaabbcc }, () => 0, road));
  assert.ok(b.v.some((p) => p.tile === 9), 'door');
  assert.ok(Math.min(...b.v.map((p) => p.z)) < -0.6, 'steps and bay stand out in front');
});

test('hip roof from the lidar: four faces up to the measured ridge, all facing up', () => {
  const b = collect();
  const ring = [[0, 0], [0, 10], [20, 10], [20, 0]];
  const { eave } = addKitBuilding(b, ring, [], { bottom: 0, top: 12, base: 0, style: 'c', hash: 2, roof: 'p', rise: 3 });
  assert.equal(eave, 9);
  const roof = b.t.filter(([i]) => b.v[i].tile === 6);
  assert.ok(roof.length >= 4);
  for (const [i, j, k] of roof) {
    const A = b.v[i]; const B = b.v[j]; const C = b.v[k];
    assert.ok((B.z - A.z) * (C.x - A.x) - (B.x - A.x) * (C.z - A.z) > 0, 'faces up');
  }
  assert.ok(Math.abs(Math.max(...b.v.map((p) => p.y)) - 12) < 1e-6);
});

test('wall stretches: slight lidar wobbles stay one wall, real corners split', () => {
  const runs = wallRuns([[0, 0], [10, 0], [10, 5], [5, 5.2], [0, 5]]);
  assert.deepEqual(runs.map((r) => r.edges.length), [1, 1, 2, 1]);
  assert.ok(Math.abs(runs[2].len - 10.008) < 0.01);
  // a long gentle curve (each bend under 15 degrees) still splits where it strays from straight
  const arc = [];
  for (let a = 0; a <= 90; a += 10) arc.push([20 * Math.cos((a * Math.PI) / 180), 20 * Math.sin((a * Math.PI) / 180)]);
  const curved = wallRuns([...arc, [0, 0]]);
  assert.ok(curved.length > 4);
});

test('commercial buildings get a parapet edge', () => {
  const b = collect();
  addKitBuilding(b, [[0, 0], [0, 30], [40, 30], [40, 0]], [], { bottom: 0, top: 20, base: 0, style: 'c', hash: 5 });
  const xs = b.v.map((p) => p.x);
  assert.ok(Math.min(...xs) < -0.2 && Math.max(...xs) > 40.2);
});

test('windows: whole ones per wall, none across a corner or under the roof edge', () => {
  const b = collect();
  // a 9.9 m wall and a 2 m wall (too short for a window) under a gable
  const ring = [[0, 0], [0, 9.9], [2, 9.9], [2, 0]];
  const { eave } = addKitBuilding(b, ring, [], { bottom: 0, top: 9, base: 0, style: 'h', hash: 2 });
  const walls = b.t.filter(([i]) => b.v[i].tile !== 6 && b.v[i].tile !== STYLES.h.roof);
  for (const [i, j, k] of walls) {
    const tri = [b.v[i], b.v[j], b.v[k]];
    const us = tri.map((p) => p.u);
    const above = tri.some((p) => p.y > eave + 0.01);
    const span = Math.max(...us) - Math.min(...us);
    // every wall quad spans whole tiles, sits inside one tile, or uses the plain strip
    const whole = Math.abs(span - Math.round(span)) < 1e-6 && Math.abs(Math.min(...us) - Math.round(Math.min(...us))) < 1e-6;
    const plain = Math.min(...us) >= 0.05 - 1e-9 && Math.max(...us) <= 0.17 + 1e-9;
    const centred = Math.min(...us) >= 0 && Math.max(...us) <= 1;
    if (above) assert.ok(plain, 'gable above the eaves has no window');
    else assert.ok(whole || plain || centred);
  }
});

test('a row of houses: one building, each house painted its own colour, windows per house', () => {
  const b = { v: [], t: [], get nv() { return this.v.length; }, vert(x, y, z, c, u, w, tile) { this.v.push({ x, y, z, c, u, tile }); return this.v.length - 1; }, tri(a, c, d) { this.t.push([a, c, d]); } };
  // a 20 m front split at x = 10 between two lots (walls facing out: clockwise in x-z)
  const ring = [[0, 0], [0, 10], [10, 10], [20, 10], [20, 0], [10, 0]];
  const houses = [0, 0, 1, 1, 1, 0];
  addKitBuilding(b, ring, [], { bottom: 0, top: 9, base: 0, style: 'w', hash: 11, houses });
  const front = b.v.filter((p) => (p.tile % Object.keys(T).length) === STYLES.w.wall && Math.abs(p.z - 10) < 1e-9);
  const left = front.filter((p) => p.x < 10 - 1e-9).map((p) => p.c.join());
  const right = front.filter((p) => p.x > 10 + 1e-9).map((p) => p.c.join());
  assert.ok(left.length && right.length);
  assert.ok(!left.some((c) => right.includes(c)), 'the two houses differ in colour');
});
