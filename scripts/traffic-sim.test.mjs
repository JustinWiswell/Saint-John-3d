import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trapezoid, timedTrip, trainPlan, ferryPlan, Path, makeConsist, extendFlat } from '../src/traffic-sim.js';

test('trapezoid covers the distance in its duration and never jumps', () => {
  for (const D of [50, 400, 12000]) {
    const { T, at } = trapezoid(D, 11, 0.25);
    assert.ok(Math.abs(at(T) - D) < 1e-9);
    for (let t = 0; t < T; t += 0.5) assert.ok(at(t + 0.5) - at(t) <= 11 * 0.5 + 1e-9);
  }
});

test('timed trip takes exactly the timetable time', () => {
  const { T, at } = timedTrip(75000, 8100, 360);
  assert.ok(Math.abs(T - 8100) < 1e-6);
  assert.ok(Math.abs(at(4050) - 37500) < 1);
});

test('train moves smoothly through a whole cycle, including the wrap-around', () => {
  const plan = trainPlan(12000, 600, { maxSpeedKmh: 40, accel: 0.25, dwellMinutes: 6 });
  const vmax = 40 / 3.6;
  let prev = plan.at(0).b;
  for (let t = 0.25; t <= plan.period * 2; t += 0.25) {
    const { b } = plan.at(t);
    assert.ok(Math.abs(b - prev) <= vmax * 0.25 + 1e-6, `jump at ${t}: ${prev} -> ${b}`);
    assert.ok(b >= 0 && b <= plan.D);
    prev = b;
  }
});

test('ferry follows the timetable', () => {
  const f = ferryPlan({ fromSaintJohn: ['09:00'], fromDigby: ['16:00'], crossingMinutes: 135, routeKm: 75 });
  const day = 20000 * 86400;
  const at = (h) => f.at(day + h * 3600);
  assert.deepEqual(at(8), { s: 0, dir: -1, moving: false });
  const mid = at(9 + 67.5 / 60);
  assert.ok(Math.abs(mid.s - 37500) < 1 && mid.dir === 1);
  assert.equal(at(13), null);
  assert.ok(at(17).dir === -1 && at(17).moving);
  assert.deepEqual(at(22), { s: 0, dir: -1, moving: false });
  // smooth on the way in
  let prev = at(16).s;
  for (let t = 16; t < 18.25; t += 1 / 3600) {
    const s = at(t).s;
    assert.ok(Math.abs(s - prev) < 15, `jump at ${t}`);
    prev = s;
  }
});

test('path lookups clamp and interpolate', () => {
  const p = new Path([0, 0, 1000, 0, 1000, -1000]); // (0,0) -> 100 m east -> 100 m south
  assert.equal(p.len, 200);
  assert.deepEqual(p.at(50), { x: 50, z: 0 });
  assert.deepEqual(p.at(150), { x: 100, z: 50 });
  assert.deepEqual(p.at(999), { x: 100, z: 100 });
});

test('consist lays cars out back to front without overlap', () => {
  const c = makeConsist(5);
  assert.equal(c.cars.length, 8);
  assert.equal(c.cars[c.cars.length - 1].off, 0);
  for (let i = 0; i < c.cars.length - 1; i++) assert.ok(c.cars[i].off >= c.cars[i + 1].off + c.cars[i + 1].len);
});

test('track carried on past the map edge keeps its direction', () => {
  const ext = new Path(extendFlat([0, 0, 1000, 0, 2000, 0], 50, 300));
  assert.equal(ext.len, 550);
  assert.equal(ext.at(0).x, -50);
  assert.equal(ext.at(550).x, 500);
});

