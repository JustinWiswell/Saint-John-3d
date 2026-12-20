// AREA 506, 85 Water St. Local metres from the north-west corner, +x
// towards Water Street, +z south. Summer layout estimated from Esri imagery
// and AREA 506's aerial and venue photographs. Art and shop colours are original.
import {T,LAMP_TILE} from './building-kit.js';
import {rgb,face,beam} from './landmark-mesh.js';

const legacy=[
  [-1546,-878,-1601,-892,-1861,-956,-1865,-937,-1894,-943,-1938,-762,-1992,-533,-2006,-476,-2030,-408,-2049,-340,-2076,-229,-2127,-24,-2158,97,-2189,213,-2214,312,-1897,391,-1859,203,-1840,105,-1833,106,-1817,19,-1771,-197,-1735,-190,-1726,-213,-1708,-210,-1693,-298,-1683,-366,-1669,-438],
  [-1959,-532,-1871,-899,-1629,-842,-1717,-474],
  [-1772,-889,-1868,-913,-1821,-1099,-1726,-1075]
];
const S=1/Math.sqrt(17),deck=5.47,H=2.75;
const blue=0x1466ac,sky=0x73bbdf,navy=0x16335a,teal=0x14918f,white=0xf4f0de,
  gold=0xffbd29,coral=0xef5745,pink=0xd83672,steel=0x202d3a,glass=0x15212c,wood=0xbd8053;
const paint=[blue,sky,navy,teal,white,blue,navy,sky];
const point=(x,z,h=0)=>[-221.4+(4*x+z)*S,deck+h,-31.2+(4*z-x)*S];

// One scene record per occupied footprint, including stacked units. The
// renderer and collision grid then agree on the open walkways in both LODs.
function layout(){
  const list=[];
  function place(x,z,w,d,levels,side='',kind='shop'){
    const ring=[[x,z],[x,z+d],[x+w,z+d],[x+w,z]];
    const p=ring.flatMap(q=>{const [a,,c]=point(...q);return [10*a,-10*c];});
    const n=list.length;
    list.push({p,z:levels*H,k:'i',r:'f',village:{x,z,w,d,levels,side,kind,n}});
  }
  // North gates, cruise crew lounge, viewing terrace and waterfront stage.
  place(1,0,12.2,2.44,2,'S','sign');
  place(19,0,12.2,2.44,2,'S','art');
  place(1,2.5,2.44,12.2,1,'E');
  for(let j=0;j<4;j++) place(29,2.5+j*12.25,2.44,12.2,j===0?2:1,'W');
  place(6,16,16,12,2,'S','deck');
  place(1,28.4,2.44,12.2,1,'E');
  place(7,44,12.2,9.7,3,'N','stage');
  place(19.35,51.5,12.2,2.44,2,'N','sign');
  place(7,53.9,12.2,2.44,2,'S','art');
  // Central market and entry off the Duke Street crossing.
  place(21.1,68,12.2,2.44,2,'S');
  place(21.1,81.4,12.2,2.44,2,'N');
  place(10.8,69,2.44,12.2,1,'E');
  place(1,69.5,2.44,6.1,1,'E');
  place(1,77,2.44,12.2,1,'E');
  for(let j=0;j<3;j++){
    place(1,90+j*12.25,2.44,12.2,j===1?2:1,'E');
    place(10,90+j*12.25,2.44,12.2,2,'E',j===0?'art':'shop');
  }
  place(19,94.4,12.2,2.44,2,'S');
  place(19,107.3,12.2,2.44,1,'N');
  place(19,109.8,12.2,2.44,1,'S');
  place(19,121.9,12.2,2.44,2,'N');
  place(1,127,12.2,2.44,2,'N','sign');
  place(19,127,12.2,2.44,2,'N','art');
  return list;
}
export function villageBuildings(buildings){
  const found=new Map();
  for(const item of buildings){
    if(item.p[0]>-1545||item.p[0]<-1960) continue;
    const match=legacy.find(r=>r.length===item.p.length&&r.every((v,i)=>item.p[i]===v));
    if(match){
      if(found.has(match)) return buildings;
      found.set(match,item);
    }
  }
  if(found.size!==legacy.length) return buildings;
  // Reuse removed slots to preserve the indices and deterministic facade seeds
  // of every unrelated building. The source data is never mutated.
  const removed=new Set(found.values());
  const stacks=layout();
  let i=0;
  return buildings.map(it=>removed.has(it)?stacks[i++]:it).concat(stacks.slice(i));
}
export function villageHeight(item){
  return {base:deck,bottom:deck,top:deck+item.z};
}

