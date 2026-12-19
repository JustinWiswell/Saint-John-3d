import test from 'node:test';
import assert from 'node:assert/strict';
import {villageBuildings,villageStack,villageDetails,villageHeight} from '../src/container-village.js';

const old=[
  {p:[-1959,-532,-1871,-899,-1629,-842,-1717,-474]},
  {p:[-1772,-889,-1868,-913,-1821,-1099,-1726,-1075]},
  {p:[-1546,-878,-1601,-892,-1861,-956,-1865,-937,-1894,-943,-1938,-762,-1992,-533,-2006,-476,-2030,-408,-2049,-340,-2076,-229,-2127,-24,-2158,97,-2189,213,-2214,312,-1897,391,-1859,203,-1840,105,-1833,106,-1817,19,-1771,-197,-1735,-190,-1726,-213,-1708,-210,-1693,-298,-1683,-366,-1669,-438]},
];
test('the village replaces only the three known wharf records without changing source data',()=>{
  const other={p:[0,0,0,22,22,22,22,0]};
  const input=[old[2],other,...old.slice(0,2)],original=structuredClone(input);
  const out=villageBuildings(input);
  assert.deepEqual(input,original);
  assert.equal(out[1],other);
  for(const rollback of [old.slice(1),[...old,structuredClone(old[0])],out])
    assert.equal(villageBuildings(rollback),rollback);
  original[0].p[3]++;
  assert.equal(villageBuildings(original),original);
});

test('open gates, concert lawn and alley stay free of building collisions',()=>{
  const stacks=villageBuildings(old).map(o=>o.village);
  const blocked=(u,v)=>stacks.some(({x,z,w,d})=>u>=x&&u<=x+w&&v>=z&&v<=z+d);
  assert.ok(stacks.length>20&&blocked(13,49)&&blocked(12,20));
  for(let z=89;z<127;z++) assert.ok(!blocked(6.7,z));
  for(const [u,v] of [[16,1],[16,128],[13,39],[13,31],[28,76],[5,61]]) assert.ok(!blocked(u,v));
  for(const [i,a] of stacks.entries()) {
    assert.ok(a.x>=0&&a.x+a.w<35&&a.z>=0&&a.z+a.d<132);
    for(const b of stacks.slice(i+1)) assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.z+a.d<=b.z||b.z+b.d<=a.z);
  }
});

test('site stays in the existing two batches with finite geometry and bounded detail',()=>{
  const b={nv:0,nt:0,vert(...p){assert.ok(p.flat().every(Number.isFinite));return this.nv++;},
    tri(...ids){assert.ok(ids.every(i=>i>=0&&i<this.nv));this.nt++;}};
  for(const item of villageBuildings(old)){
    const {eave}=villageStack(b,item.village);
    assert.equal(eave,villageHeight(item).top);
  }
  assert.ok(b.nt<5000);
  b.nv=0;b.nt=0;
  villageDetails(b,{heightAt:()=>5});
  assert.ok(b.nt<8000);
});
