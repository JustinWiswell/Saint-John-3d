// Packs the published map files in place (see src/packed.js): node scripts/pack-data.mjs dist/data
// Runs in the deploy workflow after `vite build`, so public/data and every other script keep the
// plain format.
import { readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { pack } from '../src/packed.js';

const dir = process.argv[2] || 'dist/data';
const FILES = {
  'map.json': ['buildings', 'green', 'roads', 'water', 'land'],
  'parcels.json': ['parcels'],
};
for (const [name, sections] of Object.entries(FILES)) {
  const file = join(dir, name);
  try { await access(file); } catch { console.log(`pack-data: no ${name}, skipped`); continue; }
  const text = await readFile(file, 'utf8');
  const data = JSON.parse(text);
  if (data.packed) { console.log(`pack-data: ${name} already packed`); continue; }
  pack(data, sections);
  const out = JSON.stringify(data);
  await writeFile(file, out);
  console.log(`pack-data: ${name} ${(text.length / 1e6).toFixed(2)} -> ${(out.length / 1e6).toFixed(2)} MB (${(data.packed || []).join(', ') || 'nothing packed'})`);
}
