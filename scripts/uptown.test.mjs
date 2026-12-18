import test from 'node:test';
import assert from 'node:assert/strict';
import { elevationPlan, streetBand } from '../src/uptown.js';
import { addKitBuilding, T } from '../src/building-kit.js';

const sample = { x: -60, z: -350, height: 24, style: 'c', area: 830, roof: 'f', core: 'brick' };
const plan = elevationPlan(sample);
test('Uptown styling is deterministic and leaves incompatible buildings alone', () => {
  assert.deepEqual(plan, elevationPlan({...sample}));
  assert.equal(elevationPlan({...sample, style: 'b'}).family, 'masonry');
  assert.equal(elevationPlan({...sample, height: 40}).family, 'tower');
  assert.equal(elevationPlan({...sample, area: 3000}).family, 'stone');
  for (const change of [{core:'wood'}, {style:'h'}, {style:'i'}, {lift:2}, {roof:'g'},
    {roof:'p'}, {roof:'x'}, {divided:true}, {area:20}, {height:6}]) {
    assert.equal(elevationPlan({...sample,...change}), null);
  }
});
const road = { road:{k:'tertiary'}, dist:12, x:10, z:12, dirX:1, dirZ:0 };
const run = { edges:[[[0,0],[9,0]],[[9,0],[20,0]]], len:20 };
test('only outward-facing runs on a nearby parallel street get a ground floor', () => {
  const band = r => streetBand(run,plan,0,20,()=>r,()=>2);
  const front = band(road);
  assert.equal(front.grade,2);
  assert.ok(front.split > 6 && front.floors > 2);
  for (const change of [{z:-12},{dist:35},{dirX:0,dirZ:1},{road:{k:'service'}}])
    assert.equal(band({...road,...change}), null);
  assert.equal(band(null), null);
  assert.equal(streetBand(run,plan,0,20,()=>road,()=>17), null);
});
test('street base follows grade with continuous bays, no storefront on courtyard walls', () => {
  const vertices = [];
  const b = { nv:0, vert(...v){ vertices.push(v);return this.nv++; }, tri(){} };
  const facade = {plan, nearest:(x,z)=>({...road,x,z:z+12}),terrain:()=>2};
  const outer = [[0,0],[9,0],[20,0],[20,-20],[0,-20]];
  const court = [[5,-5],[5,-10],[10,-10],[10,-5]];
  const kit = addKitBuilding(b,outer,[court],{bottom:0,base:0,top:24,style:'c',hash:2,roof:'f',facade});
  const shops = vertices.filter(v=>v[6]===T.frontage);
  assert.equal(shops.length,8);
  assert.ok(shops.every(v=>v[2]===0 && v[1]>=2));
  assert.equal(shops[1][4], shops[4][4]);
  assert.ok(Number.isInteger(shops[5][4]));
  assert.equal(kit.eave,24);
  assert.equal(Math.max(...vertices.map(v=>v[1])),24);
});
