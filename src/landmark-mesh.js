import {Color,Vector3} from 'three';
import {T} from './building-kit.js';

const colours=new Map();
export function rgb(hex) {
  if(!colours.has(hex)) colours.set(hex,new Color(hex).toArray().map(v=>Math.round(v*255)));
  return colours.get(hex);
}
export function face(b,pts,hex) {
  const n=b.nv;
  for(const p of pts) b.vert(...p,rgb(hex),0,0,T.plain);
  for(let i=2;i<pts.length;i++) b.tri(n,n+i-1,n+i);
}

// Square-section rails. Share corner vertices within each beam.
export function beam(b,a,c,width,colour,tile=T.plain) {
  const axis=new Vector3(...c).sub(new Vector3(...a)).normalize();
  const u=new Vector3(Math.abs(axis.y)>.95?1:0,Math.abs(axis.y)>.95?0:1,0)
    .cross(axis).normalize().multiplyScalar(width/2);
  const v=axis.clone().cross(u);
  const n=b.nv;
  for(const p of [a,c]) for(const [s,t] of [[1,1],[-1,1],[-1,-1],[1,-1]]) {
    const q=new Vector3(...p).addScaledVector(u,s).addScaledVector(v,t);
    b.vert(q.x,q.y,q.z,rgb(colour),0,0,tile);
  }
  for(let i=0;i<4;i++) {
    const j=(i+1)%4;
    b.tri(n+i,n+j,n+i+4); b.tri(n+j,n+j+4,n+i+4);
  }
  b.tri(n,n+2,n+1); b.tri(n,n+3,n+2);
  b.tri(n+4,n+5,n+6); b.tri(n+4,n+6,n+7);
}
