// Downloads OpenStreetMap data for the area in map.config.json from the Overpass API
// and writes public/data/map.json for the app. Runs in GitHub Actions at build time,
// with the raw download cached so the public Overpass servers are hit about once a month.
//
// Usage: node scripts/fetch-osm.mjs [--refresh]
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processOverpass, makeProjection } from './osm-process.mjs';
import { downloadParcels, parcelsToMap, simplifyRing } from './parcels.mjs';
import { classifyBuildings } from './building-styles.mjs';
import { measureRoofs } from './roof-shapes.mjs';
import { markHouses } from './split-rows.mjs';
import { dropOnVacantLots } from './vacant-buildings.mjs';
import { sampleRoofColours, ORTHO_ATTRIBUTION } from './roof-colours.mjs';
import { downloadEvan, bulkFromEvan, parseTsv } from './bulk-sales.mjs';
import { taxSplitFromEvan } from './tax-split.mjs';
import { isVacant } from '../src/vacant.js';
import { processTraffic } from './traffic-process.mjs';
import { downloadGtfs, readZip, gtfsToTransit } from './transit.mjs';
import { downloadWaste, wasteZones } from './waste.mjs';
import { streetGraph, snapShape } from './bus-snap.mjs';
import { joinBridgeWays } from '../src/road-join.js';
import { finePatches } from './terrain-fine.mjs';
import { TILE } from '../src/terrain-fine.js';
import { downloadTerrain, fitRoads, fitRails, fitWater, encodeHeightsDeltaJson, deltaBase64, sampleDecks, maskRuns, groundUnderBuildings, TERRAIN_ATTRIBUTION } from './terrain.mjs';
import { downloadNonna, bedOnGrid, BATHY_ATTRIBUTION } from './bathymetry.mjs';
import { makeTides, TIDES_ATTRIBUTION } from './tides.mjs';
import { readBoundary, cityLimits, clipMapToCity, outsideMask } from './city-limits.mjs';
import { BLOCK, blocks, fillCoarse, eachStored, storedCount } from '../src/terrain-tiers.js';
import { downloadGeonbBuildings, geonbToBuildings, mergeBuildings, liftOverRoads, clearAreas, removeBuildings, GEONB_ATTRIBUTION } from './geonb-buildings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(join(root, 'map.config.json'), 'utf8'));
const queryTpl = await readFile(join(root, 'scripts/osm-query.overpassql'), 'utf8');
const { south, west, north, east } = config.bbox;
const query = queryTpl.replaceAll('{{bbox}}', `${south},${west},${north},${east}`);

const cacheFile = join(root, '.osm-cache/overpass.json');
const outFile = join(root, 'public/data/map.json');
const MAX_AGE_DAYS = 35;

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function cachedRaw(file = cacheFile) {
  try {
    const s = await stat(file);
    const ageDays = (Date.now() - s.mtimeMs) / 86400000;
    if (process.argv.includes('--refresh') || ageDays > MAX_AGE_DAYS) return null;
    console.log(`Using cached OSM download (${ageDays.toFixed(1)} days old)`);
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function download(query) {
  for (const url of ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        console.log(`Querying ${url} (attempt ${attempt})…`);
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'saint-john-3d-build/0.1 (static site build, cached monthly)',
          },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(360_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const json = await res.json();
        if (!json.elements?.length) throw new Error('empty response');
        if (json.remark) console.warn('Overpass remark:', json.remark);
        return json;
      } catch (err) {
        console.warn(`  failed: ${err.message}`);
        await new Promise((r) => setTimeout(r, 15_000 * attempt));
      }
    }
  }
  throw new Error('All Overpass endpoints failed');
}

let raw = await cachedRaw();
if (!raw) {
  raw = await download(query);
  await mkdir(dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(raw));
}

const map = processOverpass(raw, config);

