import {brickwork,glass} from './water-street.js';
import {iron} from './site-mesh.js';

const stone=0xcab89a,shadow=0x4f2b27;
const colour=hex=>parseInt(hex,16);

// A profile describes one street elevation. Windows use normalized units
// (0–200) per floor. Never rescale the surveyed wall to fit a photograph.
export function heritageFacade(b,w,base,floor,top,p){
  const {length:L,plane,box,panel}=w;
  const brick=colour(p.colour),trim=colour(p.trim),paint=colour(p.paint);
  const shopTop=floor+(top-floor)*.29,step=(top-shopTop-.72)/p.rows.length;
  plane(0,L,-.31,base,floor,0x756356);
  brickwork(b,w,shopTop-.08,top,brick,p.shop.length);
  plane(0,L,-.78,floor,shopTop,iron);
  panel([[0,-.78,floor],[0,0,floor],[L,0,floor],[L,-.78,floor]],stone);
  const unit=L/p.shop.length;
  for(let i=0;i<p.shop.length;i++){
    const l=i*unit+.1,r=(i+1)*unit-.1,x=(l+r)/2,door=p.shop[i]==='D';
    const transom=shopTop-1.45;
    if(door){
      w.door(x,floor,Math.min(.93,(r-l)*.49),2.7,-.68);
      glass(b,w,l,r,-.53,floor+2.72,transom,i+2);
    }else{
      glass(b,w,l,r,-.43,floor+.61,transom,i+4);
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
      plane(l,r,-.009,y-.23,y-.19,stone);
    }
  }
  box(0,L,-.79,-.065,shopTop-.49,shopTop,paint);
  plane(0,L,-.04,shopTop-.13,shopTop-.07,trim);
  p.rows.forEach(([head,xs],k)=>{
    const y=shopTop+step*k+.53,h=shopTop+step*(k+1)-.58;
    const flat=head==='flat',paired=head==='paired';
    for(let j=0;j<xs.length;j+=2){
      const l=xs[j]*L/200,r=xs[j+1]*L/200,x=(l+r)/2,rad=(r-l)/2;
      const rise=flat?0:head==='round'?Math.min(.68,rad):.21;
      const t=h-rise;
      plane(l-.065,r+.065,-.27,y,t,iron);
      glass(b,w,l+.035,r-.035,-.225,y+.05,t-.03,k*5+j);
      if(flat)plane(l-.14,r+.14,-.102,t,t+.23,trim);
      else{
        const at=(f,s)=>[x+(rad+s)*Math.cos(f*Math.PI),-.135,t+(rise+s)*Math.sin(f*Math.PI)];
        const segments=head==='round'?6:3;
        for(let i=0;i<segments;i++){
          const a=i/segments,d=(i+1)/segments;
          panel([[x,-.135,t],at(a,0),at(d,0)],0x42505a);
          panel([at(a,0),at(a,.18),at(d,.18),at(d,0)],i%2?trim:head==='stone'?stone:brick);
        }
      }
      plane(l,r,-.16,(y+t)/2,(y+t)/2+.069,head==='stone'?stone:iron);
      if(paired&&r-l>1.6)plane(x-.063,x+.063,-.104,y,t+.12,iron);
      if(head==='stone'||k===0&&paired)plane(l-.08,r+.08,-.1,y-.14,y,stone);
      if(k<2&&head==='segment'&&xs.length===6)
        plane(l-.18,l-.09,-.13,y-.38,h+.38,shadow);
    }
    const sill=head==='stone'?stone:shadow;
    plane(0,L,-.145,y-.21,y-.069,sill);
    if(flat&&k===0)for(let j=1;j<=4;j++)plane(0,L,-.295,y+j*.54,y+j*.54+.075,shadow);
  });
  plane(0,L,-.21,top-.75,top-.06,shadow);
  const n=Math.round(L/(p.parapet==='panel' ? .9 : .52));
  for(let i=0;i<n;i++){
    const l=L*i/n+.04,r=L*(i+1)/n-.04;
    plane(l,r,-.14,top-.66,top-.21,p.parapet==='metal'?paint:brick);
    if(p.parapet==='panel')plane(l+.13,r-.13,-.12,top-.6,top-.34,trim);
  }
  box(0,L,-.32,-.02,top-.23,top,p.parapet==='metal'?paint:trim);
}
