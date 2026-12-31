import {profiles} from './site-profiles.js';
import {addPitchedRoof,pitchedRoof,T} from './building-kit.js';
import {face,rgb} from './landmark-mesh.js';
import {elevation,eachWall,lid,trim,iron,slate} from './site-mesh.js';
import {uptownBlock} from './uptown-blocks.js';

const schools=new Set(['sjhs','malachy','primary','academy','campus']);
const blocks=new Set(['irving','bank','merchants','canada','office','low','wharf']);
export function siteProfile({outer,minX,minZ,maxX,maxZ},item){
  const profile=profiles[[Math.round(minX*10),Math.round(minZ*10),outer.length].join('/')];
  if(profile && profile[2]===Math.round(maxX*10) && profile[3]===Math.round(maxZ*10))return profile;
  const fallback=item.institution||item.osmInstitution;
  if(fallback)return [fallback,Math.abs(Math.round(minX*10+minZ*7))%997];
}

// Search inside the outline for a square belfry. The circumscribed disc
// must clear all walls, including courtyards and indentations.
export function room(x,z,ring){
  let inside=false,d=Infinity;
  for(let i=0;i<ring.length;i++){
    const [a,b]=ring[i],[c,e]=ring[(i+1)%ring.length];
    if((b>z)!==(e>z)&&x<a+(c-a)*(z-b)/(e-b))inside=!inside;
    const u=c-a,v=e-b,t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v||1)));
    d=Math.min(d,(x-a-t*u)**2+(z-b-t*v)**2);
  }
  return (inside?1:-1)*Math.sqrt(d);
}
function belfry(b,pre,entry,kind,eave,top,col){
  const {outer,holes}=pre;
  const cathedral=kind==='cathedral',stone=kind==='stone';
  const size=cathedral?5.2:stone?4.6:3.5;
  let best=0,centre,r;
  for(let d=3;d<26;d+=1)for(const u of [0,-3,3,-6,6,-10,10]){
    const p=entry.point(entry.length/2+u,-d);
    const radius=Math.min(size,room(...p,outer)*.69,...holes.map(h=>-room(...p,h)*.69));
    const score=radius-.085*d-.065*Math.abs(u);
    if(radius>1.5&&score>best){best=score;centre=p;r=radius;}
  }
  if(!centre)return;
  const start=entry.length/2, from=entry.point(start,0), to=entry.point(start+1,0);
  const frame=elevation(b,centre,[centre[0]+to[0]-from[0],centre[1]+to[1]-from[1]]);
  const square=s=>[[-s,s],[s,s],[s,-s],[-s,-s]].map(p=>frame.point(...p));
  const cap=stone?top-1.1:eave+(top-eave)*(cathedral ? .49 : .57);
  const base=cap-Math.min(6,(cap-eave)*.72);
  eachWall(b,square(r),({plane,box,arch,masonry})=>{
    masonry(0,eave-.3,cap,col,true);
    if(cathedral){
      for(const a of [.14,2*r-.78])box(a,a+.64,-.1,.47,eave,cap,0x938675);
      for(const y of [eave+5.2,base-1.05])box(0,2*r,-.09,.22,y,y+.26,trim);
      for(const x of [.64*r,1.36*r]){
        const y=base-3.5;
        plane(x-.98,x+.98,.05,eave+6,y,iron);
        arch(x,.98,y,1.62,.07,trim,0x37414a);
        plane(x-.08,x+.08,.1,eave+6,y+1.4,trim);
      }
    }
    for(const y of [base-.3,cap-.46])box(-.12,2*r+.12,-.1,.14,y,y+.28,trim);
    for(const x of [.12,2*r-.32])box(x,x+.2,-.08,.09,eave,cap,0xaa9882);
    for(const x of [.65*r,1.35*r]){
      const h=cap-1.32;
      plane(x-.23*r,x+.23*r,.04,base+.25,h,iron);
      arch(x,.23*r,h,.78,.06,trim,iron);
      for(let j=1;j<6;j++)plane(x-.22*r,x+.22*r,.09,base+j*(h-base)/6,base+j*(h-base)/6+.078,slate);
    }
    if(stone)for(let j=0;j<5;j++)box(j*r*.4,j*r*.4+.23*r,-.43,.04,cap,top,col);
  });
  lid(b,square(r),cap,slate);
  if(!stone){
    const pt=i=>frame.at(r*.98*Math.cos(i*Math.PI/4),r*.98*Math.sin(i*Math.PI/4),cap);
    for(let i=0;i<8;i++)face(b,[pt(i+1),pt(i),frame.at(0,0,top)],i%2?0x42766d:0x568b7b);
    for(const [x,z] of square(.83*r)){
      const topPoint=[x,cap+r*.87,z];
      for(let i=0;i<4;i++){
        const pt=j=>[x+.42*Math.cos(j*Math.PI/2),cap,z+.42*Math.sin(j*Math.PI/2)];
        face(b,[pt(i+1),pt(i),topPoint],trim);
      }
    }
  }
  return {pts:new Float32Array(square(r).flat()),base:pre.base,top:cap};
}

