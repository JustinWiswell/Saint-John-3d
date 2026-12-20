import test from 'node:test';
import assert from 'node:assert/strict';
import {reflectionSpot, mastSpots} from '../src/night-extras.js';

test('a light shows on the water where its mirror image is seen from the eye', () => {
  // eye 10 m up, light 10 m up 100 m away: the spot is half way
  const [x, z] = reflectionSpot({x: 0, y: 10, z: 0}, 100, 10, 0, 0);
  assert.ok(Math.abs(x - 50) < 1e-9 && Math.abs(z) < 1e-9);
  // a higher light shows nearer the eye
  assert.ok(reflectionSpot({x: 0, y: 10, z: 0}, 100, 30, 0, 0)[0] < 50);
  // nothing for an eye under the water or a light at the waterline
  assert.equal(reflectionSpot({x: 0, y: -1, z: 0}, 100, 10, 0, 0), null);
  assert.equal(reflectionSpot({x: 0, y: 10, z: 0}, 100, 0.2, 0, 0), null);
});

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
