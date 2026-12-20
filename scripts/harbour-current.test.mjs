import test from 'node:test';
import assert from 'node:assert/strict';
import { currentStrengthAt, advanceCurrentPhase } from '../src/tides.js';

const start = 1700000000;
const tide = cm => ({ cm, t0: start, step: 900, mwl: 4.46 });
const at = minutes => (start + minutes * 60) * 1000;

test('flood and ebb follow predicted height, and slow at a turn', () => {
  const data = tide([100, 150, 200, 225, 200, 150, 100]);
  assert.ok(currentStrengthAt(data, at(15)) > 0);
  assert.ok(currentStrengthAt(data, at(75)) < 0);
  assert.ok(Math.abs(currentStrengthAt(data, at(45))) < 1e-9);
  assert.ok(currentStrengthAt(data, at(40)) < currentStrengthAt(data, at(15)));
});
test('no fabricated current outside the predictions or in flat water', () => {
  const data = tide([200, 200, 200]);
  for (const [t, ms] of [[null, at(15)], [data, at(-1)], [data, at(31)], [data, at(15)]]) {
    assert.equal(currentStrengthAt(t, ms), 0);
  }
  assert.equal(advanceCurrentPhase(.25, 0, .05), .25);
});
test('continuous phase reverses and wraps without frame-rate dependence', () => {
  const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9);
  near(advanceCurrentPhase(.99, 1, .25), .01);
  near(advanceCurrentPhase(.01, -1, .25), .99);
  near(advanceCurrentPhase(advanceCurrentPhase(.4, 1, 2), -1, 2), .4);
  let p = .4;
  for (let i=0;i<60;i++) p=advanceCurrentPhase(p, .8, 1/60);
  near(p, advanceCurrentPhase(.4,.8,1));
});
