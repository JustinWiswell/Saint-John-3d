// Timing for the simulated traffic. Everything here is a pure function of the clock:
// "where is the train at 14:05:12?" always has one answer, so movement never stutters when
// the phone drops a frame, and speeding up time (10x, 60x) is just a faster clock.
// No three.js here, so it can be tested in Node.

/**
 * Speed up, cruise, slow down over distance D (metres) with top speed v (m/s) and acceleration a.
 * Returns the duration T and at(t) = distance covered after t seconds.
 */
export function trapezoid(D, v, a) {
  let ramp = v / a;
  let rampDist = 0.5 * a * ramp * ramp;
  if (2 * rampDist > D) {
    // never reaches top speed: accelerate to the middle, then brake
    ramp = Math.sqrt(D / a);
    v = a * ramp;
    rampDist = D / 2;
  }
  const cruise = (D - 2 * rampDist) / v;
  const T = 2 * ramp + cruise;
  const at = (t) => {
    if (t <= 0) return 0;
    if (t >= T) return D;
    if (t < ramp) return 0.5 * a * t * t;
    if (t < ramp + cruise) return rampDist + v * (t - ramp);
    const u = T - t;
    return D - 0.5 * a * u * u;
  };
  return { T, at };
}

/** Same shape, but for a fixed trip time T with ramps of `ramp` seconds (used for the ferry timetable). */
export function timedTrip(D, T, ramp) {
  ramp = Math.min(ramp, T / 2);
  const v = D / (T - ramp);
  return trapezoid(D, v, v / ramp);
}

/** Seconds since 1970 in local time, so "09:00" lines up with the phone's clock. */
export function localSeconds(ms) {
  return (ms - new Date(ms).getTimezoneOffset() * 60000) / 1000;
}

const hm = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 3600 + (m || 0) * 60;
};

/**
 * Freight train shuttling along a route: wait at one end, run to the other end, wait, run back.
 * Returns b = distance of the train's back end from the start of the route, and the direction.
 */
export function trainPlan(routeLen, trainLen, cfg = {}) {
  const D = routeLen - trainLen - 20;
  if (D < 200) return null;
  const leg = trapezoid(D, (cfg.maxSpeedKmh || 40) / 3.6, cfg.accel || 0.25);
  const dwell = (cfg.dwellMinutes ?? 6) * 60;
  const period = 2 * (dwell + leg.T);
  return {
    D, period, legTime: leg.T,
    at(localSec) {
      const t = ((localSec % period) + period) % period;
      if (t < dwell) return { b: 0, dir: 1, moving: false };
      if (t < dwell + leg.T) return { b: leg.at(t - dwell), dir: 1, moving: true };
      if (t < 2 * dwell + leg.T) return { b: D, dir: -1, moving: false };
      return { b: D - leg.at(t - 2 * dwell - leg.T), dir: -1, moving: true };
    },
  };
}

/**
 * The ferry from its timetable. s = metres from the Saint John berth along the route,
 * dir = 1 heading out, -1 heading in. Returns null while the ship is over in Digby.
 */
export function ferryPlan(cfg = {}) {
  const L = (cfg.routeKm || 75) * 1000;
  const T = (cfg.crossingMinutes || 135) * 60;
  const trip = timedTrip(L, T, 6 * 60);
  const legs = [];
  for (const d of cfg.fromSaintJohn || []) legs.push({ start: hm(d), out: true });
  for (const d of cfg.fromDigby || []) legs.push({ start: hm(d), out: false });
  legs.sort((a, b) => a.start - b.start);
  return {
    L, T,
    at(localSec) {
      if (!legs.length) return { s: 0, dir: -1, moving: false };
      const day = Math.floor(localSec / 86400);
      const t = localSec - day * 86400;
      // today's and yesterday's sailings, so a late-evening crossing carries past midnight
      let last = null;
      for (const shift of [-86400, 0]) {
        for (const leg of legs) {
          const start = leg.start + shift;
          if (t >= start && t < start + T) {
            const d = trip.at(t - start);
            return leg.out ? { s: d, dir: 1, moving: true } : { s: L - d, dir: -1, moving: true };
          }
          if (start + T <= t && (!last || start > last.start)) last = { start, out: leg.out };
        }
      }
      if (last && last.out) return null; // tied up in Digby
      return { s: 0, dir: -1, moving: false }; // at the Saint John berth
    },
  };
}

/**
 * Carry a polyline (flat decimetres) straight on past its first and/or last point by the given
 * metres. Used where track or a ferry route leaves the map: the train keeps rolling past the edge
 * (out of view) instead of stopping at it.
 */
export function extendFlat(flatDm, startM = 0, endM = 0) {
  const n = flatDm.length / 2;
  if (n < 2) return flatDm.slice();
  const out = flatDm.slice();
  const push = (i, j, m, atStart) => {
    // direction from point j to point i, carried on beyond i
    const dx = flatDm[2 * i] - flatDm[2 * j];
    const dy = flatDm[2 * i + 1] - flatDm[2 * j + 1];
    const l = Math.hypot(dx, dy) || 1;
    const p = [Math.round(flatDm[2 * i] + (dx / l) * m * 10), Math.round(flatDm[2 * i + 1] + (dy / l) * m * 10)];
    if (atStart) out.unshift(...p); else out.push(...p);
  };
  // use a point a little way back along the line, so one short wobble at the end doesn't set the direction
  const back = (from, step) => {
    let j = from + step;
    while (j > 0 && j < n - 1 && Math.hypot(flatDm[2 * j] - flatDm[2 * from], flatDm[2 * j + 1] - flatDm[2 * from + 1]) < 300) j += step;
    return j;
  };
  if (endM > 0) push(n - 1, back(n - 1, -1), endM, false);
  if (startM > 0) push(0, back(0, 1), startM, true);
  return out;
}

