// Writes a made-up sample map to public/data/map.json so the app can be tried
// without downloading OpenStreetMap data. NOT real Saint John streets.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processOverpass } from './osm-process.mjs';

export function sampleOverpass(bbox) {
  const els = [];
  let id = 1;
  const { south, west, north, east } = bbox;
  const lat = (f) => south + (north - south) * f;
  const lon = (f) => west + (east - west) * f;
  const g = (pts) => pts.map(([a, b]) => ({ lat: lat(a), lon: lon(b) }));
  const names = ['King St', 'Union St', 'Princess St', 'Duke St', 'Germain St', 'Charlotte St', 'Prince William St', 'Main St'];
  // street grid in the middle of the area
  for (let i = 0; i <= 12; i++) {
    const f = 0.3 + i * 0.03;
    els.push({ type: 'way', id: id++, tags: { highway: i % 4 === 0 ? 'primary' : 'residential', name: names[i % names.length] }, geometry: g([[f, 0.25], [f, 0.75]]) });
    els.push({ type: 'way', id: id++, tags: { highway: i % 6 === 0 ? 'secondary' : 'residential', name: `${i + 1} Ave` }, geometry: g([[0.3, 0.25 + i * 0.04], [0.66, 0.25 + i * 0.04]]) });
  }
  // a curvy highway
  const curve = [];
  for (let i = 0; i <= 40; i++) curve.push([0.2 + 0.6 * (i / 40), 0.1 + 0.8 * (i / 40) + 0.05 * Math.sin(i / 4)]);
  els.push({ type: 'way', id: id++, tags: { highway: 'trunk', name: 'Route 1', lanes: '4' }, geometry: g(curve) });
  // buildings in blocks
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      for (let k = 0; k < 3; k++) {
        const la = 0.3 + i * 0.03 + 0.004 + k * 0.008;
        const lo = 0.25 + j * 0.04 + 0.005 + rnd() * 0.02;
        const s = 0.003 + rnd() * 0.004;
        els.push({
          type: 'way', id: id++,
          tags: { building: rnd() > 0.85 ? 'apartments' : 'house', ...(rnd() > 0.9 ? { 'building:levels': String(3 + Math.floor(rnd() * 15)) } : {}) },
          geometry: g([[la, lo], [la, lo + s * 1.4], [la + s, lo + s * 1.4], [la + s, lo], [la, lo]]),
        });
      }
    }
  }
  // coastline: sea in the south-west, land to the left of travel direction
  const coast = [];
  for (let i = 0; i <= 30; i++) coast.push([0.35 - 0.4 * (i / 30) + 0.02 * Math.sin(i), -0.05 + 1.1 * (i / 30)]);
  // runs west (outside) to east (outside), sloping down; land (north) is on the left when heading east
  els.push({ type: 'way', id: id++, tags: { natural: 'coastline' }, geometry: g(coast.map(([a, b]) => [a + 0.1, b])) });
  // an island
  els.push({ type: 'way', id: id++, tags: { natural: 'coastline' }, geometry: g([[0.1, 0.3], [0.1, 0.34], [0.13, 0.34], [0.13, 0.3], [0.1, 0.3]]) });
  // a lake and a park
  els.push({ type: 'way', id: id++, tags: { natural: 'water' }, geometry: g([[0.8, 0.6], [0.8, 0.7], [0.88, 0.7], [0.88, 0.6], [0.8, 0.6]]) });
  els.push({ type: 'way', id: id++, tags: { leisure: 'park' }, geometry: g([[0.7, 0.3], [0.7, 0.4], [0.78, 0.4], [0.78, 0.3], [0.7, 0.3]]) });
  return { elements: els };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const config = JSON.parse(await readFile(join(root, 'map.config.json'), 'utf8'));
  const map = processOverpass(sampleOverpass(config.bbox), { ...config, name: 'Sample map (not real streets)' });
  const out = join(root, 'public/data/map.json');
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(map));
  console.log(`Wrote sample ${out}: ${map.roads.length} roads, ${map.buildings.length} buildings, ${map.water.length} water`);
}
