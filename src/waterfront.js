// Ihtoli-maqahamok, summer layout. Local estimates from the Fundy Harbour
// aerial (The Gathering Space, bird's eye) and the Esri waterfront orthophoto.
// Everything is batched in the existing building and near-detail meshes.
import {ShapeUtils,Vector2} from 'three';
import {sequence} from './market-materials.js';
import {plazaXZ} from './market-plaza.js';
import {beam,face,rgb} from './landmark-mesh.js';
import {T,LAMP_TILE} from './building-kit.js';

const steel=0x203344,wood=0xb27343,stone=0xdcd4bf,light=0xffdb94;
function smooth(ring,times=2,closed=true) {
  for(let pass=0;pass<times;pass++){
    const next=closed?[]:[ring[0]];
    ring.forEach(([x,y],i)=>{
      if(!closed && i===ring.length-1) { next.push([x,y]);return; }
      const [u,v]=ring[(i+1)%ring.length];
      next.push([.75*x+.25*u,.75*y+.25*v],[.25*x+.75*u,.25*y+.75*v]);
    });
    ring=next;
  }
  return ring;
}

// Reference points measured in the plane of the promenade. Curves leave the
// view between restaurant doors and the stage open.
const terraces=[
  // End points along the facade, furniture stain, textile, trim, umbrella positions
  [.3,10,0x70402a,0x254f51,0xe5c687,[2,7.8]],
  [10.3,20,0x7c2923,0x96352a,0xf4e4be,[12.3]],
  [20.3,31,0x65513e,0xe1cfab,0x514134,[22.3,28.8]],
  [31.3,41.5,0x314345,0x253d54,0xe9dcb9,[39]],
  [42,52,0x71432a,0x45603f,0xe0bf80,[44.2,49.7]],
  [52.3,61.6,0x743126,0xbc7038,0xf2ddb0,[54.6]]
];
export const beds=[
  [[-2,16],[14,16],[13,21],[7,25],[-1,21]],
  [[7,26],[16,22],[14,31],[19,34],[19,44],[6,38],[10,31]],
  [[0,39],[7,39],[15,48],[3,53]],
  [[15,52],[18,46],[30,45],[29,51]],
  [[36,51],[41,47],[46,43],[54,50],[50,52]],
  [[43,33],[41,25],[45,22],[55,25],[54,28],[48,28],[47,32]],
  [[48,40],[52,36],[59,39],[64,35],[66,27],[70,30],[70,39],[55,46]],
  [[54,16],[66,16],[64,21],[52,19]],
  [[66,19],[74,15],[86,19],[88,28],[82,28],[78,22],[71,26]],
  [[70,39],[73,29],[82,27],[77,40]],
  [[83,30],[94,32],[94,42],[86,42]],
  [[63,48],[95,48],[95,51],[63,51]],
  [[-5,54],[12,54],[14,57],[-6,57]],
  [[19,54],[36,54],[35,57],[20,57]],
  [[41,54],[58,54],[60,57],[42,57]],
  [[64,54],[94,54],[94,57],[64,57]]
].map(r=>smooth(r,1));
const rink=smooth([[37,25],[42,16],[56,21],[69,24],[75,32],[67,43],[54,49],[47,43],[44,35]],3);

