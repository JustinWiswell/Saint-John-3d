import test from 'node:test';
import assert from 'node:assert/strict';
import { roofShape } from './roof-shapes.mjs';

// a 12 x 8 m house, long side along x
const ring = [[0, 0], [12, 0], [12, 8], [0, 8]];
const cells = (zf) => { const out = []; for (let x = 1; x < 12; x += 2) for (let y = 1; y < 8; y += 2) out.push({ x, y, z: zf(x, y) }); return out; };

test('flat roof', () => {
  assert.equal(roofShape(cells(() => 20 + Math.random() * 0.3), ring), 'f');
});
test('gable with the ridge along the long side', () => {
  assert.equal(roofShape(cells((x, y) => 24 - Math.abs(y - 4) * 0.8), ring), 'g');
});
test('gable with the ridge across', () => {
  assert.equal(roofShape(cells((x) => 24 - Math.abs(x - 6) * 0.6), ring), 'x');
});
test('two flat roofs at different heights are not a gable', () => {
  assert.equal(roofShape(cells((x) => (x < 6 ? 20 : 23)), ring), 'f');
});
test('too few readings', () => {
  assert.equal(roofShape([{ x: 6, y: 4, z: 1 }], ring), null);
});
