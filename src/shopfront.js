// Inferred architectural details. All faces join the existing solid building batch.
// The local frame runs left to right along clockwise walls, with depth toward the street.
const paints = [0x145956, 0xa13729, 0x213b59, 0xd18a36, 0x445e3e, 0x682f43];
export function shopfronts(b, T, rgb, run, band, plan, terrain, top, clearance) {
  const { bays, split } = band;
  const pitch = run.len / bays;
  const stone = rgb(plan.family === 'tower' ? 0xb8bdba : 0xe0c9a4);
  const dark = rgb(0x242a30), brass = rgb(0xe0ae59);
  const group = plan.family === 'tower' ? 4 : 2 + (plan.seed % 2);
  let distance = 0;
  for (const [a, q] of run.edges) {
    const dx = q[0] - a[0], dz = q[1] - a[1], length = Math.hypot(dx,dz);
    const start = distance;
    distance += length;
    if (length < 0.15) continue;
    const ux = dx / length, uz = dz / length;
    const point = (x,y,d) => [a[0]+ux*x-uz*d,y,a[1]+uz*x+ux*d];
    function face(A,B,C,D,c,t=T.plain,u=1) {
      const n=b.nv;
      b.vert(...A,c,0,1,t); b.vert(...B,c,u,1,t);
      b.vert(...C,c,u,0,t); b.vert(...D,c,0,0,t);
      b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
    }
    const panel = (l,r,lo,hi,d,c,t,u) => face(point(l,lo,d),point(r,lo,d),point(r,hi,d),point(l,hi,d),c,t,u);
    // Folded profiles give canopies, ledges and pilasters real side silhouettes.
    function ledge(l,r,y,h,d,drop,c) {
      const A=point(l,y,0), B=point(r,y,0), C=point(r,y-drop,d), D=point(l,y-drop,d);
      const E=point(l,y-h,0), F=point(r,y-h,0), G=point(r,y-drop-h,d), H=point(l,y-drop-h,d);
      face(D,C,B,A,c); face(H,G,C,D,c); face(E,F,G,H,dark);
      face(E,H,D,A,c); face(G,F,B,C,c);
    }
    ledge(0,length,split+0.08,0.23,0.43,0,stone);
    if (length > 5) ledge(0,length,top-0.08,0.18,0.51,0,stone);
    for (let i=0;i<bays;i+=group) {
      const last=Math.min(i+group,bays);
      const l=Math.max(0,i*pitch-start), r=Math.min(length,last*pitch-start);
      if (r-l<0.28) continue;
      const order = Math.floor(i/group);
      const kind = (plan.seed + order*5) % 3;
      const paint = rgb(paints[((plan.seed>>>8)+order*5)%paints.length]);
      const trim = kind===0 ? dark : paint;
      panel(l,r,split-1.02,split-0.15,0.08,trim);
      panel(l,r,split-0.96,split-0.90,0.095,brass);
      const depth=kind===0 ? 0.95 : 1.55;
      const drop=kind===0 ? 0.03 : 0.54;
      if (r-l>1) {
        ledge(l+0.08,r-0.08,split-1.0,0.19,depth,drop,trim);
        if (kind===2) {
          for (let j=0;j<6;j++) {
            const x=l+0.1+(r-l-0.2)*j/6, w=(r-l-0.2)/12;
            face(point(x,split-1-drop+0.012,depth),point(x+w,split-1-drop+0.012,depth),
              point(x+w,split-0.988,0),point(x,split-0.988,0),stone);
          }
        }
      }
      if (r-l<2.2) continue;
      const centre = i*pitch-start + (kind===1 ? last-i-0.5 : 0.5)*pitch;
      if (centre < l+0.95 || centre > r-0.95) continue;
      const [x,,z]=point(centre,0,0);
      const floor=terrain(x,z);
      const lintel=Math.min(floor+2.75,split-1.04);
      if (lintel-floor < 2.05 || floor < band.grade-1.4) continue;
      const w = kind===0 ? 0.94 : 0.73;
      const at=t=>[a[0]+ux*t,a[1]+uz*t];
      const room=clearance?.(at(centre-w-0.27),at(centre+w+0.27),0.56) ?? 0.56;
      if (room<0.56) {
        // Flush threshold at a constrained frontage. Omit projecting piers and steps.
        panel(centre-w,centre+w,floor,lintel,0.015,paint,T.door,kind===0?2:1);
        continue;
      }
      panel(centre-w-0.17,centre+w+0.17,floor-0.08,lintel+0.1,0.10,dark);
      panel(centre-w,centre+w,floor,lintel,0.13,paint,T.door,kind===0?2:1);
      for (const sign of [-1,1]) {
        const post=centre+sign*(w+0.11);
        const left=post-0.1, right=post+0.1;
        panel(left,right,floor,lintel,0.38,stone);
        for (const s of [-1,1]) {
          const edge=post+s*0.1, f=s===1?0.38:0, back=0.38-f;
          face(point(edge,floor,f),point(edge,floor,back),point(edge,lintel,back),point(edge,lintel,f),stone);
        }
      }
      ledge(centre-w-0.27,centre+w+0.27,lintel+0.12,0.16,0.49,0,stone);
      ledge(centre-w-0.24,centre+w+0.24,floor+0.09,0.19,0.56,0,stone);
    }
  }
}

