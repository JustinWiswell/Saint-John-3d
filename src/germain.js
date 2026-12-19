// Germain Street, Saint John. NB Register 304 (Trinity), 290 (St Andrews
// Kirk) and Canadian Register 9094 (former Baptist church). The profiles are
// visual estimates. Keep the surveyed envelope, elevation and collision data.
import {ShapeUtils,Vector2} from 'three';
import {face,beam,rgb} from './landmark-mesh.js';
import {T} from './building-kit.js';

const sites=[
  {id:'trinity',origin:[13.924,-252.606],count:34,anchors:[[15.2,-247.5],[24.6,-231.4],[97.4,-250.5],[103.6,-255.1]]},
  {id:'kirk',origin:[29.006,-83.576],count:16,anchors:[[29.2,-82.9],[34.8,-60.5],[77.9,-79.8],[67.9,-93.3]]},
  {id:'baptist',origin:[62.882,98.929],count:22,anchors:[[73,139.4],[105.9,131.1],[98.2,99.6],[93.9,100.7]]}
];
export function germainSite({outer,holes,minX,minZ,maxZ}){
  if(minX<15||minX>66||minZ< -271||maxZ>140||holes.length) return;
  return sites.find(s=>s.count===outer.length&&s.anchors.every(([x,z])=>
    outer.some(([a,c])=>Math.hypot(x-a,z-c)<.12)));
}