function tools(b,ground) {
  const grade=(u,v)=>ground.heightAt(...plazaXZ(u,v))+.28;
  const at=(u,v,h=0)=>{const [x,z]=plazaXZ(u,v);return [x,grade(u,v)+h,z];};
  const post=(a,c,w,col,tile)=>beam(b,at(...a),at(...c),w,col,tile);
  // Triangulate non-convex beds. Cap and side faces follow the park grade.
  function pad(ring,h,col,side,drop=.25){
    const n=b.nv;
    for(const p of ring) b.vert(...at(...p,h),rgb(col),0,0,T.plain);
    for(const [a,c,d] of ShapeUtils.triangulateShape(ring.map(p=>new Vector2(...p)),[]))
      b.tri(n+a,n+d,n+c);
    if(side) {
      const ccw=ShapeUtils.area(ring.map(p=>new Vector2(...p)))>0;
      ring.forEach((a,i)=>{
        const c=ring[(i+1)%ring.length];
        const wall=[at(...a,h-drop),at(...a,h),at(...c,h),at(...c,h-drop)];
        face(b,ccw?wall:wall.reverse(),side);
      });
    }
  }
  // A tape lies flat on the grade. Continuous shared cross-sections avoid
  // the gaps that separate boxes leave on a curved path.
  function tape(line,width,h,col,closed=false){
    const n=b.nv;
    const size=line.length;
    for(let i=0;i<size;i++){
      const [x,z]=line[i],a=line[i-1]||(closed?line[size-1]:line[i]),c=line[i+1]||(closed?line[0]:line[i]);
      const dx=c[0]-a[0],dz=c[1]-a[1],s=width/(2*Math.hypot(dx,dz));
      for(const k of [-s,s]) b.vert(...at(x-dz*k,z+dx*k,h),rgb(col),0,0,T.plain);
      if(i||closed){
        const q=n+i*2,p=n+((i+size-1)%size)*2;
        b.tri(p,p+1,q); b.tri(q,p+1,q+1);
      }
    }
  }
  return {grade,at,post,pad,tape};
}