/** Distance-along-a-polyline lookups. Input: flat decimetres [x, y, …] with y = north. */
export class Path {
  constructor(flatDm) {
    const n = flatDm.length / 2;
    this.x = new Float64Array(n);
    this.z = new Float64Array(n);
    this.s = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = flatDm[2 * i] / 10;
      this.z[i] = -flatDm[2 * i + 1] / 10;
      if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    }
    this.len = n ? this.s[n - 1] : 0;
  }
  /** Point at distance s (clamped to the ends), written into out = { x, z }. */
  at(s, out = { x: 0, z: 0 }) {
    const S = this.s;
    const n = S.length;
    if (s <= 0) { out.x = this.x[0]; out.z = this.z[0]; return out; }
    if (s >= this.len) { out.x = this.x[n - 1]; out.z = this.z[n - 1]; return out; }
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid] <= s) lo = mid; else hi = mid;
    }
    const f = (s - S[lo]) / (S[hi] - S[lo] || 1);
    out.x = this.x[lo] + (this.x[hi] - this.x[lo]) * f;
    out.z = this.z[lo] + (this.z[hi] - this.z[lo]) * f;
    return out;
  }
}

/** The cars of a train from front to back, each with its length in metres. */
export function makeConsist(cars = 30) {
  const list = [{ type: 'loco', len: 22 }, { type: 'loco', len: 22 }];
  const pattern = ['hopper', 'hopper', 'tank', 'hopper', 'box', 'hopper', 'tank', 'box', 'box', 'hopper'];
  for (let i = 0; i < cars; i++) list.push({ type: pattern[i % pattern.length], len: pattern[i % pattern.length] === 'tank' ? 18 : 17 });
  list.push({ type: 'loco', len: 22 });
  const GAP = 1.2;
  // offset of each car's back end from the back of the train
  let off = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    list[i].off = off;
    off += list[i].len + GAP;
  }
  return { cars: list, len: off - GAP };
}

// ---------- harbour ----------

/** Repeatable pseudo-random number in [0, 1) from integers (same answer on every phone). */
export function rand(a, b = 0) {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Ship calls at one berth. Each call: sail in along the lane (transit seconds), lie alongside
 * for the dwell, sail out. Calls repeat about every `everyHours` with a repeatable random delay,
 * and never overlap, so one berth has at most one ship. Cruise ships keep to their season and
 * arrive in the morning.
 */
export function berthSchedule(index, type, transit) {
  const dwell = (type.dwellHours || 12) * 3600;
  const busy = 2 * transit + dwell;
  let P = Math.max((type.everyHours || 24) * 3600, busy + 3600);
  if (type.arriveHour != null) P = Math.ceil(P / 86400) * 86400; // whole days, so arrivals keep their hour
  const call = (k) => {
    let start;
    if (type.arriveHour != null) start = k * P + type.arriveHour * 3600 - transit + rand(k, index) * 1800;
    else start = k * P + rand(k, index + 101) * (P - busy - 1800);
    if (type.months) {
      const month = new Date(start * 1000).getUTCMonth() + 1; // local seconds, so UTC getters give local dates
      if (!type.months.includes(month)) return null;
    }
    return { k, start, arrive: start + transit, depart: start + transit + dwell, end: start + busy };
  };
  return {
    P, transit, dwell, call,
    /** The call that covers time t (local seconds), or null when the berth is empty. */
    at(t) {
      const c = call(Math.floor(t / P));
      return c && t >= c.start && t < c.end ? c : null;
    },
    /** The latest call that has begun by time t (searching back a few cycles). */
    latest(t) {
      for (let k = Math.floor(t / P); k > Math.floor(t / P) - 6; k--) {
        const c = call(k);
        if (c && c.start <= t) return c;
      }
      return null;
    },
    /** Every call that overlaps the time from a to b. */
    around(a, b) {
      const out = [];
      for (let k = Math.floor(a / P) - 1; k <= Math.floor(b / P) + 1; k++) {
        const c = call(k);
        if (c && c.end > a && c.start < b) out.push(c);
      }
      return out;
    },
  };
}

/** "2026-09-02T07:00" (local wall-clock time) -> local seconds, the same clock the sim runs on. */
export const wallClock = (s) => Date.parse(`${s}:00Z`) / 1000;

/**
 * Real calls from a published schedule, in the same shape as berthSchedule: the ship sails in
 * so that it is alongside at the published arrival time and leaves at the published departure.
 * Calls at one berth that would overlap are dropped (first one wins).
 */
export function realSchedule(calls, transit) {
  const list = [];
  for (const c of calls) {
    const arrive = c.arriveSec ?? wallClock(c.a); // live AIS calls come with times already worked out
    const depart = c.departSec ?? wallClock(c.d);
    if (!(depart > arrive)) continue;
    const call = { ...c, real: true, start: arrive - transit, arrive, depart, end: depart + transit };
    if (list.length && call.start < list[list.length - 1].end) continue;
    list.push(call);
  }
  list.forEach((c, k) => { c.k = k; });
  // index of the last call that has begun by t
  const last = (t) => {
    let lo = 0; let hi = list.length - 1; let ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].start <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  };
  return {
    transit, calls: list,
    at(t) { const c = list[last(t)]; return c && t < c.end ? c : null; },
    latest(t) { return list[last(t)] || null; },
    /** The next call that starts after t, or null. */
    next(t) { return list[last(t) + 1] || null; },
    around(a, b) {
      const out = [];
      for (let k = last(b); k >= 0 && list[k].end > a - 7 * 86400; k--) if (list[k].end > a) out.push(list[k]);
      return out.reverse();
    },
    /** True if a ship of this schedule is in the berth or its lane at any time between a and b. */
    busy(a, b) {
      const i = last(b);
      for (let k = i; k >= 0 && k > i - 4; k--) if (list[k].end > a) return true;
      return false;
    },
  };
}

/** A simulated schedule with any call that would overlap a real one (plus a margin) left out. */
export function avoiding(sched, real, margin = 3600) {
  if (!real || !real.calls.length) return sched;
  const ok = (c) => c && !real.busy(c.start - margin, c.end + margin);
  return {
    ...sched,
    at(t) { const c = sched.at(t); return ok(c) ? c : null; },
    latest(t) {
      for (let k = Math.floor(t / sched.P); k > Math.floor(t / sched.P) - 8; k--) {
        const c = sched.call(k);
        if (c && c.start <= t && ok(c)) return c;
      }
      return null;
    },
    around(a, b) { return sched.around(a, b).filter(ok); },
  };
}

