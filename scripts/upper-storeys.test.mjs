import test from 'node:test';
import assert from 'node:assert/strict';
import {sections,upperStoreys,parapet} from '../src/upper-storeys.js';
import {streetIndex} from '../src/street-fit.js';
import {T} from '../src/building-kit.js';

test('continuous street elevations use whole bays and stable material changes',()=>{
  const plan={family:'stone',seed:64};
  const list=sections(plan,19);
  assert.deepEqual(list,sections(plan,19));
  assert.ok(new Set(list.map(s=>s.colour)).size>=3);
  assert.equal(list[0].left,0);
  assert.equal(list.at(-1).right,19);
  for(const [i,s] of list.entries()) {
    assert.ok(Number.isInteger(s.right) && s.right>s.left);
    if(i) assert.equal(s.left,list[i-1].right);
    assert.ok(Number.isInteger(T[s.tile]));
  }
  assert.equal(sections({...plan,family:'tower'},19).length,1);
});

test('canted bays require clearance for the full span and stay inside the vertical envelope',()=>{
  const plan={family:'stone',seed:64};
  const walk=streetIndex();
  function mesh(check) {
    const vertices=[];
    const b={nv:0,vert(...args){vertices.push(args);return this.nv++;},tri(...ids){assert.ok(ids.every(i=>i>=0&&i<this.nv));}};
    upperStoreys(b,T,c=>c,sections(plan,4),[0,0],[16,0],0,4,{split:4.5,floors:5},22,check);
    assert.ok(vertices.every(([x,y,z])=>x>=0 && x<=16 && y>=4.4 && y<=22 && Number.isFinite(z)));
    return Math.max(...vertices.map(v=>v[2]));
  }
  assert.equal(mesh(walk.clearance),0.68);
  walk.add([8.5,1.45],[8.7,1.45],1);
  assert.ok(mesh(walk.clearance)<0.3);
  assert.ok(mesh(undefined)<0.3);
});

test('parapet profiles vary without raising the roof or extending past the cornice',()=>{
  const vertices=[];
  const b={nv:0,vert(...v){vertices.push(v);return this.nv++;},tri(...ids){
    assert.ok(ids.every(i=>i>=0 && i<this.nv));
  }};
  parapet(b,T,[0,0.5],[76,0.5],[0,0],[76,0],21,22,0,0,1);
  assert.ok(vertices.length>0);
  assert.ok(vertices.every(([x,y,z])=>x>=0 && x<=76 && y>=21 && y<=22 && z>=0 && z<=0.5));
  assert.ok(new Set(vertices.map(v=>v[1])).size>=4);
});
