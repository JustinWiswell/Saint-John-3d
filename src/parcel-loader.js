import {fetchOnce,prefetch,hasPublishedData,fromPhone} from './prefetch.js';
import {unpack} from './packed.js';
import {joinParcels} from './parcel-split.js';
const parts=url=>['parcels-geometry.json','parcels-records.json'].map(name=>url.replace(/parcels\.json$/,name));
async function available(url){return hasPublishedData(parts(url));}
export async function prefetchParcels(url){
 if(await available(url)){for(const part of parts(url))prefetch(part);}
 else prefetch(url);
}
export async function loadParcels(url){
 if(await available(url)){
  try{
   const responses=await Promise.all(parts(url).map(p=>fetchOnce(p)));
   if(responses.some(r=>!r.ok))throw Error('parcel part unavailable');
   const [g,r]=await Promise.all(responses.map(r=>r.json()));
   return {data:joinParcels(unpack(g),r),mode:'split',geometrySource:fromPhone(responses[0])?'phone cache':'network path',recordsSource:fromPhone(responses[1])?'phone cache':'network path'};
  }catch(err){console.warn('Split property data unavailable; using combined file',err);}
 }
 const res=await fetchOnce(url);
 if(!res.ok)throw Error(`Property data not found (${res.status})`);
 return {data:unpack(await res.json()),mode:'combined',source:fromPhone(res)?'phone cache':'network path'};
}
