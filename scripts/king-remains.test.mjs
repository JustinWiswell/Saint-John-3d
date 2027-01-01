import test from 'node:test';
import assert from 'node:assert/strict';
import { openSides, remains } from '../src/king-test/remains.js';

const W = 100, H = 60, block = [[10, 10], [60, 10], [60, 50], [10, 50]];

test('a map building only partly under the street keeps the rest', () => {
  const { cells, keep } = remains(block, W, H, (i, j) => j < 40);
  assert.equal(cells.length, 50 * 40); assert.equal(keep.size, 50 * 10);
  assert.ok([...keep].every((k) => Math.floor(k / W) >= 40));
});
test('slivers too thin to stand alone go; a building barely touched stays whole', () => {
  assert.equal(remains(block, W, H, (i, j) => j < 45).keep.size, 0);
  assert.equal(remains(block, W, H, (i, j) => j < 11).keep.size, 50 * 40);
});
test('the cut side is closed with one wall, as high as the piece behind it', () => {
  const { cells, keep } = remains(block, W, H, (i, j) => j < 40), sides = openSides(cells, keep, W, () => 12);
  assert.deepEqual(sides, [[10, 40, 60, 40, 0, 1, 12]]);
});
test('the closing wall steps where the roof does', () => {
  const { cells, keep } = remains(block, W, H, (i, j) => j < 40), sides = openSides(cells, keep, W, (k) => (k % W < 30 ? 12 : 20));
  assert.deepEqual(sides.map((s) => [s[0], s[2], s[6]]), [[10, 30, 12], [30, 60, 20]]);
});