test('berth calls never overlap, and cruise ships keep to their season', async () => {
  const { berthSchedule, containerTrainPlan } = await import('../src/traffic-sim.js');
  const s = berthSchedule(0, { everyHours: 30, dwellHours: 14 }, 1800);
  let prevEnd = -Infinity;
  for (let k = 50000; k < 50200; k++) {
    const c = s.call(k);
    assert.ok(c.start >= prevEnd, 'overlap');
    prevEnd = c.end;
  }
  const cruise = berthSchedule(4, { everyHours: 48, dwellHours: 10, months: [5, 6, 7, 8, 9, 10], arriveHour: 7 }, 1800);
  const dec = Date.UTC(2026, 11, 1) / 1000;
  const jul = Date.UTC(2026, 6, 1) / 1000;
  let decCalls = 0;
  let julCalls = 0;
  for (let t = 0; t < 30 * 86400; t += 600) { if (cruise.at(dec + t)) decCalls++; if (cruise.at(jul + t)) julCalls++; }
  assert.equal(decCalls, 0);
  assert.ok(julCalls > 0);
  // container train stays smooth through many ship calls
  const plan = containerTrainPlan(s, 6000, 520, { maxSpeedKmh: 35 });
  let prev = plan.at(1.8e9).b;
  for (let t = 1.8e9; t < 1.8e9 + 6 * 86400; t += 5) {
    const { b } = plan.at(t);
    assert.ok(Math.abs(b - prev) <= (35 / 3.6) * 5 + 1e-6, `jump at ${t}`);
    prev = b;
  }
});

test('cranes: one rail, two ships, three cranes each, nobody passes anybody', async () => {
  const { craneLayout } = await import('../src/traffic-sim.js');
  const homes = [-290, -240, -190, -140, -90, -40]; // second berth at -325, main berth at 0
  const one = craneLayout(homes, [{ centre: 0, n: 3, f: 1 }]);
  assert.deepEqual(one.map((c) => c.job), [-1, -1, -1, 0, 0, 0]);
  assert.deepEqual(one.slice(3).map((c) => c.x), [-45, 0, 45]);
  const two = craneLayout(homes, [{ centre: 0, n: 3, f: 1 }, { centre: -325, n: 3, f: 1 }]);
  assert.deepEqual(two.map((c) => c.job), [1, 1, 1, 0, 0, 0]);
  for (const L of [one, two]) for (let i = 1; i < L.length; i++) assert.ok(L[i].x - L[i - 1].x >= 27, `gap ${i}`);
  // halfway there
  const half = craneLayout(homes, [{ centre: 0, n: 3, f: 0.5 }]);
  assert.equal(half[5].x, (-40 + 45) / 2);
});

import { deckSlots, deckLoad, terminalPlan } from '../src/traffic-sim.js';

test('deck slots fit on the hull and every stack is filled from the bottom up', () => {
  const L = 200; const B = 32;
  const slots = deckSlots(L, B);
  assert.ok(slots.length > 300);
  for (const s of slots) {
    assert.ok(s.x - 6.1 > -L * 0.37 && s.x + 6.1 < L * 0.38, `bay at ${s.x} on the hull`);
    assert.ok(Math.abs(s.z) + 1.22 <= B / 2);
  }
  // for any count n, every box in the first n has the box below it in the first n too
  for (const n of [1, 50, 200, slots.length]) {
    const on = new Set(slots.slice(0, n).map((s) => `${s.x},${s.z},${s.k}`));
    for (const s of slots.slice(0, n)) if (s.k > 0) assert.ok(on.has(`${s.x},${s.z},${s.k - 1}`));
  }
});

test('deck unloads to the through cargo, then loads back up, never jumping', () => {
  const plan = terminalPlan({ around: () => [] }, { movesPerCall: 880, cranes: 3, movesPerCranePerHour: 25 });
  const c = { arrive: 1e6, depart: 1e6 + 30 * 3600 };
  const w = plan.work(c);
  const before = deckLoad(c, c.arrive - 3600, plan.work);
  const mid = deckLoad(c, w.mid, plan.work);
  const after = deckLoad(c, c.depart + 3600, plan.work);
  assert.ok(mid < before - 0.3 && mid < after - 0.3);
  let prev = before;
  for (let t = c.arrive; t < c.depart; t += 60) {
    const v = deckLoad(c, t, plan.work);
    assert.ok(Math.abs(v - prev) < 0.01);
    prev = v;
  }
});

