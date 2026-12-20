import test from 'node:test';
import assert from 'node:assert/strict';
import {mastSpots} from '../src/night-extras.js';

test('yard masts stand in the lanes between stack blocks', () => {
  const A = {ang: 0, cx: 0, cz: 0, W: 5 * 30.4 - 13, L: 17 * 13, blocks: 5, blockW: 30.4};
  const spots = mastSpots([A]);
  assert.ok(spots.length >= 6 && spots.length <= 20);
  for (const [x, z] of spots) {
    const v = -z; // ang 0: v runs along -z
    const k = (v + A.W / 2 + 6.5) / A.blockW;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-6, `mast at v=${v} is in a lane`);
    assert.ok(Math.abs(x) <= A.L / 2 + 1e-6);
  }
});
