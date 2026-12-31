import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {prince,water} from '../src/harbour-frontages.js';
import {princeWalls} from '../src/uptown-blocks.js';
import {wallRuns,AGED_BRICK} from '../src/building-kit.js';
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
  {skip:!existsSync(path)},t=>{
    const {buildings}=unpack(JSON.parse(readFileSync(path)));
    if(buildings.length<30000)return t.skip('sample map');
    const found=[];
    for(const item of buildings){
      const pre=World.prototype.prepareBuilding.call({plazaSites:new Map()},item);
      if(!pre)continue;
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
      const replace=princeWalls(b,pre,()=>pre.base);
      if(!replace)continue;
      const edges=wallRuns(pre.outer).filter(run=>replace(run,pre.top-1.4)).flatMap(run=>run.idx);
      assert.ok(brick>0&&triangles>1000&&triangles<8000);
      found.push(edges);
    }
    assert.deepEqual(found.sort((a,b)=>a.length-b.length),[[8],[7,9,11,13,15,17]]);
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
