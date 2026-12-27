// A rolling one-week log of what the harbour AIS receiver heard, so the time ribbon can go back
// past the last day (Justin, Dec 18: "maybe just a week, for testing purposes").
//
// Every 15 minutes .github/workflows/live-ships.yml saves the receiver's last day
// (scripts/ais-snapshot.mjs -> out/ais.json). This adds that day's reports to one file per UTC day
// on the map's own site (live/log/YYYY-MM-DD.json) and drops days older than a week. The app
// fetches those files only when the clock is moved back past what it already has (src/ais.js).
// Runs overlap (each snapshot covers 24 h), so a boat whose day track was cut at 1000 reports
// still ends up with every report in the log.
//
// Licence (https://openwaters.io/ais/faq/license/): single reports from volunteer receivers are
// CC0, the collection is the Open Waters AIS volunteer database under ODbL 1.0. So: keep only
// boats whose reports come from a volunteer receiver (source "station:…", "udp:…", "peer:…"),
// never other feeds (AISHub forbids passing tracks on); keep each boat's source; publish the log
// with the ODbL notice (README.md here and in the app's Data sources).
//
// Until the previous index.json says "backfilled", each run also spends up to 4 minutes asking
// Open Waters for the week before (newest first, as far back as it keeps tracks), so the log
// doesn't start empty.
//
// Ships that came and went between runs aren't on the area list any more (only boats whose newest
// report is in the harbour are), so the snapshot also carries the ships the pilot board moved
// (ais-snapshot.mjs leftShips), and the week from before that is filled in once (leftFilled).
//
// Usage: node scripts/ais-log.mjs out/ais.json <previous log dir> <output log dir> [previous ships.json]
// Day file: { day, credit, licence, vessels: [{ mmsi, source, name, type, length, beam, to_bow,
//   to_stern, to_port, to_starboard, fixes: [[seconds after 00:00 UTC, lon, lat, sog, cog, heading], ...] }] }
// index.json: { days: [...oldest first], from, to (ms), credit, licence }

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const KEEP_DAYS = 7;
export const CREDIT = 'Contains information from the Open Waters AIS volunteer database (https://openwaters.io/ais/), available under the Open Database License (ODbL) 1.0.';
export const LICENCE = 'https://opendatacommons.org/licenses/odbl/1-0/';
const DAY = 86400e3;
const PROPS = ['name', 'type', 'length', 'beam', 'to_bow', 'to_stern', 'to_port', 'to_starboard'];
// keep in step with HARBOUR in src/ais.js: [minLat, minLon, maxLat, maxLon]
const HARBOUR = [45.15, -66.25, 45.32, -65.95];

/** A volunteer receiver (a station, a UDP feeder or a peer), not another feed. */
export function volunteer(source) {
  return typeof source === 'string' && /^(?:station|udp|peer):\S+$/.test(source);
}

const num = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const r5 = (v) => Math.round(v * 1e5) / 1e5; // about a metre
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Every report in a snapshot from a volunteer receiver, by boat:
 * Map mmsi -> { props, fixes: [{ t (ms), lon, lat, sog, cog, hdg }] }.
 */
