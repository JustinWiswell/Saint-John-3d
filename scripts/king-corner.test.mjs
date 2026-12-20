import test from 'node:test';
import assert from 'node:assert/strict';
import {Group} from 'three';
import {attachFinishes} from '../src/king-finishes.js';
import {kingFront} from '../src/king-corner.js';
import {nearbySite,backdrop} from '../src/market-blocks.js';

function batch(){
  return {nv:0,vertices:[],triangles:0,
    vert(...p){assert.ok(p.flat().every(Number.isFinite));this.vertices.push(p);return this.nv++;},
    tri(...indices){assert.ok(indices.every(i=>i>=0 && i<this.nv));this.triangles++;}};
}

test('Saint Patrick pedway stays above the road and uses only the matching lifted footprint',()=>{
  const outer=[[-290.8,-338.5],[-289.2,-340.4],[-273.5,-359],[-270.6,-356.4],[-286,-337.7],[-287.5,-335.9]];
  const pre={outer,holes:[],lift:4.5,bottom:12.7,top:16.2};
  const b=batch(),site=nearbySite(pre);
  assert.ok(site?.build);
  assert.equal(backdrop(b,pre,site,1).eave,pre.top);
  assert.ok(b.vertices.every(([,y])=>y>=pre.bottom-1e-6 && y<=pre.top+1e-6));
  const group=new Group();
  attachFinishes(group,b.finishes);
  const [glass]=group.children;
  assert.equal(group.children.length,1);
  assert.equal(glass.geometry.index.count,2*24*6);
  assert.ok(glass.material.transparent && glass.material.opacity>0 && glass.material.opacity<.5);
  assert.equal(glass.material.depthWrite,false);
  glass.geometry.computeBoundingBox();
  assert.ok(glass.geometry.boundingBox.min.y>pre.bottom && glass.geometry.boundingBox.max.y<pre.top);
  assert.ok(b.triangles>500 && b.triangles<3000);
  assert.equal(nearbySite({...pre,lift:0}),undefined);
  assert.equal(nearbySite({...pre,outer:outer.map(([x,z])=>[x+1,z])}),undefined);
});

test('stone frontage substitutes only the matching curved street edge and preserves its source',()=>{
  const outer=[[-278,-363.1],[-267.3,-354.3],[-267.6,-352.5],[-263,-349.2],[-258.3,-347.1],
    [-258.5,-346],[-253.6,-345],[-253.6,-346],[-247.9,-345.8],[-242.7,-347],[-242.7,-347.7],
    [-232.7,-349.8],[-236.6,-366.1],[-272.7,-369.3]];
  const original=structuredClone(outer),b=batch();
  const body=kingFront(b,outer,7.8,24.8);
  assert.deepEqual(outer,original);
  assert.deepEqual(body,[outer[0],...outer.slice(11)]);
  assert.ok(b.vertices.every(([,y])=>y<=24.801));
  const group=new Group();
  attachFinishes(group,b.finishes);
  const [wash]=group.children;
  assert.equal(wash.geometry.index.count,15*6);
  assert.equal(wash.material.depthWrite,false);
  const uv=wash.geometry.getAttribute('uv');
  assert.ok(uv.array.every(v=>v>=0 && v<=1));
  assert.equal(uv.getX(0),0);
  assert.equal(uv.getX(uv.count-2),1);
  assert.ok(b.triangles>1000 && b.triangles<10000);
  const shifted=outer.slice(6).concat(outer.slice(0,6));
  assert.deepEqual(kingFront(batch(),shifted,7.8,24.8),body);
  original[2][0]+=.4;
  const empty=batch();
  assert.equal(kingFront(empty,original,7.8,24.8),original);
  assert.equal(empty.nv,0);
});
