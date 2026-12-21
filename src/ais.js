// Real boats in Saint John harbour from AIS, read straight from the free Open Waters AIS service
// (https://openwaters.io/ais/), which a volunteer receiver in uptown Saint John feeds since
// Dec 11 2026 ("Uptown Saint John" station). No key, no account: the phone asks Open Waters
// directly (it allows any web page to). Personal, non-commercial use; credit shown on screen.
//
// On load: every vessel heard in the harbour in the last day, with its track (so the time lever
// can replay where it really was). Then a fresh look every 10 seconds while the page is open.
// Positions between reports are drawn in a straight line between them; past the newest report a
// moving boat carries on at its reported speed for up to a minute (AIS reports come every few
// seconds to a few minutes), so live boats glide instead of jumping.

import { liveUrls, fetchFirst } from './live-data.js';

export const AIS_API = 'https://ais.openwaters.io';
export const AIS_CREDIT = { text: 'Open Waters AIS', href: 'https://openwaters.io/ais/' };
export const STATION = 'station:ed25519:-nO9mHp9kQbgSTEwwXDxwBNnoWhGA_fRhuJVESqGjAU';
export const STATION_PAGE = `https://openwaters.io/ais/stations/${STATION}`;
/** Harbour, Courtenay Bay and the approach past Partridge Island: [minLat, minLon, maxLat, maxLon]. */
export const HARBOUR = [45.15, -66.25, 45.32, -65.95];
const HISTORY_H = 24;
const SNAPSHOT_MS = 5 * 60e3; // the site's copy is refreshed every 15 minutes
const POLL_MS = 10000;
const GAP_MS = 700; // between requests to Open Waters: about 85 a minute, under its 120
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60e3;
const DAY = 86400e3;
const LOG_KEEP = 8 * DAY; // the week log (live/log/, scripts/ais-log.mjs) and a bit

/** ITU ship type -> the model the map draws, and a plain name. */
export function aisKind(type) {
  const n = Number(type) || 0;
  if (n === 31 || n === 32 || n === 52) return { kind: 'tug', label: 'Tug' };
  if (n === 50) return { kind: 'boat', label: 'Pilot boat', style: 'pilot', colour: 0xe0662a };
  if (n === 51) return { kind: 'boat', label: 'Search and rescue', style: 'patrol', colour: 0xc62828 };
  if (n === 53) return { kind: 'boat', label: 'Port tender', style: 'launch', colour: 0x2b4c7e };
  if (n === 54) return { kind: 'boat', label: 'Anti-pollution vessel', style: 'work', colour: 0x2e7d32 };
  if (n === 55) return { kind: 'boat', label: 'Law enforcement', style: 'patrol', colour: 0x263238 };
  if (n === 33) return { kind: 'boat', label: 'Dredger', style: 'work', colour: 0x8d6e63 };
  if (n === 30) return { kind: 'boat', label: 'Fishing boat', style: 'fishing', colour: 0x546e7a };
  if (n === 36 || n === 37) return { kind: 'boat', label: n === 36 ? 'Sailboat' : 'Pleasure craft', style: n === 36 ? 'sail' : 'pleasure', colour: 0xf2f2f0 };
  if (n >= 60 && n <= 69) return { kind: 'ferry', label: 'Passenger ship' };
  if (n >= 70 && n <= 79) return { kind: 'cargo', label: 'Cargo ship' };
  if (n >= 80 && n <= 89) return { kind: 'tanker', label: 'Tanker' };
  return { kind: 'boat', label: 'Vessel', style: 'work', colour: 0x6b6f76 };
}

const num = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
/** AIS sends 511 for "no heading" and 360 for "no course". */
const hdgOf = (h) => { const n = num(h); return n == null || n >= 360 ? null : n; };
const cogOf = (c) => { const n = num(c); return n == null || n >= 360 ? null : n; };

/** Shortest-way blend between two compass headings (degrees). */
function mixDeg(a, b, u) {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * u + 360) % 360;
}

