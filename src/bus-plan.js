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
