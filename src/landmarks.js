// Saint John local metres (east, south). Match footprints, never array positions.
// Profiles are visual approximations. Keep the source record and parcel index intact.
import {Vector2,ShapeUtils} from 'three';
import {T,windowTile,LAMP_TILE} from './building-kit.js';

import {roofPlant} from './shopfront.js';
import {rgb,face,beam} from './landmark-mesh.js';
export function landmarkFor({minX,maxX,minZ,maxZ,outer,holes,site}) {
  if(holes.length) return null;
  const matches=(a,b,c,d)=>Math.max(Math.abs(a-minX),Math.abs(b-maxX),Math.abs(c-minZ),Math.abs(d-maxZ))<.35;
  if(site) return 'stage';
  if(outer.length===8 && matches(149.3,158.9,-405.6,-396)) return 'bandstand';
  if(outer.length===52 && matches(-461.8,-278.6,-430.5,-293.4) && marketStart(outer)>=0) return 'market';
  return null;
}

export function bandstand(b,{cx,cz,outer,top},ground) {
  const base=ground.heightAt(cx,cz)+.18;
  const H=top-base, iron=0x24514b, dark=0x153435, cream=0xf1e5cd, brass=0xc49a55;
  const point=(i,r,h)=>[cx+(outer[i][0]-cx)*r,base+H*h,cz+(outer[i][1]-cz)*r];
  // Outer is clockwise in x,z. Turn a stepped profile around the eight mapped corners.
  function profile(rows) {
    for(let k=1;k<rows.length;k++){
      const [r,h]=rows[k-1], [s,y,col]=rows[k];
      for(let i=0;i<8;i++){
        const j=(i+1)%8;
        const quad=[point(i,r,h),point(j,r,h),point(j,s,y),point(i,s,y)];
        if(!r) quad.shift();
        if(!s) quad.pop();
        face(b,quad,col);
      }
    }
  }
  profile([[.97,-.15],[.97,.018,0x91877a],[.91,.034,0xd3c5ae],[0,.034,0xb8ad9c]]);
  profile([[0,.338],[.94,.338,dark],[.96,.36,iron],[.96,.385,dark],[.95,.394,iron],[0,.394,cream]]);
  profile([[.92,.394],[.92,.452,cream],[.93,.458,iron]]);
  // Bell-shaped copper roof, pale soffit and standing seams.
  const roof=[[1,.735,0x536563],[.84,.765,0x6a7e79],[.68,.815,0x68817e],
    [.44,.914,0x778c87],[.23,.961,0x849993],[.06,.974,0x667a75],[0,.977,dark]];
  profile([[0,.71],[1,.71,cream],[1,.724,dark],...roof]);
  beam(b,point(0,0,.966),point(0,0,1),.105,brass);
  for(let i=0;i<8;i++){
    const j=(i+1)%8;
    const bay=(t,h,r=.918)=>point(i,r,h).map((a,k)=>a*(1-t)+point(j,r,h)[k]*t);
    const bar=(t,h,u,y,w,col=iron)=>beam(b,bay(t,h),bay(u,y),w,col);
    bar(0,.034,0,.34,.19); bar(0,.034,0,.10,.29,dark);
    bar(0,.383,0,.714,.115);
    for(const h of [.11,.307,.46,.683]) bar(0,h,0,h+.012,.215,brass);
    for(const h of [.325,.396,.45,.507,.697]) bar(0,h,1,h,.075);
    for(const h of [.325,.697]) for(const t of [0,1]) bar(t,h-.079,t? .78:.22,h,.075);
    for(let k=0;k<6;k++){
      bar(k/6,.453,(k+1)/6,.505,.036);
      bar(k/6,.505,(k+1)/6,.453,.036);
    }
    // Warm edge lights share the city clock. Six-sided hanging baskets
    // sit under the balcony braces, inside the octagonal drip line.
    for(const h of [.381,.712]) beam(b,bay(0,h,.965),bay(1,h,.965),.045,0xffdfa2,LAMP_TILE);
    const basket=bay(.5,.255,.944);
    beam(b,bay(.5,.336,.944),basket,.026,iron);
    const petal=(k,r,h)=>[basket[0]+r*Math.cos(k*Math.PI/3),basket[1]+h,basket[2]+r*Math.sin(k*Math.PI/3)];
    for(let k=0;k<6;k++) {
      face(b,[petal(k,.14,-.26),petal(k,.36,0),petal(k+1,.36,0),petal(k+1,.14,-.26)],0x386530);
      face(b,[petal(k,.36,0),petal(0,0,.18),petal(k+1,.36,0)],k%2?0xe85f92:0xb82957);
    }
    for(let k=1;k<roof.length-1;k++) beam(b,point(i,...roof[k-1]),point(i,...roof[k]),.043,dark);
  }
  // Stone plaza inside the circular walk, draped on the park grade.
  const plaza=(i,r)=>{
    const x=cx+r*Math.cos(i*Math.PI/24),z=cz+r*Math.sin(i*Math.PI/24);
    return [x,ground.heightAt(x,z)+.19,z];
  };
  for(let i=0;i<48;i++){
    for(const [r,s,col] of [[3.8,6.5,0xbeb3a3],[6.5,6.75,0x957c67],[6.75,10.22,0xc9bfae],[10.22,10.58,0x977767]])
      face(b,[plaza(i,r),plaza(i+1,r),plaza(i+1,s),plaza(i,s)],col);
  }
  // Timber benches between the radiating footpaths.
  for(let j=0;j<4;j++){
    const angle=Math.PI*(j/2+.06);
    const bench=(s,r,h)=>{
      const x=cx+Math.cos(angle)*r-Math.sin(angle)*s;
      const z=cz+Math.sin(angle)*r+Math.cos(angle)*s;
      return [x,ground.heightAt(x,z)+.19+h,z];
    };
    for(const s of [-.74,.74]){
      for(const r of [8.35,8.8]) beam(b,bench(s,r,0),bench(s,r,r===8.8 ? .92 : .43),.08,dark);
    }
    for(const [r,h] of [[8.35,.45],[8.53,.45],[8.71,.45],[8.8,.71],[8.8,.91]])
      beam(b,bench(-1,r,h),bench(1,r,h),.15,0xb76c37);
  }
  // Fountain below the music deck.
  profile([[.31,.034],[.31,.069,0x767c75],[.32,.075,cream],[0,.075,0x598d94]]);
  profile([[.07,.075],[.034,.145,iron],[.15,.17,iron],[.15,.177,brass],[0,.177,0x92c1c2]]);
  beam(b,point(0,0,.177),point(0,0,.213),.06,0xc8e3e5);
  for(let i=0;i<8;i++) {
    beam(b,point(i,.132,.174),point(i,.188,.154),.033,0x91c6c9);
    beam(b,point(i,.188,.154),point(i,.218,.075),.033,0x91c6c9);
  }
  return {eave:base+.71*H};
}

