// Where each Saint John Transit bus is by the published timetable (transit.json, built from the
// city's GTFS feed by scripts/transit.mjs). Pure functions, no three.js, so they can be tested in
// Node. There is no live bus tracking: positions are the timetable's, and the card says so.

const LAYOVER = 45 * 60; // a bus waits at the end of a trip for its next one if that's this soon
const ANCHOR_GAP = 150; // s: timetable minutes are rounded; ease speed over at least this long

/** Local date and time in a time zone: { ymd: 20261207, dow: 0 = Monday, sec: since midnight }. */
const fmtCache = new Map();
export function zoneParts(ms, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    fmtCache.set(tz, f);
  }
  const p = {};
  for (const { type, value } of f.formatToParts(new Date(ms))) p[type] = value;
  const y = +p.year; const m = +p.month; const d = +p.day;
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return { ymd: y * 10000 + m * 100 + d, dow, sec: +p.hour * 3600 + +p.minute * 60 + +p.second + (ms % 1000) / 1000 };
}

/** The calendar day before a YYYYMMDD number, and its weekday. */
export function dayBefore(ymd, dow) {
  const y = Math.floor(ymd / 10000); const m = Math.floor(ymd / 100) % 100; const d = ymd % 100;
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return { ymd: t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(), dow: (dow + 6) % 7 };
}

/** Does a GTFS service run on this day? */
export function runsOn(sv, ymd, dow) {
  const key = String(ymd);
  if (sv.rem?.includes(key)) return false;
  if (sv.add?.includes(key)) return true;
  if (sv.start && ymd < +sv.start) return false;
  if (sv.end && ymd > +sv.end) return false;
  return !!sv.days?.[dow];
}

/** The feed covers this day (between its first and last service dates). */
export function inFeed(data, ymd) {
  const f = data.feed || {};
  return !(f.start && ymd < +f.start) && !(f.end && ymd > +f.end);
}

/**
 * Smoothed timing for one trip: [distance, seconds-from-start] pairs that the bus moves between
 * at an even speed. The feed's times are whole minutes, so several stops in a row can share a
 * minute; easing over a few minutes keeps the bus from leaping and stopping between them while
 * staying within about a minute of every timetabled stop.
 */
export function anchors(pattern, trip) {
  const d = pattern.d;
  const n = d.length;
  const t = (i) => (i ? trip[1 + i] : 0);
  const out = [[d[0], 0]];
  let lastT = 0;
  for (let i = 1; i < n - 1; i++) {
    const ti = t(i);
    if (ti > t(i - 1) && ti - lastT >= ANCHOR_GAP && t(n - 1) - ti >= ANCHOR_GAP / 2) { out.push([d[i], ti]); lastT = ti; }
  }
  out.push([d[n - 1], Math.max(t(n - 1), lastT + 1)]);
  return out;
}

/** Distance along the trip's shape at s seconds after its start (anchors from anchors()). */
export function distanceAt(an, s) {
  if (s <= 0) return an[0][0];
  for (let i = 1; i < an.length; i++) {
    if (s <= an[i][1]) {
      const [d0, t0] = an[i - 1];
      const [d1, t1] = an[i];
      return d0 + ((d1 - d0) * (s - t0)) / (t1 - t0 || 1);
    }
  }
  return an[an.length - 1][0];
}

// How a city bus moves between timetabled stops: pulls away, cruises, brakes, and stands at the
// stops it serves. The feed gives only whole-minute times with no dwell, so the stops a trip serves
// are picked evenly at random per trip (as if someone was waiting) and the time the timetable
// allows is shared between standing at them and driving.
const ACCEL = 1.0; // m/s², pulling away
const DECEL = 1.3; // m/s², braking for a stop
const CRUISE = 50 / 3.6; // usual top speed on city streets
const FAST = 80 / 3.6; // top speed if the timetable is tight (Throughway, highways)
const DWELL_MIN = 6; // s at a stop: doors open and close
const DWELL_MAX = 30; // s: more spare time than this per stop and the bus drives slower instead
const SERVE = 0.8; // share of stops a bus pulls in at when it isn't a timing point or the end

/** Time to drive L metres from stop to stop, peaking at speed v. */
export function legTime(L, v) {
  if (L <= 0) return 0;
  const ramp = (v * v) / (2 * ACCEL) + (v * v) / (2 * DECEL);
  if (L >= ramp) return v / ACCEL + v / DECEL + (L - ramp) / v;
  const vp = Math.sqrt((2 * L * ACCEL * DECEL) / (ACCEL + DECEL));
  return vp / ACCEL + vp / DECEL;
}

/** Distance covered s seconds into a leg of L metres peaking at v (see legTime). */
function legDistance(L, v, s) {
  const ramp = (v * v) / (2 * ACCEL) + (v * v) / (2 * DECEL);
  let vp = v; let cruise = 0;
  if (L < ramp) vp = Math.sqrt((2 * L * ACCEL * DECEL) / (ACCEL + DECEL));
  else cruise = (L - ramp) / v;
  const ta = vp / ACCEL;
  if (s <= ta) return 0.5 * ACCEL * s * s;
  const da = (vp * vp) / (2 * ACCEL);
  if (s <= ta + cruise) return da + vp * (s - ta);
  const r = Math.min(vp / DECEL, s - ta - cruise);
  return Math.min(L, da + vp * cruise + vp * r - 0.5 * DECEL * r * r);
}

