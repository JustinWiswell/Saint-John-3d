// GeoNB footprint anchors in map metres. Detail proportions estimated from
// the Canadian Register's City Market listing and BGC's Main Club photograph.
import {feelGoodStore} from './feel-good-store.js';
import {masonicTemple} from './masonic-temple.js';
import {ShapeUtils,Vector2} from 'three';
import {face,rgb,beam} from './landmark-mesh.js';
import {T,LAMP_TILE,windowTile} from './building-kit.js';

// The lidar traces one continuous outline over the North Market pedway.
// Split at its two ends BEFORE indexing collisions or generating either LOD.
// Keep the King Street row and every unrelated record in their original slots.
export function marketBuildings(buildings){
  const i=buildings.findIndex(({p})=>p.length===278 && p[0]===-239 && p[1]===4101);
  if(i<0) return buildings;
  const source=buildings[i],p=Array.from(source.p);
  if(source.h?.length || source.m!==4.5 ||
    ![657,4365,590,4618].every((n,j)=>p[14+j]===n) ||
    ![280,4534,258,4630].every((n,j)=>p[22+j]===n) ||
    ![200,4615,214,4555].every((n,j)=>p[234+j]===n)) return buildings;
  const out=buildings.slice();
  const {m,...north}=source;
  out[i]={...north,p:p.slice(24,236)};
  // Width 26.17 m at Charlotte. The market height is an estimate from the
  // facade, not the maximum lidar height for the entire connected complex.
  out.push({p:[...p.slice(0,24),...p.slice(236)],z:21.6,k:'b',r:'f'});
  out.push({p:[...p.slice(22,26),...p.slice(234,238)],m,z:m+3.6,k:'c',r:'f'});
  return out;
}

const sites=[
  {id:'feelGood',count:5,anchors:[[-41,-275.2],[-43.9,-287.9],[-63.8,-283.3],[-63.5,-281.9],[-60.9,-270.7]],build:feelGoodStore},
  {id:'masonic',count:16,anchors:[[-24,-276.6],[-18.7,-252.1],[9.4,-258.2],[-27,-290.4],[3.6,-283.2],[-2.4,-295.7]],build:masonicTemple},
  {id:'cityMarket',count:33,anchors:[[65.7,-436.5],[59,-461.8],[-23.9,-410.1],[-58.4,-430]],build:cityMarket},
  {id:'bgc',count:18,anchors:[[547.2,-972.8],[565.1,-972.4],[545.9,-1011.1],[600.8,-986.2]],build:club}
];
export function civicSite({outer,holes,minX,minZ}){
  if(holes.length||minX< -64||minX>546||minZ> -287||minZ< -1012) return;
  return sites.find(s=>s.count===outer.length&&s.anchors.every(([x,z])=>
    outer.some(([a,b])=>Math.hypot(x-a,z-b)<.08)));
}