export class HarbourAis {
  /** origin: map.json origin ({ lat, lon, mLat, mLon }), to turn lat/lon into map metres. */
  constructor(origin, { fetchImpl } = {}) {
    this.origin = origin;
    this.vessels = new Map(); // mmsi -> vessel
    this.fetch = fetchImpl || ((u) => fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(15000) }));
    this.ok = false;
    this.lastPoll = 0;
    this.listeners = new Set();
    this.log = null; // index of the week log on the site: { days, from, to }
    this.loadedFrom = Date.now() - HISTORY_H * 3600e3; // reports older than this come from the log
    this.logDays = new Set(); // days fetched or being fetched
  }

  /**
   * The week log the site keeps (live/log/, written every 15 minutes by scripts/ais-log.mjs):
   * only its small index on load, so the clock knows how far back it can go. A day's reports are
   * fetched when the clock is moved back to it (see covers -> loadLog).
   */
  async startLog(urls = liveUrls('log/index.json').slice(0, 1)) { // only on the site, not the live-data branch
    const idx = await fetchFirst(urls, { cache: 'no-cache' }, 15000).catch(() => null);
    if (!idx?.days?.length || !(idx.from > 0)) return;
    this.log = idx;
    this.logUrls = urls;
    this.emit();
  }

  /** Fetch the log's days from time t up to what is already loaded, newest first. */
  async loadLog(t, base = this.logUrls) {
    if (!this.log || this.logLoading) return;
    const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
    const want = this.log.days.filter((d) => d >= dayOf(t) && d <= dayOf(this.loadedFrom) && !this.logDays.has(d)).reverse();
    if (!want.length) return;
    this.logLoading = true;
    try {
      for (const d of want) {
        this.logDays.add(d);
        const file = await fetchFirst(base.map((u) => u.replace(/index\.json$/, `${d}.json`)), { cache: 'no-cache' }, 20000).catch(() => null);
        if (file) this.absorbDay(file);
        this.loadedFrom = Math.min(this.loadedFrom, Date.parse(`${d}T00:00:00Z`));
        this.emit();
      }
    } finally { this.logLoading = false; }
  }

  /** One day of the log: { day, vessels: [{ mmsi, name, …, fixes: [[s, lon, lat, sog, cog, hdg]] }] }. */
  absorbDay(file) {
    const t0 = Date.parse(`${file.day}T00:00:00Z`);
    for (const r of file.vessels || []) {
      const m = Number(r.mmsi);
      const v = this.vessel(this.vessels.has(m) ? m : this.vessels.has(String(r.mmsi)) ? String(r.mmsi) : m, r);
      for (const [s, lon, lat, sog, cog, hdg] of r.fixes || []) this.addFix(v, t0 + s * 1000, lat, lon, sog, cog, hdg);
    }
  }

  xz(lat, lon) {
    const o = this.origin;
    return [(lon - o.lon) * o.mLon, -(lat - o.lat) * o.mLat];
  }

  /**
   * One request to Open Waters, spaced out (it answers at most 120 requests a minute per phone,
   * and refuses the rest with 429 "too many requests"): at least GAP_MS apart, and a refused one
   * is asked again after a pause. Loading the day's tracks of 20 boats in a rush got about half
   * of them refused, so those boats had no history: CMA CGM HOMERE, turned off the north berth by
   * two tugs at 2:51 PM on Dec 13, wasn't drawn when the clock was moved back to it.
   */
  async getJson(path, tries = 4) {
    for (let k = 0; ; k++) {
      const wait = (this.nextAt || 0) - Date.now();
      this.nextAt = Math.max(Date.now(), this.nextAt || 0) + GAP_MS;
      if (wait > 0) await sleep(wait);
      const res = await this.fetch(AIS_API + path);
      if (res.ok) return res.json();
      if (res.status !== 429 || k >= tries - 1) throw new Error(`HTTP ${res.status}`);
      const after = Number(res.headers?.get?.('retry-after'));
      const pause = (after > 0 ? after * 1000 : 5000 * 2 ** k);
      this.nextAt = Math.max(this.nextAt, Date.now() + pause);
    }
  }

  /** Load the last day and start listening. Resolves true if Open Waters answered. */
  async start() {
    try {
      const list = await this.getJson(`/v1/vessels?bbox=${HARBOUR.join(',')}&max_age=${HISTORY_H}h`);
      for (const f of list.features || []) this.absorb(f);
      this.ok = true;
    } catch (err) {
      console.warn('Open Waters AIS not reachable, using the map site\u2019s copy', err);
      const ok = await this.startSnapshot();
      if (ok) this.startLog();
      return ok;
    }
    this.emit();
    this.startLog();
    // tracks for the time lever, one request at a time (see getJson), ships before small boats
    const big = (v) => (v.length || 0) >= 50 || (Number(v.type) >= 60 && Number(v.type) < 90 && !(v.length < 50));
    const ids = [...this.vessels.values()].sort((a, b) => big(b) - big(a)).map((v) => v.mmsi);
    const missed = [];
    (async () => {
      for (const m of ids) {
        try { this.absorbTrack(m, await this.getJson(this.trackPath(m))); } catch { missed.push(m); }
        await this.details(m);
      }
      // still refused: the day's track from the copy on the map's own site, if it has it
      if (missed.length) {
        const s = await fetchFirst(liveUrls('ais.json'), { cache: 'no-cache' }, 15000).catch(() => null);
        for (const [m, t] of s?.tracks || []) if (missed.includes(m)) this.absorbTrack(m, t);
      }
      // ships that sailed in the last day: Open Waters' area list only has boats whose newest
      // report is in the harbour, so a ship the tugs turned off its berth this morning isn't on it
      // (the site keeps them apart from its copy, scripts/ais-snapshot.mjs)
      this.absorbLeft(await fetchFirst(liveUrls('ais-left.json').slice(0, 1), { cache: 'no-cache' }, 15000).catch(() => null));
      this.tracksLoaded = true;
      this.emit();
    })();
    this.timer = setInterval(() => { if (!document.hidden) this.poll(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - this.lastPoll > POLL_MS) this.poll(); });
    return true;
  }

  /**
   * For phones that can't reach Open Waters (strict work networks turn away outside sites): the
   * copy of the last day that a GitHub Action saves on the map's own site every 15 minutes
   * (scripts/ais-snapshot.mjs), read again every 5 minutes. Same boats, just less live.
   */
  async startSnapshot(urls = liveUrls('ais.json')) {
    const read = async () => {
      this.lastPoll = Date.now();
      const s = await fetchFirst(urls, { cache: 'no-cache' }, 15000);
      if (!s?.list) return false;
      this.absorbSnapshot(s);
      return true;
    };
    if (!(await read())) return false;
    this.ok = true;
    this.snapshot = true;
    this.tracksLoaded = true;
    this.emit();
    this.timer = setInterval(() => { if (!document.hidden) read().catch(() => {}); }, SNAPSHOT_MS);
    return true;
  }

  absorbSnapshot(s) {
    for (const f of s.list.features || []) this.absorb(f);
    for (const [m, p] of s.details || []) this.vessel(m, p);
    for (const [m, p] of s.left || []) this.vessel(m, p);
    for (const [m, t] of s.tracks || []) this.absorbTrack(m, t);
    this.emit();
  }

  /** Ships in the site's copy that have sailed off Open Waters' area list (scripts/ais-snapshot.mjs). */
  absorbLeft(s) {
    const tracks = new Map();
    for (const [m, t] of s?.tracks || []) tracks.set(m, [...(tracks.get(m) || []), t]);
    let any = false;
    for (const [m, p] of s?.left || []) {
      if (this.vessels.has(m) || !tracks.has(m)) continue;
      this.vessel(m, p);
      for (const t of tracks.get(m)) this.absorbTrack(m, t);
      any = true;
    }
    if (any) this.emit();
  }

  /**
   * Name, type and size: the area list often leaves them out (AIS sends them in separate, rarer
   * messages), but the vessel's own record has them. Asked once per vessel.
   */
  async details(mmsi) {
    const v = this.vessels.get(mmsi);
    if (!v || v.detailsAsked || (v.name && v.type && v.length)) return;
    v.detailsAsked = true;
    try {
      const f = await this.getJson(`/v1/vessels/${mmsi}`);
      this.vessel(mmsi, f.properties || {});
      this.emit();
    } catch { /* drawn from what the reports say */ }
  }

  trackPath(mmsi) {
    const to = new Date();
    const from = new Date(to - HISTORY_H * 3600e3);
    return `/v1/vessels/${mmsi}/track?from=${from.toISOString()}&to=${to.toISOString()}&interval=0&limit=1000`;
  }

  async poll() {
    this.lastPoll = Date.now();
    try {
      const list = await this.getJson(`/v1/vessels?bbox=${HARBOUR.join(',')}&max_age=30m`);
      const fresh = [];
      for (const f of list.features || []) { if (!this.vessels.has(f.properties?.mmsi || f.id)) fresh.push(f.properties?.mmsi || f.id); this.absorb(f); }
      this.ok = true;
      // a boat new to the harbour: fetch the rest of its day's track too
      for (const m of fresh) this.details(m).then(() => this.getJson(this.trackPath(m))).then((t) => this.absorbTrack(m, t)).catch(() => {});
      if (fresh.length) this.emit();
    } catch {
      this.ok = false;
    }
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }

  vessel(mmsi, p = {}) {
    let v = this.vessels.get(mmsi);
    if (!v) { v = { mmsi, fixes: [] }; this.vessels.set(mmsi, v); }
    const set = (k, val) => { if (val != null && val !== '' && val !== 0) v[k] = typeof val === 'string' ? val.trim() : val; };
    set('name', p.name || p.particulars?.registered_name);
    set('type', p.type);
    set('dest', p.destination);
    set('source', p.source);
    set('callsign', p.callsign);
    set('flag', p.flag);
    set('draught', p.draught);
    const L = num(p.length) || (num(p.to_bow) || 0) + (num(p.to_stern) || 0);
    const B = num(p.beam) || (num(p.to_port) || 0) + (num(p.to_starboard) || 0);
    if (L > 2) v.length = L;
    if (B > 1) v.beam = B;
    // where the AIS antenna sits: the hull's middle is (bow - stern)/2 ahead of it
    if (num(p.to_bow) != null && num(p.to_stern) != null && p.to_bow + p.to_stern > 2) {
      v.ahead = (p.to_bow - p.to_stern) / 2;
      v.right = ((num(p.to_starboard) || 0) - (num(p.to_port) || 0)) / 2;
    }
    return v;
  }

  addFix(v, t, lat, lon, sog, cog, hdg) {
    if (!(t > 0) || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const [x, z] = this.xz(lat, lon);
    const f = { t, x, z, sog: num(sog), cog: cogOf(cog), hdg: hdgOf(hdg) };
    const a = v.fixes;
    if (!a.length || t > a[a.length - 1].t) a.push(f);
    else if (!a.some((q) => q.t === t)) { a.push(f); a.sort((p, q) => p.t - q.t); } else return;
    v.heard = Math.max(v.heard || 0, t);
    // keep a day and a bit (a week and a bit once the week log is in use)
    const cut = Date.now() - (this.log ? LOG_KEEP : (HISTORY_H + 2) * 3600e3);
    while (a.length > 2 && a[0].t < cut) a.shift();
  }

  /** A GeoJSON feature from /v1/vessels (the newest report of one vessel). */
  absorb(f) {
    const p = f.properties || {};
    const mmsi = p.mmsi || f.id;
    if (!mmsi) return;
    const v = this.vessel(mmsi, p);
    const [lon, lat] = f.geometry?.coordinates || [];
    this.addFix(v, Date.parse(p.seen), lat, lon, p.sog, p.cog, p.heading);
  }

  /** A track from /v1/vessels/{mmsi}/track: a line with times, speeds, courses and headings. */
  absorbTrack(mmsi, tr) {
    const f = tr?.type === 'FeatureCollection' ? tr.features?.[0] : tr;
    const p = f?.properties || {};
    // a track of one report comes back as a Point, not a LineString
    const g = f?.geometry;
    const c = g?.type === 'Point' ? [g.coordinates] : g?.coordinates || [];
    const times = p.times || [];
    const v = this.vessel(mmsi, { name: p.name });
    c.forEach(([lon, lat], i) => this.addFix(v, Date.parse(times[i]), lat, lon, p.sog?.[i], p.cog?.[i], p.heading?.[i]));
    this.emit();
  }

  /** Earliest moment we have any report for (ms), or null. */
  get first() {
    let t = this.log?.from ?? Infinity;
    for (const v of this.vessels.values()) if (v.fixes.length) t = Math.min(t, v.fixes[0].t);
    return t < Infinity ? t : null;
  }

  /** True if the receiver was hearing the harbour around time t (ms): real boats replace pretend ones. */
  covers(t) {
    const f = this.first;
    if (f == null || t < f) return false;
    // further back than the reports loaded so far: fetch those days of the week log
    // (and the day before, so the time ribbon's pins to the left of the clock are there too)
    if (this.log && t - DAY < this.loadedFrom) this.loadLog(Math.max(t - DAY, this.log.from));
    if (t > Date.now() + 5 * MIN) return false; // the future: no reports yet
    if (t >= Date.now() - 10 * MIN) return this.ok || Date.now() - this.newest() < 15 * MIN;
    return true;
  }

  newest() {
    let t = 0;
    for (const v of this.vessels.values()) t = Math.max(t, v.heard || 0);
    return t;
  }

  /**
   * Where vessel v was at time t (ms): { x, z, hdg (deg), sog, heard } with x, z at the middle of
   * the hull, or null if it wasn't being heard then.
   * Between two reports it moves in a straight line (if they're under 20 minutes apart; a boat
   * lying still is held for up to 2 hours between reports). After the last report a moving boat
   * carries on along its course for up to a minute, a still one stays put for up to 2 hours.
   */
  stateAt(v, t, { hold = false } = {}) {
    const a = v.fixes;
    if (!a.length || t < a[0].t - 30e3) return null;
    // the report at or before t
    let lo = 0; let hi = a.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid].t <= t) lo = mid; else hi = mid - 1; }
    const still = (f) => (f.sog ?? 0) < 0.6;
    // a boat lying still: its steadied spot, not each report's GPS scatter (see restSpot)
    const at = (i) => (a[i] && still(a[i]) ? restSpot(a, i) : a[i]);
    const p = at(lo);
    const q = at(lo + 1);
    let x; let z; let hdg; let sog = p.sog; let quiet = false;
    const dir = (f, g) => f.hdg ?? (g && Math.hypot(g.x - f.x, g.z - f.z) > 3 ? (Math.atan2(g.x - f.x, -(g.z - f.z)) * 180) / Math.PI : f.cog);
    if (t < p.t) { x = p.x; z = p.z; hdg = dir(p, q); }
    else if (q && q.t - p.t < (still(p) && still(q) ? 120 : 20) * MIN) {
      const u = (t - p.t) / (q.t - p.t);
      x = p.x + (q.x - p.x) * u;
      z = p.z + (q.z - p.z) * u;
      const h1 = dir(p, q);
      const h2 = q.hdg ?? q.cog ?? h1;
      hdg = h1 != null && h2 != null ? mixDeg(h1, h2, u) : h1 ?? h2;
      sog = p.sog != null && q.sog != null ? p.sog + (q.sog - p.sog) * u : p.sog;
    } else {
      const dt = t - p.t;
      const lost = still(p) ? dt > 120 * MIN : dt > 3 * MIN; // not heard since: gone quiet or out of range
      // a tug or small boat stays where it was last heard (Justin, Dec 12: "keep them where they
      // are at"); a ship disappears and its schedule takes over
      if (lost && !hold) return null;
      if (lost) quiet = true;
      x = p.x; z = p.z;
      hdg = p.hdg ?? p.cog ?? (lo > 0 ? dir(at(lo - 1), p) : null);
      if (!quiet && !still(p) && p.cog != null && p.sog != null) {
        const s = Math.min(dt, 60e3) / 1000 * p.sog * 0.5144; // knots -> m/s, at most a minute ahead
        const r = (p.cog * Math.PI) / 180;
        x += Math.sin(r) * s;
        z -= Math.cos(r) * s;
      }
    }
    if (hdg == null && v.lastHdg != null) hdg = v.lastHdg;
    if (hdg != null) v.lastHdg = hdg;
    // antenna -> middle of the hull
    if (v.ahead || v.right) {
      const r = ((hdg ?? 0) * Math.PI) / 180;
      x += Math.sin(r) * (v.ahead || 0) + Math.cos(r) * (v.right || 0);
      z += -Math.cos(r) * (v.ahead || 0) + Math.sin(r) * (v.right || 0);
    }
    // quiet: not heard lately, held at the last report (sog 0: we don't know it's moving)
    return { x, z, hdg: hdg ?? 0, sog: quiet ? 0 : sog ?? 0, heard: p.t, quiet };
  }
}

