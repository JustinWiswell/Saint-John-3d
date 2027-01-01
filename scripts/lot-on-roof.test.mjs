import test from 'node:test';
import assert from 'node:assert/strict';
import { lotOnRoof } from '../src/lot-on-roof.js';
const box = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]];

test('a lot in a long row raises only its own slice of the building', () => {
  const { pieces, whole } = lotOnRoof(box(10, 0, 20, 40), box(0, 5, 100, 25));
  assert.equal(pieces.length, 1); assert.equal(whole, false);
  const xs = pieces[0].map((p) => p[0]), zs = pieces[0].map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], [10, 20, 5, 25]);
});
test('a house inside its lot is raised whole; one next door not at all', () => {
  assert.equal(lotOnRoof(box(0, 0, 30, 30), box(5, 5, 15, 15)).whole, true);
  assert.deepEqual(lotOnRoof(box(0, 0, 30, 30), box(40, 5, 50, 15)).pieces, []);
});
