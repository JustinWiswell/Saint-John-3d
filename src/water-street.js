// Water Street elevations, north to south. Historical references in
// docs/landmark-coverage.md. Paint and fittings are interpretations.
import {T,windowTile} from './building-kit.js';
import {rgb} from './landmark-mesh.js';
import {iron,trim} from './site-mesh.js';
const profiles={
  north:    [5,0x244742,0xd6bc83,1,'square','stripe'],
  smalley:  [3,0x632e30,0xf0cf94,0,'roman','fan'],
  dearborn: [3,0x253741,0xc6b493,1,'paired','panel'],
  water38:  [3,0x814128,0xe6c68b,2,'arch','shade'],
  water42:  [3,0x29423e,0xd4c8a1,0,'square','panel'],
  hall:     [3,0x24435a,0xdbc6a1,1,'band','fan'],
  princess: [2,0x622739,0xc8a772,1,'arch','stripe'],
  office:   [4,0x363637,0xc3ad89,0,'square','panel'],
  bank:     [6,0x23413d,0xcdb48d,2,'band','fan'],
  leonard:  [3,0x262a2d,0xc09162,2,'arch','panel'],
  south:    [0,0x41494b,0xdbc6a1,1,'arch','shade']
};

// Bake runoff, bleached courses and shadow below the cornice into the
// vertex colours. Sample a windowless strip of the shared running bond.
export function brickwork(b,w,floor,top,col,seed,aged=false){
  const count=Math.ceil(w.length/(aged ? .92 : 1.24)),base=rgb(col);
  const bands=[[floor,.55],[floor+.85,.92],[top-2.3,1],[top-.85,.75],[top,.37]];
  const start=b.nv;
  for(let i=0;i<=count;i++){
    const u=w.length*i/count;
    const stain=.84+.19*Math.sin(i*3.7+seed)+.14*Math.cos(u*.79);
    for(let j=0;j<bands.length;j++){
      const [y,m]=bands[j];
      const shade=m*(i===0||i===count ? .57:stain);
      // Salt bloom at the fascia and patchy runoff below the coping.
      const wet=aged?Math.max(0,Math.sin(4.1*i+seed))**4*[.12,.21,.39,.51,.22][j]:0;
      const salt=aged?Math.max(0,Math.cos(2.4*i-seed))*[.3,1,.08,.23,0][j]:0;
      const c=base.map((v,k)=>Math.min(255,Math.round(v*shade*(1-wet)+(j===1?7-k:0)+salt*(19-k*2))));
      b.vert(...w.at(u,-.32,y),c,i%2 ? (aged ? .21 : .275):.025,y/4.7,T.brick);
      if(i&&j){
        const q=start+i*bands.length+j,a=q-bands.length;
        b.tri(a-1,q-1,q);b.tri(a-1,q,a);
      }
    }
  }
}

// A cropped shop pane keeps the kit's reflections and individual night lights.
export function glass(b,w,l,r,v,y,h,seed){
  const n=b.nv;
  for(const [x,t,u,k] of [[l,y,.12,.8],[r,y,.44,.8],[r,h,.44,.4],[l,h,.12,.4]])
    b.vert(...w.at(x,v,t),rgb(0xffffff),u,k,windowTile(T.frontage,seed));
  b.tri(n,n+1,n+2);b.tri(n,n+2,n+3);
}

