import test from 'node:test';
import clipping from 'polygon-clipping';
import assert from 'node:assert/strict';
import {marketArch,marketLane,marketBuildings,civicSite,civicBuilding,clubGrounds,clubGarden} from '../src/civic-landmarks.js';

// Saint John GeoNB building rings, in decimetres east/north.
const king={z:25.7,p:[758,3995,689,4274,-91,4081,-92,4088,-394,4013,-390,3997,-423,3989,-425,3997,-512,3975,-438,3677,-309,3709,-302,3683,-190,3711,-196,3735,-182,3739,-181,3735,-132,3747,-132,3749,58,3796,59,3791,114,3805,112,3811,134,3816,136,3809,214,3828,213,3833,484,3900,485,3896,527,3907,526,3910,734,3961,733,3959,747,3949,773,3986,759,3996]};
const combined={z:26.6,m:4.5,p:[-239,4101,310,4242,300,4280,474,4324,479,4307,544,4325,541,4334,657,4365,590,4618,429,4578,430,4573,280,4534,258,4630,587,4714,550,4860,555,4862,539,4942,560,4948,543,5017,516,5014,514,5021,269,4965,288,4884,232,4869,249,4793,-51,4721,-49,4715,-399,4624,-403,4637,-421,4633,-431,4674,-481,4661,-484,4668,-501,4662,-499,4656,-536,4658,-546,4700,-530,4705,-523,4694,-459,4710,-371,4681,-141,4740,-157,4803,-138,4808,-144,4833,-124,4838,-114,4852,-81,4860,-93,4913,26,4941,-25,5159,-1,5159,41,4982,138,5005,116,5101,193,5119,187,5141,190,5141,185,5159,197,5162,190,5192,204,5197,201,5207,456,5271,439,5345,459,5352,431,5457,422,5455,409,5470,282,5442,286,5423,13,5354,14,5349,-64,5332,-67,5341,-184,5314,-193,5318,-246,5304,-255,5311,-275,5306,-279,5297,-433,5261,-381,5047,-404,5039,-385,4964,-362,4968,-358,4953,-522,4912,-533,4967,-562,4960,-564,4969,-610,4956,-619,4987,-609,4991,-613,5006,-600,5009,-599,5004,-583,5009,-585,5021,-572,5024,-574,5035,-504,5051,-515,5101,-753,5046,-750,5034,-754,5033,-748,5002,-744,5003,-731,4956,-737,4953,-714,4868,-718,4866,-685,4711,-680,4712,-611,4405,-11,4557,-12,4563,200,4615,214,4555,-320,4422,-310,4384,-441,4351,-428,4295,-442,4284,-532,4341,-542,4320,-565,4334,-584,4300,-561,4289,-571,4268,-514,4234,-513,4231,-525,4227,-508,4173,-426,4195,-415,4153,-393,4159,-381,4105,-246,4140]};
const [row,north,market,bridge]=marketBuildings([king,combined]);
test('market is north of the King Street parcels with a raised crossing only at North Market',()=>{
  assert.equal(row,king);
  assert.equal(combined.p.length,278);
  assert.equal(bridge.m,4.5);
  assert.equal(north.m,undefined);
  assert.equal(market.m,undefined);
  const across=p=>p.filter((_,i)=>i%2===0).map((x,i)=>.97075*(p[2*i+1]/10-399.5)-.2401*(x/10-75.8));
  assert.ok(Math.min(...across(market.p))-Math.max(...across(king.p))>4);
  assert.ok(Math.min(...across(north.p))-Math.max(...across(market.p))>5);
  const pairs=p=>Array.from({length:p.length/2},(_,i)=>[p[2*i]/10,-p[2*i+1]/10]);
  // Parcel 01631074 at the corner of King and Charlotte (decimetres).
  const corner=pairs([407,3870,333,4168,689,4256,761,3955]);
  assert.deepEqual(clipping.intersection([pairs(market.p)],[corner]),[]);
  assert.deepEqual(clipping.intersection([pairs(market.p)],[pairs(king.p)]),[]);
  assert.equal(civicSite({outer:pairs(king.p),holes:[],minX:-51.2,minZ:-427.4}),undefined);
  assert.deepEqual(marketBuildings([king]),[king]);
});
const records=[
  ['feelGood',17.4,[-638,2833,-635,2819,-609,2707,-410,2752,-439,2879]],
  ['masonic',21.8,[-270,2904,-267,2890,-240,2766,-187,2521,94,2582,47,2799,94,2809,86,2843,36,2832,32,2849,1,2842,-9,2891,38,2901,34,2918,-13,2908,-24,2957]],
  ['cityMarket',market.z,market.p],
  ['bgc',10.7,[5459,10111,5452,9788,5473,9787,5472,9728,5651,9724,5650,9696,5776,9693,5777,9722,5911,9719,5912,9763,6006,9761,6008,9862,5965,9863,5967,9950,5916,9951,5919,10077,5688,10082,5689,10106]]
];
for(const [id,height,ring] of records){
  const outer=[];
  for(let i=0;i<ring.length;i+=2)outer.push([ring[i]/10,-ring[i+1]/10]);
  const pre={outer,holes:[],minX:Math.min(...outer.map(p=>p[0])),minZ:Math.min(...outer.map(p=>p[1])),base:11,top:11+height};
  test(id+' identifies the surveyed building independently of ring start',()=>{
    assert.equal(civicSite(pre)?.id,id);
    assert.equal(civicSite({...pre,outer:outer.slice(2).concat(outer.slice(0,2))})?.id,id);
    assert.equal(civicSite({...pre,outer:outer.map(([x,z])=>[x+1,z])}),undefined);
    assert.equal(civicSite({...pre,holes:[outer]}),undefined);
  });
  test(id+' preserves envelope and stays in the shared mesh budget',t=>{
    const vertices=[],indices=[];
    const b={nv:0,vert(...p){vertices.push(p);return this.nv++;},tri(...p){indices.push(...p);}};
    const before=structuredClone(pre);
    const {shadows}=civicBuilding(b,pre,civicSite(pre),13);
    assert.deepEqual(pre,before);
    t.diagnostic(indices.length/3+' triangles');
    assert.ok(indices.length>0 && indices.length<=15000);
    assert.ok(indices.every(i=>Number.isInteger(i)&&i>=0&&i<b.nv));
    assert.ok(vertices.every(v=>v.flat().every(Number.isFinite)&&v[6]<=255));
    assert.ok(Math.abs(Math.max(...vertices.map(p=>p[1]))-pre.top)<.001);
    if(id==='feelGood') assert.equal(shadows.length,1);
    else assert.ok(shadows.length>=2);
    function inside([x,,z]){
      let hit=false;
      for(let i=0;i<outer.length;i++){
        const [a,d]=outer[i],[u,v]=outer[(i+1)%outer.length];
        const dx=u-a,dz=v-d;
        const f=Math.max(0,Math.min(1,((x-a)*dx+(z-d)*dz)/(dx*dx+dz*dz)));
        if(Math.hypot(x-a-f*dx,z-d-f*dz)<.001) return true;
        if((d>z)!==(v>z)&&x<a+dx*(z-d)/dz) hit=!hit;
      }
      return hit;
    }
    const outside=vertices.filter(p=>!inside(p));
    assert.equal(outside.length,0);
  });
}

