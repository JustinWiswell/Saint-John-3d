// TEMPORARY: print what the GeoNB bulk assessment zip holds (headers, sample Saint John rows, distinct values).
import { readFileSync, existsSync } from 'node:fs';
import { readZip } from './transit.mjs';
const p = '.evan-cache/geonb_evan_tsv.zip';
if (!existsSync(p)) { console.log('no zip'); process.exit(0); }
const files = readZip(readFileSync(p));
for (const [name, buf] of Object.entries(files)) {
  const lines = Buffer.from(buf).toString('latin1').split(/\r?\n/);
  console.log(`=== ${name}: ${lines.length} lines`);
  console.log('HEADER', lines[0]);
  const sj = lines.filter((l) => /\t450\t|^450\t/.test(l)).slice(0, 6);
  for (const l of lines.slice(1, 4)) console.log('ROW', l);
  for (const l of sj) console.log('SJ', l);
  const hdr = lines[0].split('\t');
  for (let c = 0; c < hdr.length; c++) {
    const vals = new Map();
    for (const l of lines.slice(1, 200000)) { const v = l.split('\t')[c]; vals.set(v, (vals.get(v) || 0) + 1); if (vals.size > 40) break; }
    if (vals.size <= 40) console.log('DISTINCT', name, hdr[c], JSON.stringify([...vals].slice(0, 40)));
  }
}
