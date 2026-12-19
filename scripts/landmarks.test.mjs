import test from 'node:test';
import assert from 'node:assert/strict';
import {nearbySite} from '../src/market-blocks.js';
import {shore,rockGarden,slipEdge} from '../src/market-shore.js';
import {landmarkFor,market,bandstand} from '../src/landmarks.js';
import {stage,plazaDetails,gardenDetails,planting} from '../src/waterfront.js';
import {onPlaza,plazaUV,plazaXZ,gatheringSpaceOverrides} from '../src/market-plaza.js';
import {T,windowTile,LAMP_TILE} from '../src/building-kit.js';

// Local metre fixtures from the public Saint John map, clockwise in x,z.
const waterfront=[[-397.1,-293.4],[-360.8,-302.5],[-364.4,-316.5],[-351.4,-319.7],[-347.4,-305.8],[-329.6,-310.4],
  [-328.7,-308.9],[-326.1,-309.6],[-326.1,-311.4],[-307.2,-316],[-305.8,-310.2],[-284.9,-315.7],
  [-286.4,-321.2],[-283.9,-322],[-283.7,-324.6],[-279.8,-325.5],[-278.6,-331],[-294.4,-344.1],
  [-294.2,-345.2],[-332.2,-376.8],[-334.4,-376.3],[-351.4,-390.5],[-390.4,-380.4],[-392.6,-389],
  [-398.3,-387.3],[-399.1,-390.1],[-401.7,-389.5],[-405.5,-404.4],[-414.2,-402.2],[-420.3,-426.3],
  [-417.2,-427.3],[-418.1,-430.5],[-421.2,-429.7],[-421.8,-430.2],[-435.7,-426.1],[-435.7,-425.9],
  [-450.6,-421.5],[-450.4,-420.9],[-457.5,-419],[-457.4,-418.4],[-461.8,-417.4],[-459.8,-407.6],
  [-455,-408.7],[-448.5,-383.6],[-449.3,-382.5],[-448.4,-375],[-446.1,-375.3],[-430.5,-313.1],
  [-422,-308.3],[-421.2,-304.4],[-409.4,-297.1],[-405.4,-298.4]];
const square=[[156.6,-405],[152.9,-405.6],[149.9,-403.3],[149.3,-399.6],[151.6,-396.5],[155.3,-396],
  [158.3,-398.2],[158.9,-402]];
function prepare(outer) {
  const x=outer.map(p=>p[0]),z=outer.map(p=>p[1]);
  return {outer,holes:[],minX:Math.min(...x),maxX:Math.max(...x),minZ:Math.min(...z),maxZ:Math.max(...z),
    cx:154.1,cz:-400.8,base:4,bottom:4,top:outer.length===8?14.3:24.8};
}

function render(pre,draw) {
  const vertices=[],triangles=[];
  const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(...t){triangles.push(t);}};
  const original=structuredClone(pre);
  const kit=draw(b,pre,{heightAt:()=>4});
  assert.deepEqual(pre,original);
  assert.ok(vertices.every(v=>v.flat().every(Number.isFinite)&&v[1]<=pre.top+.001));
  assert.ok(triangles.length>100 && triangles.length<5000);
  assert.ok(triangles.flat().every(i=>i>=0 && i<vertices.length));
  return {kit,vertices};
}

test('landmarks require matching sites and fall back on a modified waterfront outline',()=>{
  assert.equal(landmarkFor(prepare(square)),'bandstand');
  assert.equal(landmarkFor(prepare(waterfront)),'market');
  const changed=structuredClone(waterfront);
  changed[4][0]+=1;
  assert.equal(landmarkFor(prepare(changed)),null);
  assert.equal(landmarkFor(prepare(square.map(([x,z])=>[x+25,z]))),null);
});
test('bandstand keeps the open gallery and measured roof peak',()=>{
  const {kit,vertices}=render(prepare(square),bandstand);
  assert.ok(kit.eave<14);
  assert.equal(Math.max(...vertices.map(p=>p[1])),14.3);
});
test('Market Square has separate shadow elevations and supports rotated ring starts',()=>{
  const shifted=waterfront.slice(17).concat(waterfront.slice(0,17));
  assert.equal(landmarkFor(prepare(shifted)),'market');
  const a=render(prepare(waterfront),market);
  assert.deepEqual(a,render(prepare(shifted),market));
  assert.deepEqual(a.kit.shadows.map(s=>s.top),[20.8,24.8]);
});
const legacy=[
  [-3248,2954,-3233,2894,-3148,2914,-3163,2974],
  [-3068,2774,-3056,2725,-3005,2737,-3018,2787],
  [-2745,2992,-2724,2970,-2687,3007,-2708,3028],
  [-2654,3065,-2648,3033,-2599,3043,-2605,3075],
].map(p=>({p:Int32Array.from(p)}));