export function reports(snapshot) {
  const out = new Map();
  const details = new Map((snapshot?.details || []).map(([m, p]) => [String(m), p || {}]));
  const inside = (lon, lat) => lat >= HARBOUR[0] && lat <= HARBOUR[2] && lon >= HARBOUR[1] && lon <= HARBOUR[3];
  const boat = (m, p) => {
    let b = out.get(m);
    if (!b) { b = { props: {}, fixes: [] }; out.set(m, b); }
    for (const k of ['source', ...PROPS]) if (b.props[k] == null && p?.[k] != null && p[k] !== '' && p[k] !== 0) b.props[k] = p[k];
    return b;
  };
  const add = (b, t, lon, lat, sog, cog, hdg) => {
    if (!(t > 0) || !Number.isFinite(lon) || !Number.isFinite(lat) || !inside(lon, lat)) return;
    b.fixes.push({ t, lon, lat, sog: num(sog), cog: num(cog), hdg: num(hdg) });
  };
  const listed = new Map();
  for (const f of snapshot?.list?.features || []) {
    const p = f.properties || {};
    const m = String(p.mmsi || f.id || '');
    if (/^\d{9}$/.test(m)) listed.set(m, f);
  }
  for (const [m, f] of listed) {
    const p = f.properties || {};
    const d = details.get(m) || {};
    // a track has no source per report: the boat counts as heard by a volunteer receiver only if
    // its newest report says so (in the harbour that is the Uptown Saint John station)
    const source = p.source || d.source;
    if (!volunteer(source)) continue;
    const b = boat(m, { ...d, ...p, source });
    const [lon, lat] = f.geometry?.coordinates || [];
    add(b, Date.parse(p.seen), lon, lat, p.sog, p.cog, p.heading);
  }
  // ships that sailed off the area list (scripts/ais-snapshot.mjs leftShips): their tracks are
  // already cut to what the volunteer receiver heard, and say so in their source
  for (const [mm, p] of snapshot?.left || []) {
    const m = String(mm);
    if (!/^\d{9}$/.test(m) || out.has(m) || !volunteer(p?.source)) continue;
    boat(m, p);
  }
  for (const [mm, tr] of snapshot?.tracks || []) {
    const m = String(mm);
    const b = out.get(m);
    if (!b) continue;
    const fs = tr?.type === 'FeatureCollection' ? tr.features : [tr];
    for (const f of fs || []) {
      const p = f?.properties || {};
      const g = f?.geometry;
      const c = g?.type === 'Point' ? [g.coordinates] : g?.type === 'LineString' ? g.coordinates : [];
      c.forEach(([lon, lat], i) => add(b, Date.parse(p.times?.[i]), lon, lat, p.sog?.[i], p.cog?.[i], p.heading?.[i]));
    }
  }
  return out;
}

/**
 * Time order, no repeats, and thinned so a week stays small: a moving boat at most one report
 * every 10 s, one lying still (under 0.6 kn, as src/ais.js counts it) one a minute.
 */
export function thin(fixes) {
  const a = [...fixes].sort((p, q) => p.t - q.t);
  const out = [];
  for (const f of a) {
    const last = out[out.length - 1];
    if (last && f.t === last.t) continue;
    const still = (f.sog ?? 0) < 0.6 && (last?.sog ?? 0) < 0.6;
    if (last && f.t - last.t < (still ? 60e3 : 10e3)) continue;
    out.push(f);
  }
  return out;
}

/** A day file -> Map mmsi -> { props, fixes } (times back to ms). */
export function readDay(file) {
  const out = new Map();
  const t0 = Date.parse(`${file.day}T00:00:00Z`);
  for (const v of file.vessels || []) {
    const props = {};
    for (const k of ['source', ...PROPS]) if (v[k] != null) props[k] = v[k];
    out.set(String(v.mmsi), { props, fixes: (v.fixes || []).map(([s, lon, lat, sog, cog, hdg]) => ({ t: t0 + s * 1000, lon, lat, sog, cog, hdg })) });
  }
  return out;
}

/** Two Map mmsi -> { props, fixes } of one day, together. */
export function mergeBoats(a, b) {
  const out = new Map(a);
  for (const [m, x] of b) {
    const y = out.get(m);
    out.set(m, y ? { props: { ...x.props, ...y.props }, fixes: [...y.fixes, ...x.fixes] } : x);
  }
  return out;
}

/** Map mmsi -> { props, fixes } for one UTC day -> the day file. */
export function writeDay(day, boats) {
  const t0 = Date.parse(`${day}T00:00:00Z`);
  const vessels = [];
  for (const [mmsi, b] of [...boats].sort((p, q) => p[0].localeCompare(q[0]))) {
    const fixes = thin(b.fixes).map((f) => [Math.round((f.t - t0) / 1000), r5(f.lon), r5(f.lat), f.sog, f.cog, f.hdg]);
    if (fixes.length) vessels.push({ mmsi, ...b.props, fixes });
  }
  return { day, credit: CREDIT, licence: LICENCE, vessels };
}

/**
 * Previous day files (Map day -> file) + a new snapshot -> the new day files (Map day -> file),
 * the last `keep` UTC days up to now only.
 */