/** Several real schedules seen as one, for `avoiding` (cruise calls plus live AIS calls). */
export function together(...scheds) {
  const list = scheds.filter((s) => s && s.calls.length);
  if (list.length < 2) return list[0] || null;
  return { calls: list.flatMap((s) => s.calls), busy: (a, b) => list.some((s) => s.busy(a, b)) };
}

/**
 * Live AIS ship calls (from data/ships.json made by scripts/live-ships.mjs) for the berth
 * with this id, as call objects for realSchedule. Returns [] when the live data is missing or
 * stale, so the berth keeps its simulated ships (the failover).
 */
// GitHub's scheduler can skip the 15-minute live ships job for hours at night, and berth
// schedules don't change minute to minute, so real ships stay up for a day (Justin, Dec 7).
export const LIVE_MAX_HOURS = 24;

/** True if the live ships file is there and was updated in the last LIVE_MAX_HOURS. */
export function isLiveFresh(live, nowMs, maxAgeHours = LIVE_MAX_HOURS) {
  return !!(live && Array.isArray(live.calls) && live.updated && nowMs - Date.parse(live.updated) < maxAgeHours * 3600e3);
}

/**
 * One visit, one berth: a ship's calls that follow on from each other (less than 3 hours apart,
 * not a pilot-booked shift) become one stay at the first call's berth. An older ships.json split
 * LIVORNO EXPRESS's stay in two and drew its last hours at the other container berth (Dec 12).
 */
export function joinedVisits(calls) {
  const name = (c) => String(c.name || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const out = [];
  const sorted = [...calls].sort((a, b) => Date.parse(a.arrive) - Date.parse(b.arrive));
  for (const c of sorted) {
    const a = Date.parse(c.arrive);
    const d = Date.parse(c.depart);
    const p = out.find((o) => name(o) === name(c) && !c.shifted && a < Date.parse(o.depart) + 3 * 3600e3 && Date.parse(o.arrive) < d);
    if (!p) { out.push({ ...c }); continue; }
    if (d > Date.parse(p.depart)) Object.assign(p, { depart: c.depart, open: c.open });
  }
  return out;
}

const joinedMemo = new WeakMap();

export function liveCallsFor(live, berthId, nowMs, maxAgeHours = LIVE_MAX_HOURS) {
  if (!isLiveFresh(live, nowMs, maxAgeHours)) return [];
  if (!joinedMemo.has(live)) joinedMemo.set(live, joinedVisits(live.calls));
  return joinedMemo.get(live)
    .filter((c) => c.berth === berthId && Date.parse(c.depart) > Date.parse(c.arrive))
    .map((c) => ({
      ...c,
      ship: c.name,
      live: true,
      arriveSec: localSeconds(Date.parse(c.arrive)),
      departSec: localSeconds(Date.parse(c.depart)),
    }));
}

/** Whichever of several schedules had the most recent call begin by t (for the tugs). */
export function latestOf(scheds) {
  return {
    around(a, b) { return scheds.flatMap((s) => (s?.around ? s.around(a, b) : [])); },
    latest(t) {
      let best = null;
      for (const s of scheds) { const c = s?.latest(t); if (c && (!best || c.start > best.start)) best = c; }
      return best;
    },
  };
}

/**
 * Container train tied to the container ship calls: leaves the terminal loaded a few hours
 * after a ship berths, and comes back a few hours before the ship sails.
 * Returns b = distance of the train's back end along its route (0 = at the terminal).
 */
export function containerTrainPlan(schedule, routeLen, trainLen, cfg = {}) {
  const D = routeLen - trainLen - 20;
  if (D < 200) return null;
  const leg = trapezoid(D, (cfg.maxSpeedKmh || 35) / 3.6, 0.2);
  const after = (cfg.leavesHoursAfterShip ?? 4) * 3600;
  const before = (cfg.arrivesHoursBeforeShipLeaves ?? 3) * 3600;
  const times = (c) => {
    const out = c.arrive + after;
    const back = Math.max(out + 2 * leg.T + 600, c.depart - before);
    return { out, back };
  };
  // boxes on the train (0..1): loaded over the hours before it leaves, carried out and back
  // (export boxes come in for the next ship), then lifted off over a couple of hours
  const loadH = (cfg.loadHours ?? 3) * 3600;
  const unloadH = (cfg.unloadHours ?? 2) * 3600;
  const ramp = (x) => Math.min(1, Math.max(0, x));
  return {
    D, legTime: leg.T,
    at(t) {
      const c = schedule.latest(t);
      if (!c) return { b: 0, dir: 1, moving: false, where: 'terminal', load: 0 };
      const { out, back } = times(c);
      if (t < out) {
        // still unloading what it brought last time, then loading for this trip
        const prev = schedule.latest(c.start - 1);
        const pb = prev ? times(prev).back : -Infinity;
        const unload = t < pb + unloadH ? 1 - ramp((t - pb) / unloadH) : 0;
        return { b: 0, dir: 1, moving: false, where: 'terminal', next: out, load: Math.max(unload, ramp(1 - (out - t) / loadH)) };
      }
      if (t < out + leg.T) return { b: leg.at(t - out), dir: 1, moving: true, where: 'out', load: 1 };
      if (t < back - leg.T) return { b: D, dir: -1, moving: false, where: 'away', next: back - leg.T, load: 1 };
      if (t < back) return { b: D - leg.at(t - (back - leg.T)), dir: -1, moving: true, where: 'in', next: back, load: 1 };
      return { b: 0, dir: 1, moving: false, where: 'terminal', load: 1 - ramp((t - back) / unloadH) };
    },
  };
}

// ---------- rail yards ----------

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * Cars stored in a yard, as a pure function of the clock. Every `E` seconds the yard switcher
 * works one track (bigger tracks more often), setting it to a new number of cars around the
 * yard's usual fill (with a gentle daily swing). The count on a track is whatever the latest
 * move on it left, found by looking back through the moves, so any moment has one answer and
 * scrubbing the clock back and forth always shows the same yard.
 * tracks: [{ cap }]; opts: { fill, everySec, seed, lookback }.
 */
export function yardPlan(tracks, opts = {}) {
  const n = tracks.length;
  const seed = opts.seed | 0;
  const fill = opts.fill ?? 0.5;
  // few tracks = fewer moves (a one-track spur isn't switched every 20 minutes)
  const E = (opts.everySec || 1200) * Math.min(6, Math.max(1, 20 / Math.max(1, n)));
  const off = rand(seed, 991) * E;
  const lookback = opts.lookback || 1500;
  const cum = [];
  let total = 0;
  for (const t of tracks) { total += t.cap; cum.push(total); }
  const pickTrack = (m) => {
    const r = rand(m, seed + 17) * total;
    let lo = 0; let hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > r) hi = mid; else lo = mid + 1; }
    return lo;
  };
  const usual = (t) => fill + 0.08 * Math.sin((2 * Math.PI * t) / 86400 + seed);
  const start = (m) => off + m * E;
  const target = (m, i) => Math.round(tracks[i].cap * clamp01(usual(start(m)) + (rand(m, seed + 29) - 0.5) * 0.7));
  const initial = (i) => Math.round(tracks[i].cap * clamp01(fill + (rand(i, seed + 3) - 0.5) * 0.6));
  /** Cars on every track once move m (and all before it) is done. */
  const after = (m) => {
    const counts = new Int16Array(n);
    const set = new Uint8Array(n);
    let left = n;
    for (let k = m; k > m - lookback && left; k--) {
      const i = pickTrack(k);
      if (!set[i]) { set[i] = 1; counts[i] = target(k, i); left--; }
    }
    if (left) for (let i = 0; i < n; i++) if (!set[i]) counts[i] = initial(i);
    return counts;
  };
  /** Cars on track i just before move m. */
  const before = (m, i) => {
    for (let k = m - 1; k > m - lookback; k--) if (pickTrack(k) === i) return target(k, i);
    return initial(i);
  };
  return {
    E, n, start, after, before,
    index: (t) => Math.floor((t - off) / E),
    move(m) {
      const track = pickTrack(m);
      return { m, start: start(m), track, from: before(m, track), to: target(m, track) };
    },
  };
}

