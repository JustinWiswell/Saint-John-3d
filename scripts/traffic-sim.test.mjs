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
