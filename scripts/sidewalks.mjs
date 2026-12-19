// Refresh with node scripts/sidewalks.mjs after generating public/data/map.json.
// Contains information licensed under the Open Government Licence – City of Saint John.
// https://www.arcgis.com/home/item.html?id=02b56e64a7eb41af9f0534620fe01be6
import { readFile, writeFile } from 'node:fs/promises';
const url = 'https://services.arcgis.com/DLk7hgTJeJILuEBg/arcgis/rest/services/Sidewalks/FeatureServer/1/query';
const {origin:o} = JSON.parse(await readFile('public/data/map.json'));
const cache = process.argv[2];
const rows = [], seen = new Set();
for (let offset = 0; ; offset += 1000) {
  const query = '?where=1%3D1&outFields=*&outSR=4326&f=geojson&orderByFields=OBJECTID&resultOffset='+offset+'&resultRecordCount=1000';
  const page = cache ? JSON.parse(await readFile(cache+offset)) : await (await fetch(url+query)).json();
  for (const f of page.features) {
    const {OBJECTID:id,Material,Width,Type} = f.properties;
    if (seen.has(id)) throw Error('Duplicate sidewalk '+id);
    seen.add(id);
    const g = f.geometry;
    if (!g || !['LineString','MultiLineString'].includes(g.type)) throw Error('Invalid geometry '+id);
    for (const line of g.type==='LineString' ? [g.coordinates] : g.coordinates) {
      const p = [];
      for (const [lon,lat] of line) {
        const x=Math.round((lon-o.lon)*o.mLon*10), z=Math.round((o.lat-lat)*o.mLat*10);
        if (p.at(-2)!==x || p.at(-1)!==z) p.push(x,z);
      }
      if (p.length>=4) rows.push([id,Material,Width,Type,p]);
    }
  }
  if (page.features.length<1000 && !page.properties?.exceededTransferLimit) break;
}
if (!rows.length) throw Error('Missing sidewalks');
await writeFile('src/sidewalk-data.json', JSON.stringify({origin:o,rows}));
console.log(seen.size,rows.length);
