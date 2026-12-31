// Garbage and compost pickup zones: the City of Saint John's own "Sanitation Collection Routes"
// (ArcGIS open data hub, Open Government Licence - City of Saint John), turned into a small
// waste.json for the property card (src/waste.js). Downloaded at build time, like the bus feed,
// so the app itself never reaches another site.
export const WASTE_URL = 'https://services.arcgis.com/DLk7hgTJeJILuEBg/arcgis/rest/services/Sanitation_Collection_Routes/FeatureServer/0/query';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export async function downloadWaste(url = WASTE_URL) {
  const res = await fetch(`${url}?where=1%3D1&outFields=*&outSR=4326&orderByFields=OBJECTID&f=geojson`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const page = await res.json();
  if (!page.features?.length) throw new Error(page.error?.message || 'no pickup zones');
  if (page.properties?.exceededTransferLimit || page.exceededTransferLimit) throw new Error('more pickup zones than one request returns');
  return page;
}

/** A flat ring without the corners that sit within tol of the line past them (Douglas-Peucker). */
export function thin(ring, tol = 10) {
  const n = ring.length / 2;
  const keep = new Uint8Array(n);
  // a closed ring: split at the corner farthest from the first, so both halves have real ends
  let far = 0; let best = -1;
  for (let i = 1; i < n; i++) { const d = Math.hypot(ring[i * 2] - ring[0], ring[i * 2 + 1] - ring[1]); if (d > best) { best = d; far = i; } }
  keep[0] = keep[far] = keep[n - 1] = 1;
  const todo = [[0, far], [far, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const ax = ring[a * 2]; const ay = ring[a * 2 + 1];
    const dx = ring[b * 2] - ax; const dy = ring[b * 2 + 1] - ay;
    const l2 = dx * dx + dy * dy || 1;
    let at = -1; let most = tol;
    for (let i = a + 1; i < b; i++) {
      const ex = ring[i * 2] - ax; const ey = ring[i * 2 + 1] - ay;
      const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / l2));
      const d = Math.hypot(ex - t * dx, ey - t * dy);
      if (d > most) { most = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[i * 2], ring[i * 2 + 1]);
  return out;
}

/**
 * GeoJSON zones -> { routes: [{ n: name, d: weekday 1-5, w: 0 weekly | 1 | 2 (which week), night, bags, p: [[ring, hole...]...] }] },
 * rings flat [x, y...] in decimetres east/north of the map's 0,0 (like parcels.json). bags: garbage in bags only, no garbage and compost carts there. Areas the
 * city lists as "No Service" are left out; an unreadable schedule is an error, never a guess.
 */
export function wasteZones(geo, project, recycling = null) {
  const routes = new Map();
  for (const f of geo.features) {
    const a = f.properties;
    if (!f.geometry || /no service/i.test(a.Pickup_Day || a.Schedule_Name || '')) continue;
    const d = DAYS.indexOf(a.Pickup_Day);
    const m = /^(?:(weekly)|biweekly week ([12]))$/i.exec((a.Week_Cycle || '').trim());
    if (d < 1 || !m) throw new Error(`pickup zone ${a.Route_Name}: can't read "${a.Pickup_Day}" / "${a.Week_Cycle}"`);
    const w = m[1] ? 0 : Number(m[2]);
    const night = /night/i.test(a.Collectio_Time || '');
    const bags = /^no$/i.test(a.Carts || '');
    const key = [a.Route_Name, d, w, night, bags].join('|');
    if (!routes.has(key)) routes.set(key, { n: a.Route_Name, d, w, ...(night ? { night: true } : {}), ...(bags ? { bags: true } : {}), p: [] });
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const poly of polys) {
      routes.get(key).p.push(poly.map((ring) => {
        const out = [];
        for (const [lon, lat] of ring) {
          const [x, y] = project(lat, lon).map((v) => Math.round(v * 10));
          if (out.at(-2) !== x || out.at(-1) !== y) out.push(x, y);
        }
        return thin(out); // within a metre: the city's outlines follow every bend of the shore
      }));
    }
  }
  if (!routes.size) throw new Error('no pickup zones');
  const out = { routes: [...routes.values()] };
  if (recycling) out.recycling = recycling.zones.map((z) => ({ d: z.d, w: z.w, p: z.p.map((poly) => poly.map((ring) => {
    const r = [];
    for (let i = 0; i < ring.length; i += 2) r.push(...project(ring[i], ring[i + 1]).map((v) => Math.round(v * 10)));
    return r;
  })) }));
  return out;
}