// The red path's centreline. apron: false when the ground has its own paving (King Street's close-up).
export const TRAIL=[[-50,4],[-27,4],[-10,5],[-3,12],[-4,19],[-9,30],[-1,40],[-2,50],[-10,53],[-28,53],[-49,53]];
// It carries on past the patios to Water Street, where the City's brick walk comes down from the north
// and the two crossings to King Street begin (the City's sidewalk lines).
export const TO_WATER_ST=[[-3.2,14.4],[2,13.8],[40,13.8],[84,13.8],[92.3,14.6]];
export const WATER_ST_WALK=[[74.7,-8.4],[77.2,-5.1],[91,15]];
export function stage(b,{base,top,apron=true},ground) {
  const {grade,at,post,pad,tape}=tools(b,ground);
  const foot=b.footDm;
  b.footDm=0; // ground materials should not receive wall-foot occlusion
  // Paved apron with the shoreline and diagonal street kept clear.
  for(let v=0;v<58&&apron;v+=3){
    const next=Math.min(v+3,58);
    const lo=t=>t<16?-20+t*.6875:t<40?-9:-9-(t-40)*.46;
    const hi=t=>Math.min(96,67+t*.79);
    for(let i=0;i<29;i++){
      const u=(j,t)=>lo(t)+(hi(t)-lo(t))*j/29;
      const tile=[at(u(i,v),v),at(u(i,next),next),at(u(i+1,next),next),at(u(i+1,v),v)];
      if(tile.every(q=>q[1]>4)) face(b,tile,[0xe0dbcf,0xe3dfd5,0xdedbd4,0xd9d7cc][(i*31+v/3)%4]);
    }
  }
  const trail=smooth(TRAIL,2,false);
  // Resolve the grade break at the west quay even on the straight runs.
  const samples=[trail[0]];
  for(let i=1;i<trail.length;i++){
    const [x,z]=trail[i-1],dx=trail[i][0]-x,dz=trail[i][1]-z;
    const steps=Math.ceil(Math.hypot(dx,dz)/.8);
    for(let j=1;j<=steps;j++) samples.push([x+dx*j/steps,z+dz*j/steps]);
  }
  tape(samples,3.6,.15,0xc54e4b);
  for(const [line,h,wide] of [[TO_WATER_ST,.155,2],[WATER_ST_WALK,.16,2.6]]){
    const way=[];
    for(let i=1;i<line.length;i++){
      const [a,c]=line[i-1],dx=line[i][0]-a,dz=line[i][1]-c,n=Math.ceil(Math.hypot(dx,dz)/2);
      for(let j=i>1?1:0;j<=n;j++) way.push([a+dx*j/n,c+dz*j/n]);
    }
    tape(way,wide,h,0xc54e4b);
  }
  pad(rink,.14,0xe8dac2);
  tape(rink,.28,.19,0x918777,true);
  for(const [i,ring] of beds.entries()){
    pad(ring,.46,i%3===1?0x648637:0x769147,0x938773,.47);
    tape(ring,.42,.485,i%3===0?wood:stone,true);
  }
  // Sloped, folded performance shell with a projecting brow. North is
  // the audience side. Keep the deck level even where plaza grade changes.
  const floor=Math.min(top-4,Math.max(grade(27,34),grade(41,43))+.84);
  const pt=(u,v,y)=>{const [x,z]=plazaXZ(u,v);return [x,y,z];};
  const rim=[[27,34],[28,43],[40,43],[41,34]];
  face(b,rim.map(p=>pt(...p,floor)),0x926f57);
  for(let i=0;i<4;i++) {
    const a=rim[i],c=rim[(i+1)%4];
    face(b,[pt(...a,base-.4),pt(...c,base-.4),pt(...c,floor),pt(...a,floor)],steel);
  }
  const peak=top-.16;
  const roof=[[25,33,peak-.75],[34,32,peak],[43,33,peak-.75],
    [45,38,peak-2.5],[40,44,peak-2.8],[28,44,peak-2.8],[23,38,peak-2.5]].map(p=>pt(...p));
  for(const [i,j,k] of [[0,1,6],[1,2,3],[1,3,4],[1,4,5],[1,5,6]]) {
    const tri=[roof[i],roof[j],roof[k]];
    face(b,tri,0x435164); face(b,tri.reverse(),i===1?0x21384d:0x314b64);
  }
  roof.forEach((q,i)=>beam(b,q,roof[(i+1)%7],.26,steel));
  for(const [u,v,i] of [[27,34,0],[41,34,2],[28,43,5],[40,43,4]]){
    beam(b,pt(u,v,floor),roof[i],.36,steel);
  }
  const back=[pt(28,42.9,floor),pt(40,42.9,floor),roof[4],roof[5]];
  face(b,back,0x162536);face(b,back.reverse(),0x68727c);
  for(let i=0;i<3;i++){
    const t=floor-.18*(i+1);
    beam(b,pt(29,33.8-i*.32,t),pt(39,33.8-i*.32,t),.33,0xa5a199);
  }
  for(let k=0;k<=24;k++) {
    const u=28+k*.5;
    beam(b,pt(u,43,floor),pt(u,44,peak-2.8),.13,0x8b6146);
  }
  for(const side of [-1,1]){
    const x=34+side*5.9;
    beam(b,pt(x,35,floor+.55),pt(x,35,floor+2.4),.94,0x192430);
    for(let k=0;k<3;k++) beam(b,pt(x-.36,34.52,floor+.7+k*.64),pt(x+.36,34.52,floor+.7+k*.64),.075,0x52606c);
    const brow=side<0?roof[0]:roof[2];
    for(let i=1;i<5;i++){
      const t=i/5;
      const q=brow.map((a,k)=>a+(roof[1][k]-a)*t);
      const r=roof[side<0?5:4].map((a,k)=>a+(k===0?-6*side*t:0));
      beam(b,q,r,.1,0x465765);
    }
  }
  beam(b,pt(27,33,peak-1.3),pt(41,33,peak-1.3),.16,steel);
  for(let u=27;u<=41;u+=2) {
    const y=peak-1.46;
    beam(b,pt(u-.26,32.7,y),pt(u+.26,32.7,y),.22,light,LAMP_TILE);
  }
  // Retractable glass enclosures and steel mullions. The eastmost block
  // projects farther toward the water than the other warehouse fronts.
  for(const [left,right,start] of [[.3,10,0],[10.3,20,0],[20.3,31,0],[31.3,41.5,0],[42,52,5.8],[52.3,61.6,5.8]]){
    const end=10.1;
    const high=grade((left+right)/2,start)+4.25;
    for(let k=0;k<4;k++){
      const a=left+(right-left)*k/4,c=left+(right-left)*(k+1)/4;
      const pane=[pt(a,start,high),pt(a,end,high-.72),pt(c,end,high-.72),pt(c,start,high)];
      face(b,pane,k%2?0x4e7885:0x395e6d);
      face(b,pane.reverse(),0x34424a);
      beam(b,pt(a,start,high),pt(a,end,high-.72),.115,steel);
      if(k%2===0) beam(b,at(a,end),pt(a,end,high-.72),.15,steel);
    }
    for(const t of [0,.5,1]) beam(b,pt(left,start+(end-start)*t,high-.72*t),pt(right,start+(end-start)*t,high-.72*t),.18,steel);
    beam(b,pt(right,start,high),pt(right,end,high-.72),.14,steel);
    beam(b,at(right,end),pt(right,end,high-.72),.16,steel);
    beam(b,pt(left,end,high-.9),pt(right,end,high-.9),.075,light,LAMP_TILE);
    for(let j=0;j<3;j++) {
      const u=left+(j+.5)*(right-left)/3;
      beam(b,pt(u,end-1,high-.65),pt(u,end-1,high-1.29),.035,steel);
      beam(b,pt(u-.17,end-1,high-1.3),pt(u+.17,end-1,high-1.3),.24,light,LAMP_TILE);
    }
    post([left,end,.96],[right,end,.96],.09,steel);
  }
  b.footDm=foot;
  return {eave:peak-.75};
}