export function mergeLog(prevDays, snapshot, now = Date.now(), keep = KEEP_DAYS) {
  const first = dayOf(now - keep * DAY);
  const days = new Map(); // day -> Map mmsi -> { props, fixes }
  const into = (day, m, b) => {
    if (!days.has(day)) days.set(day, new Map());
    const d = days.get(day);
    let x = d.get(m);
    if (!x) { x = { props: {}, fixes: [] }; d.set(m, x); }
    for (const [k, v] of Object.entries(b.props)) if (x.props[k] == null) x.props[k] = v;
    return x;
  };
  for (const [day, file] of prevDays) {
    if (day < first) continue;
    for (const [m, b] of readDay(file)) into(day, m, b).fixes.push(...b.fixes);
  }
  for (const [m, b] of reports(snapshot)) {
    for (const f of b.fixes) {
      if (f.t > now + 60e3) continue;
      const day = dayOf(f.t);
      if (day < first) continue;
      into(day, m, b).fixes.push(f);
    }
  }
  const out = new Map();
  for (const day of [...days.keys()].sort()) {
    const file = writeDay(day, days.get(day));
    if (file.vessels.length) out.set(day, file);
  }
  return out;
}

export function indexOf(days) {
  let from = Infinity; let to = -Infinity;
  for (const [day, file] of days) {
    const t0 = Date.parse(`${day}T00:00:00Z`);
    for (const v of file.vessels) {
      from = Math.min(from, t0 + v.fixes[0][0] * 1000);
      to = Math.max(to, t0 + v.fixes[v.fixes.length - 1][0] * 1000);
    }
  }
  return { days: [...days.keys()], from: from < Infinity ? from : null, to: to > -Infinity ? to : null, credit: CREDIT, licence: LICENCE };
}

/**
 * The week before the last day, from Open Waters itself, a few minutes per run so the job stays
 * short: 12-hour pieces from `until` backwards (newest first), each piece the tracks of every boat
 * heard in the harbour in the week, one report a minute at most (a track answer keeps only its
 * newest 1000 reports). get(path) -> JSON.
 * Returns { snapshot (shaped for mergeLog), until (ms: pieces before this still to do), done }.
 * The first try (Dec 18) asked for every piece in one go and ran past the job's 20 minutes.
 */
