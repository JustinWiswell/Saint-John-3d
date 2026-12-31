// Postal Station A, 126–140 Prince William. Parks Canada photograph 7377,
// view 3. The three wall segments follow the survey jogs. A recessed upper
// wall keeps the shared lidar envelope behind the annex cornice.
import {pane} from './heritage-materials.js';
import {panes} from './heritage-glass.js';
import {iron} from './site-mesh.js';

const stone=0xb9a589,light=0xdac9ab,shade=0x806d55;
export function postalStation(b,w,base,floor,top,edge){
  const {length:L,plane,box,arch}=w;
  const annex=edge===15,n=annex?4:edge===11?3:6,bay=L/n;
  const cap=top-(annex?10:1.5),step=(cap-floor)/(annex?2:3);
  plane(0,L,-.66,base,top,shade);
  w.masonry(-.49,Math.max(base,floor-.4),cap,stone,true);
  plane(0,L,-.21,base,floor+.52,shade);
  for(let y=floor+.76;y<cap;y+=.62)plane(0,L,-.47,y,y+.041,shade);
  for(let j=0;j<n;j++){
    const x=bay*(j+.5),r=Math.min(1.18,bay*.32);
    const door=annex?j===1:edge===13&&j===2;
    for(let k=0;k<(annex?2:3);k++){
      const y=floor+step*k+(k?1.11:.95);
      const hi=floor+step*(k+1)-(k ? .99 : 2.04);
      plane(x-r-.15,x+r+.15,-.41,y-.15,hi+.12,shade);
      if(door&&!k){
        w.door(x,floor,r,3.36,-.36,iron);
        pane(b,w,x-r,x+r,floor+3.39,hi,-.34,j,panes.sash,iron);
      }else{
        pane(b,w,x-r,x+r,y,hi,-.35,k*5+j,(k+j)%4?panes.sash:panes.blind,iron);
        plane(x-r-.2,x+r+.2,-.19,y-.23,y,light);
      }
      if(k===0){
        arch(x,r,hi,r,-.23,light,iron,8);
        plane(x-.13,x+.13,-.14,hi+r-.15,hi+r+.32,light);
      }else plane(x-r-.24,x+r+.24,-.16,hi,hi+.27,light);
      plane(x-.055,x+.055,-.18,door&&!k?floor+3.36:y,hi,iron);
    }
    if(annex){
      plane(x-r,x+r,-.59,cap+2,cap+6,0x493e34);
      pane(b,w,x-r+.12,x+r-.12,cap+2.15,cap+5.91,-.55,j,panes.curtain,iron);
    }else{
      plane(x-r,x+r,-.32,floor+step*2-.65,floor+step*2+.76,shade);
      plane(x-r+.12,x+r-.12,-.3,floor+step*2-.52,floor+step*2+.64,stone);
    }
  }
  for(let j=0;j<=n;j++){
    const x=Math.max(.38,Math.min(L-.38,j*bay)),r=j===0||j===n ? .36 : .24;
    const y=annex?floor:floor+step;
    box(x-r,x+r,-.48,-.15,y,cap-.63,light);
    for(const t of [y,cap-1.14])box(x-r-.02,x+r+.02,-.48,-.09,t,t+.43,stone);
    for(const d of [-.11,.11])plane(x+d-.023,x+d+.023,-.13,y+.5,cap-1.15,shade);
  }
  for(const y of [floor+step,cap-.62,cap-.16])box(0,L,-.61,-.04,y-.18,y+.1,light);
  for(let j=0;j<n*6;j++){
    const x=(j+.5)*bay/6;
    plane(x-.114,x+.114,-.14,cap-.52,cap-.34,light);
  }
  plane(0,L,-.17,cap+.1,cap+1.01,stone);
  box(0,L,-.67,-.09,cap+1,cap+1.21,light);
}