export const trees=[[1,19],[11,29],[5,46],[18,49],[48,47],[61,41],[75,19],[91,37],[77,31],
    [1,55],[10,55],[23,55],[34,55],[47,55],[56,55],[68,55],[79,55],[91,55]];

// The plaza's lamp posts (plaza u, v). night.js lights them: plazaLampHeads.
export const PLAZA_LAMPS=[[-7,11],[3,14],[19,13],[32,14],[48,14],[62,14],[8,35],[23,44],[46,42],[73,43],[88,44],[68,26],[84,25]];
/** World [x, y, z] of each plaza lamp head (where its glow and pool go at night). */
export function plazaLampHeads(ground){
  return PLAZA_LAMPS.map(([u,v])=>{
    const [x,z]=plazaXZ(u+.67,v);
    const [bx,bz]=plazaXZ(u,v);
    return [x,ground.heightAt(bx,bz)+.28+5.0,z];
  });
}

// Street furniture shares the existing near-only, double-sided block batch.
// own: false leaves out the tree trunks and lamp posts (King Street's close-up brings its own).
export function plazaDetails(b,ground,{own=true}={}) {
  const {at,post,tape}=tools(b,ground);
  function disc(u,v,h,r,r2,rise,col,n=8,alt=col) {
    const centre=at(u,v,h);
    const point=(i,y,radius)=>[centre[0]+radius*Math.cos(i*2*Math.PI/n),centre[1]+y,centre[2]+radius*Math.sin(i*2*Math.PI/n)];
    for(let i=0;i<n;i++){
      const pts=[point(i,0,r),point(i+1,0,r),point(i+1,rise,r2)];
      if(r2) pts.push(point(i,rise,r2));
      face(b,pts,i%2?col:alt);
    }
  }
  for(const [i,ring] of beds.entries()){
    if(i<11) {
      for(let k=0;k<ring.length;k+=2) {
        const [a,c]=ring[k], [u,v]=ring[(k+1)%ring.length];
        post([a,c,.54],[u,v,.54],.17,wood);
      }
    }
  }
  if(own) for(const [i,[u,v]] of trees.entries()){
    const h=3.2+(i*7%5)*.29;
    post([u,v,.3],[u,v,h],.19,0x604533);
    for(const s of [-1,1]) {
      post([u,v,1.8],[u+s*.8,v,h-.4],.095,0x604533);
    }
  }
  for(let i=0;i<6;i++){
    const u=4+i*10;
    post([u-1.2,10.5,.35],[u+1.2,10.5,.35],.54,0x644230);
    post([u-1.2,10.5,.72],[u+1.2,10.5,.72],.38,0x547334);
    for(let k=-2;k<=2;k++) disc(u+k*.45,10.5,.83,.22,.09,.23,k%2?0xf5a333:0xce3852,5);
  }
  if(own) for(const [u,v] of PLAZA_LAMPS){
    post([u,v,0],[u,v,5],.11,steel);
    post([u,v,4.9],[u+.94,v,5.15],.13,steel);
    post([u+.4,v,4.93],[u+.94,v,5.07],.105,light,LAMP_TILE);
  }
  // Dark edge bands follow the curving pedestrian routes.
  for(const line of [[[15,11],[15,20],[19,27],[17,40],[22,46],[24,58]],
    [[29,11],[26,19],[29,32],[34,44],[33,58]],[[41,11],[34,21],[41,30],[41,44],[38,58]],
    [[58,11],[52,20],[72,24],[72,43],[66,52],[66,58]],
    [[67,6],[68,18],[86,27],[81,42],[87,54]]]){
    tape(smooth(line,2,false),.18,.09,0x938b80);
  }
  // Terrace seating faces the plaza. Leave aisles between each group.
  for(let i=0;i<18;i++){
    const [a,c,seat,,,umbrellas]=terraces[Math.floor(i/3)];
    const u=a+(c-a)*(.21+.29*(i%3)),v=umbrellas.some(x=>Math.abs(x-u)<.85)?12:8;

    post([u,v,.12],[u,v,.88],.115,steel);
    disc(u,v,.88,.65,.65,.09,wood,6);
    disc(u,v,.97,.65,0,0,0xe2be84,6);
    for(const s of [-1,1]){
      post([u+s*.88,v,.08],[u+s*.88,v,.57],.19,steel);
      post([u+s*.88,v-.17,.56],[u+s*.88,v+.17,.56],.42,seat);
      post([u+s*1.06,v-.2,.93],[u+s*1.06,v+.2,.93],.19,seat);
    }
  }
  for(const [,,,cloth,trim,umbrellas] of terraces) for(const u of umbrellas){
    post([u,12,.06],[u,12,3.15],.083,steel);
    disc(u,12,2.43,1.7,0,.68,cloth,7,trim);
    disc(u,12,2.27,1.7,1.7,.16,cloth,7);
  }
  // Yellow lounge chairs on the grass islands.
  for(const [u,v] of [[6,18],[8,18],[13,30],[14,36],[16,37],[5,45],[7,46]]){
    for(const s of [-.37,0,.37]){
      post([u+s,v-.94,.77],[u+s,v+.12,.7],.34,0xf9b92e);
      post([u+s,v+.12,.7],[u+s,v+.82,1.46],.34,0xf7c03d);
    }
  }
}

