// Architectural treatments are inferred. The run's original window coordinate
// continues across changes of direction, including short edges at setbacks.
const styles = [
  ['masonry',0xa34830,0xe2c39a],
  ['stone',0xd2b892,0xf4deba],
  ['brick',0x883e35,0xcda77c],
  ['brick',0xc18b64,0xe8ccac],
  ['masonry',0xbc6842,0xf5dfba],
  ['stone',0x818985,0xcac4ae],
];

export function sections(plan, bays) {
  const tower=plan.family==='tower';
  const result=[];
  let left=0;
  for(let i=0;left<bays;i++){
    const seed=(plan.seed>>>6)+i*7;
    const span=tower?bays:3+((seed>>>1)%3);
    const right=bays-left<span+2?bays:left+span;
    const [tile,colour,trim]=tower?['tower',plan.colour,0xced1c7]:styles[seed%styles.length];
    result.push({left,right,tile,colour,trim,seed});
    left=right;
  }
  return result;
}

export function upperStoreys(b,T,rgb,sections,p,q,ua,ub,band,top,clearance,encode=tile=>tile) {
  if(ub<=ua) return;
  const dx=q[0]-p[0], dz=q[1]-p[1], len=Math.hypot(dx,dz);
  const at=(u,d=0)=>{
    const t=(u-ua)/(ub-ua);
    return [p[0]+dx*t-dz*d/len,p[1]+dz*t+dx*d/len];
  };
  const floor=(top-band.split)/band.floors;
  function quad(a,c,lo,hi,colour,tile,u0,u1,v0,v1) {
    if(tile!==T.plain) tile=encode(tile);
    const n=b.nv;
    b.vert(a[0],lo,a[1],colour,u0,v0,tile);
    b.vert(c[0],lo,c[1],colour,u1,v0,tile);
    b.vert(c[0],hi,c[1],colour,u1,v1,tile);
    b.vert(a[0],hi,a[1],colour,u0,v1,tile);
    b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
  }
  function cap(points,y,colour,up) {
    const n=b.nv;
    for(const [x,z] of points) b.vert(x,y,z,colour,0,0,T.plain);
    for(let i=1;i<points.length-1;i++){
      if(up) b.tri(n,n+i+1,n+i);
      else b.tri(n,n+i,n+i+1);
    }
  }
  for(const s of sections) {
    const l=Math.max(s.left,ua), r=Math.min(s.right,ub);
    if(r-l<1e-7) continue;
    const wall=rgb(s.colour), stone=rgb(s.trim), shade=rgb(s.trim,0.46);
    const crown=band.floors>=3 && s.tile!=='tower' && s.tile!=='masonry';
    const last=crown?top-floor:top;
    const repeat=s.tile==='brick' && (s.seed&1) ? 2 : 1;
    quad(at(l),at(r),band.split,last,wall,T[s.tile],l*repeat,r*repeat,band.floors-(crown?1:0),0);
    if(crown) quad(at(l),at(r),last,top,wall,T.masonry,l,r,1,0);
    if(s.tile==='tower' || r-l<0.35) continue;
    // Projecting cap and shadow line above the principal storeys.
    const y=crown?last:top-0.34;
    const a=at(l,0.22), c=at(r,0.22);
    quad(a,c,y-0.12,y+0.045,stone,T.plain,0,1,1,0);
    cap([at(l),at(r),c,a],y+0.045,stone,true);
    cap([at(l),at(r),c,a],y-0.12,shade,false);
    for(const edge of [l,r]) {
      if(edge!==s.left && edge!==s.right) continue;
      const x=edge===l?edge:edge-0.055;
      quad(at(x,0.065),at(x+0.055,0.065),band.split,top,stone,T.plain,0,1,1,0);
    }
    // A single canted oriel per eligible section, entirely above the shops.
    const mid=s.left+Math.floor((s.right-s.left)/2)+0.5;
    if(!clearance || band.floors<2 || s.seed%3===0 || mid-0.48<l || mid+0.48>r) continue;
    const depth=0.68;
    if(clearance(at(mid-0.48),at(mid+0.48),depth)<depth) continue;
    const outline=[at(mid-0.46),at(mid-0.29,depth),at(mid+0.29,depth),at(mid+0.46)];
    const levels=Math.min(4,band.floors-1);
    const low=band.split+0.13, high=band.split+levels*floor;
    for(let j=0;j<3;j++){
      const A=outline[j],B=outline[j+1];
      quad(A,B,low,high, rgb(s.seed%2?0x39625e:0x5d4640),T.stone,0,1,levels,0);
      quad(A,B,high,high+0.16,stone,T.plain,0,1,1,0);
      quad(A,B,low-0.14,low,shade,T.plain,0,1,1,0);
    }
    cap(outline,high+0.16,shade,false);
    cap(outline,low-0.14,shade,true);
  }
}

// Closed stepped or pedimented parapets. All relief fits between the
// existing parapet lip and the measured building high point.
export function parapet(b,T,P,Q,p,q,lip,top,trim,dark,seed) {
  const length=Math.hypot(Q[0]-P[0],Q[1]-P[1]);
  if(length<9.6) return;
  const count=Math.min(5,Math.max(1,Math.round(length/19)));
  const mix=(a,c,t)=>[a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t];
  for(let k=0;k<count;k++){
    const type=(seed+k)%4;
    if(!type) continue;
    const inset=type===1?0.24:0.09;
    const levels=type===1?[[0,0.18],[0.50,1],[1,0.18]]:
      type===2?[[0,0.55],[0.27,0.55],[0.27,1],[0.73,1],[0.73,0.55],[1,0.55]]:
      [[0,1],[1,1]];
    let prev;
    for(const [t,h] of levels){
      const f=(k+inset+t*(1-2*inset))/count;
      const a=mix(P,Q,f), c=mix(p,q,f);
      const y=lip+h*(top-lip), n=b.nv;
      b.vert(a[0],lip,a[1],dark,0,0,T.plain);
      b.vert(c[0],lip,c[1],dark,0,0,T.plain);
      b.vert(a[0],y,a[1],trim,0,0,T.plain);
      b.vert(c[0],y,c[1],trim,0,0,T.plain);
      if(prev===undefined){
        b.tri(n,n+2,n+3); b.tri(n,n+3,n+1);
      }else{
        const m=n-4;
        if(t!==prev){
          b.tri(m,n,n+2); b.tri(m,n+2,m+2);
          b.tri(m+1,m+3,n+3); b.tri(m+1,n+3,n+1);
        }
        b.tri(m+2,n+2,n+3); b.tri(m+2,n+3,m+3);
      }
      if(t===1){b.tri(n,n+1,n+3); b.tri(n,n+3,n+2);}
      prev=t;
    }
  }
}
