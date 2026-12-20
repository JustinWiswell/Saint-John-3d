// Live ship calls for Port Saint John, worked out from the free Open Waters AIS feed.
//
// The free feed has no receiver in Saint John itself (Dec 2026): it hears ships out in the
// Bay of Fundy and the Gulf of Maine, then loses them as they come in. So this keeps a memory
// of what it has heard (run every 15 minutes by .github/workflows/live-ships.yml) and applies
// a simple rule: a cargo ship or tanker heard heading for Saint John that then goes quiet is
// assumed to be in port, at a likely berth for its type, until it is heard leaving again or
// its usual stay is up. If a receiver in the harbour ever joins the feed, ships heard there
// count as in port directly.
//
// Usage: node scripts/live-ships.mjs <previous ships.json> <output ships.json>
// No key or account is needed. If the feed can't be reached, the previous state is kept and
// the app falls back to simulated ships once the data is more than a few hours old.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PAGE, parseAssignments, rememberJobs, callsFromJobs } from './pilot-calls.mjs';
import { callsFromTable, mergeWithPilot, sameShip } from './dpworld-schedule.mjs';
import { shipSize } from '../src/ship-info.js';
import { callsFromReport, mergeReport } from './port-report.mjs';

export const PORT = [45.255, -66.06];                 // Saint John harbour, by Partridge Island
export const AREA = [43.6, -68.0, 45.6, -64.4];       // minLat, minLon, maxLat, maxLon (7.2 sq°)
const FEED = 'https://ais.openwaters.io/v1/vessels';
const HOUR = 3600e3;
const KEEP_DAYS = 10;   // forget a ship this long after we last heard it
const MAX_FIXES = 24;

