// Offline. Run after a map refresh, from the repository root with the
// published map in public/data. Check the medians before committing.
import {readFileSync} from 'node:fs';
import {fromUrl} from 'geotiff';
import proj4 from 'proj4';
import {makeProjection} from './osm-process.mjs';
import {unproject} from './terrain.mjs';
import config from '../map.config.json' with {type:'json'};
import {World} from '../src/world.js';
import {unpack} from '../src/packed.js';
import {frontages,streetPlan} from '../src/prince-roofs.js';

const proj=makeProjection(config.bbox);
const to=proj4('EPSG:4326','+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs');
function loc(x,z){
  const [lat,lon]=unproject(proj,x,-z);
  return to.forward([lon,lat]);
}
const [cx,cy]=loc(-120,-116).map(n=>Math.floor(n/2)*2);
const w=212,x=cx-w,y=cy+w;
const url='https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-2m/10_3-mosaic-2m-dsm.tif';
const [band]=await (await fromUrl(url)).readRasters({bbox:[x,y-w*2,x+w*2,y],width:w,height:w,fillValue:-1});
const {buildings}=unpack(JSON.parse(readFileSync('public/data/map.json')));
const heights={},context={plazaSites:new Map()};
for(const item of buildings){
  const pre=World.prototype.prepareBuilding.call(context,item);
  const plan=pre&&streetPlan(pre);
  if(!plan)continue;
  for(const {address,start:[a,b],stop:[c,d]} of frontages(pre.outer,plan)){
    const len=Math.hypot(c-a,d-b),dx=(c-a)/len,dz=(d-b)/len;
    const cells=new Set();
    for(let i=1;i<len-1;i+=1)for(let j=3;j<=10;j++){
      const [u,v]=loc(a+i*dx+j*dz,b+i*dz-j*dx);
      cells.add(Math.floor((y-v)/2)*w+Math.floor((u-x)/2));
    }
    const values=[...cells].map(n=>band[n]).filter(z=>z>pre.base+3&&z<pre.top+4).sort((l,r)=>l-r);
    if(values.length<4)throw Error('Insufficient DSM samples at '+address);
    (heights[address]??=[]).push(Math.round(values[values.length>>1]*10)/10);
  }
}
if(Object.keys(heights).length!==16||heights[126]?.length!==3)throw Error('Check the Prince William outline keys');
console.log(JSON.stringify(heights,null,2));
