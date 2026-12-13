import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack } from '../src/packed.js';

test('pack then unpack gives back the same coordinates', () => {
  const orig = {
    buildings: [{ p: [28002, 49844, 28018, 49709, 28208, 49731], z: 7.8 }, { p: [-5, -7, 3, 9] }],
    roads: [{ k: 'secondary', p: [-31532, -14674, -31487, -14654] }],
    green: [{ p: [1.5, 2, 3, 4] }], // not whole numbers: left alone
    decks: [{ p: [1, 2, 3, 4], h: [5, 6] }], // not listed: left alone
  };
  const copy = structuredClone(orig);
  pack(copy, ['buildings', 'roads', 'green', 'water']);
  assert.deepEqual(copy.packed, ['buildings', 'roads']);
  assert.deepEqual(copy.buildings[0].p, [28002, 49844, 16, -135, 190, 22]);
  assert.deepEqual(copy.green, orig.green);
  assert.deepEqual(unpack(copy), orig);
});

test('unpack leaves a plain file alone', () => {
  const plain = { parcels: [{ p: [1, 2, 3, 4] }] };
  assert.deepEqual(unpack(structuredClone(plain)), plain);
});