const ivory=0xf2e0bc, stone=0xe5c699,brick=0xbc5942,slate=0x3e464b;
const dark=0x242426,glass=0x304552,white=0xf4f1e1;
const rect=(l,r,n,f)=>[[l,f],[r,f],[r,n],[l,n]];
// u increases to the right as seen from the entrance, v toward the street.
// The local ground datum is the low corner, including on steep sites.
export function civicBuilding(b,pre,site,hash){
  const {outer,base,top}=pre;
  const [[ox,oz],[x,z]]=site.anchors;
  const len=Math.hypot(x-ox,z-oz),c=(x-ox)/len,s=(z-oz)/len;
  // Fit the facade module to the narrower market hall. The Germain
  // vestibule and lane-side glass galleries use actual local metres.
  const actual=(u,v,h)=>[ox+c*u-s*v,base+h,oz+s*u+c*v];
  const market=site.id==='cityMarket';
  const pt=market?(u,v,h)=>actual(1.99+u*.83,v*.858,h-4.1):actual;
  const plan=outer.map(([a,d])=>[c*(a-ox)+s*(d-oz),c*(d-oz)-s*(a-ox)]);
  const shadows=[];
  function shadow(ring,y){
    shadows.push({pts:new Float32Array(ring.flatMap(([u,v])=>{
      const [a,,d]=pt(u,v,0);return [a,d];
    })),base,top:base+y-(market?4.1:0)});
  }
  const panel=(p,col)=>face(b,p.map(a=>pt(...a)),col);
  function quad(p,col,tile=T.plain,w=1,h=1){
    const n=b.nv;
    p.forEach((a,i)=>b.vert(...pt(...a),rgb(col),i===1||i===2?w:0,i<2?h:0,tile));
    b.tri(n,n+1,n+2);b.tri(n,n+2,n+3);
  }
  const wall=([a,d],[u,v],lo,hi,...style)=>quad([[a,d,lo],[u,v,lo],[u,v,hi],[a,d,hi]],...style);
  const front=(a,u,v,...args)=>wall([a,v],[u,v],...args);
  function lid(ring,y,col){
    const n=b.nv;
    for(const [u,v] of ring)b.vert(...pt(u,v,y),rgb(col),u/6,v/6,T.flat);
    for(const [a,d,e] of ShapeUtils.triangulateShape(ring.map(p=>new Vector2(...p)),[]))
      b.tri(n+a,n+e,n+d);
  }
  function block(ring,lo,hi,col,roof=col,tile=T.plain){
    ring.forEach((p,i)=>wall(p,ring[(i+1)%ring.length],lo,hi,col,tile,Math.hypot(p[0]-ring[(i+1)%ring.length][0],p[1]-ring[(i+1)%ring.length][1])/4));
    lid(ring,hi,roof);
  }
  const box=(a,u,n,f,...args)=>block(rect(a,u,n,f),...args);
  // Letter strokes in the shared material, no texture, font or extra draw call.
  function sign(name,mid,v,y,k,col){
    const font={D:'65556',F:'74644',H:'55755',A:'25755',U:'55557',B:'65656',C:'34443',E:'74647',G:'34553',I:'72227',K:'55655',
      M:'57755',N:'57775',O:'75557',S:'34216',P:'65644',L:'44447',R:'65655',T:'72222',Y:'55222'};
    let x=mid-(4*name.length-1)*k/2;
    for(const ch of name){
      if(ch!==' ') for(let i=0;i<5;i++){
        const bits=Number(font[ch][i]);
        for(let j=0;j<3;j++) if(bits&(4>>j)){
          const l=j;
          while(j<2 && bits&(2>>j)) j++;
          front(x+l*k,x+(j+1)*k,v,y+(4-i)*k,y+(5-i)*k,col,LAMP_TILE);
        }
      }
      x+=4*k;
    }
  }
  const eave=site.build({b,pt,plan,hash,peak:top-base+(market?4.1:0),shadow,block,box,panel,quad,wall,front,lid,sign,
    shop:windowTile(T.frontage,hash>>>0),masonry:windowTile(T.masonry,hash>>>0)});
  return {eave:base+eave-(market?4.1:0),shadows};
}

