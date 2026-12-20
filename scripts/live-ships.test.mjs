import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destination, kindOf, inferCall, assignBerths, mooredAt, buildState, nm, PORT, aisArrivals } from './live-ships.mjs';

const H = 3600e3;
const now = Date.parse('2026-12-06T18:00:00Z');
const berths = [
  { id: 'rodney', ships: 'container' }, { id: 'potash', ships: 'bulk' },
  { id: 'refinery', ships: 'tanker' }, { id: 'longwharf', ships: 'cargo' }, { id: 'cruise', ships: 'cruise' },
];

test('destinations: Saint John yes, St. John\'s Newfoundland and elsewhere no', () => {
  assert.equal(destination('CA SJB'), 'yes');
  assert.equal(destination('SAINT JOHN NB'), 'yes');
  assert.equal(destination('ST.JOHN'), 'yes');
  assert.equal(destination("ST. JOHN'S"), 'no');
  assert.equal(destination('CASJF'), 'no');
  assert.equal(destination('BOSTON'), 'no');
  assert.equal(destination(''), '');
});

test('only cargo ships and tankers', () => {
  assert.equal(kindOf(70), 'cargo');
  assert.equal(kindOf(84), 'tanker');
  assert.equal(kindOf(52), null); // tug
  assert.equal(kindOf(60), null); // passenger: the cruise schedule covers those
});

test('PALEISGRACHT: heard 35 h ago coming up the bay, then silent -> in port now', () => {
  const t = now - 35 * H;
  const { brg } = nm([44.35, -66.52], PORT);
  const v = { mmsi: 1, name: 'PALEISGRACHT', type: 70, fixes: [[t, 44.35, -66.52, 11, brg]] };
  const c = inferCall(v, now);
  assert.ok(c);
  assert.ok(c.arrive > t && c.arrive < t + 12 * H, 'arrives some hours later');
  assert.ok(c.arrive < now && c.depart > now, 'in port now');
});

test('a ship heading somewhere else is ignored', () => {
  const { brg } = nm([44.35, -66.52], PORT);
  assert.equal(inferCall({ mmsi: 2, type: 70, dest: 'BOSTON', fixes: [[now - H, 44.35, -66.52, 11, brg]] }, now), null);
  // heading away from Saint John, no destination
  assert.equal(inferCall({ mmsi: 3, type: 70, fixes: [[now - H, 44.35, -66.52, 11, (brg + 180) % 360]] }, now), null);
});

test('heard leaving after it arrived ends the call', () => {
  const { brg } = nm([44.8, -66.4], PORT);
  const inb = [now - 30 * H, 44.8, -66.4, 12, brg];
  const out = [now - 2 * H, 44.8, -66.4, 12, (brg + 180) % 360];
  const c = inferCall({ mmsi: 4, type: 80, fixes: [inb, out] }, now);
  assert.ok(c.left);
  assert.ok(c.depart < now - 2 * H && c.depart > c.arrive);
});

test('a ship heard stopped in the harbour is in port', () => {
  const c = inferCall({ mmsi: 5, type: 79, fixes: [[now - H, 45.26, -66.06, 0, 0]] }, now);
  assert.ok(c.heardIn && c.arrive <= now && c.depart > now);
});

test('berths: one ship at a time, tankers to the tanker berth, cargo to the first free one', () => {
  const calls = [
    { mmsi: 1, kind: 'cargo', arrive: now - 5 * H, depart: now + 30 * H },
    { mmsi: 2, kind: 'cargo', arrive: now - 2 * H, depart: now + 30 * H },
    { mmsi: 3, kind: 'tanker', arrive: now, depart: now + 20 * H },
    { mmsi: 4, kind: 'tanker', arrive: now + H, depart: now + 20 * H },
  ];
  const out = assignBerths(calls, berths);
  assert.deepEqual(out.map((c) => [c.mmsi, c.berth]), [[1, 'longwharf'], [2, 'potash'], [3, 'refinery']]);
});

test('feed down: previous vessels kept, updated time unchanged (the app then falls back to simulation)', () => {
  const prev = { updated: '2026-12-06T10:00:00.000Z', vessels: { 9: { mmsi: 9, type: 70, fixes: [[now - H, 45.26, -66.06, 0, 0]] } } };
  const s = buildState(prev, [], berths, now, false);
  assert.equal(s.updated, prev.updated);
  assert.equal(s.feedOk, false);
  assert.equal(s.calls.length, 1);
});

