import test from 'node:test';
import assert from 'node:assert/strict';
import { toPoints, resample, labelHiLo, stillFresh, tidesEnd } from './tides.mjs';

test('toPoints sorts and drops duplicates and bad rows', () => {
  const p = toPoints([
    { eventDate: '2026-12-10T00:15:00Z', value: 2 },
    { eventDate: '2026-12-10T00:00:00Z', value: 1 },
    { eventDate: '2026-12-10T00:15:00Z', value: 2 },
    { eventDate: 'x', value: 3 },
    { eventDate: '2026-12-10T00:30:00Z', value: null },
  ]);
  assert.deepEqual(p.map((q) => q[1]), [1, 2]);
});

test('resample: even 15 min grid in cm, stops at a gap instead of bridging it', () => {
  const t = Date.parse('2026-12-10T00:00:00Z') / 1000;
  const pts = [[t, 1], [t + 1800, 2], [t + 3600, 3], [t + 3600 + 3 * 3600, 9]];
  const r = resample(pts);
  assert.equal(r.t0, t);
  assert.deepEqual(r.cm, [100, 150, 200, 250, 300]);
  assert.equal(tidesEnd(r), t + 3600);
});

test('labelHiLo marks highs and lows', () => {
  assert.deepEqual(labelHiLo([[0, 1.2], [6, 8.1], [12, 0.9]]).map((x) => x[2]), ['L', 'H', 'L']);
});

test('stillFresh keeps a recent file that reaches far enough ahead', () => {
  const now = 1_800_000_000;
  const made = new Date((now - 3600) * 1000).toISOString();
  assert.ok(stillFresh({ made, t0: now - 86400, step: 900, cm: new Array(60 * 96).fill(0) }, now));
  assert.ok(!stillFresh({ made, t0: now - 86400, step: 900, cm: new Array(10 * 96).fill(0) }, now));
  assert.ok(!stillFresh({ made: new Date((now - 30 * 3600) * 1000).toISOString(), t0: now, step: 900, cm: new Array(60 * 96).fill(0) }, now));
});

test('app side: heights between the points, null outside, live copy preferred when it reaches further', async () => {
  const { heightAt, tideSpan, pickTides, nextTurn, Tides } = await import('../src/tides.js');
  const t = { t0: 1000, step: 900, cm: [100, 200, 300, 400], mwl: 2, hilo: [[1000 + 2700, 400, 'H']] };
  assert.equal(heightAt(t, 1000 * 1000), 1);
  assert.ok(Math.abs(heightAt(t, (1000 + 1350) * 1000) - 2.5) < 1e-9); // straight line stays straight
  assert.equal(heightAt(t, 999 * 1000), null);
  assert.equal(heightAt(t, (1000 + 2701) * 1000), null);
  assert.deepEqual(tideSpan(t), { min: 1e6, max: 3.7e6 });
  assert.equal(nextTurn(t, 1e6).m, 4);
  const now = 2e6;
  const longer = { ...t, cm: [...t.cm, 500] };
  assert.equal(pickTides(t, longer, now), longer);
  assert.equal(pickTides(null, t, now), t);
  assert.equal(pickTides(null, t, 9e9), null); // doesn't cover now: no tide at all
  const tides = new Tides();
  assert.equal(tides.levelAt(now), 0);
  tides.data = t;
  assert.equal(tides.levelAt(1e6), -1); // 1 m above chart datum = 1 m below mean water (2 m)
  assert.equal(tides.info(1e6).rising, true);
});
