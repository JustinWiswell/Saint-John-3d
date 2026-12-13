import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HarbourAis, aisKind, sameName } from '../src/ais.js';

const origin = { lat: 45.27, lon: -66.06, mLat: 111000, mLon: 78500 };
// a couple of hours ago: the feed forgets reports older than a day, so a fixed date would go stale
const T0 = Math.floor(Date.now() / 60e3) * 60e3 - 2 * 3600e3;

function boat(fixes) {
  const ais = new HarbourAis(origin);
  const v = ais.vessel(1, { name: 'TEST', type: 52 });
  for (const [dt, lat, lon, sog, cog, hdg] of fixes) ais.addFix(v, T0 + dt * 1000, lat, lon, sog, cog, hdg);
  return { ais, v };
}

test('moves in a straight line between reports and turns the short way', () => {
  const { ais, v } = boat([[0, 45.27, -66.06, 5, 350, 350], [60, 45.271, -66.06, 5, 10, 10]]);
  const s = ais.stateAt(v, T0 + 30e3);
  assert.ok(Math.abs(s.z - -55.5) < 0.5, `halfway north (z ${s.z})`);
  assert.ok(s.hdg < 1 || s.hdg > 359, `heading through north, not round by south (${s.hdg})`);
});

test('hidden before its first report, and once a moving boat has gone quiet', () => {
  const { ais, v } = boat([[0, 45.27, -66.06, 6, 90, 90]]);
  assert.equal(ais.stateAt(v, T0 - 120e3), null);
  const ahead = ais.stateAt(v, T0 + 30e3);
  assert.ok(ahead.x > 88 && ahead.x < 97, `carries on east at 6 kn (${ahead.x})`);
  assert.equal(ais.stateAt(v, T0 + 10 * 60e3), null);
});

test('a boat lying still stays put between sparse reports', () => {
  const { ais, v } = boat([[0, 45.27, -66.06, 0, null, 511], [3600, 45.27, -66.06, 0, null, 511]]);
  const s = ais.stateAt(v, T0 + 1800e3);
  assert.ok(s && Math.abs(s.x) < 0.01 && s.sog === 0);
  assert.ok(ais.stateAt(v, T0 + 3600e3 + 90 * 60e3), 'still there 90 min after the last report');
});

test('types and names', () => {
  assert.equal(aisKind(52).kind, 'tug');
  assert.equal(aisKind(50).label, 'Pilot boat');
  assert.equal(aisKind(71).kind, 'cargo');
  assert.ok(sameName('CMA CGM SURABAYA', 'CGM SURABAYA'));
  assert.ok(!sameName('D6', 'D6'), 'too short to match safely');
});

test("the map site's copy fills in names and the day's track", () => {
  const ais = new HarbourAis(origin);
  const feat = (t, lat) => ({ type: 'Feature', id: 7, geometry: { type: 'Point', coordinates: [-66.06, lat] }, properties: { mmsi: 7, seen: new Date(t).toISOString(), sog: 3 } });
  ais.absorbSnapshot({
    list: { features: [feat(T0 + 120e3, 45.272)] },
    details: [[7, { name: 'ATLANTIC BEAR', type: 52, length: 30 }]],
    tracks: [[7, { type: 'Feature', geometry: { coordinates: [[-66.06, 45.27], [-66.06, 45.271]] }, properties: { times: [new Date(T0).toISOString(), new Date(T0 + 60e3).toISOString()], sog: [3, 3] } }]],
  });
  const v = ais.vessels.get(7);
  assert.equal(v.name, 'ATLANTIC BEAR');
  assert.equal(v.length, 30);
  assert.equal(v.fixes.length, 3);
});

test('a track of a single report (a Point) still counts', () => {
  const ais = new HarbourAis(origin);
  ais.absorbTrack(7, { type: 'Feature', geometry: { type: 'Point', coordinates: [-66.06, 45.27] }, properties: { times: [new Date(T0).toISOString()], sog: [0], cog: [0], heading: [90] } });
  assert.equal(ais.vessels.get(7)?.fixes.length, 1);
});
