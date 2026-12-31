// GeoNB building outlines (traced from provincial lidar, 2015-2018) with measured heights.
// Licence: Open Government Licence - New Brunswick.
//   https://www.gnb.ca/en/campaign/geonb/open-government-license.html
import { clipPolygon, signedArea, makeProjection } from './osm-process.mjs';

export const GEONB_BUILDINGS =
  'https://geonb.snb.ca/arcgis/rest/services/GeoNB_SNB_Buildings/MapServer/0/query';
export const GEONB_ATTRIBUTION =
  'Contains information licensed under the Open Government Licence – New Brunswick';

const TILE = 0.01; // degrees; each tile holds far fewer than the 2000-feature server limit

/** Download every building in the bbox as GeoJSON features, tile by tile. */
export async function downloadGeonbBuildings(bbox, { log = console.log } = {}) {
  const tiles = [];
  for (let lat = bbox.south; lat < bbox.north; lat += TILE) {
    for (let lon = bbox.west; lon < bbox.east; lon += TILE) {
      tiles.push([lon, lat, Math.min(lon + TILE, bbox.east), Math.min(lat + TILE, bbox.north)]);
    }
  }
  const byId = new Map();
  let done = 0;
  const worker = async () => {
    while (tiles.length) {
      const t = tiles.pop();
      const features = await fetchTile(t);
      for (const f of features) byId.set(f.id ?? f.properties?.OBJECTID, f);
      if (++done % 20 === 0) log(`  GeoNB buildings: ${done} tiles, ${byId.size} buildings`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return [...byId.values()];
}

async function fetchTile([w, s, e, n]) {
  const params = new URLSearchParams({
    where: '1=1',
    geometry: `${w},${s},${e},${n}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'OBJECTID,min_g_elev,max_b_elev,year',
    resultRecordCount: '2000',
    f: 'geojson',
  });
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${GEONB_BUILDINGS}?${params}`, {
        headers: { 'User-Agent': 'saint-john-3d-build/0.1 (static site build, cached monthly)' },
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(JSON.stringify(json.error).slice(0, 200));
      if ((json.features?.length ?? 0) >= 2000) throw new Error('tile hit the 2000 limit; make TILE smaller');
      return json.features || [];
    } catch (err) {
      // The GeoNB server now and then answers "Failed to execute query" (HTTP 400) for a tile
      // it serves fine a minute later, so keep trying before giving up on the whole download.
      if (attempt >= 8) throw err;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

/** Height in metres from lidar ground and roof elevations, or null if unusable. */
export function geonbHeight(props = {}) {
  if (props.min_g_elev == null || props.max_b_elev == null) return null;
  const g = Number(props.min_g_elev);
  const b = Number(props.max_b_elev);
  if (!Number.isFinite(g) || !Number.isFinite(b)) return null;
  const h = b - g;
  return h >= 1.5 && h <= 300 ? h : null;
}

const q = (v) => Math.round(v * 10);
const flat = (pts) => pts.flatMap(([x, y]) => [q(x), q(y)]);

/** Convert GeoNB GeoJSON features into the app's building items. */
export function geonbToBuildings(features, bbox, defaultHeight = 7) {
  const proj = makeProjection(bbox);
  const out = [];
  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const h = geonbHeight(f.properties) ?? defaultHeight;
    for (const rings of polys) {
      const [outerLL, ...holesLL] = rings;
      const toXY = (ring) => {
        const pts = ring.map(([lon, lat]) => proj.project(lat, lon));
        const a = pts[0];
        const b = pts[pts.length - 1];
        if (pts.length > 1 && a[0] === b[0] && a[1] === b[1]) pts.pop();
        return pts;
      };
      const outer = clipPolygon(toXY(outerLL), proj.rect);
      if (outer.length < 3 || Math.abs(signedArea(outer)) < 4) continue;
      const item = { p: flat(outer), z: Math.round(h * 10) / 10, s: 'g' };
      const holes = holesLL.map((r) => clipPolygon(toXY(r), proj.rect)).filter((r) => r.length >= 3);
      if (holes.length) item.h = holes.map(flat);
      out.push(item);
    }
  }
  return out;
}

/**
 * Combine: GeoNB buildings everywhere, plus OSM buildings whose centre is not
 * inside any GeoNB building (mostly ones built after the 2015-2018 lidar).
 */
export function mergeBuildings(geonb, osm, cell = 50) {
  const grid = new Map();
  const polys = geonb.map((b) => {
    const pts = b.p;
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
      minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]);
    }
    return { pts, minX, maxX, minY, maxY };
  });
  const c = cell * 10; // coordinates are decimetres
  polys.forEach((p, idx) => {
    for (let x = Math.floor(p.minX / c); x <= Math.floor(p.maxX / c); x++) {
      for (let y = Math.floor(p.minY / c); y <= Math.floor(p.maxY / c); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(idx);
      }
    }
  });
  const covered = (x, y) => {
    for (const idx of grid.get(`${Math.floor(x / c)},${Math.floor(y / c)}`) || []) {
      const p = polys[idx];
      if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) continue;
      if (pointInFlat(x, y, p.pts)) return true;
    }
    return false;
  };
  const extra = osm.filter((b) => {
    const pts = b.p;
    let sx = 0; let sy = 0;
    const n = pts.length / 2;
    for (let i = 0; i < pts.length; i += 2) { sx += pts[i]; sy += pts[i + 1]; }
    return !covered(sx / n, sy / n);
  });
  return { buildings: geonb.concat(extra), osmAdded: extra.length };
}

/**
 * Drop buildings whose middle lies inside any of the configured clear areas (map.config.json
 * clearAreas: [{ name, polygon: [[lat, lon], ...], maxArea }]); with maxArea (square metres),
 * only footprints smaller than that go, so real warehouses and sheds stay. For outlines that are out of date, e.g.
 * lidar from 2015-2018 that traced container stacks and sheds at the container terminal, where
 * the yard is open ground with stacks today. Coordinates are decimetres, as in the map file.
 */
export function clearAreas(buildings, areas, proj) {
  const polys = (areas || []).map((a) => ({
    pts: a.polygon.flatMap(([lat, lon]) => proj.project(lat, lon).map((v) => v * 10)),
    maxArea: a.maxArea ?? Infinity,
  }));
  if (!polys.length) return { buildings, cleared: 0 };
  const kept = buildings.filter((b) => {
    const pts = b.p;
    let sx = 0; let sy = 0;
    const n = pts.length / 2;
    let a2 = 0;
    for (let i = 0; i < pts.length; i += 2) {
      sx += pts[i]; sy += pts[i + 1];
      const j = (i + 2) % pts.length;
      a2 += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
    }
    const area = Math.abs(a2) / 200; // decimetres squared, doubled -> square metres
    return !polys.some((poly) => area < poly.maxArea && pointInFlat(sx / n, sy / n, poly.pts));
  });
  return { buildings: kept, cleared: buildings.length - kept.length };
}

/**
 * Drop single buildings that are gone today (map.config.json removedBuildings:
 * [{ name, at: [lat, lon], note }]). Each entry is one point on the building's roof: every
 * outline that contains it goes. If no outline contains it (a point dropped a little off the
 * edge), the building whose edge is nearest, within 10 m, goes instead. Coordinates are
 * decimetres, as in the map file. Returns which entries matched nothing, so stale ones show in the log.
 */
export function removeBuildings(buildings, entries, proj) {
  const drop = new Set();
  const unmatched = [];
  for (const e of entries || []) {
    const [x, y] = proj.project(e.at[0], e.at[1]).map((v) => v * 10);
    const hits = [];
    buildings.forEach((b, i) => { if (pointInFlat(x, y, b.p)) hits.push(i); });
    if (!hits.length) {
      let best = -1; let bestD = 100; // 10 m in decimetres
      buildings.forEach((b, i) => {
        const d = edgeDistance(x, y, b.p);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) hits.push(best);
    }
    if (!hits.length) unmatched.push(e.name);
    hits.forEach((i) => drop.add(i));
  }
  return { buildings: buildings.filter((_, i) => !drop.has(i)), removed: drop.size, unmatched };
}

function edgeDistance(x, y, pts) {
  let best = Infinity;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = pts[i * 2]; const ay = pts[i * 2 + 1];
    const bx = pts[((i + 1) % n) * 2]; const by = pts[((i + 1) % n) * 2 + 1];
    const dx = bx - ax; const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

function pointInFlat(x, y, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]; const yi = pts[i * 2 + 1];
    const xj = pts[j * 2]; const yj = pts[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Lidar can't see under things, so pedways, overpasses and canopies come out as
 * solid blocks sitting on the street (OSM has a few of these too). Where a drivable
 * road runs through a building, raise its underside so cars can pass beneath (or drop it if too low).
 * Coordinates are decimetres, as in the map file.
 */
export function liftOverRoads(buildings, roads, { clearance = 4.5 } = {}) {
  const cell = 400; // 40 m in decimetres
  const grid = new Map();
  buildings.forEach((b, idx) => {
    if (b.m) return; // already raised (OSM min_height)
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      minX = Math.min(minX, b.p[i]); maxX = Math.max(maxX, b.p[i]);
      minY = Math.min(minY, b.p[i + 1]); maxY = Math.max(maxY, b.p[i + 1]);
    }
    b._bb = [minX, maxX, minY, maxY];
    for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) {
      for (let y = Math.floor(minY / cell); y <= Math.floor(maxY / cell); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(idx);
      }
    }
  });
  const crossed = new Set();
  for (const r of roads) {
    const f = r.f || 0;
    if (f & 8 || (r.k === 'service' && !(f & 4))) continue; // paths, driveways/parking aisles
    const p = r.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]; const ay = p[i + 1]; const bx = p[i + 2]; const by = p[i + 3];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 20)); // every 2 m
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps;
        const y = ay + ((by - ay) * s) / steps;
        for (const idx of grid.get(`${Math.floor(x / cell)},${Math.floor(y / cell)}`) || []) {
          if (crossed.has(idx)) continue;
          const [minX, maxX, minY, maxY] = buildings[idx]._bb;
          if (x < minX || x > maxX || y < minY || y > maxY) continue;
          if (pointInFlat(x, y, buildings[idx].p)) crossed.add(idx);
        }
      }
    }
  }
  const out = [];
  let lifted = 0;
  let dropped = 0;
  buildings.forEach((b, idx) => {
    delete b._bb;
    if (!crossed.has(idx) || b.m) { out.push(b); return; }
    if (b.z < clearance + 1) { dropped++; return; }
    b.m = clearance;
    lifted++;
    out.push(b);
  });
  return { buildings: out, lifted, dropped };
}
