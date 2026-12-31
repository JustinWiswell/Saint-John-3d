import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {mergeBuildings} from './geonb-buildings.mjs';
import {processOverpass} from './osm-process.mjs';
import {classifyBuildings} from './building-styles.mjs';
import {profiles,resolveCampuses} from '../src/site-profiles.js';
import {institution,siteProfile,room} from '../src/institutions.js';
import {unpack} from '../src/packed.js';

test('only the main building gets an assessment fallback, excluding land-only descriptions',()=>{
  const lot={p:[0,0,500,0,500,500,0,500]};
  const items=[{p:[10,10,130,10,130,110,10,110]},{p:[160,10,400,10,400,250,160,250],z:12}];
  for(const [d,expected] of [['Church & lot','hall'],['Samuel de Champlain Scho','campus'],['Church parking lot',undefined],['Entrance to school yard',undefined]]){
    classifyBuildings(items,[{...lot,d}],()=>[0,0]);
    assert.equal(items[0].institution,undefined);
    assert.equal(items[1].institution,expected);
  }
});

function check(pre,item,profile){
  let triangles=0, peak=-Infinity;
  const b={nv:0,vert(x,y,z){
    assert.ok(Number.isFinite(x+y+z));
    assert.ok(room(x,z,pre.outer)>-.001,profile[0]+' crossed the footprint');
    for(const h of pre.holes)assert.ok(room(x,z,h)<.001);
    peak=Math.max(peak,y);
    return this.nv++;
  },tri(...indices){
    assert.ok(indices.every(i=>i>=0&&i<this.nv));
    triangles++;
  }};
  institution(b,pre,item,profile,()=>null,()=>pre.base);
  assert.ok(triangles>10 && triangles<8000);
  if(profile[0]==='cathedral')assert.ok(peak>pre.base+69);
}

test('institution geometry fits a concave lot',()=>{
  const outer=[[0,0],[0,32],[13,32],[13,11],[24,11],[24,0]];
  for(const kind of ['academy','campus','chapel','cathedral','stone','spire','hall'])
    check({outer,holes:[],bottom:0,base:0,top:19},{},[kind,13]);
});

const path='public/data/map.json';
test('published Saint John footprints resolve once and keep all model vertices inside',{skip:!existsSync(path)},async t=>{
  const data=unpack(JSON.parse(readFileSync(path)));
  if(data.buildings.length<30000)return t.skip('Sample map');
  const {World}=await import('../src/world.js');
  const plazaSites=new Map(),seen=new Set();
  resolveCampuses(data.buildings,plazaSites);
  for(const item of data.buildings){
    const pre=World.prototype.prepareBuilding.call({plazaSites},item);
    if(!pre)continue;
    const profile=siteProfile(pre,item);
    if(!profile || profile.length<4)continue;
    assert.ok(!seen.has(profile));
    seen.add(profile);
    check(pre,item,profile);
  }
  assert.deepEqual(seen,new Set(Object.values(profiles)));
});

test('an OSM school keeps its use when replaced by lidar',()=>{
  const bbox={west:-66.07,east:-66.05,north:45.28,south:45.26};
  const geometry=[[45.27,-66.06],[45.27,-66.059],[45.271,-66.059],[45.271,-66.06],[45.27,-66.06]].map(([lat,lon])=>({lat,lon}));
  const raw={elements:[{type:'way',geometry,tags:{building:'yes',amenity:'school'}}]};
  const {buildings}=processOverpass(raw,{bbox});
  const merged=mergeBuildings([{p:buildings[0].p,z:13}],buildings);
  assert.equal(merged.buildings.length,1);
  assert.equal(merged.buildings[0].osmInstitution,'campus');
});