// In-window scenery shares the facade batch. These are generic displays,
// not assertions about current tenants.
function display(w,a,d,y,h,paint,gilt,name,j){
  const {plane,panel}=w,x=(a+d)/2,r=(d-a)/2;
  const mode=({north:0,smalley:1,dearborn:2,water38:3,water42:0,hall:2,princess:1,
    bank:4,office:4,leonard:3,south:j%4})[name];
  const shade=mode===4 ? .7+.11*(j%3):.18;
  plane(a,d,-.47,h-shade,h,mode===4?0xa8997d:paint);
  plane(a,d,-.44,h-shade-.047,h-shade,gilt);
  if(mode===4){
    for(const u of [a+.14,d-.21])plane(u,u+.07,-.37,y,h-.62,trim);
    for(const t of [y+.12,y+.19])plane(a,d,-.4,t,t+.026,gilt);
    return;
  }
  if(mode===2||mode===3){
    const t=y+(mode===2 ? .5 : .31);
    plane(a,d,-.46,y,t,0x50392e);
    plane(a,d,-.42,t,t+.058,gilt);
    if(mode===2){
      // Stagger framed prints on the two sides of the entry.
      for(const s of [-1,1]){
        const u=x+s*r*.44,v=t+.06+(s===1 ? .13:0),m=.32*r;
        plane(u-m,u+m,-.47,v,v+.88,0x996442);
        plane(u-m+.042,u+m-.042,-.45,v+.05,v+.83,trim);
        plane(u-m+.105,u+m-.105,-.415,v+.14,v+.74,s===1?0x46616a:0x915440);
        panel([[u-m+.105,-.4,v+.14],[u+m-.105,-.4,v+.14],[u,-.4,v+.54]],0xc7a669);
      }
    }else{
      for(let k=0;k<9;k++){
        const u=a+.11+(d-a-.22)*k/9;
        plane(u,u+(d-a-.22)/10,-.38,t+.06,t+.28+.07*((k*7+j)%4),
          [0x864231,0xdeaf64,0x658880,0xcac0a0][(k+j)%4]);
      }
    }
  }else{
    // Pendant lights above a counter or a stepped display plinth.
    plane(a+.06,d-.06,-.39,y+.26,y+.35,0xad7653);
    for(const s of [-1,1]){
      const u=x+s*r*.48,t=h-1.02-(s===1 ? .1:0);
      plane(u-.018,u+.018,-.46,t,h-.19,iron);
      panel([[u-.18,-.43,t-.14],[u+.18,-.43,t-.14],[u+.045,-.43,t],[u-.045,-.43,t]],gilt);
      plane(u-.078,u+.078,-.42,t-.2,t-.14,0xffdf9d);
      if(mode===1){
        plane(u-.21,u+.21,-.37,y+.35,y+.62,trim);
        panel([[u-.135,-.36,y+.83],[u,-.36,y+.62],[u+.135,-.36,y+.83],[u,-.36,y+.97]],0xb89259);
      }
    }
  }
}

function address(plane,x,y,number,gilt){
  const digits={2:'71747',3:'71717',4:'55711',6:'74757',8:'75757'};
  const s=.041;
  for(const [index,c] of [...number].entries()){
    const l=x+(index*4-3.5)*s;
    for(let row=0;row<5;row++){
      const bits=Number(digits[c][row]),v=y+(.5-row+1.5)*s;
      if(bits===7)plane(l,l+3*s,-.029,v,v+s,gilt);
      else for(let k=0;k<3;k++)if(bits&(4>>k))plane(l+k*s,l+(k+1)*s,-.029,v,v+s,gilt);
    }
  }
}

function shop(b,w,y,h,n,style,name){
  const [,paint,gilt,entry,,awning]=style;
  const {length:L,box,plane,panel,door,arch}=w;
  const step=L/n;
  plane(0,L,-.81,y,h,iron);
  panel([[0,-.81,y],[0,0,y],[L,0,y],[L,-.81,y]],0x80766a);
  box(0,L,-.81,-.09,h-.72,h,paint);
  for(const t of [h-.68,h-.2])plane(0,L,-.063,t,t+.048,gilt);
  box(0,L,-.34,-.01,h-.13,h+.08,trim);
  for(let j=0;j<n;j++){
    const x=step*(j+.5),a=j*step+.16,d=(j+1)*step-.16,head=h-.75;
    const entrance=j===entry || (name==='north'&&j===4);
    if(entrance){
      const r=Math.min(.98,(d-a)*.47);
      door(x,y,r,Math.min(2.62,head-y-.36),-.74);
      glass(b,w,x-r,x+r,-.54,y+Math.min(2.62,head-y-.36),head,j+4);
      for(const side of [-1,1]){
        const u=x+side*r;
        box(Math.min(u,side<0?a:d),Math.max(u,side<0?a:d),-.81,-.22,y,head,paint);
        plane(u-.026,u+.026,-.18,y+.21,head,gilt);
      }
      if(awning==='fan')arch(x,r,head,.42,-.055,trim,0x374956,8);
    }else{
      const sill=y+(name==='leonard' ? .85:.52);
      box(a,d,-.82,-.23,y,sill,name==='leonard'?0x964c37:paint);
      plane(a+.12,d-.12,-.21,y+.1,sill-.11,iron);
      plane(a+.16,d-.16,-.195,y+.14,sill-.15,paint);
      glass(b,w,a,d,-.53,sill,head,j*5+entry);
      display(w,a,d,sill,head,paint,gilt,name,j);
      plane(a,d,-.32,head-.61,head-.53,paint);
      for(let i=1;i<4;i++){
        const l=a+(d-a)*i/4;
        plane(l-.03,l+.03,-.29,i===2&&name!=='bank'?sill:head-.61,head,gilt);
      }
      if(awning==='stripe'||awning==='shade'){
        const count=awning==='stripe'?9:1;
        for(let i=0;i<count;i++){
          const l=a+i*(d-a)/count,r=a+(i+1)*(d-a)/count,tint=i%2?0xece0ba:paint;
          panel([[l,-.02,head-.5],[r,-.02,head-.5],[r,-.54,head],[l,-.54,head]],tint);
          plane(l,r,-.02,head-.66,head-.5,tint);
        }
      }
    }
    // Small inset brass cartouches, separate from the transom glass.
    const number=({water38:'38',water42:'42',leonard:'62'})[name];
    if(entrance&&number)address(plane,x,h-.44,number,gilt);
    else if(!entrance||awning!=='fan'){
      const width=(d-a)*.32;
      plane(x-width,x+width,-.065,h-.56,h-.29,gilt);
      plane(x-width+.04,x+width-.04,-.052,h-.52,h-.33,paint);
      panel([[x-.12,-.04,h-.425],[x,-.04,h-.51],[x+.12,-.04,h-.425],[x,-.04,h-.34]],gilt);
    }
  }
  for(let j=0;j<=n;j++){
    const x=Math.max(.145,Math.min(L-.145,j*step));
    box(x-.121,x+.121,-.82,-.066,y,h-.71,paint);
    plane(x-.036,x+.036,-.04,y+.48,h-1.02,gilt);
    for(const t of [y+.19,h-.98])plane(x-.145,x+.145,-.025,t,t+.18,trim);
  }
}

