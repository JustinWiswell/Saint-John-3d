import test from 'node:test';
import assert from 'node:assert/strict';
import { sunAltitude, tickHours, bounds, offsetText, rateLabel, RATES } from '../src/time-ribbon.js';

const findCrossing = (from, to, rising) => {
  for (let t = from; t < to; t += 60e3) {
    const a = sunAltitude(t); const b = sunAltitude(t + 60e3);
    if (rising ? a < -0.83 && b >= -0.83 : a >= -0.83 && b < -0.83) return t;
  }
  return null;
};

test('sun sets and rises at the right times in Saint John', () => {
  // Dec 18 2026: sunrise ~07:59, sunset ~16:42 Atlantic (solar noon ~12:20, day ~8 h 43)
  const set = findCrossing(Date.UTC(2026, 11, 18, 18), Date.UTC(2026, 11, 18, 23), false);
  const rise = findCrossing(Date.UTC(2026, 11, 18, 9), Date.UTC(2026, 11, 18, 14), true);
  assert.ok(Math.abs(set - Date.UTC(2026, 11, 18, 20, 42)) < 4 * 60e3, new Date(set).toISOString());
  assert.ok(Math.abs(rise - Date.UTC(2026, 11, 18, 11, 59)) < 4 * 60e3, new Date(rise).toISOString());
  // midsummer noon is high, midwinter midnight is far below
  assert.ok(sunAltitude(Date.UTC(2026, 5, 21, 16, 30)) > 65);
  assert.ok(sunAltitude(Date.UTC(2026, 11, 21, 4, 30)) < -60);
});

test('tick spacing stays readable at any zoom', () => {
  const w = 366;
  assert.equal(tickHours((3 * 3600e3) / w), 1);
  assert.equal(tickHours((24 * 3600e3) / w), 3);
  assert.equal(tickHours((7 * 24 * 3600e3) / w), 24);
});

test('the clock can always reach now, and no further than the data', () => {
  assert.deepEqual(bounds({ min: 100, max: 200 }, 150), { lo: 100, hi: 200 });
  assert.deepEqual(bounds({ min: 100, max: 120 }, 150), { lo: 100, hi: 150 });
  assert.equal(bounds(null, 150), null);
});

test('labels', () => {
  assert.equal(offsetText(2 * 3600e3 + 5 * 60e3), '+2 h 05');
  assert.equal(offsetText(-40 * 60e3), '−40 min');
  assert.equal(offsetText(3 * 3600e3), '+3 h');
  assert.equal(offsetText(-3 * 86400e3), '−3 days');
  assert.deepEqual(RATES.map(rateLabel), ['1×', '60×', '10 min/s', '1 h/s']);
});