function cityMarket({peak,shadow,block,box,panel,quad,wall,front,lid,sign,shop,masonry}){
  // Keep projecting trim inside the Charlotte Street line.
  const body=rect(-.28,28.6,-123.42,-.78);
  const cornice=peak-4.35;
  block(body,-.4,11,brick,slate);
  shadow(body,11);
  // Long hall and glazed lean-tos along the market lanes.
  for(const side of [0,1]){
    const a=side?27.65:.3;
    const slope=[[a,-121,11],[a,-16,11],[14,-16,14.2],[14,-121,14.2]];
    quad(side?slope.reverse():slope,0x929491,T.ribs,26,4);
    const u=side?28.62:-.38;
    for(let i=0;i<19;i++){
      const v=-17-i*5.45,lo=8.18-i*.198;
      const line=(x,z,...args)=>wall([u,side?x:z],[u,side?z:x],...args);
      line(v,v-5.44,lo-2,11.3,brick,masonry,2,2);
      const w=side?28.69:-.46;
      wall([w,side?v:v-5.44],[w,side?v-5.44:v],lo,lo+3.12,0x3f524e,shop,2);
      box(Math.min(u,w)-.04,Math.max(u,w)+.04,v-5.44,v,lo+3.1,lo+3.32,stone);
    }
    for(let i=0;i<6;i++){
      const v=-26-i*15;
      box(side?19:7,side?20:8,v-1,v,12.3,14.4,0x787b76,slate);
    }
  }
  panel([[27.65,-121,11],[.3,-121,11],[14,-121,14.2]],brick);
  // Glazed extensions face the two lanes only in the central stretch.
  for(const side of [0,1]){
    const u=side?32.86:-4.92;
    box(side?28.48:u,side?u:-.2,-108,-45,4,10.3,slate,0x60797d);
    wall([u+(side?.04:-.04),side?-45:-108],[u+(side?.04:-.04),side?-108:-45],5.8,10,0x315158,shop,16);
  }
  // Germain Street end, masonry arcade and glass entrance lantern.
  front(27.8,-.22,-123.68,1,10.8,brick,masonry,7,2);
  box(11.48,17.87,-136.6,-123.43,3.9,10.3,0x376064);
  front(17.86,11.49,-136.64,4.6,10.2,slate,shop,3);
  const lantern=rect(11.48,17.87,-136.6,-123.43);
  lantern.forEach((p,i)=>panel([[...p,10.3],[...lantern[(i+1)%4],10.3],[14.7,-130,13.6]],0x56817c));

  const head=rect(.12,28.6,-16.5,-.72);
  block(head,10.9,cornice,brick,slate,T.flat);
  shadow(head,peak);
  box(.08,28.63,-16.55,-.16,cornice-.36,cornice,0x75352b);
  for(const h of [8.5,13.75,17.46,cornice-.48])
    front(.15,28.58,-.31,h,h+.2,stone);
  for(const x of [.55,5.94,11.65,17.1,22.7,28.14]){
    box(x-.19,x+.19,-.84,-.42,8.45,cornice-.55,0x933928);
    for(const y of [13.6,17.3])front(x-.24,x+.24,-.3,y,y+.33,ivory);
  }
  for(let j=0;j<28;j++){
    const y=14+j*.24;
    front(.25,28.5,-.68,y,y+.017,0x914532);
  }
  // A south-facing return with stone courses and a covered side door.
  wall([.09,-16.4],[.09,-.8],10.98,cornice-.4,brick,masonry,5,2);
  for(const y of [13.78,17.46,20.8]) wall([.055,-16.45],[.055,-.78],y,y+.19,stone);
  wall([-1.16,-16.99],[-1.16,-3.3],7.5,10.94,dark,shop,4);
  box(-1.22,.24,-16.98,-3.3,10.9,11.24,0x39535a);
  for(let j=0;j<5;j++)box(-1.2,-1.0,-3.65-j*3.26,-3.48-j*3.26,7.5,11.02,0x39535a);
  // Mansard, flat crown, end hips, three projecting dormers.
  const lower=rect(.09,28.64,-16.56,-.16),upper=rect(2.3,26.4,-14,-2.4);
  lower.forEach((p,i)=>{
    const j=(i+1)%4;
    quad([[...p,cornice],[...lower[j],cornice],[...upper[j],peak-.38],[...upper[i],peak-.38]],slate,T.shingle,i%2?5:10,1.7);
  });
  lid(upper,peak-.38,0x898782);
  function arch(x,v,y,r,h,trim){
    const spring=y+h-r;
    front(x-r,x+r,v,y,spring,glass);
    for(const a of [x-r-.14,x+r]) front(a,a+.14,v+.03,y,spring,trim);
    const p=(i,w)=>[x+w*Math.cos(i*Math.PI/8),v,spring+w*Math.sin(i*Math.PI/8)];
    for(let i=0;i<8;i++){
      panel([[x,v,spring],p(i,r),p(i+1,r)],glass);
      panel([p(i,r),p(i,r+.16),p(i+1,r+.16),p(i+1,r)],i===3||i===4?ivory:trim);
    }
    front(x-r+.07,x-.1,v+.023,y+.15,spring-.12,0x486375);
    front(x+.1,x+r-.07,v+.023,y+.15,spring-.12,0x384e5d);
    front(x-.038,x+.038,v+.04,y,y+h,dark);
    front(x-r,x+r,v+.045,spring-.07,spring+.04,dark);
    front(x-r-.18,x+r+.18,v+.05,y-.12,y,stone);
  }
  for(const x of [3.36,14.36,25.36]){
    const w=x===14.36?1.6:2.16;
    box(x-w,x+w,-3.25,-.64,cornice,peak-.41,brick);
    box(x-w-.14,x+w+.14,-3.34,-.32,peak-.41,peak-.16,stone);
    box(x-w-.22,x+w+.22,-3.38,-.21,peak-.16,peak,slate);
    for(const dx of w<2?[-.65,.65]:[-1.29,0,1.29]) arch(x+dx,-.54,cornice+.28,.51,2.5,stone);
  }
  for(const x of [1.65,3.42,5.19,7.15,9.02,10.89,13.35,15.37,17.83,19.7,21.57,23.53,25.3,27.07]){
    arch(x,-.36,14.14,.69,2.87,stone);
    arch(x,-.36,17.89,.69,2.61,stone);
  }
  for(const x of [2.535,4.305,8.085,9.955,14.36,18.765,20.635,24.415,26.185]){
    for(const y of [14.14,17.89]){
      front(x-.105,x+.105,-.22,y,y+2,ivory);
      front(x-.19,x+.19,-.19,y+1.78,y+2,stone);
    }
  }
  for(let i=0;i<52;i++)front(.39+i*.54,.61+i*.54,-.21,cornice-.81,cornice-.43,0x743627);
  // Deep entry portal, transoms, hanging banners and limestone surround.
  front(.16,28.55,-.69,8.1,13.69,0x612b23,shop,10);
  front(11.74,16.98,-.59,8.1,13.44,dark);
  front(12.44,16.28,-.53,8.52,12.48,0x243837,shop,2);
  for(const x of [11.41,16.58]){
    box(x,x+.73,-.75,-.09,8.1,13.7,stone);
    box(x-.13,x+.86,-.78,-.055,12.6,13.02,ivory);
  }
  front(11.41,17.31,-.105,12.66,13.73,stone);
  for(let j=0;j<12;j++){
    const x=12.14+j*.37,y=t=>12.14+.49*Math.sin(t*Math.PI/12);
    panel([[x,-.11,y(j)],[x+.37,-.11,y(j+1)],[x+.37,-.11,12.67],[x,-.11,12.67]],stone);
  }
  front(11.52,17.2,-.092,12.76,13.64,0x815e40);
  sign('CITY MARKET',14.36,-.067,12.88,.124,white);
  for(const x of [12.44,14.32,16.2]) front(x-.07,x+.07,-.4,8.52,12.35,0x947650);
  for(let j=0;j<3;j++)box(12.15,16.57,-.73,-.04-.21*j,8.25,8.54+j*.11,stone);
  for(let i=0;i<10;i++){
    const x=1.48+2.18*i+(i>=5?5.95:0);
    front(x-.81,x+.81,-.23,11.04,13.46,[0x164c88,0x92284c,0xdf9825,0x146457,0x833249][Math.floor(i/2)]);
    front(x-.74,x+.74,-.2,11.2,11.29,ivory);
    panel([[x-.42,-.18,12.2],[x,-.18,11.8],[x+.42,-.18,12.2],[x,-.18,12.6]],ivory);
  }
  return 11;
}

