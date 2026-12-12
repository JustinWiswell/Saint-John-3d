// TEMPORARY probe (removed before PR): what is the City of Saint John's boundary?
const S = 'https://gnb.socrata.com/resource/r46k-5j2j.json';
const get = async (u, o = {}) => { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(300000), headers: { 'User-Agent': 'saint-john-3d-build/0.1' } }); const t = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + t.slice(0, 300)); return t; };
const sq = (p) => S + '?' + new URLSearchParams(p);
async function step(name, f) { try { console.log('== ' + name); await f(); } catch (e) { console.log('ERR', e.message); } }
await step('ta codes', async () => console.log(await get(sq({ $select: 'ta_code,ta_desc,count(pan)', $group: 'ta_code,ta_desc', $where: "upper(ta_desc) like '%JOHN%' or upper(ta_desc) like '%LORNE%' or upper(ta_desc) like '%MUSQUASH%' or upper(ta_desc) like '%SIMONDS%'", $limit: '100' }))));
await step('extent 450', async () => console.log(await get(sq({ $select: 'extent(the_geom),count(pan)', $where: "ta_code='450'" }))));
await step('lorneville', async () => console.log(await get(sq({ $select: 'ta_code,ta_desc,count(pan)', $group: 'ta_code,ta_desc', $where: "upper(location) like '%LORNEVILLE%' or upper(location) like '%SPRUCE LAKE%' or upper(location) like '%MISPEC%' or upper(location) like '%RED HEAD%'", $limit: '50' }))));
await step('osm boundary', async () => {
  const q = '[out:json][timeout:200];relation["boundary"="administrative"]["name"~"^(City of )?Saint John$"](44.9,-66.6,45.6,-65.6);out geom;';
  for (const ep of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter']) {
    try {
      const j = JSON.parse(await get(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q) }));
      for (const rel of j.elements) {
        console.log('REL', rel.id, JSON.stringify(rel.tags), 'bounds', JSON.stringify(rel.bounds), 'members', rel.members.length);
        const ways = rel.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.geometry.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)]));
        console.log('WAYS_' + rel.id + ' ' + JSON.stringify(ways));
      }
      return;
    } catch (e) { console.log('ep fail', ep, e.message); }
  }
});
await step('geonb services', async () => {
  const j = JSON.parse(await get('https://geonb.snb.ca/arcgis/rest/services?f=json'));
  console.log(JSON.stringify(j.services?.map((s) => s.name)), JSON.stringify(j.folders));
});
for (const [n, b] of [['now', '-66.135,45.225,-65.985,45.315'], ['big', '-66.35,45.12,-65.80,45.42']]) {
  await step('geonb building count ' + n, async () => console.log(await get('https://geonb.snb.ca/arcgis/rest/services/GeoNB_SNB_Buildings/MapServer/0/query?' + new URLSearchParams({ where: '1=1', geometry: b, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', returnCountOnly: 'true', f: 'json' }))));
}
