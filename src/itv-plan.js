// Terminal tractors (internal transfer vehicles, ITVs) that carry boxes between the ship-to-shore
// cranes and the stacks. Pure functions and plain objects only (no three.js), so the plan can be
// checked in Node.
//
// Everything is in quay terms: a = metres along the quay (the crane rail), w = metres out over
// the water from the quay edge (inland is negative). The tractors drive one way round a loop:
//
//   - along the quay between the crane legs, in an inbound lane (landside), three work lanes where
//     they stop under a crane, and an outbound lane (waterside), all heading +a;
//   - round the east end, back along the apron behind the cranes heading -a, past a row of
//     handover bays beside the nearest stack block, where a reach stacker takes the box off (or
//     puts one on);
//   - round the west end into the inbound lane again.
//
// Each crane works to a fixed rhythm: one move every Tc seconds, crane j's moves starting at
// (k + j / N) * Tc (k = 0, 1, 2 ... counted from 1970, N = cranes on the rail), so every move of
// every crane has its own time slot, Tc / N apart. A tractor leaves a crane so as to pass the
// east end of the quay a fixed time after its move's slot, and reaches the west end a fixed time
// after that, whichever bay it stopped at. All tractors drive the shared lanes at the same speeds,
// so on any shared lane two of them are always at least a quarter slot apart: they never meet.
// (Loading moves run half a slot later than unloading ones, and the stop at a bay moves a tractor
// on by a quarter slot, so the four kinds never share a slot.)
// Each crane has three work lanes and uses them in turn, so a tractor can pull in under the crane
// while the ones before it are still waiting to leave from the other lanes.

export const KINGPIN = 4.6; // from the cab front back to where the chassis hangs on
export const TRAILER = 13.6;
export const REAR_AXLE = KINGPIN + 11.6;
export const LENGTH = KINGPIN + TRAILER - 0.8; // the whole tractor and chassis, about 17.4 m
export const BOX_BACK = KINGPIN + TRAILER / 2 - 0.8; // cab front to the middle of the box on the chassis

const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

/**
 * A drive in quay terms, with a speed (m/s) at each point: where a tractor is t seconds in.
 * Built piece by piece; finish() works out the times, slowing down into a stop at the end and
 * speeding up away from one at the start (stopAt = metres along where it stands at the start).
 */
export class Drive {
  constructor() { this.a = []; this.w = []; this.v = []; this.marks = {}; }
  get last() { const n = this.a.length; return [this.a[n - 1], this.w[n - 1]]; }
  add(a, w, v) { this.a.push(a); this.w.push(w); this.v.push(v); return this; }
  /** Straight on to (a1, w1), a point every `step` metres. */
  line(a1, w1, v, step = 2) {
    const [a0, w0] = this.last;
    const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, w1 - w0) / step));
    for (let i = 1; i <= n; i++) this.add(a0 + ((a1 - a0) * i) / n, w0 + ((w1 - w0) * i) / n, v);
    return this;
  }
  /** Change lanes: on to a1 while easing across to w1 (an S bend). */
  bend(a1, w1, v) {
    const [a0, w0] = this.last;
    const n = Math.max(4, Math.ceil(Math.abs(a1 - a0)));
    for (let i = 1; i <= n; i++) this.add(a0 + ((a1 - a0) * i) / n, w0 + (w1 - w0) * smooth(i / n), v);
    return this;
  }
  /** Quarter turn round a centre (ca, cw), from angle f0 to f1 (radians, a = cos, w = sin). */
  arc(ca, cw, r, f0, f1, v) {
    const n = Math.max(4, Math.ceil((Math.abs(f1 - f0) * r) / 1.5));
    for (let i = 1; i <= n; i++) {
      const f = f0 + ((f1 - f0) * i) / n;
      this.add(ca + Math.cos(f) * r, cw + Math.sin(f) * r, v);
    }
    return this;
  }
  mark(name) { this.marks[name] = this.a.length - 1; return this; }

  finish({ stopAt = null, stopEnd = true, accel = 1.5 } = {}) {
    const n = this.a.length;
    const s = new Float64Array(n);
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(this.a[i] - this.a[i - 1], this.w[i] - this.w[i - 1]);
    const v = Float64Array.from(this.v);
    // speed limits from stopping and starting (v² = 2 a d), and from slow stretches ahead
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * accel * (s[i + 1] - s[i])));
    if (stopEnd) for (let i = 0; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(2 * accel * (s[n - 1] - s[i])) + 0.3);
    if (stopAt != null) for (let i = 0; i < n; i++) if (s[i] >= stopAt) v[i] = Math.min(v[i], Math.sqrt(2 * accel * (s[i] - stopAt)) + 0.3);
    const t = new Float64Array(n);
    for (let i = 1; i < n; i++) t[i] = t[i - 1] + (s[i] - s[i - 1]) / Math.max(0.3, (v[i] + v[i - 1]) / 2);
    this.s = s;
    this.t = t;
    this.len = s[n - 1];
    this.T = t[n - 1];
    return this;
  }
  /** Seconds from the start to metre s. */
  tAt(s) {
    const i = this.index(s);
    const f = (s - this.s[i]) / (this.s[i + 1] - this.s[i] || 1);
    return this.t[i] + (this.t[i + 1] - this.t[i]) * f;
  }
  /** Seconds from the start to a marked point. */
  tMark(name) { return this.t[this.marks[name]]; }
  index(s) {
    let lo = 0;
    let hi = this.s.length - 1;
    if (s <= 0) return 0;
    if (s >= this.len) return hi - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.s[mid] <= s) lo = mid; else hi = mid; }
    return lo;
  }
  /** Metres along after `sec` seconds. */
  sAt(sec) {
    const T = this.t;
    if (sec <= 0) return 0;
    if (sec >= this.T) return this.len;
    let lo = 0;
    let hi = T.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= sec) lo = mid; else hi = mid; }
    return this.s[lo] + (this.s[hi] - this.s[lo]) * ((sec - T[lo]) / (T[hi] - T[lo] || 1));
  }
  /** Point at metre s (out = { a, w }); before the start it carries on straight back. */
  at(s, out = { a: 0, w: 0 }) {
    const i = this.index(s);
    const f = (s - this.s[i]) / (this.s[i + 1] - this.s[i] || 1);
    out.a = this.a[i] + (this.a[i + 1] - this.a[i]) * f;
    out.w = this.w[i] + (this.w[i + 1] - this.w[i]) * f;
    return out;
  }
}