function club({plan,peak,shadow,block,box,panel,wall,front,sign,shop}){
  const tan=0xc3aa83,brown=0x523b33,blue=0x12517a,green=0x55be76;
  // The gym occupies the west half. The lower east wing follows the
  // downhill grade, below a higher central strip of services.
  // Recess wall faces behind the window frames and entrance fascia.
  plan=plan.map(([u,v])=>[u<18&&v>2?18.01:u< -1?-1.74:u>48&&u<50?48.68:u,
    v>2?2.13:v>-.3?-.44:v]);
  const low=peak-2.55;
  block(plan,-.5,low,tan,0xa29f91,T.flat);
  block(plan,low,low+.49,brown,0xb5b2a7,T.ribs);
  shadow(plan,low+.49);
  const gym=rect(-1.76,20.5,-38,-6.21);
  block(gym,low+.48,peak-1.2,tan,slate,T.flat);
  block(gym,peak-1.2,peak,brown,0xc6c5bc,T.ribs);
  shadow(gym,peak);
  box(.12,17.84,-6.5,-.38,low+.48,peak-.7,tan);
  box(.12,17.84,-6.5,-.38,peak-.7,peak-.12,brown,0xbcbab1,T.ribs);
  box(20.6,28.4,-35.6,-.35,low+.48,peak-.88,tan,0xc8c8c2);
  for(let j=0;j<5;j++){
    const x=j%2?24:36,v=-9-j*5;
    box(x,x+2.9,v-2,v,low+.45,peak-.36,0xa4a49b,0x706f68);
    box(x+.12,x+2.78,v-1.82,v-.15,peak-.36,peak-.28,slate);
  }
  // Windows along the drive and the east wing.
  function window(a,d,lo,hi){
    wall(a,d,lo,hi,white);
    const p=t=>[a[0]+(d[0]-a[0])*t-(d[1]-a[1])*.025,a[1]+(d[1]-a[1])*t+(d[0]-a[0])*.025];
    wall(p(.085),p(.915),lo+.12,hi-.12,glass);
    wall(p(.06),p(.94),hi-.76,hi-.68,ivory);
  }
  for(const x of [1.2,3.2,5.2,10,12,14])window([x,-.2],[x+1.23,-.2],6.7,8.85);
  for(let i=0;i<6;i++){
    const x=31.34+i*1.94;
    window([x,-.26],[x+1.42,-.26],3.64,6.84);
  }
  for(let j=0;j<5;j++){
    const z=-15.3-j*1.5;
    window([48.82,z],[48.82,z-1.06],3,6.26);
  }
  // Recessed glazing, lit soffit, columns and club colours.
  front(18.04,30.25,2.49,5.15,8.14,blue,shop,4);
  front(22.2,26.4,2.56,5.62,8.12,dark,shop,2);
  front(18.06,30.28,2.56,7.83,8.56,brown);
  front(18.06,30.28,2.58,7.8,7.87,0xffd696,LAMP_TILE);
  for(const x of [18.1,21.75,26.49,29.84])front(x,x+.33,2.59,5.1,8.1,tan);
  front(22.05,26.52,2.62,7.38,8.63,blue);
  sign('BGC',24.28,2.64,7.57,.165,white);
  front(22.08,26.5,2.65,7.39,7.5,green);
  // An original abstract interpretation of the mural on the west gym wall.
  wall([-1.81,-38],[-1.81,-6.23],5.8,peak-1.2,tan,T.flat,8);
  wall([-1.81,-38],[-1.81,-6.23],peak-1.2,peak,brown,T.ribs,12);
  for(const v of [-12,-9])window([-1.87,v],[-1.87,v+.94],6.75,9.26);
  const palette=[0x244f86,0xe7b643,0x428687,0x9c4a39,0x598063,0x303e66,0xc57939];
  for(let j=0;j<66;j++){
    const v=-37.9+j*.425,y=7.56+.51*Math.sin(j*.41)+.22*Math.sin(j*3.2);
    const x=-1.87-.008*(j%3);
    const draw=(points,col)=>panel(points.map(([a,h])=>[x,v+a,y+h]),col);
    draw([[0,-.98],[.54,-.41],[.88,.94],[.45,.34]],palette[j%7]);
    draw([[.03,.78],[.35,.45],[.5,.87],[.13,1.25]],palette[(j*5+1)%7]);
    draw([[.32,-1.13],[.69,-.72],[.46,-.42],[.1,-.48]],palette[(j*3+2)%7]);
  }
  // Entrance canopy with a visible underside and a strip of light.
  box(18.06,30.29,.1,2.72,8.49,8.82,brown);
  panel([[18.06,.1,8.49],[30.29,.1,8.49],[30.29,2.72,8.49],[18.06,2.72,8.49]],stone);
  for(const u of [18.12,29.81])box(u,u+.38,2.19,2.67,4.9,8.5,brown);
  return low+.49;
}

