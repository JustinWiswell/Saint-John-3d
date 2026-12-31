// Local axes follow the street grid. Divide connected lidar records on the
// parcel lines without modifying collision or selection geometry.
import profiles from './prince-william.json' with {type:'json'};
import {heritageFacade} from './heritage-facade.js';
import {waterFront} from './water-street.js';
import {T} from './building-kit.js';
import {elevation,eachWall,lid,trim,iron,slate} from './site-mesh.js';
const cream=0xeee2cc,stone=0xb9a78e,glass=0x475e70,brick=0x9c4c37;

function cut(ring,side){
  const result=[];
  ring.forEach((a,i)=>{
    const b=ring[(i+1)%ring.length],u=side(a),v=side(b);
    if(u>=0)result.push(a);
    if(u*v<0)result.push(a.map((x,k)=>x+(b[k]-x)*u/(u-v)));
  });
  return result;
}

function merchant(w,floor,top,n,levels,col,style){
  const {length:L,plane,door,arch,box}=w;
  const step=(top-floor-.5)/levels, bay=L/n;
  w.masonry(-.13,floor-.5,top,col,style===3);
  plane(0,L,-.049,top-.54,top-.37,iron);
  box(0,L,-.15,-.005,top-.35,top,style%2?slate:trim);
  plane(0,L,-.063,floor+step-.25,floor+step,stone);
  for(let j=0;j<n;j++){
    const x=bay*(j+.5),r=Math.min(.82,bay*.29);
    for(let k=1;k<levels;k++){
      const v=floor+k*step+.53,t=floor+(k+1)*step-.81;
      plane(x-r,x+r,-.105,v,t,iron);
      plane(x-r+.08,x+r-.08,-.095,v+.09,t-.05,(k+j)%4?glass:0x7d909c);
      if(k===levels-1||style===2)arch(x,r,t,.37,-.08,stone,glass,5);
      else plane(x-r-.07,x+r+.07,-.08,t,t+.16,stone);
      plane(x-.035,x+.035,-.06,v,t,iron);
      plane(x-r,x+r,-.053,(v+t)/2,(v+t)/2+.072,trim);
      plane(x-r-.1,x+r+.1,-.04,v-.15,v,trim);
    }
    const a=x-bay*.45,d=x+bay*.45;
    plane(a,d,-.11,floor,floor+step-.29,iron);
    if(j===(style%2?n-1:0))door(x,floor,Math.min(.96,bay*.4),Math.min(step-.4,2.96),-.08);
    else {
      plane(a+.1,d-.1,-.08,floor+.5,floor+step-.43,glass);
      plane(a,d,-.055,floor+step-.95,floor+step-.87,trim);
    }
    box(a-.065,a+.07,-.14,-.012,floor,top-.53,style%3?col:stone);
    for(const u of [x-.25*bay,x+.25*bay])plane(u-.103,u+.103,-.025,top-.75,top-.41,trim);
  }
}

function portico(w,floor){
  const {plane,box,panel,door,length:L}=w;
  const y=floor+10.4,x=L/2;
  w.masonry(-2.1,floor-1,y+1,stone,true);
  for(let j=0;j<5;j++){
    const u=1+(j+.5)*(L-2)/5;
    plane(u-1.12,u+1.12,-2,floor+.38,y-.85,iron);
    if(j===2)door(u,floor,.97,3.5,-1.95);
    else plane(u-.95,u+.95,-1.95,floor+.69,y-1.03,glass);
    for(let i=0;i<3;i++)plane(u-1.08,u+1.08,-1.91,y-2-i*1.75,y-1.91-i*1.75,stone);
  }
  for(let i=0;i<4;i++)box(.1,L-.1,-2.2,-.04-i*.22,floor-.43+i*.16,floor-.27+i*.16,trim);
  for(let j=0;j<6;j++){
    const u=1+j*(L-2)/5;
    box(u-.68,u+.68,-1.99,-.12,floor,y-9.25,trim);
    for(let i=0;i<20;i++){
      const pt=(i,h,r)=>[u+r*Math.cos(i*Math.PI/10),-.78+r*Math.sin(i*Math.PI/10),h];
      panel([pt(i+1,floor+.92,.54),pt(i,floor+.92,.54),pt(i,y-.92,.43),pt(i+1,y-.92,.43)],i%2?cream:trim);
    }
    for(const [r,h] of [[.61,.79],[.56,1.04],[.55,9.23],[.63,9.62],[.74,10.03]])
      box(u-r,u+r,-1.53,-.78+r,h+floor,h+floor+.37,trim);
    for(let i=-2;i<=2;i++)plane(u+i*.19-.072,u+i*.19+.072,-.1,y-.94,y-.33,cream);
  }
  box(0,L,-2.35,-.03,y,y+1.28,trim);
  plane(0,L,-.01,y+.17,y+.25,stone);
  for(let j=0;j<44;j++)plane(j*L/44,j*L/44+.22,-.01,y+.97,y+1.16,cream);
  panel([[0,-.04,y+1.28],[L,-.04,y+1.28],[x,-.04,y+5.02]],cream);
  panel([[1.5,-.02,y+1.49],[L-1.5,-.02,y+1.49],[x,-.02,y+4.48]],stone);
  for(const side of [-1,1]){
    const u=x+side*(L/2-.1);
    panel([[u,-.009,y+1.25],[x,-.009,y+4.95],[x,-.009,y+5.17],[u,-.009,y+1.47]],trim);
    panel([[u,-.04,y+1.28],[x,-.04,y+5.02],[x,-2.36,y+5.02],[u,-2.36,y+1.28]],slate);
  }
  panel([[x-1,-.01,y+3.33],[x-.78,-.01,y+2.31],[x,-.01,y+1.86],[x+.78,-.01,y+2.31],[x+1,-.01,y+3.33]],trim);
}