/**
 * One switching move, as distances along the switcher's path (the way in from the yard throat,
 * then the track to its far end). Car k on a track sits k cars in from the far end.
 * Adding cars: the switcher shoves the cut in until it couples to the cars already there, leaves
 * it, and runs back light. Taking cars: it runs in light, couples, and pulls the cut back out.
 * Returns { T, at(u) } where at gives the switcher's front, the cut's far end (or null when
 * no cut is moving) and how many cars to draw parked.
 */
export function shuntMotion(move, A, L, o = {}) {
  const p = o.pitch || 19;
  const loco = o.locoLen || 18;
  const v = o.speed || 3.3;
  const dwell = o.dwell ?? 60;
  const c0 = move.from;
  const c1 = move.to;
  const n = Math.abs(c1 - c0);
  const edge = (c) => A + L - 4 - c * p; // lead-side end of c cars parked from the far end
  if (!n) return { T: 0, at: () => ({ front: loco, cut: null, parked: c1, moving: false }) };
  const fit = (D) => {
    // keep the whole move inside the time it has
    const speed = Math.max(v, (2 * D) / Math.max(60, (o.maxT || 1e9) - dwell - 60));
    return trapezoid(Math.max(0.1, D), speed, o.accel || 0.3);
  };
  if (c1 > c0) {
    const f0 = loco + n * p;
    const f1 = Math.max(f0, edge(c0));
    const leg = fit(f1 - f0);
    const T = 2 * leg.T + dwell;
    return {
      T, n, adding: true,
      at(u) {
        if (u < leg.T) { const f = f0 + leg.at(u); return { front: f - n * p, cut: f, parked: c0, moving: true }; }
        if (u < leg.T + dwell) return { front: f1 - n * p, cut: f1, parked: c0, moving: false };
        if (u < T) return { front: f1 - n * p - leg.at(u - leg.T - dwell), cut: null, parked: c1, moving: true };
        return { front: loco, cut: null, parked: c1, moving: false };
      },
    };
  }
  const f1 = Math.max(loco, edge(c0));
  const leg = fit(f1 - loco);
  const T = 2 * leg.T + dwell;
  return {
    T, n, adding: false,
    at(u) {
      if (u < leg.T) return { front: loco + leg.at(u), cut: null, parked: c0, moving: true };
      if (u < leg.T + dwell) return { front: f1, cut: null, parked: c0, moving: false };
      if (u < T) { const back = leg.at(u - leg.T - dwell); return { front: f1 - back, cut: f1 - back + n * p, parked: c1, moving: true }; }
      return { front: loco, cut: null, parked: c1, moving: false };
    },
  };
}

// ---------- container terminal ----------

/**
 * Boxes in the terminal's stacks and what the ship-to-shore cranes are doing, from the
 * container ship calls. Per call (estimates): export boxes arrive by truck and train over the
 * days before the ship, cranes lift the import boxes off and then load the exports, and the
 * imports leave over the days after.
 * cfg: { baseBoxes, movesPerCall, cranes, gateDays, bigShipLength, cranesBigShip }
 */
export function terminalPlan(schedule, cfg = {}) {
  const base = cfg.baseBoxes ?? 700;
  const moves = cfg.movesPerCall ?? 880;
  const half = moves / 2;
  const gate = (cfg.gateDays ?? 3) * 86400;
  const cranes = cfg.cranes ?? 3;
  const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  // longer ships (real length where we know it) have room for one more crane along their bays
  const cranesFor = (c) => ((c.size?.length || 0) >= (cfg.bigShipLength ?? 250) ? (cfg.cranesBigShip ?? cranes + 1) : cranes);
  const work = (c) => {
    // cranes start half an hour after the ship is tied up and finish half an hour before it sails
    const a = c.arrive + 1800;
    const b = Math.max(a + 3600, c.depart - 1800);
    const n = cranesFor(c);
    // The cranes work the ship for its whole stay (Justin, Dec 11: a ship alongside with idle
    // cranes looks wrong): the call's moves are spread over the time alongside, so a long stay
    // just means a gentler pace (the crane cycle stays the same, so they never look idle).
    return { a, mid: (a + b) / 2, end: b, n };
  };
  return {
    work,
    cranesFor,
    /** Boxes in the stacks at time t. */
    boxes(t) {
      let n = base;
      for (const c of schedule.around(t - gate - 86400, t + gate + 86400)) {
        const w = work(c);
        n += half * smooth((t - (w.a - gate)) / gate); // exports trucked and railed in
        n += half * clamp01((t - w.a) / (w.mid - w.a)); // imports lifted off the ship
        n -= half * clamp01((t - w.mid) / (w.end - w.mid)); // exports loaded on
        n -= half * smooth((t - w.end) / gate); // imports leave
      }
      return Math.max(0, Math.round(n));
    },
    /** What the cranes are doing: null, or { c, discharging, progress 0..1, since } */
    cranes(t, pad = 0) {
      for (const c of schedule.around(t - 86400, t + pad + 1)) {
        const w = work(c);
        if (t >= w.a - pad && t < w.end + pad) {
          const discharging = t < w.mid;
          return { c, discharging, since: discharging ? w.a : w.mid, until: discharging ? w.mid : w.end, w };
        }
      }
      return null;
    },
  };
}

