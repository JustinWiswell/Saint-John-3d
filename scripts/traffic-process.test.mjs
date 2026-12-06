import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processTraffic, buildRailGraph, longestRoute, joinWays, polylineLength } from './traffic-process.mjs';
import { sampleTrafficOverpass } from './make-sample-data.mjs';

const config = { bbox: { south: 45.225, west: -66.135, north: 45.315, east: -65.985 } };
const R = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
const flatProject = (lat, lon) => [lon, lat];
const way = (nodes, coords, tags = { railway: 'rail' }) => ({
  type: 'way', tags, nodes, geometry: coords.map(([x, y]) => ({ lat: y, lon: x })),
});

test('train route does not reverse through a switch onto the other leg', () => {
  // Main line 0..1000 along x. A branch leaves at x=500 heading north-east.
  // Going main-west -> branch is fine; the longest run must not use the sharp reverse turn
  // from the branch back onto the main line towards the east.
  const ways = [
    way([1, 2, 3], [[0, 0], [500, 0], [1000, 0]]),
    way([2, 4, 5], [[500, 0], [700, 150], [900, 400]]),
  ];
  const g = buildRailGraph(ways, flatProject, R);
  const route = longestRoute(g);
  assert.ok(route);
  // valid runs: 0 -> 1000 (1000 m) or 0 -> branch end (~1070 m); never 1000 -> branch end via a sharp turn
  const ends = [route.pts[0], route.pts[route.pts.length - 1]].map((p) => p.join(','));
  assert.ok(ends.includes('0,0'), `route ends ${ends}`);
  assert.ok(Math.abs(route.len - polylineLength(route.pts)) < 1e-6);
});

test('sidings cost more, but the route still uses real track length', () => {
  const ways = [
    way([1, 2], [[0, 0], [2000, 0]]),
    way([2, 3], [[2000, 0], [2600, 0]], { railway: 'rail', service: 'yard' }),
  ];
  const route = longestRoute(buildRailGraph(ways, flatProject, R));
  assert.equal(Math.round(route.len), 2600);
});

test('ferry ways are joined and flipped into one chain', () => {
  const chains = joinWays([
    way([3, 4], [[30, 0], [40, 0]]),
    way([2, 1], [[20, 0], [10, 0]]),
    way([2, 3], [[20, 0], [30, 0]]),
  ]);
  assert.equal(chains.length, 1);
  assert.equal(chains[0].length, 4);
});

test('sample data gives a route, track and a ferry starting inside the map', () => {
  const t = processTraffic(sampleTrafficOverpass(config.bbox), config, { x: 1 });
  assert.ok(t.rail.length >= 3);
  assert.equal(t.routes.length, 1);
  assert.ok(t.routes[0].len > 5000, `route ${t.routes[0].len}`);
  assert.ok(t.ferry);
  assert.ok(t.ferry.osmLen > polylineLength([[0, 0], [1, 1]]));
  assert.deepEqual(t.settings, { x: 1 });
  // the sample main line runs off both sides of the map; the branch ends inside it
  assert.equal(t.routes[0].e0 && t.routes[0].e1, 1, JSON.stringify({ e0: t.routes[0].e0, e1: t.routes[0].e1 }));
  assert.ok(t.rect.maxX > t.rect.minX);
});

test('a track that dead-ends inside the map is not marked as leaving it', () => {
  const ways = [way([1, 2, 3], [[-500, 0], [500, 0], [5000, 0]])];
  const g = buildRailGraph(ways, flatProject, { minX: 0, minY: -1000, maxX: 10000, maxY: 1000 });
  assert.ok(g.exits.has(2));
  assert.ok(!g.exits.has(3));
});