test('feed snapshot is merged into memory', () => {
  const f = { type: 'Feature', id: 7, geometry: { type: 'Point', coordinates: [-66.06, 45.26] }, properties: { mmsi: 7, name: 'TEST ', type: 71, sog: 0, cog: 10, seen: new Date(now - H).toISOString(), source: 'aishub' } };
  const s = buildState({}, [f], berths, now, true);
  assert.equal(s.vessels[7].name, 'TEST');
  assert.equal(s.calls[0].berth, 'longwharf');
});

test('app side: stale or missing live data means no live calls (simulation takes over)', async () => {
  const { liveCallsFor } = await import('../src/traffic-sim.js');
  const live = { updated: new Date(now - H).toISOString(), calls: [{ berth: 'longwharf', name: 'X', arrive: new Date(now - H).toISOString(), depart: new Date(now + H).toISOString() }] };
  assert.equal(liveCallsFor(live, 'longwharf', now).length, 1);
  assert.equal(liveCallsFor(live, 'rodney', now).length, 0);
  assert.equal(liveCallsFor({ ...live, updated: new Date(now - 7 * H).toISOString() }, 'longwharf', now).length, 1); // a quiet night: still real
  assert.equal(liveCallsFor({ ...live, updated: new Date(now - 25 * H).toISOString() }, 'longwharf', now).length, 0);
  assert.equal(liveCallsFor(null, 'longwharf', now).length, 0);
});

test('a ship bound for CASJB on a lane bending toward the port counts as inbound', () => {
  // FEDERAL KIBUNE, Dec 6 2026: off Grand Manan, steering 055, port bears about 015
  const now = 1796588915000;
  const v = { mmsi: 538010349, name: 'FEDERAL KIBUNE', type: 70, dest: 'CASJB', fixes: [[now, 44.45221, -66.36133, 10.1, 55.1]] };
  const c = inferCall(v, now);
  assert.ok(c, 'expected a call');
  assert.equal(c.how, 'heard heading for Saint John');
  // the same track with no destination is still not enough
  assert.equal(inferCall({ ...v, dest: '' }, now), null);
});

test('second berths: two tankers at Courtenay Bay Pier 1 and 2, two container ships side by side at Rodney', () => {
  const real = [
    { id: 'rodney', ships: 'container' }, { id: 'rodney2', ships: 'container', liveOnly: true },
    { id: 'refinery', ships: 'tanker' }, { id: 'refinery2', ships: 'tanker', liveOnly: true },
    { id: 'potash', ships: 'bulk' }, { id: 'longwharf', ships: 'cargo' },
  ];
  const calls = [
    { mmsi: 1, kind: 'tanker', berth: 'refinery', arrive: now - 5 * H, depart: now + 30 * H },
    { mmsi: 2, kind: 'tanker', berth: 'refinery2', arrive: now - 2 * H, depart: now + 30 * H },
    { mmsi: 3, kind: 'container', berth: 'rodney', arrive: now, depart: now + 15 * H },
    { mmsi: 4, kind: 'container', berth: 'rodney', arrive: now + H, depart: now + 15 * H },
  ];
  const out = assignBerths(calls, real);
  assert.deepEqual(out.map((c) => [c.mmsi, c.berth]).sort(), [[1, 'refinery'], [2, 'refinery2'], [3, 'rodney'], [4, 'rodney2']]);
});

test('ships to look up: unknown sizes listed and remembered, known ones dropped', async () => {
  const { sizesToLookUp } = await import('./live-ships.mjs');
  const known = { 'MSC ZONDA': { length: 231, beam: 32 } };
  const calls = [{ name: 'MSC ZONDA 111', kind: 'container' }, { name: 'NEW ENGLAND', kind: 'tanker', grt: 11000 }];
  const a = sizesToLookUp([], calls, known, now);
  assert.deepEqual(a.map((n) => n.name), ['NEW ENGLAND']);
  // a day later it has sailed but stays on the list; once added to the table it drops off
  const b = sizesToLookUp(a, [], known, now + 24 * H);
  assert.equal(b.length, 1);
  assert.equal(sizesToLookUp(b, [], { ...known, 'NEW ENGLAND': { length: 139, beam: 23 } }, now + 25 * H).length, 0);
});

