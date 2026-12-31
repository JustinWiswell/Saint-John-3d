// The wharves' water edges: which sides of a level deck face the harbour (see world.addBoardwalks).

/**
 * Runs of a deck's outline (a ring of [x, z] with a positive areaXZ) that face the water: edges whose
 * outside, 3 m out from their middle, is well below the deck (the seabed or the harbour). Returns
 * lists of points, each run in order along the ring.
 */
export function waterRuns(ring, y, heightAt) {
  const n = ring.length;
  const wet = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    // ring with a positive areaXZ: (dz, -dx) points out of it
    const ox = (bz - az) / l * 3; const oz = -(bx - ax) / l * 3;
    const mx = (ax + bx) / 2 + ox; const mz = (az + bz) / 2 + oz;
    wet.push(heightAt(mx, mz) < Math.min(1, y - 3));
  }
  if (wet.every(Boolean)) return [ring.concat([ring[0]])];
  const runs = [];
  // start just after a dry edge, so no run is split across the ring's first point
  const start = wet.indexOf(false) + 1;
  let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (wet[i]) {
      if (!cur) cur = [ring[i]];
      cur.push(ring[(i + 1) % n]);
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs;
}


/**
 * A boardwalk's line along a water run, evened out: spikes (a point the edge runs out to and
 * straight back from) dropped, then the small jogs of the traced outline straightened
 * (Douglas-Peucker, tol metres), so the planks and railing run in clean straight lengths. The
 * run's two ends stay where they are.
 */
export function smoothRun(run, tol = 2) {
  let pts = run.slice();
  // spikes: the edge turns back on itself by more than 120 degrees
  for (let changed = true; changed && pts.length > 2;) {
    changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i]; const [cx, cz] = pts[i + 1];
      const ux = bx - ax; const uz = bz - az; const vx = cx - bx; const vz = cz - bz;
      const cos = (ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
      if (cos < -0.5) { pts.splice(i, 1); changed = true; break; }
    }
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a]; const [bx, bz] = pts[b];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    let far = -1; let dmax = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / l;
      if (d > dmax) { dmax = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// At the Market Square bend a 20 m terrain triangle runs diagonally from
// the harbour bottom to the land behind the boardwalk. Lower only the
// rendered strip at the wall. Keep the survey, road grade and tide intact.
export function fitMarketBend(part,levels){
  if(Math.abs(part.cx+505)>part.r+65||Math.abs(part.cz+309)>part.r+65)return part;
  const ring=levels.find(a=>a.name==='Market Square')?.pts;
  const i=ring?.findIndex(([x,z])=>Math.hypot(x+506.4,z+310)<.5);
  if(!(i>0)||!ring[i+2])return part;
  const [a,b,c,d]=ring.slice(i-1,i+3);
  const bank=([u,v],[s,t])=>{
    const dx=s-u,dz=t-v,len=Math.hypot(dx,dz);
    return (x,z)=>((x-u)*dz-(z-v)*dx)/len;
  };
  const edges=[bank(a,b),bank(b,c),bank(c,d)];
  // Rise back to deck grade within 5 m on the inland side. Taper the
  // correction at both ends where the wall turns away again.
  function cap(x,z){
    return -6.3+2.6*Math.max(0,...edges.map(f=>f(x,z)),z+275,-322-z);
  }
  const pos=Array.from(part.pos),col=Array.from(part.col);
  const midpoints=new Map();
  function midpoint(p,q){
    const key=Math.min(p,q)*65536+Math.max(p,q);
    if(midpoints.has(key))return midpoints.get(key);
    const k=pos.length/3;
    for(let j=0;j<3;j++){
      pos.push((pos[p*3+j]+pos[q*3+j])/2);
      col.push(Math.round((col[p*3+j]+col[q*3+j])/2));
    }
    midpoints.set(key,k);
    return k;
  }
  function refine(indices){
    const out=[];
    function triangle(p,q,r){
      const x=pos[p*3],z=pos[p*3+2],u=pos[q*3],v=pos[q*3+2],s=pos[r*3],t=pos[r*3+2];
      const left=Math.min(x,u,s),right=Math.max(x,u,s),top=Math.min(z,v,t),bottom=Math.max(z,v,t);
      if(right< -526||left> -485||bottom< -328||top> -268||
         Math.max(right-left,bottom-top)<=2.6 || Math.max(pos[3*p+1],pos[3*q+1],pos[3*r+1])< -6.3){
        out.push(p,q,r);return;
      }
      const m=midpoint(p,q),n=midpoint(q,r),o=midpoint(r,p);
      triangle(p,m,o);triangle(m,q,n);triangle(o,n,r);triangle(m,n,o);
    }
    for(let j=0;j<indices.length;j+=3)triangle(indices[j],indices[j+1],indices[j+2]);
    return out;
  }
  const near=refine(part.near),far=refine(part.far);
  for(let k=0;k<pos.length;k+=3){
    const x=pos[k],z=pos[k+2];
    if(x>=-526&&x<=-485&&z>=-328&&z<=-268)pos[k+1]=Math.min(pos[k+1],cap(x,z));
  }
  const Index=pos.length/3>65535?Uint32Array:Uint16Array;
  return {...part,pos:Float32Array.from(pos),col:Uint8Array.from(col),near:Index.from(near),far:Index.from(far)};
}
