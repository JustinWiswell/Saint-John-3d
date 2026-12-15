import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprints } from './data-version.mjs';

test('fingerprints change only with the file contents', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dv-'));
  writeFileSync(join(dir, 'map.json'), '{"a":1}');
  writeFileSync(join(dir, 'parcels.json'), '{"b":2}');
  writeFileSync(join(dir, 'version.json'), '{}');
  const a = fingerprints(dir);
  assert.deepEqual(Object.keys(a), ['map.json', 'parcels.json']);
  writeFileSync(join(dir, 'map.json'), '{"a":2}');
  const b = fingerprints(dir);
  assert.notEqual(a['map.json'], b['map.json']);
  assert.equal(a['parcels.json'], b['parcels.json']);
});

test('generation timestamp alone does not invalidate known static payloads',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dv-date-'));
 for(const name of ['map.json','parcels.json','bulk.json','traffic.json','tides.json'])writeFileSync(join(dir,name),JSON.stringify({generated:'2026-12-14',data:[{generated:'source-date',p:[1,2]}]}));
 const a=fingerprints(dir);
 for(const name of Object.keys(a))writeFileSync(join(dir,name),JSON.stringify({generated:'2026-12-15',data:[{generated:'source-date',p:[1,2]}]}));
 const b=fingerprints(dir);
 for(const name of ['map.json','parcels.json','bulk.json','traffic.json'])assert.equal(a[name],b[name]);
 assert.notEqual(a['tides.json'],b['tides.json']);
 writeFileSync(join(dir,'map.json'),JSON.stringify({generated:'2026-12-15',data:[{generated:'source-date',p:[1,3]}]}));
 assert.notEqual(fingerprints(dir)['map.json'],b['map.json']);
 writeFileSync(join(dir,'map.json'),JSON.stringify({generated:'2026-12-15',data:[{generated:'changed-source-date',p:[1,2]}]}));
 assert.notEqual(fingerprints(dir)['map.json'],b['map.json']);
});
