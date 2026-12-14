import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ground } from '../src/ground.js';

test('a level area flattens the ground inside it and never leaves old ground poking up at its edge', () => {
  // 10 x 10 grid of 20 m cells: dry yard at 5 m, a gravel pile at 9 m, harbour water at -3 m
  const nx = 10; const nz = 10;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = i >= 7 ? -3 : 5;
  h[4 * nx + 4] = 9;
  h[2 * nx + 1] = 8; // just outside the deck, higher than it
  Object.assign(ground, { x0: 0, z0: 0, cell: 20, nx, nz, h, ready: true, levels: [] });
  const [a] = ground.addLevelAreas([{ name: 'deck', pts: [[30, 30], [170, 30], [170, 170], [30, 170]] }]);
  assert.equal(a.y, 5); // the dry yard's usual height, not the pile or the water
  assert.equal(ground.heightAt(80, 80), 5); // the pile is gone
  assert.equal(ground.heightAt(165, 100), 5); // level right up to the quay edge, over old water
  assert.equal(ground.at(1, 2), 5); // ground beside the deck brought down to it
  assert.equal(ground.at(9, 5), -3); // water beyond the edge left alone
  assert.equal(ground.levelAt(10, 10), null);
  assert.equal(ground.addLevelAreas([{ pts: [[30, 30], [60, 30], [60, 60]], level: 6.5 }])[0].y, 6.5);
});

test('a boardwalk runs only along the sides of a deck that face the water', async () => {
  const { waterRuns } = await import('../src/wharf.js');
  // harbour east of x = 100 (seabed at -8), land at 8 m elsewhere; a deck 0..100 x 0..50
  const heightAt = (x) => (x > 100 ? -8 : 8);
  const ring = [[0, 0], [100, 0], [100, 50], [0, 50]]; // positive area in x/z
  const runs = waterRuns(ring, 8, heightAt);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0], [[100, 0], [100, 50]]);
  // all round the water (a pier end): one closed run
  assert.equal(waterRuns(ring, 8, () => -8)[0].length, 5);
  assert.equal(waterRuns(ring, 8, () => 8).length, 0);
});
