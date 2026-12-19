import {footprintIndex,streetIndex,fitWalk,grade} from './street-fit.js';
// Source lines in local decimetres. Width and curb height are estimates where
// absent. Keep the municipal data separate from the routing/collision network.
const surfaces = {
  Concrete: [0xc4bfb3,1], Asphalt: [0x66686b,0], Brick: [0xa7624b,2],
  Cobblestone: [0x918981,3], Miscellaneous: [0xaaa69c,0],
};

export function walkWidth(width, core, kind) {
  if (width > 0) return width;
  if (!core) return 1.65;
  return kind === 'tertiary' || kind === 'secondary' ? 3.6 : 2.5;
}

export function pavement(world, data, ground, densify, ribbon, rgb8, inCore) {
  const origin = world.data.origin;
  if (!origin || !ground.ready || !['lat','lon','mLat','mLon'].every(k=>Math.abs(origin[k]-data.origin[k])<1e-5)) return;
  const edges = new Map([['King Street',[]],['Germain Street',[]]]);
  const walls=footprintIndex(world.data.buildings||[],inCore);
  const paths=streetIndex();
  world.walkClearance=paths.clearance;
  // Within r metres of a municipal sidewalk (trees keep off them).
  world.onSidewalk=(x,z,r)=>paths.near([x,z]).some(({a,b,r:half})=>{
    const dx=b[0]-a[0], dz=b[1]-a[1], len2=dx*dx+dz*dz||1e-9;
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/len2));
    return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)<half+r;
  });
  for (const [,material,width,type,p] of data.rows) {
    const line=[];
    for (let i=0;i<p.length;i+=2) line.push([p[i]/10,p[i+1]/10]);
    const central=inCore(...line[0]);
    const detailed=central && Math.abs(line[0][0])<260 && Math.abs(line[0][1]+350)<140;
    const pts=densify(line,detailed?1.2:central?7:17);
    const [x,z]=pts[Math.floor(pts.length/2)];
    const core=inCore(x,z);
    let road=core ? world.nearestRoad(x,z,18,12) : null;
    const w=walkWidth(width,core,road?.road.k);
    const a=pts[0], end=pts.at(-1);
    const dx=end[0]-a[0], dz=end[1]-a[1];
    if (detailed && pts.length>6) {
      // At a junction the nearest road can be the cross street.
      for (const t of [0.3,0.7]) {
        if(road && Math.abs(dx*road.dirX+dz*road.dirZ)>0.9*Math.hypot(dx,dz)) break;
        const q=pts[Math.floor(pts.length*t)];
        const hit=world.nearestRoad(...q,18,12);
        if(hit) road={...hit,x:hit.x+x-q[0],z:hit.z+z-q[1]};
      }
    }
    const aligned=road && !(road.road.f & 2) && Math.hypot(dx,dz)>1 &&
      Math.abs(dx*road.dirX+dz*road.dirZ)>0.90*Math.hypot(dx,dz);
    const side=aligned && (road.z-z)*dx-(road.x-x)*dz>0?0:1;
    const king=aligned && world.roadName(road.road)==='King Street';
    const spare=king?Math.max(0,Math.min(1.6,road.dist-road.road.w/2-w/2-0.3)):0;
    const widths=aligned && !width ? fitWalk(pts,side,w,walls,spare,king?24:0) : null;
    if (central) for(let i=1;i<line.length;i++) paths.add(line[i-1],line[i],w/2);
    const [colour,tile]=surfaces[material] || surfaces.Miscellaneous;
    const b=world.builder(x,z,'sidewalk');
    const base=rgb8(colour);
    const dropped=type==='Dropped';
    let distance=0, previous=-1;
    const start=b.nv;
    ribbon(b,pts,w/2,(mesh,u,v,i)=>{
      if (previous!==i && i>0) distance+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
      previous=i;
      const shade=ground.shadeAt(u,v)/1.25;
      mesh.vert(u,(central?grade(ground,u,v):ground.heightAt(u,v))+(dropped?0.16:0.27),v,
        base.map(c=>Math.min(255,Math.round(c*shade))),distance,(mesh.nv-start)%2*w,tile);
    },widths);
    if (!aligned) continue;
    if ((detailed || Math.abs(z+350)<140) && edges.has(world.roadName(road.road))) {
      const curb=i=>[b.pos[(start+2*i+side)*3],b.pos[(start+2*i+side)*3+2]];
      for(let i=1;i<pts.length;i++) edges.get(world.roadName(road.road)).push([curb(i-1),curb(i),0]);
    }
    if (dropped) continue;
    // Fill only narrow gaps along the commercial street frontage.
    const margin=road.dist-w/2-road.road.w/2;
    const toward=side===0?1:-1;
    if (margin>0 && margin<3.5 && road.road.k!=='service' && !(Math.abs(z+350)<100 && edges.has(world.roadName(road.road)))) {
      const apron=world.builder(x,z,'road');
      const length=Math.hypot(dx,dz);
      for (let i=0;i<pts.length;i++) {
        const j=(start+2*i+side)*3;
        const u=b.pos[j], v=b.pos[j+2];
        const k=world.pavedVertex(apron,u,v,0.15);
        world.pavedVertex(apron,u-toward*dz*(margin+0.7)/length,v+toward*dx*(margin+0.7)/length,0.15);
        if(i){ apron.tri(k-2,k-1,k); apron.tri(k,k-1,k+1); }
      }
    }
    for (let i=0;i<pts.length;i++) {
      const j=(start+2*i+side)*3;
      const px=b.pos[j], py=b.pos[j+1], pz=b.pos[j+2];
      const k=b.vert(px,py,pz,[135,129,117]);
      b.vert(px,py-0.28,pz,[38,36,34]);
      if (i) { b.tri(k-2,k-1,k); b.tri(k,k-1,k+1); }
    }
  }
  // Estimate curb returns only where the two roads have paired municipal
  // sidewalks. No synthetic crossing marks or changes to the route graph.
  const profiles=new Map();
  world.curbProfiles=new Map();
  for (const r of world.data.roads || []) {
    const name=world.roadName(r);
    if (!['King Street','Germain Street'].includes(name) || r.f & 10) continue;
    const line=[];
    for (let i=0;i<r.p.length;i+=2) line.push([r.p[i]/10,-r.p[i+1]/10]);
    if (line.length<2) continue;
    const pts=densify(line,1.6).filter(([x,z])=>Math.abs(x)<220 && Math.abs(z+350)<105);
    if(pts.length<2) continue;
    const widths=fitMargins(pts,edges.get(name),r.w/2);
    if (!widths) continue;
    const b=world.builder(...pts[0],'road');
    for(const side of [0,1]) {
      ribbon(b,pts,0,(b,x,z)=>world.pavedVertex(b,x,z,0.15),
        widths.map(w=>side===0?[w[0],0]:[0,w[1]]));
    }
    profiles.set(name,{pts,widths});
    world.curbProfiles.set(r,{pts,widths});
  }
  const king=profiles.get('King Street'), cross=profiles.get('Germain Street');
  if(king && cross) {
    const b=world.builder(...king.pts[0],'road');
    for(const fan of cornerFans(king,cross)) {
      const start=b.nv;
      for(const [x,z] of fan) world.pavedVertex(b,x,z,0.15);
      for(let i=2;i<fan.length;i++) b.tri(start,start+i-1,start+i);
    }
  }
}

