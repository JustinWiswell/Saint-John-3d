import test from 'node:test';
import assert from 'node:assert/strict';
import {church,germainSite} from '../src/germain.js';

// GeoNB footprints from the Saint John map, in decimetres east/north.
const records=[
  ['trinity',51.2,[199,2533,210,2491,195,2487,195,2485,152,2475,180,2363,208,2370,209,2366,231,2372,246,2314,316,2331,312,2347,522,2400,524,2394,668,2430,653,2489,647,2487,623,2583,763,2619,795,2493,966,2536,974,2505,1018,2516,1011,2545,1036,2551,1002,2684,971,2676,964,2705,935,2697,933,2703,557,2609,552,2629,475,2610,477,2603]],
  ['kirk',52.8,[292,829,308,764,348,774,372,677,335,667,348,605,741,702,730,747,753,756,779,798,758,868,719,889,693,881,679,933,358,842,357,847]],
  ['baptist',17.3,[730,-1394,1059,-1311,982,-996,939,-1007,830,-941,725,-967,729,-984,711,-988,709,-983,690,-974,673,-980,660,-995,658,-1009,661,-1020,675,-1035,684,-1044,685,-1050,683,-1050,707,-1148,690,-1152,698,-1187,682,-1191]],
];

function prepare(outer,height){
  const x=outer.map(([a])=>a),z=outer.map(([,b])=>b);
  return {outer,holes:[],minX:Math.min(...x),maxX:Math.max(...x),minZ:Math.min(...z),maxZ:Math.max(...z),
    base:24,bottom:24,top:24+height};
}
for(const [id,height,p] of records){
  const ring=[];
  for(let j=0;j<p.length;j+=2) ring.push([p[j]/10,-p[j+1]/10]);
  test(id+' uses only its mapped site and preserves the source envelope',()=>{
    const pre=prepare(ring,height);
    const site=germainSite(pre);
    assert.equal(site?.id,id);
    assert.equal(germainSite(prepare([...ring].reverse(),height)),site);
    assert.equal(germainSite({...pre,holes:[ring]}),undefined);
    assert.equal(germainSite(prepare(ring.map(([x,z])=>[x+1,z]),height)),undefined);
    const vertices=[],indices=[];
    const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(...t){indices.push(...t);}};
    const original=structuredClone(pre);
    const kit=church(b,pre,site);
    assert.deepEqual(pre,original);
    assert.deepEqual(kit.shadows[0].pts,new Float32Array(ring.flat()));
    assert.ok(kit.eave<pre.top);
    assert.ok(indices.length>300 && indices.length/3<5000,id+' '+indices.length/3+' triangles');
    assert.ok(indices.every(i=>i>=0&&i<vertices.length));
    assert.ok(vertices.flat(2).every(Number.isFinite));
    const peak=Math.max(...vertices.map(v=>v[1]));
    assert.ok(peak<=pre.top+.01 && peak>pre.top-.3);
  });
}
