// East end of the Market Square crossing. Map coordinates are (east,south).
// Bay spacing, stone courses and colour are estimated from the street photo.
// Keep the municipal outline for picking, shadows and collision.
import {face,beam} from './landmark-mesh.js';
import {finishPanel} from './king-finishes.js';
import {ground} from './ground.js';
import {grade} from './street-fit.js';
import {LAMP_TILE} from './building-kit.js';

const iron=0x343332, shadow=0x776552, cream=0xe6d4b6, stone=0xcbb394;
const frame=0x28292a, copper=0x53776c, glass=0x577078;
const mix=(a,b,t)=>a.map((x,j)=>x+(b[j]-x)*t);
const same=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<.035;
const trace=[[-278,-363.1],[-267.3,-354.3],[-267.6,-352.5],[-263,-349.2],[-258.3,-347.1],
  [-258.5,-346],[-253.6,-345],[-253.6,-346],[-247.9,-345.8],[-242.7,-347],[-242.7,-347.7],[-232.7,-349.8]];

// Remove the generic podium behind the curved face, keeping the tower intact.
export function kingFront(b,outer,base,top){
  const start=outer.findIndex(p=>same(p,trace[0]));
  const ring=outer.slice(start).concat(outer.slice(0,start));
  if(start<0 || !trace.every((p,i)=>same(p,ring[i])))return outer;
  const path=[trace[0]];
  for(let j=1;j<=4;j++)path.push(mix(trace[0],trace[1],j/4));
  const control=[-257.5,-343.2];
  for(let j=1;j<=8;j++){
    const t=j/8;
    path.push(mix(mix(trace[1],control,t),mix(control,trace[10],t),t));
  }
  for(let j=1;j<=3;j++)path.push(mix(trace[10],trace[11],j/3));
  const roof=top-base, at=(p,h)=>[p[0],base+h,p[1]];
  for(let i=0;i<path.length-1;i++){
    const a=path[i],d=path[i+1];
    if(i>0)face(b,[at(path[0],roof-.12),at(a,roof-.12),at(d,roof-.12)],0x756f67);
    bay(b,a,d,base,roof,i);
  }
  if(ground.ready)forecourt(b,path);
  return [ring[0],...ring.slice(trace.length-1)];
}

