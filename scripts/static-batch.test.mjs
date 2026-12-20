import test from 'node:test';
import assert from 'node:assert/strict';
import { staticBatchKey, staticBatchVisible, staticBatchFor } from '../src/static-batch.js';

test('four aligned 500 m cells share one 1 km layer bucket', () => {
  for (const x of [250,750]) for (const z of [250,750]) {
    assert.equal(staticBatchKey(x,z,'road'),'0,0:road');
  }
  assert.equal(staticBatchKey(1000,0,'road'),'1,0:road');
});
test('negative world coordinates use floor and align with old chunks', () => {
  assert.equal(staticBatchKey(-1,-500,'park'),'-1,-1:park');
  assert.equal(staticBatchKey(-1000,-1000,'park'),'-1,-1:park');
  assert.equal(staticBatchKey(-1001,-1000,'park'),'-2,-1:park');
});
test('material layers stay distinct, global and dynamic/special layers excluded', () => {
  const layers = ['road','major','path','marking','water','land','park','pitch','wood','scrub'];
  assert.equal(new Set(layers.map(l=>staticBatchKey(0,0,l))).size,layers.length);
  for (const layer of ['tide','bridge','deckmark','barrier','buildings','terrain','ground']) assert.equal(staticBatchKey(0,0,layer),null);
  assert.equal(staticBatchKey(0,0,'water',true),null);
});
test('conservative visibility retains any formerly visible source cell', () => {
  const cells = new Set([{cx:250,cz:250},{cx:750,cz:750}]);
  assert.equal(staticBatchVisible(cells,250,250,1),true);
  assert.equal(staticBatchVisible(cells,750,750,1),true);
  assert.equal(staticBatchVisible(cells,500,500,300),false);
  assert.equal(staticBatchVisible(cells,500,500,354),true);
  assert.equal(staticBatchVisible(new Set(),0,0,1000),false);
});
test('batch registry reuses a single builder container and deduplicates source cells', () => {
  const batches = new Map(), a = {cx:250,cz:250}, b = {cx:750,cz:250};
  const key = staticBatchKey(a.cx,a.cz,'road');
  const first = staticBatchFor(batches,key,a,'road');
  assert.equal(staticBatchFor(batches,key,b,'road'),first);
  assert.equal(staticBatchFor(batches,key,a,'road'),first);
  assert.equal(first.cells.size,2);
  assert.equal(batches.size,1);
  assert.deepEqual(first.meshes,[]);
});