// Swap in GeoNB lidar buildings (measured heights). The hand-built landmarks (Market Square,
// the Germain Street churches, ...) are matched to GeoNB outlines, so a map without them is
// missing whole blocks: stop the build rather than publish OSM buildings in their place
// (the site keeps its last good data). --osm-buildings allows the fallback for local tests.
// The download has its own cache (.geonb-cache) so a map.config.json edit doesn't force it.
const geonbCache = join(root, '.geonb-cache/geonb-buildings.json');
const bboxKey = JSON.stringify(config.bbox);
try {
  let cached = await cachedRaw(geonbCache);
  if (cached && cached.bbox !== bboxKey) cached = null;
  let features = cached?.features;
  if (!features) {
    console.log('Downloading GeoNB buildings…');
    features = await downloadGeonbBuildings(config.bbox);
    await mkdir(dirname(geonbCache), { recursive: true });
    await writeFile(geonbCache, JSON.stringify({ bbox: bboxKey, features }));
  }
  const geonb = geonbToBuildings(features, config.bbox);
  const merged = mergeBuildings(geonb, map.buildings);
  const { buildings, lifted, dropped } = liftOverRoads(merged.buildings, map.roads);
  console.log(`GeoNB: ${geonb.length} buildings, plus ${merged.osmAdded} OSM-only buildings kept; ` +
    `${lifted} raised over streets (pedways, overpasses), ${dropped} low canopies over streets dropped`);
  map.buildings = buildings;
  map.attribution = `${map.attribution}; ${GEONB_ATTRIBUTION}`;
  map.sources = ['osm', 'geonb'];
} catch (err) {
  if (!process.argv.includes('--osm-buildings')) {
    throw new Error(`GeoNB buildings download failed (${err.message}); not publishing a map without them`);
  }
  console.warn(`GeoNB buildings unavailable, using OpenStreetMap buildings: ${err.message}`);
  map.sources = ['osm'];
}
// Out-of-date outlines in places that are open ground today (e.g. the container yard)
if (config.clearAreas?.length) {
  const { buildings, cleared } = clearAreas(map.buildings, config.clearAreas, makeProjection(config.bbox));
  map.buildings = buildings;
  console.log(`Cleared ${cleared} out-of-date buildings from ${config.clearAreas.map((a) => a.name).join(', ')}`);
}
// Single buildings that have been torn down since the lidar (2015-2018), one roof point each
if (config.removedBuildings?.length) {
  const { buildings, removed, unmatched } = removeBuildings(map.buildings, config.removedBuildings, makeProjection(config.bbox));
  map.buildings = buildings;
  console.log(`Removed ${removed} torn-down buildings (${config.removedBuildings.length} listed)` +
    (unmatched.length ? `; no building found for: ${unmatched.join(', ')}` : ''));
}
// Only what is inside the city limits (Justin, Dec 12: the map's footprint is the city's tax base)
const limits = cityLimits(await readBoundary(join(root, config.boundary)), makeProjection(config.bbox).project);
{
  const c = clipMapToCity(map, limits);
  console.log(`Inside the city limits: roads ${c.roads}, buildings ${c.buildings}, green areas ${c.green}`);
  const trail = map.roads.filter((r) => r.k === 'trail');
  console.log(`Harbour Passage: ${trail.length} pieces, ${Math.round(trail.reduce((s, r) => { let l = 0; for (let i = 2; i < r.p.length; i += 2) l += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]); return s + l / 10; }, 0))} m`);
  map.boundary = limits.ring.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
  // parks and woods to within 2 m (the city's woods were 3.7 MB of map.json; this is about 40 %)
  const thin = (p) => {
    const pts = [];
    for (let k = 0; k < p.length; k += 2) pts.push([p[k], p[k + 1]]);
    return simplifyRing(pts, 20).flat(); // decimetres
  };
  let before = 0; let after = 0;
  for (const g of map.green) {
    before += g.p.length;
    g.p = thin(g.p);
    if (g.h) g.h = g.h.map(thin);
    after += g.p.length;
  }
  console.log(`Parks and woods simplified to 2 m: ${before / 2} -> ${after / 2} points`);
}
await mkdir(dirname(outFile), { recursive: true });

