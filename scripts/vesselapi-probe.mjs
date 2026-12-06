// One-off coverage check: which ships does VesselAPI's free tier hear in Saint John harbour,
// compared with Open Waters? Run by .github/workflows/vesselapi-probe.yml with the key in the
// VESSELAPI_KEY secret. The key is only ever sent in the Authorization header, never printed.
// Uses 1-2 of the free tier's 150 calls a month.

const HARBOUR = { latBottom: 45.17, latTop: 45.32, lonLeft: -66.2, lonRight: -65.95 };
const key = process.env.VESSELAPI_KEY;
if (!key) { console.log('No VESSELAPI_KEY secret available to this run.'); process.exit(0); }

const to = new Date();
const from = new Date(to - 4 * 3600e3);
const rows = [];
let next = null;
for (let page = 0; page < 2; page++) {
  const q = new URLSearchParams({
    'filter.latBottom': HARBOUR.latBottom, 'filter.latTop': HARBOUR.latTop,
    'filter.lonLeft': HARBOUR.lonLeft, 'filter.lonRight': HARBOUR.lonRight,
    'time.from': from.toISOString(), 'time.to': to.toISOString(), 'pagination.limit': 50,
  });
  if (next) q.set('pagination.nextToken', next);
  const res = await fetch(`https://api.vesselapi.com/v1/location/vessels/bounding-box?${q}`, {
    headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000),
  });
  console.log(`VesselAPI page ${page + 1}: HTTP ${res.status}`);
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { console.log(text.slice(0, 300)); break; }
  if (!res.ok) { console.log(JSON.stringify(body).slice(0, 300)); break; }
  if (page === 0) console.log('Response keys:', Object.keys(body).join(', '));
  const list = body.vessels || body.data || body.results || Object.values(body).find(Array.isArray) || [];
  if (page === 0 && list[0]) console.log('First row fields:', Object.keys(list[0]).join(', '));
  rows.push(...list);
  next = body.nextToken || body.next_token || body.pagination?.nextToken;
  if (!next) break;
}
const pick = (o, ...k) => { for (const x of k) if (o[x] != null) return o[x]; return ''; };
console.log(`\nVesselAPI heard ${rows.length} vessel reports in the harbour in the last 4 hours:`);
for (const r of rows) {
  console.log(`  ${pick(r, 'vessel_name', 'name')} | type ${pick(r, 'vessel_type', 'type', 'ship_type')} | ${pick(r, 'latitude', 'lat')}, ${pick(r, 'longitude', 'lon')} | ${pick(r, 'sog')} kn | ${pick(r, 'nav_status')} | ${pick(r, 'timestamp', 'last_position_update', 'time')}`);
}

// Open Waters, same box, for comparison (free, no key)
try {
  const ow = await (await fetch(`https://ais.openwaters.io/v1/vessels?bbox=${HARBOUR.latBottom},${HARBOUR.lonLeft},${HARBOUR.latTop},${HARBOUR.lonRight}`)).json();
  console.log(`\nOpen Waters heard ${ow.features?.length || 0} vessels in the same box:`);
  for (const f of ow.features || []) console.log(`  ${f.properties.name} | ${f.properties.seen} | ${f.properties.source}`);
} catch (e) { console.log('Open Waters check failed:', e.message); }
