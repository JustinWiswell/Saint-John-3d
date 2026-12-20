// A copy of what the harbour AIS receiver heard in the last day (from the free Open Waters AIS
// service), saved every 15 minutes by .github/workflows/live-ships.yml and served from the map's
// own site as live/ais.json. Phones that can reach Open Waters still ask it directly every 10 s
// (src/ais.js); phones on strict work networks that turn away outside sites read this copy instead.
//
// Usage: node scripts/ais-snapshot.mjs out/ais.json
// Shape: { at, list: <GET /v1/vessels?bbox&max_age=24h>, details: [[mmsi, properties], ...],
//          tracks: [[mmsi, <GET /v1/vessels/{mmsi}/track>], ...] } (the same JSON the app reads
//          live; pairs keep each mmsi exactly as the list gives it).

import { writeFile } from 'node:fs/promises';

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

export async function snapshot() {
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
  return { at: to.toISOString(), list, details, tracks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] || 'ais.json';
  const s = await snapshot();
  const json = JSON.stringify(s);
  await writeFile(out, json);
  console.log(`AIS copy: ${s.list.features?.length || 0} vessels, ${s.tracks.length} tracks, ${(json.length / 1e3).toFixed(0)} KB`);
}