// Exterior site work is separate from the building envelope. The court is
// on the lower terrace east of the entrance, clear of the driveway.
export function clubGrounds(b,ground){
  const g=(x,z,h=.13)=>[x,ground.heightAt(x,z)+h,z];
  function paving(l,r,n,f,col){
    for(let x=l;x<r;x+=1.5)for(let z=n;z<f;z+=1.5){
      const u=Math.min(r,x+1.5),v=Math.min(f,z+1.5);
      face(b,[g(x,v),g(u,v),g(u,z),g(x,z)],col);
    }
  }
  paving(540,570,-971.9,-969.4,0xd6caba);
  paving(566.1,575.9,-969.9,-966.7,0xd6caba);
  paving(569,572,-967,-955.6,0xd6caba);
  paving(547,568.5,-963.5,-956.6,0x777674);
  for(let i=0;i<8;i++){
    const x=547.32+i*2.93;
    face(b,[g(x,-957,.22),g(x+.1,-957,.22),g(x+.1,-962.7,.22),g(x,-962.7,.22)],ivory);
  }
  const y=ground.heightAt(595,-962)+.44;
  const court=(l,r,n,f,h,col)=>face(b,rect(l,r,n,f).map(([x,z])=>[x,y+h,z]),col);
  const edge=rect(590,601.4,-969,-955);
  edge.forEach(([x,z],i)=>{
    const [a,d]=edge[(i+1)%4];
    face(b,[[x,y-1,z],[a,y-1,d],[a,y,d],[x,y,z]],0x86817a);
  });
  court(590,601.4,-969,-955,0,0xb55636);
  court(590.4,601,-968.6,-955.4,.02,0xdf9045);
  for(const x of [590.8,600.45])court(x,x+.12,-968,-956,.05,white);
  for(const z of [-968,-962,-956])court(590.8,600.55,z,z+.12,.06,white);
  for(const z of [-968,-956]){
    const dir=z===-968?1:-1;
    const a=z-dir*.47;
    beam(b,[595.7,y-.64,a],[595.7,y+3.6,a],.12,slate);
    beam(b,[595.7,y+3.33,a],[595.7,y+3.33,z],.12,slate);
    const board=[[594.8,y+2.95,z],[596.6,y+2.95,z],[596.6,y+4,z],[594.8,y+4,z]];
    face(b,board,white);face(b,board.reverse(),white);
    for(let i=0;i<8;i++){
      const rim=t=>[595.7+.24*Math.cos(t),y+3.05,z+.32*dir+.24*Math.sin(t)];
      beam(b,rim(i*Math.PI/4),rim((i+1)*Math.PI/4),.035,0xce4526);
    }
  }
  // Join the parking stalls to the end of the mapped access lane.
  paving(547,568.5,-956.6,-954.6,0x777674);
  // Two picnic tables by the walkway, with seats and trestles.
  for(const z of [-966,-975]){
    const y=ground.heightAt(542,z);
    for(const d of [-.72,0,.72]){
      const h=y+(d?.5:.89),w=d?.16:.38;
      face(b,rect(540.9,543.1,z+d-w,z+d+w).map(([x,v])=>[x,h,v]),0xa57a51);
    }
    for(const x of [541.28,542.72])for(const d of [-1,1])
      beam(b,[x,y-.1,z+d*.8],[x,y+.89,z-d*.24],.1,0x54473b);
  }
}

