// All elevations use the same vertex colours, texture array and chunk batch
// as the building kit. u is right along a wall and v points toward the street.
import {ShapeUtils,Vector2} from 'three';
import {face,rgb} from './landmark-mesh.js';
import {T} from './building-kit.js';

export const trim=0xdac9a8, iron=0x2a2d32, slate=0x46515a;
export const span=(p,q)=>Math.hypot(q[0]-p[0],q[1]-p[1]);

export function elevation(b,p,q,prev,next){
  const length=span(p,q), c=(q[0]-p[0])/length, s=(q[1]-p[1])/length;
  const point=(u,v)=>[p[0]+c*u-s*v,p[1]+s*u+c*v];
  // Mitre recessed ends at acute corners, keeping trim out of the street.
  function limit(a,other,direction){
    if(!other)return 0;
    const x=other[0]-a[0],z=other[1]-a[1],depth=x*s-z*c;
    return depth>1e-6?Math.max(0,direction*(x*c+z*s)/depth):0;
  }
  const left=limit(p,prev,1),right=limit(q,next,-1);
  const at=(u,v,y)=>{
    if(v<0)u=Math.min(length+v*right,Math.max(-v*left,u));
    const [x,z]=point(u,v);return [x,y,z];
  };
  const panel=(pts,col)=>face(b,pts.map(a=>at(...a)),col);
  function plane(a,d,v,y,h,col,tile=T.plain,repeat=1,rows=1){
    const n=b.nv;
    for(const [x,k] of [[a,y],[d,y],[d,h],[a,h]])
      b.vert(...at(x,v,k),rgb(col),x===a?0:repeat,k===y?rows:0,tile);
    b.tri(n,n+1,n+2);b.tri(n,n+2,n+3);
  }
  // Sample the windowless part of the kit brick texture, as in Germain.
  function masonry(v,y,h,col,stone=false){
    const n=Math.ceil(length/(stone?3.4:1.55));
    for(let j=0;j<n;j++){
      const k=b.nv;
      for(const [u,t] of [[0,y],[1,y],[1,h],[0,h]])
        b.vert(...at(length*(j+u)/n,v,t),rgb(col),.025+.25*u,t/(stone?13:5),T.brick);
      b.tri(k,k+1,k+2); b.tri(k,k+2,k+3);
    }
  }
  function box(a,d,v,w,y,h,col){
    plane(a,d,w,y,h,col);
    panel([[a,v,y],[a,w,y],[a,w,h],[a,v,h]],col);
    panel([[d,w,y],[d,v,y],[d,v,h],[d,w,h]],col);
    panel([[a,w,h],[d,w,h],[d,v,h],[a,v,h]],col);
    panel([[a,v,y],[d,v,y],[d,w,y],[a,w,y]],col);
  }
  function arch(x,r,y,rise,v,col,glass,steps=8){
    const pt=(i,t)=>[x+(r+t)*Math.cos(i*Math.PI/steps),v,y+(rise+t)*Math.sin(i*Math.PI/steps)];
    for(let i=0;i<steps;i++){
      panel([[x,v,y],pt(i,0),pt(i+1,0)],glass);
      panel([pt(i,0),pt(i,.12),pt(i+1,.12),pt(i+1,0)],i%2?col:trim);
    }
  }
  function door(x,y,w,h,v,finish=0x835038){
    plane(x-w,x+w,v,y,y+h,iron);
    for(const side of [-1,1]){
      const a=x+side*w*.49;
      plane(a-w*.42,a+w*.42,v+.015,y+.1,y+h-.09,finish);
      plane(a-w*.33,a+w*.33,v+.03,y+.55,y+h-.2,0x405661);
      plane(x+side*.12-.024,x+side*.12+.024,v+.045,y+.85,y+1.23,0xe6bf6d);
    }
  }
  return {length,point,at,panel,plane,masonry,box,arch,door};
}

export function lid(b,outer,y,col,holes=[]){
  const loop=r=>r.map(([x,z])=>new Vector2(x,z));
  const tris=ShapeUtils.triangulateShape(loop(outer),holes.map(loop)), n=b.nv;
  for(const ring of [outer,...holes])for(const [x,z] of ring)b.vert(x,y,z,rgb(col),x/5,z/5,T.flat);
  for(const [i,j,k] of tris)b.tri(n+i,n+k,n+j);
}
export function eachWall(b,ring,fn){
  ring.forEach((p,i)=>{
    const q=ring[(i+1)%ring.length];
    if(span(p,q)>.001)fn(elevation(b,p,q,ring[(i+ring.length-1)%ring.length],ring[(i+2)%ring.length]),i);
  });
}
