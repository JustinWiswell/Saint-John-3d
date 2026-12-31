import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cut, depth, installStreetCut } from '../src/king-test/cut.js';
import { setHour, sharesAt } from '../src/king-test/hour.js';
import { shared } from '../src/king-test/shade.js';
import { toBlock } from '../src/king-test/layout.js';

test('the street lights follow the sun: day, dusk, then night', () => {
  assert.deepEqual(sharesAt(30), [1, 0]); assert.deepEqual(sharesAt(-3), [0, 0]); assert.deepEqual(sharesAt(-20), [0, 1]);
  for (let e = -20; e < 20; e += .5) { const [d, n] = sharesAt(e); assert.ok(d >= 0 && n >= 0 && d + n <= 1); }
  setHour(1, 0); assert.equal(shared.uLamp.value, 0); assert.ok(shared.uSun.value.x > 1);
  setHour(0, 1); assert.ok(shared.uLamp.value > .9); assert.equal(shared.uSun.value.x, 0);
  setHour(0, 0); assert.equal(shared.uLamp.value, 1); assert.equal(shared.uZenith.value.z, .205); // dusk is the look of the test page
});
test('every map material can make room for the street, all from one shared switch', () => {
  installStreetCut(toBlock); assert.match(THREE.ShaderChunk.logdepthbuf_fragment, /kingHides/);
  for (const k of ['basic', 'lambert', 'points']) { const u = THREE.UniformsUtils.clone(THREE.ShaderLib[k].uniforms); assert.equal(u.kingOn.value, cut.kingOn.value, k); assert.equal(u.kingDepth.value[0], depth, k); }
});
test('the street sits on the map without stretching', () => {
  const o = toBlock(0, 0), x = toBlock(1, 0).map((v, i) => v - o[i]), z = toBlock(0, 1).map((v, i) => v - o[i]);
  assert.ok(Math.abs(Math.hypot(...x) - 1) < 1e-3 && Math.abs(Math.hypot(...z) - 1) < 1e-3 && Math.abs(x[0] * z[0] + x[1] * z[1]) < 1e-3);
  const [a, b] = toBlock.back(100, -20), [u, n] = toBlock(a, b); assert.ok(Math.abs(u - 100) < .02 && Math.abs(n + 20) < .02);
});
