// TEMPORARY probe (removed before merge): prints GeoNB imagery services and raw OSM rail/port data to the log.
import { gzipSync } from 'node:zlib';
const out = (label, obj) => {
  const b = gzipSync(Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj))).toString('base64');
  console.log(`=====${label} ${b.length}`);
  for (let i = 0; i < b.length; i += 20000) console.log(`#${label}#` + b.slice(i, i + 20000));
};
async function j(url, opt) { const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
try {
  const root = await j('https://geonb.snb.ca/arcgis/rest/services?f=json');
  const names = [...(root.services || []).map((s) => `${s.name} ${s.type}`)];
  for (const f of root.folders || []) {
    try { const d = await j(`https://geonb.snb.ca/arcgis/rest/services/${f}?f=json`); names.push(...(d.services || []).map((s) => `${s.name} ${s.type}`)); } catch (e) { names.push(`folder ${f} ERR ${e.message}`); }
  }
  console.log('GEONB SERVICES:\n' + names.join('\n'));
} catch (e) { console.log('geonb list failed', e.message); }
const q = `[out:json][timeout:180];
(way["railway"~"rail|siding|spur|yard"](45.225,-66.135,45.315,-65.985););
out tags geom;
(nwr["landuse"~"industrial|railway|port"](45.24,-66.10,45.30,-66.00);nwr["industrial"](45.24,-66.10,45.30,-66.00);nwr["name"~"Yard|Terminal|Rodney|Island|Dever|Lower Cove|Container|DP World",i](45.225,-66.135,45.315,-65.985););
out tags geom;`;
for (const url of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
  try {
    const r = await j(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'saint-john-3d-build/0.1' }, body: new URLSearchParams({ data: q }) });
    out('OSM', r);
    break;
  } catch (e) { console.log('overpass failed', url, e.message); }
}
