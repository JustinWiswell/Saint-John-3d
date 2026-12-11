// Temporary probe (not shipped): what does the Uptown Saint John station give us via Open Waters?
const B = 'https://ais.openwaters.io';
const ST = 'station:ed25519:-nO9mHp9kQbgSTEwwXDxwBNnoWhGA_fRhuJVESqGjAU';
const H = { 'User-Agent': 'saint-john-3d-map (personal, non-commercial probe)', Origin: 'https://example.github.io' };
async function get(p) {
  try {
    const r = await fetch(B + p, { headers: H, signal: AbortSignal.timeout(30000) });
    const t = await r.text();
    console.log(`\n### ${p} -> ${r.status} acao=${r.headers.get('access-control-allow-origin') || '-'} (${t.length} b)`);
    try { return JSON.parse(t); } catch { console.log(t.slice(0, 500)); return null; }
  } catch (e) { console.log(`\n### ${p} -> ERR ${e.message}`); return null; }
}
const show = (x, n = 3000) => console.log(JSON.stringify(x, null, 1)?.slice(0, n));
show(await get('/v1/stations/' + encodeURIComponent(ST)));
show(await get('/v1/stations/' + ST));
const all = await get('/v1/stations');
const list = Array.isArray(all) ? all : all?.stations || all?.features || [];
console.log('stations', list.length);
show(list.filter((s) => JSON.stringify(s).includes('nO9mHp9k') || /saint john|new brunswick|fundy/i.test(JSON.stringify(s))), 4000);
show(await get('/v1/coverage/tiles.json?station=' + encodeURIComponent(ST)), 1500);
const harb = await get('/v1/vessels?bbox=45.15,-66.2,45.35,-65.85&max_age=30d');
const fs = harb?.features || [];
console.log('harbour vessels', fs.length, harb?.truncated);
for (const f of fs) { const p = f.properties; console.log([p.mmsi, p.name, p.type, p.kind, p.class, p.source, p.seen, p.sog, p.destination, p.length, p.beam, p.heading, JSON.stringify(f.geometry?.coordinates)].join(' | ')); }
if (fs[0]) show(fs[0], 2500);
show(Object.fromEntries(Object.entries(harb || {}).filter(([k]) => k !== 'features')), 1500);
const ids = [...new Set([...fs.filter((f) => String(f.properties.source || '').startsWith('station')).slice(0, 5).map((f) => f.properties.mmsi), 256170000, 316003143])];
const to = new Date().toISOString();
for (const m of ids) {
  const tr = await get(`/v1/vessels/${m}/track?from=${new Date(Date.now() - 60 * 864e5).toISOString()}&to=${to}&interval=5m&limit=1000`);
  show(tr, 1500);
  const c = tr?.geometry?.coordinates || tr?.features?.[0]?.geometry?.coordinates || [];
  console.log('track', m, 'points', c.length);
}
show(await get('/v1/vessels/316003143'), 2000);
show(await get('/v1/stats'), 1500);
