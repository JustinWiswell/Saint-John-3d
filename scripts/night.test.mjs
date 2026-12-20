import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunElevation, darkness, localHour, curve, HOME, WORK } from '../src/night-state.js';

test('sun height over Saint John', () => {
  // Dec 18 2026: sunset about 4:35 p.m. Atlantic (20:35 UTC), solar noon ~12:25 at ~21 degrees
  const noon = sunElevation(Date.parse('2026-12-18T16:25:00Z'));
  assert.ok(noon > 20 && noon < 23, `noon ${noon}`);
  const sunset = sunElevation(Date.parse('2026-12-18T20:35:00Z'));
  assert.ok(sunset > -1.5 && sunset < 0.5, `sunset ${sunset}`);
  // June 21: high summer sun (~68 degrees)
  const june = sunElevation(Date.parse('2026-06-21T16:30:00Z'));
  assert.ok(june > 66 && june < 69, `june ${june}`);
});

test('darkness: day 0, night 1', () => {
  assert.equal(darkness(20), 0);
  assert.equal(darkness(-20), 1);
  assert.ok(darkness(-3) > 0 && darkness(-3) < 1);
});

test('local hour follows Atlantic time, daylight saving included', () => {
  assert.equal(Math.round(localHour(Date.parse('2026-12-18T21:00:00Z')) * 10) / 10, 17); // AST
  assert.equal(Math.round(localHour(Date.parse('2026-07-01T21:00:00Z')) * 10) / 10, 18); // ADT
});

test('window share curves', () => {
  assert.ok(curve(HOME, 20) > curve(HOME, 3));
  assert.ok(curve(WORK, 12) > curve(WORK, 22));
});