const KMH = 1 / 3.6;
const lanesW = (g, i) => -3.2 - ((g - 2.4) / 5) * (i + 0.5);

/**
 * The tractors' lanes and drives along one quay.
 *   gauge: crane rail gauge (m); spots: [aMin, aMax], the range of crane positions to serve;
 *   bays: [a, ...] middle of each handover bay (where the box sits); wBack: the back lane (w).
 */
export function itvLayout({ gauge, spots, bays, wBack = null, lane = 18, turn = 12 }) {
  const g = gauge;
  const L = {
    gauge: g,
    // five lanes between the crane legs (the legs and their bogies are 2.4 m wide, on the rails
    // at w = -2 and -2 - gauge): outbound (waterside), three work lanes, inbound (landside)
    wOut: lanesW(g, 0),
    wWork: [lanesW(g, 1), lanesW(g, 2), lanesW(g, 3)],
    wIn: lanesW(g, 4),
    wBack: wBack ?? -2 - g - 26,
    bays,
    v: lane * KMH,
    vt: turn * KMH,
    R: 9,
    spots,
  };
  L.wBay = L.wBack - 8;
  // a tractor stops with its box under the crane: its cab front is BOX_BACK further on
  L.A1 = spots[1] + BOX_BACK + 16 + 3; // east end of the quay lanes
  L.A0 = spots[0] + BOX_BACK - 31.6 - 3; // west end
  const cache = new Map();
  const memo = (key, make) => { let d = cache.get(key); if (!d) { if (cache.size > 400) cache.clear(); d = make(); cache.set(key, d); } return d; };
  const { v, vt, R } = L;
  /** From the east end of the quay lanes round onto the back lane. */
  const eastTurn = (d) => d.arc(L.A1, L.wOut - R, R, Math.PI / 2, 0, vt).line(L.A1 + R, L.wBack + R, vt).arc(L.A1, L.wBack + R, R, 0, -Math.PI / 2, vt);
  /** From the back lane round into the inbound quay lane. */
  const westTurn = (d) => d.arc(L.A0, L.wBack + R, R, -Math.PI / 2, -Math.PI, vt).line(L.A0 - R, L.wIn - R, vt).arc(L.A0, L.wIn - R, R, Math.PI, Math.PI / 2, vt);
  /**
   * Out from under a crane (cab front at `front`, in work lane `lane`), along the outbound lane,
   * round the east end and back along the apron into bay b. Starts 20 m into the drive (the
   * metres before are the straight the tractor stands on).
   */
  L.out = (front, lane, b) => memo(`o${front.toFixed(1)},${lane},${b}`, () => {
    const wl = L.wWork[lane];
    const bf = bays[b] - BOX_BACK; // cab front at the bay (heading -a)
    const d = new Drive().add(front - 20, wl, v).line(front, wl, v);
    d.line(front + 2, wl, v).bend(front + 16, L.wOut, v).line(L.A1, L.wOut, v).mark('A1');
    eastTurn(d);
    d.line(bf + 28, L.wBack, v).bend(bf + 14, L.wBay, v).line(bf, L.wBay, v);
    return d.finish({ stopAt: 20 });
  });
  /** Out of bay b, back along the apron, round the west end and in under a crane. */
  L.back = (b, front, lane) => memo(`b${b},${front.toFixed(1)},${lane}`, () => {
    const wl = L.wWork[lane];
    const bf = bays[b] - BOX_BACK;
    const d = new Drive().add(bf + 20, L.wBay, v).line(bf, L.wBay, v);
    d.line(bf - 4, L.wBay, v).bend(bf - 18, L.wBack, v).line(L.A0, L.wBack, v);
    westTurn(d);
    d.mark('A0').line(front - 31.6, L.wIn, v).bend(front - 15.6, wl, v).line(front, wl, v);
    return d.finish({ stopAt: 20 });
  });
  /** The back lane on its own (no bay): east end to west end, for the shared timing. */
  L.ring = memo('ring', () => {
    const d = new Drive().add(L.A1 - 30, L.wOut, v).line(L.A1, L.wOut, v).mark('A1');
    eastTurn(d);
    d.line(L.A0, L.wBack, v);
    westTurn(d);
    d.mark('A0').line(L.A0 + 30, L.wIn, v);
    return d.finish({ stopEnd: false });
  });
  return L;
}

