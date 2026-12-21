import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilotWindows, inHeardArea, cutTrack, findShips, leftShips, STATION } from './ais-snapshot.mjs';
import { reports, mergeLog } from './ais-log.mjs';

const H = 3600e3;
const now = Date.parse('2026-12-20T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const station = { station: { source: STATION, bbox: [45.13, -66.0955, 45.29, -66.0] } };
// a ship turned off its berth by the tugs and sailing out past Partridge Island into the Bay
const pts = [[-66.06, 45.27], [-66.065, 45.24], [-66.07, 45.2], [-66.2, 45.0], [-65.5, 44.5]];
const track = (t0) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: { mmsi: 525119170, name: 'CMA CGM HOMERE', times: pts.map((_, i) => iso(t0 + i * 600e3)), sog: [0, 4, 8, 12, 14], cog: [180, 180, 190, 200, 210], heading: [180, 181, 190, 200, 210] } });

test('pilot board names with the time around their moves, no barges', () => {
  const ships = { pilotJobs: [
    { name: 'CMA CGM HOMERE', time: now - 50 * H }, { name: 'CMA CGM HOMERE', time: now - 40 * H },
    { name: 'BARGE FUNDY RESPONDER', time: now - 30 * H }, { name: "NOR'EASTER", time: now - 400 * H },
  ] };
  assert.deepEqual(pilotWindows(ships, now - 168 * H, now), [{ name: 'CMA CGM HOMERE', from: now - 74 * H, to: now - 16 * H }]);
});

test('heard area: the harbour box cut to the station\u2019s own box', () => {
  const keep = inHeardArea(station);
  assert.ok(keep(-66.06, 45.27));
  assert.ok(!keep(-66.2, 45.2)); // west of what the station hears
  assert.ok(!keep(-65.5, 44.5)); // out in the Bay
  assert.equal(inHeardArea({}), null);
});

test('cutTrack keeps only the reports inside, with their times and speeds', () => {
  const t = cutTrack(track(now), inHeardArea(station));
  assert.equal(t.geometry.coordinates.length, 3);
  assert.deepEqual(t.properties.sog, [0, 4, 8]);
  assert.equal(t.properties.times[2], iso(now + 1200e3));
  assert.equal(cutTrack(track(now), () => false), null);
});

test('findShips picks the ship of that name, not a yacht, most recently heard', async () => {
  const get = async () => ({ features: [
    { id: 1, properties: { mmsi: 1, name: "NOR'EASTER", length: 13, seen: iso(now) } },
    { id: 2, properties: { mmsi: 2, name: "NOR'EASTER", length: 184, seen: iso(now - H) } },
    { id: 3, properties: { mmsi: 3, name: 'NOR EASTER II', length: 184, seen: iso(now) } },
  ] });
  const [hit] = await findShips(get, ['NOR EASTER']);
  assert.equal(hit.mmsi, 2);
});

test('leftShips: tracks cut to the station area, marked as the station\u2019s, skips names on the list', async () => {
  const asked = [];
  const get = async (p) => {
    asked.push(p);
    if (p.startsWith('/v1/stations/')) return station;
    if (p.startsWith('/v1/vessels?q=')) return { features: [{ id: 525119170, properties: { mmsi: 525119170, name: 'CMA CGM HOMERE', length: 170, type: 71, source: 'aishub', seen: iso(now) } }] };
    return track(now - 30 * H);
  };
  const r = await leftShips(get, [{ name: 'CMA CGM HOMERE', from: now - 36 * H, to: now - 12 * H }, 'ATLANTIC BEAR'], { skip: new Set(['ATLANTIC BEAR']), log: () => {} });
  assert.deepEqual(r.left, [[525119170, { source: STATION, name: 'CMA CGM HOMERE', type: 71, length: 170 }]]);
  assert.equal(r.tracks.length, 2); // two 12-hour pieces
  assert.ok(r.tracks.every(([, t]) => t.geometry.coordinates.length === 3));
  assert.deepEqual(r.tried, ['CMA CGM HOMERE']);
  assert.ok(!asked.some((p) => p.includes('ATLANTIC')));
});

test('leftShips skips everything if the station\u2019s area is unknown', async () => {
  const get = async (p) => (p.startsWith('/v1/stations/') ? {} : assert.fail('asked ' + p));
  const r = await leftShips(get, ['CMA CGM HOMERE'], { log: () => {} });
  assert.deepEqual(r.left, []);
});

test('the log keeps ships that left, from their station-marked entry', () => {
  const t0 = now - 30 * H;
  const snap = { at: iso(now), list: { features: [] }, details: [], left: [[525119170, { source: STATION, name: 'CMA CGM HOMERE', length: 170 }], [111111111, { source: 'aishub', name: 'X' }]], tracks: [[525119170, cutTrack(track(t0), inHeardArea(station))], [111111111, track(t0)]] };
  const r = reports(snap);
  assert.deepEqual([...r.keys()], ['525119170']);
  assert.equal(r.get('525119170').fixes.length, 3);
  const days = mergeLog(new Map(), snap, now);
  assert.equal([...days.values()][0].vessels[0].name, 'CMA CGM HOMERE');
});
