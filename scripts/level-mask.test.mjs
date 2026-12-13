import test from 'node:test';
import assert from 'node:assert/strict';
import { levelMask, pointInRing } from '../src/ground.js';

test('the coarse level mask gives the same answer as the full point-in-ring test', () => {
  // a bent quay-like outline with a long slanting edge and a notch
  const ring = [[0, 0], [400, 30], [430, 300], [250, 260], [240, 120], [180, 125], [60, 310], [-20, 200]];
  const box = [-20, 0, 430, 310];
  const m = levelMask(ring, box);
  let n = 0;
  for (let z = box[1]; z <= box[3]; z += 0.73) {
    for (let x = box[0]; x <= box[2]; x += 0.91) {
      const k = m.c[Math.floor((z - box[1]) / m.s) * m.nx + Math.floor((x - box[0]) / m.s)];
      const fast = k === 2 ? true : k === 0 ? false : pointInRing(ring, x, z);
      assert.equal(fast, pointInRing(ring, x, z), `at ${x}, ${z}`);
      n++;
    }
  }
  assert.ok(n > 100000);
});
