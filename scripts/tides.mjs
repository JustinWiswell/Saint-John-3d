// Real tides for Saint John harbour: the Canadian Hydrographic Service's official predictions for
// its Saint John tide station (00065), from the free IWLS web service (no key, no account).
// Licence: https://tides.gc.ca/en/licence-agreement (free use with credit).
//
// The app raises and lowers the harbour water with these, following the clock. Only real
// predictions are used: where they end, the clock stops (see src/tides.js).
//
// Output (tides.json): heights in centimetres above chart datum every `step` seconds from t0, and
// the predicted high and low waters. The app draws mean water level at 0 m, so a height on the
// map is (cm / 100 - mwl).
//
// CLI: node scripts/tides.mjs <out.json> [previous.json]
//   Reuses the previous file when it was made less than 20 hours ago and still reaches 45 days ahead.
import { makeRiver } from './river.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export const TIDES_API = 'https://api-iwls.dfo-mpo.gc.ca/api/v1';
export const TIDES_ATTRIBUTION = 'Tides: Canadian Hydrographic Service predictions, Saint John station 00065 (tides.gc.ca)';
export const STEP = 900; // 15 minutes
const DAY = 86400;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (s) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');

async function getJson(url, tries = 3) {
  for (let k = 1; ; k++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'saint-john-3d-build/0.1 (static site, tides once a day)' } });
      if (res.status === 429 && k < tries) { await sleep(5000 * k); continue; }
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (err) {
      if (k >= tries) throw err;
      await sleep(2000 * k);
    }
  }
}

/** [{eventDate, value}, ...] -> [[epoch s, metres], ...] sorted, without duplicates. */
export function toPoints(rows) {
  const out = [];
  for (const r of rows || []) {
    const t = Date.parse(r.eventDate) / 1000;
    if (Number.isFinite(t) && Number.isFinite(r.value)) out.push([t, r.value]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0]);
}

/**
 * Points -> heights on an even STEP grid (cm), from the first grid time at or after the first
 * point to the last at or before the last point. Gaps longer than 2 hours end the series there
 * (no bridging over missing predictions).
 */
export function resample(points, step = STEP) {
  if (points.length < 2) return null;
  const t0 = Math.ceil(points[0][0] / step) * step;
  let end = points[points.length - 1][0];
  for (let i = 1; i < points.length; i++) if (points[i][0] - points[i - 1][0] > 7200) { end = points[i - 1][0]; break; }
  const cm = [];
  let k = 0;
  for (let t = t0; t <= end; t += step) {
    while (k < points.length - 2 && points[k + 1][0] < t) k++;
    const [ta, a] = points[k];
    const [tb, b] = points[k + 1];
    const v = tb > ta ? a + ((b - a) * (t - ta)) / (tb - ta) : a;
    cm.push(Math.round(v * 100));
  }
  return cm.length >= 2 ? { t0, step, cm } : null;
}

/** High (H) and low (L) waters from the hi/lo predictions: [[epoch s, cm, 'H'|'L'], ...]. */
export function labelHiLo(points) {
  return points.map(([t, v], i) => {
    const prev = points[i - 1]?.[1];
    const next = points[i + 1]?.[1];
    const ref = prev ?? next;
    const high = prev != null && next != null ? v > prev && v > next : ref != null ? v > ref : v > 4.5;
    return [t, Math.round(v * 100), high ? 'H' : 'L'];
  });
}

/** Download predictions from `from` to `to` (epoch s), in chunks the service allows (under a month). */
export async function fetchTides({ code = '00065', from, to, log = console.log } = {}) {
  const [st] = await getJson(`${TIDES_API}/stations?code=${code}`);
  if (!st?.id) throw new Error(`station ${code} not found`);
  log(`Tides: station ${st.officialName || code} (${st.id})`);
  const series = async (kind) => {
    const rows = [];
    for (let a = from; a < to; a += 7 * DAY) {
      const b = Math.min(to, a + 7 * DAY);
      rows.push(...await getJson(`${TIDES_API}/stations/${st.id}/data?time-series-code=${kind}&from=${iso(a)}&to=${iso(b)}`));
      await sleep(2500); // the service allows 30 requests a minute
    }
    return toPoints(rows);
  };
  const wlp = await series('wlp');
  const grid = resample(wlp);
  if (!grid) throw new Error('no tide predictions returned');
  let hilo = [];
  try { hilo = labelHiLo(await series('wlp-hilo')); } catch (err) { log(`Tides: no high/low list (${err.message})`); }
  log(`Tides: ${grid.cm.length} heights from ${iso(grid.t0)} to ${iso(grid.t0 + (grid.cm.length - 1) * grid.step)}, ${hilo.length} highs and lows, range ${Math.min(...grid.cm) / 100}..${Math.max(...grid.cm) / 100} m above chart datum`);
  return { station: st.officialName || 'Saint John', code, ...grid, hilo };
}

/** Where a tides file's heights end (epoch s). */
export const tidesEnd = (t) => t.t0 + (t.cm.length - 1) * t.step;

/** Is a previous tides file good enough to keep (made recently, reaching far enough ahead)? */
export function stillFresh(prev, now, { maxAgeH = 20, aheadDays = 45 } = {}) {
  if (!prev?.cm?.length || !prev.made) return false;
  return now - Date.parse(prev.made) / 1000 < maxAgeH * 3600 && tidesEnd(prev) > now + aheadDays * DAY;
}

/**
 * Tides for the app: from `back` days ago to `ahead` days ahead, with the mean water level the map
 * is drawn at (metres above chart datum).
 */
export async function makeTides({ mwl, back = 40, ahead = 75, now = Math.floor(Date.now() / 1000), log } = {}) {
  const from = Math.floor((now - back * DAY) / DAY) * DAY;
  const to = Math.ceil((now + ahead * DAY) / DAY) * DAY;
  const t = await fetchTides({ from, to, log });
  return { made: new Date(now * 1000).toISOString(), source: TIDES_ATTRIBUTION, mwl, ...t };
}

// CLI (the live-data workflow)
if (import.meta.url === `file://${process.argv[1]}`) {
  const [out, prevFile] = process.argv.slice(2);
  const config = JSON.parse(await readFile(new URL('../map.config.json', import.meta.url), 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  let prev = null;
  if (prevFile) try { prev = JSON.parse(await readFile(prevFile, 'utf8')); } catch { /* none yet */ }
  let tides = prev;
  if (stillFresh(prev, now)) console.log(`Tides: keeping the copy made ${prev.made}`);
  else {
    try { tides = await makeTides({ mwl: config.tide.mwl, now }); } catch (err) {
      console.warn(`Tides: download failed (${err.message})${prev ? ', keeping the previous copy' : ''}`);
    }
  }
  if (tides) {
    // Refresh gauges on every live run, including when CHS predictions are reused.
    try { tides.river = await makeRiver(prev?.river, now); }
    catch (err) { console.warn('River update failed:', err.message); tides.river = prev?.river; }
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, JSON.stringify(tides));
  }
}