/**
 * Where one crane's spreader is during a lift cycle (u = 0..1 through the cycle).
 * Returns { s: 0 = over the ship slot .. 1 = over the quay, h: 0 = down .. 1 = up high, box }.
 * Discharging: lower onto the ship, hoist, run to the quay, lower, let go, run back empty.
 * Loading: the same with the box carried the other way.
 */
/**
 * Where each ship-to-shore crane stands along one shared rail. homes: each crane's parking spot
 * (metres along the quay, in rail order); jobs: ships being worked, { centre, n cranes, f 0..1 =
 * how far the cranes have travelled from home to the ship }. Each job takes the n free cranes in
 * a row whose homes are closest to it; cranes can't pass each other, so idle ones are nudged
 * out of the way, keeping at least `gap` metres between neighbours. reach (optional): each
 * crane's outreach in metres, same order as homes: a crane that can't reach across the ship
 * (job.beam) is only used when nothing else can. When two rows of cranes are about as close,
 * job.flip says which one works the ship (varied call by call, so every crane takes its turn).
 * job.spacing (optional) overrides the spacing for that ship.
 * Returns [{ x, job }] per crane (job = index into jobs, or -1 when idle).
 */
export function craneLayout(homes, jobs, { spacing = 45, gap = 30, reach = null } = {}) {
  const N = homes.length;
  const out = homes.map((x) => ({ x, job: -1 }));
  const order = jobs.map((j, i) => i).sort((a, b) => jobs[a].centre - jobs[b].centre);
  let from = 0;
  order.forEach((ji, k) => {
    const j = jobs[ji];
    const left = order.slice(k + 1).reduce((s, q) => s + Math.min(jobs[q].n, N), 0);
    const n = Math.max(0, Math.min(j.n, N - from - left));
    if (!n) return;
    // best window of n cranes starting at or after `from`, leaving room for the jobs further on
    const sp = j.spacing || spacing;
    let best = from;
    let bestCost = Infinity;
    for (let s = from; s + n <= N - left; s++) {
      let cost = 0;
      for (let i = 0; i < n; i++) {
        cost += Math.abs(homes[s + i] - (j.centre + (i - (n - 1) / 2) * sp));
        if (reach && j.beam && (reach[s + i] ?? 0) < j.beam + 4) cost += 1000; // boom too short for this ship
      }
      // the travel is what counts; on a tie (within a couple of metres) job.flip picks the row
      if (cost < bestCost - 2 || (j.flip && cost <= bestCost + 2)) { bestCost = Math.min(cost, bestCost); best = s; }
    }
    for (let i = 0; i < n; i++) {
      const target = j.centre + (i - (n - 1) / 2) * sp;
      const o = out[best + i];
      o.x = o.x + (target - o.x) * j.f;
      o.job = ji;
    }
    from = best + n;
  });
  // idle cranes give way to their neighbours
  for (let i = 1; i < N; i++) if (out[i].job < 0) out[i].x = Math.max(out[i].x, out[i - 1].x + gap);
  for (let i = N - 2; i >= 0; i--) if (out[i].job < 0) out[i].x = Math.min(out[i].x, out[i + 1].x - gap);
  return out;
}

export function liftCycle(u, discharging) {
  const k = (a, b) => clamp01((u - a) / (b - a));
  const e = (x) => x * x * (3 - 2 * x);
  let s; let h; let carried;
  if (u < 0.12) { s = 0; h = 1 - e(k(0, 0.12)); carried = false; }
  else if (u < 0.2) { s = 0; h = 0; carried = u >= 0.16; }
  else if (u < 0.32) { s = 0; h = e(k(0.2, 0.32)); carried = true; }
  else if (u < 0.55) { s = e(k(0.32, 0.55)); h = 1; carried = true; }
  else if (u < 0.67) { s = 1; h = 1 - e(k(0.55, 0.67)); carried = true; }
  else if (u < 0.75) { s = 1; h = 0; carried = u < 0.71; }
  else if (u < 0.85) { s = 1; h = e(k(0.75, 0.85)); carried = false; }
  else { s = 1 - e(k(0.85, 1)); h = 1; carried = false; }
  if (!discharging) { s = 1 - s; }
  return { s, h, box: carried };
}

// ---------- boxes on a container ship's deck ----------

/**
 * Container slots on a ship's deck, in the ship's own frame (x along, bow = +x; z across; k =
 * tier, 0 on the hatch covers). 40 ft bays between the bridge (aft) and the bow, as many rows
 * as the beam takes, stacked highest amidships and lower towards the bow so the bridge can see.
 * Sorted in the order boxes go on, so the first n slots are the boxes aboard when n are on deck:
 * bottom tiers first, bay by bay in a mixed order, so unloading takes boxes off the top here and
 * there along the ship (like the cranes working different bays).
 * Returns [{ x, z, k }].
 */
