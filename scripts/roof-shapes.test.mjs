import test from 'node:test';
import assert from 'node:assert/strict';
import { roofShape } from './roof-shapes.mjs';

// a 12 x 8 m house, long side along x
const ring = [[0, 0], [12, 0], [12, 8], [0, 8]];
const cells = (zf) => { const out = []; for (let x = 1; x < 12; x += 2) for (let y = 1; y < 8; y += 2) out.push({ x, y, z: zf(x, y) }); return out; };

test('flat roof', () => {
  assert.equal(roofShape(cells(() => 20 + Math.random() * 0.3), ring).shape, 'f');
});
test('gable with the ridge along the long side', () => {
  const r = roofShape(cells((x, y) => 24 - Math.abs(y - 4) * 0.8), ring);
  assert.equal(r.shape, 'g');
  assert.ok(Math.abs(r.rise - 3.2) < 0.3, `rise ${r.rise}`);
});
test('gable with the ridge across', () => {
  assert.equal(roofShape(cells((x) => 24 - Math.abs(x - 6) * 0.6), ring).shape, 'x');
});
test('two flat roofs at different heights are not a gable', () => {
  assert.equal(roofShape(cells((x) => (x < 6 ? 20 : 23)), ring).shape, 'f');
});
test('too few readings', () => {
  assert.equal(roofShape([{ x: 6, y: 4, z: 1 }], ring), null);
});

test('hip roof: sloping on all four sides', () => {
  const big = [[0, 0], [20, 0], [20, 10], [0, 10]];
  const pts = []; for (let x = 1; x < 20; x += 1) for (let y = 1; y < 10; y += 1) pts.push({ x, y, z: 20 + 0.7 * Math.min(5 - Math.abs(y - 5), 10 - Math.abs(x - 10)) });
  assert.equal(roofShape(pts, big).shape, 'p');
});