function plane(x,z,w,d,side){
  if(side==='N') return (a,h,p=0)=>point(x+w-a,z-p,h);
  if(side==='S') return (a,h,p=0)=>point(x+a,z+d+p,h);
  if(side==='E') return (a,h,p=0)=>point(x+w+p,z+d-a,h);
  return (a,h,p=0)=>point(x-p,z+a,h);
}
function panel(b,p,a,c,y,h,col,offset=.04,tile=T.plain){
  const m=b.nv;
  for(const [u,v] of [[a,y],[c,y],[c,h],[a,h]]) b.vert(...p(u,v,offset),rgb(col),(u-a)/3.5,(v-y)/2.75,tile);
  b.tri(m,m+1,m+2);b.tri(m,m+2,m+3);
}
function lid(b,x,z,w,d,h,col){
  face(b,[point(x,z,h),point(x,z+d,h),point(x+w,z+d,h),point(x+w,z,h)],col);
}
function box(b,x,z,w,d,y,h,col){
  for(const side of 'NSWE') panel(b,plane(x,z,w,d,side),0,'NS'.includes(side)?w:d,y,h,col,0);
  lid(b,x,z,w,d,h,col);
}

const letters={A:'010101111101101',R:'110101110101101',E:'111100110100111',
  5:'111100111001111',0:'111101101101111',6:'111100111101111'};
function sign(b,p,a,y,scale){
  for(const ch of 'AREA 506'){
    if(ch!==' ') for(let j=0;j<15;j++) if(letters[ch][j]==='1'){
      const u=a+j%3*scale,h=y+(4-Math.floor(j/3))*scale;
      let span=1;
      while(j%3<2&&letters[ch][j+1]==='1'){ j++; span++; }
      panel(b,p,u,u+span*scale,h,h+scale,white,.13);
    }
    a+=scale*4;
  }
}

