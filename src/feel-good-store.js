// 87–91 Germain Street. Frontage proportions estimated from the street photo.
// u runs north along Germain. All relief and glazing sit inside the survey.
import {rgb} from './landmark-mesh.js';
import {T,windowTile} from './building-kit.js';

export function feelGoodStore({b,pt,plan,peak,shadow,box,front,panel,lid,wall,sign,hash}){
  const w=Math.hypot(2.9,12.7),brick=0xb35b4b,deep=0x843e35,iron=0x24232b;
  const cream=0xf4ecda,navy=0x23345e,gold=0xffc13f;
  const oval=(x,z,h,a,r,col,n=16)=>panel(Array.from({length:n},(_,i)=>{
    const t=i*2*Math.PI/n;
    return [x+a*Math.cos(t),z,h+r*Math.sin(t)];
  }),col);
  shadow(plan,peak);
  lid(plan,peak,0x635954);
  plan.forEach((a,i)=>{
    const d=plan[(i+1)%plan.length];
    if(Math.abs(a[1])+Math.abs(d[1])<.01)return;
    wall(a,d,0,peak,0x9a5144,windowTile(T.brick,(hash>>>5)+i),Math.max(1,Math.round(Math.hypot(a[0]-d[0],a[1]-d[1])/4)),4);
  });
  // Continuous brick bond, sampling the blank jamb of the shared brick tile.
  function bond(l,r,z,y,h,col){
    const count=Math.ceil((r-l)/1.25);
    for(let i=0;i<count;i++){
      const n=b.nv;
      for(const [s,k] of [[0,y],[1,y],[1,h],[0,h]])
        b.vert(...pt(l+(r-l)*(i+s)/count,z,k),rgb(col),.02+.26*s,k/4.5,T.brick);
      b.tri(n,n+1,n+2); b.tri(n,n+2,n+3);
    }
  }
  bond(.02,w-.02,-.32,7.54,peak,brick);
  front(.02,w-.02,-1.48,0,7.65,iron);
  // Return the recessed face into the side walls and close the coping.
  for(const [x,d] of [[.03,1],[w-.03,-1]]){
    const a=[x,0],b=[x,-1.49];
    wall(...(d===1?[b,a]:[a,b]),0,peak,deep);
  }
  panel([[.035,-.42,peak-.17],[.035,-.035,peak-.17],[w-.035,-.035,peak-.17],[w-.035,-.42,peak-.17]],iron);
  for(const [y,h,z,col] of [[7.57,.12,-.04,iron],[7.69,.08,-.08,0x636067],[11.94,.1,-.17,deep],
    [12.06,.12,-.13,brick],[peak-.54,.09,-.14,deep],[peak-.17,.17,-.035,iron]])
    box(.035,w-.035,-.42,z,y,y+h,col);
  for(let g=0;g<=3;g++){
    const u=.32+g*(w-.64)/3;
    bond(u-.215,u+.215,-.16,7.77,peak-.55,0xa94e41);
    if(g===3)break;
    const a=u+.22,d=u+(w-.64)/3-.22;
    for(const y of [7.96,12.39]){
      const h=y+3.02;
      for(let j=0;j<3;j++){
        const x=a+(j+.5)*(d-a)/3;
        front(x-.477,x+.477,-.29,y,h,iron);
        front(x-.416,x+.416,-.266,y+.074,h,[0x8da3be,0x738aa4,0x9bafc2][(g+j)%3]);
        front(x-.416,x+.416,-.25,y+.08,y+1.23,0x556d8c);
        front(x-.435,x+.435,-.24,y+1.22,y+1.28,iron);
        if(y<10)front(x-.435,x+.435,-.24,h-.51,h-.45,iron);
        box(x-.53,x+.53,-.35,-.135,y-.09,y,iron);
        // Shallow segmental brick heads with contrasting central voussoirs.
        const p=(i,t,z)=>[x+(i/9-.5)*(.96+t*.15),z,h+.087*Math.sin(Math.PI*i/9)+t*.34];
        for(let i=0;i<9;i++){
          panel([p(i,0,-.25),p(i+1,0,-.25),p(i+1,1,-.25),p(i,1,-.25)],i===4?0xd39f73:i%2?deep:0xa94e3b);
          panel([[x,-.26,h],p(i+1,0,-.26),p(i,0,-.26)],iron);
        }
      }
      for(let j=0;j<13;j++){
        const x=a+(j+.5)*(d-a)/13;
        box(x-.074,x+.074,-.33,-.14,h+.49,h+.64,j%3?deep:0xab5343);
      }
      box(a,d,-.34,-.13,h+.63,h+.72,deep);
    }
  }

  // Recessed vestibule shared by The Mop Shoppe and The Feel Good Store.
  const floor=3.58;
  box(.07,9.42,-1.45,-.16,6.61,7.58,iron);
  box(.08,9.41,-1.45,-.08,6.55,6.67,0x353038);
  box(3.36,6.22,-1.46,-.09,0,floor,0xb9a99a);
  for(const x of [3.45,4.83]){
    box(x,x+1.36,-1.47,-1.21,floor,6.57,cream);
    front(x+.105,x+1.255,-1.19,floor+.25,5.91,0x374146);
    front(x+.105,x+1.255,-1.19,6.02,6.47,0x65716f);
    front(x+.17,x+.215,-1.16,4.48,4.98,gold);
  }
  box(4.71,4.8,-.26,-.14,floor,6.56,0xc6a477);
  for(const [x,u] of [[3.42,3.54],[6.18,6.09]]){
    wall([x,-.2],[u,-1.23],floor,6.55,0x647475);
    wall([u,-1.23],[x,-.2],floor,6.55,0x647475);
  }
  for(const x of [.12,3.38,6.17,9.31])box(x-.065,x+.065,-1.44,-.12,0,6.56,cream);
  for(const [l,r] of [[.18,3.32],[6.23,9.25]]){
    box(l,r,-1.46,-.19,0,3.83,0x855042);
    box(l,r,-1.44,-.15,3.82,3.93,cream);
    front(l,r,-.31,5.99,6.55,0x627675);
    front(l,r,-.21,5.93,6.01,cream);
  }
  front(.18,3.32,-.35,3.92,5.94,0x94a3a4);
  front(.18,3.32,-.33,3.92,5.15,0xced0c8);
  for(const [i,name] of ['THE','MOP','SHOPPE'].entries())sign(name,1.75,-.28,4.85-i*.32,.038,iron);
  oval(7.74,-.112,7.09,1.17,.475,navy,36);
  oval(7.74,-.092,7.09,1.12,.427,gold,36);
  for(const [i,name] of ['THE','FEEL GOOD','STORE'].entries())sign(name,7.74,-.067,7.24-i*.226,.035,navy);

  // Red brick surround and separate shop on the north end.
  bond(9.38,w-.04,-.14,6.53,7.57,brick);
  for(const x of [9.41,11.36,12.62])box(x,x+.31,-1.43,-.13,0,6.55,deep);
  front(9.72,11.36,-.34,3.7,6.53,0x244240);
  front(11.67,12.62,-.96,3.55,6.54,0x483537);
  box(9.72,11.36,-1.39,-.17,0,3.76,deep);
  sign('OPEN',10.54,-.28,4.14,.052,cream);
  for(let i=0;i<6;i++)oval(9.94+i*.235,-.3,5.7+.26*Math.sin(2*i),.094,.24,[cream,gold,brick][i%3]);
  anneWindow({front,panel,oval,sign,cream,navy,gold});
  return peak;
}