function portal(w,y,h,school,accent,classic){
  const {length:L,box,plane,door,panel}=w,x=L/2,a=Math.min(L*.42,classic?4:2.84);
  const t=y+Math.min(4.65,h*.88);
  box(x-a,x+a,-.19,-.103,y,t,classic?trim:accent);
  plane(x-.73*a,x+.73*a,-.078,y,t-.29,iron);
  door(x,y,Math.min(1.35,a*.65),Math.min(2.65,(t-y)*.8),-.07);
  for(const s of [-1,1]){
    const u=x+s*a*.85;
    box(u-.14,u+.14,-.15,-.009,y,t,trim);
  }
  if(school){
    box(x-a,x+a,-.19,-.012,t-.48,t-.24,accent);
    for(let j=-2;j<=2;j++){
      const u=x+j*.26*a;
      plane(u-.095*a,u+.095*a,-.075,t-.96,t-.5,0x7195a2);
    }
  }else{
    panel([[x-a,-.09,t],[x+a,-.09,t],[x,-.09,t+Math.min(1.1,h*.11)]],trim);
    if(h>6){
      const r=Math.min(a*.48,h*.118),v=y+h*.71;
      for(let i=0;i<12;i++){
        const pt=(j,d)=>[x+d*Math.cos(j*Math.PI/6),-.05,v+d*Math.sin(j*Math.PI/6)];
        panel([pt(i,r),pt(i+1,r),[x,-.05,v]],trim);
        panel([pt(i+.1,r*.81),pt(i+.9,r*.81),[x,-.05,v]].map(([x,,z])=>[x,-.04,z]),i%2?0x306479:0x743742);
      }
    }
  }
}