function bay(b,a,d,base,H,i){
  const w=Math.hypot(d[0]-a[0],d[1]-a[1]),m=w/2;
  const c=(d[0]-a[0])/w,s=(d[1]-a[1])/w;
  const p=(x,y,z)=>[a[0]+x*c-z*s,base+y,a[1]+x*s+z*c];
  const panel=(l,r,y,h,z,col)=>face(b,[p(l,y,z),p(r,y,z),p(r,h,z),p(l,h,z)],col);
  function box(l,r,y,h,z,col){
    panel(l,r,y,h,z,col);
    face(b,[p(l,h,z),p(r,h,z),p(r,h,0),p(l,h,0)],col);
    face(b,[p(l,y,0),p(r,y,0),p(r,y,z),p(l,y,z)],shadow);
    for(const x of [l,r]){
      const q=[p(x,y,0),p(x,y,z),p(x,h,z),p(x,h,0)];
      face(b,x===l?q:q.reverse(),0xb0997e);
    }
  }
  const rail=(l,r,y,z,width,col)=>beam(b,p(l,y,z),p(r,y,z),width,col);
  const entry=i===6, door=entry||i===10, landing=i===2;
  panel(0,w,-.7,H,0,i%3===1?0xd0b99a:stone);
  // Behind the projecting trim, glass and masonry joints.
  const l=i/15,rBay=(i+1)/15;
  finishPanel(b,'stone',[p(0,-.7,.006),p(w,-.7,.006),p(w,H,.006),p(0,H,.006)],
    [l,0,rBay,0,rBay,1,l,1]);
  box(0,w,-.6,.67,.07,0x968774);
  for(let k=0;k<10;k++){
    const y=.74+.49*k;
    panel(0,w,y,y+.025,.012,0x957e67);
    const x=k%2?.31:w-.36;
    panel(x,x+.023,y,y+.49,.012,0x9f896f);
  }
  // Run the mouldings through the joints between adjacent facets.
  for(const [y,z,size,col] of [[.7,.08,.09,cream],[5.46,.05,.14,shadow],[5.64,.11,.2,cream],
    [6.19,.12,.13,shadow],[6.34,.16,.21,cream],[H-1,.05,.14,shadow],[H-.8,.12,.19,cream],
    [H-.45,.23,.33,cream],[H-.19,.28,.14,copper],[H-.06,.07,.1,copper]])
    rail(-.045,w+.045,y,z,size,col);
  for(let j=0;j<7;j++)box(w*j/7,w*(j+.47)/7,H-.77,H-.59,.21,0xe2caaa);
  // Fluted pilasters and two sizes of recessed sash.
  box(-.19,.19,6.46,H-1,.115,0xdbc3a6);
  for(const x of [-.095,0,.095])panel(x-.014,x+.014,6.86,H-1.45,.124,0xb69d80);
  for(const y of [6.48,H-1.37]){
    box(-.29,.29,y,y+.14,.21,cream);
    box(-.24,.24,y+.14,y+.28,.16,0xd3bc9e);
  }
  for(const [y,h,r] of [[6.94,10.82,.78],[12.32,H-1.68,.66]]){
    panel(m-r-.13,m+r+.13,y-.08,h+.16,.018,shadow);
    panel(m-r,m+r,y,h,.032,frame);
    const count=y<8?3:2;
    for(let j=0;j<count;j++){
      const low=y+.09+(h-y)*j/count,high=y+(h-y)*(j+1)/count-.055;
      panel(m-r+.095,m+r-.095,low,high,.05,[0x61757d,0x859699,0xa5b3b3][j]+(i%3)*0x030303);
      panel(m-r+.095,m+r-.095,low,low+.14,.052,glass);
    }
    box(m-r-.22,m+r+.22,y-.14,y,.18,cream);
    if(y<8){
      box(m-r-.21,m+r+.21,h+.13,h+.29,.19,0xb69e80);
      box(m-r-.27,m+r+.27,h+.29,h+.42,.25,cream);
    }
  }
  if(landing){
    panel(.06,w-.06,4.82,8.65,.24,iron);
    panel(.16,w-.16,.53,4.76,.08,0x514a40);
    for(const x of [m-.66,m+.66])panel(x-.58,x+.58,.84,4.38,.1,glass);
    rail(.06,w-.06,4.83,.21,.22,copper);
    return;
  }
  const y=door ? .17 : 1.04,r=.95,spring=3.86;
  panel(m-r-.1,m+r+.1,y,spring,.028,shadow);
  panel(m-r,m+r,y,spring,.043,frame);
  panel(m-r+.11,m+r-.11,y+.12,spring-.13,.063,door?0x304049:0x718387);
  if(door){
    rail(m-r,m+r,.21,.13,.18,cream);
    beam(b,p(m,y,.1),p(m,spring,.1),.082,iron);
    for(const x of [m-.12,m+.12])beam(b,p(x,1,.15),p(x,1.54,.15),.048,0xcdaa65);
  }else{
    panel(m-r+.11,m+r-.11,1.78+.16*(i%4),spring-.17,.072,0xc6c5ac);
    // Reflected silhouettes below the roller blinds.
    for(let j=0;j<6;j++){
      const l=m-r+.12+.275*j;
      panel(l,l+.27,y+.13,y+.29+((j*7+i)%5)*.075,.081,0x47565a);
    }
    box(m-r-.15,m+r+.15,y-.16,y,.15,cream);
  }
  const arc=(k,r,z)=>p(m+r*Math.cos(k*Math.PI/12),spring+r*Math.sin(k*Math.PI/12),z);
  for(let j=0;j<12;j++){
    face(b,[p(m,spring,.05),arc(j,r,.05),arc(j+1,r,.05)],frame);
    face(b,[arc(j,r,.08),arc(j,1.16,.12),arc(j+1,1.16,.12),arc(j+1,r,.08)],j%2?cream:0xd4bb98);
    if(j%2===0)beam(b,arc(j,.36,.074),arc(j,.86,.074),.027,0x938672);
  }
  box(m-.155,m+.155,4.78,5.19,.19,cream);
  rail(m-r,m+r,spring,.09,.095,iron);
  if(i>=7 && i<=10){
    const word=['BEER','BREAD','PIZZA','RESTAURANT'][i-7];
    const font={A:'25755',B:'65656',U:'55557',N:'57775',D:'65556',E:'74647',I:'72227',O:'25552',P:'65644',R:'65655',S:'34216',T:'72222',Z:'71247'};
    const k=.067;
    [...word].forEach((ch,n)=>{
      const left=m+(4*n-2*word.length+.5)*k;
      for(let row=0;row<5;row++)for(let j=0;j<3;j++)if(font[ch][row]&(4>>j))
        panel(left+j*k,left+(j+1)*k,5.79+(4-row)*k,5.79+(5-row)*k,.06,iron);
    });
  }
  if(!entry)return;
  // Round iron medallion on the main doorway and fanlight.
  for(let j=0;j<16;j++){
    const point=k=>p(m+.56*Math.cos(k*Math.PI/8),3.62+.56*Math.sin(k*Math.PI/8),.16);
    beam(b,point(j),point(j+1),.049,cream);
  }
  for(const offset of [-.12,0,.12]){
    beam(b,p(m+offset,3.33,.17),p(m+offset,3.86-.8*Math.abs(offset),.17),.035,cream);
    for(const dir of [-1,1])beam(b,p(m+offset,3.55,.17),p(m+offset+.08*dir,3.72,.17),.029,cream);
  }
  for(const x of [m-1.27,m+1.27]){
    box(x-.34,x+.34,.04,.58,.61,0xb39b80);
    for(let j=0;j<12;j++){
      const q=(k,h,r)=>p(x+r*Math.sin(k*Math.PI/6),h,.34+r*Math.cos(k*Math.PI/6));
      face(b,[q(j,.55,.27),q(j+1,.55,.27),q(j+1,5.18,.225),q(j,5.18,.225)],0xd6bd98);
    }
    for(const y of [.57,.74,5.04,5.22])box(x-.31,x+.31,y,y+.14,.65,cream);
  }
  box(-.15,w+.15,5.35,5.86,.76,0xc6ad8e);
  box(-.26,w+.26,5.86,6.03,.86,cream);
  box(-.3,w+.3,6.03,6.1,.9,copper);
}

