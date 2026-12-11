// TEMPORARY: calibrate tax classes from the GeoNB bulk assessment zip (Saint John, TA 450).
import { readFileSync, existsSync } from 'node:fs';
import { readZip } from './transit.mjs';
const p = '.evan-cache/geonb_evan_tsv.zip';
if (!existsSync(p)) { console.log('no zip'); process.exit(0); }
const files = readZip(readFileSync(p));
const rows = (n) => Buffer.from(files[n]).toString('latin1').split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split('\t'));
const sj = new Set(rows('Tombstone.tsv').filter((r) => r[2] === '450').map((r) => r[0]));
const lastSale = new Map();
for (const r of rows('Sales.tsv')) if (sj.has(r[0]) && (!lastSale.has(r[0]) || r[1] > lastSale.get(r[0]))) lastSale.set(r[0], r[1]);
const by = new Map();
for (const r of rows('Assessment.tsv')) {
  if (!sj.has(r[0])) continue;
  if (!by.has(r[0])) by.set(r[0], {});
  by.get(r[0])[r[1]] = [Number(r[2]), Number(r[3])];
}
console.log('SJ accounts', sj.size, 'with history', by.size);
const hist = (name, vals, step, min = 8) => {
  const h = new Map();
  for (const v of vals) { if (!Number.isFinite(v)) continue; const k = (Math.round(v / step) * step).toFixed(5); h.set(k, (h.get(k) || 0) + 1); }
  console.log('HIST', name, [...h].filter((e) => e[1] >= min).sort((a, b) => a[0] - b[0]).map((e) => e.join(':')).join(' '));
};
for (const y of ['2022', '2023', '2024', '2025', '2026']) hist('r' + y, [...by.values()].filter((a) => a[y] && a[y][0] > 0).map((a) => (a[y][1] / a[y][0]) * 100), 0.0005, 40);
const k = [];
const kNoSale = [];
for (const [pan, a] of by) {
  if (!a['2026'] || !a['2025'] || !(a['2025'][1] > 0)) continue;
  const v = a['2026'][1] / a['2025'][1];
  k.push(v);
  if (!(lastSale.get(pan) >= '2025-01-01')) kNoSale.push(v);
}
hist('k all', k, 0.0002, 20);
hist('k nosale', kNoSale, 0.0002, 20);
// joint: 2026 ratio band vs k
const bands = [[0, 1.5], [1.5, 1.56], [1.56, 2.16], [2.16, 2.17], [2.17, 2.58], [2.58, 2.6], [2.6, 4.47], [4.47, 4.5], [4.5, 99]];
for (const [lo, hi] of bands) {
  const ks = [];
  for (const [pan, a] of by) {
    if (!a['2026'] || !a['2025'] || !(a['2025'][1] > 0) || !(a['2026'][0] > 0)) continue;
    if (lastSale.get(pan) >= '2025-01-01') continue;
    const r = (a['2026'][1] / a['2026'][0]) * 100;
    if (r >= lo && r < hi) ks.push(a['2026'][1] / a['2025'][1]);
  }
  hist(`k r${lo}-${hi} n=${ks.length}`, ks, 0.0002, 5);
}