export async function backfill(get, { now = Date.now(), keep = KEEP_DAYS, until = now - DAY, budgetMs = 4 * 60e3, log = console.log } = {}) {
  const started = Date.now();
  const list = await get(`/v1/vessels?bbox=${HARBOUR.join(',')}&max_age=${keep * 24}h`);
  const boats = (list.features || []).map((f) => f.properties || {})
    .filter((p) => (p.mmsi) && volunteer(p.source) && Date.parse(p.seen) > now - keep * DAY)
    .map((p) => p.mmsi);
  const tracks = [];
  const oldest = now - keep * DAY;
  let failed = 0; let pieces = 0;
  while (until > oldest && Date.now() - started < budgetMs) {
    const a = Math.max(oldest, until - DAY / 2);
    for (const m of boats) {
      try {
        tracks.push([m, await get(`/v1/vessels/${m}/track?from=${new Date(a).toISOString()}&to=${new Date(until).toISOString()}&interval=60&limit=1000`)]);
      } catch (err) { failed++; if (failed < 5) log(`backfill ${m}: ${err.message}`); }
    }
    until = a;
    pieces++;
  }
  const done = until <= oldest;
  log(`AIS log backfill: ${boats.length} boats, ${pieces} half-day pieces, back to ${new Date(until).toISOString()}${done ? ' (done)' : ''}, ${failed} requests failed, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  return { snapshot: { at: new Date(now).toISOString(), list, details: [], tracks }, until, done };
}

const README = `A rolling one-week log of the boats the "Uptown Saint John" AIS receiver heard in Saint John
harbour, one file per UTC day, rewritten every 15 minutes by .github/workflows/live-ships.yml
(scripts/ais-log.mjs) for the Saint John Digital Twin's time ribbon. Not for navigation.

${CREDIT}
${LICENCE}

Changes from the source: only boats heard by volunteer receivers inside the harbour area
(45.15..45.32 N, 66.25..65.95 W); for ships that have sailed on, only their reports inside the
area the Uptown Saint John receiver covers; coordinates rounded to 5 decimals; at most one report every
10 s per moving boat and one a minute per boat lying still; days older than a week dropped.
This log is itself available under the ODbL 1.0.
`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const [snapFile, prevDir, outDir, shipsFile] = process.argv.slice(2);
  if (!snapFile || !outDir) throw new Error('usage: node scripts/ais-log.mjs out/ais.json <previous log dir> <output log dir> [previous ships.json]');
  const snapshot = JSON.parse(await readFile(snapFile, 'utf8'));
  const at = Date.parse(snapshot.at);
  if (!(at > Date.now() - DAY)) throw new Error('AIS copy missing or more than a day old');
  const prev = new Map();
  if (prevDir) {
    let names = [];
    try { names = await readdir(prevDir); } catch { /* the first run */ }
    for (const n of names) {
      if (!/^\d{4}-\d\d-\d\d\.json$/.test(n)) continue;
      try { prev.set(n.slice(0, 10), JSON.parse(await readFile(join(prevDir, n), 'utf8'))); } catch (err) { console.warn(`${n}: ${err.message}`); }
    }
  }
  let prevIndex = null;
  try { prevIndex = JSON.parse(await readFile(join(prevDir, 'index.json'), 'utf8')); } catch { /* the first run */ }
  // the week before, a few minutes a run until it reaches a week back (or Open Waters' own start)
  let backfilled = !!prevIndex?.backfilled;
  let backfillUntil = prevIndex?.backfillUntil;
  if (!backfilled && prevDir) {
    try {
      const { get } = await import('./ais-snapshot.mjs');
      const week = await backfill(get, backfillUntil > 0 ? { until: backfillUntil } : {});
      // as if it were an earlier run's log
      for (const [day, file] of mergeLog(new Map(), week.snapshot)) {
        const had = prev.get(day);
        prev.set(day, had ? writeDay(day, mergeBoats(readDay(had), readDay(file))) : file);
      }
      backfilled = week.done;
      backfillUntil = week.until;
    } catch (err) { console.warn(`AIS log backfill failed (${err.message}); trying again next run`); }
  }
  // once: ships the pilot board moved this week that sailed before the log could catch them (the
  // week was first filled from the boats still in the harbour, so only tugs and ships lying here
  // made it in). A few minutes a run until every name has been looked up.
  let leftFilled = !!prevIndex?.leftFilled;
  let leftTried = prevIndex?.leftTried || [];
  if (!leftFilled && backfilled && shipsFile) {
    try {
      const ships = JSON.parse(await readFile(shipsFile, 'utf8'));
      const { get, leftShips, pilotWindows, norm } = await import('./ais-snapshot.mjs');
      const inLog = new Set();
      for (const file of prev.values()) for (const v of file.vessels || []) if (v.name && (v.length || 0) >= 50) inLog.add(norm(v.name));
      const now = Date.now();
      const names = pilotWindows(ships, now - KEEP_DAYS * DAY, now);
      const skip = new Set([...leftTried, ...inLog]);
      const got = await leftShips(get, names, { interval: 60, skip, budgetMs: 4 * 60e3 });
      for (const [day, file] of mergeLog(new Map(), { left: got.left, tracks: got.tracks })) {
        const had = prev.get(day);
        prev.set(day, had ? writeDay(day, mergeBoats(readDay(had), readDay(file))) : file);
      }
      leftTried = [...new Set([...leftTried, ...got.tried])];
      leftFilled = names.every((w) => skip.has(w.name) || leftTried.includes(w.name));
    } catch (err) { console.warn(`AIS log: ships that left not filled in (${err.message}); trying again next run`); }
  }
  const days = mergeLog(prev, snapshot);
  await mkdir(outDir, { recursive: true });
  let bytes = 0;
  for (const [day, file] of days) {
    const json = JSON.stringify(file);
    bytes += json.length;
    await writeFile(join(outDir, `${day}.json`), json);
  }
  const index = { ...indexOf(days), backfilled, ...(backfilled ? {} : { backfillUntil }), leftFilled, ...(leftFilled ? {} : { leftTried }) };
  // while the week is still being filled in, the clock goes back only as far as the filled part
  // (a boat last heard days ago leaves one report there, with nothing around it yet)
  if (!backfilled && backfillUntil > index.from) index.from = Math.min(backfillUntil, index.to);
  await writeFile(join(outDir, 'index.json'), JSON.stringify(index));
  await writeFile(join(outDir, 'README.md'), README);
  console.log(`AIS log: ${index.days.length} days (${index.days[0] || '-'} to ${index.days.at(-1) || '-'}), ${(bytes / 1e3).toFixed(0)} KB`);
}
