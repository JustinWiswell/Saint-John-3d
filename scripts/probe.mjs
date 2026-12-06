// TEMPORARY probe (removed before merge): runs the traffic Overpass query and prints the raw result to the log.
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
const cfg = JSON.parse(await readFile('map.config.json', 'utf8'));
const { south, west, north, east } = cfg.bbox;
const q = (await readFile('scripts/traffic-query.overpassql', 'utf8')).replaceAll('{{bbox}}', `${south},${west},${north},${east}`);
for (const url of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter']) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'saint-john-3d-build/0.1' }, body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error(r.status);
    const b = gzipSync(Buffer.from(await r.text())).toString('base64');
    for (let i = 0; i < b.length; i += 20000) console.log('#RAW#' + b.slice(i, i + 20000));
    break;
  } catch (e) { console.log('failed', url, e.message); }
}