/**
 * The tractor plan: where every tractor is at any moment, a pure function of the clock.
 *   layout: itvLayout(...); Tc: seconds per crane move; N: cranes on the rail;
 *   serviceAt(j, k): crane j's move k, or null when it isn't working a ship then:
 *     { a: metres along the quay where the crane stands, mode: 'dis' (box off the ship) | 'load' }
 *   stopMin: the shortest stop at a bay (s), for the reach stacker to swap the box.
 */
export function itvPlan(layout, { Tc, N, serviceAt, stopMin = 32 }) {
  const L = layout;
  const D = Tc / N; // one slot
  const lane = (k) => ((k % 3) + 3) % 3;
  const nb = L.bays.length;
  // how long a tractor takes from under the crane to the east end, and from the west end to under it
  const f0 = L.spots[0] + BOX_BACK;
  const f1 = L.spots[1] + BOX_BACK;
  const toA1 = (front, ln) => { const d = L.out(front, ln, 0); return d.tMark('A1') - d.tAt(20); };
  const fromA0 = (front, ln) => { const d = L.back(0, front, ln); return d.T - d.tMark('A0'); };
  const outMax = Math.max(toA1(f0, 0), toA1(f0, 2));
  const inMax = Math.max(fromA0(f1, 0), fromA0(f1, 2));
  // when it passes the east end, after its move's slot: unloading (the box is let go 71% of the
  // way through the move) and loading (lifted off 20% of the way through), half a slot apart
  const C = { dis: Math.ceil((0.74 * Tc + 2 + outMax) / D) * D };
  const nLoad = Math.floor((C.dis - (0.23 * Tc + 2 + outMax)) / D - 0.5);
  C.load = C.dis - (nLoad + 0.5) * D;
  // the back lane: east end to west end, with a stop at a bay; a quarter slot on from the slots
  const ring = L.ring.tMark('A0') - L.ring.tMark('A1');
  const bayIn = (b) => { const d = L.out(L.A1 - 29, 0, b); return d.T - d.tMark('A1'); };
  const bayOut = (b) => { const d = L.back(b, L.A0 + 37, 0); return d.tMark('A0') - d.tAt(20); };
  let detour = 0;
  for (let b = 0; b < nb; b++) detour = Math.max(detour, bayIn(b) + bayOut(b));
  // (a stop of at least stopMin; tractors pass the west end a quarter or three quarters of a
  // slot off the east-end slots, so the bays' slots never fall on the others)
  const Kr = ring + (Math.ceil((detour + stopMin - ring) / (D / 2) - 0.5) / 2 + 0.25) * D;
  // ready under the crane: unloading, before the spreader comes down (half way through the
  // move); loading, before the move starts
  const ready = { dis: 0.5 * Tc - 2, load: -0.05 * Tc - 2 };
  const m = Math.ceil((C.dis + Kr + inMax - ready.load) / Tc);
  // bays: tractors that brought a box (unloading) use the even ones, those fetching one the odd
  // ones; within each, every third slot (crane j's tractors always use the same pair)
  const bayOf = (j, k, mode) => ((((N * k + j) % 3) + 3) % 3) * 2 + (mode === 'load' ? 1 : 0);
  if (nb < 6) throw new Error('six handover bays needed');
  const B = (j, k) => (k + j / N) * Tc;
  const svcCache = new Map();
  const svc = (j, k) => {
    const key = j * 1e9 + k;
    if (svcCache.has(key)) return svcCache.get(key);
    if (svcCache.size > 2000) svcCache.clear();
    const s = serviceAt(j, k);
    const out = s ? { ...s, j, k, lane: lane(k), front: s.a + BOX_BACK, B: B(j, k) } : null;
    svcCache.set(key, out);
    return out;
  };
  const tripCache = new Map();
  /**
   * The drive after move k of crane j (or, with s = null, a tractor setting out from the
   * stacks to serve move k + m): times and drives.
   */
  const trip = (j, k) => {
    const key = j * 1e9 + k;
    if (tripCache.has(key)) return tripCache.get(key);
    if (tripCache.size > 400) tripCache.clear();
    const s = svc(j, k);
    const nx = svc(j, k + m);
    const b = bayOf(j, k, s ? s.mode : 'dis');
    const tA1 = B(j, k) + C[s ? s.mode : 'dis'];
    const tA0 = tA1 + Kr;
    const r = { j, k, s, nx, b };
    if (s) {
      r.out = L.out(s.front, s.lane, b);
      r.dep = tA1 - (r.out.tMark('A1') - r.out.tAt(20));
      r.bayArr = r.dep + (r.out.T - r.out.tAt(20));
    }
    const back = L.back(b, nx ? nx.front : L.A1 - 40, nx ? nx.lane : 0);
    r.bayLeave = tA0 - (back.tMark('A0') - back.tAt(20));
    if (!s) r.bayArr = r.bayLeave - 1;
    if (nx) { r.back = back; r.arr = tA0 + (back.T - back.tMark('A0')); }
    // at the bay: the reach stacker lifts off the box it brought, and puts on the next one
    r.off = !!s && s.mode === 'dis';
    r.on = !!nx && nx.mode === 'load';
    tripCache.set(key, r);
    return r;
  };
  /**
   * Every tractor at moment t: [{ id, j, k (the move it last served or is about to), phase:
   * 'crane' | 'out' | 'bay' | 'back', drive, s (metres along it), box: null | k of the box on it,
   * bay, u (seconds into a bay stop), trip }].
   */
  const at = (t) => {
    const out = [];
    const back = Math.ceil((C.dis + Kr) / Tc) + 2;
    for (let j = 0; j < N; j++) {
      const k1 = Math.floor(t / Tc - j / N);
      for (let k = k1 - back; k <= k1 + m + 1; k++) {
        const s = svc(j, k);
        if (!s) continue;
        const id = `${j}:${((k % m) + m) % m}`;
        // the tractor serving move k: on its way from the bay (where it was after move k - m, or
        // where it sets out from at the start of a ship's work), under the crane, out to a bay
        const prev = trip(j, k - m);
        const tr = trip(j, k);
        if (t < prev.bayLeave || t >= tr.bayLeave) continue;
        if (t < prev.arr) {
          out.push({ id, j, k, phase: 'back', drive: prev.back, s: prev.back.sAt(t - prev.bayLeave + prev.back.tAt(20)), box: prev.on ? k : null, trip: prev });
        } else if (t < tr.dep) {
          const u = (t - s.B) / Tc;
          const box = s.mode === 'dis' ? (u >= 0.71 ? k : null) : (u < 0.16 ? k : null);
          out.push({ id, j, k, phase: 'crane', drive: prev.back, s: prev.back.len, box, trip: prev });
        } else if (t < tr.bayArr) {
          out.push({ id, j, k, phase: 'out', drive: tr.out, s: tr.out.sAt(t - tr.dep + tr.out.tAt(20)), box: s.mode === 'dis' ? k : null, trip: tr });
        } else {
          out.push({ id, j, k, phase: 'bay', drive: tr.out, s: tr.out.len, u: t - tr.bayArr, trip: tr });
        }
      }
    }
    return out;
  };
  return { m, C, Kr, D, at, trip, svc, bayOf, layout: L, B, stop: Kr - detour };
}

/**
 * The terminal's stack columns (every spot a pile of boxes can stand): { x, z, ang, slots:
 * indices of its tiers in the order the stacks fill }. Worked out once per terminal.
 */
export function stackColumns(T) {
  if (T.columns) return T.columns;
  const map = new Map();
  (T.slots || []).forEach((sl, i) => {
    const key = `${sl.x.toFixed(1)},${sl.z.toFixed(1)}`;
    let c = map.get(key);
    if (!c) { c = { x: sl.x, z: sl.z, ang: sl.ang, slots: [] }; map.set(key, c); }
    c.slots.push(i);
  });
  T.columns = [...map.values()];
  return T.columns;
}

/** Boxes standing in a stack column now. */
export function filledIn(T, col) {
  const n = T.stacks.count;
  let k = 0;
  for (const i of col.slots) if (i < n) k++;
  return k;
}