// A conservative clearance disc avoids clipping roof plant through concave outlines.
export function roofSeat(ring) {
  const x=ring.reduce((s,p)=>s+p[0],0)/ring.length;
  const z=ring.reduce((s,p)=>s+p[1],0)/ring.length;
  let inside=false, radius=Infinity, longest=0, ux=1, uz=0;
  for (let i=0;i<ring.length;i++) {
    const [a,b]=ring[i], [c,d]=ring[(i+1)%ring.length];
    if ((b>z)!==(d>z) && x<a+(z-b)*(c-a)/(d-b)) inside=!inside;
    const dx=c-a,dz=d-b,len=Math.hypot(dx,dz);
    if (!len) continue;
    if (len>longest) { longest=len; ux=dx/len; uz=dz/len; }
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(len*len)));
    radius=Math.min(radius,Math.hypot(x-a-dx*t,z-b-dz*t));
  }
  return inside && radius>4 ? {x,z,radius,ux,uz} : null;
}

export function roofPlant(b,T,rgb,seat,deck,top,seed) {
  const {x,z,radius,ux,uz}=seat;
  const size=Math.min(7,radius*0.72);
  const point=(u,v,y)=>[x+ux*u-uz*v,y,z+uz*u+ux*v];
  function box(l,r,a,c,lo,hi,col,cap) {
    const s=b.nv;
    for (const y of [lo,hi]) for (const [u,v] of [[l,a],[l,c],[r,c],[r,a]]) {
      b.vert(...point(u,v,y),y===lo?col:cap,0,0,T.plain);
    }
    for(let i=0;i<4;i++) {
      const p=s+i,q=s+(i+1)%4;
      b.tri(p,q,q+4); b.tri(p,q+4,p+4);
    }
    b.tri(s+4,s+5,s+6); b.tri(s+4,s+6,s+7);
  }
  const metal=rgb(0x46545a), rim=rgb(0xabb1ac), vent=rgb(0x273138);
  box(-size,0.1*size,-size*0.47,size*0.47,deck,top-0.14,metal,rim);
  box(-size-0.12,0.1*size+0.12,-size*0.47-0.12,size*0.47+0.12,top-0.14,top,metal,metal);
  const count=seed%3+1;
  for(let i=0;i<count;i++) {
    const v=(i-(count-1)*0.5)*size*0.45, h=deck+(top-deck)*0.48;
    box(size*0.36,size*0.9,v-size*0.18,v+size*0.18,deck,h,metal,rim);
    box(size*0.44,size*0.82,v-size*0.13,v+size*0.13,h,h+0.045,vent,vent);
  }
}
