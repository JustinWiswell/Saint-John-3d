// Writes <dir>/version.json: a short fingerprint of every data file, so the app can keep the data
// on the phone between visits and download only files that changed (src/prefetch.js).
// Usage: node scripts/data-version.mjs dist/data   (after pack-data.mjs, as the deploy does)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Only these top-level fields are build timestamps, not source observation dates.
const GENERATED = new Set(['map.json','parcels.json','bulk.json','traffic.json']);
export function contentVersion(name, bytes) {
  let body=bytes;
  if(GENERATED.has(name)){
    const data=JSON.parse(bytes.toString('utf8'));
    if(Object.hasOwn(data,'generated')){delete data.generated;body=JSON.stringify(data);}
  }
  if(name==='parcels-records.json'){
    const data=JSON.parse(bytes.toString('utf8'));
    if(data.meta&&Object.hasOwn(data.meta,'generated')){delete data.meta.generated;body=JSON.stringify(data);}
  }
  return createHash('sha256').update(body).digest('hex').slice(0,16);
}
export function generationDates(dir) {
  const dates={};
  for(const name of GENERATED){
    if(!readdirSync(dir).includes(name))continue;
    const data=JSON.parse(readFileSync(join(dir,name),'utf8'));
    if(typeof data.generated==='string')dates[name]=data.generated;
  }
  return dates;
}
export function fingerprints(dir) {
  const files = {};
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name === 'version.json') continue;
    files[name] = contentVersion(name,readFileSync(join(dir,name)));
  }
  return files;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'dist/data';
  const files = fingerprints(dir);
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ files, generated:generationDates(dir) }));
  console.log(`version.json: ${Object.keys(files).length} files`);
}
