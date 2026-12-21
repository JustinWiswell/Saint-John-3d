// A copy of what the harbour AIS receiver heard in the last day (from the free Open Waters AIS
// service), saved every 15 minutes by .github/workflows/live-ships.yml and served from the map's
// own site as live/ais.json. Phones that can reach Open Waters still ask it directly every 10 s
// (src/ais.js); phones on strict work networks that turn away outside sites read this copy instead.
//
// Ships that already sailed: the area list only has boats whose NEWEST report is in the harbour,
// so a ship the tugs turned off its berth this morning and that is out in the Bay now isn't on it
// (Justin, Dec 20: tugs showed in the past, the ship they were moving didn't). So every ship the
// pilot board (the previous ships.json) moved in the last day is looked up by name too, and the
// part of its track inside the harbour, where only the Uptown Saint John volunteer receiver hears
// (see inHeardArea), goes in `left`/`tracks` like any other boat's.
//
// Usage: node scripts/ais-snapshot.mjs out/ais.json [previous ships.json]   (also writes out/ais-left.json)
// Shape: { at, list: <GET /v1/vessels?bbox&max_age=24h>, details: [[mmsi, properties], ...],
//          tracks: [[mmsi, <GET /v1/vessels/{mmsi}/track>], ...],
//          left: [[mmsi, properties (source = the station)], ...] } (the same JSON the app reads
//          live; pairs keep each mmsi exactly as the list gives it).

import { readFile, writeFile } from 'node:fs/promises';

const API = 'https://ais.openwaters.io';
// keep in step with HARBOUR and HISTORY_H in src/ais.js
const HARBOUR = [45.15, -66.25, 45.32, -65.95];
const HISTORY_H = 24;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Open Waters answers at most 120 requests a minute and refuses the rest (429): with two
// requests per boat 600 ms apart, about half the tracks were refused (Dec 13). One request
// every 700 ms, and a refused one asked again after a pause.
const GAP_MS = 700;
let nextAt = 0;

export async function get(path, tries = 4) {
  for (let k = 0; ; k++) {
    const wait = nextAt - Date.now();
    nextAt = Math.max(Date.now(), nextAt) + GAP_MS;
    if (wait > 0) await sleep(wait);
    const res = await fetch(API + path, {
      headers: { 'User-Agent': 'Saint-John-3d-map (personal, non-commercial; reads every 15 min)' },
      signal: AbortSignal.timeout(30000),
    });
    if (res.ok) return res.json();
    if (res.status !== 429 || k >= tries - 1) throw new Error(`${path}: HTTP ${res.status}`);
    const after = Number(res.headers.get('retry-after'));
    nextAt = Math.max(nextAt, Date.now() + (after > 0 ? after * 1000 : 5000 * 2 ** k));
  }
}

export const STATION = 'station:ed25519:-nO9mHp9kQbgSTEwwXDxwBNnoWhGA_fRhuJVESqGjAU';
const DAY = 86400e3;
export const norm = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/**
 * Names of the ships the pilot board moved between from and to (ms), from a ships.json
 * (live-ships.mjs keeps a week of pilot jobs): arrivals, sailings and shifts. Barges are left out.
 */
export function pilotNames(ships, from, to) {
  return pilotWindows(ships, from, to).map((w) => w.name);
}

/**
 * The same, each with the time around its moves: from 24 h before its first move to 24 h after
 * its last (clamped to from..to). -> [{ name, from, to }]
 */
export function pilotWindows(ships, from, to) {
  const out = new Map();
  for (const j of ships?.pilotJobs || []) {
    if (!(j.time >= from && j.time <= to) || !j.name || /^BARGE\b/i.test(j.name)) continue;
    const n = norm(j.name);
    const w = out.get(n) || { name: n, first: j.time, last: j.time };
    w.first = Math.min(w.first, j.time); w.last = Math.max(w.last, j.time);
    out.set(n, w);
  }
  return [...out.values()].map((w) => ({ name: w.name, from: Math.max(from, w.first - DAY), to: Math.min(to, w.last + DAY) }));
}

/**
 * The area the volunteer receiver covers: the harbour box (as in src/ais.js) cut down to the box
 * Open Waters gives for the station's own reports. Ship tracks have no source per report (the
 * ship's newest report, out at sea, says "aishub"), so only reports inside this area are kept:
 * the other feeds' receivers are in Maine and Nova Scotia and don't reach into the harbour (Dec 6
 * test: they heard nothing there; Dec 20: the station is the only receiver for 22 of its 26 boats).
 */
export function inHeardArea(station) {
  const b = station?.station?.bbox || station?.bbox;
  if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite)) return null;
  const [s, w, n, e] = [Math.max(HARBOUR[0], b[0]), Math.max(HARBOUR[1], b[1]), Math.min(HARBOUR[2], b[2]), Math.min(HARBOUR[3], b[3])];
  if (!(s < n && w < e)) return null;
  return (lon, lat) => lat >= s && lat <= n && lon >= w && lon <= e;
}

/** Keep only a track's reports that pass keep(lon, lat); null if none do. */
export function cutTrack(tr, keep) {
  const f = tr?.type === 'FeatureCollection' ? tr.features?.[0] : tr;
  const g = f?.geometry;
  const c = g?.type === 'Point' ? [g.coordinates] : g?.type === 'LineString' ? g.coordinates : [];
  const p = f?.properties || {};
  const idx = c.map((x, i) => i).filter((i) => keep(c[i][0], c[i][1]));
  if (!idx.length) return null;
  const pick = (a) => (Array.isArray(a) ? idx.map((i) => a[i]) : a);
  const props = { mmsi: p.mmsi, name: p.name, times: pick(p.times), sog: pick(p.sog), cog: pick(p.cog), heading: pick(p.heading), nav_status: pick(p.nav_status) };
  return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: idx.map((i) => c[i]) } };
}