const crossing=[[-290.8,-338.5],[-289.2,-340.4],[-273.5,-359],[-270.6,-356.4],[-286,-337.7],[-287.5,-335.9]];
export function isKingSpan({outer,lift,holes}){
  return lift===4.5 && !holes.length && outer.length===6 && crossing.every(p=>outer.some(q=>same(p,q)));
}

export function kingSpan(b,{bottom,top}){
  const [a,,d,e,,f]=crossing;
  const h=top-bottom;
  const steel=0x344342, trim=0x57625e;
  function point(u,v,y){
    const [x,z]=mix(mix(a,d,u),mix(f,e,u),v);
    return [x,bottom+y,z];
  }
  // Both faces follow the surveyed end cuts. The soffit stays at the
  // mapped clearance, with no supports in the right of way.
  for(const side of [0,1]){
    const p=(u,y,offset=0)=>point(side?u:1-u,side?1+offset:-offset,y);
    const strip=(l,r,y,k,col,z=0)=>face(b,[p(l,y,z),p(r,y,z),p(r,k,z),p(l,k,z)],col);
    strip(0,1,0,.54,steel);
    strip(0,1,h-.29,h,steel);
    for(let j=0;j<24;j++){
      const l=j/24,r=(j+1)/24;
      const tint=[.91,1,.94,.98,.96][j%5];
      const low=[22,38,41],high=[132,166,178];
      finishPanel(b,'glass',[p(l,.54),p(r,.54),p(r,h-.29),p(l,h-.29)],
        [...low,...low,...high,...high].map(x=>Math.round(x*tint)));
      beam(b,p(l,.46,.016),p(l,h-.16,.016),.055,trim);
      // Fine inner handrail and panel joints behind the truss.
      beam(b,p(l,.81,.012),p(r,.81,.012),.036,0xa4aaa4);
      if(j%4===0){
        const r=l+1/6;
        beam(b,p(l,.49,.019),p(r,h-.24,.019),.115,steel);
        beam(b,p(l,h-.24,.019),p(r,.49,.019),.115,steel);
      }
    }
    for(const [y,t] of [[.14,.22],[.47,.14],[1.08,.06],[2.22,.055],[h-.18,.22]])
      beam(b,p(0,y,.026),p(1,y,.026),t,steel);
    for(const u of [.015,.985])beam(b,p(u,.2,.03),p(u,h-.19,.03),.32,steel);
  }
  for(const v of [.075,.925])beam(b,point(0,v,h-.05),point(1,v,h-.05),.1,trim);
  for(let j=1;j<18;j++)beam(b,point(j/18,.02,h-.014),point(j/18,.98,h-.014),.028,trim);
  const plate=y=>[point(0,0,y),point(1,0,y),point(1,1,y),point(0,1,y)];
  face(b,plate(.46).reverse(),0x7a7b72);
  face(b,plate(h-.26),0xaba899);
  for(let j=1;j<8;j++){
    const u=j/8;
    beam(b,point(u,.31,h-.31),point(u,.69,h-.31),.068,0xffefcc,LAMP_TILE);
  }
  face(b,plate(0),0x353735);
  face(b,plate(h).reverse(),0x737b76);
  for(let j=1;j<12;j++){
    const u=j/12;
    beam(b,point(u,.02,.08),point(u,.98,.08),.14,trim);
    for(const v of [.14,.86])beam(b,point(u,v,.055),point(u+.034,v,.055),.08,0xf2dab0,LAMP_TILE);
  }
  return {eave:top};
}

