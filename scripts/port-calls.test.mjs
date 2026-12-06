import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCallsCsv, callsFromRows } from './port-calls.mjs';
import { realSchedule, avoiding, berthSchedule, latestOf, wallClock } from '../src/traffic-sim.js';

const cfg = { kind: 'cruise', berths: { MPCT: 'cruise', DJCT: 'jubilee', LW: 'longwharf' } };
const ids = new Set(['cruise', 'jubilee', 'longwharf']);

test('the committed cruise schedule parses cleanly onto our berths', () => {
  const text = readFileSync(new URL('../cruise-schedule.csv', import.meta.url), 'utf8');
  const { calls, problems } = callsFromRows(parseCallsCsv(text), cfg, ids);
  assert.deepEqual(problems, []);
  assert.equal(calls.length, 60);
  assert.ok(calls.every((c) => c.d > c.a && ids.has(c.b) && c.ship));
});

test('bad rows are reported, not used', () => {
  const rows = parseCallsCsv('# note\narrive_date,arrive,depart_date,depart,ship,line,berth,pax\n2026-01-01,08:00,2026-01-01,07:00,Back,X,MPCT,1\n2026-01-01,08:00,2026-01-01,17:00,Nowhere,X,ZZ,1\n2026-01-02,8:00,2026-01-02,17:00,Good,X,DJCT,10');
  const { calls, problems } = callsFromRows(rows, cfg, ids);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].a, '2026-01-02T08:00');
  assert.equal(problems.length, 2);
});

test('a real call is alongside exactly at the published times', () => {
  const s = realSchedule([{ a: '2026-09-02T07:00', d: '2026-09-02T14:00', ship: 'Jewel' }], 3000);
  const a = wallClock('2026-09-02T07:00');
  const d = wallClock('2026-09-02T14:00');
  assert.equal(s.at(a - 3001), null);
  assert.equal(s.at(a - 10).ship, 'Jewel');
  assert.equal(s.at(a).arrive, a);
  assert.equal(s.at(d + 2999).depart, d);
  assert.equal(s.at(d + 3001), null);
  assert.equal(s.latest(d + 99999).ship, 'Jewel');
});

test('overlapping real calls at one berth keep the first', () => {
  const s = realSchedule([
    { a: '2026-09-02T07:00', d: '2026-09-02T14:00', ship: 'A' },
    { a: '2026-09-02T13:00', d: '2026-09-02T20:00', ship: 'B' },
    { a: '2026-09-03T07:00', d: '2026-09-03T14:00', ship: 'C' },
  ], 1800);
  assert.deepEqual(s.calls.map((c) => c.ship), ['A', 'C']);
});

test('simulated ships stay out of the berth while a real ship uses it', () => {
  const calls = [];
  for (let d = 1; d <= 28; d += 3) calls.push({ a: `2026-09-${String(d).padStart(2, '0')}T08:00`, d: `2026-09-${String(d).padStart(2, '0')}T18:00`, ship: 'R' });
  const real = realSchedule(calls, 3000);
  const sim = avoiding(berthSchedule(3, { everyHours: 30, dwellHours: 10 }, 3000), real);
  const both = latestOf([real, sim]);
  for (let t = wallClock('2026-09-01T00:00'); t < wallClock('2026-09-30T00:00'); t += 300) {
    assert.ok(!(real.at(t) && sim.at(t)), 'two ships in one berth');
    const c = both.latest(t);
    if (c) assert.ok(c.start <= t);
  }
});
