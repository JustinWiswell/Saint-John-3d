import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { shadowBatchEnd, joinShadowGeometry, shadowFullyFaded, MAX_SHADOW_VERTICES, MAX_SHADOW_INDICES } from '../src/shadow-batch.js';
import { Shadows, shadowMaterial } from '../src/shadows.js';

function piece(x = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x,0,0,x+1,0,0,x,0,1],3));
  g.setIndex([0,1,2]); g.computeBoundingSphere();
  return new THREE.Mesh(g, shadowMaterial());
}
test('merge preserves exact positions and triangle order, with shifted indices', () => {
  const a = piece(0), b = piece(10);
  const g = joinShadowGeometry([a,b], THREE);
  assert.deepEqual([...g.attributes.position.array], [...a.geometry.attributes.position.array,...b.geometry.attributes.position.array]);
  assert.deepEqual([...g.index.array], [0,1,2,3,4,5]);
  assert.ok(g.boundingSphere.containsPoint(new THREE.Vector3(11,0,0)));
  assert.equal(g.groups.length, 0);
});
test('compaction bounds both vertex and index budgets and always advances', () => {
  const mock = (v,i) => ({geometry:{attributes:{position:{count:v}},index:{count:i}}});
  assert.equal(shadowBatchEnd([mock(40000,3),mock(30000,3)],0),1);
  assert.equal(shadowBatchEnd([mock(3,MAX_SHADOW_INDICES),mock(3,3)],0),1);
  assert.equal(shadowBatchEnd([mock(MAX_SHADOW_VERTICES+1,3),mock(3,3)],0),1);
  assert.equal(shadowBatchEnd([mock(3,3),mock(3,3)],0),2);
});
test('fully faded test uses actual 3D bounds, not chunk centre', () => {
  const eye = new THREE.Vector3(0,0,0);
  assert.equal(shadowFullyFaded(new THREE.Sphere(new THREE.Vector3(2000,0,0),300),eye,1800),false);
  assert.equal(shadowFullyFaded(new THREE.Sphere(new THREE.Vector3(2100,0,0),200),eye,1800),true);
  assert.equal(shadowFullyFaded(new THREE.Sphere(new THREE.Vector3(0,2000,0),100),eye,1800),true);
  assert.equal(shadowFullyFaded(null,eye,1800),false);
  assert.equal(shadowFullyFaded(new THREE.Sphere(new THREE.Vector3(1800,0,0),0),eye,1800),false);
});
test('completed pieces are swapped atomically and old buffers disposed', () => {
  const scene = new THREE.Scene(), a = piece(), b = piece(10);
  scene.add(a,b);
  let disposed = 0;
  for (const m of [a,b]) m.geometry.addEventListener('dispose',()=>disposed++);
  const c = {shadowMeshes:[a,b],shadowSrc:[{}]};
  const s = new Shadows(scene,{});
  s.live.add(c); s.job = {c,compactAt:0};
  s.compactStep();
  assert.equal(c.shadowMeshes.length,1); assert.equal(scene.children.length,1);
  assert.equal(disposed,2); assert.equal(s.job,null);
  const merged = c.shadowMeshes[0];
  assert.equal(merged.material,a.material);
  assert.equal(merged.renderOrder,5);
  assert.equal(merged.material.stencilWrite,true);
  assert.equal(merged.material.stencilFunc,THREE.NotEqualStencilFunc);
  s.drop(c);
  assert.equal(scene.children.length,0); assert.equal(c.shadowMeshes,null);
});
test('incremental job can be evicted before compaction', () => {
  const scene = new THREE.Scene(), a = piece();
  scene.add(a);
  const c = {shadowMeshes:[a]};
  const s = new Shadows(scene,{});
  s.live.add(c); s.job = {c,i:40,compactAt:null};
  s.drop(c);
  assert.equal(s.job,null); assert.equal(s.live.size,0); assert.equal(scene.children.length,0);
});

test('toggle defaults to original and drops resident meshes on change',()=>{const scene=new THREE.Scene(),s=new Shadows(scene,{}),a=piece();scene.add(a);const c={shadowMeshes:[a]};s.live.add(c);assert.equal(s.optimized,false);s.setOptimized(true);assert.equal(s.optimized,true);assert.equal(scene.children.length,0);assert.equal(s.live.size,0);});
