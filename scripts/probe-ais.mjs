// temporary probe (removed before the PR)
import { get } from './ais-snapshot.mjs';
const H = [45.15, -66.25, 45.32, -65.95];
const inside = ([lon, lat]) => lat >= H[0] && lat <= H[2] && lon >= H[1] && lon <= H[3];
const ST = 'station:ed25519:-nO9mHp9kQbgSTEwwXDxwBNnoWhGA_fRhuJVESqGjAU';
const names = ['CMA CGM HOMERE', 'MSC ZONDA III', 'MAERSK FLINDERS', 'SANTORINI EXPRESS', 'ALGOMA ACADIAN', "NOR'EASTER", 'LIVORNO EXPRESS', 'GREAT EASTERN', 'PALANCA RIO', 'IVER PROSPERITY', 'MITERA', 'NEW ENGLAND', 'ATALANTA T', 'GLASGOW EXPRESS', 'ELANDRA BAY', 'FEDERAL KIBUNE'];
const tryGet = async (p) => { try { return await get(p); } catch (e) { return { err: e.message }; } };
const short = (o) => JSON.stringify(o).slice(0, 600);
console.log('STATION', short(await tryGet(`/v1/stations/${ST}`)));
const from = '2026-12-13T00:00:00Z', to = new Date().toISOString();
for (const n of names) {
  const r = await tryGet(`/v1/vessels?q=${encodeURIComponent(n)}`);
  const fs = (r.features || []);
  console.log(`\n== ${n}: ${fs.length} hits`, r.err || '', fs.slice(0, 3).map((f) => short({ id: f.id, ...f.properties, g: f.geometry?.coordinates })).join('\n  '));
  const f = fs.find((x) => (x.properties?.name || '').replace(/\s+/g, ' ').trim().toUpperCase() === n) || fs[0];
  const m = f?.properties?.mmsi || f?.id;
  if (!m) continue;
  for (const extra of ['', `&source=${encodeURIComponent(ST)}`]) {
    // 12-h pieces like the backfill
    let tot = 0, ins = 0, first = null, last = null, pk = null;
    for (let a = Date.parse(from); a < Date.parse(to); a += 12 * 3600e3) {
      const b = Math.min(Date.parse(to), a + 12 * 3600e3);
      const tr = await tryGet(`/v1/vessels/${m}/track?from=${new Date(a).toISOString()}&to=${new Date(b).toISOString()}&interval=60&limit=1000${extra}`);
      if (tr.err) { console.log('  err', tr.err); break; }
      const ft = tr.type === 'FeatureCollection' ? tr.features?.[0] : tr;
      pk ||= ft?.properties && Object.keys(ft.properties).join(',');
      const g = ft?.geometry; const c = g?.type === 'Point' ? [g.coordinates] : g?.coordinates || [];
      const times = ft?.properties?.times || [];
      c.forEach((p, i) => { tot++; if (inside(p)) { ins++; first ||= times[i]; last = times[i]; } });
    }
    console.log(`  track${extra ? ' +source' : ''}: ${tot} pts, ${ins} in harbour, ${first} .. ${last}; props ${pk}`);
  }
}
