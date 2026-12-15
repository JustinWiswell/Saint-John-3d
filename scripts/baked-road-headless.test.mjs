import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import * as THREE from 'three';

test('headless road bake uses actual World geometry without document or textures',async()=>{
 const server=await createServer({server:{middlewareMode:true},appType:'custom'});
 try{
  const {World}=await server.ssrLoadModule('/src/world.js');
  const {ground}=await server.ssrLoadModule('/src/ground.js');
  const {encodeGeometry,decodeGeometry}=await server.ssrLoadModule('/src/baked-road.js');
  assert.equal(typeof document,'undefined');
  const nx=101,nz=101,cell=20;
  Object.assign(ground,{ready:true,nx,nz,cell,x0:-1000,z0:-1000,h:Float32Array.from({length:nx*nz},(_,i)=>5+(i%nx)*.02),seabed:new Uint8Array(nx*nz),flip:new Uint8Array(nx*nz),steps:null,levels:[],decks:new Map()});
  const data={roads:[{p:[1000,-1000,2000,-1000,3000,-1500],w:8,k:'residential'},{p:[-5000,5000,-4000,5000],w:3,k:'footway',f:8}],start:[1000,-1000]};
  const scene=new THREE.Scene(),world=new World(scene);
  world.material=()=>{throw Error('headless bake must not create materials');};
  const baked=world.bakeRoadTile(data,'0,0');
  assert.ok(baked.meshes.length>=2);
  assert.equal(scene.children.length,0);
  assert.equal(world.staticBatches.size,baked.meshes.length);
  assert.equal(baked.stats.sources.size,1);
  const reference=new World(new THREE.Scene());reference.bridgeRoads=[];
  reference.addRoad(data.roads[0]);
  for(const {layer,geometry} of baked.meshes){
   const c=reference.staticBatches.get('0,0:'+layer);
   reference.flushChunk(c);
   const original=c.meshes[0].geometry;
   assert.deepEqual(encodeGeometry(geometry),encodeGeometry(original));
   assert.deepEqual(encodeGeometry(decodeGeometry(encodeGeometry(geometry))),encodeGeometry(geometry));
  }
 }finally{await server.close();}
});