function offices(w,lo,hi,floors,n,atrium=false,limestone=false){
  const {length:L,plane,box}=w, step=(hi-lo)/floors,bay=L/n;
  if(limestone)w.masonry(-.22,lo,hi,cream,true);
  else plane(0,L,-.22,lo,hi,cream);
  for(let i=0;i<n;i++){
    const a=bay*i,d=a+bay;
    if(atrium&&Math.abs(i+.5-n/2)<2){
      plane(a,d,-.16,lo,hi,glass);
      for(let k=0;k<floors*2;k++)plane(a,d,-.13,lo+k*step/2,lo+k*step/2+.093,iron);
      for(const u of [a,a+bay*.5]){
        box(u,u+.17,-.25,0,lo,hi,cream);
        plane(u+.17,u+.23,-.1,lo,hi,stone);
      }
    }else{
      for(let j=0;j<floors;j++){
        const y=lo+j*step;
        plane(a,d,-.19,y,y+.064,stone);
        if(limestone){
          plane(a+.2*bay,d-.2*bay,-.185,y+.44,y+step-.72,stone);
          plane(a+.22*bay,d-.22*bay,-.075,y+.35,y+.52,trim);
        }
        plane(a+bay*.23,d-bay*.23,-.16,y+.5,y+step-.76,iron);
        plane(a+bay*.26,d-bay*.26,-.105,y+.54,y+step-.95,(i+j)%5?glass:0x6e8793);
      }
      plane(a,a+.042,-.13,lo,hi,stone);
    }
  }
  for(const y of [hi-.61,hi-.18])box(0,L,-.3,0,y,y+.18,trim);
}