// Mural panels follow the corrugations. Alternate bands and angular wave crests.
function mural(b,p,y,h,seed){
  const colours=[coral,white,teal,navy,gold,pink,sky];
  for(let i=0;i<12;i++){
    const wave=j=>y+h*(.52+.26*Math.sin(j*.86+seed));
    const a=i+0.1,c=a+1;
    for(let j=0;j<3;j++){
      const path=(u,k,t)=>p(u,[y,wave(k)-h*.11,wave(k)+h*.09,y+h][t],.062);
      face(b,[path(a,i,j),path(c,i+1,j),path(c,i+1,j+1),path(a,i,j+1)],colours[(j*2+seed+Math.floor(i/4))%7]);
    }
  }
}
export function villageStack(b,{x,z,w,d,levels,n,kind,side}){
  b.footDm=deck*10;
  const h=H*levels;
  if(kind==='stage'){
    box(b,x,z,w,d,0,1.05,steel);
    box(b,x,z+d-.6,w,.6,1,h-.4,glass);
    box(b,x-.2,z-.25,w+.4,d+.5,h-.52,h,white);
    face(b,[point(x,z,h-.52),point(x+w,z,h-.52),point(x+w,z+d,h-.52),point(x,z+d,h-.52)],steel);
    for(const a of [x,x+w-1.12]){
      box(b,a,z,1.12,d,1,h-.46,steel);
      box(b,a-.07,z-.15,1.26,.23,1,h,white);
      box(b,a+.19,z-.29,.77,.24,3,6.95,glass);
    }
    const p=plane(x,z,w,d,'N');
    panel(b,p,1.24,w-1.24,h-.93,h-.45,navy,.28);
    const back=plane(x,z+d-.66,w,.1,'N');
    panel(b,back,1.2,w-1.2,1.12,7.45,navy);
    sign(b,back,1.71,3.56,.28);
    for(const a of [1.52,9.61]) box(b,x+a,z+.3,1.07,1.45,1.06,2.32,glass);
    for(let j=0;j<12;j++) panel(b,p,1.73+j*.77,2.03+j*.77,h-1.2,h-.97,j%2?gold:sky,.29,LAMP_TILE);
    return {eave:deck+h};
  }
  for(const s of 'NSWE'){
    const p=plane(x,z,w,d,s),len='NS'.includes(s)?w:d;
    for(let j=0;j<levels;j++){
      const y=j*H,col=paint[(n+3*j)%paint.length];
      panel(b,p,0,len,y,y+H,col,0,T.metal);
      if(len>=6) for(const k of [0,len-.12]) panel(b,p,k,k+.12,y,y+H,steel,.025);
      for(const k of [y,y+H-.105]) panel(b,p,0,len,k,k+.105,navy,.024);
      if(len<6){
        for(const k of [.56,1.82]) panel(b,p,k,k+.07,y+.13,y+H-.13,white,.045);
      }else if(kind==='sign'&&j===1&&'NS'.includes(s)){
        panel(b,p,.24,len-.24,y+.14,y+H-.14,navy,.065);
        sign(b,p,1.55,y+.56,.295);
      }else if((kind==='art'&&s!==side)||(x===10&&s==='W')||(j&&n%3===0&&s===side)){
        mural(b,p,y+.12,H-.24,n);
      }else if((s===side||kind==='deck')&&j===0){
        const count=Math.floor(len/5.6);
        for(let k=0;k<count;k++){
          const a=k*len/count+.5,c=(k+1)*len/count-.5;
          panel(b,p,a,c,.18,2.32,glass,.06);
          panel(b,p,a+.15,c-1.37,1,2.06,0x426172,.075);
          panel(b,p,a,c-1.25,.15,.93,wood,.08);
          panel(b,p,c-1.25,c-1.15,.14,2.23,white,.09);
          panel(b,p,a,c,2.25,2.47,[gold,coral,white,sky][(n+k)%4],.09);
          face(b,[p(a,2.45),p(a,2.28,.85),p(c,2.28,.85),p(c,2.45)],white);
          face(b,[p(a,.96),p(a,.96,.38),p(c-1.25,.96,.38),p(c-1.25,.96)],wood);
        }
      }
    }
  }
  lid(b,x,z,w,d,h,kind==='deck'?wood:paint[(n+levels*3-3)%8]);
  return {eave:deck+h};
}