test('club paths, court and near planting remain bounded on sloped terrain',()=>{
  function mesh(){
    return {nv:0,count:0,vert(x,y,z,col){
      assert.ok(x>536&&x<603&&z> -1010&&z< -939);
      assert.ok(Number.isFinite(y)&&col.every(Number.isFinite));
      return this.nv++;
    },tri(...p){assert.ok(p.every(i=>i>=0&&i<this.nv));this.count++;}};
  }
  const b=mesh(),plants=mesh();
  const ground={heightAt:(x,z)=>16-(x-550)*.08+(z+970)*.01};
  clubGrounds(b,ground);
  clubGarden(b,plants,ground);
  assert.ok(b.count>0&&plants.count>0&&b.count+plants.count<3500);
});

test('South Market paving stays behind King Street and follows the slope',()=>{
  const heightAt=(x,z)=>25+x*.04-z*.003;
  const b={nv:0,vert(x,y,z){
    assert.ok(.97075*(-z-399.5)-.2401*(x-75.8)>26.8);
    assert.ok(Math.abs(y-heightAt(x,z)-.13)<.001);
    this.nv++;
  },tri(){}};
  marketLane(b,{heightAt});
  assert.ok(b.nv>0);
});

test('South Market arch keeps both feet in the lane and the centre unobstructed',t=>{
  const c=25.3/Math.hypot(25.3,6.7),s=6.7/Math.hypot(25.3,6.7);
  const ground={heightAt:(x,z)=>29+.042*(x-65.7)-.025*(z+436.5)};
  const feet=new Set(),vertices=[];
  let triangles=0;
  const b={nv:0,vert(x,y,z,col,u,v,tile){
    const lateral=-s*(x-65.7)-c*(z+436.5);
    const depth=-c*(x-65.7)+s*(z+436.5);
    assert.ok(lateral> -9.56&&lateral<.84&&depth>.85&&depth<1.65);
    assert.ok([x,y,z,...col,u,v,tile].every(Number.isFinite));
    const above=y-ground.heightAt(x,z)-.13;
    if(above<0)feet.add(Math.sign(lateral+4.36));
    vertices.push([lateral+4.36,above]);
    return this.nv++;
  },tri(...idx){
    const points=idx.map(i=>vertices[i]);
    // Any face passing through the six-metre centre span is overhead.
    if(points.some(([x])=>x> -3)&&points.some(([x])=>x<3))
      assert.ok(points.every(([,y])=>y>4));
    triangles++;
  }};
  marketArch(b,ground);
  assert.deepEqual(feet,new Set([-1,1]));
  assert.ok(triangles<2500);
  t.diagnostic(triangles+' triangles');
});
