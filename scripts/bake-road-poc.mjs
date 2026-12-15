import { createServer } from 'vite';
import { readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync,brotliCompressSync } from 'node:zlib';
import * as THREE from 'three';
const dir=resolve(process.argv[2]||'dist/data');
const server=await createServer({server:{middlewareMode:true},appType:'custom'});
const oldFetch=globalThis.fetch;
globalThis.requestAnimationFrame=fn=>setImmediate(()=>fn(performance.now()));
globalThis.fetch=async url=>{const name=String(url).split('/').pop();return new Response(await readFile(resolve(dir,name)),{status:200});};
try{
 const {World}=await server.ssrLoadModule('/src/world.js');
 const {ground}=await server.ssrLoadModule('/src/ground.js');
 const {unpack}=await server.ssrLoadModule('/src/packed.js');
 const {encodeGeometry,decodeGeometry,tileKey,ROAD_LAYERS}=await server.ssrLoadModule('/src/baked-road.js');
 const data=unpack(JSON.parse(await readFile(resolve(dir,'map.json'),'utf8')));
 if(!data.terrain)throw Error('real terrain required');
 await ground.load('./data/'+data.terrain.file,data.terrain);
 const [sx,sy]=data.start||[0,0],tile=tileKey(sx/10,-sy/10);
 const world=new World(new THREE.Scene());
 const p=world.roadPoc={tile,baked:null,pieces:0,sources:new Set(),pieceMs:0,flushMs:0,meshes:0};
 await world.build(data);
 const meshes=[];
 for(const layer of ROAD_LAYERS){
  const c=world.staticBatches.get(tile+':'+layer);
  if(!c)continue;
  for(const m of c.meshes){
   const geometry=encodeGeometry(m.geometry),decoded=decodeGeometry(geometry);
   for(const [k,a] of Object.entries(m.geometry.attributes))if(!Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength).equals(Buffer.from(decoded.attributes[k].array.buffer)))throw Error('attribute mismatch '+k);
   if(!Buffer.from(m.geometry.index.array.buffer).equals(Buffer.from(decoded.index.array.buffer)))throw Error('index mismatch');
   meshes.push({layer,geometry});decoded.dispose();
  }
 }
 if(!meshes.length)throw Error('empty downtown tile');
 const payload=JSON.stringify({version:1,tile,meshes});
 // Source comparison: roads contributing to tile, excluding shared terrain and metadata.
 // Joined bridge ways are excluded; roads crossing the tile are counted in full.
 const source=JSON.stringify([...p.sources].map(r=>{const q={...r,p:Array.from(r.p)};for(let i=q.p.length-1;i>=2;i--)q.p[i]-=q.p[i-2];return q;}));
 const sizes=s=>({jsonBytes:Buffer.byteLength(s),gzipBytes:gzipSync(s).length,brotliBytes:brotliCompressSync(s).length});
 const report={version:1,tile,layers:meshes.map(m=>m.layer),pieces:p.pieces,sourceRoads:p.sources.size,source:sizes(source),baked:sizes(payload),serverPieceMs:p.pieceMs,serverFlushMs:p.flushMs,exactRoundTrip:true,notes:'Source is full contributing packed road records, excludes shared terrain; bake is additional payload in this hybrid POC. gzip/brotli are local estimates, not observed transfer.'};
 await writeFile(resolve(dir,'baked-road-tile.json'),payload);await writeFile(resolve(dir,'baked-road-report.json'),JSON.stringify(report));console.log(JSON.stringify(report,null,2));
}finally{globalThis.fetch=oldFetch;await server.close();}
