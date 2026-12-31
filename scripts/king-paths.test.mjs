import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesher } from '../src/king-test/mesher.js';
import { buildBlock } from '../src/king-test/buildings.js';
import { buildStreet } from '../src/king-test/street.js';
import { surface, height, CROSS, WALK } from '../src/king-test/layout.js';
import { pathAt, placements, clearPlacements } from '../src/king-test/paths.js';

/** Every point of the model between ankle and head height that is over a walking or driving path. */
const ground = (u, n) => { const c = Math.abs(n) > 7 && CROSS.find((q) => Math.abs(u - q.u) < q.half + 4); return Math.max(surface(u, n), c ? height(c.u) + WALK : 0); }; // side streets are level across
export function blockers() {
  clearPlacements(); const m = new Mesher(), fine = new Mesher(), lights = [];
  buildBlock(m, lights); const street = buildStreet(m, fine, lights), found = new Map();
  for (const mesh of [m, fine]) for (const [mat, s] of Object.entries(mesh.sets)) for (let i = 0; i < s.i.length; i += 3) {
    const v = [0, 1, 2].map((k) => s.p.slice(s.i[i + k] * 3, s.i[i + k] * 3 + 3)); v.push([0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3));
    for (const [u, y, n] of v) { const h = y - ground(u, n); if (h < .35 || h > 2.1) continue; const p = pathAt(u, n); if (p) { const key = `${p} ${mat} ${Math.round(u / 2) * 2},${Math.round(n / 2) * 2}`; found.set(key, (found.get(key) || 0) + 1); } }
  }
  for (const [u, , n] of street.trees) if (pathAt(u, n)) found.set(`tree ${u},${n}`, 1);
  return { found, items: placements() };
}

test('King Street: nothing stands in a walking or driving path', () => {
  const { found, items } = blockers();
  assert.ok(items.filter((p) => p.kind === 'lamp').length > 60, 'the street keeps its lamps');
  assert.deepEqual([...found], []);
});
