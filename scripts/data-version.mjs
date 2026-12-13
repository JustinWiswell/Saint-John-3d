// Writes <dir>/version.json: a short fingerprint of every data file, so the app can keep the data
// on the phone between visits and download only files that changed (src/prefetch.js).
// Usage: node scripts/data-version.mjs dist/data   (after pack-data.mjs, as the deploy does)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function fingerprints(dir) {
  const files = {};
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name === 'version.json') continue;
    files[name] = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex').slice(0, 16);
  }
  return files;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'dist/data';
  const files = fingerprints(dir);
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ files }));
  console.log(`version.json: ${Object.keys(files).length} files`);
}
