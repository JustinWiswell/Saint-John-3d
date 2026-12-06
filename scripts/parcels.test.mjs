import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parcelsToMap, simplifyRing } from './parcels.mjs';

const config = { bbox: { south: 45.225, west: -66.135, north: 45.315, east: -65.985 } };
const sq = (lon, lat, d) => [[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]];

test('lots become polygons with info; condo squares become points', () => {
  const rows = [
    { the_geom: { type: 'MultiPolygon', coordinates: [[sq(-66.06, 45.27, 0.0005)]] }, pan: '05875379', location: '100 PRINCE WILLIAM ST', descript: 'LAND & BUILDING', assess_yr: '2026', assess_val: '189400', trans_date: '2025-12-18T00:00:00.000', sale_val: '335000', tax_levy: '2944.03' },
    { the_geom: { type: 'MultiPolygon', coordinates: [[sq(-66.0599, 45.2701, 0.00002)]] }, pan: '05875400', location: '302-100 PRINCE WILLIAM', descript: 'CONDO UNIT 5', assess_val: '178800', tax_levy: '2779.27' },
    { the_geom: null, pan: '1' },
  ];
  const m = parcelsToMap(rows, config);
  assert.equal(m.parcels.length, 1);
  assert.equal(m.units.length, 1);
  const p = m.parcels[0];
  assert.deepEqual([p.n, p.a, p.v, p.y, p.s, p.t, p.x], ['05875379', '100 PRINCE WILLIAM ST', 189400, 2026, 335000, '2025-12-18', 2944.03]);
  assert.equal(m.units[0].d, 'CONDO UNIT 5');
});

test('simplify drops nearly straight points', () => {
  const ring = [[0, 0], [5, 0.05], [10, 0], [10, 10], [0, 10]];
  assert.equal(simplifyRing(ring, 0.4).length, 4);
});