// Small plants and patio trim are culled with the rest of the street furniture.
export function gardenDetails(b,ground){
  const {at,post}=tools(b,ground);
  for(const [i,[a,c,seat,cloth,trim]] of terraces.entries()){
    // Retractable valances, inset timber privacy panels, side entrances.
    const bays=[5,13,4,6,15,5][i];
    const v=10.45+(i%3)*.19;
    for(let j=0;j<bays;j++){
      const u=a+(c-a)*j/bays,x=a+(c-a)*(j+1)/bays;
      const colour=i%3===1&&j%2?trim:cloth;
      face(b,[at(u,9.9,3.46),at(x,9.9,3.46),at(x,v,3.1),at(u,v,3.1)],colour);
      face(b,[at(u,v,3.1),at(x,v,3.1),at(x,v,2.84),at(u,v,2.84)],colour);
    }
    post([a,v,2.84],[c,v,2.84],.055,trim);
    for(const u of [a+.08,c-.08]){
      for(let k=0;k<6;k++){
        const z=7.6+.4*k;
        face(b,[at(u,z,.06),at(u,z+.34,.06),at(u,z+.34,1.36),at(u,z,1.36)],seat);
      }
      post([u,7.6,1.36],[u,10,1.36],.1,trim);
    }
    // Chalkboard and timber frame by the opening.
    const u=i%2?c-1.1:a+1.1;
    post([u-.36,10.5,.07],[u-.36,10.1,1.34],.08,wood);
    post([u+.36,10.5,.07],[u+.36,10.1,1.34],.08,wood);
    face(b,[at(u-.35,10.46,.27),at(u+.35,10.46,.27),at(u+.35,10.1,1.32),at(u-.35,10.1,1.32)],0x1d312f);
    for(let j=0;j<6;j++){
      const y=1.18-j*.13,z=10.17+j*.045,w=j%3===0?.16:.24;
      face(b,[at(u-w,z,y),at(u+w,z,y),at(u+w,z+.013,y-.034),at(u-w,z+.013,y-.034)],j?0xc5c8b2:trim);
    }
  }
}

