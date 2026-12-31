import {signs} from '../src/heritage-trim.js';
// Offline extraction for near-frontal photographs of red masonry.
// Coordinates are normalized so each band can have its own rectified width.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {panes} from '../src/heritage-glass.js';
import jpeg from 'jpeg-js';

export function analyse({data,width,height},{crop,rows}){
  const [tl,tr,bl,br]=crop;
  if(!crop.every(x=>x>=0&&x<=1)||tr<=tl||br<=bl)throw Error('Invalid facade crop');
  const sample=(x,y)=>{
    const a=tl+(bl-tl)*y,b=tr+(br-tr)*y;
    const i=4*(Math.floor(y*height)*width+Math.floor((a+x*(b-a))*width));
    return [data[i],data[i+1],data[i+2]];
  };
  const brick=[];
  const bands=rows.map(([lo,hi,count,head])=>{
    if(!(0<=lo&&lo<hi&&hi<=1&&Number.isInteger(count)&&count>0))throw Error('Invalid window band');
    // Project low-chroma openings onto the horizontal axis. Average over
    // a strip so narrow mullions and reflections do not split a window.
    const score=Array.from({length:200},(_,i)=>{
      let votes=0;
      for(let k=0;k<18;k++){
        const [r,g,b]=sample((i+.5)/200,lo+(hi-lo)*(k+.5)/18);
        if(r-Math.max(g,b)<26)votes++;
        else if(r>85&&r<216)brick.push([r,g,b]);
      }
      return votes/18;
    });
    const runs=[];
    let start=-1;
    for(let i=0;i<=200;i++){
      const open=i<200&&score.slice(Math.max(0,i-2),i+3).reduce((s,a)=>s+a,0)>2.5;
      if(open&&start<0)start=i;
      if(!open&&start>=0){
        if(i-start>=8)runs.push([start,i]);
        start=-1;
      }
    }
    return {head,count,runs};
  });
  if(!brick.length)throw Error('No brick sample');
  const colour=[0,1,2].map(k=>brick.map(p=>p[k]).sort((a,b)=>a-b)[Math.floor(brick.length/2)].toString(16).padStart(2,'0')).join('');
  return {colour,bands};
}

// Reject uncertain measurements unless a reviewer designated a comparable
// unobscured storey. Keep review flags in the output for the next survey.
export function compileFacade(image,item){
  const {colour,bands}=analyse(image,item);
  const {address,shop,paint,trim,awning,parapet,sign,displays}=item;
  const review=[];
  const rows=bands.map(({head,count,runs},i)=>{
    const from=item.borrow?.[i];
    if(from!==undefined){
      runs=bands[from].runs;
      review.push({row:i,borrowedFrom:from});
    }
    if(runs.length!==count || runs.some(([l,r])=>l<3||r>197||r-l>240/count))
      throw Error(item.id+' floor '+(i+2)+' needs review '+JSON.stringify(runs));
    return [head,runs.flat()];
  });
  if(sign!==undefined&&!signs.has(sign))throw Error("Unknown sign "+sign);
  if(displays!==undefined&&(!Array.isArray(displays)||!displays.length||
     displays.some(name=>!Object.hasOwn(panes,name)||panes[name]<panes.gallery)))
    throw Error('Invalid storefront display for '+address);
  return {address,colour,shop,paint,trim,awning,parapet,sign,displays,rows,review};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, ,manifest,dir]=process.argv;
  const profiles={};
  for(const item of JSON.parse(readFileSync(manifest))){
    if(profiles[item.id])throw Error('Duplicate reference '+item.id);
    const img=jpeg.decode(readFileSync(join(dir,item.id+'-0.jpg')),{useTArray:true});
    profiles[item.id]=compileFacade(img,item);
  }
  console.log('{\n'+Object.entries(profiles).map(([id,p])=>'  "'+id+'": '+JSON.stringify(p)).join(',\n')+'\n}');
}