// Join the setback to the municipal sidewalk centreline. Stay below the
// existing concrete surface so the curb and its joints remain visible.
function forecourt(b,path){
  const walk=[[-279,-361.78],[-261.4,-347.2],[-254,-341.5],[-231.3,-347.5]];
  const at=([x,z])=>[x,grade(ground,x,z)+.235,z];
  for(const [start,end,segment] of [[0,6,0],[6,8,1],[8,15,2]]){
    const walkAt=i=>mix(walk[segment],walk[segment+1],(i-start)/(end-start));
    for(let i=start;i<end;i++){
      const a=at(path[i]),d=at(path[i+1]),q=at(walkAt(i)),r=at(walkAt(i+1));
      face(b,[a,q,r],0xc7bba8);
      face(b,[a,r,d],0xc7bba8);
    }
  }
  const [x,y,z]=at([-263.05,-347.84]);
  const post=(lo,hi,size,col=iron)=>beam(b,[x,y+lo,z],[x,y+hi,z],size,col);
  post(-.24,.23,.36);
  post(.23,.83,.22);
  post(.83,4.64,.105);
  for(const h of [.24,.78,4.14,4.55,5.24])post(h,h+.072,h>4.5?.52:.26);
  post(4.61,5.24,.4,0xe3dcc5);
  for(const dx of [-1,1])for(const dz of [-1,1]){
    const corner=[x+.26*dx,y+5.29,z+.26*dz];
    beam(b,[x+.19*dx,y+4.62,z+.19*dz],corner,.035,iron);
    beam(b,corner,[x,y+5.55,z],.085,iron);
  }
  post(5.43,5.68,.085);
}
