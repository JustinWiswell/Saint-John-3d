import test from 'node:test';
import assert from 'node:assert/strict';
import { Picture } from '../src/king-test/picture.js';

const phone = (fpsAt) => { // a phone whose speed depends on how sharp the picture is
  const p = Object.assign(Object.create(Picture.prototype), { max: 2, min: 1, ratio: 2, slow: 0, fast: 0, trial: 0, capped: false, resize() {} });
  return { p, run(seconds) { for (let i = 0; i < seconds; i++) p.tune(fpsAt(p.ratio)); return p.ratio; } };
};

test('a phone held at 30 fps by Low Power Mode keeps the full sharpness', () => {
  let limit = 30; const { p, run } = phone(() => limit); assert.equal(run(10), 2); assert.equal(run(60), 2); assert.ok(p.capped);
  limit = 60; assert.equal(run(10), 2); assert.equal(p.capped, false);
});
test('a phone that is really too slow gets a softer, faster picture', () => {
  const steps = phone((r) => (r > 1.5 ? 30 : 60)); assert.equal(steps.run(90), 1.5); assert.equal(steps.run(60), 1.5, 'and settles there');
  assert.equal(phone(() => 20).run(30), 1);
});
test('the depth image starts afresh whenever the picture changes size', () => { // a reused one is never given room: everything turns black
  let gone = 0; const source = {}, depth = { source, dispose() { gone++; } }, target = { dispose() {} };
  const p = Object.assign(Object.create(Picture.prototype), { main: target, chain: [target], depth }); p.free();
  assert.equal(gone, 1); assert.notEqual(depth.source, source); assert.equal(p.main, null);
});
