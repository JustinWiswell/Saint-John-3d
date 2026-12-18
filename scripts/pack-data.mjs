// Packs the published map files in place (see src/packed.js): node scripts/pack-data.mjs dist/data
// Runs in the deploy workflow after `vite build`, so public/data and every other script keep the
// plain format.
import { readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { pack, unpack } from '../src/packed.js';
import { encodeDataset } from '../src/packed-v2.js';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import assert from 'node:assert/strict';

const dir = process.argv[2] || 'dist/data';
const FILES = {
  'map.json': ['buildings', 'green', 'roads', 'water', 'land'],
  'parcels.json': ['parcels'],
};
const report={version:1,files:{},notes:'Compressed sizes estimated locally; actual HTTP encoding may differ. Existing packed JSON is baseline. Choose only candidates smaller in both gzip and Brotli; otherwise retain baseline.'};
const sizes=s=>({jsonBytes:Buffer.byteLength(s),gzipBytes:gzipSync(s,{level:6}).length,brotliBytes:brotliCompressSync(s,{params:{[constants.BROTLI_PARAM_QUALITY]:5}}).length});
for (const [name, sections] of Object.entries(FILES)) {
  const file = join(dir, name);
  try { await access(file); } catch { console.log(`pack-data: no ${name}, skipped`); continue; }
  const text = await readFile(file, 'utf8');
  const data = JSON.parse(text);
  if (data.packed) { console.log(`pack-data: ${name} already packed`); continue; }
  pack(data, sections);
  const baseline=JSON.stringify(data);
  const original=JSON.parse(text);
  const trials={baseline:sizes(baseline)};
  let out=baseline,selected='baseline';
  for(const mode of ['rows','columns','varint']){
    const candidate=JSON.stringify(encodeDataset(data,sections,mode));
    assert.deepEqual(unpack(JSON.parse(candidate)),original,`lossless round trip: ${name} ${mode}`);
    const stats=trials[mode]=sizes(candidate);
    if(stats.gzipBytes<trials.baseline.gzipBytes&&stats.brotliBytes<trials.baseline.brotliBytes&&stats.gzipBytes+stats.brotliBytes<trials[selected].gzipBytes+trials[selected].brotliBytes){out=candidate;selected=mode;}
  }
  assert.deepEqual(unpack(JSON.parse(out)),original);
  report.files[name]={selected,candidates:trials,exactRoundTrip:true};
  console.log('compression comparison '+name+': '+JSON.stringify(report.files[name]));
  await writeFile(file, out);
  console.log(`pack-data: ${name} ${(text.length / 1e6).toFixed(2)} -> ${(out.length / 1e6).toFixed(2)} MB (${(data.packed || []).join(', ') || 'nothing packed'})`);
}

await writeFile(join(dir,'compression-report.json'),JSON.stringify(report,null,2));
