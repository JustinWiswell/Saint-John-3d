import {paneUV} from './heritage-glass.js';
import {rgb} from './landmark-mesh.js';
import {T,windowTile,AGED_BRICK} from './building-kit.js';

export function pane(b,w,l,r,y,h,depth,seed,cell,tint){
  const n=b.nv;
  for(const [u,v] of [[0,1],[1,1],[1,0],[0,0]])
    b.vert(...w.at(u?r:l,depth,v?y:h),rgb(tint),...paneUV(cell,u,v),windowTile(T.plain,1+seed%14));
  b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
}

// Split the wall behind projecting sills so each storey can start at a
// different point in the running bond without skewing vertical streaks.
export function agedWall(b,w,floor,top,step,rows,brick,seed){
  const base=rgb(brick),count=Math.ceil(w.length/1.24);
  const sill=k=>floor+k*step+.53-.26;
  for(let k=-1;k<rows;k++){
    const bottom=k<0 ? floor-.08 : sill(k);
    const cap=k===rows-1 ? top : sill(k+1);
    const phase=seed*.137+k*.382;
    const start=b.nv;
    for(let i=0;i<=count;i++){
      const u=w.length*i/count;
      const tint=i===0||i===count ? .59 : .96+.18*Math.sin(i*3.7+seed)+.12*Math.cos(u*.79);
      const wet=Math.max(0,Math.sin(4.1*i+seed+k*.6))**4;
      for(const y of [bottom,cap]){
        const shade=tint*(y===cap ? .87-.37*wet : 1-.11*wet);
        const c=base.map(v=>Math.min(255,Math.round(v*shade)));
        b.vert(...w.at(u,-.32,y),c,u/4.1+phase,(cap-y)/step,AGED_BRICK);
      }
      if(i){
        const n=start+2*i;
        b.tri(n-2,n,n+1); b.tri(n-2,n+1,n-1);
      }
    }
  }
}
