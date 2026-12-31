import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fitMarketBend} from '../src/wharf.js';
import {waterFront} from '../src/water-street.js';
import {elevation} from '../src/site-mesh.js';
import {makeProjection} from './osm-process.mjs';

const config=JSON.parse(readFileSync(new URL('../map.config.json',import.meta.url)));
const {project}=makeProjection(config.bbox);
const levels=config.levelAreas.map(({name,polygon})=>({name,pts:polygon.map(p=>{
  const [x,y]=project(...p);
  return [x,-y];
})}));

test('the boardwalk bend and cruise apron have no sawteeth and keep the jetty',()=>{
  const square=levels.find(l=>l.name==='Market Square').pts;
  const wharf=levels.find(l=>l.name==='Water Street wharf').pts;
  for(const [ring,lo,hi] of [[square,-332,-285],[wharf,0,75]]){
    for(let i=1;i<ring.length-1;i++){
      const [x,z]=ring[i];
      if(z<lo||z>hi||x>(ring===square?-500:-225))continue;
      const [a,b]=ring[i-1],[c,d]=ring[i+1];
      assert.ok((x-a)*(c-x)+(z-b)*(d-z)>0,'quay doubles back');
    }
  }
  assert.ok(wharf.some(([x,z])=>x< -289&&z< -80));
});

test('bend refinement keeps both terrain detail levels and the source deck intact',()=>{
  const pos=Float32Array.of(-510,-4.5,-307,-490,8.6,-307,-510,-9,-287,-490,8.6,-287);
  const indices=Uint16Array.of(0,1,3,0,3,2);
  const part={cx:-500,cz:-297,r:10,pos,col:new Uint8Array(pos.length),near:indices,far:indices};
  assert.equal(fitMarketBend(part,[]),part);
  const mesh=fitMarketBend(part,levels);
  assert.equal(part.pos.length,12);
  assert.equal(mesh.pos.length,mesh.col.length);
  for(const indices of [mesh.near,mesh.far]){
    assert.ok(indices.length>6 && indices.length<1500);
    for(const i of indices)assert.ok(3*i<mesh.pos.length);
  }
  const sample=[];
  for(let i=0;i<mesh.pos.length;i+=3){
    const [x,y,z]=mesh.pos.slice(i,i+3);
    if(x<=-504&&z>=-306&&z<=-296)sample.push(y);
    if(x===-490)assert.ok(y>8);
  }
  assert.ok(sample.length&&Math.max(...sample)< -4);
});

test('Water Street profiles keep canopies behind the property edge and vary by address',()=>{
  const silhouettes=new Set();
  for(const name of ['north','smalley','dearborn','water38','water42','hall','princess','bank','leonard']){
    const b={nv:0,tri(){},vert(x,y,z,c){
      assert.ok(x>=0&&x<=9&&z<=0&&z>=-1&&Number.isFinite(y));
      assert.ok(c.every(v=>v>=0&&v<=255));
      return this.nv++;
    }};
    waterFront(b,elevation(b,[0,0],[9,0]),0,.4,name==='leonard'?9:21,name==='leonard'?2:5,0x964832,name);
    silhouettes.add(b.nv);
  }
  assert.ok(silhouettes.size>=7);
});
