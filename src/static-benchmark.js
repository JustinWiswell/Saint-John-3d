// Static A/B switches by navigation: GPU-only buffers cannot be rebatched after upload.
export function staticSize(value){return value==='1000'||value===1000?1000:500;}
export function surfaceCategory(layer){
 if(['road','major','path','marking','bridge','deckmark','barrier'].includes(layer))return 'roads';
 if(['water','tide'].includes(layer))return 'water';
 if(['land','park','pitch','wood','scrub'].includes(layer))return 'parksAndLand';
 if(['terrain','ground'].includes(layer))return 'terrain';
 return null;
}
export const SURFACES=['roads','water','parksAndLand','terrain'];
export class SurfaceDraws {
 constructor(){this.enabled=false;this.reset();}
 reset(){this.calls=Object.fromEntries(SURFACES.map(k=>[k,0]));}
 watch(mesh,layer){
  const key=surfaceCategory(layer);if(!key)return;
  let before=0;
  const pre=mesh.onBeforeRender,post=mesh.onAfterRender;
  mesh.onBeforeRender=(renderer,...args)=>{pre?.call(mesh,renderer,...args);if(this.enabled)before=renderer.info.render.calls;};
  mesh.onAfterRender=(renderer,...args)=>{if(this.enabled)this.calls[key]+=Math.max(0,renderer.info.render.calls-before);post?.call(mesh,renderer,...args);};
 }
}
export function comparisonKey(size){return String(staticSize(size));}