// Furniture and rigging use the same near-only double-sided batch as porches.
export function villageDetails(b,ground){
  const rail=(a,c,w=.08,col=steel,t)=>beam(b,point(...a),point(...c),w,col,t);
  const fence=(x,z,u,v,y)=>{
    rail([x,z,y+1.12],[u,v,y+1.12]);
    rail([x,z,y+.56],[u,v,y+.56],.045);
    const count=Math.ceil(Math.hypot(x-u,z-v)/1.42);
    for(let j=0;j<=count;j++){
      const a=x+(u-x)*j/count,c=z+(v-z)*j/count;
      rail([a,c,y],[a,c,y+1.12]);
    }
  };
  // North gate, truss and open passage under the elevated container.
  for(const z of [0,127]){
    box(b,13.2,z,5.8,2.44,4.25,5.5,blue);
    const gate=plane(13.2,z,5.8,2.44,z?'S':'N');
    panel(b,gate,0,5.8,4.27,5.46,teal,.04,T.metal);
    for(let i=0;i<11;i++) panel(b,gate,.4+i*.48,.56+i*.48,4.29,4.45,gold,.09,LAMP_TILE);
  }
  // Public courtyards. Keep the walking surface just above the quay.
  // Skirt down to the measured wharf and slope the access aprons to grade.
  const land=(u,v)=>{
    const q=point(u,v); q[1]=ground.heightAt(q[0],q[2])+.09; return q;
  };
  for(const [z,end,w] of [[0,60,31.5],[60,130,34]]){
    box(b,.8,z,w-.8,end-z,-1.4,-.018,0x7c7973);
    for(let i=z;i<end;i+=2){
      const east=i>=70&&i<82?39:36;
      face(b,[point(w,i,-.018),point(w,i+2,-.018),land(east,i+2),land(east,i)],0xaaa49b);
    }
  }
  for(const [z,s] of [[0,-1],[130,1]]) for(let x=1;x<31;x+=2)
    face(b,[point(x,z,-.018),point(x+2,z,-.018),land(x+2,z+s*9),land(x,z+s*9)],0x93928b);

  lid(b,3.7,28.1,24.5,15.75,.005,0x59834b);
  // Painted radiating paths at the north entrance.
  for(let i=0;i<28;i++){
    const v=(j,r)=>point(15+Math.sin(j*Math.PI/14)*r,9+Math.cos(j*Math.PI/14)*r,.018);
    face(b,[v(i,1.5),v(i+1,1.5),v(i+1,5+i%3),v(i,5+i%3)],[pink,teal,gold,coral,sky][i%5]);
  }
  for(const x of [6,22]) fence(x,16,x,28,5.5);
  fence(6,28,22,28,5.5); fence(6,16,20.2,16,5.5);
  for(let i=0;i<31;i++){
    const x=10.9+i*.31;
    box(b,x,14,.31,1.93,5.5*i/31,5.5*(i+1)/31,steel);
  }
  rail([10.9,14,1],[20.51,14,6.5]);
  for(const x of [10.9,14,17.1,20.2]) rail([x,14,0],[x,14,1+(x-10.9)*.572]);
  // Steel frame below the deck, shade battens along the harbour side.

  for(const x of [6.4,9.8]) for(const z of [16.4,27.6])
    rail([x,z,5.52],[x,z,8.16],.13);
  for(let j=0;j<15;j++) rail([6.3,16+j*.82,8.2],[10,16+j*.82,8.2],.19,wood);
  for(const x of [6.4,9.8]) rail([x,16,8.08],[x,28,8.08],.13);
  // The Docks roof patio and the audience lawn.
  function table(x,z,y,col){
    box(b,x-1,z-.4,2,.8,y+.7,y+.83,col);
    for(const k of [-.71,.71]){
      rail([x+k,z,y],[x+k,z,y+.72],.15);
      rail([x+k,z-.83,y+.29],[x+k,z+.83,y+.29],.14);
      box(b,x-1,z+k-.16,2,.32,y+.31,y+.45,col);
    }
  }
  for(const x of [8,12.2,16.4,20]) for(const z of [19,24.7]) table(x,z,5.5,wood);
  for(const x of [7.4,13,18.6,24.2]) for(const z of [31.8,36.5,41]) table(x,z,0,[coral,gold,sky,wood][Math.floor(x+z)%4]);
  for(const z of [99.5,104,115,119]) for(const x of [20.4,26.4]) table(x,z,0,wood);
  for(const x of [9.2,17.7]){
    rail([x,21.8,5.5],[x,21.8,8.3],.08,white);
    for(let j=0;j<10;j++){
      const q=i=>point(x+Math.sin(i*.62832)*2,21.8+Math.cos(i*.62832)*2,7.94);
      face(b,[q(j),q(j+1),point(x,21.8,8.62)],j%2?blue:white);
    }
  }
  // Hinged awnings, displays and standing signs are near-only.
  for(const {village:{x,z,w,d,n,side,kind}} of layout()){
    if(kind!=='shop'&&kind!=='deck') continue;
    const p=plane(x,z,w,d,side),len='NS'.includes(side)?w:d;
    const stalls=Math.floor(len/5.6);
    for(let k=0;k<stalls;k++){
      const a=k*len/stalls+.5,c=(k+1)*len/stalls-.5;
      const fabric=[coral,gold,teal,blue][(k+n)%4];
      panel(b,p,a,c,2.11,2.29,fabric,.86);
      for(let j=0;j<7;j++){
        const l=a+.12+j*(c-a-1.6)/7;
        panel(b,p,l,l+.21,1,1.18+(j%3)*.12,[gold,coral,white,teal][j%4],.105);
      }
      for(let j=0;j<3;j++){
        const l=a+.5+j*1.15;
        panel(b,p,l,l+.35,1.92,1.98,0xffca68,.125,LAMP_TILE);
      }
      if(n%2===1||x===1){
        const u=a+.65;
        face(b,[p(u-.39,.04,1.12),p(u+.39,.04,1.12),p(u+.39,1.08,.81),p(u-.39,1.08,.81)],wood);
        face(b,[p(u-.32,.17,1.09),p(u+.32,.17,1.09),p(u+.32,1,.85),p(u-.32,1,.85)],steel);
        for(let j=0;j<4;j++){
          const h=.84-j*.15;
          panel(b,p,u-.2,u+.17-j%2*.10,h,h+.04,j?white:fabric,1.17-h*.29);
        }
      }
    }
  }
  // A playful painted face at the end of the mural run.
  const canvas=plane(1,127,12.2,2.44,'N');
  panel(b,canvas,1.3,10.9,.2,2.55,pink,.32);
  panel(b,canvas,2.3,10,.35,1.32,navy,.33);
  for(const a of [4,8]){
    panel(b,canvas,a-.68,a+.68,1.4,2.43,white,.35);
    panel(b,canvas,a-.25,a+.38,1.55,2.16,navy,.38);
  }
  for(let j=0;j<11;j++){
    const a=2.4+j*.68;
    face(b,[canvas(a,1.32,.36),canvas(a+.32,.76,.36),canvas(a+.65,1.32,.36)],white);
  }
  // A few barrel planters soften the long steel frontage.
  for(const z of [92,98,106,112,120,125]){
    const x=z%4===0?4.16:9.28;
    box(b,x-.35,z-.55,.7,1.1,0,.61,wood);
    for(let i=0;i<9;i++){
      const a=x+.28*Math.cos(i*2.4),c=z+.41*Math.sin(i*2.4);
      rail([x,z,.56],[a,c,.88+i%4*.17],.17,[0x507d37,0x638d46,0x87ac45][i%3]);
    }
  }
  // Lights over the market aisles, sagging between stacks.
  for(const z of [93,99,105,111,117,123,128]){
    const q=i=>[3.44+i*.82,z,3.85-.86*Math.sin(i*Math.PI/8)];
    for(let j=0;j<8;j++){
      rail(q(j),q(j+1),.032);
      const [x,v,y]=q(j);
      rail([x,v,y-.03],[x,v,y-.21],.14,0xffdc83,LAMP_TILE);
    }
  }
  for(const x of [3.44,10]) for(const z of [93,99,105,111,117,123,128])
    rail([x,z,2.73],[x,z,3.9]);
  for(const z of [57.8,63.4]){
    box(b,22,z,5.4,2.43,.4,2.95,z<60?coral:teal);
    box(b,27.4,z,1.63,2.43,.4,2.26,white);
    const p=plane(22,z,5.4,2.43,'S');
    panel(b,p,.5,4.8,1.26,2.43,glass);
    panel(b,p,.42,4.88,2.43,2.65,gold);
    for(const x of [23,27.8]) rail([x,z,.41],[x,z+2.45,.41],.73,steel);
  }
}