export function cornerFans(a,b) {
  const i=a.pts.findIndex(([x,z])=>b.pts.some(([u,v])=>Math.hypot(u-x,v-z)<0.05));
  if(i<0) return [];
  const [x,z]=a.pts[i];
  const j=b.pts.findIndex(([u,v])=>Math.hypot(u-x,v-z)<0.05);
  function axis(pts,k) {
    const p=pts[k-1],q=pts[k+1];
    if(!p || !q) return null;
    const len=Math.hypot(q[0]-p[0],q[1]-p[1]);
    return len ? [(q[0]-p[0])/len,(q[1]-p[1])/len] : null;
  }
  const u=axis(a.pts,i),v=axis(b.pts,j);
  if(!u || !v) return [];
  const det=u[0]*v[1]-u[1]*v[0];
  if(Math.abs(det)<0.92) return [];
  // Sample the curb where each arc meets it. The width at the middle
  // of the junction may differ by metres from the width on approach.
  function reach(profile,k,step,side,run) {
    for (let n=k+step;n>=0 && n<profile.pts.length;n+=step) {
      const [px,pz]=profile.pts[n];
      const dist=Math.hypot(px-x,pz-z);
      if(dist<run) continue;
      const [ax,az]=profile.pts[n-step];
      const prev=Math.hypot(ax-x,az-z);
      const f=(run-prev)/Math.max(1e-6,dist-prev);
      return ((1-f)*profile.widths[n-step][side]+f*profile.widths[n][side])/Math.abs(det);
    }
    return profile.widths[k][side]/Math.abs(det);
  }
  const fans=[];
  for(const s of [-1,1]) for(const t of [-1,1]) {
    const sideA=t*det>0?0:1, sideB=s*det<0?0:1;
    const alongA=l=>reach(a,i,s,sideA,l);
    const alongB=r=>reach(b,j,t,sideB,r);
    const pt=(l,r)=>[x+s*u[0]*l+t*v[0]*r,z+s*u[1]*l+t*v[1]*r];
    const halfA=alongA(alongB(0));
    const halfB=alongB(halfA);
    const radius=Math.min(2.4,halfA/2,halfB/2);
    const fan=[pt(halfB-1.5,halfA-1.5),pt(alongB(halfA+radius)-1,halfA+radius)];
    for(let k=0;k<=8;k++) {
      const theta=k*Math.PI/16;
      const l=radius*(1-Math.cos(theta)),r=radius*(1-Math.sin(theta));
      fan.push(pt(alongB(halfA+r)+l,alongA(halfB+l)+r));
    }
    fan.push(pt(halfB+radius,alongA(halfB+radius)-1));
    fans.push(fan);
  }
  return fans;
}

