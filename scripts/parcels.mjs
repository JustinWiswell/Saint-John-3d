// Property parcels with assessment and tax data from Service New Brunswick
// (Property Assessment Map, dataset r46k-5j2j on the NB open data portal).
// Licence: Open Government Licence - New Brunswick. No owner names are included.
import { clipPolygon, signedArea, makeProjection } from './osm-process.mjs';

export const PARCELS_API = 'https://gnb.socrata.com/resource/r46k-5j2j.json';
const PAGE = 20000;

/**
 * Download every parcel on the City of Saint John's tax roll (taxing authority 450: Justin, Dec
 * 12, the map is the city's tax base), or with ta = null every parcel touching the bbox.
 */
export async function downloadParcels(bbox, { log = console.log, ta = '450' } = {}) {
  const where = ta ? `ta_code='${ta}'` : `within_box(the_geom, ${bbox.north}, ${bbox.west}, ${bbox.south}, ${bbox.east})`;
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const params = new URLSearchParams({
      $select: 'the_geom,pan,location,descript,assess_yr,assess_val,trans_date,sale_val,tax_levy',
      $where: where,
      $order: 'pan',
      $limit: String(PAGE),
      $offset: String(offset),
    });
    const page = await fetchJson(`${PARCELS_API}?${params}`);
    rows.push(...page);
    log(`  Parcels: ${rows.length}`);
    if (page.length < PAGE) break;
  }
  return rows;
}

async function fetchJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'saint-john-3d-build/0.1 (static site build, cached monthly)' },
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

const q = (v) => Math.round(v * 10);
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

/** Douglas–Peucker simplification of a closed ring (metres). */
export function simplifyRing(pts, tol) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-9;
    let best = -1;
    let bestD = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 3 ? out : pts;
}

function info(r) {
  const o = { n: r.pan };
  if (r.location) o.a = r.location.trim();
  if (r.descript) o.d = r.descript.trim();
  const v = num(r.assess_val);
  if (v != null) o.v = v;
  if (r.assess_yr) o.y = Number(r.assess_yr);
  const s = num(r.sale_val);
  if (s) o.s = s;
  if (r.trans_date) o.t = String(r.trans_date).slice(0, 10);
  const x = num(r.tax_levy);
  if (x != null) o.x = x;
  return o;
}

/**
 * Convert rows to the app's parcel file. Condo units come as tiny squares
 * (about 2 m x 2 m) stacked inside the building's lot; they are kept as points
 * so a tap on the lot can list them.
 */
export function parcelsToMap(rows, config) {
  const proj = makeProjection(config.bbox);
  const parcels = [];
  const units = [];
  for (const r of rows) {
    const g = r.the_geom;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      const outerLL = rings[0];
      if (!outerLL || outerLL.length < 4) continue;
      let pts = outerLL.map(([lon, lat]) => proj.project(lat, lon));
      pts.pop(); // closing point
      const area = Math.abs(signedArea(pts));
      if (area < 12) {
        let cx = 0;
        let cy = 0;
        for (const [x, y] of pts) { cx += x; cy += y; }
        cx /= pts.length;
        cy /= pts.length;
        const R = proj.rect;
        if (cx < R.minX || cx > R.maxX || cy < R.minY || cy > R.maxY) continue;
        units.push({ c: [q(cx), q(cy)], ...info(r) });
        continue;
      }
      pts = clipPolygon(simplifyRing(pts, 0.4), proj.rect);
      if (pts.length < 3) continue;
      parcels.push({ p: pts.flatMap(([x, y]) => [q(x), q(y)]), ...info(r) });
    }
  }
  return {
    v: 1,
    generated: new Date().toISOString(),
    attribution: 'Property assessment data: Service New Brunswick. Contains information licensed under the Open Government Licence – New Brunswick',
    parcels,
    units,
  };
}
