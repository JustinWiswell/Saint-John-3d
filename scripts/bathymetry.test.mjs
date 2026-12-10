import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageIds, pickNonna, axisLabels, depthAt, bedOnGrid } from './bathymetry.mjs';

test('pickNonna prefers the 10 m grid, then 100 m', () => {
  const ids = coverageIds('<wcs:CoverageId>caris__NONNA 100</wcs:CoverageId><wcs:CoverageId>other__x</wcs:CoverageId><wcs:CoverageId>caris__NONNA 10</wcs:CoverageId>');
  assert.deepEqual(pickNonna(ids), ['caris__NONNA 10', 'caris__NONNA 100']);
});

test('axisLabels finds latitude and longitude axes', () => {
  assert.deepEqual(axisLabels('<gml:Envelope axisLabels="Lat Long" srsName="x">'), { lat: 'Lat', lon: 'Long' });
  assert.deepEqual(axisLabels('<gml:Envelope axisLabels="Long Lat">'), { lat: 'Lat', lon: 'Long' });
});

test('bedOnGrid turns depths below chart datum into heights from mean water', () => {
  // 4 x 4 cells of 0.001 deg; depth 12 m everywhere but a drying bank (-1) in one corner
  const g = { west: 0, north: 0.004, dx: 0.001, dy: 0.001, W: 4, H: 4, z: new Float32Array(16).fill(12) };
  g.z[0] = -1;
  g.z[15] = NaN;
  const deg = { mLat: 111000, mLon: 78000 };
  assert.equal(depthAt(g, 0.0035, 0.0015, 1, deg), 12);
  assert.ok(Number.isNaN(depthAt(g, 0.0005, 0.0035, 1, deg)));
  const terrain = { nx: 2, nz: 1, x0: 0.0005 * 78000, z0: -0.0035 * 111000, cell: 78 };
  const proj = { lat0: 0, lon0: 0, ...deg };
  const { bed, sign } = bedOnGrid(g, terrain, proj, 4.46);
  assert.equal(sign, 1);
  // each grid point averages the soundings within half a grid cell: the 2 x 2 cells around it
  assert.ok(Math.abs(bed[0] - (-(-1 + 12 * 3) / 4 - 4.46)) < 1e-5); // part drying bank (1 m above chart datum)
  assert.ok(Math.abs(bed[1] - (-12 - 4.46)) < 1e-5);
});
