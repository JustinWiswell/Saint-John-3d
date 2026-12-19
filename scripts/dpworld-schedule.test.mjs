import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleTimes, callsFromTable, sameShip, mergeWithPilot } from './dpworld-schedule.mjs';
import { buildState } from './live-ships.mjs';

const H = 3600e3;
// as read from the page on Dec 6 (cell texts; the times cell holds arrival then departure)
const rows = [
  ['VESSEL', 'SHIP#', 'Number', 'ETA | ATA | ETD | ATD', 'EARLY RETURN DATE', 'STATUS'],
  ['CGM SURABAYA', 'DP26229', 'CGM0A0S / CGM0A0S', 'Mon | 2026 Dec 7 | 0800\nMon | 2026 Dec 7 | 2300', 'ERD:26/11/26', 'Pre-arrival'],
  ['SFL HAWAII', 'DP26236', '645W / 648E', 'Tue | 2026 Dec 8 | 0800\nTue | 2026 Dec 8 | 2300', 'ERD:01/12/26', 'Pre-arrival'],
  ['BROKEN', 'X', 'Y', 'TBA', '', ''],
  ['CMA DUMMY', 'DP26250', '', 'Thu | 2026 Dec 31 | 0800\nThu | 2026 Dec 31 | 2300', '', 'Pre-arrival'],
];

test('schedule times are Atlantic wall-clock times', () => {
  const [a, d] = scheduleTimes(rows[1][3]);
  assert.equal(new Date(a).toISOString(), '2026-12-07T12:00:00.000Z');
  assert.equal(new Date(d).toISOString(), '2026-12-08T03:00:00.000Z');
});

test('table rows become container calls at the DP World terminal; unreadable and placeholder rows skipped', () => {
  const calls = callsFromTable(rows);
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[0].name, calls[0].berth, calls[0].kind, calls[0].status], ['CGM SURABAYA', 'rodney', 'container', 'Pre-arrival']);
  assert.deepEqual(callsFromTable(null), []);
});

test('names: DP World shortens CMA CGM ships', () => {
  assert.ok(sameShip('CMA CGM SURABAYA', 'CGM SURABAYA'));
  assert.ok(sameShip('MSC ZONDA 111', 'MSC ZONDA 111'));
  assert.ok(!sameShip('SFL HAWAII', 'CGM SURABAYA'));
});

const now = Date.parse('2026-12-07T09:00:00Z');

test('a pilot booking firms up the DP World times and is not shown twice', () => {
  const dp = callsFromTable(rows);
  const pilot = [{ name: 'CMA CGM SURABAYA', arrive: Date.parse('2026-12-07T11:30:00Z'), depart: now + 9 * H, open: true, pilotArrival: Date.parse('2026-12-07T10:00:00Z'), pilot: true, kind: 'container', berth: 'rodney' }];
  const { calls, rest } = mergeWithPilot(dp, pilot, now);
  assert.equal(rest.length, 0);
  const c = calls.find((x) => x.name === 'CMA CGM SURABAYA');
  assert.equal(c.arrive, Date.parse('2026-12-07T11:30:00Z')); // pilot arrival
  assert.equal(c.depart, Date.parse('2026-12-08T03:00:00Z')); // DP World planned sailing (no pilot departure yet)
});

test('live ships job: DP World calls days ahead; kept when the next read fails; dropped after 2 days', () => {
  const berths = [{ id: 'rodney', ships: 'container' }, { id: 'longwharf', ships: 'cargo' }];
  const dp = { fetched: new Date(now).toISOString(), rows };
  const s1 = buildState({}, [], berths, now, true, { jobs: [] }, dp);
  assert.equal(s1.calls.length, 2);
  assert.ok(s1.calls.every((c) => c.dpworld));
  const s2 = buildState(s1, [], berths, now + 3 * H, true, { jobs: [] }, null); // read failed: last copy kept
  assert.equal(s2.calls.length, 2);
  const s3 = buildState(s1, [], berths, now + 49 * H, true, { jobs: [] }, null); // too old
  assert.equal(s3.calls.filter((c) => c.dpworld).length, 0);
});