/** Distance in nautical miles and bearing in degrees from a to b ([lat, lon]). */
export function nm(a, b) {
  const k = Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
  const dy = (b[0] - a[0]) * 60;
  const dx = (b[1] - a[1]) * 60 * k;
  return { d: Math.hypot(dx, dy), brg: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 };
}
const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** 'yes' if the AIS destination is Saint John, 'no' if it names somewhere else, '' if blank. */
export function destination(text) {
  const t = String(text || '').toUpperCase().replace(/['’]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (/\bJOHNS\b|\bNL\b|NEWFOUNDLAND|CASJF|CA SJF/.test(t)) return 'no'; // St. John's, Newfoundland
  if (/SAINT ?JOHN|\bST ?JOHN\b|\bSJB\b|CASJB|\bSJ\b|\bSJNB\b/.test(t)) return 'yes';
  return 'no';
}

/** AIS ship types for tugs, towing, dredgers, pilot and port service craft (not berth calls). */
export function isServiceType(type) {
  const n = Number(type);
  return n === 31 || n === 32 || n === 33 || (n >= 50 && n <= 59);
}

/** cargo (ITU 70-79) or tanker (80-89); anything else (tugs, fishing, ferries, yachts) is skipped. */
export function kindOf(type) {
  const n = Number(type);
  if (n >= 70 && n <= 79) return 'cargo';
  if (n >= 80 && n <= 89) return 'tanker';
  return null;
}

const DWELL_H = { cargo: 40, tanker: 30 };

/**
 * One vessel's fixes -> its Saint John call, or null.
 * fixes: [[ms, lat, lon, sog, cog], ...] sorted by time.
 */
export function inferCall(v, now) {
  const kind = kindOf(v.type);
  if (!kind || !v.fixes?.length) return null;
  const dest = destination(v.dest);
  let call = null;
  for (const [t, lat, lon, sog, cog] of v.fixes) {
    const { d, brg } = nm([lat, lon], PORT);
    const moving = sog >= 3 && cog != null;
    if (d < 5 && sog < 2) {
      // heard in the harbour, stopped: in port now
      if (!call || call.depart < t) call = { arrive: t, depart: t, how: 'heard in the harbour' };
      call.depart = Math.max(call.depart, t + 6 * HOUR);
      call.heardIn = true;
      continue;
    }
    // A ship whose AIS destination is Saint John may still be on a lane that bends toward the
    // port (e.g. steering 055 off Grand Manan with the port at 015), so allow a wider angle.
    const towards = angle(cog, brg) <= (dest === 'yes' ? 75 : 35);
    if (moving && d < 160 && dest !== 'no' && towards
      && (!call || t >= call.depart || (!call.heardIn && t < call.arrive))) {
      // (a later fix on the way in refines the estimate; one after it has arrived doesn't)
      // heading for Saint John: due in after the rest of the run plus about an hour of pilotage
      const arrive = t + (d / Math.max(sog, 6)) * HOUR + HOUR;
      call = { arrive, depart: arrive + DWELL_H[kind] * HOUR, how: 'heard heading for Saint John', heardAt: [lat, lon], heard: t };
      continue;
    }
    if (call && moving && d < 80 && t > call.arrive - HOUR && angle(cog, (brg + 180) % 360) <= 50) {
      // heard leaving: it sailed about when it would have left the harbour
      call.depart = Math.max(call.arrive + HOUR, t - (d / Math.max(sog, 6)) * HOUR);
      call.left = true;
    }
  }
  if (!call) return null;
  if (call.depart < now - 6 * HOUR || call.arrive > now + 24 * HOUR) return null; // long gone, or not close yet
  if (call.arrive < now - 7 * 24 * HOUR) return null;
  return { mmsi: v.mmsi, name: v.name || `MMSI ${v.mmsi}`, kind, dest: v.dest || '', ...call };
}

/**
 * Booked ships heard out at sea on their way in: the arrival comes from where AIS heard the ship
 * and how fast it was going (inferCall: the rest of the run plus about an hour of pilotage), not
 * from a plan made days before. The stay keeps its booked length. Pilot-board times are firmer
 * still and are kept, and so are ships already in. Only a recent sighting (12 h) heading in, with
 * an arrival still ahead and within 3 days of the booking (else it's another voyage), counts.
 * The ship's own AIS ETA isn't used: crews type it by hand and it's often days or months old
 * (Dec 18: IRVING HAZELNUT "04-06", MARI GALAXY "12-16" while still at anchor on the 18th).
 */
export function aisArrivals(calls, vessels, now) {
  for (const c of calls) {
    if (c.pilot || c.open || !(c.arrive > now)) continue;
    const v = Object.values(vessels).find((x) => x.name && sameShip(x.name, c.name));
    // (its AIS destination often names the port after this one: LIVORNO EXPRESS said Montreal and
    // CMA CGM HOMERE New York on their way here, Dec 2026; the booking already says it's coming)
    const ais = v && inferCall({ ...v, dest: 'SAINT JOHN' }, now);
    if (!ais || ais.heardIn || !ais.heardAt || !(ais.heard > now - 12 * HOUR) || !(ais.arrive > now)) continue;
    if (Math.abs(ais.arrive - c.arrive) > 3 * 24 * HOUR) continue;
    const shift = ais.arrive - c.arrive;
    Object.assign(c, {
      arrive: ais.arrive, depart: c.depart + shift, booked: c.booked ?? c.arrive,
      etaFrom: 'ais', heardAt: ais.heardAt, heard: ais.heard,
    });
  }
  return calls;
}

/**
 * One visit, one berth: a ship's calls that follow on from each other (less than 3 hours
 * between, and not a pilot-booked shift to another berth) are joined into one stay. Two sources
 * can split a visit (DP World's times, the pilot board's sailing), and each piece could land at a
 * different berth, so the ship jumped berths in the middle of its stay (LIVORNO EXPRESS, Dec 12).
 */
export function joinVisits(calls, same = sameShip) {
  const out = [];
  for (const c of [...calls].sort((a, b) => a.arrive - b.arrive)) {
    const p = out.find((o) => same(o.name, c.name) && !c.shifted && c.arrive < o.depart + 3 * HOUR && o.arrive < c.depart);
    if (!p) { out.push({ ...c }); continue; }
    if (c.depart > p.depart) Object.assign(p, { depart: c.depart, open: c.open, how: p.how || c.how });
    if (!p.berth && c.berth) p.berth = c.berth;
  }
  return out;
}

/**
 * Put calls at berths: tankers at a tanker berth, cargo at the first free cargo, bulk or
 * container berth. One ship per berth at a time (with a 2-hour gap); a call that fits nowhere is left out.
 * wasAt(call) = the berth this visit had last time (the job runs every 15 minutes): a ship
 * keeps it for the whole stay instead of being re-placed each run.
 */
export function assignBerths(calls, berths, heard = () => false, wasAt = () => null, aisAt = () => null) {
  // a container ship only ever goes to the container terminal (it can't work cargo elsewhere)
  const order = { tanker: ['tanker'], cargo: ['cargo', 'bulk', 'container'], container: ['container'], bulk: ['bulk', 'cargo'] };
  const taken = new Map();
  const out = [];
  // ships heard in the harbour first (they're really here), then calls with a known berth
  // (pilot jobs), then the rest, each by arrival time
  // (ships already given a berth on an earlier run keep it, so they go first of all)
  const was = new Map(calls.map((c) => [c, wasAt(c)]));
  // (ships AIS heard lying at a berth go before all of those: that's where they really are)
  const moored = new Map(calls.map((c) => [c, aisAt(c)]));
  const sorted = [...calls].sort((a, b) => (!moored.get(a) - !moored.get(b)) || (!was.get(a) - !was.get(b)) || (heard(b.name) - heard(a.name)) || (!a.berth - !b.berth) || a.arrive - b.arrive);
  for (const c of sorted) {
    if (c.berth === 'skip') continue; // outside the map (Canaport, anchorage)
    const ok = new Set(berths.filter((b) => b.ships && b.ships !== 'cruise').map((b) => b.id));
    if (c.berth && !ok.has(c.berth)) continue; // cruise berths: the cruise schedule shows those
    const kindOfBerth = (id) => berths.find((b) => b.id === id)?.ships;
    // the berth it had: kept if it's the same sort of berth as the one the pilot board names
    // (the board says only "Berth 8" for both container berths)
    const prevId = was.get(c);
    const keep = prevId && ok.has(prevId) && (!c.berth || kindOfBerth(prevId) === kindOfBerth(c.berth)) ? [prevId] : [];
    // where AIS heard the ship lying still (Dec 13: CMA CGM HOMERE lay at the north container berth
    // while "Berth 8" and the last run's pick had it at the south one): that berth comes first
    const seen = moored.get(c);
    const here = seen && ok.has(seen) && (!c.berth || kindOfBerth(seen) === kindOfBerth(c.berth)) ? [seen] : [];
    const ids = [...here, ...keep, ...(c.berth ? [c.berth] : []), ...(order[c.kind] || order.cargo).flatMap((k) => berths.filter((b) => b.ships === k).map((b) => b.id))];
    const gap = 2 * HOUR;
    const id = ids.find((b) => !(taken.get(b) || []).some((o) => c.arrive < o.depart + gap && o.arrive < c.depart + gap));
    if (!id) continue;
    if (!taken.has(id)) taken.set(id, []);
    taken.get(id).push(c);
    out.push({ ...c, berth: id });
  }
  return out;
}

/**
 * The berth a vessel lay at between from and to (ms): the one nearest the middle of its still
 * reports (sog under 0.6 kn), if within within metres; else null. With only one or two still
 * reports it must be closer (150 m), so a ship slowing past a berth isn't put there.
 */
export function mooredAt(v, berths, from, to, within = 250) {
  const still = (v.fixes || []).filter(([t, , , sog]) => t >= from && t <= to && sog != null && sog < 0.6);
  if (!still.length) return null;
  if (still.length < 3) within = Math.min(within, 150);
  const med = (k) => { const o = still.map((f) => f[k]).sort((a, b) => a - b); return o[o.length >> 1]; };
  const lat = med(1); const lon = med(2);
  let best = null;
  for (const b of berths) {
    if (!b.ships || b.lat == null) continue;
    const d = Math.hypot((b.lat - lat) * 111132, (b.lon - lon) * 111320 * Math.cos((lat * Math.PI) / 180));
    if (d < within && (!best || d < best.d)) best = { id: b.id, d };
  }
  return best?.id || null;
}

/**
 * When a ship heard steaming away from Saint John (out in the Bay, after `since`) left the
 * harbour, as ms; null if it hasn't been heard leaving.
 */
export function leftAt(v, since) {
  for (const [t, lat, lon, sog, cog] of v.fixes || []) {
    if (t <= since + HOUR || !(sog >= 3) || cog == null) continue;
    const { d, brg } = nm([lat, lon], PORT);
    if (d >= 5 && d < 80 && angle(cog, (brg + 180) % 360) <= 50) return t - (d / Math.max(sog, 6)) * HOUR;
  }
  return null;
}

/** Fold a feed snapshot (GeoJSON features) into the remembered vessels. */
export function merge(vessels, features, now) {
  for (const f of features) {
    const p = f.properties || {};
    const mmsi = p.mmsi || f.id;
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!mmsi || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const v = vessels[mmsi] || (vessels[mmsi] = { mmsi, fixes: [] });
    for (const [k, key] of [['name', 'name'], ['type', 'type'], ['dest', 'destination'], ['source', 'source']]) {
      if (p[key] != null && p[key] !== '' && p[key] !== 0) v[k] = typeof p[key] === 'string' ? p[key].trim() : p[key];
    }
    const t = Date.parse(p.seen) || now;
    if (!v.fixes.some((x) => x[0] === t)) {
      v.fixes.push([t, +lat.toFixed(5), +lon.toFixed(5), p.sog ?? null, p.cog ?? null]);
      v.fixes.sort((a, b) => a[0] - b[0]);
      if (v.fixes.length > MAX_FIXES) v.fixes.splice(0, v.fixes.length - MAX_FIXES);
    }
  }
  for (const [id, v] of Object.entries(vessels)) {
    if (!v.fixes.length || v.fixes[v.fixes.length - 1][0] < now - KEEP_DAYS * 24 * HOUR) delete vessels[id];
  }
  return vessels;
}

/**
 * pilot: { jobs: parsed page rows, or null if the page couldn't be read; mapping: berth text -> id }.
 * Pilot jobs win: a ship on the pilot board isn't also placed from the AIS guess.
 */
export function buildState(prev, features, berths, now, ok = true, pilot = {}, dp = null, report = null, tracks = null) {
  const vessels = merge({ ...(prev.vessels || {}) }, ok ? features : [], now);
  const pilotOk = Array.isArray(pilot.jobs);
  const jobs = rememberJobs(prev.pilotJobs || [], pilotOk ? pilot.jobs : [], now);
  const kinds = {};
  for (const v of Object.values(vessels)) if (v.name && kindOf(v.type)) kinds[String(v.name).toUpperCase()] = kindOf(v.type);
  // DP World's container schedule: read every few hours, so keep the last good copy (up to 2 days)
  const dpworld = dp?.rows ? dp : prev.dpworld || null;
  const dpFresh = dpworld && now - Date.parse(dpworld.fetched) < 48 * HOUR;
  // the port's daily report: who is in port and where (kept up to 12 h if a read fails)
  const portReport = report?.current ? report : prev.portReport || null;
  const reportFresh = portReport && now - Date.parse(portReport.fetched) < 12 * HOUR;
  // every ship on DP World's list is a container ship (the terminal handles nothing else)
  const boxNames = dpworld?.rows ? callsFromTable(dpworld.rows).map((c) => c.name) : [];
  const isContainer = (n) => boxNames.some((b) => sameShip(b, n));
  const { calls: dpCalls, rest: pilotCalls } = mergeWithPilot(
    mergeReport(reportFresh ? callsFromReport(portReport, now, pilot.mapping || {}) : [], dpFresh ? callsFromTable(dpworld.rows) : []),
    callsFromJobs(jobs, now, { mapping: pilot.mapping || {}, kinds, isContainer }),
    now,
  );
  // a stay with no sailing booked ends when AIS hears the ship heading away out in the Bay
  // (NINGBO EXPRESS, Dec 12: its sailing never showed on the pilot board, so it stayed "in port")
  for (const c of [...dpCalls, ...pilotCalls]) {
    if (!c.open) continue;
    const v = Object.values(vessels).find((x) => x.name && sameShip(x.name, c.name));
    const left = v && leftAt(v, c.arrive);
    if (left) Object.assign(c, { depart: Math.max(c.arrive + HOUR, left), open: false, left: true });
  }
  aisArrivals([...dpCalls, ...pilotCalls], vessels, now);
  const known = [...dpCalls, ...pilotCalls].map((c) => c.name);
  const aisCalls = Object.values(vessels).map((v) => inferCall(v, now))
    .filter((c) => c && !known.some((n) => sameShip(n, c.name)));
  // heard in the harbour (within 5 nmi of the port) in the last day: really here
  const heardNames = Object.values(vessels)
    .filter((v) => v.name && v.fixes.some(([t, lat, lon]) => t > now - 24 * HOUR && nm([lat, lon], PORT).d < 5))
    .map((v) => v.name);
  const heard = (n) => heardNames.some((h) => sameShip(h, n));
  // the berth each visit had on the last run (same ship, overlapping times)
  // (earliest first; a pilot-booked shift only matches the shifted part of the stay)
  const prevCalls = (prev.calls || []).map((c) => ({ ...c, arrive: Date.parse(c.arrive), depart: Date.parse(c.depart) }))
    .sort((a, b) => a.arrive - b.arrive);
  const wasAt = (c) => prevCalls.find((p) => sameShip(p.name, c.name) && !!p.shifted === !!c.shifted
    && p.arrive < c.depart && c.arrive < p.depart + 3 * HOUR)?.berth || null;
  // tugs, supply boats and barges' towing tugs aren't berth calls: the harbour receiver draws them
  // where they really are (ATLANTIC LARCH, a tug on the port report as "Towing Barge" at Berth 7,
  // was given the container berth on Dec 13 and showed up as a container ship "sailing in 34 h")
  const service = (c) => /\bTOW(ING)?\b|\bTUG\b/i.test(c.cargo || '')
    || Object.values(vessels).some((v) => v.name && sameShip(v.name, c.name) && isServiceType(v.type));
  // the report's "expected" list can keep a ship after it has been and gone (LIVORNO EXPRESS,
  // due Dec 11, still listed on Dec 13 and pushed to "in an hour" each run): heard leaving since = gone
  const gone = (c) => c.report && !c.open && Number.isFinite(c.eta) && c.eta < now
    && Object.values(vessels).some((v) => v.name && sameShip(v.name, c.name) && leftAt(v, c.eta - 12 * HOUR));
  // (with the receiver's full tracks where we have them: this job only keeps one report a run, and
  // GitHub runs it every few hours at times, so MSC ZONDA III, lying at the north berth since 09:06Z
  // Dec 14, had one still report by the 10:02Z run and stayed at the south berth all day)
  const aisAt = (c) => {
    const v = Object.values(vessels).find((x) => x.name && sameShip(x.name, c.name));
    if (!v) return null;
    const more = tracks?.get(Number(v.mmsi)) || [];
    const fixes = more.length ? [...v.fixes, ...more].sort((a, b) => a[0] - b[0]) : v.fixes;
    return mooredAt({ fixes }, berths, c.arrive - 6 * HOUR, Math.min(now, c.depart + 6 * HOUR));
  };
  const calls = assignBerths(joinVisits([...dpCalls, ...pilotCalls, ...aisCalls]).filter((c) => c.depart > now - 6 * HOUR && !service(c) && !gone(c)), berths, heard, wasAt, aisAt).map((c) => ({
    ...c,
    arrive: new Date(c.arrive).toISOString(),
    depart: new Date(c.depart).toISOString(),
    heard: c.heard ? new Date(c.heard).toISOString() : undefined,
    booked: c.booked ? new Date(c.booked).toISOString() : undefined,
    // gross tonnage from the pilot board, so the app can size ships it has no dimensions for
    grt: c.grt || jobs.find((j) => j.grt && sameShip(j.name, c.name))?.grt || undefined,
  }));
  return {
    v: 1,
    updated: ok || pilotOk ? new Date(now).toISOString() : prev.updated || null,
    checked: new Date(now).toISOString(),
    feedOk: ok,
    pilotOk,
    dpworldFetched: dpworld?.fetched || null,
    reportFetched: portReport?.fetched || null,
    source: 'Port Saint John daily vessel report (sjport.com), DP World Saint John vessel & berth schedule (dpworld.com), Atlantic Pilotage Authority current assignments (atlanticpilotage.com) and Open Waters AIS (openwaters.io/ais)',
    note: 'Pilot times are real; berths for unrecognised berth numbers, and AIS-only in-port times, are estimates.',
    calls,
    pilotJobs: jobs,
    dpworld,
    portReport,
    vessels,
  };
}

/**
 * Ships the app has to size from tonnage or a default, because traffic.config.json's
 * harbour.shipSizes doesn't list them yet: a to-do list for adding their real length and beam.
 * Remembered for 60 days after last seen; dropped as soon as the table has them.
 */
export function sizesToLookUp(prevList = [], calls, known = {}, now = Date.now()) {
  const out = new Map();
  for (const n of prevList) {
    if (now - Date.parse(n.lastSeen) < 60 * 24 * HOUR && shipSize({ ship: n.name }, n.kind, known).from !== 'known') out.set(n.name, n);
  }
  for (const c of calls) {
    if (!c.name || shipSize({ ship: c.name }, c.kind, known).from === 'known') continue;
    const was = [...out.values()].find((n) => sameShip(n.name, c.name));
    const name = was?.name && was.name.length >= c.name.length ? was.name : c.name;
    if (was) out.delete(was.name);
    out.set(name, { name, kind: c.kind, grt: c.grt || was?.grt, firstSeen: was?.firstSeen || new Date(now).toISOString(), lastSeen: new Date(now).toISOString() });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The harbour receiver's tracks from scripts/ais-snapshot.mjs's ais.json, as
 * Map(mmsi -> [[t, lat, lon, sog, cog], ...]) like the remembered vessels' fixes.
 */
export function trackFixes(ais) {
  const out = new Map();
  for (const [mmsi, tr] of ais?.tracks || []) {
    const f = tr?.type === 'FeatureCollection' ? tr.features?.[0] : tr;
    const p = f?.properties || {};
    const g = f?.geometry;
    const c = g?.type === 'Point' ? [g.coordinates] : g?.coordinates || [];
    const fixes = [];
    c.forEach(([lon, lat], i) => {
      const t = Date.parse(p.times?.[i]);
      if (Number.isFinite(t) && Number.isFinite(lat) && Number.isFinite(lon)) fixes.push([t, lat, lon, p.sog?.[i] ?? null, p.cog?.[i] ?? null]);
    });
    if (fixes.length) out.set(Number(mmsi), fixes);
  }
  return out;
}

async function main([prevFile, outFile, dpFile, reportFile, aisFile]) {
  const prev = prevFile && existsSync(prevFile) ? JSON.parse(readFileSync(prevFile, 'utf8') || '{}') : {};
  const cfg = JSON.parse(readFileSync(new URL('../traffic.config.json', import.meta.url), 'utf8'));
  const berths = cfg.harbour.berths;
  let features = [];
  let ok = true;
  try {
    const res = await fetch(`${FEED}?bbox=${AREA.join(',')}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    features = (await res.json()).features || [];
  } catch (err) {
    ok = false;
    console.log(`Feed not reachable (${err.message}); keeping the previous state.`);
  }
  let jobs = null;
  try {
    const res = await fetch(PAGE, { headers: { 'User-Agent': 'Saint-John-3d-map (personal, non-commercial; reads every 15 min)' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    jobs = parseAssignments(await res.text());
    if (!jobs) throw new Error('Saint John table not found (page layout changed?)');
    console.log(`Pilot board: ${jobs.length} Saint John job(s).`);
    for (const j of jobs) console.log(`  ${j.move} ${j.name} · ${j.where} · ${new Date(j.time).toISOString()} · ${j.status}`);
  } catch (err) {
    jobs = null;
    console.log(`Pilot board not readable (${err.message}); keeping the remembered jobs.`);
  }
  let dp = null;
  if (dpFile && existsSync(dpFile)) {
    try { dp = JSON.parse(readFileSync(dpFile, 'utf8')); } catch { dp = null; }
  }
  let report = null;
  if (reportFile && existsSync(reportFile)) {
    try { report = JSON.parse(readFileSync(reportFile, 'utf8')); } catch { report = null; }
  }
  // the harbour receiver's last day of tracks (ais-snapshot.mjs, run just before): where ships lie
  let tracks = null;
  if (aisFile && existsSync(aisFile)) {
    try { tracks = trackFixes(JSON.parse(readFileSync(aisFile, 'utf8'))); } catch { tracks = null; }
  }
  const state = buildState(prev, features, berths, Date.now(), ok, { jobs, mapping: cfg.harbour.pilotBerths || {} }, dp, report, tracks);
  state.needsSize = sizesToLookUp(prev.needsSize, state.calls, cfg.harbour.shipSizes || {});
  if (state.needsSize.length) console.log(`Ships to look up (no real size in harbour.shipSizes yet): ${state.needsSize.map((n) => n.name).join(', ')}`);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(state));
  const sources = {};
  for (const f of features) { const s = String(f.properties?.source || '?').split(/[:/]/)[0]; sources[s] = (sources[s] || 0) + 1; }
  console.log(`Heard ${features.length} vessels now (${JSON.stringify(sources)}), remembering ${Object.keys(state.vessels).length}.`);
  for (const c of state.calls) console.log(`  ${c.name} (${c.kind}) at ${c.berth}${c.where ? ` [pilot: ${c.where}]` : ''}: ${c.arrive} -> ${c.depart} · ${c.how}`);
  if (!state.calls.length) console.log('  No ships worked out to be in port; the app shows simulated ships.');
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
