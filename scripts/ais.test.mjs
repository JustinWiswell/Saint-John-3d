import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HarbourAis, aisKind, sameName, berthStay } from '../src/ais.js';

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

test('a moored ship stays put: GPS scatter between reports is smoothed out (LIVORNO EXPRESS, Dec 13)', () => {
  // reports every 3 minutes for 3 hours, scattered up to ~30 m along and across the quay
  const scatter = [0, 0.0004, -0.0003, 0.0002, -0.0005, 0.0001, 0.0006, -0.0002];
  const fixes = [];
  for (let i = 0; i < 60; i++) fixes.push([i * 180, 45.2668 + scatter[i % 8] * 0.5, -66.0683 + scatter[(i * 3) % 8] * 0.6, 0, (i * 47) % 360, 310]);
  const { ais, v } = boat(fixes);
  const xs = []; const zs = [];
  for (let s = 1800; s < 9000; s += 37) { const st = ais.stateAt(v, T0 + s * 1000); xs.push(st.x); zs.push(st.z); }
  const spread = (a) => Math.max(...a) - Math.min(...a);
  assert.ok(spread(xs) < 6 && spread(zs) < 6, `hull holds still (spread ${spread(xs).toFixed(1)} x ${spread(zs).toFixed(1)} m)`);
});

test('a boat drifting slowly still follows its drift', () => {
  // 0.5 knots north for an hour, one report a minute: about 900 m
  const fixes = [];
  for (let i = 0; i <= 60; i++) fixes.push([i * 60, 45.27 + i * 0.00025 * (0.5 / 1.944) * 60 / 27.75 * 0.36, -66.06, 0.5, 0, 0]);
  const { ais, v } = boat(fixes);
  const a = ais.stateAt(v, T0 + 600e3); const b = ais.stateAt(v, T0 + 3000e3);
  const truth = (fixes[50][1] - fixes[10][1]) * origin.mLat;
  assert.ok(Math.abs((a.z - b.z) - truth) < truth * 0.2, `moved ${(a.z - b.z).toFixed(0)} m of ${truth.toFixed(0)}`);
});

test('berthStay: when a ship tied up and when it pulled away (one stray GPS fix is not a departure)', () => {
  const fixes = [];
  for (let i = 0; i < 60; i++) fixes.push([i * 180, 45.2668, -66.0683, 0, 0, 310]);
  fixes[30][1] += 0.0005; // one stray report ~55 m off
  // pulls away: 25 m, then 60 m, then 150 m north-west at a knot or two
  fixes.push([60 * 180, 45.26695, -66.06855, 0.8, 310, 310], [60 * 180 + 60, 45.2671, -66.0689, 1.5, 310, 310], [60 * 180 + 120, 45.2676, -66.0698, 2.5, 310, 310]);
  const { v } = boat(fixes);
  const s = berthStay(v.fixes, T0 - 3600e3, T0 + 6 * 3600e3);
  assert.equal(s.stopped, T0);
  assert.equal(s.left, T0 + 60 * 180 * 1000);
  // still alongside: not left
  const { v: w } = boat(fixes.slice(0, 60));
  assert.equal(berthStay(w.fixes, T0 - 3600e3, T0 + 6 * 3600e3).left, null);
});

test('Open Waters requests are spaced out, and a refused one (429) is asked again', async () => {
  const times = []; let n = 0;
  const fetchImpl = async () => {
    times.push(Date.now()); n++;
    if (n === 2) return { ok: false, status: 429, headers: { get: () => '1' } };
    return { ok: true, status: 200, json: async () => ({ n }) };
  };
  const ais = new HarbourAis(origin, { fetchImpl });
  const a = await ais.getJson('/a');
  const b = await ais.getJson('/b'); // refused once, then answered
  assert.equal(a.n, 1); assert.equal(b.n, 3);
  assert.ok(times[1] - times[0] >= 650, 'spaced');
  assert.ok(times[2] - times[1] >= 950, 'waits as asked (Retry-After: 1 s)');
});

test('week log: the clock can go back to its start, and a day is fetched when the clock gets there', async () => {
  const ais = new HarbourAis(origin);
  const day = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
  const t0 = Date.parse(`${day}T00:00:00Z`);
  const fetched = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    fetched.push(String(u));
    const body = String(u).endsWith('index.json')
      ? { days: [day], from: t0 + 3600e3, to: t0 + 7200e3 }
      : { day, vessels: [{ mmsi: '316000001', name: 'ATLANTIC BEAR', type: 52, fixes: [[3600, -66.06, 45.27, 0, null, 90], [7200, -66.06, 45.27, 0, null, 90]] }] };
    return { ok: true, json: async () => body };
  };
  try {
    await ais.startLog(['https://x/live/log/index.json']);
    assert.equal(ais.first, t0 + 3600e3);
    assert.ok(ais.covers(t0 + 5400e3), 'heard then (the day is on its way)');
    while (ais.logLoading) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(fetched, ['https://x/live/log/index.json', `https://x/live/log/${day}.json`]);
    const v = ais.vessels.get(316000001);
    assert.equal(v.name, 'ATLANTIC BEAR');
    assert.equal(v.fixes.length, 2, 'week-old reports are kept');
    assert.ok(ais.stateAt(v, t0 + 5400e3), 'drawn at that time');
    await ais.loadLog(t0 + 5400e3);
    assert.equal(fetched.length, 2, 'each day fetched once');
  } finally { globalThis.fetch = realFetch; }
});
