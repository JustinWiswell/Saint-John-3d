// Versioned, lossless columnar record encoding and signed integer varints.
const MAGIC='sj-packed-v2';
function bytesTo64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.slice(i,i+8192));return btoa(s);}
function toBytes(s){const b=atob(s);return Uint8Array.from(b,c=>c.charCodeAt(0));}
export function encodeIntegers(values){
 const bytes=[];
 for(const v of values){
  if(!Number.isSafeInteger(v)||Math.abs(v)>2147483647)throw Error('integer out of range');
  let n=v<0?-v*2-1:v*2;
  while(n>=128){bytes.push((n%128)+128);n=Math.floor(n/128);}
  bytes.push(n);
 }
 return bytesTo64(bytes);
}
export function decodeIntegers(s){
 const out=[];let n=0,f=1;
 for(const b of toBytes(s)){
  n+=(b&127)*f;
  if(n>4294967294)throw Error('varint overflow');
  if(b&128){f*=128;if(f>268435456)throw Error('varint too long');}
  else{out.push(n%2?-(n+1)/2:n/2);n=0;f=1;}
 }
 if(f!==1)throw Error('truncated varint');
 return out;
}
// Columns preserve original record order, key order within each record, null vs missing,
// and all non-coordinate values. Group only consecutive identical key layouts.
export function encodeRecords(records,mode='columns'){
 const groups=[];
 for(const row of records){
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error('expected object record');
  const keys=Object.keys(row),sig=JSON.stringify(keys);
  let g=groups.at(-1);
  if(!g||g.sig!==sig){g={sig,keys,rows:[]};groups.push(g);}
  g.rows.push(keys.map(k=>row[k]));
 }
 return {format:MAGIC,mode,groups:groups.map(({keys,rows})=>{
  if(mode==='rows')return [keys,rows];
  const columns=keys.map((key,i)=>{
   const values=rows.map(r=>r[i]);
   if(mode==='varint'&&key==='p'&&values.every(a=>Array.isArray(a)&&a.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=2147483647))){
    const flat=[],lengths=[];for(const a of values){lengths.push(a.length);for(const v of a)flat.push(v);}
    return {v:encodeIntegers(flat),n:encodeIntegers(lengths)};
   }
   return values;
  });
  return [keys,columns,rows.length];
 })};
}
export function decodeRecords(block){
 if(block?.format!==MAGIC||!['rows','columns','varint'].includes(block.mode))throw Error('unknown packed records');
 const result=[];
 for(const [keys,values,count] of block.groups){
  if(block.mode==='rows'){for(const row of values)result.push(Object.fromEntries(keys.map((k,i)=>[k,row[i]])));continue;}
  const cols=values.map(c=>{
   if(Array.isArray(c))return c;
   const flat=decodeIntegers(c.v),lens=decodeIntegers(c.n),out=[];let offset=0;
   for(const len of lens){if(len<0||offset+len>flat.length)throw Error('invalid coordinate length');out.push(flat.slice(offset,offset+len));offset+=len;}
   if(offset!==flat.length)throw Error('unused coordinates');return out;
  });
  if(!Number.isSafeInteger(count)||count<0||cols.some(c=>c.length!==count))throw Error('invalid column length');
  for(let i=0;i<count;i++)result.push(Object.fromEntries(keys.map((k,j)=>[k,cols[j][i]])));
 }
 return result;
}
export function encodeDataset(data,sections,mode){
 const out={...data};
 for(const key of sections)if(Array.isArray(data[key])&&data[key].length&&data[key].every(r=>r&&typeof r==='object'&&!Array.isArray(r)))out[key]=encodeRecords(data[key],mode);
 return out;
}
export function decodeDataset(data){
 for(const [key,value] of Object.entries(data||{}))if(value?.format===MAGIC)data[key]=decodeRecords(value);
 return data;
}
