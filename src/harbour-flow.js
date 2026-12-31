// Surface corridor traced in map metres (+x east, +z south), from the bay
// to the river above the two bridges. Radius and speed are visual estimates.
// Last two values are influence radius in metres and relative strength.
const channel = [
  [-910,3200,900,0],[-690,2200,790,.42],[-515,1300,610,.55],
  [-480,720,420,.58],[-580,410,340,.6],[-830,200,340,.6],
  [-1110,100,260,.64],[-1280,200,210,.69],[-1330,490,235,.7],
  [-1375,732,225,.69],[-1540,992,180,.71],[-1760,1190,185,.7],
  [-1950,1350,175,.72],[-2035,1340,150,.76],[-2080,1230,122,.9],
  [-2100,1165,100,1],[-2100,1010,105,.92],[-2210,885,120,.75],
  [-2380,737,125,.6],[-2540,625,155,0]
];
export const bounds = [-2800,-400,3600,4800];
const samples=[];
for(let i=1;i<channel.length;i++){
  const [x,z,r,s]=channel[i-1], [u,v,a,b]=channel[i];
  const length=Math.hypot(u-x,v-z),count=Math.ceil(length/32);
  for(let j=0;j<count;j++){
    const f=(j+.5)/count;
    samples.push([x+(u-x)*f,z+(v-z)*f,r+(a-r)*f,s+(b-s)*f,(u-x)/length,(v-z)/length]);
  }
}

// Smoothing nearby tangents avoids seams at the bends. A separate gorge
// mask prevents the non-tidal material from moving unrelated lakes.
export function flowAt(x,z,nearby=samples){
  let vx=0,vz=0,weight=0,mask=0;
  for(const [u,v,r,s,dx,dz] of nearby){
    const d=((x-u)**2+(z-v)**2)/(r*r);
    if(d>=1)continue;
    const w=(1-d)**3;
    vx+=dx*s*w; vz+=dz*s*w; weight+=w;
    mask=Math.max(mask,Math.min(1,2*(1-d),s*5));
  }
  const scale=mask/(weight||1);
  return [vx*scale,vz*scale,mask,x< -1810 && z>490 ? mask : 0];
}

// One 108 KiB RGBA lookup shared by both surfaces, generated once.
export function flowPixels(width,height){
  const [left,top,w,h]=bounds, bytes=new Uint8Array(width*height*4);
  // Cull by row before evaluating the small discs at each pixel.
  for(let j=0;j<height;j++){
    const z=top+h*(j+.5)/height;
    const row=samples.filter(([,v,r])=>Math.abs(z-v)<r);
    for(let i=0;i<width;i++){
      const [x,v,m,g]=flowAt(left+w*(i+.5)/width,z,row);
      bytes.set([128+Math.round(127*x),128+Math.round(127*v),Math.round(m*255),Math.round(g*255)],4*(j*width+i));
    }
  }
  return bytes;
}
