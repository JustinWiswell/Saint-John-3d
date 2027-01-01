// Local axes follow the street grid. Divide connected lidar records on the
// parcel lines without modifying collision or selection geometry.
import profiles from './prince-william.json' with {type:'json'};
import {heritageFacade} from './heritage-facade.js';
import {waterFront} from './water-street.js';
import {postalStation} from './postal-station.js';
import {prince} from './harbour-frontages.js';
import {streetPlan,frontages} from './prince-roofs.js';
import levels from './prince-roofs.json' with {type:'json'};
import {T,addKitBuilding} from './building-kit.js';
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

// The two lidar outlines also include buildings behind the street. Cut
// along a clear strip ahead of the courtyards and retain the rear kit.
export function princeBlock(b,pre,options,height){
  const plan=streetPlan(pre);
  if(!plan)return;
  const {outer,holes,bottom,base,top}=pre;
  const parts=frontages(outer,plan);
  if(!parts.length)return;
  const frame=elevation(b,outer[plan.start],outer[plan.end]);
  const [x,z]=outer[plan.start], [u,v]=outer[plan.end];
  const dx=(u-x)/frame.length,dz=(v-z)/frame.length;
  const along=([a,c])=>(a-x)*dx+(c-z)*dz;
  const depth=([a,c])=>(a-x)*dz-(c-z)*dx-plan.depth;
  const rear=cut(outer,depth);
  const strip=cut(outer,p=>-depth(p));
  // Reject a new outline that no longer has two clean intersections.
  const seam=strip.filter(p=>Math.abs(depth(p))<1e-5).sort((a,b)=>along(a)-along(b));
  if(seam.length!==2||holes.some(h=>h.some(p=>depth(p)<=0)))return;
  const shadows=[];
  const shadow=(pts,h)=>shadows.push({pts:new Float32Array(pts.flat()),base,top:h});
  const wallBack=p=>frame.point(along(p),-plan.depth);
  let last;
  const counts={};
  for(const [i,part] of parts.entries()){
    const {start,stop,edge,address}=part;
    const ordinal=counts[address]||0;
    counts[address]=ordinal+1;
    const h=Math.min(top,levels[address][ordinal]);
    const floor=Math.max(base,height((start[0]+stop[0])/2,(start[1]+stop[1])/2))+.05;
    const end=i===parts.length-1?seam[1]:wallBack(stop);
    const near=last??seam[0];
    const jog=i>0&&start!==parts[i-1].stop;
    const ring=[start,stop,end,near];
    if(jog)ring.push(parts[i-1].stop);
    const next=parts[i+1]?.start;
    const face=elevation(b,start,stop,ring.at(-1),next&&next!==stop?next:end);
    const p=prince[address];
    if(address===126)postalStation(b,face,bottom,floor,h,edge);
    else if(p)heritageFacade(b,face,bottom,floor,h,p);
    else cornerFacade(b,face,bottom,floor,h,address);
    const col=p?parseInt(p.colour,16):stone;
    eachWall(b,ring,(w,j)=>{
      if(!j)return;
      const L=w.length;
      if((!i&&j===3)||(i===parts.length-1&&j===1)){
        w.plane(0,L,0,bottom,h,col,T.brick,Math.round(L/3.6),4);
      }else w.plane(0,L,0,bottom,h,col,T.metal,Math.max(1,L/5),2);
    });
    lid(b,ring,h,slate);
    shadow(ring,h);
    last=end;
  }
  // South of the post office the rear wing is much lower as well.
  const rears=holes.length?[[rear,top]]:[
    [cut(rear,p=>94-along(p)),top],
    [cut(rear,p=>along(p)-94),Math.min(top,29)]
  ];
  for(const [ring,h] of rears){
    addKitBuilding(b,ring,holes,{...options,top:h,flushRoof:true,replaceWall(run,wallTop){
      if(!run.edges.every(([a,d])=>Math.abs(depth(a))<1e-4&&Math.abs(depth(d))<1e-4))return false;
      for(const [a,d] of run.edges){
        const w=elevation(b,a,d);
        w.plane(0,w.length,0,bottom,wallTop,0x71635b,T.metal,w.length/6,4);
      }
      return true;
    }});
    shadow(ring,h);
  }
  return {eave:top,shadows};
}

function cornerFacade(b,w,base,floor,top,key){
  const colour=key==='northCorner'?'97543f':'a79781';
  const n=Math.max(2,Math.round(w.length/3));
  const openings=Array.from({length:2*n},(_,i)=>Math.round(200*((i>>1)+(i%2 ? .79 : .21))/n));
  heritageFacade(b,w,base,floor,top,{
    address:String(key.length),colour,paint:'2c4447',trim:'af9273',
    number:false,shop:'W'.repeat(n-1)+'D',parapet:'dentil',ashlar:key!=='northCorner',
    rows:[['flat',openings],['flat',openings],['segment',openings]]
  });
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
      mass(shell,base,h,col,T.brick,(w,x)=>{
        if(x<inset+.04)return true;
        if(name==='office'&&x>27&&w.length>8){
          heritageFacade(b,w,base,base+6.8,h,prince[115]);
          return true;
        }
        return false;
      });
      waterFront(b,wall(inset,lo,inset,hi),base,base+floor,h,levels,col,name);
    };
    west(cut(outer,p=>13-local(p)),top,0x955340,7,'office',0,13,1);
    const south=cut(outer,p=>local(p)-13);
    const bank=cut(south,p=>36-local(p));
    mass(cut(cut(bank,p=>across(p)-13.8),p=>25.55-across(p)),base,base+19,stone);
    west(cut(cut(bank,p=>13.8-across(p)),p=>31.8-local(p)),base+18.3,brick,4,'bank',13,31.8,.45);
    west(cut(cut(south,p=>13.65-across(p)),p=>local(p)-31.8),base+9.6,0xbc674a,2,'leonard',31.8,38.5,.22);
    mass(cut(cut(outer,p=>local(p)-36),p=>across(p)-13.65),base,base+19.3,brick,T.brick,(w,x)=>{
      if(x<27||w.length<5)return false;
      heritageFacade(b,w,base,base+7,base+19.3,prince[127]);
      return true;
    });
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
        heritageFacade(b,w,base,floor,h,prince[i===0?85:111]);
        return true;
      });
    }
  }else{
    const stoneOffice=kind==='canada'||kind==='office';
    mass(outer,base,top,stoneOffice?stone:brick,T.brick,w=>{
      if(w.length<8)return false;
      const n=Math.round(w.length/3.6);
      if(kind==='wharf'&&w.point(w.length/2,0)[0]>-124&&w.length>14){
        heritageFacade(b,w,base,base+5.8,top,prince[177]);
      }else if(stoneOffice)offices(w,base,top,kind==='canada'?6:8,n);
      else waterFront(b,w,base,base+.4,top,kind==='low'?2:4,brick,'south');
      return true;
    });
  }
  return {eave:top,shadows};
}
