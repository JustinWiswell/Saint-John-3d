import test from 'node:test';
import assert from 'node:assert/strict';
import { QuayFrame, quayBend } from '../src/quay-frame.js';

test('a straight quay: world and back', () => {
  const f = new QuayFrame(10, -5, 0.6);
  const p = f.world(120, -30);
  const [a, w] = f.toAW(p.x, p.z);
  assert.ok(Math.abs(a - 120) < 0.01 && Math.abs(w + 30) < 0.01);
});

test('a bent quay: the far face runs along the other line, and points map back', () => {
  // main face heading 2.42 rad through (0, 0); the other face 0.21 rad different, meeting 200 m back
  const q = 2.42;
  const q2 = q - 0.21;
  const K = [Math.cos(q) * -200, -Math.sin(q) * -200];
  const other = { x: K[0] - Math.cos(q2) * 300, z: K[1] + Math.sin(q2) * 300, q: q2 };
  const bend = quayBend({ x: 0, z: 0, q }, other);
  assert.ok(bend && Math.abs(bend.a + 200) < 0.5 && bend.side === -1);
  const f = new QuayFrame(0, 0, q, bend);
  // 300 m past the bend the rail lies on the other face's line (to well under a metre)
  const p = f.at(-500);
  const off = (p.x - other.x) * -Math.sin(q2) * -1 + (p.z - other.z) * -Math.cos(q2) * -1;
  assert.ok(Math.abs(off) < 0.5, `off the line by ${off}`);
  assert.ok(Math.abs(p.q - q2) < 1e-9);
  for (const [a, w] of [[-500, 20], [-210, -40], [-190, 15], [80, -60]]) {
    const pt = f.world(a, w);
    const [a2, w2] = f.toAW(pt.x, pt.z);
    assert.ok(Math.abs(a2 - a) < 0.05 && Math.abs(w2 - w) < 0.05, `${a},${w} -> ${a2},${w2}`);
  }
  // straight on: no bend
  assert.equal(quayBend({ x: 0, z: 0, q }, { x: 0, z: 0, q: q + Math.PI }), null);
});