test('one visit, one berth: pieces of a stay are joined, and a ship keeps the berth it had', async () => {
  const { assignBerths, joinVisits } = await import('./live-ships.mjs');
  const H = 3600e3;
  const berths = [{ id: 'rodney', ships: 'container' }, { id: 'rodney2', ships: 'container' }];
  const a = { name: 'LIVORNO EXPRESS', kind: 'container', berth: 'rodney', arrive: 0, depart: 20 * H };
  const b = { name: 'LIVORNO EXPRESS', kind: 'container', berth: null, arrive: 22 * H, depart: 32 * H };
  const joined = joinVisits([a, b]);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].depart, 32 * H);
  // a second ship due before LIVORNO sails goes to the other berth, LIVORNO stays where it was
  const other = { name: 'CMA CGM HOMERE', kind: 'container', berth: 'rodney', arrive: 25 * H, depart: 40 * H };
  const out = assignBerths([other, ...joined], berths, () => false, (c) => (c.name === 'LIVORNO EXPRESS' ? 'rodney' : null));
  assert.equal(out.find((c) => c.name === 'LIVORNO EXPRESS').berth, 'rodney');
  assert.equal(out.find((c) => c.name === 'CMA CGM HOMERE').berth, 'rodney2');
  // a pilot-booked shift stays its own stay
  assert.equal(joinVisits([a, { ...b, shifted: true }]).length, 2);
});

test('a stay with no sailing booked ends when AIS hears the ship leaving (NINGBO EXPRESS, Dec 12)', async () => {
  const { leftAt } = await import('./live-ships.mjs');
  const arrive = Date.parse('2026-12-10T15:55:00Z');
  const v = { fixes: [[arrive - 30 * H, 44.32611, -66.54755, 9.4, 50.1], [Date.parse('2026-12-12T03:20:08Z'), 44.89125, -66.2253, 20.3, 198.8]] };
  const t = leftAt(v, arrive);
  assert.ok(t > arrive && t < Date.parse('2026-12-12T03:20:08Z'));
  assert.equal(leftAt({ fixes: [v.fixes[0]] }, arrive), null); // only heard coming in
});

test('tugs on the port report are not berth calls (ATLANTIC LARCH "Towing Barge", Dec 13)', async () => {
  const { isServiceType } = await import('./live-ships.mjs');
  assert.ok(isServiceType(52) && isServiceType(31) && isServiceType(50));
  assert.ok(!isServiceType(70) && !isServiceType(80) && !isServiceType(60));
});

test('a ship AIS heard lying at a berth gets that berth, before last run\'s pick (CMA CGM HOMERE, Dec 13)', () => {
  const berths = [
    { id: 'rodney', ships: 'container', lat: 45.266445, lon: -66.067419 },
    { id: 'rodney2', ships: 'container', lat: 45.26371, lon: -66.064549 },
  ];
  const fixes = [];
  for (let i = 0; i < 10; i++) fixes.push([1000 + i * 60000, 45.266752, -66.068318, 0.1, 0]);
  assert.equal(mooredAt({ fixes }, berths, 0, 1e12), 'rodney');
  // still reports far from any berth (at anchor out in the bay): none
  assert.equal(mooredAt({ fixes: fixes.map(([t]) => [t, 45.2, -66.05, 0, 0]) }, berths, 0, 1e12), null);
  // moving reports don't count
  assert.equal(mooredAt({ fixes: fixes.map(([t, a, b]) => [t, a, b, 8, 0]) }, berths, 0, 1e12), null);
  const calls = [
    { name: 'OTHER', kind: 'container', berth: 'rodney', arrive: 0, depart: 1e7 },
    { name: 'CMA CGM HOMERE', kind: 'container', berth: 'rodney', arrive: 0, depart: 1e7 },
  ];
  const out = assignBerths(calls, berths, () => false, (c) => (c.name === 'OTHER' ? 'rodney' : 'rodney2'), (c) => (c.name === 'CMA CGM HOMERE' ? 'rodney' : null));
  assert.deepEqual(out.map((c) => `${c.name}:${c.berth}`).sort(), ['CMA CGM HOMERE:rodney', 'OTHER:rodney2']);
});