test('waterfront stage follows its footprint and paved area stays local',()=>{
  const site=prepare(gatheringSpaceOverrides(legacy).get(legacy[0]));
  site.site=site.outer; site.top=site.base+7.5;
  assert.equal(landmarkFor(site),'stage');
  const {kit}=render(site,stage);
  assert.ok(kit.eave<site.top);
  assert.ok(site.outer.every(q=>onPlaza(...q)));
  assert.equal(onPlaza(-390,-390),false);
  assert.equal(onPlaza(154,-401),false);
});
test('only landmark trim opts into the spare tile and the city light switch',()=>{
  assert.equal(LAMP_TILE,255);
  for(const tile of Object.values(T)) for(let i=0;i<256;i++)
    assert.ok(windowTile(tile,i)<LAMP_TILE);
  const lit=render(prepare(square),bandstand).vertices.filter(v=>v[6]===LAMP_TILE);
  assert.equal(lit.length,16*8);
});
test('waterfront leaves a refreshed survey and surrounding features alone',()=>{
  const original=structuredClone(legacy);
  const extra={p:[0,0,1,0,1,1,0,1]};
  const sites=gatheringSpaceOverrides([extra,...legacy]);
  assert.deepEqual(legacy,original);
  assert.equal(sites.size,4);
  assert.ok(!sites.has(extra));
  for(const item of legacy.slice(1)) assert.equal(sites.get(item),null);
  assert.equal(gatheringSpaceOverrides(legacy.slice(1)).size,0);
  original[2].p[0]+=1;
  assert.equal(gatheringSpaceOverrides(original).size,0);
  for(const [x,z] of sites.get(legacy[0])){
    const [u,v]=plazaUV(x,z);
    assert.ok(v>=33.99 && v<=43.01);
    const [a,c]=plazaXZ(u,v);
    assert.ok(Math.hypot(a-x,c-z)<1e-6);
  }
});
test('near terrace detail stays deterministic, finite and under 8000 triangles',()=>{
  function draw(){
    const vertices=[],indices=[];
    const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(...idx){indices.push(...idx);}};
    plazaDetails(b,{heightAt:(x,z)=>5+.017*x-.01*z});
    assert.ok(vertices.flat(2).every(Number.isFinite));
    assert.ok(indices.every(i=>i>=0 && i<vertices.length));
    assert.ok(indices.length/3<8000 && indices.length>1000);
    return {vertices,indices};
  }
  assert.deepEqual(draw(),draw());
});

test('waterfront steps stay level across the slope and descend toward the inlet',()=>{
  const vertices=[];
  const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(){}};
  shore(b,{heightAt:(x,z)=>5+.08*(x+350)+.03*(z+280)});
  let previous=Infinity;
  for(let i=0;i<32;i++){
    const tread=vertices.slice(16*i,16*i+4);
    const y=tread[0][1];
    assert.ok(tread.every(v=>v[1]===y));
    if(i) assert.ok(Math.abs(previous-y-.171)<1e-6);
    assert.ok(plazaUV(tread[1][0],tread[1][2])[0]<plazaUV(tread[0][0],tread[0][2])[0]);
    previous=y;
  }
});

test('the quay excludes rocks and the combined close-up geometry stays below 18,500 triangles',()=>{
  const ground={heightAt:()=>5};
  const b={nv:0,nt:0,vert(...p){
    assert.ok(p.flat().every(Number.isFinite));
    return this.nv++;
  },tri(...indices){
    assert.ok(indices.every(i=>i>=0&&i<this.nv));
    this.nt++;
  }};
  rockGarden(b,{...ground,levelAt:()=>5});
  assert.equal(b.nv,0);
  rockGarden(b,ground);
  assert.ok(b.nt>1000);
  plazaDetails(b,ground);
  gardenDetails(b,ground);
  planting(b,ground);
  assert.ok(b.nt<18500);
  assert.ok(b.nv<65536);
});

test('the north block uses the banded facade only with its mapped bounds and corner count',()=>{
  const lot={minX:-383.7,maxX:-258.3,minZ:-528.4,maxZ:-471.3,outer:Array(39),holes:[]};
  assert.equal(nearbySite(lot)?.bands,true);
  assert.equal(nearbySite({...lot,minX:-386}),undefined);
  assert.equal(nearbySite({...lot,outer:Array(40)}),undefined);
});

test('only the inlet-facing deck edges receive Market Slip detailing',()=>{
  const run=[plazaXZ(-49,14),plazaXZ(-33,16)];
  assert.ok(slipEdge('Market Square east',...run));
  assert.ok(slipEdge('Pugsley wharf',plazaXZ(-31,51),plazaXZ(-28,41)));
  assert.ok(!slipEdge('Water Street wharf',...run));
  assert.ok(!slipEdge('Pugsley wharf',plazaXZ(-21,40),plazaXZ(65,69)));
  assert.ok(!slipEdge('Market Square east',plazaXZ(-57,-20),plazaXZ(-28,-19)));
});

test('landscape atlas cells stay separate and regenerate consistently on reload',()=>{
  function draw(fn){
    const points=[];
    const b={nv:0,tri(){},vert(x,y,z,col,u,v){
      assert.ok(u>0&&u<1&&v>0&&v<1);
      assert.equal(u>.5&&v<.5,fn===rockGarden);
      points.push([x,y,z,col,u,v]);
      return this.nv++;
    }};
    fn(b,{heightAt:()=>5});
    return points;
  }
  for(const fn of [rockGarden,planting]) assert.deepEqual(draw(fn),draw(fn));
});
