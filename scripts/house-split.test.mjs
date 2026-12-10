import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitHouses } from '../src/house-split.js';
import { addKitBuilding } from '../src/building-kit.js';

// a row of three 6 m houses, 10 m deep: front wall 0→18 along y = 0, back wall 18→0 along y = 10
const ring = [[0, 0], [6, 0], [12, 0], [18, 0], [18, 10], [12, 10], [6, 10], [0, 10]];
const hs = [0, 1, 2, 2, 2, 1, 0, 0];

test('a row of three houses is cut along its party walls', () => {
  const pcs = splitHouses(ring, hs);
  assert.equal(pcs.length, 3);
  const mid = pcs.find((p) => p.house === 1);
  assert.equal(mid.ring.length, 4);
  assert.deepEqual(mid.wall.filter((w) => w != null).sort(), [0, 2]);
});

test('a narrow strip of a lot joins the house beside it', () => {
  const r = [[0, 0], [6, 0], [12, 0], [13, 0], [13, 10], [12, 10], [6, 10], [0, 10]];
  const pcs = splitHouses(r, [0, 1, 2, 2, 2, 1, 0, 0]);
  assert.equal(pcs.length, 2);
});

test('a lot that only touches one wall leaves the row whole', () => {
  assert.equal(splitHouses([[0, 0], [10, 0], [10, 8], [0, 8]], [0, 0, 1, 0]), null);
});

test('each house gets its own roof, with a party wall where one stands higher', () => {
  const tris = [];
  const verts = [];
  const b = { nv: 0, vert(x, y, z) { verts.push([x, y, z]); this.nv++; }, tri(a, c, d) { tris.push([a, c, d]); } };
  addKitBuilding(b, ring, [], { bottom: 0, top: 8, base: 0, style: 'h', hash: 1, roof: 'g', rise: 2, houses: hs, houseRoofs: [['g', 25, 80], ['g', 20, 70], ['x', 25, 80]] });
  const top = Math.max(...verts.map((v) => v[1]));
  assert.ok(Math.abs(top - 8) < 1e-6);
  // the middle house is a metre lower: its neighbours' party walls rise above it
  const ridge1 = verts.filter((v) => v[0] > 6.5 && v[0] < 11.5).map((v) => v[1]);
  assert.ok(Math.max(...ridge1) <= 7 + 1e-6);
  assert.ok(tris.length > 0);
});