// Reuse the existing planting atlas only in the near-detail block.
export function clubGarden(b,plants,ground){
  function leaves(x,y,z,r,h,col,angle){
    for(let j=0;j<3;j++){
      const a=angle+j*Math.PI/3,dx=Math.cos(a)*r,dz=Math.sin(a)*r;
      const n=plants.nv;
      for(const [s,t] of [[-1,0],[1,0],[1,1],[-1,1]]){
        const tone=rgb(col).map(v=>Math.min(255,v*(t?1.48:.68)));
        plants.vert(x+s*dx-t*dz*.32,y+h*t,z+s*dz+t*dx*.32,tone,
          (j%2)*.5+(s<0?.012:.488),t?.988:.512);
      }
      plants.tri(n,n+1,n+2);plants.tri(n,n+2,n+3);
    }
  }
  const trees=[[540,-1003],[541,-989],[540,-978],[547,-967],[580,-959],[584,-966],[588,-948],[550,-944]];
  trees.forEach(([x,z],i)=>{
    const y=ground.heightAt(x,z),h=3.8+(i*3%5)*.46;
    beam(b,[x,y-.12,z],[x+.16,y+h,z],.26,0x584638);
    for(let j=0;j<9;j++){
      const a=j*2.4+i,r=1.47-.13*j;
      const u=x+r*Math.cos(a),v=z+r*Math.sin(a);
      if(j<3)beam(b,[x,y+h*.53,z],[u,y+h-.12,v],.1,0x584638);
      leaves(u,y+h-1.85+j*.28,v,1.63+.23*Math.sin(a),2.72,
        [0x668344,0x799545,0x486637,0x8da247][(i+j)%4],a);
    }
  });
  for(const [x,z] of [[544,-988],[544,-978],[551,-972],[562,-972],[577,-968],[582,-958]]){
    for(let i=0;i<7;i++){
      const u=x+.8*Math.cos(i*2.4),v=z+1.45*Math.sin(i*2.4);
      leaves(u,ground.heightAt(u,v),v,.65,1.1+.34*Math.sin(i),i%2?0x607837:0x455e32,i);
    }
  }
}