// Intersect each normal with parallel municipal lines. Bridge short gaps at
// cross streets by interpolation, without extending a single-sided estimate.
export function fitMargins(pts,edges,half) {
  const widths=pts.map(([x,z],i)=>{
    const p=pts[Math.max(0,i-1)], q=pts[Math.min(i+1,pts.length-1)];
    const len=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const u=(q[0]-p[0])/len, v=(q[1]-p[1])/len;
    const row=[Infinity,Infinity];
    for (const [[a,b],[c,d],w] of edges) {
      const along=(c-a)*u+(d-b)*v;
      if (!along || Math.abs(along)<0.94*Math.hypot(c-a,d-b)) continue;
      const t=((x-a)*u+(z-b)*v)/along;
      if (t<0 || t>1) continue;
      const dist=(b+t*(d-b)-z)*u-(a+t*(c-a)-x)*v;
      const side=dist>0?0:1;
      if (Math.abs(dist)>half && Math.abs(dist)<17)
        row[side]=Math.min(row[side],Math.max(half,Math.abs(dist)-w/2+(w?0.12:0.015)));
    }
    return row;
  });
  for (const side of [0,1]) {
    const good=widths.map((w,i)=>i).filter(i=>Number.isFinite(widths[i][side]));
    if (!good.length) return null;
    for (let i=0;i<pts.length;i++) {
      if (Number.isFinite(widths[i][side])) continue;
      const a=good.findLast(j=>j<i), b=good.find(j=>j>i);
      const gap=j=>j==null?Infinity:Math.hypot(pts[i][0]-pts[j][0],pts[i][1]-pts[j][1]);
      if (Math.min(gap(a),gap(b))>18) widths[i][side]=half;
      else if (a==null || b==null) widths[i][side]=widths[a??b][side];
      else widths[i][side]=(widths[a][side]*gap(b)+widths[b][side]*gap(a))/(gap(a)+gap(b));
    }
  }
  return widths;
}

// Slab joints and staggered pavers in metres, fading below pixel resolution.
export function finishPaving(material) {
  const prior=material.onBeforeCompile;
  material.onBeforeCompile=(shader,renderer)=>{
    prior(shader,renderer);
    shader.vertexShader='attribute vec2 kitUv; attribute float kitTile; varying vec3 paving;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n paving=vec3(kitUv,kitTile);');
    shader.fragmentShader='varying vec3 paving;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 metres=paving.xy;
      vec2 fw=max(fwidth(metres),vec2(0.0001));
      if(paving.z>0.5){
        vec2 pitch=paving.z<1.5?vec2(1.65,99.):(paving.z<2.5?vec2(.22,.11):vec2(.31,.19));
        vec2 uv=metres/pitch;
        if(paving.z>1.5) uv.x+=mod(floor(uv.y),2.)*.5;
        vec2 edge=abs(fract(uv+.5)-.5)*pitch;
        vec2 joint=1.-smoothstep(vec2(.004),vec2(.013)+fw*.6,edge);
        float fade=1.-smoothstep(.05,.36,max(fw.x,fw.y)/pitch.x);
        float variation=fract(dot(floor(uv),vec2(.413,.737)));
        diffuseColor.rgb*=1.+fade*(.095*(variation-.5)-.32*max(joint.x,joint.y));
      }`);
  };
  material.customProgramCacheKey=()=>'municipal-paving-v1';
}

// Positive side is the left normal of the original road polyline.
// Ignore portions beyond the local fitted profile.
export function curbDistance(profile,x,z,side) {
  let nearest=3,dist=null;
  for (let i=0;i<profile.pts.length;i++) {
    const p=profile.pts[i],d=Math.hypot(x-p[0],z-p[1]);
    if (d<nearest) {nearest=d;dist=profile.widths[i][side>0?0:1];}
  }
  return dist;
}
