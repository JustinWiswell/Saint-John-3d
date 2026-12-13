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