// South Market is missing from the drivable centreline data. Lay paving
// between the two street walls without introducing a vehicle route.
export function marketLane(b,ground){
  const c=25.3/Math.hypot(25.3,6.7),s=6.7/Math.hypot(25.3,6.7);
  function point(u,d){
    const x=65.7-s*u-c*d,z=-436.5-c*u+s*d;
    return [x,ground.heightAt(x,z)+.13,z];
  }
  // Station along the hall, low and high offsets from the Charlotte corner.
  const ends=[[0,-9.56,.84],[12,-9.36,.84],[19,-9.24,.84],[38.6,-8.92,1.4],
    [38.6,-8.92,-2.2],[79.5,-8.25,-2.2],[79.5,-7.55,-2.2],[92.7,-7.34,-2.2],
    [92.7,-7.34,1.4],[106,-7.12,1.4],[117,-7.15,10.9]];
  for(let i=1;i<ends.length;i++){
    const [d,l,r]=ends[i-1],[e,a,h]=ends[i];
    const n=Math.ceil((e-d)/2);
    for(let j=0;j<n;j++){
      const row=t=>{
        const u=l+(a-l)*t,v=r+(h-r)*t;
        return [u,u+.32,u+1.65,v-1.65,v-.32,v].map(x=>point(x,d+(e-d)*t));
      };
      const p=row(j/n),q=row((j+1)/n);
      for(let k=0;k<5;k++) face(b,[p[k],p[k+1],q[k+1],q[k]],
        k===2?(j%2?0xb88974:0xb98c79):k===1||k===3?0xc8bca9:0x816956);
    }
  }
}

