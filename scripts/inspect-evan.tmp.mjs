// TEMPORARY: check the tax split on the real data.
import { readFileSync, existsSync } from 'node:fs';
import { readZip } from './transit.mjs';
import { parseTsv } from './bulk-sales.mjs';
import { provShare, taxSplitFromEvan } from './tax-split.mjs';
import { isVacant } from '../src/vacant.js';
const p = '.evan-cache/geonb_evan_tsv.zip';
if (!existsSync(p)) { console.log('no zip'); process.exit(0); }
const files = readZip(readFileSync(p));
const out = taxSplitFromEvan(files, parseTsv, isVacant);
console.log('TAXSTATS', JSON.stringify(out.stats));
const desc = new Map();
for (const r of parseTsv(files['Tombstone.tsv'])) if (r[2] === '450') desc.set(r[0], r);
const acc = new Map();
for (const r of parseTsv(files['Assessment.tsv'])) {
  if (!desc.has(r[0]) || (r[1] !== '2026' && r[1] !== '2025')) continue;
  if (!acc.has(r[0])) acc.set(r[0], {});
  const a = acc.get(r[0]);
  if (r[1] === '2026') { a.v26 = +r[2]; a.l26 = +r[3]; } else { a.v25 = +r[2]; a.l25 = +r[3]; }
}
let n = 0; const buckets = {};
for (const [pan, a] of acc) {
  if (!(a.l26 > 0) || out.pans[pan] != null) continue;
  const k = a.l25 > 0 ? (a.l26 / a.l25).toFixed(4) : 'none';
  buckets[k] = (buckets[k] || 0) + 1;
  if (n++ < 40) console.log('UNK', pan, desc.get(pan)[1], '|', desc.get(pan)[3], a.v26, a.l26, a.v25, a.l25, 'k', k, 'r', ((a.l26 / a.v26) * 100).toFixed(4));
}
console.log('UNKK', JSON.stringify(Object.entries(buckets).sort((x, y) => y[1] - x[1]).slice(0, 30)));
const sh = {};
for (const s of Object.values(out.pans)) { const b = (Math.round(s * 50) / 50).toFixed(2); sh[b] = (sh[b] || 0) + 1; }
console.log('SHARES', JSON.stringify(sh));