const REST_WINDOW = 30 * MIN;

/**
 * Where a boat lying still really was around report i: the middle (median) of its still reports
 * from half an hour either side. A moored ship's GPS scatters by 10 to 50 m from report to
 * report, and drawn as-is the hull slid up and down the quay from crane to crane (LIVORNO
 * EXPRESS at the container terminal, Dec 13). A boat drifting slowly still follows its drift.
 * Kept on the report, worked out again only while newer reports can still change it.
 */
export function restSpot(a, i) {
  const f = a[i];
  const newest = a[a.length - 1].t;
  if (f.rest && (f.rest.n === a.length || f.rest.done)) return f.rest;
  const still = (g) => (g.sog ?? 0) < 0.6;
  // the run of still reports around it (a gap of 2 hours or a moving report ends the run)
  let lo = i; let hi = i;
  while (lo > 0 && still(a[lo - 1]) && f.t - a[lo - 1].t <= REST_WINDOW && a[lo].t - a[lo - 1].t < 120 * MIN) lo--;
  while (hi < a.length - 1 && still(a[hi + 1]) && a[hi + 1].t - f.t <= REST_WINDOW && a[hi + 1].t - a[hi].t < 120 * MIN) hi++;
  const xs = []; const zs = []; const hs = [];
  for (let j = lo; j <= hi; j++) {
    xs.push(a[j].x); zs.push(a[j].z);
    if (a[j].hdg != null) hs.push(a[j].hdg);
  }
  const med = (v) => { const o = [...v].sort((p, q) => p - q); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
  // only for a boat that stays where it is (moored, at anchor): one drifting slowly, its middles
  // of the first and last 5 reports more than 60 m apart, is drawn as reported
  const ends = (k) => [med(xs.slice(k, k + 5)), med(zs.slice(k, k + 5))];
  const [x0, z0] = ends(0); const [x1, z1] = ends(Math.max(0, xs.length - 5));
  if (xs.length < 3 || Math.hypot(x1 - x0, z1 - z0) > 60) { f.rest = { ...f, rest: undefined, n: a.length, done: newest - f.t > REST_WINDOW }; return f.rest; }
  // headings: the median of headings within a few degrees of this one (they wrap at 360)
  let hdg = f.hdg;
  if (f.hdg != null && hs.length > 2) {
    const d = hs.map((h) => ((h - f.hdg + 540) % 360) - 180);
    hdg = (f.hdg + med(d) + 360) % 360;
  }
  // settled once reports from more than the window after it are in (newer ones can't change it)
  f.rest = { ...f, x: med(xs), z: med(zs), hdg, rest: undefined, n: a.length, done: newest - f.t > REST_WINDOW };
  return f.rest;
}

/**
 * When a ship really tied up and left, from its reports between fromMs and toMs: the longest
 * stretch it lay still (at least an hour), and the first report after that more than `away`
 * metres from where it lay. { stopped, left, x, z } (ms; left null if it hasn't left yet), or null.
 */
export function berthStay(a, fromMs, toMs, away = 20) {
  const still = (g) => (g.sog ?? 0) < 0.6;
  let best = null;
  for (let i = 0; i < a.length; i++) {
    if (a[i].t < fromMs || a[i].t > toMs || !still(a[i])) continue;
    let j = i;
    while (j + 1 < a.length && still(a[j + 1]) && a[j + 1].t - a[j].t < 120 * MIN) j++;
    if (!best || a[j].t - a[i].t > best.t1 - best.t0) best = { i, j, t0: a[i].t, t1: a[j].t };
    i = j;
  }
  if (!best || best.t1 - best.t0 < 60 * MIN) return null;
  const spot = restSpot(a, Math.floor((best.i + best.j) / 2));
  let left = null;
  for (let k = best.j + 1; k < a.length; k++) {
    // a moving report that far off, or two in a row (one stray GPS fix isn't a departure)
    const off = (g) => g && Math.hypot(g.x - spot.x, g.z - spot.z) > away;
    if (off(a[k]) && (!still(a[k]) || off(a[k + 1]))) { left = a[k].t; break; }
  }
  return { stopped: best.t0, left, x: spot.x, z: spot.z };
}

/**
 * Every time a boat lay still for a while in its track a (fixes, oldest first): when it stopped,
 * when it got going again (null if it hasn't yet, or the track ends first), and where. For the
 * time ribbon's pins from the radio log (Justin, Dec 21: the ships that sailed should be pins too,
 * anchored ones as well as ones at a berth). A run of still reports (under 0.6 kn, gaps under
 * 2 hours) of at least minMs; runs at the same spot (within `away` m) are one stay (a moored ship
 * sometimes reports 0.7 kn of GPS scatter, and the radio can be quiet for hours). seen: false if
 * nothing was heard of the boat before it lay there (no arrival to pin).
 */
const SWING = 500;
export function aisStays(a, { minMs = 45 * MIN, away = 60 } = {}) {
  const still = (g) => (g.sog ?? 0) < 0.6;
  const runs = [];
  for (let i = 0; i < a.length; i++) {
    if (!still(a[i])) continue;
    let j = i;
    while (j + 1 < a.length && still(a[j + 1]) && a[j + 1].t - a[j].t < 120 * MIN) j++;
    runs.push({ i, j });
    i = j;
  }
  const spotOf = (r) => restSpot(a, Math.floor((r.i + r.j) / 2));
  const stays = [];
  for (const r of runs) {
    const spot = spotOf(r);
    const last = stays[stays.length - 1];
    // the same spot, and nothing heard between that was off it: one stay, however long the radio
    // was quiet in between (the week's first days have a report every half hour at best)
    // A ship at anchor swings around it with wind and tide, its radio a few hundred metres from
    // one hour to the next (GLASGOW EXPRESS off Partridge Island, Dec 20-21: 300 m) without ever
    // getting under way: within SWING m and nothing faster than 2 kn between is still one stay.
    const between = last ? a.slice(last.j + 1, r.i) : [];
    const d = last ? Math.hypot(spot.x - last.x, spot.z - last.z) : Infinity;
    if ((d <= away && between.every((g) => Math.hypot(g.x - last.x, g.z - last.z) <= away))
      || (d <= SWING && between.every((g) => (g.sog ?? 0) < 2))) { last.j = r.j; continue; }
    stays.push({ i: r.i, j: r.j, x: spot.x, z: spot.z });
  }
  const out = [];
  for (const st of stays) {
    if (a[st.j].t - a[st.i].t < minMs) continue;
    let left = null;
    for (let k = st.j + 1; k < a.length; k++) {
      // moving and off the spot, or (a report or two then gone) further off than it could swing
      const dist = Math.hypot(a[k].x - st.x, a[k].z - st.z);
      if ((dist > away && !still(a[k])) || dist > SWING) { left = a[k].t; break; }
    }
    // its arrival was heard if a report before it was somewhere else
    const seen = a.slice(0, st.i).some((g) => Math.hypot(g.x - st.x, g.z - st.z) > away);
    out.push({ stopped: a[st.i].t, left, x: st.x, z: st.z, seen });
  }
  return out;
}

/** Names as the schedules write them: "CMA CGM SURABAYA" vs "CGM SURABAYA 0MX4N". */
export function sameName(a, b) {
  const n = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const x = n(a); const y = n(b);
  if (!x || !y || x.length < 4 || y.length < 4) return false;
  return x === y || x.includes(y) || y.includes(x);
}
