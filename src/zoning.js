import * as THREE from 'three';
import { fetchOnce } from './prefetch.js';
import { ground, onGround } from './ground.js';
import { gpuOnly } from './gpu-only.js';

// PeopleCity Design Standard colours. Red (#D63F28) stays free for the one property or finding a story points to.
// Key order sets the legend order.
export const ZONE_COLORS = {Residential:'#E9A23B',Community:'#2E6F95',Commercial:'#F0604A',Industrial:'#363737',Other:'#9A9A9A'};
export function zoneCategory(group) { const g=String(group||'').toLowerCase(); return g.includes('residential')?'Residential':g.includes('commercial')?'Commercial':g.includes('industrial')?'Industrial':/community|institutional/.test(g)?'Community':'Other'; }
export function zoningWarning(meta, now=Date.now()) { const t=Date.parse(meta?.retrieved);return !Number.isFinite(t)?'Source retrieval date unavailable.':now-t>45*86400000?'Zoning data has not been refreshed in over 45 days.':''; }
function ringOf(r){const out=[];for(let i=0;i<r.length;i+=2)out.push(new THREE.Vector2(r[i]/10,-r[i+1]/10));return out;}
const FILL_STEP=180; // coarse fill; close outlines follow the ground at 25 m
const LINE_STEP=25;
/** Drape triangles on terrain while leaving holes transparent. One mesh and one line batch. */
export function buildZoningGeometry(data, height=(x,z)=>ground.heightAt(x,z), drape=ground.ready) {
  const pos=[],colors=[],lines=[],lineColors=[];
  const put=(arr,col,x,z,c)=>{arr.push(x,height(x,z)+0.33,z);col.push(c.r,c.g,c.b);};
  for(const zone of data.zones){
    const c=new THREE.Color(ZONE_COLORS[zoneCategory(data.codes[zone.code]?.group)]);
    const rings=zone.rings.map(ringOf);const [outer,...holes]=rings;if(!outer||outer.length<3)continue;
    const verts=rings.flat(); let tris=[];
    try{tris=THREE.ShapeUtils.triangulateShape(outer,holes);}catch{continue;}
    const split=(a,b,d)=>{const ab=a.distanceToSquared(b),bd=b.distanceToSquared(d),da=d.distanceToSquared(a);const max=Math.max(ab,bd,da);if(!drape||max<=FILL_STEP*FILL_STEP){for(const v of [a,b,d])put(pos,colors,v.x,v.y,c);return;}
      if(max===ab){const m=a.clone().lerp(b,.5);split(a,m,d);split(m,b,d);}else if(max===bd){const m=b.clone().lerp(d,.5);split(a,b,m);split(a,m,d);}else{const m=d.clone().lerp(a,.5);split(a,b,m);split(m,b,d);}};
    // ShapeUtils may remove an explicit closing vertex; source rings do not contain it.
    for(const [a,b,d] of tris)split(verts[a],verts[b],verts[d]);
    for(const ring of rings)for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];const steps=drape?Math.max(1,Math.ceil(a.distanceTo(b)/LINE_STEP)):1;for(let j=0;j<steps;j++){const p=a.clone().lerp(b,j/steps),q=a.clone().lerp(b,(j+1)/steps);put(lines,lineColors,p.x,p.y,c);put(lines,lineColors,q.x,q.y,c);}}
  }
  const geometry=(p,c)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));return g;};
  return {fill:geometry(pos,colors),outline:geometry(lines,lineColors)};
}
export class ZoningLayer {
  constructor(scene,refresh=()=>{}) {this.scene=scene;this.refresh=refresh;this.id='zoning';this.label='Zoning';this.swatch='#E9A23B';this.swatchStyle='background:linear-gradient(135deg,#E9A23B 0 33%,#2E6F95 33% 66%,#F0604A 66%);border:2px solid #9A9A9A';this.visible=false;this.legend=ZONE_COLORS;}
  note(){if(this.loading)return 'Loading official City zoning…';if(this.failed)return 'Zoning unavailable. Try again, or check with the City.';if(!this.data)return 'Colour-coded municipal zoning boundaries';return zoningWarning(this.data)||`City zoning${this.data.updated?` · City update ${this.data.updated.slice(0,10)}`:''} · retrieved ${this.data.retrieved.slice(0,10)}`;}
  async setVisible(on){this.visible=on;if(this.group){this.group.visible=on;return;}if(!on||this.loading)return;this.loading=true;this.failed=false;this.refresh();try{
    const res=await fetchOnce(`${import.meta.env.BASE_URL}data/zoning.json`);if(!res.ok)throw new Error('No zoning data');this.data=await res.json();if(!this.data.zones?.length)throw new Error('Empty zoning data');if(!this.visible)return;
    const {fill,outline}=buildZoningGeometry(this.data);this.group=new THREE.Group();
    const mesh=new THREE.Mesh(gpuOnly(fill),onGround(new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:0.29,depthWrite:false,side:THREE.DoubleSide}),0.0015));
    const line=new THREE.LineSegments(gpuOnly(outline),onGround(new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:0.85,depthWrite:false}),0.002));mesh.renderOrder=5;line.renderOrder=6;this.group.add(mesh,line);this.group.visible=this.visible;this.scene.add(this.group);
  }catch(e){this.failed=true;console.warn('Zoning layer unavailable',e);}finally{this.loading=false;this.refresh();}}
}
