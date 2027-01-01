// The city beyond the King Street test block: real footprints and heights from the published map,
// in the block's own axes (u = metres downhill from Germain Street, n = metres north of the centreline).
//   node scripts/king-test/make-backdrop.mjs <folder with map.json and terrain.json>
import fs from 'node:fs';
import path from 'node:path';
import { unpack } from '../../src/packed.js';
import { ground } from '../../src/ground.js';
import { toBlock } from '../../src/king-test/layout.js';
import { fromUrl } from 'geotiff';
import proj4 from 'proj4';

const dir = process.argv[2];
const map = unpack(JSON.parse(fs.readFileSync(path.join(dir, 'map.json'))));
const realFetch = globalThis.fetch; globalThis.fetch = async () => new Response(fs.readFileSync(path.join(dir, 'terrain.json')), { headers: { 'content-type': 'application/json' } });
await ground.load('http://local/terrain.json', map.terrain); globalThis.fetch = realFetch;
// Roof heights near the street come straight from the lidar surface (NRCan HRDEM, 2 m), because one map
// outline often covers a whole row: the middle height for the outline, plus a block for each taller part.
const LCC = '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs';
const O = map.origin, lcc = (u, n) => { const [x, z] = toBlock.back(u, n); return proj4('EPSG:4326', LCC, [O.lon + x / O.mLon, O.lat - z / O.mLat]); };
const area = { u0: -460, u1: 480, n: 300 }, corners = [[area.u0, -area.n], [area.u0, area.n], [area.u1, -area.n], [area.u1, area.n]].map((c) => lcc(...c));
const e0 = Math.floor(Math.min(...corners.map((c) => c[0])) / 2) * 2, e1 = Math.ceil(Math.max(...corners.map((c) => c[0])) / 2) * 2, m0 = Math.floor(Math.min(...corners.map((c) => c[1])) / 2) * 2, m1 = Math.ceil(Math.max(...corners.map((c) => c[1])) / 2) * 2;
const W = (e1 - e0) / 2, tiff = await fromUrl('https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-2m/10_3-mosaic-2m-dsm.tif');
const [dsm] = await tiff.readRasters({ bbox: [e0, m0, e1, m1], width: W, height: (m1 - m0) / 2, resampleMethod: 'nearest' });
const roofAt = (u, n) => { const [e, m] = lcc(u, n); return dsm[Math.floor((m1 - m) / 2) * W + Math.floor((e - e0) / 2)]; };
const inside = (u, n, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > n) !== (r[j][1] > n) && u < (r[j][0] - r[i][0]) * (n - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
function tiers(ring) {
  const us = ring.map((q) => q[0]), ns = ring.map((q) => q[1]), u0 = Math.min(...us), n0 = Math.min(...ns), nu = Math.ceil((Math.max(...us) - u0) / 2), nn = Math.ceil((Math.max(...ns) - n0) / 2);
  const h = new Map(); for (let j = 0; j < nn; j++) for (let i = 0; i < nu; i++) { const u = u0 + i * 2 + 1, n = n0 + j * 2 + 1; if (inside(u, n, ring)) { const z = roofAt(u, n); if (z > -50 && z < 200) h.set(j * nu + i, z); } }
  const all = [...h.values()].sort((a, b) => a - b); if (all.length < 8) return null; const mid = all[all.length >> 1], towers = [], seen = new Set();
  for (const [k, z] of h) { // connected taller parts
    if (seen.has(k) || z < mid + 5) continue; const part = [k]; seen.add(k); for (let q = 0; q < part.length; q++) for (const d of [1, -1, nu, -nu]) { const t = part[q] + d; if (!seen.has(t) && (h.get(t) ?? -99) >= mid + 5 && Math.abs(h.get(t) - h.get(part[q])) < 9) { seen.add(t); part.push(t); } }
    if (part.length < 30) continue; const i = part.map((t) => t % nu), j = part.map((t) => Math.floor(t / nu)), zs = part.map((t) => h.get(t)).sort((a, b) => a - b), cut = (a) => { a.sort((x, y) => x - y); return [a[Math.floor(a.length * .03)], a[Math.floor(a.length * .97)] + 1]; }; const [i0, i1] = cut(i), [j0, j1] = cut(j);
    towers.push([zs[zs.length >> 1], [[u0 + i0 * 2, n0 + j0 * 2], [u0 + i1 * 2, n0 + j0 * 2], [u0 + i1 * 2, n0 + j1 * 2], [u0 + i0 * 2, n0 + j1 * 2]]]);
  }
  return { mid, towers };
}
const within = (r, u0, u1, n0, n1) => { const u = r.reduce((s, q) => s + q[0], 0) / r.length, n = r.reduce((s, q) => s + q[1], 0) / r.length; return u > u0 && u < u1 && n > n0 && n < n1; };
const list = []; const put = (base, top, ring) => list.push([Math.round(base * 10), Math.round((top - base) * 10), 0, ...ring.flat().map((v) => Math.round(v * 10))]);
for (const b of map.buildings) {
  let ring = []; const world = [];
  for (let i = 0; i < b.p.length; i += 2) { world.push([b.p[i] / 10, -b.p[i + 1] / 10]); ring.push(toBlock(b.p[i] / 10, -b.p[i + 1] / 10)); }
  const [u, n] = ring[0];
  const near = Math.abs(u) < 440 && Math.abs(n) < 380;
  const view = u > 147 && u < 2300 && Math.abs(n) < (u - 60) * 0.65;
  if (!near && !view) continue;
  // modelled by hand in src/king-test: both sides of King from Charlotte to Prince William, the bandstand,
  // the pavilion and small buildings on the slip's plaza, Brunswick Square and 1 King Street
  if (b.z === 89.1 || within(ring, -134, 133, -60, -10) || within(ring, -134, 0, 10, 48) || within(ring, -220, -200, -8, 8) || within(ring, 156, 169, -40, -22) || within(ring, 170, 283, -14, 26)) continue;
  const size = Math.abs(ring.reduce((s, [x, y], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
  if (size < 45 || (!near && size < 90)) continue;
  const base = Math.min(...world.map(([x, z]) => ground.heightAt(x, z)));
  const t = ring.every(([p, q]) => p > area.u0 && p < area.u1 && Math.abs(q) < area.n) && (!b.m || size > 900) && tiers(ring);
  // set back behind the hand-built fronts around Market Slip
  if (within(ring, 225, 390, 24, 170)) ring = ring.map(([p, q]) => [p, Math.max(q, 45.5)]); if (within(ring, 146, 290, 40, 170)) ring = ring.map(([p, q]) => [p, Math.max(q, 75)]); if (within(ring, 145, 180, -106, -40)) ring = ring.map(([p, q]) => [p, Math.min(q, -69)]);
  if (t && t.mid > base + 2.5) { put(base, t.mid, ring); for (const [z, r] of t.towers) put(t.mid - 1, z, r); } else put(base, base + b.z + (b.m || 0), ring);
}
// ground west of the block on a 50 m grid (the harbour is at 0 or below)
const grid = { u0: -400, n0: -1600, step: 50, nu: 56, nn: 65, h: [] };
for (let j = 0; j < grid.nn; j++) for (let i = 0; i < grid.nu; i++) {
  const [x, z] = toBlock.back(grid.u0 + i * grid.step, grid.n0 + j * grid.step);
  grid.h.push(Math.round(ground.heightAt(x, z) * 10));
}
fs.writeFileSync(new URL('../../public/king/backdrop.json', import.meta.url), JSON.stringify({ buildings: list, grid }));
console.log(list.length, 'buildings');
