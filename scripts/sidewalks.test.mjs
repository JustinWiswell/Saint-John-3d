import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {walkWidth, pavement, fitMargins, kingFoot, wallAlong} from '../src/sidewalks.js';
import {streetIndex} from '../src/street-fit.js';

const data=JSON.parse(readFileSync(new URL('../src/sidewalk-data.json',import.meta.url)));
test('municipal centrelines retain surface, widths and local coordinates',()=>{
  assert.ok(data.rows.length>4000);
  for (const [id,material,width,,p] of data.rows) {
    assert.ok(id && material && (width==null || width>0));
    assert.ok(p.length>=4 && p.length%2===0 && p.every(Number.isInteger));
  }
  assert.equal(walkWidth(1.5,true,'tertiary'),1.5);
  assert.ok(walkWidth(null,true,'tertiary')>walkWidth(null,false));
});
test('off-core paths drape without a road lookup and dropped segments sit lower',()=>{
  const {origin}=data;
  const vertices=[];
  const mesh={nv:0,vert(...args){vertices.push(args);return this.nv++;}};
  const world={data:{origin},builder:()=>mesh};
  const ribbon=(b,pts,w,put)=>pts.forEach(([x,z],i)=>{put(b,x,z-w,i);put(b,x,z+w,i);});
  const rows=[[1,'Brick',3,null,[0,0,50,0]],[2,'Asphalt',3,'Dropped',[0,0,50,0]]];
  const draw=o=>pavement(world,{origin:o,rows},{ready:true,heightAt:x=>x,shadeAt:()=>1},p=>p,ribbon,()=>[90,90,90],()=>false);
  draw({...origin,lat:0});
  assert.equal(vertices.length,0);
  draw(origin);
  assert.equal(vertices.length,8);
  assert.equal(vertices[0][2],-1.5);
  assert.equal(vertices[2][1]-vertices[0][1],5);
  assert.ok(vertices[4][1]<vertices[0][1]);
  assert.equal(vertices[0][6],2);
  assert.equal(vertices[4][6],0);
});

test('King Street requires both sidewalks, bridges short gaps and ignores crossings',()=>{
  const road=[[0,0],[5,0],[10,0],[40,0]];
  const edges=[[[0,10],[4,10],2],[[6,12],[10,12],2],[[5,-20],[5,20],2]];
  assert.equal(fitMargins(road,edges,4),null);
  edges.push([[10,-9],[0,-9],3]);
  const widths=fitMargins(road,edges,4);
  assert.deepEqual(widths.map(pair=>pair.map(w=>Math.round(w*100))),
    [[912,762],[1012,762],[1112,762],[400,400]]);
  assert.deepEqual(road[2],[10,0]);
});

test('streetlights use the fitted curb on their own side only within the profiled street', async()=>{
  const {curbDistance}=await import('../src/sidewalks.js');
  const profile={pts:[[0,0],[1.6,0],[3.2,0]],widths:[[10,11],[11,12],[12,13]]};
  assert.equal(curbDistance(profile,1.7,0,1),11);
  assert.equal(curbDistance(profile,1.7,0,-1),12);
  assert.equal(curbDistance(profile,11,0,1),null);
});
test('the foot of King Street is its end at Prince William Street',()=>{
  const name=new Map();
  const road=(n,p)=>{const r={p};name.set(r,n);return r;};
  const roads=[road('King Street',[0,0,100,-20,500,-60]),road('Prince William Street',[-50,500,0,0]),road('Germain Street',[500,-60,520,400])];
  const world={data:{roads},roadName:r=>name.get(r)};
  assert.deepEqual(kingFoot(world),{at:[0,-0],next:[10,2]});
  name.set(roads[1],'Water Street');
  assert.equal(kingFoot(world),null);
});
test('wallAlong finds the nearest wall a ray crosses within reach',()=>{
  const walls=streetIndex();
  walls.add([10,-5],[10,5],6);
  walls.add([30,-5],[30,5],6);
  assert.ok(Math.abs(wallAlong(walls,[0,0],1,0,3,20)-10)<1e-9);
  assert.equal(wallAlong(walls,[0,0],1,0,3,8),Infinity);
  assert.equal(wallAlong(walls,[0,0],-1,0,3,20),Infinity);
  assert.ok(Math.abs(wallAlong(walls,[0,0],1,0,12,40)-30)<1e-9);
});
