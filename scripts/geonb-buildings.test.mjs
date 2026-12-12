import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geonbHeight, geonbToBuildings, mergeBuildings } from './geonb-buildings.mjs';

const bbox = { south: 45.225, west: -66.135, north: 45.315, east: -65.985 };
const square = (lon, lat, d) => [[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]];

test('height is roof minus ground, rejects nonsense', () => {
  assert.equal(geonbHeight({ min_g_elev: 10, max_b_elev: 32.5 }), 22.5);
  assert.equal(geonbHeight({ min_g_elev: 10, max_b_elev: 10.5 }), null);
  assert.equal(geonbHeight({ min_g_elev: null, max_b_elev: 20 }), null);
  assert.equal(geonbHeight({}), null);
});

test('features become buildings with holes and default height', () => {
  const feats = [
    { id: 1, properties: { min_g_elev: 5, max_b_elev: 25 }, geometry: { type: 'Polygon', coordinates: [square(-66.06, 45.27, 0.0005), square(-66.0599, 45.2701, 0.0001)] } },
    { id: 2, properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[square(-66.05, 45.27, 0.0003)], [square(-66.04, 45.27, 0.0003)]] } },
    { id: 3, properties: {}, geometry: { type: 'Polygon', coordinates: [square(-70, 40, 0.001)] } }, // outside the area
  ];
  const b = geonbToBuildings(feats, bbox);
  assert.equal(b.length, 3);
  assert.equal(b[0].z, 20);
  assert.equal(b[0].h.length, 1);
  assert.equal(b[1].z, 7);
});

test('merge keeps OSM buildings only where GeoNB has none', () => {
  const g = [{ p: [0, 0, 100, 0, 100, 100, 0, 100], z: 10 }];
  const osm = [
    { p: [10, 10, 90, 10, 90, 90, 10, 90], z: 8 }, // same building
    { p: [500, 500, 600, 500, 600, 600, 500, 600], z: 8 }, // new building
  ];
  const { buildings, osmAdded } = mergeBuildings(g, osm);
  assert.equal(osmAdded, 1);
  assert.equal(buildings.length, 2);
});

test('buildings sitting across a street are raised or dropped', async () => {
  const { liftOverRoads } = await import('./geonb-buildings.mjs');
  const b = [
    { p: [0, 0, 100, 0, 100, 100, 0, 100], z: 12, s: 'g' }, // pedway across the street
    { p: [300, 0, 400, 0, 400, 100, 300, 100], z: 4, s: 'g' }, // low canopy across the street
    { p: [0, 500, 100, 500, 100, 600, 0, 600], z: 12, s: 'g' }, // beside the street
  ];
  const roads = [{ k: 'primary', w: 10, p: [-200, 50, 600, 50] }];
  const { buildings, lifted, dropped } = liftOverRoads(b, roads);
  assert.equal(lifted, 1);
  assert.equal(dropped, 1);
  assert.equal(buildings.length, 2);
  assert.equal(buildings[0].m, 4.5);
  assert.equal(buildings[1].m, undefined);
});

import { clearAreas } from './geonb-buildings.mjs';
import { makeProjection } from './osm-process.mjs';

test('clear areas drop the buildings whose middle is inside, and keep the rest', () => {
  const proj = makeProjection({ south: 45, west: -66.1, north: 45.1, east: -66 });
  const sq = (lat, lon) => {
    const [x, y] = proj.project(lat, lon).map((v) => Math.round(v * 10));
    return { p: [x, y, x + 100, y, x + 100, y + 100, x, y + 100] };
  };
  const inside = sq(45.05, -66.05);
  const outside = sq(45.08, -66.02);
  const area = { name: 'yard', polygon: [[45.04, -66.06], [45.06, -66.06], [45.06, -66.04], [45.04, -66.04]] };
  const { buildings, cleared } = clearAreas([inside, outside], [area], proj);
  assert.equal(cleared, 1);
  assert.deepEqual(buildings, [outside]);
  assert.equal(clearAreas([inside], [], proj).cleared, 0);
  // inside is 10 m x 10 m: a warehouse-sized limit keeps it
  assert.equal(clearAreas([inside], [{ ...area, maxArea: 50 }], proj).cleared, 0);
  assert.equal(clearAreas([inside], [{ ...area, maxArea: 300 }], proj).cleared, 1);
});

import { removeBuildings } from './geonb-buildings.mjs';

test('removed buildings: the outline under the point goes, or the nearest within 10 m', () => {
  const proj = makeProjection({ south: 45, west: -66.1, north: 45.1, east: -66 });
  const sq = (lat, lon) => {
    const [x, y] = proj.project(lat, lon).map((v) => Math.round(v * 10));
    return { p: [x, y, x + 200, y, x + 200, y + 200, x, y + 200] }; // 20 m square, corner at the point
  };
  const a = sq(45.05, -66.05);
  const b = sq(45.08, -66.02);
  const on = { name: 'on roof', at: [45.05 + 10 / proj.mLat, -66.05 + 10 / proj.mLon] };
  let r = removeBuildings([a, b], [on], proj);
  assert.deepEqual(r.buildings, [b]);
  assert.equal(r.removed, 1);
  const near = { name: 'just off', at: [45.05 + 10 / proj.mLat, -66.05 - 5 / proj.mLon] }; // 5 m west of the wall
  assert.deepEqual(removeBuildings([a, b], [near], proj).buildings, [b]);
  const far = { name: 'far', at: [45.06, -66.06] };
  r = removeBuildings([a, b], [far], proj);
  assert.equal(r.removed, 0);
  assert.deepEqual(r.unmatched, ['far']);
});