import { obstacleTest } from '../src/traffic-sim.js';

test('stack footprints are blocked by tracks and buildings, and free elsewhere', () => {
  const track = [[0, -100], [0, 100]];
  const shed = [[50, -10], [70, -10], [70, 10], [50, 10]];
  const blocks = obstacleTest([track], [shed]);
  assert.equal(blocks(0, 0, 0), true); // box lying across the track
  assert.equal(blocks(3, 0, Math.PI / 2), true); // alongside it, too close
  assert.equal(blocks(10, 0, Math.PI / 2), false); // alongside, clear
  assert.equal(blocks(60, 0, 0), true); // inside the shed
  assert.equal(blocks(45, 0, 0), true); // end pokes into the shed
  assert.equal(blocks(30, 40, 0), false);
});

test('craneLayout: every crane at the main berth takes its turn', async () => {
  const { craneLayout, terminalPlan } = await import('../src/traffic-sim.js');
  // Saint John's rail order: 2017 pair (south berth), Charleston pair, Virginia pair (north end)
  const homes = [-347.5, -302.5, -67.5, -22.5, 22.5, 67.5];
  const reach = [44, 44, 57.9, 57.9, 65, 65];
  const jobs = (o) => craneLayout(homes, [{ centre: 0, n: 3, f: 1, beam: 32, ...o }], { spacing: 45, reach }).map((c) => c.job);
  assert.deepEqual(jobs({ flip: false }), [-1, -1, 0, 0, 0, -1]); // south three
  assert.deepEqual(jobs({ flip: true }), [-1, -1, -1, 0, 0, 0]); // north three
  assert.deepEqual(jobs({ n: 4 }), [-1, -1, 0, 0, 0, 0]); // a long ship gets all four
  const both = craneLayout(homes, [{ centre: 0, n: 3, f: 1 }, { centre: -325, n: 3, f: 1 }], { spacing: 45, reach });
  assert.deepEqual(both.map((c) => c.job), [1, 1, 1, 0, 0, 0]);
  // a crane whose boom can't reach across the ship is left out when another can go
  const wide = craneLayout([0, 45, 90, 135], [{ centre: 45, n: 3, f: 1, beam: 45 }], { spacing: 45, reach: [44, 65, 65, 65] });
  assert.deepEqual(wide.map((c) => c.job), [-1, 0, 0, 0]);
  // ships 250 m and longer are worked by four cranes; every ship is worked for its whole stay
  // (until half an hour before it sails), never left idle alongside
  const plan = terminalPlan({ around: () => [] }, { cranes: 3 });
  const call = (length) => ({ arrive: 0, depart: 3 * 86400, size: { length, beam: 40 } });
  assert.equal(plan.work(call(200)).n, 3);
  assert.equal(plan.work(call(272)).n, 4);
  assert.equal(plan.work(call(200)).end, 3 * 86400 - 1800);
  assert.equal(plan.work(call(272)).a, 1800);
});

test('the app joins a split stay into one berth (old ships.json, LIVORNO EXPRESS Dec 12)', async () => {
  const { liveCallsFor } = await import('../src/traffic-sim.js');
  const live = { updated: '2026-12-12T16:02:52Z', calls: [
    { name: 'LIVORNO EXPRESS', berth: 'rodney', arrive: '2026-12-11T19:30:00Z', depart: '2026-12-12T16:30:00Z' },
    { name: 'LIVORNO EXPRESS', berth: 'rodney2', arrive: '2026-12-12T18:00:00Z', depart: '2026-12-13T04:09:00Z' },
  ] };
  const now = Date.parse('2026-12-12T17:00:00Z');
  assert.equal(liveCallsFor(live, 'rodney2', now).length, 0);
  const r = liveCallsFor(live, 'rodney', now);
  assert.equal(r.length, 1);
  assert.equal(r[0].depart, '2026-12-13T04:09:00Z');
});