/**
 * Look ships up by name (GET /v1/vessels?q=): the one whose name matches, a ship (50 m or more)
 * rather than a yacht of the same name, the most recently heard. -> [{ mmsi, props }]
 */
export async function findShips(get, names, skip = new Set()) {
  const out = [];
  for (const w of names) {
    const n = typeof w === 'string' ? w : w.name;
    if (skip.has(n)) continue;
    let r;
    try { r = await get(`/v1/vessels?q=${encodeURIComponent(n)}`); } catch (err) { console.warn(err.message); continue; }
    const hits = (r.features || []).map((f) => ({ mmsi: f.properties?.mmsi || f.id, props: f.properties || {} }))
      .filter((h) => h.mmsi && norm(h.props.name) === n && !(h.props.length < 50))
      .sort((a, b) => (Date.parse(b.props.seen) || 0) - (Date.parse(a.props.seen) || 0));
    if (hits[0]) out.push({ ...hits[0], name: n, from: w.from, to: w.to });
  }
  return out;
}

const PROPS = ['name', 'type', 'length', 'beam', 'to_bow', 'to_stern', 'to_port', 'to_starboard', 'callsign', 'flag', 'imo'];

/**
 * Ships the pilot board moved that aren't on the area list: their tracks from `from` to `to`
 * (or a name's own { name, from, to }), in 12-hour pieces, `interval` s apart at most, only what
 * the volunteer receiver heard. Stops starting new ships after budgetMs.
 * -> { left: [[mmsi, props]], tracks: [[mmsi, track]], tried: [names looked up] }
 */
export async function leftShips(get, names, { from, to, interval = 0, skip = new Set(), budgetMs = Infinity, log = console.log } = {}) {
  const started = Date.now();
  const left = []; const tracks = []; const tried = [];
  if (!names.length) return { left, tracks, tried };
  let keep;
  try { keep = inHeardArea(await get(`/v1/stations/${STATION}`)); } catch (err) { log(`station: ${err.message}`); }
  if (!keep) { log('No coverage area for the station: ships that left are skipped'); return { left, tracks, tried }; }
  const todo = names.filter((w) => !skip.has(typeof w === 'string' ? w : w.name));
  for (const w of todo) {
    if (Date.now() - started > budgetMs) break;
    const [hit] = await findShips(get, [w]);
    tried.push(typeof w === 'string' ? w : w.name);
    if (!hit) continue;
    const { mmsi, props } = hit;
    const [t0, t1] = [hit.from ?? from, hit.to ?? to];
    for (let a = t0; a < t1; a += 12 * 3600e3) {
      const b = Math.min(t1, a + 12 * 3600e3);
      try {
        const tr = cutTrack(await get(`/v1/vessels/${mmsi}/track?from=${new Date(a).toISOString()}&to=${new Date(b).toISOString()}&interval=${interval}&limit=1000`), keep);
        if (tr) tracks.push([mmsi, tr]);
      } catch (err) { log(err.message); }
    }
    if (!tracks.some(([m]) => m === mmsi)) continue;
    const p = { source: STATION };
    for (const k of PROPS) if (props[k] != null) p[k] = props[k];
    left.push([mmsi, p]);
  }
  log(`Ships that left: ${left.map(([, p]) => p.name).join(', ') || 'none'} (${tried.length} of ${todo.length} names looked up)`);
  return { left, tracks, tried };
}

export async function snapshot(prevShips = null) {
  const list = await get(`/v1/vessels?bbox=${HARBOUR.join(',')}&max_age=${HISTORY_H}h`);
  const to = new Date();
  const from = new Date(to - HISTORY_H * 3600e3);
  const details = [];
  const tracks = [];
  for (const f of list.features || []) {
    const mmsi = f.properties?.mmsi || f.id;
    if (!mmsi) continue;
    try { details.push([mmsi, (await get(`/v1/vessels/${mmsi}`)).properties || {}]); } catch (err) { console.warn(err.message); }
    try { tracks.push([mmsi, await get(`/v1/vessels/${mmsi}/track?from=${from.toISOString()}&to=${to.toISOString()}&interval=0&limit=1000`)]); } catch (err) { console.warn(err.message); }
  }
  // ships moved by the pilot board in the last day that have sailed off the list
  const onList = new Set((list.features || []).map((f) => norm(f.properties?.name)).filter(Boolean));
  for (const [, p] of details) if (p.name) onList.add(norm(p.name));
  const gone = await leftShips(get, pilotNames(prevShips, +from - 6 * 3600e3, +to), { from: +from, to: +to, skip: onList }).catch((err) => { console.warn(err.message); return { left: [], tracks: [] }; });
  tracks.push(...gone.tracks);
  return { at: to.toISOString(), list, details, tracks, left: gone.left };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] || 'ais.json';
  let prev = null;
  if (process.argv[3]) try { prev = JSON.parse(await readFile(process.argv[3], 'utf8')); } catch { /* no ships list yet */ }
  const s = await snapshot(prev);
  const json = JSON.stringify(s);
  await writeFile(out, json);
  // the ships that sailed, on their own: phones that reach Open Waters read only this small file
  const gone = new Set(s.left.map(([m]) => m));
  await writeFile(out.replace(/\.json$/, '') + '-left.json', JSON.stringify({ at: s.at, left: s.left, tracks: s.tracks.filter(([m]) => gone.has(m)) }));
  console.log(`AIS copy: ${s.list.features?.length || 0} vessels + ${s.left.length} that left, ${s.tracks.length} tracks, ${(json.length / 1e3).toFixed(0)} KB`);
}
