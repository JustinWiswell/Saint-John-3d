// Downloads OpenStreetMap data for the area in map.config.json from the Overpass API
// and writes public/data/map.json for the app. Runs in GitHub Actions at build time,
// with the raw download cached so the public Overpass servers are hit about once a month.
//
// Usage: node scripts/fetch-osm.mjs [--refresh]
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processOverpass, makeProjection } from './osm-process.mjs';
import { downloadParcels, parcelsToMap } from './parcels.mjs';
import { classifyBuildings } from './building-styles.mjs';
import { measureRoofs } from './roof-shapes.mjs';
import { splitRows } from './split-rows.mjs';
import { sampleRoofColours, ORTHO_ATTRIBUTION } from './roof-colours.mjs';
import { processTraffic } from './traffic-process.mjs';
import { downloadTerrain, fitWater, encodeHeights, sampleDecks, TERRAIN_ATTRIBUTION } from './terrain.mjs';
import { downloadGeonbBuildings, geonbToBuildings, mergeBuildings, liftOverRoads, clearAreas, GEONB_ATTRIBUTION } from './geonb-buildings.mjs';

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

// Swap in GeoNB lidar buildings (measured heights). If GeoNB is down, keep the OSM ones.
const geonbCache = join(root, '.osm-cache/geonb-buildings.json');
try {
  let features = await cachedRaw(geonbCache);
  if (!features) {
    console.log('Downloading GeoNB buildings…');
    features = await downloadGeonbBuildings(config.bbox);
    await writeFile(geonbCache, JSON.stringify(features));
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
  console.warn(`GeoNB buildings unavailable, using OpenStreetMap buildings: ${err.message}`);
  map.sources = ['osm'];
}
// Out-of-date outlines in places that are open ground today (e.g. the container yard)
if (config.clearAreas?.length) {
  const { buildings, cleared } = clearAreas(map.buildings, config.clearAreas, makeProjection(config.bbox));
  map.buildings = buildings;
  console.log(`Cleared ${cleared} out-of-date buildings from ${config.clearAreas.map((a) => a.name).join(', ')}`);
}
await mkdir(dirname(outFile), { recursive: true });

// Real ground heights from lidar (a small binary grid next to map.json). Read straight from the
// public HRDEM files on AWS (about 10 s, no key), so it isn't cached. If it fails the map is flat.
let terrain = null;
const bridgeLines = (items, kind, hw) => items.map((r) => {
  const pts = [];
  for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i] / 10, r.p[i + 1] / 10]);
  return { pts, kind, hw: hw ?? r.w / 2 };
});
try {
  const cell = config.terrainCell || 20;
  terrain = await downloadTerrain(config.bbox, cell);
  const w = fitWater(terrain, map.water);
  console.log(`Water levels: ${w.sea} sea/harbour areas at 0 m, ${w.lakes} lakes and ponds at their own level, ${w.streams} streams on the ground`);
  await writeFile(join(root, 'public/data/terrain.bin'), encodeHeights(terrain.h));
  map.terrain = { file: 'terrain.bin', x0: terrain.x0, z0: terrain.z0, cell, nx: terrain.nx, nz: terrain.nz, scale: 0.1 };
  map.attribution = `${map.attribution}; ${TERRAIN_ATTRIBUTION}`;
  map.sources.push('hrdem');
} catch (err) {
  terrain = null;
  console.warn(`Elevation unavailable, the ground will be flat: ${err.message}`);
}
// Road bridge decks measured from the lidar surface model (the app falls back to straight decks)
if (terrain) {
  try {
    map.decks = await sampleDecks(config.bbox, bridgeLines(map.roads.filter((r) => (r.f || 0) & 2), 'road'), terrain);
  } catch (err) {
    console.warn(`Bridge deck heights unavailable, decks will run straight: ${err.message}`);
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
// One piece per lot where a lidar outline covers a row of attached houses
if (parcelsMap) {
  const r = splitRows(map.buildings, parcelsMap.parcels);
  map.buildings = r.buildings;
  console.log(`Rows split by lot lines: ${r.split} outlines into ${r.pieces} houses`);
}
// Real roof shapes (flat or pitched, which way the ridge runs) from the lidar surface model
try {
  const roofs = await measureRoofs(map.buildings, config.bbox);
  console.log(`Roof shapes from lidar: ${roofs.f} flat, ${roofs.g + roofs.x} pitched, ${roofs.none} unreadable`);
} catch (err) {
  console.warn(`Roof shapes unavailable, guessing them from size and area: ${err.message}`);
}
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
      console.warn(`Railway bridge deck heights unavailable: ${err.message}`);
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

// TEMPORARY probe (to be removed): which fields does the bulk assessment download have?
try {
  const { execSync } = await import('node:child_process');
  execSync('curl -sL -m 300 -o /tmp/evan.zip https://geonb.snb.ca/downloads/evan/geonb_evan_tsv.zip && unzip -o -q /tmp/evan.zip -d /tmp/evan', { stdio: 'inherit' });
  console.log('PROBE files:', execSync('ls -la /tmp/evan').toString());
  for (const f of execSync('ls /tmp/evan').toString().trim().split('\n')) {
    console.log('PROBE', f, execSync(`head -c 1500 "/tmp/evan/${f}" | head -4`).toString());
  }
  console.log('PROBE saint john rows', execSync(`grep -h -m 5 "SAINT JOHN" /tmp/evan/* | head -10`).toString());
} catch (err) { console.log('PROBE failed', err.message); }
