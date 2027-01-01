import {sequence} from './market-materials.js';
// West inlet. Visual fit to the Gathering Space overhead and harbour photos.
// Local u increases inland. Leave the tidal mesh and lidar grid untouched.
import {plazaUV,plazaXZ} from './market-plaza.js';
import {face,rgb,beam} from './landmark-mesh.js';

function point(u,v,h){
  const [x,z]=plazaXZ(u,v);
  return [x,h,z];
}
function level(ground,u,v){return ground.heightAt(...plazaXZ(u,v));}
function crest(ground){return level(ground,-10,30)+.47;}

// deep: how far the outer faces run down (the close-up cuts the map's shore away under its own steps).
export function shore(b,ground,{deep=2}={}){
  const old=b.footDm;
  b.footDm=0;
  const top=crest(ground);
  const stone=0xc3b8a7,edge=0x83796e;
  // Broad landing and four short flights. Use a single datum across each
  // tread, even where the coarse terrain slopes across the staircase.
  let x=-10;
  for(let i=0;i<32;i++){
    const y=top-i*.171;
    const end=x-(i===0?5:i%8===0?1.65:.71);
    const w=i%8===0?2.95:2.25;
    const a=point(x,30-w,y),c=point(x,30+w,y);
    const d=point(end,30+w,y),e=point(end,30-w,y);
    face(b,[a,e,d,c],i%8?stone:0xd4c7ac);
    const sill=y-(i===31||i%8===0?deep:.18);
    face(b,[e,point(end,30-w,sill),point(end,30+w,sill),d],edge);
    for(const [p,q] of [[a,e],[d,c]]) face(b,[q,[q[0],y-deep,q[2]],[p[0],y-deep,p[2]],p],edge);
    x=end;
  }
  // Arc-shaped sandstone seating, a landing and contrasting coping.
  for(const s of [-1,1]){
    const centre=s<0?13:46;
    const arc=(r,i,h)=>{
      const t=i*Math.PI/36;
      return point(-11-Math.cos(t)*r,centre-s*Math.sin(t)*r,h);
    };
    for(let k=0;k<6;k++){
      const r=4+k*1.32,h=top+.27-k*.14;
      for(let i=0;i<18;i++){
        const row=(p,col)=>face(b,s<0?p:p.reverse(),col);
        row([arc(k?r:0,i,h),arc(r+1.32,i,h),arc(r+1.32,i+1,h),...(k?[arc(r,i+1,h)]:[])],k%2?0xcfae8a:0xdcbf9d);
        row([arc(r+1.32,i,h),arc(r+1.32,i,h-(k===5?deep:.15)),arc(r+1.32,i+1,h-(k===5?deep:.15)),arc(r+1.32,i+1,h)],0x907961);
      }
    }
  }
  b.footDm=old;
}

// Irregular granite armour, anchored individually so that lower stones are
// naturally submerged. Detail shares one material with the planting.
export function rockGarden(b,ground){
  const rand=sequence(5073);
  const colours=[0xb7afa1,0x999c97,0xa7a08d,0x8e8580,0x8d9592,0xd2bd9f,0x797c76];
  function rock(u,v,r){
    const y=level(ground,u,v);
    if(ground.levelAt?.(...plazaXZ(u,v))!=null) return;
    const tint=rgb(colours[Math.floor(rand()*colours.length)]);
    const wet=Math.max(0,Math.min(1,(2.9-y)*.51));
    const n=b.nv,turn=rand()*6.28,h=r*(.25+rand()*.53),squash=.58+rand()*.62;
    const sides=r>1.16?6:r>.8?4:3,lean=rand()*.5-.25;
    function vertex(x,z,dy,light,uvScale){
      const col=tint.map((c,i)=>Math.min(255,c*light*(1-wet*[.63,.54,.58][i])));
      b.vert(...point(u+x,v+z,y+dy),col,.75+uvScale*x/r,.25+uvScale*z/r);
    }
    for(let i=0;i<sides;i++){
      const a=turn+(i+rand()*.36)*Math.PI*2/sides,rad=r*(.91+rand()*.31);
      const dx=Math.cos(a)*rad,dz=Math.sin(a)*rad*squash;
      const inset=.33+rand()*.38;
      vertex(dx,dz,-.39*r,.28,.154);
      vertex(dx*inset+lean*r,dz*inset,h*(.39+rand()*.48),.85+rand()*.51,.103);
    }
    const cap=n+sides*2;
    vertex(lean*r,0,h,1.36,.03);
    for(let i=0;i<sides;i++){
      const a=n+i*2,d=n+((i+1)%sides)*2;
      b.tri(a,a+1,d); b.tri(d,a+1,d+1); b.tri(a+1,cap,d+1);
    }
  }
  // A broken belt of large stones with smaller scree in the intertidal gaps.
  for(let u=-45;u< -13;u+=1.38) for(let v=10;v<51;v+=1.35){
    const x=u+rand()*1.21,z=v+rand()*1.23;
    const gap=Math.abs(z-30);
    if(gap<2.82) continue;
    if(x< -34+rand()*3 && gap<9+rand()*3) {
      if(gap<4.8 && x> -42) rock(x,z,.35+rand()*.52);
      continue;
    }
    if(Math.hypot(x+11,z-(z<30?13:46))<12.5) continue;
    const r=.51+rand()**.7*1.11;
    rock(x,z,Math.min(r,gap-2.2));
    if(rand()<.23) rock(x-.73,z+(z<30?-.6:.6),.29+rand()*.45);
  }
}

// Limit treatment to the two surveyed wall runs directly bracketing the slip.
export function slipEdge(name,a,c){
  if(name!=='Market Square east' && name!=='Pugsley wharf') return false;
  const [u,v]=plazaUV(...a),[x,z]=plazaUV(...c);
  return Math.min(u,x)<-25 && Math.max(u,x)>-82 && Math.min(v,z)>10 && Math.max(v,z)<54;
}

// Coping and timber piles on the slip's own walls only (edges: {name, a, c, y}). Every other quay
// wall gets just the tidal concrete (market-materials.js quayMaterial).
export function coping(b,edges){
  for(const {name,a,c,y} of edges){
    if(!slipEdge(name,a,c)) continue;
    const len=Math.hypot(a[0]-c[0],a[1]-c[1]);
    const pt=(t,h)=>[a[0]+t*(c[0]-a[0]),y+h,a[1]+t*(c[1]-a[1])];
    beam(b,pt(0,-.08),pt(1,-.08),.41,0xc9bda6);
    const count=Math.floor(len/6);
    for(let j=0;j<count;j++){
      const t=(j+.5)/count;
      beam(b,pt(t,-.22),pt(t,-4.65),.32,0x54483c);
      for(const h of [-.68,-3.94]) beam(b,pt(t-.22/len,h),pt(t+.22/len,h),.37,0x383b39);
    }
  }
}
