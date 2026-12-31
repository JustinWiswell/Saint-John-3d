import {signs} from './heritage-trim.js';
import {glass} from './water-street.js';
import {iron} from './site-mesh.js';

import {panes,paneUV} from './heritage-glass.js';
import {rgb} from './landmark-mesh.js';
import {T,windowTile,AGED_BRICK} from './building-kit.js';

function pane(b,w,l,r,y,h,depth,seed,cell,tint){
  const n=b.nv;
  for(const [u,v] of [[0,1],[1,1],[1,0],[0,0]])
    b.vert(...w.at(u?r:l,depth,v?y:h),rgb(tint),...paneUV(cell,u,v),windowTile(T.plain,1+seed%14));
  b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
}

// Painted lettering, relief and worn finishes stay in the building batch.
function detail(b,w,l,r,y,h,depth,col,[u,v,a,d]){
  const n=b.nv;
  for(const [x,k,i,j] of [[l,y,u,d],[r,y,a,d],[r,h,a,v],[l,h,u,v]])
    b.vert(...w.at(x,depth,k),rgb(col),i/112,j/112,windowTile(T.plain,1));
  b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
}

const stone=0xcab89a,shadow=0x4f2b27;
const colour=hex=>parseInt(hex,16);

// Split the wall behind projecting sills so each storey can start at a
// different point in the running bond without skewing vertical streaks.
function agedWall(b,w,floor,top,step,rows,brick,seed){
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

// A profile describes one street elevation. Windows use normalized units
// (0–200) per floor. Never rescale the surveyed wall to fit a photograph.
export function heritageFacade(b,w,base,floor,top,p){
  const {length:L,plane,box,panel}=w;
  const brick=colour(p.colour),trim=colour(p.trim),paint=colour(p.paint);
  const shopTop=floor+(top-floor)*.29,step=(top-shopTop-.72)/p.rows.length;
  plane(0,L,-.31,base,floor,0x756356);
  const seed=parseInt(p.address,10);
  agedWall(b,w,shopTop,top,step,p.rows.length,brick,seed);
  plane(0,L,-.78,floor,shopTop,iron);
  panel([[0,-.78,floor],[0,0,floor],[L,0,floor],[L,-.78,floor]],stone);
  const unit=L/p.shop.length;
  const displays=p.displays||['gallery','lights','shelves'];
  let windowIndex=0;
  for(let i=0;i<p.shop.length;i++){
    const l=i*unit+.1,r=(i+1)*unit-.1,x=(l+r)/2,door=p.shop[i]==='D';
    const transom=shopTop-1.45;
    if(door){
      w.door(x,floor,Math.min(.93,(r-l)*.49),2.7,-.68,paint);
      glass(b,w,l,r,-.53,floor+2.72,transom,i+2);
    }else{
      const display=panes[displays[windowIndex++%displays.length]];
      pane(b,w,l,r,floor+.61,transom,-.43,seed+i,display,paint);
      plane(l,r,-.25,floor,floor+.65,paint);
      plane(l+.08,r-.08,-.2,floor+.09,floor+.53,iron);
      plane(l+.105,r-.105,-.17,floor+.125,floor+.5,paint);
      plane(l,r,-.13,floor+.62,floor+.69,stone);
    }
    plane(l,r,-.23,transom,shopTop-.48,paint);
    if(!door&&!p.awning){
      const t=transom+.13,h=shopTop-.62;
      panel([[l+.14,-.19,t+.1],[l+.26,-.19,t],[r-.26,-.19,t],[r-.14,-.19,t+.1],
        [r-.14,-.19,h-.1],[r-.26,-.19,h],[l+.26,-.19,h],[l+.14,-.19,h-.1]],0x99b2a2);
    }
  }
  for(let i=0;i<=p.shop.length;i++){
    const x=Math.max(.14,Math.min(L-.14,i*unit));
    // Posts meet the sill and fascia, so only the front and sides show.
    plane(x-.085,x+.085,-.105,floor,shopTop-.38,paint);
    for(const side of [-1,1]){
      const u=x+side*.085,a=side<0?-.79:-.105,d=side<0?-.105:-.79;
      panel([[u,a,floor],[u,d,floor],[u,d,shopTop-.38],[u,a,shopTop-.38]],paint);
    }
    plane(x-.14,x+.14,-.076,shopTop-.71,shopTop-.46,stone);
    plane(x-.13,x+.13,-.076,floor,floor+.33,iron);
  }
  if(p.awning){
    const n=p.awning==='full'?1:p.shop.length;
    for(let i=0;i<n;i++){
      const l=L*i/n+.08,r=L*(i+1)/n-.08,y=shopTop-1.55;
      panel([[l,-.01,y],[r,-.01,y],[r,-.205,y+.94],[l,-.205,y+.94]],0xae2834);
      plane(l,r,-.01,y-.23,y,0x8f1f2b);
      for(const side of [l,r]){
        const triangle=[[side,-.01,y],[side,-.205,y+.94],[side,-.21,y]];
        panel(side===l?triangle.reverse():triangle,0x752131);
      }
      plane(l,r,-.009,y-.23,y-.19,stone);
    }
  }
  box(0,L,-.79,-.065,shopTop-.49,shopTop,paint);
  plane(0,L,-.04,shopTop-.13,shopTop-.07,trim);
  const relief=(y,height,col)=>detail(b,w,.05,L-.05,y,y+height,-.084,col,[0,69,108,76]);
  function inscription(name,x,y,height,depth,col){
    const rect=signs.get(name),half=Math.min(L*.44,height*(rect[2]-rect[0])/18);
    detail(b,w,x-half,x+half,y,y+height,depth,col,rect);
  }
  if(p.sign){
    if(p.sign==='DEARBORN'){
      const y=shopTop+2*step-.215;
      plane(L*.34,L*.66,-.17,y-.03,y+.51,stone);
      inscription(p.sign,L/2,y,.48,-.15,0x483329);
    }else if(p.awning){
      inscription(p.sign,L/2,shopTop-.465,.36,-.027,paint);
    }else{
      plane(0,L,-.052,shopTop-.71,shopTop-.09,iron);
      inscription(p.sign,L/2,shopTop-.67,.54,-.04,paint);
      plane(0,L,-.035,shopTop-.73,shopTop-.68,0xd1ae72);
      if(p.sign==='RAILWAY')inscription('97',unit/2,floor+2.76,.36,-.49,iron);
    }
  }
  p.rows.forEach(([head,xs],k)=>{
    const y=shopTop+step*k+.53,h=shopTop+step*(k+1)-.58;
    const flat=head==='flat',paired=head==='paired';
    for(let j=0;j<xs.length;j+=2){
      const l=xs[j]*L/200,r=xs[j+1]*L/200,x=(l+r)/2,rad=(r-l)/2;
      const rise=flat?0:head==='round'?Math.min(.68,rad):.21;
      const t=h-rise;
      // Window returns project no farther than the street-facing plane.
      const jamb=head==='stone'?stone:shadow;
      panel([[l,-.10,y],[l,-.29,y],[l,-.29,t],[l,-.10,t]],jamb);
      panel([[r,-.29,y],[r,-.10,y],[r,-.10,t],[r,-.29,t]],jamb);
      const key=seed+k*7+j/2;
      const treatment=key%5===0?panes.blind:key%5===3?panes.curtain:panes.sash;
      pane(b,w,l,r,y,t,-.284,key,treatment,head==='stone'?0xddd3be:0x443633);
      if(flat)plane(l-.14,r+.14,-.102,t,t+.23,trim);
      else{
        const at=(f,s)=>[x+(rad+s)*Math.cos(f*Math.PI),-.135,t+(rise+s)*Math.sin(f*Math.PI)];
        const segments=head==='round'?6:3;
        panel(Array.from({length:segments+1},(_,i)=>at(i/segments,0)),0x42505a);
        for(let i=0;i<segments;i++){
          const a=i/segments,d=(i+1)/segments;

          panel([at(a,0),at(a,.18),at(d,.18),at(d,0)],i%2?trim:head==='stone'?stone:brick);
        }
      }

      if(head==='stone'||head==='segment'&&k===0){
        const crown=head==='stone' ? 0xe2d4b7 : 0xb07554;
        panel([[x-.075,-.095,h-.065],[x+.075,-.095,h-.065],
          [x+.135,-.095,h+.23],[x-.135,-.095,h+.23]],crown);
      }
      if(paired&&r-l>1.6)plane(x-.063,x+.063,-.104,y,t+.12,iron);
      if(head==='stone'||k===0&&paired)plane(l-.08,r+.08,-.1,y-.14,y,stone);
      if(k<2&&head==='segment'&&xs.length===6)
        plane(l-.18,l-.09,-.13,y-.38,h+.38,shadow);
    }
    const sill=head==='stone'?stone:shadow;
    plane(0,L,-.07,y-.21,y,sill);
    panel([[0,-.07,y],[L,-.07,y],[L,-.32,y],[0,-.32,y]],head==='stone'?stone:0xae795b);
    plane(0,L,-.298,y-.33,y-.21,0x422626);
    if(head==='round'||head==='stone'||flat&&k===1)relief(y-.32,.22,head==='stone'?stone:brick);
    if(flat&&k===0)for(let j=1;j<=4;j++)plane(0,L,-.295,y+j*.54,y+j*.54+.075,shadow);
  });
  plane(0,L,-.31,top-.9,top-.74,shadow);
  plane(0,L,-.21,top-.75,top-.06,shadow);
  if(p.parapet==='panel'){
    const n=Math.round(L/.9);
    for(let i=0;i<n;i++){
      const l=L*i/n+.04,r=L*(i+1)/n-.04,x=(l+r)/2;
      plane(l,r,-.14,top-.66,top-.21,brick);
      panel([[l+.07,-.12,top-.44],[x,-.12,top-.63],[r-.07,-.12,top-.44],[x,-.12,top-.25]],trim);
    }
  }else if(p.parapet==='metal'){
    plane(0,L,-.14,top-.66,top-.21,paint);
    for(let i=0;i<=3;i++){
      const x=.12+i*(L-.24)/3;
      plane(x-.08,x+.08,-.08,top-.68,top-.22,stone);
    }
  }else relief(top-.68,p.parapet==='corbel' ? .46 : .32,brick);
  for(const x of [.17,L-.17])box(x-.125,x+.125,-.31,-.032,top-.84,top-.22,trim);
  box(0,L,-.32,-.02,top-.23,top,p.parapet==='metal'?paint:trim);
}
