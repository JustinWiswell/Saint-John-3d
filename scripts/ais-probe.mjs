// Temporary probe (not shipped): dump the harbour vessels + 24 h tracks as a test fixture.
import { gzipSync } from 'node:zlib';
const B = 'https://ais.openwaters.io';
const H = { 'User-Agent': 'saint-john-3d-map (personal, non-commercial probe)' };
const get = async (p) => { const r = await fetch(B + p, { headers: H }); console.log(p, r.status); return r.json(); };
const bbox = '45.15,-66.25,45.32,-65.95';
const list = await get(`/v1/vessels?bbox=${bbox}&max_age=24h`);
const out = { list, tracks: {} };
const to = new Date().toISOString(); const from = new Date(Date.now() - 864e5).toISOString();
for (const f of list.features || []) {
  const p = f.properties; console.log(p.mmsi, p.name, p.type, p.length, p.beam, p.source, p.seen, p.sog, p.heading, p.nav_status);
  out.tracks[p.mmsi] = await get(`/v1/vessels/${p.mmsi}/track?from=${from}&to=${to}&interval=0&limit=1000`);
  console.log('  points', out.tracks[p.mmsi]?.properties?.points, out.tracks[p.mmsi]?.properties?.simplified);
}
console.log('FIXTURE ' + gzipSync(JSON.stringify(out)).toString('base64'));