export function deckSlots(L, B, { maxTiers = 5 } = {}) {
  const x0 = -L * 0.36 + 1; // just forward of the bridge
  const x1 = L * 0.37; // where the bow narrows
  const bays = Math.max(1, Math.floor((x1 - x0) / 13));
  const rowsFull = Math.max(1, Math.floor((B - 2) / 2.5));
  const slots = [];
  for (let b = 0; b < bays; b++) {
    const x = x0 + 6.5 + b * 13;
    const f = (b + 0.5) / bays; // 0 aft .. 1 forward
    const rows = b === bays - 1 ? Math.max(1, rowsFull - 2) : rowsFull; // forward bay is narrower
    const tiers = Math.max(2, Math.round(maxTiers - Math.max(0, f - 0.6) * 5)); // lower near the bow
    const pri = rand(b, 61) * 2.2;
    for (let r = 0; r < rows; r++) {
      const z = (r - (rows - 1) / 2) * 2.5;
      for (let k = 0; k < tiers; k++) slots.push({ x, z, k, key: pri + k * 0.9 + rand(slots.length, 67) * 0.5 });
    }
  }
  slots.sort((p, q) => p.key - q.key);
  return slots.map(({ x, z, k }) => ({ x, z, k }));
}

/**
 * How full a container ship's deck is (0..1) at time t, for its call c and the terminal's crane
 * plan work(c) = { a, mid, end }. Estimates, like the yard stacks: the ship comes in loaded, the
 * cranes lift the import boxes off until mid-call (down to the boxes staying aboard for other
 * ports), then load the exports, and it sails loaded. The levels vary a little from call to call.
 */
export function deckLoad(c, t, work) {
  if (!c) return 0;
  const seed = Math.floor((c.arrive || 0) / 1000);
  const arrive = 0.72 + rand(seed, 71) * 0.2;
  const stay = 0.22 + rand(seed, 73) * 0.15; // through cargo for other ports
  const depart = 0.7 + rand(seed, 79) * 0.22;
  const w = work(c);
  if (t <= w.a) return arrive;
  if (t < w.mid) return arrive + (stay - arrive) * ((t - w.a) / (w.mid - w.a));
  if (t < w.end) return stay + (depart - stay) * ((t - w.mid) / (w.end - w.mid));
  return depart;
}

// ---------- keeping yard stacks off tracks and buildings ----------

/** Squared distance from point (px, pz) to segment a-b (all world metres). */
function segDist2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax; const dz = bz - az;
  const l = dx * dx + dz * dz;
  const k = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  const x = ax + dx * k - px; const z = az + dz * k - pz;
  return x * x + z * z;
}

function inside(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]; const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * Something to test container stack footprints against: rail lines (polylines) and building
 * outlines (rings), all as [[x, z], ...] in world metres. blocks(x, z, ang, len, wid) says if a
 * box footprint centred at x, z (long side along ang, as in the yard: x along cos, z along -sin)
 * comes within `clear` metres of a track centre line or touches a building.
 */
export function obstacleTest(lines, rings, { trackClear = 2.6, buildingClear = 1.5, cell = 50 } = {}) {
  const grid = new Map();
  const add = (k, item) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item); };
  const key = (i, j) => `${i},${j}`;
  const addBox = (item, minX, maxX, minZ, maxZ, pad) => {
    for (let i = Math.floor((minX - pad) / cell); i <= Math.floor((maxX + pad) / cell); i++) {
      for (let j = Math.floor((minZ - pad) / cell); j <= Math.floor((maxZ + pad) / cell); j++) add(key(i, j), item);
    }
  };
  for (const l of lines) {
    for (let k = 1; k < l.length; k++) {
      const [ax, az] = l[k - 1]; const [bx, bz] = l[k];
      addBox({ seg: [ax, az, bx, bz] }, Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), 20);
    }
  }
  for (const ring of rings) {
    const xs = ring.map((p) => p[0]); const zs = ring.map((p) => p[1]);
    addBox({ ring }, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), 20);
  }
  return (x, z, ang, len = 12.2, wid = 2.44) => {
    const ca = Math.cos(ang); const sa = Math.sin(ang);
    const items = new Set(grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []);
    // points along the box's long axis and its two long sides
    const pts = [];
    for (let k = -2; k <= 2; k++) {
      const u = (k / 2) * (len / 2);
      for (const v of [-wid / 2, 0, wid / 2]) pts.push([x + u * ca - v * sa, z - (u * sa + v * ca)]);
    }
    for (const it of items) {
      if (it.seg) {
        const [ax, az, bx, bz] = it.seg;
        const lim = (trackClear + wid / 2) ** 2;
        for (let k = -2; k <= 2; k++) {
          const u = (k / 2) * (len / 2);
          if (segDist2(x + u * ca, z - u * sa, ax, az, bx, bz) < lim) return true;
        }
      } else {
        const r = it.ring;
        for (const [px, pz] of pts) {
          if (inside(px, pz, r)) return true;
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            if (segDist2(px, pz, r[j][0], r[j][1], r[i][0], r[i][1]) < buildingClear ** 2) return true;
          }
        }
      }
    }
    return false;
  };
}

// ---------- port trucks ----------

/**
 * A route with a speed on each stretch: where a truck is t seconds after it set off.
 * flatDm: [x, y, ...] decimetres (y = north); kmh[i]: speed from point i to point i + 1.
 */
export class TimedPath extends Path {
  constructor(flatDm, kmh = []) {
    super(flatDm);
    const n = this.s.length;
    this.t = new Float64Array(n);
    for (let i = 1; i < n; i++) this.t[i] = this.t[i - 1] + (this.s[i] - this.s[i - 1]) / ((kmh[i - 1] || 30) / 3.6);
    this.T = n ? this.t[n - 1] : 0;
  }
  /** Distance along the route after `sec` seconds of driving. */
  sAt(sec) {
    const T = this.t;
    const n = T.length;
    if (sec <= 0) return 0;
    if (sec >= this.T) return this.len;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (T[mid] <= sec) lo = mid; else hi = mid;
    }
    return this.s[lo] + (this.s[hi] - this.s[lo]) * ((sec - T[lo]) / (T[hi] - T[lo] || 1));
  }
}

/** Day of the week (0 = Sunday) and hour of a moment in local seconds. */
const dayHour = (t) => {
  const d = new Date(t * 1000); // local seconds: the UTC getters give the local wall clock
  return [d.getUTCDay(), d.getUTCHours() + d.getUTCMinutes() / 60];
};

/**
 * How busy the terminal gate is (0..1) at a moment: open on weekdays and Saturday mornings,
 * easing up and down over the first and last hour. hours: { weekday: [6, 22], saturday: [7, 15],
 * saturdayWeight, sunday: null | [a, b] }.
 */
