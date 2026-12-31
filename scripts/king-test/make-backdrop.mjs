// The city beyond the King Street test block: real footprints and heights from the published map,
// in the block's own axes (u = metres downhill from Germain Street, n = metres north of the centreline).
//   node scripts/king-test/make-backdrop.mjs <folder with map.json and terrain.json>
import fs from 'node:fs';
import path from 'node:path';
import { unpack } from '../../src/packed.js';
import { ground } from '../../src/ground.js';
import { toBlock } from '../../src/king-test/layout.js';

const dir = process.argv[2];
const map = unpack(JSON.parse(fs.readFileSync(path.join(dir, 'map.json'))));
globalThis.fetch = async () => new Response(fs.readFileSync(path.join(dir, 'terrain.json')), { headers: { 'content-type': 'application/json' } });
await ground.load('http://local/terrain.json', map.terrain);
// footprints modelled by hand in src/king-test/buildings.js (roof height and first corner)
const byHand = [[28.4, 8.4, -73], [24.7, 72, -73]];
const list = [];
for (const b of map.buildings) {
  const ring = []; const world = [];
  for (let i = 0; i < b.p.length; i += 2) { world.push([b.p[i] / 10, -b.p[i + 1] / 10]); ring.push(toBlock(b.p[i] / 10, -b.p[i + 1] / 10)); }
  const [u, n] = ring[0];
  const near = Math.abs(u - 70) < 380 && Math.abs(n) < 380;
  const view = u > 147 && u < 2300 && Math.abs(n) < (u - 60) * 0.65;
  if (!near && !view) continue;
  if (byHand.some(([z, a]) => b.z === z && ring.some(([p, q]) => Math.abs(p - a) < 1.2 && q > -80 && q < -12))) continue;
  if (b.z === 89.1) continue; // Brunswick Square and 1 King Street
  const area = Math.abs(ring.reduce((s, [x, y], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
  if (area < 45 || (!near && area < 90)) continue;
  const base = Math.min(...world.map(([x, z]) => ground.heightAt(x, z)));
  list.push([Math.round(base * 10), Math.round((b.z + (b.m || 0)) * 10), Math.round((b.m || 0) * 10), ...ring.flat().map((v) => Math.round(v * 10))]);
}
// ground west of the block on a 50 m grid (the harbour is at 0 or below)
const grid = { u0: -400, n0: -1600, step: 50, nu: 56, nn: 65, h: [] };
for (let j = 0; j < grid.nn; j++) for (let i = 0; i < grid.nu; i++) {
  const [x, z] = toBlock.back(grid.u0 + i * grid.step, grid.n0 + j * grid.step);
  grid.h.push(Math.round(ground.heightAt(x, z) * 10));
}
fs.writeFileSync(new URL('../../public/king/backdrop.json', import.meta.url), JSON.stringify({ buildings: list, grid }));
console.log(list.length, 'buildings');