// Check the waterfront corners before using their edge numbers. If the
// city re-surveys the lot, fall back to generic architecture until reviewed.
function marketStart(outer) {
  const start=outer.findIndex(([x,z])=>Math.hypot(x+397.1,z+293.4)<.2);
  if(start<0) return -1;
  for(const [i,x,z] of [[1,-360.8,-302.5],[4,-347.4,-305.8],[12,-286.4,-321.2],[16,-278.6,-331],[21,-351.4,-390.5]]) {
    const [u,v]=outer[(start+i)%outer.length];
    if(Math.hypot(u-x,v-z)>.25) return -1;
  }
  return start;
}

// NRCan HRDEM 2 m DSM tile 10_3 (EPSG:3979) puts the main roofs near
// elevation 21 m, the raised centre near 25 m. Use the difference only.
export function market(b,pre) {
  const {outer,base,top,bottom}=pre;
  const start=marketStart(outer);
  const p=outer.slice(start).concat(outer.slice(0,start));
  const deck=top-4;
  const shadows=[];
  function roof(ring,h,colour) {
    const n=b.nv;
    for(const [x,z] of ring) b.vert(x,h,z,rgb(colour),x/6,z/6,T.flat);
    for(const [i,j,k] of ShapeUtils.triangulateShape(ring.map(q=>new Vector2(...q)),[]))
      b.tri(n+i,n+k,n+j);
    shadows.push({pts:new Float32Array(ring.flat()),base,top:h});
  }
  function strip(a,c,y,h,colour,tile=T.plain,bays=1,rows=1) {
    const n=b.nv;
    for(const [q,l,u,v] of [[a,y,0,rows],[c,y,bays,rows],[c,h,bays,0],[a,h,0,0]])
      b.vert(q[0],l,q[1],rgb(colour),u,v,tile);
    b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
  }
  const at=(a,c,t,y)=>[a[0]+(c[0]-a[0])*t,y,a[1]+(c[1]-a[1])*t];
  const edge=(a,c,y,w,col)=>beam(b,at(a,c,0,y),at(a,c,1,y),w,col);
  const frame=0x30404a,stone=0xdbc4a5;
  const raised=[[-390,-346],[-388,-335],[-361,-341],[-357,-323],[-323,-331],
    [-325,-341],[-349,-362],[-359,-361],[-364,-375],[-386,-370]];
  roof(p,deck,0x989991);
  // Setbacks and plant on the flat roofs behind the historic facades.
  for(const [x,z,radius] of [[-325,-323,4],[-305,-329,6],[-343,-319,4],[-379,-314,6],[-397,-358,9],[-424,-382,7]]){
    roofPlant(b,T,rgb,{x,z,radius,ux:.97,uz:-.243},deck,deck+1.35,-x);
  }
  for(let i=0;i<p.length;i++) {
    const a=p[i],c=p[(i+1)%p.length], len=Math.hypot(c[0]-a[0],c[1]-a[1]);
    const glass=(i>=1 && i<4) || (i>=12 && i<17);
    const warehouse=i>=4 && i<12;
    const brick=warehouse?[0xb76446,0xaa5239,0xb5684d,0xbc7456][i%4]:0x994931;
    const n=Math.max(1,Math.round(len/(warehouse?2.53:3.55)));
    const y=deck-11.4;
    const parapet=deck+(i===4?1.85:i===8 ? .85:warehouse ? .42:0);
    strip(a,c,bottom,y,frame,len<1.9?T.plain:windowTile(T.frontage,i),n);
    strip(a,c,y,deck,glass?frame:brick,len<1.8?T.plain:windowTile(glass?T.office:warehouse?T.masonry:T.brick,i),n,3);
    if(len<2) continue;
    if(warehouse){
      strip(a,c,deck,parapet,brick);
      strip(c,a,deck,parapet,0x853b2b);
      edge(a,c,parapet-.24,.16,0x844736);
      // At this scale only the front face of each brick tooth is visible.
      const dx=(c[0]-a[0])/len,dz=(c[1]-a[1])/len;
      const count=Math.round(len/.9);
      for(let k=0;k<count;k++){
        const [x,,z]=at(a,c,(k+.5)/count,parapet);
        const tip=t=>[x+t*dx-.105*dz,z+t*dz+.105*dx];
        strip(tip(-.12),tip(.12),parapet-.41,parapet-.07,0xc47852);
      }
    }
    edge(a,c,parapet,.27,glass?frame:0x773e30);
    edge(a,c,y,.22,frame);
    if(warehouse || glass || i===0) {
      for(let k=0;k<=n;k++){
        const q=at(a,c,k/n,y);
        beam(b,q,[q[0],base,q[2]],.19,frame);
        if(glass || k%3===0) beam(b,q,[q[0],deck,q[2]],glass ? .14 : .32,glass?frame:0x904732);
      }
      for(const h of [3.7,7.4,11]) edge(a,c,y+h,.12,glass?frame:stone);
    }
  }
  // Glazed clerestory pitched toward the water above the lower roof.
  const sky=(t,v)=>[-360+65*t-1.5*v,deck+.15+3.55*v,-324-16*t-6*v];
  for(let k=0;k<24;k++){
    const t=k/24,r=(k+1)/24;
    face(b,[sky(t,0),sky(r,0),sky(r,1),sky(t,1)],k%2?0x587782:0x4a6771);
    beam(b,sky(t,0),sky(t,1),.12,frame);
  }
  for(const v of [0,.5,1]) beam(b,sky(0,v),sky(1,v),.16,frame);
  // Recessed central entrance with a sloping glass canopy.
  const canopy=(u,v)=>{
    const q=at(p[1],p[4],u,base+5);
    const r=at(p[2],p[3],u,deck-.3);
    return q.map((x,k)=>x+(r[k]-x)*v);
  };
  for(let i=0;i<8;i++){
    const u=i/8,t=(i+1)/8;
    face(b,[canopy(u,0),canopy(t,0),canopy(t,1),canopy(u,1)],i%2?0x527887:0x638f9e);
    beam(b,canopy(u,0),canopy(u,1),.14,frame);
    if(i%2===0) beam(b,canopy(u,0),at(p[1],p[4],u,base),.18,frame);
    beam(b,canopy(0,u),canopy(1,u),.12,frame);
  }
  beam(b,canopy(1,0),canopy(1,1),.14,frame);
  beam(b,canopy(1,0),at(p[1],p[4],1,base),.18,frame);
  strip(p[1],p[4],base,base+5,frame,T.frontage,5);
  roof(raised,top,0x76797a);
  for(let i=0;i<raised.length;i++){
    const a=raised[i],c=raised[(i+1)%raised.length];
    const n=Math.max(1,Math.round(Math.hypot(a[0]-c[0],a[1]-c[1])/2.6));
    strip(a,c,deck,top,frame,T.office,n);
    edge(a,c,top-.11,.22,0xa0a7a5);
  }
  return {eave:deck,shadows};
}