export function gateOpen(t, hours = {}) {
  const [day, h] = dayHour(t);
  let span = hours.weekday || [6, 22];
  let w = 1;
  if (day === 6) { span = hours.saturday; w = hours.saturdayWeight ?? 0.4; }
  if (day === 0) { span = hours.sunday; w = hours.sundayWeight ?? 0.2; }
  if (!span) return 0;
  const [a, b] = span;
  const ramp = Math.min(1, (b - a) / 4);
  return w * clamp01(Math.min(h - a, b - h) / ramp);
}

/**
 * Container trucks through the terminal gate, as a pure function of the clock (estimate).
 * Boxes by road follow the same crane plan as the stacks (terminalPlan): export boxes trucked in
 * over the days before each ship and import boxes trucked out over the days after, times the
 * road share. Some trucks drop an export and take an import in one visit (dualShare). On top,
 * a few trucks a weekday for empties and other work (baseTrucksPerWeekday). The day's trucks
 * arrive in gate hours.
 *   schedule - container ship calls ({ around(a, b) })
 *   cfg      - settings.trucks; terminal: settings.harbour.terminal
 *   exits    - [{ share, inT, outT }]: seconds from the map edge to the gate and back out
 *   slots    - [{ inT, outT }]: seconds from the gate to a spot in the stacks and back
 * trips(t) lists every truck on the move or in the yard at t:
 *   { id, phase: 'in' | 'yard' | 'out' | 'park', u: seconds into that phase, e, e2, s, ... }
 */
export function truckPlan(schedule, cfg = {}, terminal = {}, exits = [], slots = []) {
  const tp = terminalPlan(schedule, terminal);
  const half = (terminal.movesPerCall ?? 880) / 2;
  const gate = (terminal.gateDays ?? 3) * 86400;
  const road = cfg.roadShare ?? 0.6;
  const dual = cfg.dualShare ?? 0.25;
  const hours = cfg.hours || {};
  const [d0, d1] = cfg.dwellMinutes || [20, 50];
  const bump = (x) => (x > 0 && x < 1 ? 6 * x * (1 - x) : 0); // rate of the smooth step in terminalPlan
  // average gate opening over a week, so the profile moves trucks to gate hours without changing the total
  let open = 0;
  let weekdayOpen = 0;
  for (let m = 0; m < 7 * 1440; m++) {
    const g = gateOpen(4 * 86400 + m * 60, hours); // 1970-01-04 was a Sunday
    open += g;
    if (m >= 1440 && m < 2 * 1440) weekdayOpen += g;
  }
  const norm = open / (7 * 1440) || 1;
  // base trucks: baseTrucksPerWeekday on a weekday, spread by the same profile
  const baseRate = (cfg.baseTrucksPerWeekday ?? 40) / (weekdayOpen * 60 / norm);
  /** Boxes a second by road (before gate hours): exports in, imports out. */
  const boxes = (t) => {
    let exp = 0;
    let imp = 0;
    for (const c of schedule.around(t - gate - 86400, t + gate + 86400)) {
      const w = tp.work(c);
      exp += (half / gate) * bump((t - (w.a - gate)) / gate);
      imp += (half / gate) * bump((t - w.end) / gate);
    }
    return { exp: exp * road, imp: imp * road };
  };
  const cache = new Map();
  /** Expected trucks arriving at the gate in minute m, and the share bringing an export. */
  const minute = (m) => {
    let v = cache.get(m);
    if (v) return v;
    if (cache.size > 4000) cache.clear();
    const t = m * 60 + 30;
    const g = gateOpen(t, hours) / norm;
    const { exp, imp } = boxes(t);
    const visits = (exp + imp) / (1 + dual) + baseRate;
    v = { n: visits * g * 60, expShare: exp + imp > 0 ? exp / (exp + imp) : 0.5 };
    cache.set(m, v);
    return v;
  };
  const cum = [];
  let tot = 0;
  for (const e of exits) { tot += e.share ?? 1; cum.push(tot); }
  const pickExit = (r) => { const x = r * tot; for (let i = 0; i < cum.length; i++) if (x < cum[i]) return i; return cum.length - 1; };
  const maxIn = Math.max(0, ...exits.map((e) => e.inT));
  const maxOut = Math.max(0, ...exits.map((e) => e.outT));
  const maxSlot = Math.max(0, ...slots.map((s) => s.inT + s.outT));
  const span = maxSlot + d1 * 60 + maxOut;

  /** Trip k of minute m before it has a parking spot (or null if that truck doesn't exist). */
  const rawTrip = (m, k) => {
    const v = minute(m);
    if (!(rand(m, 7001 + k * 13) < v.n - k)) return null;
    const r = (j) => rand(m, 7002 + k * 13 + j);
    const e = pickExit(r(1));
    const e2 = rand(m, 7100 + k) < 0.75 ? e : pickExit(r(2)); // most go back the way they came
    const gateAt = m * 60 + r(3) * 60;
    const dwell = (d0 + r(4) * (d1 - d0)) * 60;
    const exp = r(5) < v.expShare;
    // what it carries: an export box in (or an empty chassis to collect an import), and out
    const loadedIn = exp || r(6) < dual;
    const loadedOut = !exp || r(7) < dual;
    return { id: `${m}:${k}`, m, k, e, e2, gateAt, dwell, loadedIn, loadedOut, boxColour: r(8), boxColour2: r(10), cabColour: r(9), pick: r(11) };
  };
  // Parking spots are handed out a day at a time, first come first served: a truck takes a
  // free spot (one whose last truck left at least `spare` seconds before it arrives). If every
  // spot is taken the truck doesn't come (rare: a few at the very busiest hours).
  const spare = 120;
  const days = new Map();
  const dayTrips = (day) => {
    let d = days.get(day);
    if (d) return d;
    if (days.size > 6) days.clear();
    const list = [];
    for (let m = day * 1440; m < (day + 1) * 1440; m++) {
      for (let k = 0; ; k++) { const tr = rawTrip(m, k); if (!tr) break; list.push(tr); }
    }
    list.sort((a, b) => a.gateAt - b.gateAt);
    const freeAt = slots.map(() => -Infinity);
    d = new Map();
    let dropped = 0;
    for (const tr of list) {
      const free = [];
      for (let i = 0; i < slots.length; i++) if (freeAt[i] + spare <= tr.gateAt + slots[i].inT) free.push(i);
      if (!free.length) { dropped++; continue; }
      const s = free[Math.floor(tr.pick * free.length)];
      const sl = slots[s];
      tr.s = s;
      tr.start = tr.gateAt - exits[tr.e].inT;
      tr.parked = tr.gateAt + sl.inT;
      tr.leave = tr.parked + tr.dwell;
      tr.end = tr.leave + sl.outT + exits[tr.e2].outT;
      freeAt[s] = tr.leave + 60; // and a minute to pull out
      d.set(tr.id, tr);
    }
    d.dropped = dropped;
    days.set(day, d);
    return d;
  };
  /** Trip k of minute m with its parking spot and times (or null). */
  const trip = (m, k) => dayTrips(Math.floor(m / 1440)).get(`${m}:${k}`) || null;
  const rawExists = (m, k) => rand(m, 7001 + k * 13) < minute(m).n - k;
  /** Where trip `tr` is at t: { phase, u } or null outside its time. */
  const phaseOf = (tr, t) => {
    if (!tr || t < tr.start || t >= tr.end) return null;
    if (t < tr.gateAt) return { phase: 'in', u: t - tr.start };
    if (t < tr.parked) return { phase: 'yard', u: t - tr.gateAt };
    if (t < tr.leave) return { phase: 'park', u: t - tr.parked };
    const sl = slots[tr.s] || { outT: 0 };
    if (t < tr.leave + sl.outT) return { phase: 'yardOut', u: t - tr.leave };
    return { phase: 'out', u: t - tr.leave - sl.outT };
  };
  return {
    minute, boxes, trip, phaseOf, dayTrips,
    /** Every truck on the map side of its trip at t. */
    /** delayOf(id) = seconds a truck is behind its timetable (it waited for a train or a truck). */
    trips(t, delayOf = null, extra = 0) {
      const out = [];
      for (let m = Math.floor((t - span - extra) / 60); m <= Math.floor((t + maxIn) / 60); m++) {
        for (let k = 0; ; k++) {
          if (!rawExists(m, k)) break;
          const tr = trip(m, k);
          if (!tr) continue;
          const ph = phaseOf(tr, t - (delayOf ? delayOf(tr.id) : 0));
          if (ph) { tr.phase = ph.phase; tr.u = ph.u; out.push(tr); }
        }
      }
      return out;
    },
    /** Trucks through the gate between a and b (local seconds), for checking the totals. */
    count(a, b) {
      let n = 0;
      for (let m = Math.floor(a / 60); m < Math.floor(b / 60); m++) n += minute(m).n;
      return n;
    },
  };
}

