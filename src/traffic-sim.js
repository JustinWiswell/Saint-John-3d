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
export function liveCallsFor(live, berthId, nowMs, maxAgeHours = 6) {
  if (!live || !Array.isArray(live.calls) || !live.updated) return [];
  if (!(nowMs - Date.parse(live.updated) < maxAgeHours * 3600e3)) return [];
  return live.calls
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
  return {
    D, legTime: leg.T,
    at(t) {
      const c = schedule.latest(t);
      if (!c) return { b: 0, dir: 1, moving: false, where: 'terminal' };
      const { out, back } = times(c);
      if (t < out) return { b: 0, dir: 1, moving: false, where: 'terminal', next: out };
      if (t < out + leg.T) return { b: leg.at(t - out), dir: 1, moving: true, where: 'out' };
      if (t < back - leg.T) return { b: D, dir: -1, moving: false, where: 'away', next: back - leg.T };
      if (t < back) return { b: D - leg.at(t - (back - leg.T)), dir: -1, moving: true, where: 'in', next: back };
      return { b: 0, dir: 1, moving: false, where: 'terminal' };
    },
  };
}
