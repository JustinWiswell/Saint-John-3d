import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parcelCentre, toLatLon, appleMapsUrl, googleMapsUrl, isApple } from '../src/maplink.js';
import { pointIn } from '../src/parcels.js';
import { makeProjection } from './osm-process.mjs';

test('centre of a square lot', () => {
  assert.deepEqual(parcelCentre([0, 0, 100, 0, 100, 100, 0, 100], [5, 5], pointIn), [50, 50]);
});

test('U-shaped lot whose centre is outside falls back to the tapped point', () => {
  // U opening upward: centre lands in the empty notch
  const u = [0, 0, 300, 0, 300, 300, 200, 300, 200, 50, 100, 50, 100, 300, 0, 300];
  assert.deepEqual(parcelCentre(u, [50, 200], pointIn), [50, 200]);
});

test('round-trips with the build projection', () => {
  const bbox = { south: 45.225, north: 45.315, west: -66.135, east: -65.985 };
  const proj = makeProjection(bbox);
  const origin = { lat: proj.lat0, lon: proj.lon0, mLat: proj.mLat, mLon: proj.mLon };
  const [x, y] = proj.project(45.2733, -66.0633); // King's Square
  const ll = toLatLon([x * 10, y * 10], origin);
  assert.ok(Math.abs(ll.lat - 45.2733) < 1e-7);
  assert.ok(Math.abs(ll.lon + 66.0633) < 1e-7);
});

test('maps urls', () => {
  const p = { lat: 45.2733, lon: -66.0633 };
  assert.equal(appleMapsUrl(p, '1 King St'), 'https://maps.apple.com/?ll=45.273300,-66.063300&q=1%20King%20St');
  assert.equal(googleMapsUrl(p), 'https://www.google.com/maps/search/?api=1&query=45.273300%2C-66.063300');
  assert.equal(isApple({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(isApple({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }), false);
});
