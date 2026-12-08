import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coastlineToSea, clipPolygon, signedArea, assembleRings, buildingHeight, processOverpass } from './osm-process.mjs';
import { sampleOverpass } from './make-sample-data.mjs';

const R = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
const area = (ring) => Math.abs(signedArea(ring));

test('coastline heading east puts the sea in the south (water on the right)', () => {
  const { sea } = coastlineToSea([[[-50, 50], [150, 50]]], R);
  assert.equal(sea.length, 1);
  assert.ok(Math.abs(area(sea[0]) - 5000) < 1, `area ${area(sea[0])}`);
  assert.ok(sea[0].every((p) => p[1] <= 50 + 1e-6));
});

test('coastline heading west puts the sea in the north', () => {
  const { sea } = coastlineToSea([[[150, 50], [-50, 50]]], R);
  assert.ok(sea[0].every((p) => p[1] >= 50 - 1e-6));
  assert.ok(Math.abs(area(sea[0]) - 5000) < 1);
});

test('corner bay: sea in bottom-left corner', () => {
  const { sea } = coastlineToSea([[[-10, 60], [60, -10]]], R);
  assert.equal(sea.length, 1);
  assert.ok(area(sea[0]) < 2000 && area(sea[0]) > 1000, `area ${area(sea[0])}`);
});

test('two crossings form two seas or one joined sea correctly', () => {
  // A channel: west-flowing line has water to the north, east-flowing to the south
  const chains = [[[150, 30], [-50, 30]], [[-50, 70], [150, 70]]];
  const { sea } = coastlineToSea(chains, R);
  const total = sea.reduce((s, r) => s + area(r), 0);
  assert.ok(Math.abs(total - 4000) < 1, `total ${total}`);
  // land on both sides: below 30 and above 70
  const { sea: sea2 } = coastlineToSea([[[-50, 30], [150, 30]], [[150, 70], [-50, 70]]], R);
  const total2 = sea2.reduce((s, r) => s + area(r), 0);
  assert.ok(Math.abs(total2 - 6000) < 1, `total2 ${total2}`);
});

test('closed island inside becomes land', () => {
  const { islands, sea } = coastlineToSea([[[10, 10], [20, 10], [20, 20], [10, 10]]], R);
  assert.equal(islands.length, 1);
  assert.equal(sea.length, 0);
});

test('clipPolygon clips to rectangle', () => {
  const c = clipPolygon([[-50, -50], [50, -50], [50, 50], [-50, 50]], R);
  assert.ok(Math.abs(area(c) - 2500) < 1e-6);
});

test('assembleRings joins split ways', () => {
  const rings = assembleRings([[[0, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1]]]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 5);
});

test('building heights', () => {
  assert.equal(buildingHeight({ height: '30 m' }), 30);
  assert.ok(Math.abs(buildingHeight({ 'building:levels': '3' }) - 10.6) < 1e-9);
  assert.equal(buildingHeight({ building: 'garage' }), 3.5);
});

test('sample data processes end to end', () => {
  const bbox = { south: 45.225, west: -66.135, north: 45.315, east: -65.985 };
  const map = processOverpass(sampleOverpass(bbox), { bbox, name: 'test' });
  assert.ok(map.roads.length > 20);
  assert.ok(map.buildings.length > 400);
  assert.ok(map.water.length >= 2, 'lake + sea');
  assert.equal(map.land.length, 1);
});

test('evenRoadWidths gives a road split into ways one width, but not across junctions or kinds', async () => {
  const { evenRoadWidths } = await import('./osm-process.mjs');
  const roads = [
    { k: 'motorway_link', w: 6, p: [0, 0, 2000, 0] }, // 200 m approach
    { k: 'motorway_link', w: 4.5, p: [2000, 0, 2200, 0] }, // 20 m bridge tagged lanes=1
    { k: 'motorway_link', w: 6, p: [2200, 0, 3000, 0] },
    { k: 'primary', w: 11, p: [3000, 0, 4000, 0] }, // another kind of road: kept
    { k: 'tertiary', w: 9, p: [5000, 0, 6000, 0] }, // three ways at a junction: each kept
    { k: 'tertiary', w: 7, p: [6000, 0, 7000, 0] },
    { k: 'tertiary', w: 8, p: [6000, 0, 6000, 1000] },
  ];
  assert.equal(evenRoadWidths(roads), 1);
  assert.deepEqual(roads.map((r) => r.w), [6, 6, 6, 11, 9, 7, 8]);
});

test('joinBridgeWays draws a bridge split into ways as one road', async () => {
  const { joinBridgeWays } = await import('../src/road-join.js');
  const street = { k: 'secondary', w: 8, p: [-100, 0, 0, 0] };
  const a = { k: 'motorway_link', w: 6, f: 3, p: [0, 0, 100, 0, 200, 50] };
  const b = { k: 'motorway_link', w: 6, f: 3, p: [200, 50, 300, 50] };
  const c = { k: 'motorway_link', w: 6, f: 3, p: [300, 50, 400, 0] };
  const other = { k: 'primary', w: 11, f: 2, p: [400, 0, 500, 0] }; // different road: kept apart
  const out = joinBridgeWays([street, b, c, a, other]);
  assert.equal(out.length, 3);
  assert.equal(out[0], street);
  const ramp = out.find((r) => r.k === 'motorway_link');
  assert.deepEqual(ramp.p, [0, 0, 100, 0, 200, 50, 300, 50, 400, 0]);
  assert.ok(out.includes(other));
});

test('joinBridgeWays carries a road straight on past a ramp that leaves it, keeping each width', async () => {
  const { joinBridgeWays } = await import('../src/road-join.js');
  const a = { k: 'secondary', w: 7, f: 3, p: [0, 0, 1000, 0] };
  const b = { k: 'secondary', w: 8, f: 3, p: [1000, 0, 2000, 0] };
  const ramp = { k: 'motorway_link', w: 4.5, f: 3, p: [1000, 0, 1800, -400] };
  const out = joinBridgeWays([a, ramp, b]);
  assert.equal(out.length, 2);
  const through = out.find((r) => r.k === 'secondary');
  assert.deepEqual(through.p, [0, 0, 1000, 0, 2000, 0]);
  assert.equal(through.w, 8);
  assert.deepEqual(through.ws, [7, 7, 8]);
  assert.ok(out.includes(ramp));
});
