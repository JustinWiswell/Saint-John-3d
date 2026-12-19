import test from 'node:test';
import assert from 'node:assert/strict';
import clipping from 'polygon-clipping';
import {nearbySite,backdrop} from '../src/market-blocks.js';
import {ground} from '../src/ground.js';

// GeoNB outline, metres east and south.
const outer=[[-140.1,-346.6],[-69.4,-363.3],[-70.4,-367.3],[-65.5,-368.5],[-66.7,-373.2],[-62.9,-374.1],[-75.4,-427],[-79.9,-425.9],[-80.9,-430.2],[-81.3,-430.1],[-83,-437.4],[-84.4,-437.1],[-86.8,-447],[-90.2,-446.2],[-90.6,-447.9],[-88,-448.5],[-88.7,-451.4],[-84.5,-452.3],[-91.4,-481.7],[-95.7,-480.7],[-96.4,-483.5],[-99.1,-482.8],[-100.1,-487],[-129.3,-480.1],[-129.1,-479],[-129.4,-479],[-128.7,-475.9],[-131.2,-475.3],[-130.5,-472.4],[-134.8,-471.4],[-131,-455.5],[-134.9,-454.6],[-137.8,-466.5],[-138.4,-466.4],[-142.5,-483.7],[-142.7,-483.7],[-144.6,-491.6],[-144.8,-491.5],[-146.1,-497.1],[-146.5,-497],[-146.7,-497.6],[-180.6,-489.5],[-179.4,-484.2],[-180.8,-483.9],[-181.7,-487.6],[-200,-483.2],[-199.2,-480.1],[-212.6,-476.9],[-210.2,-466.8],[-213.3,-466.1],[-212.5,-462.8],[-209.8,-463.4],[-201.6,-429.1],[-204.4,-428.5],[-200.2,-410.7],[-198.2,-411.2],[-195.9,-401.7],[-198.2,-401.1],[-196.5,-393.9],[-194.4,-394.4],[-190.4,-377.5],[-179.3,-380.1],[-177.6,-373],[-189,-370.3],[-180.8,-335.7],[-159.2,-340.8],[-160.8,-347.4],[-159,-347.9],[-160.2,-352.9],[-157.5,-353.6],[-158.1,-356],[-147,-358.7],[-145,-350.1],[-141.1,-351]];
const pre={outer,minX:-213.3,maxX:-62.9,minZ:-497.6,maxZ:-335.7,holes:[],base:10.2,top:99.3};
// Include points on survey edges, allowing 1 mm for roundoff.
function inFootprint(x,z) {
  let inside=false;
  for(let i=0;i<outer.length;i++) {
    const [a,b]=outer[i],[c,d]=outer[(i+1)%outer.length];
    const dx=c-a,dz=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
    if(Math.hypot(x-a-t*dx,z-b-t*dz)<.001) return true;
    if((b>z)!==(d>z) && x<a+dx*(z-b)/dz) inside=!inside;
  }
  return inside;
}

test('Brunswick Square matches only its surveyed block',()=>{
  assert.ok(nearbySite(pre)?.build);
  assert.equal(nearbySite({...pre,holes:[outer]}),undefined);
  assert.equal(nearbySite({...pre,minX:-214}),undefined);
  assert.equal(nearbySite({...pre,outer:outer.slice(1)}),undefined);
});
test('Brunswick Square keeps the survey and fits the landmark budget on a slope',t=>{
  t.mock.method(ground,'heightAt',(x,z)=>10.2+(x+181)*.094-(z+336)*.09);
  const vertices=[],indices=[];
  const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(...t){indices.push(...t);}};
  const original=structuredClone(pre);
  const {shadows}=backdrop(b,pre,nearbySite(pre),123);
  assert.deepEqual(pre,original);
  t.diagnostic(indices.length/3+' triangles');
  assert.ok(indices.length>0 && indices.length<=15000);
  assert.ok(indices.every(i=>Number.isInteger(i)&&i>=0&&i<b.nv));
  assert.ok(vertices.every(v=>v.flat().every(Number.isFinite)&&v[6]<=255));
  assert.ok(Math.abs(Math.max(...vertices.map(v=>v[1]))-pre.top)<.01);
  for(const [x,,z] of vertices) assert.ok(inFootprint(x,z),[x,z].join(','));
  for(const {pts} of shadows) {
    const ring=[];
    for(let i=0;i<pts.length;i+=2) ring.push([pts[i],pts[i+1]]);
    const outside=clipping.difference([ring],[outer]);
    const area=outside.flat().reduce((sum,r)=>sum+Math.abs(r.slice(1).reduce((a,[x,z],i)=>a+x*r[i][1]-z*r[i][0],0))/2,0);
    assert.ok(area<.01,'outside footprint: '+area);
  }
});
