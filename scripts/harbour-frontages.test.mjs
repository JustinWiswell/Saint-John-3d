import {ground} from '../src/ground.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {prince,water} from '../src/harbour-frontages.js';
import polygon from 'polygon-clipping';
import {frontages,streetPlan} from '../src/prince-roofs.js';
import levels from '../src/prince-roofs.json' with {type:'json'};
import {princeBlock} from '../src/uptown-blocks.js';
import {AGED_BRICK} from '../src/building-kit.js';
import {room} from '../src/institutions.js';
import {unpack} from '../src/packed.js';
import {World} from '../src/world.js';

test('both street elevations have independent, ordered window groups',()=>{
  for(const profile of [...Object.values(prince),...Object.values(water)]){
    for(const [,xs] of profile.rows){
      assert.ok(xs.length>0&&xs.length%2===0);
      assert.ok(xs.every((x,i)=>x>0&&x<200&&(!i||x>xs[i-1])));
    }
  }
  assert.deepEqual(water.dearborn.rows.map(([,xs])=>xs.length/2),[5,5,5,5]);
  assert.deepEqual(water.smalley.rows.map(([head])=>head),['segment','segment','segment','round']);
  assert.equal(water.hall.rows[0][0],'paired');
  assert.equal(water.leonard.rows.length,1);
});

const path='public/data/map.json';
test('Prince William wall replacements fit the mapped outlines, leave courtyards alone and stay within budget',
  {skip:!existsSync(path)||!existsSync('public/data/terrain.json')},async t=>{
    const {buildings,terrain}=unpack(JSON.parse(readFileSync(path)));
    if(buildings.length<30000)return t.skip('sample map');
    t.mock.method(globalThis,'fetch',async()=>new Response(readFileSync('public/data/terrain.json')));
    await ground.load('terrain.json',terrain);
    const found=[];
    for(const item of buildings){
      const pre=World.prototype.prepareBuilding.call({plazaSites:new Map()},item);
      if(!pre||!streetPlan(pre))continue;
      let triangles=0,brick=0;
      const b={nv:0,vert(x,y,z,c,u,v,tile){
        assert.ok(Number.isFinite(x+y+z+u+v));
        assert.ok(y>=pre.bottom-.001&&y<=pre.top);
        assert.ok(room(x,z,pre.outer)>-.001);
        for(const hole of pre.holes)assert.ok(room(x,z,hole)<.001);
        if(tile===AGED_BRICK)brick++;
        return this.nv++;
      },tri(...ids){
        assert.ok(ids.every(i=>i>=0&&i<this.nv));
        triangles++;
      }};
      const parts=frontages(pre.outer,streetPlan(pre));
      const kit=princeBlock(b,pre,{...pre,style:item.k,hash:9,shape:item.r},()=>pre.base);
      const {shadows}=kit;
      const roofRings=shadows.map(({pts})=>[Array.from({length:pts.length/2},(_,i)=>[pts[2*i],pts[2*i+1]])]);
      const area=r=>Math.abs(r.reduce((v,[x,y],i)=>v+x*r[(i+1)%r.length][1]-y*r[(i+1)%r.length][0],0)/2);
      const error=polygon.xor([pre.outer],...roofRings).flat().reduce((s,r)=>s+area(r),0);
      assert.ok(error<.01,'no gaps between stepped roofs');
      assert.ok(Math.abs(roofRings.reduce((n,[r])=>n+area(r),0)-area(pre.outer))<.01);
      const expected=[...new Set(parts.map(p=>p.address))].flatMap(address=>levels[address]);
      assert.deepEqual(shadows.slice(0,parts.length).map(s=>s.top),expected);
      assert.ok(new Set(expected).size>=6);
      const edges=[...new Set(parts.map(p=>p.edge))];
      assert.ok(brick>0&&triangles>1000&&triangles<8000);
      found.push(edges);
    }
    assert.deepEqual(found.sort((a,b)=>a.length-b.length),[[8],[1,3,5,7,9,11,13,15,17]]);
  });

test('the overhang above recessed elevations faces down at street level',async()=>{
  const {addKitBuilding}=await import('../src/building-kit.js');
  const outer=[[0,0],[0,12],[16,12],[16,0]],points=[];
  let soffits=0;
  const b={nv:0,vert(x,y,z){points.push([x,y,z]);return this.nv++},tri(a,d,e){
    const [[x,y,z],[u,h,v],[r,t,s]]=[points[a],points[d],points[e]];
    if(y!==h||y!==t||y<=0||y>=20)return;
    const normalY=(v-z)*(r-x)-(u-x)*(s-z);
    assert.ok(normalY<0);
    soffits++;
  }};
  addKitBuilding(b,outer,[],{base:0,bottom:0,top:20,style:'c',shape:'f',hash:9,replaceWall:()=>true});
  assert.equal(soffits,8);
});