// Interpretive iron gateway at the Charlotte end. The arch is level even
// where the two stone feet meet the sloping paving at different heights.
export function marketArch(b,ground){
  const c=25.3/Math.hypot(25.3,6.7),s=6.7/Math.hypot(25.3,6.7);
  const iron=0x203b37,edge=0x38554c,brass=0xc99c55,light=0xffda89;
  const span=4.28;
  const x=65.7+4.36*s-1.25*c,z=-436.5+4.36*c+1.25*s;
  const grade=u=>ground.heightAt(x-s*u,z-c*u)+.13;
  const datum=Math.max(grade(-span),grade(span));
  const at=(u,h,d=0)=>[x-s*u+c*d,datum+h,z-c*u-s*d];
  const crown=u=>4.02+1.36*(1-(u/span)**2);
  // Continuous extrusions share the joint vertices around each bend.
  function band(lo,hi,depth,col){
    const steps=18;
    for(let i=0;i<=steps;i++){
      const u=span*(2*i/steps-1),y=crown(u),n=b.nv;
      for(const [h,d] of [[lo,depth],[hi,depth],[hi,-depth],[lo,-depth]])
        b.vert(...at(u,y+h,d),rgb(col),0,0,T.plain);
      // The stacked centre strips only need their two visible faces.
      if(i) for(let j=0;j<4;j++){
        if((j===1&&hi<.98)||(j===3&&lo>-.13))continue;
        const a=n+j,k=n+(j+1)%4;
        b.tri(a-4,a,k);b.tri(a-4,k,k-4);
      }
    }
  }
  band(-.13,.03,.105,iron);
  band(.03,.07,.105,brass);
  band(.07,.81,.105,edge);
  band(.81,.86,.105,brass);
  band(.86,.98,.105,iron);
  // Straight and diagonal strokes follow the arch in local coordinates.
  const letters={
    S:['40100102123343443505'],O:['103041443515040110'],U:['000415354440'],T:['0040','2025'],
    H:['0005','4045','0343'],M:['0500224045'],A:['0502204245','0343'],
    R:['05003041423303','2345'],K:['0005','4003','1245'],E:['40000545','0333']
  };
  const name='SOUTH MARKET STREET';
  function stroke(x0,y0,x1,y1){
    const w=.031/Math.hypot(x1-x0,y1-y0),dx=(y1-y0)*w,dy=(x0-x1)*w;
    for(const side of [-1,1]){
      const n=b.nv;
      for(const [u,v] of [[x0+dx,y0+dy],[x1+dx,y1+dy],[x1-dx,y1-dy],[x0-dx,y0-dy]]){
        b.vert(...at(side*u,crown(u)+v,side*.123),rgb(0xffe4a5),0,0,LAMP_TILE);
      }
      b.tri(n,n+1,n+2);b.tri(n,n+2,n+3);
    }
  }
  for(let i=0;i<name.length;i++){
    const origin=(i-9)*.399-.131;
    for(const path of letters[name[i]]||[]){
      for(let j=2;j<path.length;j+=2)
        stroke(origin+.065*path[j-2],.668-.09*path[j-1],origin+.065*path[j],.668-.09*path[j+1]);
    }
  }
  for(const side of [-1,1]){
    const u=side*span,foot=grade(u)-datum;
    function column(y,h,r,R,col,tile=T.plain){
      const n=b.nv;
      for(const [a,w] of [[y,r],[h,R]])for(let i=0;i<8;i++){
        const t=(i+.5)*Math.PI/4;
        b.vert(...at(u+w*Math.cos(t),a,w*Math.sin(t)),rgb(col),0,0,tile);
      }
      for(let i=0;i<8;i++){
        const j=(i+1)%8;
        b.tri(n+i,n+i+8,n+j);b.tri(n+j,n+i+8,n+j+8);
      }
    }
    column(foot-.22,.48,.32,.29,stone);
    column(.48,.61,.33,.33,ivory);
    column(.61,.8,.33,.18,iron);
    column(.8,5.07,.166,.136,iron);
    for(const y of [.81,1.04,3.79,4.07,4.88,5.04])column(y,y+.075,.195,.195,brass);
    column(5.1,5.28,.17,.3,iron);
    column(5.28,5.88,.21,.29,light,LAMP_TILE);
    for(const a of [-1,1])for(const d of [-1,1])
      beam(b,at(u+a*.15,5.28,d*.15),at(u+a*.21,5.88,d*.21),.036,iron);
    column(5.88,5.96,.36,.36,iron);
    column(5.96,6.24,.36,.04,edge);
    column(6.24,6.37,.065,.01,brass);
    // Curved knee braces clear the lane between the two piers.
    for(let i=0;i<7;i++){
      const p=t=>at(u-side*1.49*(1-Math.cos(t)),3.03+1.65*Math.sin(t));
      beam(b,p(i*Math.PI/14),p((i+1)*Math.PI/14),.077,iron);
    }
  }
}