function anneWindow({front,panel,oval,sign,cream,navy,gold}){
  const skin=0xffc396,ink=0x3b2828,teal=0x198279;
  front(6.23,9.25,-1.43,3.92,5.94,0x36494b);
  for(let row=0;row<3;row++){
    const h=4.08+row*.55;
    front(6.23,9.25,-1.31,h,h+.05,0xaf794c);
    for(let j=0;j<14;j++){
      const x=6.27+j*.21,t=.19+.07*((j+row)%3);
      front(x,x+.16,-1.27,h+.05,h+t,[0xba6052,0x699c78,0xb28b59,0x84719a][(row+j)%4]);
      front(x+.01,x+.15,-1.25,h+t,h+t+.04,cream);
    }
  }
  // Tilt the portrait slightly. Each layer is set back from the plate glass.
  const at=(x,h)=>[7.53+x*.996-h*.085,5.03+h*.996+x*.085];
  const dot=(x,h,w,r,z,col,n=10)=>{
    const [u,v]=at(x,h);
    oval(u,z,v,w,r,col,n);
  };
  const shape=(z,col,...p)=>panel(p.map(([x,h])=>{
    const [u,v]=at(x,h);return [u,z,v];
  }),col);
  const line=(x,h,u,v,w,z,col)=>{
    const t=w/(2*Math.hypot(u-x,v-h)),a=(v-h)*t,b=(x-u)*t;
    shape(z,col,[x+a,h+b],[u+a,v+b],[u-a,v-b],[x-a,h-b]);
  };
  // Small highlights along the outside of a swept-back curly ponytail.
  const honey=0xd49a5f,chestnut=0x9d613a;
  dot(.36,.27,.134,.22,-1.18,chestnut);
  for(let i=0;i<24;i++){
    const a=i*2.4,r=Math.sqrt(i/24);
    const x=.38+.145*r*Math.cos(a),h=.26+.239*r*Math.sin(a);
    const t=.057+.01*(i%3);
    dot(x,h,t,t,-1.18+i*.002,chestnut,9);
    dot(x-.006,h+.016,t*.81,t*.77,-1.13+i*.002,i%2?honey:0xbc8049,9);
  }
  dot(.205,.35,.077,.098,-1.075,teal);
  dot(0,.104,.313,.35,-1.06,chestnut,24);
  for(let i=0;i<15;i++){
    const a=i*.24-.13;
    dot(.269*Math.cos(a),.115+.287*Math.sin(a),.064,.071,-1.04+i*.002,i%3?honey:0xba7d47);
  }
  shape(-1,teal,[-.49,-.87],[.4,-.87],[.369,-.5],[.303,-.406],[.1,-.331],[-.1,-.331],[-.31,-.406],[-.4,-.5]);
  shape(-.98,skin,[-.16,-.357],[0,-.493],[.16,-.357],[.081,-.315],[.081,-.18],[-.081,-.18],[-.081,-.315]);
  dot(0,.072,.253,.281,-.96,skin,24);
  shape(-.95,skin,[-.249,.068],[-.208,-.139],[-.138,-.225],[-.05,-.278],[.05,-.278],[.138,-.225],[.208,-.139],[.249,.068]);
  // Side part with two loose face-framing locks.
  shape(-.94,honey,[-.283,.025],[-.154,.142],[.105,.295],[.03,.395],[-.16,.337],[-.265,.237]);
  shape(-.93,0xb77b44,[.09,.312],[.256,.113],[.254,.26],[.16,.368]);
  for(const s of [-1,1]){
    const x=s*.108;
    dot(s*.236,-.109,.023,.037,-.91,gold);
    line(s*.152,-.37,0,-.522,.01,-.89,gold);
    // Almond-shaped eyes, soft brows and a pinpoint of reflected light.
    dot(x,.036,.067,.038,-.9,cream,12);
    dot(x,.036,.038,.038,-.88,0x007e88);
    dot(x,.034,.031,.032,-.87,0x2ae0ce);
    dot(x,.039,.019,.026,-.86,ink);
    dot(x-.009,.052,.009,.009,-.84,cream,7);
    line(x-.068*s,.043,x-.014*s,.077,.013,-.83,ink);
    line(x-.014*s,.077,x+.043*s,.072,.016,-.83,ink);
    line(x+.043*s,.072,x+.071*s,.047,.015,-.83,ink);
    line(x+.061*s,.052,x+.088*s,.076,.012,-.82,ink);
    line(x-.065*s,.137,x+.013*s,.158,.016,-.87,chestnut);
    line(x+.013*s,.158,x+.076*s,.136,.012,-.87,chestnut);
    dot(s*.157,-.061,.043,.018,-.89,0xf6a184);
  }
  dot(0,-.523,.025,.031,-.85,gold);
  dot(0,-.066,.019,.01,-.89,0xdf865d);
  for(let i=-6;i<6;i++){
    const h=k=>-.157+.00113*k*k;
    line(i*.015,h(i),(i+1)*.015,h(i+1),.022-.0017*Math.abs(i),-.86,0xbc4954);
  }
  // A little visitor next to the tea.
  oval(8.44,-.82,4.4,.144,.11,gold);
  oval(8.36,-.8,4.496,.09,.09,gold);
  oval(8.329,-.78,4.51,.015,.015,ink);
  panel([[8.205,-.77,4.47],[8.29,-.77,4.448],[8.29,-.77,4.504]],0xff813a);
  panel([[8.38,-.76,4.411],[8.485,-.76,4.34],[8.656,-.76,4.47]],0xdf8125);
  // A cup of tea with two wisps of steam, and a potted succulent.
  front(6.23,9.25,-.57,3.93,4.29,0xa56a47);
  front(6.23,9.25,-.54,4.22,4.29,0xe1ac6f);
  oval(7.998,-.7,4.44,.112,.099,gold);
  oval(7.998,-.69,4.44,.073,.06,teal);
  front(7.65,7.99,-.66,4.29,4.58,gold);
  oval(7.82,-.65,4.58,.17,.027,ink);
  for(let i=0;i<2;i++)for(let j=0;j<8;j++)
    oval(7.77+i*.1+.023*Math.sin(j*.8),-.64,4.64+j*.028,.011,.025,cream,6);
  front(6.54,6.93,-.69,4.29,4.55,0xe28055);
  for(let j=-3;j<=3;j++){
    const x=6.74+j*.09;
    oval(x,-.67+j*.006,4.6+.115*(3-Math.abs(j)),.079,.195,j%2?0x479876:0x9ebd5a);
  }
  oval(8.73,-.38,5.33,.402,.402,cream,28);
  oval(8.73,-.36,5.33,.38,.38,navy,28);
  for(const [i,name] of ['THE','FEEL','GOOD','STORE'].entries())
    sign(name,8.73,-.34,5.505-i*.143,.021,cream);
}
