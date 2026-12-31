import {AGED_BRICK} from '../src/building-kit.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileFacade} from './extract-facades.mjs';
import profiles from '../src/prince-william.json' with {type:'json'};
import manifest from './prince-william.json' with {type:'json'};
import {elevation} from '../src/site-mesh.js';
import {heritageFacade} from '../src/heritage-facade.js';

test('opening widths come from pixels and mismatches require review',()=>{
  const data=Buffer.alloc(200*40*4);
  for(let i=0;i<200*40;i++){
    const x=i%200;
    data.set((x>=10&&x<60)||(x>=80&&x<180)?[70,76,82]:[161,70,60],4*i);
  }
  const img={width:200,height:40,data};
  const item={crop:[0,1,0,1],rows:[[.1,.7,2,'flat']]};
  const result=compileFacade(img,item);
  assert.throws(()=>compileFacade(img,{...item,sign:'unknown'}),/Unknown sign/);
  assert.throws(()=>compileFacade(img,{...item,displays:['unknown']}),/Invalid storefront/);
  assert.equal(result.colour,'a1463c');
  assert.deepEqual(result.rows,[['flat',[10,60,80,180]]]);
  assert.throws(()=>compileFacade(img,{...item,rows:[[.1,.7,3,'flat']]}),/needs review/);
});

test('Prince William elevations fit the mapped width and retain floor-specific opening counts',()=>{
  for(const item of manifest){
    const p=profiles[item.id];
    assert.equal(p.address,item.address);
    assert.deepEqual(p.displays,item.displays);
    assert.equal(p.sign,item.sign);
    assert.deepEqual(p.rows.map(([,xs])=>xs.length/2),item.rows.map(r=>r[2]));
    const width=({9303:6.1,9305:8.9,9548:7.4,12093:7.5,9299:7.5})[item.id];
    const b={nv:0,vert(x,y,z){
      assert.ok(Number.isFinite(x+y+z)&&x>=0&&x<=width&&y>=0&&y<=20&&z<=0&&z>=-.8);
      return this.nv++;
    },tri(...ids){assert.ok(ids.every(i=>i>=0&&i<this.nv));}};
    heritageFacade(b,elevation(b,[0,0],[width,0]),0,1,20,p);
  }
  assert.deepEqual(profiles[9299].review,[{row:0,borrowedFrom:1}]);
});

test('runoff starts at each sill with distinct offsets and vertical alignment',()=>{
  for(const p of Object.values(profiles)){
    const starts=new Set(),columns=new Map();
    const b={nv:0,vert(x,y,z,c,u,v,tile){
      if(tile===AGED_BRICK){
        assert.ok(Number.isFinite(u+v));
        if(x===0&&v===0)starts.add((u%1).toFixed(4));
        columns.set(u,(columns.get(u)||0)+1);
      }
      return this.nv++;
    },tri(){}};
    heritageFacade(b,elevation(b,[0,0],[8,0]),0,1,20,p);
    assert.equal(starts.size,p.rows.length+1);
    assert.ok([...columns.values()].every(n=>n===2));
  }
});