export function institution(b,pre,item,profile,near,height){
  const [kind,seed]=profile;
  if(blocks.has(kind))return uptownBlock(b,pre,kind);
  const {outer,holes,bottom,base,top}=pre;
  const school=schools.has(kind), classic=['academy','sjhs','malachy'].includes(kind);
  const tower=['cathedral','stone','spire'].includes(kind),hall=kind==='hall';
  const palette=school?[0xb76846,0xa35439,0xc09068,0x9e4435,0xd2ad7d]:[0x945145,0xd8c6ae,0xa46a47,0xbc9c7a,0xad5849];
  const col=({stone:0x887965,cathedral:0x938979,sjhs:0x9a4937,malachy:0xa7553a})[kind]||palette[seed%5];
  const accent=[0x18555f,0x9d382d,0x3a536e,0x355e43,0xbd773a][Math.floor(seed/5)%5];
  let entry,score=-Infinity,grade=bottom;
  eachWall(b,outer,w=>{
    const L=w.length;
    if(L<2.5)return;
    const p=w.point(L/2,0),r=near(...p);
    const f=w.point(L/2,1);
    const facing=r?((f[0]-p[0])*(r.x-p[0])+(f[1]-p[1])*(r.z-p[1]))/(r.dist||1):0;
    const weight=kind==='cathedral'?-Math.hypot(p[0]-240,p[1]+932):
      kind==='sjhs'?-Math.hypot(p[0]+69,p[1]-66)+Math.min(L,10):
      Math.min(14,L)*2+30*facing-(r?.dist??120)*.34;
    if(weight>score){entry=w;grade=Math.max(bottom,height(...p)+.17);score=weight;}
  });
  const cap=tower&&kind!=='cathedral'?bottom+(top-bottom)*.64:top;
  const pitched=!school&&!hall||item.r==='g'||item.r==='p';
  const ridge=pitched&&!holes.length&&pitchedRoof(outer,item.r==='p'?'p':'g',{
    top:cap,bottom,st:{},measured:true,riseM:Math.min((item.q||57)/10,(cap-bottom)*.36)});
  const eave=ridge?ridge.eave:cap, floors=Math.max(1,Math.round((eave-grade)/(classic?4.2:3.9)));
  const storey=(eave-grade)/floors;
  let budget=classic?170:school?118:65;
  function draw(w){
    const {length:L,point,plane,panel,box,arch}=w;
    const front=entry&&Math.hypot(...point(0,0).map((v,i)=>v-entry.point(0,0)[i]))<.01;
    const inset=L>2.45?-.19:0;
    w.masonry(inset,bottom,eave,col,tower||kind==='basilica');
    if(inset){
      for(const u of [0,L]){
        const a=[[u,inset,bottom],[u,0,bottom],[u,0,eave],[u,inset,eave]];
        panel(u?a.reverse():a,col);
      }
      panel([[0,inset,eave],[0,0,eave],[L,0,eave],[L,inset,eave]],col);
    }
    if(ridge){
      const cuts=[0,L];
      for(const f of ridge.creases){
        const a=f(point(0,0)),d=f(point(L,0));
        if(a*d<0)cuts.push(L*a/(a-d));
      }
      cuts.sort((a,b)=>a-b);
      for(let j=1;j<cuts.length;j++){
        const a=cuts[j-1],d=cuts[j];
        panel([[a,0,eave],[d,0,eave],[d,0,ridge.y(point(d,0))],[a,0,ridge.y(point(a,0))]],col);
      }
    }
    if(!inset)return;
    const y=front?grade:Math.max(bottom,height(...point(L/2,0))+.12);
    const h=eave-y;
    if(h<2.35)return;
    plane(0,L,-.145,eave-.33,eave-.08,classic||tower?trim:slate);
    plane(0,L,-.135,bottom,y+.38,0x75695f);
    if(front)portal(w,y,h,school,accent,classic);
    if(classic){
      for(const t of [eave-.63,grade+storey])box(.05,L-.05,-.19,-.005,t-.17,t,trim);
      if(front&&L>8){
        const x=L/2;
        for(const u of [x-3.84,x+3.42])box(u,u+.42,-.19,-.01,y,eave,trim);
        if(kind==='sjhs'||kind==='malachy'){
          const red=kind==='sjhs'?0x952d32:0x295c45;
          box(x-3.4,x+3.4,-.19,-.093,y+4.32,eave-.6,trim);
          for(const j of [-1,0,1]){
            const u=x+1.89*j;
            plane(u-.78,u+.78,-.083,y+5.12,eave-1.4,iron);
            for(let k=1;k<floors;k++){
              const lo=Math.max(y+5.25,y+k*storey+.4),hi=Math.min(eave-1.55,y+(k+1)*storey-.55);
              if(hi<=lo)continue;
              plane(u-.69,u+.69,-.064,lo,hi,0x476473);
              plane(u-.047,u+.047,-.051,lo,hi,trim);
              plane(u-.69,u+.69,-.051,hi-.67,hi-.59,trim);
            }
          }
          box(x-3.2,x+3.2,-.1,-.021,y+4.3,y+5.07,red);
          for(const u of [x-3.1,x+2.9])box(u,u+.2,-.12,-.035,y+5.1,eave-.65,0xede0bf);
        }
        panel([[x-3.6,-.025,eave-.68],[x+3.6,-.025,eave-.68],[x,-.025,eave+.76]],trim);
      }
    }
    const n=Math.max(1,Math.floor(L/(school?3.2+seed%4*.18:4.2)));
    if(!front&&budget<=0){
      plane(.12,L-.12,-.14,y+.43,eave-.38,col,school?T.brick:T.masonry,n,school?floors:1);
      return;
    }
    for(let j=0;j<n;j++){
      const x=(j+.5)*L/n;
      if(school){
        const r=Math.min(1.41,L/n*.395);
        for(let k=0;k<floors;k++){
          if(front&&Math.abs(x-L/2)<4.6&&(k===0||storey*k<4.6||kind==='sjhs'||kind==='malachy'))continue;
          const v=grade+k*storey+.86,t=grade+(k+1)*storey-.62;
          if(t<y+.7||t<v+.35)continue;
          const lo=Math.max(y+.45,v);
          plane(x-r,x+r,-.145,lo,t,iron);
          plane(x-r+.087,x+r-.087,-.123,lo+.1,t-.1,(j+k+seed)%3?0x557080:0x8295a0);
          plane(x-.043,x+.043,-.102,lo,t,trim);
          plane(x-r,x+r,-.097,t-.48,t-.4,iron);
          plane(x-r-.09,x+r+.09,-.073,lo-.14,lo,classic?trim:accent);
          budget--;
        }
        if(classic&&L>5)box(x-r-.22,x-r-.05,-.195,-.04,y+.5,eave-.4,0x844130);
      }else{
        if(front&&Math.abs(x-L/2)<4.35)continue;
        const r=Math.min(.88,L/n*.29),v=y+h*.23,t=eave-h*.27;
        plane(x-r,x+r,-.155,v,t,iron);
        plane(x-r+.09,x+r-.09,-.134,v+.12,t,0x44596c);
        if(!hall)arch(x,r,t,h*.145,-.124,0xbba27c,0x36495a,6);
        plane(x-.055,x+.055,-.103,v,t,trim);
        plane(x-r,x+r,-.095,t-.52,t-.42,trim);
        plane(x-r-.12,x+r+.12,-.07,v-.17,v,trim);
        if(tower||kind==='basilica')box(x-r-.31,x-r-.11,-.19,-.01,y,eave-.4,trim);
        budget--;
      }
    }
  }
  eachWall(b,outer,draw);
  for(const ring of holes)eachWall(b,ring,w=>w.plane(0,w.length,0,bottom,eave,col,T.brick,Math.ceil(w.length/4),floors));
  if(ridge)addPitchedRoof(b,outer,ridge,rgb(item.c??slate),T.shingle);
  else lid(b,outer,eave,slate,holes);
  const shadows=[{pts:new Float32Array(outer.flat()),base,top:eave}];
  if(entry&&tower){
    const bell=belfry(b,pre,entry,kind,eave,kind==='cathedral'?grade+70.1:top,col);
    if(bell)shadows.push(bell);
  }
  return {eave,shadows};
}
