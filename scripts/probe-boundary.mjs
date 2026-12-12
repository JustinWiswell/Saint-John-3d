// TEMPORARY probe (removed before PR)
const q = '[out:json][timeout:200];node["place"~"^(village|hamlet|suburb|neighbourhood|locality|town|quarter|isolated_dwelling)$"](45.117,-66.25,45.382,-65.832);out;';
for (const ep of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter']) {
  try {
    const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(200000), headers: { 'User-Agent': 'saint-john-3d-build/0.1' } });
    const j = await r.json();
    for (const e of j.elements) console.log('PLACE', e.tags.place, '|', e.tags.name, '|', e.lat.toFixed(4), e.lon.toFixed(4));
    break;
  } catch (e) { console.log('fail', ep, e.message); }
}
