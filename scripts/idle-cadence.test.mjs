import test from 'node:test';
import assert from 'node:assert/strict';
import { IdleCadence } from '../src/idle-cadence.js';

function count(hz, seconds, idle = true) {
  const gate = new IdleCadence();
  let rendered = 0;
  for (let i = 0; i < hz * seconds; i++) {
    if (gate.shouldRender(i * 1000 / hz, idle)) rendered++;
  }
  return rendered;
}
test('idle limits 60 and 120 Hz displays to 30 FPS', () => {
  assert.equal(count(60, 10), 300);
  assert.equal(count(120, 10), 300);
});
test('30 Hz and slower callbacks are not halved', () => {
  assert.equal(count(30, 10), 300);
  assert.equal(count(20, 10), 200);
  assert.equal(count(15, 10), 150);
});
test('active rendering is never gated', () => {
  for (const hz of [30, 60, 120]) assert.equal(count(hz, 10, false), hz * 10);
});
test('active interaction wakes immediately and resets idle phase', () => {
  const g = new IdleCadence();
  assert.equal(g.shouldRender(0, true), true);
  assert.equal(g.shouldRender(10, true), false);
  assert.equal(g.shouldRender(11, false), true);
  assert.equal(g.shouldRender(12, false), true);
  assert.equal(g.shouldRender(13, true), true);
  assert.equal(g.shouldRender(20, true), false);
});
test('long stalls do not cause catch-up bursts', () => {
  const g = new IdleCadence();
  assert.equal(g.shouldRender(0, true), true);
  assert.equal(g.shouldRender(5000, true), true);
  assert.equal(g.shouldRender(5001, true), false);
  assert.equal(g.shouldRender(5034, true), true);
});
test('small timestamp jitter does not halve a 60 Hz cadence', () => {
  const g = new IdleCadence();
  let rendered = 0;
  for (let i = 0; i < 600; i++) {
    if (g.shouldRender(i * 1000 / 60 + (i % 3) * 0.2, true)) rendered++;
  }
  assert.equal(rendered, 300);
});