test('MSC ZONDA III (Dec 14): one still report or the receiver\'s track is enough to see which berth it lies at', async () => {
  const { trackFixes } = await import('./live-ships.mjs');
  const berths = [
    { id: 'rodney', ships: 'container', lat: 45.266445, lon: -66.067419 },
    { id: 'rodney2', ships: 'container', lat: 45.26371, lon: -66.064549 },
  ];
  const T = Date.parse('2026-12-14T10:00:50Z');
  // what this job remembered: one report out in the Bay, one lying at the north berth
  const fixes = [[T - 10.5 * H, 44.36855, -66.48544, 6.6, 46.4], [T, 45.26685, -66.06825, 0, 211.5]];
  assert.equal(mooredAt({ fixes }, berths, T - 12 * H, T + H), 'rodney');
  // one slow report 200 m off a berth isn't enough
  assert.equal(mooredAt({ fixes: [[T, 45.2682, -66.0663, 0.3, 0]] }, berths, T - 12 * H, T + H), null);
  // the receiver's track (ais.json) as fixes
  const ais = { tracks: [[255802470, { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-66.06825, 45.26685], [-66.06827, 45.26682]] }, properties: { times: ['2026-12-14T09:57:50Z', '2026-12-14T10:00:50Z'], sog: [0, 0], cog: [211, 211] } }]] };
  const tr = trackFixes(ais).get(255802470);
  assert.equal(tr.length, 2);
  assert.deepEqual(tr[1], [T, 45.26682, -66.06827, 0, 211]);
  // the north berth wins over last run's south pick and over a DP World call not heard yet
  const calls = [
    { name: 'MAERSK FLINDERS', kind: 'container', berth: 'rodney', arrive: T + 2 * H, depart: T + 17 * H },
    { name: 'MSC ZONDA III', kind: 'container', berth: 'rodney', arrive: T - 0.5 * H, depart: T + 18 * H },
  ];
  const out = assignBerths(calls, berths, () => false, (c) => (c.name === 'MSC ZONDA III' ? 'rodney2' : 'rodney'), (c) => (c.name === 'MSC ZONDA III' ? mooredAt({ fixes }, berths, 0, 1e15) : null));
  assert.deepEqual(out.map((c) => `${c.name}:${c.berth}`).sort(), ['MAERSK FLINDERS:rodney2', 'MSC ZONDA III:rodney']);
});

test('a booked ship heard out in the Bay heading in: arrival from AIS, stay keeps its length', () => {
  const at = [44.55, -66.33]; // off Grand Manan, ~45 nmi out
  const { d, brg } = nm(at, PORT);
  // AIS says New York (the port after this one): the booking already says it's coming here
  const v = { mmsi: 9, name: 'CMA CGM HOMERE', type: 71, dest: 'USNYC', fixes: [[now - H, ...at, 15, brg]] };
  const booked = { name: 'CMA CGM HOMERE', arrive: now + 20 * H, depart: now + 35 * H, dpworld: true };
  const pilot = { name: 'CMA CGM HOMERE', arrive: now + 20 * H, depart: now + 35 * H, pilot: true };
  aisArrivals([booked, pilot], { 9: v }, now);
  const want = now - H + (d / 15) * H + H;
  assert.ok(Math.abs(booked.arrive - want) < 60e3, 'distance / speed + an hour of pilotage');
  assert.equal(booked.depart - booked.arrive, 15 * H);
  assert.equal(booked.booked, now + 20 * H);
  assert.equal(booked.etaFrom, 'ais');
  assert.equal(pilot.arrive, now + 20 * H, 'pilot-board times are kept');
});

test('booked arrivals ignore old sightings, ships heading away and other voyages', () => {
  const at = [44.55, -66.33];
  const { brg } = nm(at, PORT);
  const call = () => ({ name: 'X SHIP', arrive: now + 10 * H, depart: now + 20 * H, dpworld: true });
  const run = (fixes, c = call()) => (aisArrivals([c], { 1: { mmsi: 1, name: 'X SHIP', type: 70, fixes } }, now), c);
  assert.equal(run([[now - 20 * H, ...at, 15, brg]]).etaFrom, undefined, 'heard 20 h ago');
  assert.equal(run([[now - H, ...at, 15, (brg + 180) % 360]]).etaFrom, undefined, 'heading away');
  const far = { name: 'X SHIP', arrive: now + 6 * 24 * H, depart: now + 6.5 * 24 * H };
  assert.equal(run([[now - H, ...at, 15, brg]], far).etaFrom, undefined, 'a later voyage');
});