// Three intersecting leaf sprays with a tilted upper layer. Vary elevation,
// pigment and orientation, while retaining clear paths between planting beds.
export function planting(b,ground,{crowns=true}={}){
  const {at}=tools(b,ground);
  const rand=sequence(284);
  function clump(u,v,h,r,rise,colour,grass=false){
    const angle=rand()*Math.PI, layers=grass||r<.35?2:3;
    const [x,y,z]=at(u,v,h);
    const tone=rgb(colour);
    for(let j=0;j<layers;j++){
      const a=angle+j*Math.PI/layers,dx=Math.cos(a),dz=Math.sin(a);
      const tile=grass?0:(j%2)*.5;
      const lean=grass?.17:j===2?.71:.24;
      const n=b.nv;
      for(const [s,t] of [[-1,0],[1,0],[1,1],[-1,1]]){
        const off=(t-.5)*lean*r*2;
        const c=tone.map(value=>Math.min(255,value*(t?1.6:.64)));
        b.vert(x+s*r*dx-dz*off,y+rise*(j===2&&!grass?.38+t*.49:t),z+s*r*dz+dx*off,
          c,tile+(s<0?.012:.488),(grass?0:.5)+(t?.488:.012));
      }
      b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
    }
  }
  if(crowns) for(const [i,[u,v]] of trees.entries()){
    const h=3.2+(i*7%5)*.29;
    for(let k=0;k<7;k++){
      const a=k*2.4+i,r=k===6?0:.65+rand()*.42;
      clump(u+r*Math.cos(a),v+r*Math.sin(a),h-1.54+k*.24,
        .91+rand()*.56,1.9+rand()*.82,[0x608738,0x88a446,0x568044,0x94b851][(i+k)%4]);
    }
  }
  for(const [i,ring] of beds.entries()){
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    const bloom=[0xe6bc4b,0xbc6890,0xf1eacb,0xac89b0][i%4];
    for(let x=Math.min(...xs);x<Math.max(...xs);x+=1.23)
      for(let z=Math.min(...zs);z<Math.max(...zs);z+=1.23){
        const u=x+rand()*.74,v=z+rand()*.73;
        let inside=false;
        for(let k=0;k<ring.length;k++){
          const [a,c]=ring[k],[d,e]=ring[(k+1)%ring.length];
          if((v<c)!==(v<e)&&u<a+(d-a)*(v-c)/(e-c)) inside=!inside;
        }
        if(!inside || (i<3 && rand()<.72)) continue;
        const grass=rand()<.36;
        const r=.48+rand()*.54;
        const colour=grass?0xc2b764:[0x607a35,0x7b9a41,0x426e38,0x8ba340][(Math.floor(u/3)+i+32)%4];
        clump(u,v,.39,r,grass?.54+rand()*.46:r*1.23,colour,grass);
        if(!grass&&rand()<.32) clump(u,v,.51+r*.6,.29,.32,bloom);
      }
  }
}
