import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reports, thin, mergeLog, indexOf, backfill, volunteer, CREDIT } from './ais-log.mjs';

const STATION = 'station:ed25519:abc';
const now = Date.parse('2026-12-18T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString().replace('.000', '');

function snap(at, boats) {
  return {
    at: iso(at),
    list: { features: boats.map((b) => ({ id: b.mmsi, geometry: { type: 'Point', coordinates: b.fixes.at(-1).slice(1, 3) }, properties: { mmsi: b.mmsi, seen: iso(b.fixes.at(-1)[0]), sog: b.fixes.at(-1)[3], source: b.source, name: b.name } })) },
    details: boats.map((b) => [b.mmsi, { length: 30, type: 52, source: b.source }]),
    tracks: boats.map((b) => [b.mmsi, { type: 'Feature', geometry: { type: 'LineString', coordinates: b.fixes.map((f) => f.slice(1, 3)) }, properties: { times: b.fixes.map((f) => iso(f[0])), sog: b.fixes.map((f) => f[3]), cog: b.fixes.map(() => 90), heading: b.fixes.map(() => 91) } }]),
  };
}
const tug = (t0, n, step, sog = 5) => Array.from({ length: n }, (_, i) => [t0 + i * step, -66.06 + i * 1e-4, 45.27, sog]);

test('volunteer receivers only', () => {
  assert.ok(volunteer(STATION));
  assert.ok(volunteer('udp:x'));
  assert.ok(!volunteer('aishub'));
  assert.ok(!volunteer(undefined));
});

test('keeps boats heard by a volunteer receiver, inside the harbour, with their details', () => {
  const s = snap(now, [
    { mmsi: 316000001, source: STATION, name: 'ATLANTIC BEAR', fixes: tug(now - 3600e3, 5, 60e3) },
    { mmsi: 316000002, source: 'aishub', fixes: tug(now - 3600e3, 5, 60e3) },
  ]);
  s.tracks[0][1].geometry.coordinates.push([-64, 45]); // out at sea: dropped
  s.tracks[0][1].properties.times.push(iso(now));
  const r = reports(s);
  assert.deepEqual([...r.keys()], ['316000001']);
  const b = r.get('316000001');
  assert.equal(b.props.name, 'ATLANTIC BEAR');
  assert.equal(b.props.source, STATION);
  assert.equal(b.props.length, 30);
  assert.ok(b.fixes.every((f) => f.lon > -66.25 && f.lon < -65.95));
});

test('thins: one report per 10 s moving, one a minute lying still, no repeats', () => {
  const t = now;
  const moving = thin(tug(t, 30, 2e3).map(([tt, lon, lat, sog]) => ({ t: tt, lon, lat, sog })));
  assert.equal(moving.length, 6); // 58 s of reports every 2 s
  const still = thin(tug(t, 30, 10e3, 0).map(([tt, lon, lat, sog]) => ({ t: tt, lon, lat, sog })));
  assert.equal(still.length, 5); // 290 s
  assert.equal(thin([{ t, sog: 5 }, { t, sog: 5 }]).length, 1);
});

test('runs add up: a track cut by an earlier run is joined with the next one, one file per UTC day', () => {
  const H = 3600e3;
  const a = mergeLog(new Map(), snap(now - 13 * H, [{ mmsi: 316000001, source: STATION, fixes: tug(now - 14 * H, 6, 10 * 60e3) }]), now - 13 * H);
  const b = mergeLog(a, snap(now, [{ mmsi: 316000001, source: STATION, fixes: tug(now - H, 6, 10 * 60e3) }]), now);
  assert.deepEqual([...b.keys()], ['2026-12-17', '2026-12-18']);
  const all = [...b.values()].flatMap((f) => f.vessels[0].fixes);
  assert.equal(all.length, 12);
  assert.equal(b.get('2026-12-18').credit, CREDIT);
  // the same snapshot twice changes nothing
  assert.deepEqual(mergeLog(b, snap(now, [{ mmsi: 316000001, source: STATION, fixes: tug(now - H, 6, 10 * 60e3) }]), now), b);
  const idx = indexOf(b);
  assert.equal(idx.from, now - 14 * H);
  assert.equal(idx.to, now - H + 50 * 60e3);
});

test('keeps a week: older days are dropped', () => {
  const D = 86400e3;
  const old = mergeLog(new Map(), snap(now - 9 * D, [{ mmsi: 316000001, source: STATION, fixes: tug(now - 9 * D, 3, 60e3) }]), now - 9 * D);
  assert.equal(old.size, 1);
  const later = mergeLog(old, snap(now, [{ mmsi: 316000001, source: STATION, fixes: tug(now - 60e3, 1, 1) }]), now);
  assert.deepEqual([...later.keys()], ['2026-12-18']);
});

test('backfill: 12-hour pieces newest first, volunteer boats only, stops at its time budget and carries on next run', async () => {
  const asked = [];
  const get = async (path) => {
    asked.push(path);
    if (path.startsWith('/v1/vessels?')) {
      return { features: [
        { id: 1, properties: { mmsi: 316000001, seen: iso(now - 3600e3), source: STATION } },
        { id: 2, properties: { mmsi: 316000002, seen: iso(now - 3600e3), source: 'aishub' } },
      ] };
    }
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [-66.06, 45.27] }, properties: { times: [iso(now - 3 * 86400e3)] } };
  };
  const all = await backfill(get, { now, log: () => {} });
  assert.equal(asked.length, 1 + 12);
  assert.ok(asked.slice(1).every((p) => p.startsWith('/v1/vessels/316000001/track') && p.includes('interval=60')));
  assert.ok(asked[1].includes(`to=${new Date(now - 86400e3).toISOString()}`), 'newest piece first');
  assert.ok(all.done);
  assert.equal(all.snapshot.tracks.length, 12);
  // no time left: one piece, then the next run starts where it stopped
  const part = await backfill(get, { now, budgetMs: -1, log: () => {} });
  assert.ok(!part.done);
  assert.equal(part.snapshot.tracks.length, 0);
  const next = await backfill(get, { now, until: now - 2 * 86400e3, log: () => {} });
  assert.equal(next.snapshot.tracks.length, 10);
  assert.ok(next.done);
});