/** Top speed that drives legs Ls in exactly T seconds (bisection; legTime falls as v rises). */
function speedFor(Ls, T, hi) {
  const total = (v) => Ls.reduce((a, L) => a + legTime(L, v), 0);
  if (total(hi) >= T) return hi;
  let lo = 0.5;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (total(mid) > T) lo = mid; else hi = mid;
  }
  return hi;
}

/** Same pseudo-random 0..1 for the same trip and stop every time, so a bus doesn't flicker. */
function hash01(a, b) {
  let h = (Math.imul(a | 0, 2654435761) ^ Math.imul(b + 1, 1597334677)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * A trip's stop-and-go timing: [{ t, d, L, v, dwell }] phases in order. Each phase starts t seconds
 * into the trip at distance d; it either stands still for dwell seconds, or drives L metres
 * peaking at v. Keeps every anchor (anchors()) on time: between two of them the bus stops at the
 * stops it serves, stands the same time at each, and drives at a speed that fills the rest.
 */
export function motion(pattern, trip) {
  const an = anchors(pattern, trip);
  const d = pattern.d;
  const out = [];
  let i = 0; // stop index along the pattern
  for (let w = 1; w < an.length; w++) {
    const [d0, t0] = an[w - 1];
    const [d1, t1] = an[w];
    // the stops strictly inside this window that the bus pulls in at, then the window's end stop
    const pts = [];
    while (i < d.length && d[i] <= d0 + 0.5) i++;
    for (; i < d.length && d[i] < d1 - 0.5; i++) {
      if (hash01(trip[1], i) < SERVE && d[i] - (pts.at(-1) ?? d0) > 25) pts.push(d[i]);
    }
    if (pts.length && d1 - pts.at(-1) < 25) pts.pop();
    pts.push(d1);
    const T = t1 - t0;
    const legs = pts.map((p, k) => p - (k ? pts[k - 1] : d0));
    const last = w === an.length - 1; // the trip ends at its last stop: no standing there
    const nDwell = pts.length - (last ? 1 : 0);
    let dwell = 0; let v;
    const drive = legs.reduce((a, L) => a + legTime(L, CRUISE), 0);
    if (nDwell && T - drive >= nDwell * DWELL_MIN) {
      // spare time: stand at stops (up to DWELL_MAX each), then ease off the speed for the rest
      dwell = Math.min(DWELL_MAX, (T - drive) / nDwell);
      v = speedFor(legs, T - dwell * nDwell, CRUISE);
    } else if (nDwell && T - legs.reduce((a, L) => a + legTime(L, FAST), 0) >= nDwell * DWELL_MIN) {
      dwell = DWELL_MIN;
      v = speedFor(legs, T - dwell * nDwell, FAST);
    } else {
      // too tight to stop and stay on time: run through without stopping
      const L = d1 - d0;
      out.push({ t: t0, d: d0, L, v: L > 0 ? speedFor([L], T, 40) : 1 });
      continue;
    }
    let t = t0;
    legs.forEach((L, k) => {
      if (L > 0) { out.push({ t, d: pts[k] - L, L, v }); t += legTime(L, v); }
      if (dwell && !(last && k === legs.length - 1)) { out.push({ t, d: pts[k], L: 0, dwell }); t += dwell; }
    });
  }
  return out;
}

/** Distance along the trip's shape at s seconds after its start, from motion(). */
export function motionDistance(m, s) {
  if (!m.length) return 0;
  if (s <= m[0].t) return m[0].d;
  let lo = 0; let hi = m.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m[mid].t <= s) lo = mid; else hi = mid - 1; }
  const ph = m[lo];
  if (!ph.L) return ph.d;
  return ph.d + legDistance(ph.L, ph.v, s - ph.t);
}

/** Is the bus standing at a stop s seconds into the trip (doors open)? */
export function dwellingAt(m, s) {
  let lo = 0; let hi = m.length - 1;
  if (!m.length || s < m[0].t) return false;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m[mid].t <= s) lo = mid; else hi = mid - 1; }
  return !!m[lo].dwell && s < m[lo].t + m[lo].dwell;
}

/**
 * What one bus (a GTFS block: one vehicle's trips for a day) is doing at sec seconds after the
 * service day's midnight: { trip, k, s } on trip k, s seconds in; { trip, k, wait } laid over at
 * the end of trip k before trip k + 1; or null (not out on the road).
 */