// Real ground heights from lidar (a small binary grid next to map.json). Read straight from the
// public HRDEM files on AWS (about 10 s, no key), so it isn't cached. If it fails the map is flat.
let terrain = null;
/** Even-odd point in polygon (ring of [x, y]). */
function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** terrain.json: the kept heights of each ground block (coarse blocks filled flat in between). */
// what the 10 m ground on steep land is fitted to besides the lidar (the track is added once known)
const fineFit = { rails: null, decks: [] };
function writeTerrain() {
  const { nx, nz, steps } = terrain;
  const h = Float32Array.from(terrain.h);
  fillCoarse(h, nx, nz, steps);
  // 10 m ground where the land is steeper than the 20 m grid shows (src/terrain-fine.js); the
  // terminal and waterfront decks are left on the 20 m grid, which the app levels under them
  let extra = {};
  try {
    const proj = makeProjection(config.bbox);
    const avoid = (config.levelAreas || []).map((a) => {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [lat, lon] of a.polygon) {
        const [x, north] = proj.project(lat, lon);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], -north); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], -north);
      }
      const m = 3 * terrain.cell;
      return [box[0] - m, box[1] - m, box[2] + m, box[3] + m];
    });
    const fp = finePatches(terrain, h, terrain.raw, { lidar: terrain.lidar, fine: terrain.fine, steps, roads: map.roads, water: map.water, rails: fineFit.rails, decks: fineFit.decks, avoid, log: console.log });
    if (fp.tiles.length) extra = { fine: { tile: TILE, tiles: deltaList(fp.tiles), i16: deltaBase64(fp.vals) } };
  } catch (err) {
    console.warn(`Finer ground on steep land skipped: ${err.stack || err.message}`);
  }
  const kept = new Float32Array(storedCount(nx, nz, steps));
  eachStored(nx, nz, steps, (g, f) => { kept[f] = h[g]; });
  writeFileSync(join(root, 'public/data/terrain.json'), encodeHeightsDeltaJson(kept, extra));
}
/** Ascending whole numbers as steps from the one before. */
const deltaList = (a) => a.map((v, i) => (i ? v - a[i - 1] : v));
const bridgeLines = (items, kind, hw) => items.map((r) => {
  const pts = [];
  for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i] / 10, r.p[i + 1] / 10]);
  return { pts, kind, hw: hw ?? r.w / 2 };
});
try {
  const cell = config.terrainCell || 20;
  // the lidar file is read in many small pieces; a dropped connection is retried
  for (let attempt = 1; ; attempt++) {
    try { terrain = await downloadTerrain(config.bbox, cell); break; } catch (err) {
      if (attempt >= 4) throw err;
      console.warn(`Elevation download failed (${err.message}${err.cause ? `: ${err.cause.message || err.cause}` : ''}), retrying (${attempt})…`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
  const fitted = fitRoads(terrain, map.roads, terrain.fine);
  console.log(`Ground fitted to the streets' lidar heights: ${fitted} grid points moved`);
  // The harbour floor from the CHS soundings (lidar can't see under water). Cached for a month.
  let bed = null;
  const proj = makeProjection(config.bbox);
  try {
    const tifFile = join(root, '.osm-cache/nonna.tif');
    const cache = {
      get: async () => {
        try {
          const meta = JSON.parse(await readFile(`${tifFile}.json`, 'utf8'));
          return { id: meta.id, buf: await readFile(tifFile) };
        } catch { return null; }
      },
      put: async ({ id, buf }) => { await mkdir(dirname(tifFile), { recursive: true }); await writeFile(tifFile, buf); await writeFile(`${tifFile}.json`, JSON.stringify({ id })); },
    };
    const g = await downloadNonna(config.bbox, { cache });
    const b = bedOnGrid(g, terrain, proj, config.tide.mwl);
    console.log(`Harbour depths: ${b.count} grid points with soundings (values read as ${b.sign > 0 ? 'depths, positive down' : 'heights'})`);
    if (b.count) bed = b.bed;
  } catch (err) {
    console.warn(`Harbour depths unavailable, the harbour floor will be flat below the lowest tide: ${err.message}`);
  }
  // water above the Reversing Falls keeps its level; the rest of the sea follows the tide
  const upriver = config.tide.upriver.map(([lat, lon]) => proj.project(lat, lon));
  const tidal = (w) => {
    let cx = 0; let cy = 0;
    for (let k = 0; k < w.p.length; k += 2) { cx += w.p[k]; cy += w.p[k + 1]; }
    return !insideRing(upriver, (cx / w.p.length) * 0.2, (cy / w.p.length) * 0.2);
  };
  const w = fitWater(terrain, map.water, { bed, tidal });
  terrain.seabed = w.seabed; // the track is fitted later (fitRails) and leaves the harbour floor alone
  console.log(`Water levels: ${w.sea} sea/harbour areas at 0 m (${w.tidal} tidal), ${w.lakes} lakes and ponds at their own level, ${w.streams} streams on the ground; seabed: ${w.soundings} points from soundings, ${w.filled} filled between them`);
  if (bed) {
    const deep = [];
    for (let k = 0; k < terrain.h.length; k++) if (w.seabed[k]) deep.push(terrain.h[k]);
    deep.sort((a, b2) => a - b2);
    const q = (f) => deep[Math.floor(f * (deep.length - 1))]?.toFixed(1);
    console.log(`Seabed heights (m from mean water): min ${q(0)}, 10% ${q(0.1)}, median ${q(0.5)}, 90% ${q(0.9)}, max ${q(1)}`);
  }
  // Tiers (src/terrain-tiers.js): 20 m over the old city (config.core), 40 m over the rest of
  // the city, 80 m outside the limits; the ground outside the limits is greyed in the app
  const outside = outsideMask(terrain, limits);
  const core = makeProjection(config.bbox).project;
  const [cx0, cy0] = core(config.core.south, config.core.west);
  const [cx1, cy1] = core(config.core.north, config.core.east);
  const steps = new Uint8Array(blocks(terrain.nx, terrain.nz).length);
  for (const b of blocks(terrain.nx, terrain.nz)) {
    const x0 = terrain.x0 + b.bi * cell; const x1 = terrain.x0 + b.i1 * cell;
    const n1 = -(terrain.z0 + b.bj * cell); const n0 = -(terrain.z0 + b.j1 * cell);
    if (x1 > cx0 && x0 < cx1 && n1 > cy0 && n0 < cy1) { steps[b.k] = 1; continue; }
    let city = false;
    for (let j = b.bj; j <= b.j1 && !city; j++) for (let i = b.bi; i <= b.i1; i++) if (!outside[j * terrain.nx + i]) { city = true; break; }
    steps[b.k] = city ? 2 : 4;
  }
  terrain.steps = steps;
  writeTerrain();
  const tally = [1, 2, 4].map((s) => `${steps.filter((v) => v === s).length} at ${s * cell} m`).join(', ');
  console.log(`Ground blocks (${BLOCK} cells): ${tally}; ${storedCount(terrain.nx, terrain.nz, steps)} heights stored of ${terrain.nx * terrain.nz}`);
  map.terrain = { file: 'terrain.json', x0: terrain.x0, z0: terrain.z0, cell, nx: terrain.nx, nz: terrain.nz, scale: 0.1, block: BLOCK, steps: Buffer.from(steps).toString('base64'), outside: maskRuns(outside), seabed: maskRuns(w.seabed), seabedFilled: maskRuns(w.seabed.map((v) => (v === 2 ? 1 : 0))) };
  map.attribution = `${map.attribution}; ${TERRAIN_ATTRIBUTION}`;
  if (bed) map.attribution = `${map.attribution}; ${BATHY_ATTRIBUTION}`;
  map.sources.push('hrdem');
} catch (err) {
  terrain = null;
  console.warn(`Elevation unavailable, the ground will be flat: ${err.message}`);
}
// Road bridge decks measured from the lidar surface model. Without them every overpass is drawn
// flat on the ground between its ends (Dec 2026: one dropped request did that to the live site),
// so the build stops instead and the site keeps its last good copy. (sampleDecks retries reads.)
if (terrain) {
  try {
    map.decks = await sampleDecks(config.bbox, bridgeLines(joinBridgeWays(map.roads).filter((r) => (r.f || 0) & 2), 'road'), terrain);
  } catch (err) {
    throw new Error(`Bridge deck heights unavailable (overpasses would be drawn flat): ${err.message}`);
  }
}
// Property parcels with assessment and tax data (separate file, loaded only when asked for).
// Read before map.json is written: the lot descriptions pick each building's kit style.
const parcelsCache = join(root, '.osm-cache/parcels.json');
let parcelsMap = null;
try {
  let rows = await cachedRaw(parcelsCache);
  if (!rows) {
    console.log('Downloading property parcels…');
    rows = await downloadParcels(config.bbox);
    await writeFile(parcelsCache, JSON.stringify(rows));
  }
  parcelsMap = parcelsToMap(rows, config);
} catch (err) {
  console.warn(`Property parcels unavailable, the property layer will be hidden: ${err.message}`);
}
// Buildings the lidar (2015-18) saw on land the tax roll now calls vacant have been torn down
if (parcelsMap) {
  const { buildings, dropped } = dropOnVacantLots(map.buildings, parcelsMap.parcels, parcelsMap.units);
  map.buildings = buildings;
  console.log(`Removed ${dropped.length} buildings standing on vacant lots (demolished since the lidar)`);
}
// One piece per lot where a lidar outline covers a row of attached houses
if (parcelsMap) {
  const r = markHouses(map.buildings, parcelsMap.parcels);
  console.log(`Rows marked by lot lines: ${r.marked} outlines hold ${r.houses} houses`);
}
// Real roof shapes (flat or pitched, which way the ridge runs) from the lidar surface model
try {
  const roofs = await measureRoofs(map.buildings, config.bbox);
  console.log(`Roof shapes from lidar: ${roofs.f} flat, ${roofs.g + roofs.x + roofs.p} pitched (${roofs.p} hip), ${roofs.none} unreadable`);
} catch (err) {
  console.warn(`Roof shapes unavailable, guessing them from size and area: ${err.message}`);
}
// Buildings stepping down a cliff keep their roofs at the lidar's height, not sunk into the slope
if (terrain) {
  const n = groundUnderBuildings(map.buildings, terrain, terrain.fine);
  console.log(`Buildings the grid would sink more than 1.5 m below their measured roof (kept up): ${n}`);
}
for (const b of map.buildings) delete b._roofY;
// Real roof colours from the Province's aerial photos
try {
  const rc = await sampleRoofColours(map.buildings, config.bbox, { roads: map.roads });
  console.log(`Roof colours from aerial photos: ${rc.coloured} roofs, ${rc.failed} of ${rc.blocks} blocks failed`);
  if (rc.coloured) map.attribution = `${map.attribution}; ${ORTHO_ATTRIBUTION}`;
} catch (err) {
  console.warn(`Roof colours unavailable, using the kit's colours: ${err.message}`);
}
// Building kit style per building (Uptown brick, old-city rowhouse, house, industrial, other)
const styleCounts = classifyBuildings(map.buildings, parcelsMap?.parcels || [], makeProjection(config.bbox).project);
console.log(`Building styles: ${Object.entries(styleCounts).map(([k, n]) => `${k} ${n}`).join(', ')}`);

const text = JSON.stringify(map);
await writeFile(outFile, text);
console.log(
  `Wrote ${outFile}: ${(text.length / 1e6).toFixed(1)} MB, ` +
    `${map.roads.length} road pieces, ${map.buildings.length} buildings, ` +
    `${map.water.length} water areas, ${map.green.length} green areas`,
);

if (parcelsMap) {
  const ptext = JSON.stringify(parcelsMap);
  await writeFile(join(root, 'public/data/parcels.json'), ptext);
  console.log(`Wrote parcels.json: ${(ptext.length / 1e6).toFixed(1)} MB, ${parcelsMap.parcels.length} parcels, ${parcelsMap.units.length} condo units`);
  const parcels = parcelsMap;

  // Bulk transactions layer: same-day same-price sales from the GeoNB assessment bulk download
  // (35 MB zip, cached for a month in .evan-cache). If it fails, the layer says it has no data.
  try {
    const zipCache = join(root, '.evan-cache/geonb_evan_tsv.zip');
    let zip = null;
    try {
      const s = await stat(zipCache);
      if (!process.argv.includes('--refresh') && (Date.now() - s.mtimeMs) / 86400000 <= MAX_AGE_DAYS) zip = await readFile(zipCache);
    } catch { /* not cached yet */ }
    if (!zip) {
      console.log('Downloading GeoNB property sales…');
      zip = await downloadEvan();
      await mkdir(dirname(zipCache), { recursive: true });
      await writeFile(zipCache, zip);
    }
    const evan = readZip(zip);
    const bulk = bulkFromEvan(evan, parcels);
    await writeFile(join(root, 'public/data/bulk.json'), JSON.stringify(bulk));
    console.log('Wrote bulk.json:', JSON.stringify(bulk.stats));
    // Tax revenue layer: the city / province split of each account's tax
    try {
      const split = taxSplitFromEvan(evan, parseTsv, isVacant);
      // only the accounts on the map
      const onMap = new Set([...parcels.parcels, ...parcels.units].map((p) => p.n));
      split.pans = Object.fromEntries(Object.entries(split.pans).filter(([n]) => onMap.has(n)));
      await writeFile(join(root, 'public/data/tax.json'), JSON.stringify(split));
      console.log('Wrote tax.json:', JSON.stringify(split.stats));
    } catch (err) {
      console.warn(`Tax split unavailable, the tax layer will show totals only: ${err.message}`);
    }
  } catch (err) {
    console.warn(`Property sales unavailable, the bulk transactions layer will be empty: ${err.message}`);
  }
}

// Railway track and the ferry route for the simulated traffic layer (separate small download,
// cached in .traffic-cache). If it fails, the app simply hides the Traffic button.
try {
  const trafficCache = join(root, '.traffic-cache/overpass-traffic.json');
  // In CI an older copy restored from a looser cache key is kept only as a fallback
  const stale = process.env.CI && process.env.TRAFFIC_CACHE_EXACT !== 'true';
  let traw = stale ? null : await cachedRaw(trafficCache);
  if (!traw) {
    const tq = (await readFile(join(root, 'scripts/traffic-query.overpassql'), 'utf8')).replaceAll('{{bbox}}', `${south},${west},${north},${east}`);
    try {
      traw = await download(tq);
      await mkdir(dirname(trafficCache), { recursive: true });
      await writeFile(trafficCache, JSON.stringify(traw));
    } catch (err) {
      // The free Overpass servers are sometimes all down at once. Railway track hardly ever
      // changes, so an older download (any age, even from an older query) beats no traffic.
      traw = await readFile(trafficCache, 'utf8').then(JSON.parse).catch(() => null);
      if (!traw) throw err;
      console.warn(`Overpass failed (${err.message}); using the older cached railway download instead`);
    }
  }
  const settings = JSON.parse(await readFile(join(root, 'traffic.config.json'), 'utf8'));
  const callsFile = settings.harbour?.realCalls?.file;
  const callsCsv = callsFile ? await readFile(join(root, callsFile), 'utf8').catch(() => null) : null;
  const traffic = processTraffic(traw, config, settings, map, callsCsv);
  if (terrain) {
    try {
      traffic.decks = await sampleDecks(config.bbox, bridgeLines(traffic.rail.filter((r) => r.b), 'rail', 2.5), terrain);
    } catch (err) {
      throw new Error(`Railway bridge deck heights unavailable (rail bridges would be drawn flat): ${err.message}`);
    }
    // the ground along the track takes the lidar's track heights (terrain.json is written again)
    try {
      const moved = fitRails(terrain, traffic.rail, terrain.fine, traffic.decks || [], { seabed: terrain.seabed });
      Object.assign(fineFit, { rails: traffic.rail, decks: traffic.decks || [] });
      writeTerrain();
      console.log(`Ground fitted to the railway track's lidar heights: ${moved} grid points moved`);
    } catch (err) {
      console.warn(`Ground not fitted to the railway track: ${err.message}`);
    }
  }
  const ttext = JSON.stringify(traffic);
  await writeFile(join(root, 'public/data/traffic.json'), ttext);
  const km = (traffic.routes[0]?.len || 0) / 1000;
  console.log(`Wrote traffic.json: ${(ttext.length / 1e3).toFixed(0)} kB, ${traffic.rail.length} track pieces, ` +
    `${traffic.routes.length} train routes (${traffic.routes.map((r) => `${r.name} ${(r.len / 1000).toFixed(1)} km`).join(', ')}), ` +
    `harbour: ${traffic.harbour ? `${traffic.harbour.berths.length} berths with lanes (${traffic.harbour.berths.map((b) => `${b.id} ${b.laneLen} m${b.tug ? ' +tugs' : ''}`).join(', ')}), OSM names matched: ${traffic.harbour.osmMatched.join(', ') || 'none'}, real calls: ${traffic.harbour.calls.length}${traffic.harbour.problems.length ? `, problems: ${traffic.harbour.problems.join('; ')}` : ''}` : 'none'}, ` +
    `trucks: ${traffic.trucks ? `${traffic.trucks.exits.map((e) => `${e.name} ${(e.out.len / 1000).toFixed(1)} km`).join(', ')}, ${traffic.trucks.slots.length} yard spots` : 'none'}${traffic.truckProblems?.length ? ` (${traffic.truckProblems.join('; ')})` : ''}, ` +
    `yards: ${(traffic.yards || []).map((y) => `${y.name} ${y.tracks.length} tracks/${y.tracks.reduce((a, t) => a + t.cap, 0)} cars`).join(', ') || 'none'}${traffic.yardProblems?.length ? ` (${traffic.yardProblems.length} tracks need a switchback or have no way in)` : ''}, ` +
    `main train route ${km.toFixed(1)} km (leaves the map at ${['start', 'end'].filter((_, i) => traffic.routes[0]?.[`e${i}`]).join(' and ') || 'neither end'}), ferry ${traffic.ferry ? `${(traffic.ferry.osmLen / 1000).toFixed(1)} km in OSM` : 'not found'}`);
} catch (err) {
  console.warn(`Traffic data unavailable, the Traffic layer will be hidden: ${err.message}`);
}

// Saint John Transit routes, stops and timetable (the city's open GTFS feed) for the buses.
// Downloaded fresh each build (about 300 kB); the last good copy is cached for when the city's
// link is down. If neither works the app simply has no buses.
try {
  const transitCache = join(root, '.transit-cache/gtfs.zip');
  let zip;
  try {
    zip = await downloadGtfs();
    await mkdir(dirname(transitCache), { recursive: true });
    await writeFile(transitCache, zip);
  } catch (err) {
    zip = await readFile(transitCache).catch(() => null);
    if (!zip) throw err;
    console.warn(`GTFS download failed (${err.message}); using the cached copy`);
  }
  // the feed's rough shapes are redrawn along the OSM streets (scripts/bus-snap.mjs)
  const streets = streetGraph(map.roads);
  const transit = gtfsToTransit(readZip(zip), makeProjection(config.bbox), (pts) => snapShape(streets, pts));
  const text = JSON.stringify(transit);
  await writeFile(join(root, 'public/data/transit.json'), text);
  console.log(`Wrote transit.json: ${(text.length / 1e3).toFixed(0)} kB, ${transit.routes.length} bus routes, ${transit.stops.length} stops, ` +
    `${transit.blocks.reduce((a, b) => a + b.trips.length, 0)} trips in ${transit.blocks.length} bus runs, feed ${transit.feed.start}..${transit.feed.end}, shapes on OSM streets: ${transit.snapped.map((v) => `${Math.round(v * 100)}%`).join(' ')}` +
    `${transit.problems.length ? ` (${transit.problems.length} trips skipped: ${transit.problems.slice(0, 5).join('; ')})` : ''}`);
} catch (err) {
  console.warn(`Bus timetable unavailable, there will be no buses: ${err.message}`);
}

// Garbage and compost pickup zones (the city's open data) and recycling zones (recycling-zones.json) for the property card. Without them the
// card simply has no pickup days.
try {
  const recycling = JSON.parse(await readFile(join(root, 'recycling-zones.json'), 'utf8'));
  const waste = wasteZones(await downloadWaste(), makeProjection(config.bbox).project, recycling);
  const text = JSON.stringify(waste);
  await writeFile(join(root, 'public/data/waste.json'), text);
  console.log(`Wrote waste.json: ${(text.length / 1e3).toFixed(0)} kB, ${waste.routes.length} pickup routes`);
} catch (err) {
  console.warn(`Pickup zones unavailable, the property card will have no pickup days: ${err.message}`);
}

// Tide predictions for the harbour water (CHS Saint John station), bundled with the site as a
// fallback; the app normally reads the copy the live-data workflow refreshes every day.
try {
  const tides = await makeTides({ mwl: config.tide.mwl });
  await writeFile(join(root, 'public/data/tides.json'), JSON.stringify(tides));
  console.log(`Wrote tides.json (${TIDES_ATTRIBUTION})`);
} catch (err) {
  console.warn(`Tide predictions unavailable, the water will stay at its mean level: ${err.message}`);
}