export function uptownBlock(b,pre,kind){
  const {outer,base,top}=pre,shadows=[];
  const origins={irving:[185.3,-330],bank:[-180.4,-129.7],merchants:[-182.8,-145.6]};
  const origin=origins[kind]||outer[0];
  const frame=elevation(b,origin,[origin[0]+.975,origin[1]-.222]);
  const local=([x,z])=>.222*(x-origin[0])+.975*(z-origin[1]);
  const across=([x,z])=>.975*(x-origin[0])-.222*(z-origin[1]);
  const at=(x,z)=>frame.point(x,z);
  const wall=(x,z,u,v)=>elevation(b,at(x,z),at(u,v));
  function mass(ring,y,h,col,tile=T.plain,detail){
    eachWall(b,ring,w=>{
      const {length:L,point,plane,box}=w;
      const mid=point(L/2,0);
      if(detail && L>2 && detail(w,across(mid),local(mid))){
        for(const a of [0,L-.055])box(a,a+.055,-.25,0,y,h,col);
        return;
      }
      plane(0,L,0,y,h,col,tile,Math.max(1,Math.round(L/3.7)),Math.max(1,Math.round((h-y)/4)));
    });
    lid(b,ring,h,slate);
    shadows.push({pts:new Float32Array(ring.flat()),base,top:h});
  }
  if(kind==='irving'){
    const podium=base+22;
    mass(cut(outer,p=>-1-across(p)),base,base+24,0x994c37,T.brick);
    mass(cut(outer,p=>across(p)+1),base,podium,stone,T.plain,(w,x,z)=>{
      if(w.length<6 || (z>2 && x<39))return false;
      const floor=base+(z<2?3.9:5);
      w.plane(0,w.length,-.22,base,floor,stone);
      offices(w,floor,podium,4,Math.round(w.length/2.8),z<2&&x>18&&x<28,true);
      if(z<2&&x>18&&x<28){
        for(const dx of [-2.8,0,2.8])w.door(w.length/2+dx,floor,1.19,3.6,-.08);
        w.box(.12,w.length-.12,-.51,0,floor+3.7,floor+4.05,iron);
      }
      return true;
    });
    const tower=(l,r,a,d,y,h,n)=>{
      const ring=[at(l,d),at(r,d),at(r,a),at(l,a)];
      mass(ring,y,h,cream);
      eachWall(b,ring,({length:L,point},i)=>{
        const facade=elevation(b,point(.03,.28),point(L-.03,.28));
        offices(facade,y,h,n,Math.round(L/3),i===2,true);
      });
    };
    tower(3,41,5,57,podium,top-8.7,7);
    tower(6,38,9,54,top-8.7,top-2.1,2);
    mass([at(14,43),at(30,43),at(30,18),at(14,18)],top-2.1,top,glass);
  }else if(kind==='bank'){
    // Higher Prince William pavement, lower brick Water Street elevation.
    // Clipping behind the recess makes one shop per address even when
    // the lidar traced several small steps around its entrance.
    const west=(ring,h,col,levels,name,lo,hi,floor)=>{
      const inset=name==='leonard'?0:.25;
      const shell=cut(ring,p=>across(p)-inset);
      mass(shell,base,h,col,T.brick,(w,x)=>x<inset+.04);
      waterFront(b,wall(inset,lo,inset,hi),base,base+floor,h,levels,col,name);
    };
    west(cut(outer,p=>13-local(p)),top,0x955340,7,'office',0,13,1);
    const south=cut(outer,p=>local(p)-13);
    const bank=cut(south,p=>36-local(p));
    mass(cut(cut(bank,p=>across(p)-13.8),p=>25.55-across(p)),base,base+19,stone);
    west(cut(cut(bank,p=>13.8-across(p)),p=>31.8-local(p)),base+18.3,brick,4,'bank',13,31.8,.45);
    west(cut(cut(south,p=>13.65-across(p)),p=>local(p)-31.8),base+9.6,0xbc674a,2,'leonard',31.8,38.5,.22);
    mass(cut(cut(outer,p=>local(p)-36),p=>across(p)-13.65),base,base+19.3,brick,T.brick);
    const front=wall(28,35.7,28,13.55);
    front.box(0,front.length,-2.6,-2.2,base,base+18.5,stone);
    portico(front,base+7.42);
  }else if(kind==='merchants'){
    const breaks=[-61,-43.3,-37.4,-27.7,-20.3,-12.6,-4.8,3.5];
    const refs=[null,9303,9305,9548,12093,9299,null];
    // Opposite ends of these through-lots differ. Interpolate party walls
    // between both surveyed frontages, keeping the Water Street breaks.
    const east=[-61,-42.7,-36.6,-27.7,-20.3,-12.8,-5.3,3.5];
    const boundary=(p,i)=>local(p)-breaks[i]-(east[i]-breaks[i])*across(p)/27.6;
    const names=['north','smalley','dearborn','water38','water42','hall','princess'];
    const colours=[0x9b4836,0xb96b49,0x844435,0xbe674a,0xa94d34,0xb56747,0x984736];
    for(let i=0;i<7;i++){
      const h=top-[1.3,0,1,2.8,2.8,.35,1.65][i];
      const row=cut(cut(outer,p=>across(p)-.14),p=>27.6-across(p));
      const ring=cut(cut(row,p=>boundary(p,i)),p=>-boundary(p,i+1));
      mass(ring,base,h,colours[i],T.brick,(w,x)=>{
        if(x<.19){
          waterFront(b,w,base,base+.16+i*.135,h,5,colours[i],names[i]);
          return true;
        }
        if(x<27||w.length<3)return false;
        const floor=base+3.82+i*.22;
        if(refs[i]){
          heritageFacade(b,w,base,floor,h,profiles[refs[i]]);
          return true;
        }
        w.plane(0,w.length,-.13,base,floor-.5,colours[i]);
        merchant(w,floor,h,Math.round(w.length/3),4,colours[i],i);
        return true;
      });
    }
  }else{
    const stoneOffice=kind==='canada'||kind==='office';
    mass(outer,base,top,stoneOffice?stone:brick,T.brick,w=>{
      if(w.length<8)return false;
      const n=Math.round(w.length/3.6);
      if(stoneOffice)offices(w,base,top,kind==='canada'?6:8,n);
      else waterFront(b,w,base,base+.4,top,kind==='low'?2:4,brick,'south');
      return true;
    });
  }
  return {eave:top,shadows};
}
