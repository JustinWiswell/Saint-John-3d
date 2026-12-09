import test from 'node:test';
import assert from 'node:assert/strict';
import { splitRows } from './split-rows.mjs';

// decimetre ring for a box [x0, y0] - [x1, y1] in metres
const box = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);
const area = (flat) => { let a = 0; const n = flat.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += flat[i * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[i * 2 + 1]; } return Math.abs(a / 200); };

test('a row of three houses on three lots becomes three pieces covering the whole row', () => {
  const row = { p: box(0, 0, 18, 10), z: 10 };
  const lots = [box(-1, -5, 6, 20), box(6, -5, 12, 20), box(12, -5, 25, 20)].map((p) => ({ p, d: 'RESIDENCE & LOT' }));
  const r = splitRows([row], lots);
  assert.equal(r.split, 1);
  assert.equal(r.buildings.length, 3);
  assert.ok(r.buildings.every((b) => b.g === 0 && b.z === 10));
  const total = r.buildings.reduce((s, b) => s + area(b.p), 0);
  assert.ok(Math.abs(total - 180) < 1, `area ${total}`);
});

test('a house poking a metre into the next lot stays whole', () => {
  const house = { p: box(0, 0, 10, 8), z: 7 };
  const lots = [box(-2, -2, 9.5, 12), box(9.5, -2, 20, 12)].map((p) => ({ p }));
  const r = splitRows([house], lots);
  assert.equal(r.split, 0);
  assert.equal(r.buildings[0], house);
});

test('towers and courtyard buildings are left alone', () => {
  const tower = { p: box(0, 0, 30, 30), z: 60 };
  const court = { p: box(100, 0, 130, 30), h: [box(110, 10, 120, 20)], z: 10 };
  const lots = [box(-5, -5, 15, 40), box(15, -5, 140, 40)].map((p) => ({ p }));
  const r = splitRows([tower, court], lots);
  assert.equal(r.split, 0);
});

test('a narrow strip between a lot line and the wall joins its neighbour (no lone walls)', async () => {
  const { splitOutline, minWidth } = await import('./split-rows.mjs');
  const r = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);
  // a 20 m row on lots split at x = 1.5 (a strip), 10 and beyond
  const lots = [{ p: r(-5, -5, 1.5, 15) }, { p: r(1.5, -5, 10, 15) }, { p: r(10, -5, 25, 15) }];
  const pieces = splitOutline(r(0, 0, 20, 10), lots);
  assert.equal(pieces.length, 2);
  for (const p of pieces) {
    const ring = []; for (let i = 0; i < p.length; i += 2) ring.push([p[i] / 10, p[i + 1] / 10]);
    ring.push(ring[0]);
    assert.ok(minWidth([ring]) >= 3);
  }
});

test('houses along a row: corners at lot lines, each wall edge knows its house', async () => {
  const { markHouses } = await import('./split-rows.mjs');
  const r = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);
  const b = { p: r(0, 0, 20, 10), z: 9 };
  markHouses([b], [{ p: r(-5, -5, 10, 15) }, { p: r(10, -5, 25, 15) }]);
  assert.equal(b.p.length / 2, 6); // two extra corners where the lot line crosses
  assert.equal(b.hs.length, 6);
  assert.equal(new Set(b.hs).size, 2);
});
