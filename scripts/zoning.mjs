// Official municipal zoning polygons; GeoNB assessment parcels are a separate dataset.
import polygonClipping from 'polygon-clipping';
import { makeProjection, signedArea } from './osm-process.mjs';
export const ZONING_SOURCE = 'https://services.arcgis.com/DLk7hgTJeJILuEBg/arcgis/rest/services/Zoning/FeatureServer/0';
export const ZONING_CATALOGUE = 'https://catalogue-saintjohn.opendata.arcgis.com/datasets/SaintJohn::zoning';
const CELL = 5000; // decimetres; spatial index for polygon intersections
const PAGE = 250;
async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'ArcGIS error');
  return data;
}
export async function downloadZoning() {
  const metadata = await json(`${ZONING_SOURCE}?f=json`);
  const ids = await json(`${ZONING_SOURCE}/query?where=1%3D1&returnIdsOnly=true&f=json`);
  const objectIds = [...new Set(ids.objectIds || [])].sort((a,b)=>a-b);
  if (!objectIds.length) throw new Error('No zoning polygons returned');
  const features = [];
  for (let i=0; i<objectIds.length; i+=PAGE) {
    const batch = objectIds.slice(i,i+PAGE);
    const params = new URLSearchParams({where:'1=1',outFields:'OBJECTID,ZoningCode,Description,ZoningGroup',outSR:'4326',returnGeometry:'true',resultRecordCount:String(PAGE),resultOffset:String(i),orderByFields:'OBJECTID',f:'geojson'});
    const data = await json(`${ZONING_SOURCE}/query?${params}`);
    if (data.features?.length !== batch.length || data.features.some((f,j)=>Number(f.properties?.OBJECTID)!==batch[j])) throw new Error('Incomplete or changed zoning page');
    features.push(...data.features);
  }
  return { retrieved:new Date().toISOString(), updated:metadata.editingInfo?.dataLastEditDate ? new Date(metadata.editingInfo.dataLastEditDate).toISOString() : null, features };
}
const close = r => r.length && (r[0][0]!==r.at(-1)[0] || r[0][1]!==r.at(-1)[1]) ? [...r,r[0]] : r;
const area = p => Math.max(0, Math.abs(signedArea(p[0]))-p.slice(1).reduce((s,r)=>s+Math.abs(signedArea(r)),0));
const flatRing = f => { const r=[]; for(let i=0;i<f.length;i+=2)r.push([f[i],f[i+1]]); return close(r); };
function bounds(r) { let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity; for(const [x,y] of r){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y);} return [a,b,c,d]; }
function cells(bb,fn) { for(let x=Math.floor(bb[0]/CELL);x<=Math.floor(bb[2]/CELL);x++) for(let y=Math.floor(bb[1]/CELL);y<=Math.floor(bb[3]/CELL);y++) fn(`${x},${y}`); }
const overlaps = (a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
/** Preserve holes and multipolygons. Geometry is stored as local integer decimetres. */
export function zoningToMap(raw, config) {
  const project=makeProjection(config.bbox).project, zones=[], codes={};
  for (const feature of raw.features) {
    const p=feature.properties||{}, code=String(p.ZoningCode||'').trim();
    if (!code) continue;
    const geometry=feature.geometry;
    const polygons=geometry?.type==='Polygon'?[geometry.coordinates]:geometry?.type==='MultiPolygon'?geometry.coordinates:[];
    for(const polygon of polygons){
      const rings=polygon.map(r=>close(r.map(([lon,lat])=>project(lat,lon).map(x=>Math.round(x*10))))).filter(r=>r.length>=4&&Math.abs(signedArea(r))>0);
      if(!rings.length)continue;
      zones.push({code,rings:rings.map(r=>r.slice(0,-1).flat())});
      codes[code]={description:String(p.Description||'').trim(),group:String(p.ZoningGroup||'Other').trim()};
    }
  }
  if (!zones.length) throw new Error('No usable zoning polygons');
  return {v:1,source:ZONING_CATALOGUE,retrieved:raw.retrieved,updated:raw.updated,codes,zones};
}
function pointInRing(x,y,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;}return inside;}
function edgesFor(poly){const grid=new Map();for(const ring of poly)for(let i=1;i<ring.length;i++){const box=bounds([ring[i-1],ring[i]]);cells(box,k=>{if(!grid.has(k))grid.set(k,[]);grid.get(k).push(box);});}return grid;}
function boundaryNear(item,bb){let found=false;cells(bb,k=>{if(!found)for(const edge of item.edges.get(k)||[])if(overlaps(edge,bb)){found=true;break;}});return found;}
/** Area overlap, not parcel-centre guess. Ignore tiny boundary artifacts under 0.5 m² or 0.5% of area, but mark them for verification. */
export function assignZoning(parcelsMap, zoning) {
  const grid=new Map();
  for(const zone of zoning.zones){const poly=zone.rings.map(flatRing),bb=bounds(poly[0]);const item={code:zone.code,poly,bb,edges:edgesFor(poly)}; cells(bb,k=>{if(!grid.has(k))grid.set(k,[]);grid.get(k).push(item);});}
  let matched=0,multiple=0,partial=0,errors=0;
  for(const p of parcelsMap.parcels){
    const poly=[flatRing(p.p)],bb=bounds(poly[0]),total=area(poly); if(!total)continue;
    const candidates=new Set(); cells(bb,k=>{for(const item of grid.get(k)||[]) if(overlaps(bb,item.bb))candidates.add(item);});
    const totals=new Map(); let failed=false;
    for(const item of candidates){try { const a=boundaryNear(item,bb)?polygonClipping.intersection(poly,item.poly).reduce((s,r)=>s+area(r),0):(pointInRing(...poly[0][0],item.poly[0])&&!item.poly.slice(1).some(r=>pointInRing(...poly[0][0],r))?total:0);if(a>0)totals.set(item.code,(totals.get(item.code)||0)+a); }catch{failed=true;}}
    if(failed){p.zw='error';errors++;continue;}
    const keep=[...totals].filter(([,a])=>a>=Math.max(50,total*0.005)).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    if(keep.length){p.zc=keep.map(([c])=>c);matched++;if(keep.length>1)multiple++;const covered=keep.reduce((s,[,a])=>s+a,0);if(covered/total<0.98||covered/total>1.02){p.zw='partial';partial++;}else if(keep.length<totals.size){p.zw='edge';}}
  }
  parcelsMap.zoning={source:zoning.source,retrieved:zoning.retrieved,updated:zoning.updated,codes:zoning.codes};
  return {matched,multiple,partial,errors};
}
