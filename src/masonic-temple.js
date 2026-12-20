// 92 Germain Street. Canadian Register 6073, Saint John photographs (2004).
// Dimensions of the ornament and shopfront colours are visual estimates.
// u runs south along Germain, negative v points into the lot.
import {beam,rgb} from './landmark-mesh.js';
import {T,LAMP_TILE,windowTile} from './building-kit.js';

export function masonicTemple({b,pt,plan,peak,shadow,box,front,panel,lid,wall,sign,hash}){
  const brick=0xb74d3b,deep=0x802e26,stone=0x99816c,trim=0xc9ae8b;
  const copper=0x538978,verdigris=0x86b5a1,iron=0x312b29,oak=0xb5763b;
  const width=Math.hypot(5.3,24.5),bay=(width-1.2)/6,shopTop=6.55;
  const stroke=(a,d,w,col,t)=>beam(b,pt(...a),pt(...d),w,col,t);
  const band=(y,h,d,col)=>box(.03,width-.03,-.58,d,y,y+h,col);
  // The lidar record includes a separate building north of the temple.
  // Keep its roof and frontage separate at the existing division vertex.
  const k=plan.findIndex(([x,z])=>Math.hypot(x,z)<.05);
  const ring=Array.from({length:16},(_,j)=>plan[(k+j*(plan[(k+1)%16][0]>20?1:-1)+16)%16]);
  const north=[...ring.slice(6),ring[0]];
  const main=ring.slice(0,7);
  const short=peak-4.4;
  const roof=peak-.46;
  for(const [shape,h] of [[north,short],[main,roof]]){
    shadow(shape,h);
    lid(shape,h,0x655e59);
    shape.forEach((a,j)=>{
      const d=shape[(j+1)%shape.length],len=Math.hypot(d[0]-a[0],d[1]-a[1]);
      if(shape===main && !j)return;
      wall(a,d,0,h-.25,shape===main?brick:0x9b5039,windowTile(T.brick,(hash>>>4)+j),Math.max(1,Math.round(len/4)),4);
      wall(a,d,h-.25,h,shape===main?copper:stone);
    });
  }
  // Use the window-free part of the brick kit, with a continuous bond.
  function masonry(l,r,v,y,H,col){
    const count=Math.ceil((r-l)/1.32);
    for(let i=0;i<count;i++){
      const n=b.nv;
      for(const [t,z] of [[0,y],[1,y],[1,H],[0,H]])
        b.vert(...pt(l+(r-l)*(i+t)/count,v,z),rgb(col),.022+t*.26,z/4.9,T.brick);
      b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
    }
  }
  masonry(0,width,-.49,6.15,peak,brick);
  front(0,width,-1.25,0,shopTop,iron);
  for(const x of [0,width]){
    const edge=[[x,-1.25,0],[x,0,0],[x,0,roof],[x,-1.25,roof]];
    panel(x?edge.reverse():edge,deep);
  }
  // Elliptical arch with ten cut stones and a taller central key.
  function arch(x,y,r,rise,gauge,d,col,fill){
    const q=(i,w,z)=>[x+(r+w)*Math.cos(i*Math.PI/11),z,y+(rise+w)*Math.sin(i*Math.PI/11)];
    for(let i=0;i<11;i++){
      panel([[x,d-.065,y],q(i,0,d-.065),q(i+1,0,d-.065)],fill);
      const key=i===5,t=gauge*(key?1.38:1),v=d+(key ? .07 : 0);
      panel([q(i,0,v),q(i,t,v),q(i+1,t,v),q(i+1,0,v)],key?trim:i%2?col:stone);
      panel([q(i,0,d-.09),q(i,0,v),q(i+1,0,v),q(i+1,0,d-.09)],iron);
      if(i)panel([q(i,0,v+.006),q(i,t,v+.006),q(i+.045,t,v+.006),q(i+.045,0,v+.006)],iron);
    }
  }
  function pane(x,r,y,H,colour){
    front(x-r,x+r,-.392,y,H,iron);
    front(x-r+.1,x+r-.1,-.369,y+.11,H-.1,colour);
    front(x-r+.1,x+r-.1,-.357,y+.12,y+.42,0x414752);
    box(x-r-.16,x+r+.16,-.5,-.18,y-.14,y+.02,stone);
  }
  // Metal cornice, projecting brackets and dogtooth brick frieze.
  for(const [y,h,d,col] of [[6.23,.21,-.1,iron],[6.44,.18,-.04,stone],[9.69,.13,-.31,stone],
    [10.88,.19,-.24,deep],[11.2,.24,-.12,trim],[13.78,.2,-.22,stone],[18.55,.15,-.24,stone],
    [peak-1.75,.15,-.29,deep],[peak-1.13,.14,-.16,iron],[peak-.74,.32,-.07,copper],
    [peak-.42,.16,-.01,verdigris],[peak-.26,.26,-.08,copper]])band(y,h,d,col);
  for(let i=0;i<36;i++){
    const x=(i+.5)*width/36;
    box(x-.15,x+.15,-.51,-.29,peak-1.59,peak-1.22,i%2?brick:deep);
    front(x-.11,x+.11,-.125,peak-1.06,peak-.71,0x423d34);
    box(x-.145,x+.145,-.51,-.085,peak-.83,peak-.71,stone);
  }
  for(let i=0;i<=6;i++){
    const x=.6+i*bay;
    masonry(x-.26,x+.26,-.33,11.43,peak-1.74,0x9a382d);
    box(x-.33,x+.33,-.47,-.17,11.44,11.64,stone);
    box(x-.34,x+.34,-.49,-.16,peak-1.93,peak-1.76,deep);
    // Thick stone piers between the north hall windows.
    box(x-.24,x+.24,-.5,-.21,6.59,9.73,i<=3?stone:deep);
    for(const dx of [-.12,0,.12])front(x+dx-.02,x+dx+.02,-.198,6.9,9.51,0x665347);
    box(x-.33,x+.33,-.48,-.13,9.46,9.71,trim);
    if(i===6)continue;
    const a=x+bay/2;
    pane(a,.89,14.09,18.63,[0x87959d,0x849099,0x9ba8ab][i%3]);
    arch(a,18.61,.89,.89,.32,-.196,0xa68e76,0x728791);
    front(a-.86,a+.86,-.28,16.08,16.16,iron);
    front(a-.89,a+.89,-.26,18.54,18.64,iron);
    pane(a,.88,11.61,13.34,0x626f7a);
    box(a-1.06,a+1.06,-.48,-.16,13.31,13.79,0x736354);
    for(const dx of [-.62,0,.62]){
      const u=a+dx;
      panel([[u-.144,-.14,13.68],[u-.12,-.14,13.49],[u,-.14,13.4],[u+.12,-.14,13.49],[u+.144,-.14,13.68]],trim);
    }
    const wide=i<3,r=wide?1.66:1.07;
    pane(a,r,6.83,9.72,i<2?0xaba99a:0x4c5964);
    arch(a,9.71,r,.67,.29,-.162,0xb1977c,i<2?0xa5a598:0x55636b);
    const nx=i<2?13:wide?4:2,ny=i<2?7:2;
    for(let j=1;j<nx;j++){
      const u=a+r*(2*j/nx-1);
      front(u-.021,u+.021,-.243,6.88,9.71+.65*Math.sqrt(1-(2*j/nx-1)**2),iron);
    }
    for(let j=1;j<=ny;j++){
      const y=6.86+2.85*j/ny;
      front(a-r,a+r,-.24,y-.022,y+.022,iron);
    }
  }
  for(let i=0;i<62;i++){
    const x=(i+.5)*width/62;
    front(x-.12,x+.12,-.3,11.08,11.13,trim);
    front(x-.027,x+.027,-.3,11.015,11.2,trim);
  }

  const mid=.6+2.5*bay;
  const grade=x=>.75+.048*x;
  // One uninterrupted plate-glass window and a recessed right-hand door.
  const shops=[[.1,4.52,0x49464a],[4.52,mid-1.98,0x353638],[mid+1.98,18.56,0x274039],[18.56,width-.1,0x63312a]];
  for(const [i,[l,r,col]] of shops.entries()){
    const a=l+.22,d=r-1.43,e=r-.21,y=grade(d+.6),top=y+3.32;
    box(l,a,-1.24,-.09,0,6.22,stone);
    box(e,r,-1.24,-.09,0,6.22,stone);
    box(a,e,-1.24,-.17,top,6.22,col);
    for(let j=0;j<3;j++){
      const w=(e-a)/3,x=a+j*w;
      front(x+.04,x+w-.04,-.15,top+.12,6.08,iron);
      front(x+.07,x+w-.07,-.14,top+.16,6.05,col);
    }
    box(a,d,-1.21,-.17,0,y+.42,col);
    front(a+.08,d-.08,-.15,y+.05,y+.33,iron);
    box(d-.095,d,-1.22,-.18,y+.4,top,col);
    box(d,e,-1.23,-.16,0,y+.055,stone);
    front(d,e,-1.13,y+.05,top,col);
    front(d+.11,e-.11,-1.1,y+.43,y+2.26,0x42515c);
    front(d+.11,e-.11,-1.1,y+2.43,top-.08,0x7e8584);
    front(d+.14,d+.18,-1.07,y+.88,y+1.38,trim);
    if(i===0){
      obscurity(a,d-.095,y,front,panel,sign);
    }else{
      front(a,d-.095,-.31,y+.42,top,[0,0x775846,0x374c51,0x534748][i]);
      front(a,d-.095,-.3,y+.42,y+1.38,0x253338);
      panel([[a,-.29,top],[a,-.29,top-.46],[d-.095,-.29,top-.23],[d-.095,-.29,top]],0x889190);
    }
  }
  const y=grade(mid);
  box(mid-2,mid+2,-1.21,-.14,0,y+.17,stone);
  front(mid-1.82,mid+1.82,-.89,y+.15,6.23,iron);
  for(const dir of [-1,1]){
    const x=mid+dir*1.76;
    box(x-.21,x+.21,-1.24,-.09,0,6.21,0x66605a);
    box(x-.29,x+.29,-1.19,-.05,5.84,6.21,stone);
    const u=mid+dir*.46;
    box(u-.455,u+.455,-.92,-.68,y+.15,4.34,oak);
    front(u-.38,u+.38,-.67,y+.82,4.19,0x794222);
    front(u-.35,u+.35,-.66,y+.86,4.15,0x252830);
    front(u-.35,u+.35,-.65,y+.25,y+.72,0x825127);
    const v=mid+dir*1.2;
    box(v-.258,v+.258,-.94,-.67,y+.17,4.34,oak);
    front(v-.17,v+.17,-.65,y+1,4.13,0x313036);
    stroke([mid+dir*.105,-.61,y+1.16],[mid+dir*.105,-.61,y+1.56],.045,trim);
  }
  box(mid-1.46,mid+1.46,-.9,-.57,4.34,4.66,0xe3cfac);
  sign('MASONIC TEMPLE',mid,-.55,4.395,.041,iron);
  arch(mid,4.68,1.08,1.07,.145,-.54,oak,0x3b3331);
  for(let j=1;j<12;j++){
    const t=j*Math.PI/12;
    stroke([mid,-.57,4.7],[mid+Math.cos(t)*1.06,-.57,4.7+Math.sin(t)*1.05],.026,0xd19a63);
  }
  stroke([mid,-.38,5.9],[mid,-.38,6.21],.094,iron);
  stroke([mid,-.38,5.84],[mid,-.38,5.99],.16,0xffde9c,LAMP_TILE);
  return peak;
}

