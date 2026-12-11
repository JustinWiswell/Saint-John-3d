// Temporary probe: which ships does Open Waters hear in the harbour right now?
const B = 'https://ais.openwaters.io';
const H = { 'User-Agent': 'saint-john-3d-map (personal, non-commercial probe)' };
const get = async (p) => { const r = await fetch(B + p, { headers: H }); console.log('##', p, r.status); return r.json(); };
const row = (f) => { const p = f.properties; return [p.mmsi, p.name, p.type, p.length, p.source?.slice(0, 20), p.seen, p.sog, JSON.stringify(f.geometry?.coordinates)].join(' | '); };
for (const age of ['2h', '24h']) {
  const l = await get(`/v1/vessels?bbox=45.15,-66.25,45.32,-65.95&max_age=${age}`);
  for (const f of l.features || []) console.log(row(f));
}
for (const q of ['HOMERE', 'ZONDA', 'LIVORNO', 'ATALANTA', 'ALGOMA EAST', 'POLSTEAM', 'PALANCA']) {
  const l = await get(`/v1/vessels?q=${encodeURIComponent(q)}`);
  for (const f of (l.features || []).slice(0, 3)) console.log('  ', q, '->', row(f));
}
const st = await get('/v1/stations/station:ed25519:-nO9mHp9kQbgSTEwwXDxwBNnoWhGA_fRhuJVESqGjAU');
console.log(JSON.stringify({ ...st.station, hours: undefined }));
