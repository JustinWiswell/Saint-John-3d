// Split only published parcel payloads. Keep each row and its order, including repeated PANs.
export function splitParcels(data){
 const geometry={v:1,parcels:[],units:[]};
 const records={v:1,meta:Object.fromEntries(Object.entries(data).filter(([k])=>!['parcels','units'].includes(k))),parcels:[],units:[]};
 for(const section of ['parcels','units']){
  const field=section==='parcels'?'p':'c';
  for(const row of data[section]){
   if(!Array.isArray(row[field])||!Object.hasOwn(row,'n'))throw Error('invalid parcel geometry');
   geometry[section].push({[field]:row[field].slice(),n:row.n});
   records[section].push(Object.fromEntries(Object.entries(row).filter(([k])=>k!==field&&k!=='n')));
  }
 }
 return {geometry,records};
}
export function joinParcels(geometry,records){
 if(geometry?.v!==1||records?.v!==1||typeof geometry.layout!=='string'||geometry.layout!==records.layout)throw Error('parcel layout mismatch');
 const data={...records.meta};
 for(const section of ['parcels','units']){
  const g=geometry[section],r=records[section];
  if(!Array.isArray(g)||!Array.isArray(r)||g.length!==r.length)throw Error('parcel count mismatch');
  const field=section==='parcels'?'p':'c';
  data[section]=g.map((row,i)=>{
   if(!Array.isArray(row[field])||!Object.hasOwn(row,'n')||!r[i]||typeof r[i]!=='object'||Array.isArray(r[i])||Object.hasOwn(r[i],field)||Object.hasOwn(r[i],'n'))throw Error('invalid parcel record');
   return {...row,...r[i]};
  });
 }
 return data;
}