/**
 * A reach stacker serving one parked truck, u seconds after the truck stopped. It lifts the
 * export box off the truck (if it brought one) and sets it on the stack, then brings an import
 * box from the stack (if the truck is taking one) and lowers it onto the truck. Turns are made
 * in the middle of the aisle with the box held high, clear of the stacks and the truck.
 * Returns { pos: 0 home (at the block end) .. 1 at the truck, face: 0 towards the block ..
 * 1 towards the truck, lift: height of the bottom of the box it holds (m), carry: null | 'in'
 * (the export it took off) | 'out' (the import it's bringing), truckBox: the box on the truck's
 * chassis now (null | 'in' | 'out'), busy }.
 */
export function reachStackerAt(u, loadedIn, loadedOut) {
  const steps = [];
  const move = (T, p0, p1, f0, f1, l0, l1, carry, truckBox) => steps.push({ T, p0, p1, f0, f1, l0, l1, carry, truckBox });
  let tb = loadedIn ? 'in' : null;
  if (loadedIn) {
    move(8, 0, 0.5, 0, 0, 3, 3, null, 'in');
    move(8, 0.5, 0.5, 0, 1, 3, 3, null, 'in');
    move(8, 0.5, 1, 1, 1, 3, 3.2, null, 'in');
    move(6, 1, 1, 1, 1, 3.2, 1.35, null, 'in'); // spreader down onto the box
    move(8, 1, 1, 1, 1, 1.35, 4, 'in', null); // lift it off
    move(8, 1, 0.5, 1, 1, 4, 11, 'in', null);
    move(10, 0.5, 0.5, 1, 0, 11, 11, 'in', null);
    move(8, 0.5, 0, 0, 0, 11, 6, 'in', null);
    move(8, 0, 0, 0, 0, 6, 3, 'in', null); // set it on the stack
    tb = null;
  }
  if (loadedOut) {
    move(10, 0, 0, 0, 0, 3, 6, 'out', tb); // pick an import off the stack
    move(8, 0, 0.5, 0, 0, 6, 11, 'out', tb);
    move(10, 0.5, 0.5, 0, 1, 11, 11, 'out', tb);
    move(8, 0.5, 1, 1, 1, 11, 4, 'out', tb);
    move(8, 1, 1, 1, 1, 4, 1.35, 'out', tb); // lower it onto the chassis
    move(6, 1, 1, 1, 1, 1.35, 3.2, null, 'out');
    move(8, 1, 0.5, 1, 1, 3.2, 3, null, 'out');
    move(8, 0.5, 0.5, 1, 0, 3, 3, null, 'out');
    move(8, 0.5, 0, 0, 0, 3, 3, null, 'out');
    tb = 'out';
  }
  const ease = (x) => x * x * (3 - 2 * x);
  let t = u - 20; // a short wait while the driver unlocks the twistlocks
  if (t >= 0) {
    for (const st of steps) {
      if (t < st.T) {
        const k = ease(t / st.T);
        return { pos: st.p0 + (st.p1 - st.p0) * k, face: st.f0 + (st.f1 - st.f0) * k, lift: st.l0 + (st.l1 - st.l0) * k, carry: st.carry, truckBox: st.truckBox, busy: true };
      }
      t -= st.T;
    }
  }
  return { pos: 0, face: 0, lift: 3, carry: null, truckBox: u < 20 ? (loadedIn ? 'in' : null) : tb, busy: false };
}
