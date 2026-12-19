// Local metres along King and down Germain. Heights above the lowest
// surveyed corner. The city footprint remains the pick and collision shape.
import {ShapeUtils,Vector2} from 'three';
import {T,windowTile,LAMP_TILE} from './building-kit.js';
import {face,rgb,beam} from './landmark-mesh.js';
import {ground} from './ground.js';

const stone=0xd8caba, trim=0xefe5d3, grey=0x928c83, bronze=0x423832;
const glass=0x445762, dark=0x263239, brick=0x984d36;
const angle=Math.atan2(16.7,70.7), c=Math.cos(angle), s=Math.sin(angle);
const world=([u,v])=>[-140.1+c*u+s*v,-346.6+c*v-s*u];
const local=([x,z])=>[c*(x+140.1)-s*(z+346.6),s*(x+140.1)+c*(z+346.6)];
const rect=(l,r,n,f)=>[[l,f],[r,f],[r,n],[l,n]];

export function brunswickSquare(b,{outer,base,top},hash) {
  const shadows=[];
  const point=(p,y)=>{const [x,z]=world(p);return [x,base+y,z];};
  const grade=p=>ground.heightAt(...world(p))-base;
  const tower=windowTile(T.tower,hash>>>0), shop=windowTile(T.frontage,(hash+1)>>>0);
  function wall(a,d,lo,hi,col,tile=T.plain,bays=1,floors=1) {
    const n=b.nv, colour=rgb(col);
    b.vert(...point(a,lo),colour,0,floors,tile);
    b.vert(...point(d,lo),colour,bays,floors,tile);
    b.vert(...point(d,hi),colour,bays,0,tile);
    b.vert(...point(a,hi),colour,0,0,tile);
    b.tri(n,n+1,n+2);b.tri(n,n+2,n+3);
  }
  const front=(l,r,v,...args)=>wall([l,v],[r,v],...args);
  function lid(ring,y,col) {
    const n=b.nv;
    for(const p of ring) b.vert(...point(p,y),rgb(col),p[0]/6,p[1]/6,T.flat);
    for(const [i,j,k] of ShapeUtils.triangulateShape(ring.map(p=>new Vector2(...p)),[]))
      b.tri(n+i,n+k,n+j);
  }
  function shadow(ring,y) {
    shadows.push({pts:new Float32Array(ring.flatMap(world)),base,top:base+y});
  }
  function edges(ring,fn) {
    ring.forEach((a,i)=>{
      const d=ring[(i+1)%ring.length];
      const len=Math.hypot(d[0]-a[0],d[1]-a[1]);
      fn(a,d,len,i);
    });
  }
  function box(l,r,n,f,lo,hi,col,roof=col) {
    const ring=rect(l,r,n,f);
    edges(ring,(a,d)=>wall(a,d,lo,hi,col));
    lid(ring,hi,roof);
  }

  // Cut back the retail arcades inside the two long street edges. The
  // projecting glazing and stair landings stay behind the survey line.
  const deck=21.5, outline=outer.map(local);
  const podium=[];
  edges(outline,([u,v],[x,z])=>{
    podium.push([u,v]);
    if(Math.abs(v)<.1 && x-u>70) podium.push([1,0],[1,-3],[71.6,-3],[71.6,0]);
    if(u>81 && v-z>50) podium.push([81.4,-10],[79,-10],[79,-62],[81.4,-62]);
  });
  edges(podium,(a,d,len)=>{
    const g=Math.min(grade(a),grade(d));
    const retail=len>8 && (a[1]>-5 || a[0]>78);
    if(a[0]>78 && len>28 && a[1]<-88){
      const at=t=>[a[0]+(d[0]-a[0])*t,a[1]+(d[1]-a[1])*t];
      for(let j=0;j<4;j++){
        wall(at(j/4),at(j/4+.05),-1,deck,stone);
        wall(at(j/4+.05),at((j+1)/4),-1,deck,bronze,shop,2);
      }
    } else if(retail) {
      const split=Math.min(deck-2,g+5.6);
      wall(a,d,-1,g-.3,brick);
      wall(a,d,g-.3,split,bronze,shop,Math.round(len/4));
      wall(a,d,split,deck,stone,tower,Math.round(len/5),2);
    } else {
      // Split the wall itself at each ribbon. Overlaying window strips
      // would push them past the survey line into the sidewalk.
      let ceiling=deck;
      if(len>6) {
        const at=t=>[a[0]+(d[0]-a[0])*t,a[1]+(d[1]-a[1])*t];
        const left=at(.04),right=at(.96);
        for(let y=deck-3;y>g+1;y-=3.15) {
          wall(a,d,y+1.55,ceiling,stone);
          wall(a,left,y,y+1.55,stone);
          wall(left,right,y,y+1.55,dark,tower,Math.ceil(len/5));
          wall(right,d,y,y+1.55,stone);
          ceiling=y;
        }
      }
      wall(a,d,-1,ceiling,stone);
    }
  });
  lid(podium,deck,grey);shadow(podium,deck);

  // Paving slopes with the surveyed terrain, including the recessed bays.
  function paving(a,d,e,f) {
    const pts=[a,d,e,f].map(p=>point(p,grade(p)+.16));
    face(b,pts,0xc39e82);
  }
  for(let i=0;i<36;i++){
    const x=1+i*1.96;
    paving([x,-.03],[x+1.96,-.03],[x+1.96,-3],[x,-3]);
  }
  for(let j=0;j<26;j++){
    const z=-10-j*2;
    paving([79,z],[81.4,z],[81.4,z-2],[79,z-2]);
  }
  // King Street. Brick-clad piers, sloping glass bays and deep upper lintel.
  const edge=i=>1+70.6*i/8;
  for(let i=0;i<=8;i++){
    const x=edge(i), l=Math.max(.6,x-.68),r=Math.min(72.3,x+.68);
    box(l,r,-3.1,-.21,-.5,8.8,brick);
    box(l,r,-3.1,-.21,8.8,16.3,stone);
    front(l+.2,r-.2,-.18,7.6,7.84,0xffd998,LAMP_TILE);
    if(i===8) break;
    const a=x+.7,d=edge(i+1)-.7;
    const low=grade([(a+d)/2,0]);
    front(a,d,-2.91,low-.65,low+4.05,bronze,shop,3);
    front(a,d,-2.88,low+4.05,15.9,dark,tower,3,2);
    if(i===0 || i===7){
      const threshold=low+.84;
      for(let k=0;k<4;k++)
        box(a,d,-2.99,-.12-.43*k,low-.6,threshold-.51+k*.17,stone);
      for(const x of [a+.22,d-.22]){
        beam(b,point([x,-.12],low+1.27),point([x,-1.94],threshold+.94),.08,bronze);
        beam(b,point([x,-.12],low+.33),point([x,-.12],low+1.27),.08,bronze);
      }
      front(a,d,-2.8,threshold,threshold+4,dark,shop,2);
      front(a,d,-2.75,threshold+3.85,threshold+4,0xffdb98,LAMP_TILE);
    }
    const sill=Math.max(8.2,low+4.2);
    box(a,d,-2.97,-.58,sill-.35,sill,bronze);
    front(a,d,-.65,sill,13.5,glass,tower,2);
    face(b,[point([a,-.65],13.5),point([d,-.65],13.5),
      point([d,-2.88],14.95),point([a,-2.88],14.95)],0x8da1a4);
    for(let j=0;j<=6;j++){
      const u=a+(d-a)*j/6;
      face(b,[point([u-.045,-.65],13.53),point([u+.045,-.65],13.53),
          point([u+.045,-2.88],14.98),point([u-.045,-2.88],14.98)],bronze);
    }
    for(const u of [a,d]) {
      const pts=[point([u,-2.92],sill),point([u,-.65],sill),
        point([u,-.65],13.5),point([u,-2.92],15)];
      face(b,u===a?pts:pts.reverse(),glass);
    }
    front(a,d,-.52,sill-.95,sill-.36,bronze);
    front(a+.3,d-.3,-.505,sill-.88,sill-.8,0xffdda4,LAMP_TILE);
    if(i%2===1) front(x-.45,x+.45,-.14,12.1,15.85,[0xc53127,0xe49a34,0xb54066,0xd45134][(i-1)/2]);
  }
  box(.2,72.4,-4,-.08,16,deck+.2,stone,grey);
  for(let i=0;i<8;i++) front(edge(i)+.5,edge(i+1)-.5,-.04,17.15,19.45,dark,tower,2);
  front(.2,72.4,-.025,20.95,21.25,trim);
  // Small run-length letter strokes reuse the illuminated trim layer.
  function sign(name,centre,z,y,size) {
    const glyph={A:'25755',B:'65656',C:'34443',D:'65556',E:'74647',I:'72227',
      K:'55655',L:'44447',N:'57775',Q:'25573',R:'65655',S:'34216',T:'72222',
      U:'55557',W:'55775'};
    let x=centre-(name.length*4-1)*size/2;
    for(const ch of name) {
      if(ch!==' ') for(let row=0;row<5;row++) {
        const bits=Number(glyph[ch][row]);
        for(let col=0;col<3;col++) if(bits&(4>>col)){
          const left=col;
          while(col<2 && (bits&(2>>col))) col++;
          front(x+left*size,x+(col+1)*size,z,y-row*size,y+(1-row)*size,0xffedc6,LAMP_TILE);
        }
      }
      x+=4*size;
    }
  }
  front(27,45,-.02,17,19.7,bronze);
  sign('BRUNSWICK SQUARE',36,-.005,18.75,.26);
  // Germain street gallery and corner entrance.
  for(let j=0;j<7;j++) {
    const v=-11-j*8.3;
    box(78.9,81.25,v-.66,v+.66,6,17,brick);
    wall([81.3,v+.36],[81.3,v-.36],14,14.38,trim,LAMP_TILE);
  }
  box(78.95,81.4,-62.6,-9.5,16.9,deck+.1,stone);
  wall([81.43,-10],[81.43,-62],18,20.45,dark,tower,10);

  // Hotel around a light well, with two blank end cores and a glazed lantern.
  const hotel=34.6;
  for(const ring of [rect(1,74,-26,-5),rect(1,74,-65,-53),rect(1,13,-53,-26),rect(61,74,-53,-26)]) {
    edges(ring,(a,d,len)=>{
      wall(a,d,deck,hotel-.6,stone,tower,Math.round(len/5.8),4);
      wall(a,d,hotel-.6,hotel,trim);
    });
    lid(ring,hotel,0x9b9891);shadow(ring,hotel);
  }
  for(let j=0;j<4;j++) {
    const y=deck+j*(hotel-.6-deck)/4;
    front(1,74,-4.94,y,y+.8,stone);
    wall([74.06,-5],[74.06,-26],y,y+.8,stone);
  }
  for(const x of [.5,65.7]) box(x,x+8.5,-15,-4.5,deck,36.6,stone,grey);
  front(66,74,-4.46,32.8,35.7,0x354556);
  sign('DELTA',70,-4.42,34.8,.32);
  box(23,38,-48,-33,deck,23,grey,glass);
  for(let i=0;i<=6;i++){
    const x=23+i*2.5;
    box(x-.08,x+.08,-48,-33,23,23.23,trim);
    box(23,38,x-71.08,x-70.92,23,23.18,trim);
  }
  for(const z of [-58,-18]) for(let j=0;j<6;j++)
    box(12+j*8,15+j*8,z-2,z+2,hotel,hotel+.84,grey,0xbab7ae);

  // Parking roof, ramp, service plant and the lower west wing.
  box(-40,-7,-142,-42,deck,26,grey,0x827f78);
  shadow(rect(-40,-7,-142,-42),26);
  for(const x of [-39.8,-7.5,-25]) box(x,x+.45,-141,-43,26,27,stone);
  for(let j=0;j<31;j++) for(const u of [-39,-12])
    lid(rect(u,u+4.8,-139+j*3,-138.9+j*3),26.05,trim);
  box(-5,28,-146,-87,deck,38,grey,0x847a71);
  shadow(rect(-5,28,-146,-87),38);
  for(let j=0;j<5;j++) {
    const v=-95-j*10;
    box(-2,10,v-6,v,38,39.7,0xb5ada4,grey);
    box(14,25,v-4,v,38,39,bronze,0x99948b);
  }

  // Concrete ribbon windows wrap recessed corners. Slab lips use a
  // single strip per face and floor, with the mullions in the shared atlas.
  function highrise(cx,cz,half,cut,start,end,levels,cap) {
    const ring=[];
    for(let i=0;i<4;i++) {
      for(let [x,z] of [[-half+cut,half],[half-cut,half],[half-cut,half-cut]]) {
        for(let k=0;k<i;k++) [x,z]=[z,-x];
        ring.push([cx+x,cz+z]);
      }
    }
    const h=(end-cap-start)/levels;
    edges(ring,(a,d,len,i)=>{
      const at=(t,out=0)=>[a[0]+(d[0]-a[0])*t-(d[1]-a[1])*out/len,
        a[1]+(d[1]-a[1])*t+(d[0]-a[0])*out/len];
      const wide=i%3===0;
      const bays=wide?Math.round(len/10):1;
      wall(a,d,start,end-cap,0x172332,tower,bays,levels);
      for(let j=0;j<levels;j++) {
        const y=start+j*h;
        wall(at(0,.1),at(1,.1),y,y+h*.23,stone);
        wall(at(0,.12),at(1,.12),y+h*.19,y+h*.23,trim);
      }
      if(wide) {
        for(const t of [0,.955]) wall(at(t,.16),at(t+.045,.16),start,end,stone);
        wall(a,d,end-cap,end,stone);
        for(let j=0;j<5;j++)
          wall(at(.07+j*.18,.04),at(.215+j*.18,.04),end-cap+.33,end-.48,dark,T.ribs,5);
      } else wall(a,d,end-cap,end,stone);
    });
    lid(ring,end,grey);shadow(ring,end);
  }
  highrise(-31,-17,10.4,2.1,deck,54,10,2.1);
  const peak=top-base;
  highrise(56,-105,21.7,7,deck,peak-2,17,5.1);
  for(const u of [47,56,65]) box(u-2,u+2,-112,-103,peak-2,peak-.9,stone,grey);
  for(const x of [45,64]) beam(b,point([x,-99],peak-2),point([x,-99],peak),.21,dark);
  return {eave:base+deck,shadows};
}