export function blockAt(block, sec) {
  const trips = block.trips;
  if (!trips.length || sec < trips[0][1] || sec > blockEnd(block)) return null;
  for (let k = 0; k < trips.length; k++) {
    const tr = trips[k];
    const end = tr[1] + tr[tr.length - 1];
    if (sec < tr[1]) {
      // between trips: still at the end of the last one if the next leaves soon enough
      const prev = trips[k - 1];
      if (prev && tr[1] - (prev[1] + prev[prev.length - 1]) <= LAYOVER) return { trip: prev, k: k - 1, wait: true, next: tr };
      return null;
    }
    if (sec <= end) return { trip: tr, k, s: sec - tr[1] };
  }
  return null;
}
export const blockEnd = (block) => {
  const tr = block.trips[block.trips.length - 1];
  return tr[1] + tr[tr.length - 1];
};

/** Index of the next stop on a trip after s seconds in (by the timetable), or -1 at the end. */
export function nextStopIndex(trip, s) {
  const n = trip.length - 1; // stops: trip[1] is the first stop's time (start), trip[1 + i] for i >= 1 is offset
  for (let i = 1; i < n; i++) if (trip[1 + i] > s) return i;
  return -1;
}

/** The timetabled time at stop i of a trip, in seconds after the service day's midnight. */
export const stopTime = (trip, i) => trip[1] + (i ? trip[1 + i] : 0);

/** Every bus out on the road at a moment: [{ bi, day, at }] (day = 0 today, -1 yesterday's late runs). */
export function activeBlocks(data, ms) {
  const tz = data.tz || 'America/Halifax';
  const now = zoneParts(ms, tz);
  const out = [];
  const days = [[now, now.sec, 0]];
  const prev = dayBefore(now.ymd, now.dow);
  days.push([prev, now.sec + 86400, -1]);
  for (const [day, sec, tag] of days) {
    if (!inFeed(data, day.ymd)) continue;
    const on = data.services.map((sv) => runsOn(sv, day.ymd, day.dow));
    data.blocks.forEach((b, bi) => {
      if (!on[b.sv]) return;
      const at = blockAt(b, sec);
      if (at) out.push({ bi, day: tag, ymd: day.ymd, at, sec });
    });
  }
  return out;
}

/**
 * Where a bus is along its trip's stops: stop distances d (metres along the shape, in stop order)
 * and the bus's distance -> { i, f }: past stop i, f (0..1) of the way to stop i + 1.
 */
export function stopProgress(d, dist) {
  const n = d.length;
  if (dist <= d[0]) return { i: 0, f: 0 };
  if (dist >= d[n - 1]) return { i: n - 1, f: 0 };
  let i = 0;
  while (i < n - 2 && d[i + 1] <= dist) i++;
  const span = d[i + 1] - d[i];
  return { i, f: span > 0 ? Math.min(1, Math.max(0, (dist - d[i]) / span)) : 0 };
}

/**
 * The route's timetable for one service day: every trip on route r that starts from stop
 * firstStop, as start times (seconds after that day's midnight), earliest first.
 */
export function routeDepartures(data, ymd, r, firstStop) {
  const y = Math.floor(ymd / 10000); const m = Math.floor(ymd / 100) % 100; const dd = ymd % 100;
  const dow = (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7;
  if (!inFeed(data, ymd)) return [];
  const on = data.services.map((sv) => runsOn(sv, ymd, dow));
  const out = [];
  for (const b of data.blocks) {
    if (!on[b.sv]) continue;
    for (const tr of b.trips) {
      const p = data.patterns[tr[0]];
      if (p.r === r && p.st[0] === firstStop) out.push(tr[1]);
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * The next buses to call at a stop after a moment: [{ bi, ymd, trip, k, wait }] with wait =
 * seconds from now until the bus is timetabled there, soonest first. Looks at yesterday's late
 * runs, today and tomorrow, so late at night it finds the first bus of the morning.
 */
export function arrivalsAt(data, ms, stop, n = 3) {
  const tz = data.tz || 'America/Halifax';
  const now = zoneParts(ms, tz);
  const prev = dayBefore(now.ymd, now.dow);
  const t = new Date(Date.UTC(Math.floor(now.ymd / 10000), Math.floor(now.ymd / 100) % 100 - 1, now.ymd % 100 + 1));
  const next = { ymd: t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(), dow: (now.dow + 1) % 7 };
  const out = [];
  for (const [day, sec] of [[prev, now.sec + 86400], [now, now.sec], [next, now.sec - 86400]]) {
    if (!inFeed(data, day.ymd)) continue;
    const on = data.services.map((sv) => runsOn(sv, day.ymd, day.dow));
    data.blocks.forEach((b, bi) => {
      if (!on[b.sv]) return;
      for (const trip of b.trips) {
        const st = data.patterns[trip[0]].st;
        for (let k = 0; k < st.length; k++) {
          // a loop's last stop is its first: count the bus once, leaving from it
          if (st[k] !== stop || (k === st.length - 1 && st[0] === stop)) continue;
          const w = stopTime(trip, k) - sec;
          if (w >= -30) out.push({ bi, ymd: day.ymd, trip, k, wait: w, sec });
        }
      }
    });
  }
  out.sort((a, b) => a.wait - b.wait);
  return out.slice(0, n);
}