// A small layered shop diorama. Coordinates are metres above the shop floor.
// Keep the lettering at the glass and let the figures sit back in the room.
function obscurity(l,r,y,front,panel,sign){
  const c=(l+r)/2;
  const gold=0xeab962,bone=0xfff1cc,black=0x1f1826,skin=0xffc59c;
  const poly=(z,col,...points)=>panel(points.map(([x,h])=>[c+x,z,y+h]),col);
  const oval=(z,col,x,h,w,t,n=10)=>poly(z,col,...Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n;
    return [x+w*Math.cos(a),h+t*Math.sin(a)];
  }));
  const line=(z,col,x,h,u,v,w)=>{
    const s=w/(2*Math.hypot(u-x,v-h)),a=(v-h)*s,b=(x-u)*s;
    poly(z,col,[x+a,h+b],[u+a,v+b],[u-a,v-b],[x-a,h-b]);
  };
  front(l,r,-1.21,y+.42,y+3.32,0x392636);
  for(let i=0;i<16;i++){
    const x=l+(r-l)*i/16;
    front(x,x+.075,-1.18,y+.42,y+2.72,[0x613144,0x773849,0x4c2a37][i%3]);
  }
  front(l,r,-1.14,y+2.72,y+3.32,0x273843);
  sign('OBSCURITY',c,-.22,y+2.76,.061,bone);
  for(const dir of [-1,1]){
    const x=dir*.97;
    line(-1,gold,x,2.72,x,2.25,.012);
    oval(-.99,gold,x,2.16,.092,.14);
    oval(-.98,0xffecb8,x,2.16,.05,.11);
    line(-.96,gold,x-.11,2.29,x+.11,2.29,.035);
  }
  // Glass highlights run in front of the window dressing.
  for(const x of [-1.28,1.07]){
    line(-.25,0x71818b,x,2.31,x+.19,2.65,.024);
    line(-.25,0x71818b,x+.06,2.31,x+.16,2.49,.012);
  }
  // Mishelle, waving from behind the counter.
  const m=-.46,copperRed=0xe95221;
  oval(-.91,0xa62d17,m,1.72,.34,.52,16);
  oval(-.9,copperRed,m,1.92,.32,.32,16);
  poly(-.89,0x241e31,[m-.4,.65],[m+.38,.65],[m+.29,1.38],[m,1.51],[m-.29,1.38]);
  poly(-.88,skin,[m-.14,1.43],[m,1.28],[m+.14,1.43],[m+.08,1.68],[m-.08,1.68]);
  oval(-.86,skin,m,1.83,.218,.284,14);
  poly(-.84,copperRed,[m-.26,1.87],[m-.08,1.95],[m+.06,2.025],[m+.22,1.94],[m+.12,2.13],[m-.15,2.13],[m-.25,2]);
  poly(-.83,0xff8a42,[m-.265,2.005],[m-.14,2.11],[m-.03,2.18],[m-.16,2.15]);
  // Thick, upswept cat-eye frames with a narrow bridge.
  line(-.8,black,m-.043,1.84,m+.043,1.84,.023);
  for(const dir of [-1,1]){
    const x=m+dir*.104;
    const lens=(depth,col,points)=>poly(depth,col,...(dir>0?points.reverse():points).map(([u,h])=>[m+dir*u,h]));
    lens(-.81,black,[[.01,1.872],[.23,1.923],[.19,1.79],[.14,1.75],[.067,1.75],[.027,1.786]]);
    lens(-.79,0xffdfbd,[[.041,1.847],[.183,1.877],[.161,1.799],[.133,1.773],[.08,1.773],[.052,1.796]]);
    oval(-.77,black,x,1.817,.023,.032,8);
    oval(-.76,gold,m+dir*.199,1.896,.011,.011,6);
    line(-.8,0x943318,x-dir*.04,1.923,x+dir*.04,1.94,.016);
    oval(-.79,gold,m+dir*.228,1.68,.023,.043,6);
    line(-.78,gold,m+dir*.18,1.42,m,1.2,.013);
    line(-.8,0x863646,m,1.675,m+dir*.065,1.71,.022);
  }
  oval(-.75,gold,m,1.18,.046,.065,6);
  oval(-.74,0xbc3251,m,1.18,.028,.046,6);
  line(-.84,black,m-.23,1.34,-.89,1.13,.19);
  oval(-.83,black,-.89,1.13,.096,.096);
  line(-.82,skin,-.9,1.12,-1.02,1.49,.117);
  oval(-.8,skin,-1.02,1.54,.085,.108);
  for(let j=-2;j<=2;j++)line(-.79,skin,-1.02+j*.033,1.56,-1.04+j*.065,1.76-j*j*.028,.03);
  // Skeleton on a stand, with a jointed jaw and curved ribs.
  const s=.51;
  line(-.94,bone,s,.65,s,1.81,.06);
  for(const dir of [-1,1]){
    line(-.92,bone,s,1.47,s+dir*.3,1.52,.05);
    line(-.91,bone,s+dir*.3,1.52,s+dir*.38,1.07,.055);
    line(-.91,bone,s+dir*.38,1.07,s+dir*.22,.74,.044);
    for(let i=0;i<5;i++){
      const h=1.42-i*.093,w=.235-i*.014;
      line(-.88,bone,s,h,s+dir*w,h-.056,.038);
      line(-.88,bone,s+dir*w,h-.056,s+dir*w*.84,h-.115,.034);
    }
  }
  oval(-.85,bone,s,1.977,.222,.235,14);
  poly(-.84,bone,[s-.14,1.87],[s-.11,1.63],[s+.11,1.63],[s+.14,1.87]);
  for(const dir of [-1,1])oval(-.82,black,s+dir*.094,1.94,.061,.074);
  poly(-.81,black,[s-.039,1.81],[s+.039,1.81],[s,1.89]);
  line(-.8,black,s-.11,1.73,s+.11,1.73,.018);
  for(let j=-2;j<=2;j++)line(-.8,black,s+j*.038,1.68,s+j*.038,1.77,.012);
  front(l,r,-.55,y+.42,y+.78,0x553734);
  front(l,r,-.53,y+.735,y+.78,gold);
  // A small trailing plant and a row of books on the sill.
  poly(-.43,0xb5664e,[.85,.44],[1.11,.44],[1.16,.72],[.8,.72]);
  line(-.42,gold,.8,.69,1.16,.69,.035);
  for(let i=-3;i<=3;i++){
    const x=.98+i*.094,h=.8+(3-Math.abs(i))*.083;
    line(-.41,0x477762,.98,.72,x,h,.02);
    poly(-.4+i*.004,i%2?0x6fa078:0x3d8774,[.98,.72],[x+.06,h-.04],[x+i*.027,h+.089],[x-.06,h-.04]);
  }
  for(let i=0;i<13;i++){
    const x=l+.045+i*.097;
    front(x,x+.089,-.51,y+.42,y+.49+.06*(i%4),[0x327669,0xb65744,0xbe9447][i%3]);
  }
}