const slate=0x424853,trim=0xd6c4a5,iron=0x363338,glass=0x26384c,oak=0x712d24;
const copper=0x458875,verdigris=0x74b3a2;
export function church(b,pre,site){
  const {outer,base,bottom,top}=pre;
  const trinity=site.id==='trinity',kirk=site.id==='kirk',brick=site.id==='baptist';
  const stone=trinity?0xa1998e:kirk?0x876e61:0xb95c45;
  const eave=brick?11.4:trinity?12.4:12.7;
  const shadows=[{pts:new Float32Array(outer.flat()),base,top:base+eave}];
  const [ox,oz]=site.origin,s=1/Math.sqrt(17);
  // x runs into the church, z to the right as seen from Germain.
  const pt=(x,z,h)=>[ox+(4*x+z)*s,base+h,oz+(4*z-x)*s];
  const panel=(pts,col)=>face(b,pts,col);
  const line=(a,c,w,col,t)=>beam(b,a,c,w,col,t);
  const rect=(p,l,r,h,H,d,col)=>panel([p(l,h,d),p(r,h,d),p(r,H,d),p(l,H,d)],col);
  function plane(x,z,i=0){
    const a=[-1,0,1,0][i],c=[0,1,0,-1][i];
    return (u,h,d=0)=>pt(x+a*d+c*u,z+c*d-a*u,h);
  }
  // Sample just the windowless quarter of the existing masonry tile.
  // Widen the courses for ashlar, keep them fine for brick.
  function wall(p,w,y,H,col){
    const count=Math.ceil(w/(brick?1.5:3.4));
    for(let j=0;j<count;j++){
      const m=b.nv;
      for(const [t,h] of [[0,y],[1,y],[1,H],[0,H]]){
        const pos=p(w*((j+t)/count-.5),h);
        b.vert(...pos,rgb(col),.025+t*.25,h/(brick?5:13),T.brick);
      }
      b.tri(m,m+1,m+2); b.tri(m,m+2,m+3);
    }
  }
  // The full outline includes the annexes and polygonal chancel.
  const n=b.nv;
  for(const [x,z] of outer) b.vert(x,base+eave,z,rgb(slate),0,0,T.plain);
  for(const [i,j,k] of ShapeUtils.triangulateShape(outer.map(p=>new Vector2(...p)),[]))
    b.tri(n+i,n+k,n+j);
  for(let i=0;i<outer.length;i++){
    const [x,z]=outer[i],[u,v]=outer[(i+1)%outer.length];
    const L=Math.hypot(u-x,v-z);
    if(L<.01) continue;
    const side=(t,h)=>[x+(u-x)*(.5+t/L),base+h,z+(v-z)*(.5+t/L)];
    wall(side,L,bottom-base,eave,!trinity&&x>ox+14?0x994b39:stone);
    if(L<=1) continue;
    line([x,base+eave,z],[u,base+eave,v],.25,trim);
    const dx=(z-v)*.06/L,dz=(u-x)*.06/L;
    for(const [h,col] of [[eave-.38,iron],[3.35,trim]]){
      const y=base+h;
      panel([[x+dx,y,z+dz],[u+dx,y,v+dz],[u+dx,y+.14,v+dz],[x+dx,y+.14,z+dz]],col);
    }
  }

  function gable(x,end,l,r,h,H,col){
    const mid=(l+r)/2;
    for(const [a,d] of [[l,mid],[mid,r]]){
      const y=a===mid?H:h,Y=d===mid?H:h;
      panel([pt(x,a,y),pt(x,d,Y),pt(end,d,Y),pt(end,a,y)],slate);
      line(pt(x,a,y),pt(x,d,Y),.32,trim);
      for(let j=x+2;j<end;j+=2.5)
        panel([pt(j,a,y+.05),pt(j,d,Y+.05),pt(j+.08,d,Y+.05),pt(j+.08,a,y+.05)],0x676e76);
    }
    panel([pt(x,l,h),pt(x,r,h),pt(x,mid,H)],col);
    panel([pt(end,r,h),pt(end,l,h),pt(end,mid,H)],col);
    line(pt(x,mid,H),pt(end,mid,H),.22,iron);
  }
  function arch(p,u,lo,hi,w,d,col,border){
    const r=w/2,y=hi-w*.74;
    const path=[[u-r,lo],[u+r,lo]];
    const steps=w<2?6:10;
    for(let j=0;j<=steps;j++){
      const t=j*2/steps-1;
      path.push([u-r*t,y+(hi-y)*(1-Math.abs(t))**.68]);
    }
    const ring=path.map(([a,h])=>p(a,h,d));
    panel(ring,col);
    const edge=path.map(([a,h])=>p(u+(a-u)*1.16,h+.09*(h-lo)/(hi-lo),d-.024));
    for(let j=1;j<ring.length;j++) panel([ring[j],edge[j],edge[(j+1)%ring.length],ring[(j+1)%ring.length]],border);
    rect(p,u-r-.1,u+r+.1,lo-.14,lo+.04,d+.03,border);
  }
  function round(p,u,h,r,d,col,border,N=16){
    const q=(i,R)=>p(u+R*Math.cos(i*2*Math.PI/N),h+R*Math.sin(i*2*Math.PI/N),d);
    panel(Array.from({length:N},(_,j)=>q(j,r)),col);
    for(let j=0;j<N;j++) panel([q(j,r),q(j,r*1.12),q(j+1,r*1.12),q(j+1,r)],border);
  }
  function lights(p,u,y,H,w,num,d){
    arch(p,u,y,H,w,d,iron,trim);
    for(let j=0;j<num;j++){
      const a=(j+.5)/num-.5;
      arch(p,u+a*w*.92,y+.22,H-w*(.32+Math.abs(a)*.58),w*.76/num,d+.07,
        [0x35516a,0x553a4b,0x396175][j%3],0xb9a68d);
    }
    round(p,u,H-w*.23,w*.113,d+.1,glass,trim);
    for(let j=0;j<6;j++){
      const a=j*Math.PI/3;
      round(p,u+w*.077*Math.cos(a),H-w*.23+w*.077*Math.sin(a),w*.031,d+.14,0x6a8496,trim,8);
    }
  }
  function door(p,u,y,w,h){
    arch(p,u,y,y+h,w+.4,.19,iron,trim);
    arch(p,u,y+.04,y+h-.47,w,.27,oak,0x967357);
    rect(p,u-.04,u+.04,y,y+h-.59,.32,iron);
    for(const a of [-1,1]) for(const t of [.67,1.95])
      rect(p,u+a*w*.25-w*.18,u+a*w*.25+w*.18,y+t,y+t+.075,.33,iron);
  }
  function spire(x,z,r,y,h,N,col){
    const q=(j,R,H)=>pt(x+R*Math.cos((j+.5)*2*Math.PI/N),z+R*Math.sin((j+.5)*2*Math.PI/N),H);
    for(let j=0;j<N;j++){
      const a=q(j,r,y),c=q(j+1,r,y),k=pt(x,z,h);
      panel([c,a,k],j%2?col:col===copper?verdigris:slate);
      if(r>1.2) line(a,k,.075,col===copper?verdigris:iron);
    }
  }
  function tower(x,z,w,H,tall){
    const r=w/2;
    const ring=[[x-r,z-r],[x-r,z+r],[x+r,z+r],[x+r,z-r]].map(([u,v])=>{const [a,,c]=pt(u,v,0);return [a,c]});
    shadows.push({pts:new Float32Array(ring.flat()),base,top:base+H});
    for(let i=0;i<4;i++){
      const p=plane(x,z,i),at=(a,h,d=0)=>p(a,h,r+d);
      wall(at,w,eave-.1,H,stone);
      for(const y of [eave+.22,H-7,H-.4,H]) line(at(-r,y),at(r,y),.31,trim);
      for(const j of [-1,1]){
        line(at(j*(r-.22),eave),at(j*(r-.22),H),.46,stone);
        if(tall){
          arch(at,j*1.02,H-6.5,H-1,1.68,.08,iron,trim);
          for(let k=0;k<9;k++) rect(at,j*1.02-.73,j*1.02+.73,H-6.15+k*.43,H-6+k*.43,.12,0x545055);
        }
      }
      if(i===0||i===1||i===3) arch(at,0,5,11.45,1.55,.44,glass,trim);
      if(i===0){
        for(const sign of [-1,1]){
          const t=sign*(r-.31);
          line(at(t,.3,.27),at(t,eave+.36,.27),.52,stone);
          for(const h of [3.31,8.66,eave]) line(at(t-.35,h,.32),at(t+.35,h,.32),.26,trim);
        }
        if(!tall) for(const t of [-.83,.83]) arch(at,t,13,15.81,1.14,.15,glass,trim);
      }
      if(tall&&trinity){
        panel([at(-r,H),at(r,H),at(0,H+5)],copper);
        for(const j of [-1,1]) line(at(j*r,H),at(0,H+5),.19,verdigris);
        round(at,0,H+1.86,1.29,.09,0xede5cc,iron,24);
        for(let j=0;j<12;j++){
          const t=j*Math.PI/6;
          const tick=(r,a)=>at(r*Math.cos(t+a),H+1.86+r*Math.sin(t+a),.12);
          panel([tick(1,-.045),tick(1.22,-.045),tick(1.22,.045),tick(1,.045)],iron);
        }
        line(at(-.66,H+2.24,.14),at(0,H+1.86,.14),.11,iron);
        line(at(0,H+1.86,.14),at(.9,H+2.37,.14),.08,iron);
      }
    }
    if(!tall){spire(x,z,r*1.43,H,H+5,4,slate);return;}
    for(const a of [-1,1]) for(const c of [-1,1])
      spire(x+a*(r-.38),z+c*(r-.38),.46,H,H+4.6,4,copper);
    const tip=top-base;
    spire(x,z,r*1.055,H,tip-1.6,8,copper);
    line(pt(x,z,tip-1.68),pt(x,z,tip-.14),.105,iron);
    line(pt(x,z-.8,tip-.56),pt(x,z+.8,tip-.56),.13,0xc7a152);
  }
  if(brick){
    gable(3.85,29.6,6.7,17.2,eave,16.6,stone);
    gable(.46,33.6,21.1,41.4,eave,14.1,0x904837);
    const p=plane(3.58,12.1);
    for(const u of [-3.4,-1.7,0,1.7,3.4]){
      arch(p,u,4,6.7,1.11,.22,glass,trim);
      arch(p,u,7.51,11.15,1.19,.22,glass,trim);
    }
    round(p,0,13,1.04,.12,glass,trim);
    door(plane(1.82,19.1),0,2.42,1.82,4.5);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      const front=(u,y,d=0)=>pt(5.7-(3+d)*Math.cos(a)+u*Math.sin(a),
        3.44+(3+d)*Math.sin(a)+u*Math.cos(a),y);
      wall(front,2.49,2,14,stone);
      for(const y of [3.5,7.2,11.65,14]) line(front(-1.25,y),front(1.25,y),.17,trim);
      for(const y of [4,7.65,12.04]) arch(front,0,y,y+(y>12?1.65:2.75),1.1,.39,glass,trim);
    }
    spire(5.7,3.44,3.28,14,top-base-.05,8,slate);
    for(const side of [0,2]){
      const p=side===0?plane(.18,31.2):plane(33.97,26,2);
      for(let j=-4;j<=4;j++) for(const y of [3.4,7.46])
        arch(p,j*2.24,y,y+3.23,1.17,.26,glass,trim);
    }
  } else {
    const l=trinity?5.35:7.45,r=trinity?16.78:17.33;
    const front=trinity?.01:4.07,mid=(l+r)/2;
    const p=plane(front,mid);
    gable(front,trinity?48:40,l,r,eave,21.5,stone);
    if(trinity){
      gable(48.4,87.3,6.3,18.9,eave,16.5,stone);
      tower(8.82,19.59,7.08,26.2,true);
      door(p,0,.59,2.92,5.54);
      lights(p,0,6.35,18.36,7.42,3,.19);
      for(const z of [5.88,16.21]) spire(.59,z,.52,eave,16.37,4,slate);
    }else{
      tower(3.36,4.03,6.54,25.3,true);
      tower(3.41,20.61,6.24,16.26,false);
      for(const u of [-2.68,0,2.68]) door(p,u,.37,1.85,4.85);
      lights(p,0,5.82,18.72,7.78,5,.19);
    }
    for(let j=0;j<3;j++){
      const h=(trinity?.56:.36)-j*.14,d=.38+j*.34;
      const w=trinity?2.32:4.2;
      rect(p,-w,w,h-.18,h,d+.34,stone);
      panel([p(-w,h,d),p(w,h,d),p(w,h,d+.34),p(-w,h,d+.34)],trim);
    }
    for(const u of [l-mid+.26,r-mid-.26]) line(p(u,.35),p(u,eave+.42),.55,stone);
    for(const u of trinity?[0]:[-2.68,0,2.68]){
      const w=trinity?2.4:1.34,y=trinity?4.56:4.22,h=trinity?7.3:5.68;
      panel([p(u-w,y,.37),p(u+w,y,.37),p(u,h,.37)],stone);
      for(const a of [-1,1]) line(p(u+a*w,y,.56),p(u,h,.56),.21,trim);
      round(p,u,y+(h-y)*.31,w*.18,.41,iron,trim,10);
    }
    round(p,0,19.33,.46,.18,iron,trim);
    line(p(0,21.3),p(0,22.9),.14,iron);
    line(p(-.48,22.37),p(.48,22.37),.13,iron);
    for(const side of [-1,1]){
      const count=trinity?8:7;
      for(let j=0;j<count;j++){
        const x=(trinity?14.2:9.3)+j*4.46;
        const z=trinity?(side<0?(x<34?.73:x<42?0:2.1):(x<34?21.6:22.1)):
          (side<0?1.18-.029*x:23.8+.003*x);
        const q=plane(x,z,side<0?3:1);
        for(const a of [-.7,.7]) arch(q,a,4.2,10.42,1.11,.2,glass,trim);
        line(q(1.88,1.05),q(1.88,11.87),.59,stone);
        line(q(1.88,10.95),q(1.88,11.1),.66,trim);
      }
    }
    if(trinity){
      for(const i of [1,3]) for(let j=0;j<5;j++){
        const q=plane(66+j*3.48,i===1?19.1:2.1,i);
        arch(q,0,5.24,11.82,1.93,.16,glass,trim);
      }
    }else for(const a of [-1.96,0,1.96]) for(const y of [2.4,7.5])
      arch(plane(46.44,11.85,2),a,y,y+4.1,1.17,.26,glass,trim);
  }
  return {eave:base+eave,shadows};
}
