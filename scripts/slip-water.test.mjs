import test from 'node:test';
import assert from 'node:assert/strict';
import {plazaXZ,plazaUV} from '../src/market-plaza.js';
import {splitSlip,slipCentre,updateSlip,waveLayer,slipMotion,waterline} from '../src/slip-water.js';

function mesh(){
  return {
    nv:0,points:[],area:0,count:0,
    vert(x,y,z,rgb){
      assert.ok([x,y,z,...rgb].every(Number.isFinite));
      assert.ok(rgb.every(v=>v>=0&&v<=255));
      this.points.push([...plazaUV(x,z),y,rgb]);
      return this.nv++;
    },
    tri(...ids){
      const [[x,z],[a,b],[u,v]]=ids.map(i=>this.points[i]);
      this.area+=Math.abs((a-x)*(v-z)-(b-z)*(u-x))*.5;
      this.count++;
    }
  };
}
function split(rect){
  const sea=mesh(),near=mesh(),far=mesh();
  const verts=rect.map(p=>{const [x,y]=plazaXZ(...p);return {x,y};});
  splitSlip(verts,[[0,1,2],[0,2,3]],sea,near,far,{heightAt:()=>-1.37},.12);
  return {sea,near,far};
}

test('clip at all four slip boundaries without covering dry ground or doubling the tide',()=>{
  const {sea,near,far}=split([[-130,0],[-8,0],[-8,60],[-130,60]]);
  assert.ok(Math.abs(near.area-104*46)<1e-5);
  assert.ok(Math.abs(near.area-far.area)<1e-5);
  assert.ok(Math.abs(near.area+sea.area-122*60)<1e-5);
  assert.ok(near.count<27000 && far.count<12);
  for(const [u,v,y,[hi,lo]] of near.points){
    assert.ok(u>=-118.001&&u<=-13.999&&v>=7.999&&v<=54.001);
    assert.equal(y,.12);
    assert.equal(hi*256+lo,9863);
  }
});
test('unrelated tidal triangles stay untouched',()=>{
  const {sea,near,far}=split([[40,0],[50,0],[50,10],[40,10]]);
  assert.equal(sea.count,2);
  assert.equal(near.nv+far.nv,0);
});
test('near, distant and analytical water use one surface and preserve the reference tide',()=>{
  const world={slipMesh:{},slipFlat:{}};
  const [x,z]=slipCentre;
  const sea=waterline.value;
  try {
    for(const [on,d,enhanced,expected] of [[true,10,1,true],[true,450,1,false],[false,10,1,false],[true,10,0,false]]){
      waveLayer.setVisible(on);
      updateSlip(world,{x,z,y:d},enhanced);
      assert.equal(world.slipMesh.visible,expected);
      assert.equal(world.slipFlat.visible,!expected);
      assert.equal(slipMotion.value,+expected);
      assert.equal(waterline.value,sea);
    }
  } finally {waveLayer.setVisible(true);}
});

test('quay distance drives only local contact and saturates in open water',()=>{
  const near=mesh();
  const points=[[-90,20],[-80,20],[-80,30],[-90,30]];
  const outer=points.map(p=>{const [x,y]=plazaXZ(...p);return {x,y};});
  const ground={heightAt:()=>-2,levels:[{name:'Pugsley wharf',pts:points.slice(0,2).map(p=>plazaXZ(...p))}]};
  splitSlip(outer,[[0,1,2],[0,2,3]],mesh(),near,mesh(),ground,0);
  for(const [,v,,rgb] of near.points)
    assert.ok(Math.abs(rgb[2]/30-Math.min(8,v-20))<.018);
});

import {PerspectiveCamera} from 'three';
import {mirrorUniforms,reflectSlip} from '../src/slip-reflection.js';
import {slipStrength} from '../src/slip-water.js';

test('sea state changes simulated strength independently from tide and visibility',()=>{
  const tide=waterline.value;
  try {
    const forces=['Calm','Windy','Rough'].map(mode=>{
      waveLayer.choose(mode);
      assert.equal(waveLayer.selected(),mode);
      return slipStrength.value;
    });
    assert.ok(forces[0]<.41 && forces[0]<forces[1] && forces[1]<forces[2]);
    waveLayer.choose('invalid');
    assert.equal(waveLayer.selected(),'Rough');
    assert.equal(waterline.value,tide);
    assert.ok(waveLayer.isOn());
  } finally {waveLayer.choose('Calm');}
});

test('mirror follows water height, reuses a stationary view and skips distant or flat modes',()=>{
  const cam=new PerspectiveCamera(55,1.5,.1,1000);
  const [x,z]=slipCentre;
  cam.position.set(x,5,z);
  const heights=[];
  const old={};
  let current=old;
  const renderer={getRenderTarget:()=>current,setRenderTarget:t=>current=t,
    render:(_,mirror)=>{mirror.updateMatrixWorld();heights.push(mirror.position.y);}};
  try{
    waterline.value=1;
    slipMotion.value=1;
    reflectSlip(renderer,null,cam,0);
    assert.equal(current,old);
    reflectSlip(renderer,null,cam,300);
    waterline.value=2;
    reflectSlip(renderer,null,cam,600);
    assert.equal(mirrorUniforms.slipMirror.value,1);
    cam.position.x+=200;
    reflectSlip(renderer,null,cam,3000);
    assert.equal(mirrorUniforms.slipMirror.value,0);
    cam.position.x=x;
    slipMotion.value=0;
    reflectSlip(renderer,null,cam,6000);
    assert.deepEqual(heights,[-3,-1]);
  }finally{waterline.value=0;slipMotion.value=0;}
});
