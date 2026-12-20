// Work in metres. A footprint may be an overhanging roof. Keep its original
// coordinates, but do not put inferred ground-floor detail into a walking path.
export function streetIndex() {
  const cells = new Map();
  function visit(a,b,pad,fn) {
    const lo = (u,v)=>Math.floor((Math.min(u,v)-pad)/32);
    const hi = (u,v)=>Math.floor((Math.max(u,v)+pad)/32);
    for(let i=lo(a[0],b[0]);i<=hi(a[0],b[0]);i++)
      for(let j=lo(a[1],b[1]);j<=hi(a[1],b[1]);j++) fn(i*65536+j);
  }
  function add(a,b,r=0) {
    const seg={a,b,r};
    visit(a,b,r,k=>{
      if(!cells.has(k)) cells.set(k,[]);
      cells.get(k).push(seg);
    });
  }
  function clearance(a,b,limit) {
    const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
    if (!len) return 0;
    const ux=dx/len, uz=dz/len;
    let best=limit;
    visit(a,b,limit,k=>{
      for(const s of cells.get(k)||[]) {
        const d=stripMin(a,ux,uz,0,len,s.a,s.b,s.r);
        if(d!=null && d>=-s.r) best=Math.min(best,Math.max(0,d-s.r-0.06));
        else if(d!=null && stripMin(a,-ux,-uz,-len,0,s.a,s.b,s.r)<=s.r) best=0;
      }
    });
    return best;
  }
  return {add,clearance,near:p=>cells.get(Math.floor(p[0]/32)*65536+Math.floor(p[1]/32))||[]};
}

// Clip an edge to a slab along u, then find its nearest signed normal
// coordinate. This catches a narrow projection even between two samples.
function stripMin(p,ux,uz,lo,hi,a,b,pad=0) {
  const ax=a[0]-p[0], az=a[1]-p[1], dx=b[0]-a[0], dz=b[1]-a[1];
  const x=ax*ux+az*uz, vx=dx*ux+dz*uz;
  lo-=pad; hi+=pad;
  if(Math.min(x,x+vx)>hi || Math.max(x,x+vx)<lo) return null;
  const y=az*ux-ax*uz, vy=dz*ux-dx*uz;
  if(Math.abs(vx)<1e-8) return Math.min(y,y+vy);
  const t0=(lo-x)/vx, t1=(hi-x)/vx;
  return y+vy*(vy<0?Math.min(1,Math.max(t0,t1)):Math.max(0,Math.min(t0,t1)));
}

export function footprintIndex(buildings,core) {
  const walls=streetIndex();
  for(const item of buildings) {
    const p=item.p;
    if(item.m>2.5 || p.length<6 || !core(p[0]/10,-p[1]/10)) continue;
    for(let i=0,j=p.length-2;i<p.length;j=i,i+=2) {
      const a=[p[j]/10,-p[j+1]/10], b=[p[i]/10,-p[i+1]/10];
      walls.add(a,b,6);
    }
  }
  return walls;
}

// Positive offsets point away from the street. Only borrow width from
// surplus paved margins. Never move the surveyed centreline or the wall.
// With reach > 0 (a commercial frontage) the building-side edge runs out to
// the wall when one stands within reach of the walk, so no verge shows.
export function fitWalk(pts,side,width,walls,spare,reach=0) {
  const sign=side===0?-1:1;
  const met=pts.map(()=>false), walled=pts.map(()=>Infinity);
  const outer=pts.map((p,i)=>{
    const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(!len) return width/2;
    const u=sign*(b[0]-a[0])/len,v=sign*(b[1]-a[1])/len;
    const span=Math.max(Math.hypot(p[0]-a[0],p[1]-a[1]),Math.hypot(p[0]-b[0],p[1]-b[1]));
    let wall=Infinity;
    for(const s of walls.near(p)) {
      const d=stripMin(p,u,v,-span,span,s.a,s.b);
      if(d!=null && d>=-1.5) wall=Math.min(wall,d-0.06);
    }
    walled[i]=wall;
    if(reach && wall>width/2 && wall<=width/2+reach) { met[i]=true; return wall; }
    return Math.max(-width/2+0.15,Math.min(width/2,wall));
  });
  // Carry the frontage across breaks under 30 m: into a recessed forecourt
  // up to its wall, else straight across (a lane or a gap between buildings).
  if(reach) {
    const along=[0];
    for(let i=1;i<pts.length;i++) along.push(along[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    for(let i=0;i<pts.length;i++) {
      if(met[i] || outer[i]<width/2) continue;
      const a=met.findLastIndex((m,j)=>m&&j<i), b=met.findIndex((m,j)=>m&&j>i);
      if(a<0 || b<0 || along[b]-along[a]>30) continue;
      const f=(along[i]-along[a])/(along[b]-along[a]);
      const across=(1-f)*outer[a]+f*outer[b];
      outer[i]=walled[i]<=across+16 ? walled[i] : Math.max(outer[i],across);
    }
  }
  // A transition can only reduce the available setback, never cut a corner.
  const inner=outer.map(d=>Math.min(width/2+spare,Math.max(width/2,Math.min(2.4,width)-d)));
  for(const step of [1,-1]) {
    for(let i=step>0?1:pts.length-2;i>=0&&i<pts.length;i+=step) {
      const j=i-step, run=Math.hypot(pts[i][0]-pts[j][0],pts[i][1]-pts[j][1]);
      inner[i]=Math.max(inner[i],inner[j]-0.14*run);
      // Keep the building-side edge close to recesses in the actual footprint.
    }
  }
  return outer.map((d,i)=>side===0?[inner[i],d]:[d,inner[i]]);
}

// Symmetric kernel preserves a constant slope while softening terrain
// triangle boundaries. Bound the correction so pavement stays above the mesh.
export function grade(g,x,z) {
  const y=g.heightAt(x,z);
  const sum=g.heightAt(x-3,z)+g.heightAt(x+3,z)+g.heightAt(x,z-3)+g.heightAt(x,z+3);
  return y+Math.max(-0.065,Math.min(0.12,(sum-4*y)/6));
}