export function waterFront(b,w,base,floor,top,levels,col,name){
  const style=profiles[name], [bays,paint,,entry,type]=style;
  const {length:L,plane,box,panel,arch}=w;
  const n=bays||Math.max(2,Math.round(L/3.4)),bay=L/n;
  const head=floor+Math.min(4.8,(top-floor-.42)/levels+.17+[.18,-.12,.32][entry]);
  const storey=(top-head-.78)/(levels-1);
  plane(0,L,-.25,base-.1,floor,0x645d54);
  brickwork(b,w,head-.04,top,col,n+entry);
  shop(b,w,floor,head,n,style,name);
  for(let k=0;k<levels-1;k++){
    const lo=head+k*storey+.51,hi=head+(k+1)*storey-.63;
    const roman=type==='roman'&&k===levels-2;
    const band=type==='paired'||type==='band';
    if(band){
      plane(0,L,-.24,hi,hi+.21,trim);
      plane(0,L,-.24,lo-.17,lo,0xc5ab88);
    }
    for(let j=0;j<n;j++){
      const x=bay*(j+.5),r=Math.min(name==='bank'?1.16:.95,bay*(name==='bank' ? .37:.32));
      const t=hi-(roman ? .34:0),rise=roman?r:.32;
      const a=x-r,d=x+r;
      plane(a-.07,d+.07,-.28,lo,t,iron);
      glass(b,w,a+.055,d-.055,-.225,lo+.06,t-.04,7*j+k+entry);
      if(roman||type==='arch'||type==='roman'){
        arch(x,r,t,rise,-.184,0x763b2c,0x455360,6);
        panel([[x-.084,-.141,t+rise-.08],[x+.084,-.141,t+rise-.08],
          [x+.15,-.141,t+rise+.19],[x-.15,-.141,t+rise+.19]],trim);
      }else if(!band)plane(a-.12,d+.12,-.16,t,t+.23,trim);
      const sash=type==='paired'?t-.54:(lo+t)/2;
      if((j+3*k+entry)%7===1)plane(a+.056,d-.056,-.201,t-.49,t-.04,0xc1b296);
      plane(a,d,-.145,sash-.04,sash+.04,trim);
      if(type!=='square'||k%2)plane(x-.04,x+.04,-.14,lo,t,iron);
      if(type==='paired'&&j!==1)plane(x-.1,x+.1,-.12,lo,t,paint);
      if(!band)plane(a-.15,d+.15,-.115,lo-.17,lo,trim);
      plane(a-.1,d+.1,-.11,lo-.25,lo-.17,0x66382b);
    }
  }
  if(type==='roman'){
    // One broad segmental hood above the three openings.
    const pt=(i,h)=>[L*i/10,-.07,head+storey-.29+Math.sin(Math.PI*i/10)*.37+h];
    for(let i=0;i<10;i++)panel([pt(i,0),pt(i+1,0),pt(i+1,.13),pt(i,.13)],trim);
  }
  for(let j=0;j<=n;j++){
    if(j&&j<n&&type!=='paired'&&type!=='square'&&type!=='band')continue;
    const u=Math.min(L-.14,Math.max(.14,j*bay));
    box(u-.14,u+.14,-.34,-.125,head+.09,top-.5,0x834633);
    plane(u-.14,u+.14,-.09,top-.94,top-.69,trim);
  }
  plane(0,L,-.1,top-.75,top-.35,0x5e392c);
  for(let j=0;j<n*3;j++){
    const x=(j+.5)*bay/3;
    plane(x-.12,x+.12,-.069,top-.69,top-.35,j%3===1?trim:col);
  }
  box(0,L,-.34,-.05,top-.37,top-.14,type==='square'?paint:trim);
  box(0,L,-.35,-.008,top-.14,top,0x54534b);
}
