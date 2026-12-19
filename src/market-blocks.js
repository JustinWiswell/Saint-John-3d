// Surrounding complex envelopes from the HRDEM 2 m DSM tile 10_3.
// The source footprints contain multiple heights. Fit inset tower plates
// to the elevation breaks and keep the tallest source height on one roof.
import {T,addKitBuilding} from './building-kit.js';
import {beam} from './landmark-mesh.js';

const sites=[
  {
    bounds:[-383.7,-258.3,-528.4,-471.3],count:39,
    podium:37,style:'c',colour:0x947c70,parts:[],bands:true
  },
  {
    bounds:[-540.8,-437.8,-392.4,-276.4],count:129,
    podium:16,style:'b',colour:0x934f3a,
    parts:[{ring:[[-483,-307],[-481,-289],[-455,-280],[-453,-294],[-462,-307]],colour:0x874437}]
  },
  {
    bounds:[-511.1,-459.1,-414.8,-328.9],count:85,
    podium:17,style:'b',colour:0xae6046,
    parts:[{ring:[[-506,-406],[-499,-389],[-480,-395],[-490,-411]],colour:0x8a4838}]
  },
  {
    bounds:[-366,-203.4,-457.4,-345],count:93,
    podium:17,style:'b',colour:0x9a4d39,
    parts:[
      {ring:[[-248,-397],[-241,-369],[-209,-377],[-219,-403]],colour:0x526963},
      {ring:[[-358,-437],[-322,-402],[-311,-414],[-340,-444]],height:20,colour:0x744035},
    ]
  },
  {
    bounds:[-213.3,-62.9,-497.6,-335.7],count:74,
    podium:26,style:'c',colour:0xd0c4b3,
    parts:[
      {ring:[[-128,-477],[-120,-444],[-88,-452],[-101,-483]],colour:0x855b4d},
      {ring:[[-184,-365],[-179,-340],[-161,-344],[-167,-369]],height:54,colour:0x9d927f},
      {ring:[[-138,-409],[-125,-352],[-71,-365],[-83,-421]],height:35,colour:0xc0a69b},
      {ring:[[-175,-484],[-159,-425],[-136,-430],[-150,-490]],height:39,colour:0xb07d65},
    ]
  },
];
export function nearbySite({outer,minX,maxX,minZ,maxZ,holes}) {
  if(holes.length || maxX< -550 || minX> -60 || minZ> -300 || maxZ< -472) return;
  return sites.find(s=>s.count===outer.length &&
    s.bounds.every((n,i)=>Math.abs(n-[minX,maxX,minZ,maxZ][i])<.15));
}

export function backdrop(b,pre,site,hash) {
  const {outer,base,top}=pre;
  const shadows=[];
  const podium=site.parts.length?Math.min(top,base+site.podium):top;
  function block(ring,bottom,high,style,colour) {
    addKitBuilding(b,ring,[],{bottom,base:bottom,top:high,hash,style,roof:'f',wallTexture:bottom>base ? T.tower : undefined,wallColour:colour,roofColour:0x858786});
    shadows.push({pts:new Float32Array(ring.flat()),base,top:high});
  }
  block(outer,base,podium,site.style,site.colour);
  if(site.bands){
    for(let i=0;i<outer.length;i++){
      const [x,z]=outer[i],[u,v]=outer[(i+1)%outer.length];
      if(Math.hypot(x-u,z-v)<2) continue;
      for(let y=podium-.25;y>base+2;y-=3.65)
        beam(b,[x,y,z],[u,y,v],.42,0xb8ada2);
    }
  }
  for(const {ring,height,colour} of site.parts) {
    const high=height?Math.min(base+height,top):top;
    if(high<=podium) continue;
    block(ring,podium,high,'c',colour);
    if(high-podium<15) continue;
    for(let i=0;i<ring.length;i++){
      const [x,z]=ring[i],[u,v]=ring[(i+1)%ring.length];
      const glazed=colour===0x526963;
      const count=Math.ceil(Math.hypot(u-x,v-z)/(glazed?3.5:5));
      for(const y of [podium+.45,high-1.5,high-.15])
        beam(b,[x,y,z],[u,y,v],.56,glazed?0x3c4847:0x61514b);
      for(let j=0;j<count;j++){
        const a=x+(u-x)*j/count,c=z+(v-z)*j/count;
        beam(b,[a,podium,c],[a,high,c],.48,glazed?0xc3b498:colour);
      }
    }
  }
  return {eave:podium,shadows};
}
