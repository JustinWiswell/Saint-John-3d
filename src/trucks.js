// Container trucks to and from the DP World terminal, on the real streets (routes worked out at
// build time in scripts/trucks.mjs and scripts/truck-yard.mjs), and the reach stackers that load
// them. How many and when follows the terminal's crane plan (truckPlan in traffic-sim.js): an
// estimate, not tracked trucks.
//
// Each truck runs to its timetable, a pure function of the clock, except that it stops for a
// train at a level crossing and for the truck in front of it. That wait is kept as a delay
// (seconds behind its timetable) while the clock runs normally, and forgotten when the clock
// jumps (scrubbing), so any moment still looks sensible.
// Everything is drawn with a few InstancedMeshes (a handful of draw calls on a phone).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint } from './traffic-geom.js';
import { TimedPath, truckPlan, extendFlat, reachStackerAt, rand } from './traffic-sim.js';
import { ground } from './ground.js';
import { stackColumns, filledIn } from './itv-plan.js';

const PLACED = 40; // boxes just set on the stacks, drawn on top of them
const KEEP = 600; // seconds they stay drawn
const MAX = 160; // trucks drawn at once (a busy weekday has about 30 on the map)
const LANE = 1.8; // metres right of the path (drive on the right; yard paths allow for it)
const EDGE_RUN = 300; // routes carry on this far past the map edge, so trucks drive off it
const RUN_UP = 25; // a straight run behind each parking spot, for the trailer
const KINGPIN = 4.6; // from the cab front back to where the trailer hangs on
const TRAILER = 13.6;
const REAR_AXLE = KINGPIN + 11.6; // trailer's rear axle, from the cab front
const LENGTH = KINGPIN + TRAILER - 0.8; // whole truck, about 17.4 m
const GAP = 6; // a truck stops this far behind the one in front
const MAX_DELAY = 900; // waits longer than this are given up on
const CAB_COLOURS = [0xc0392b, 0xf1f1f1, 0x1f4e8c, 0x2d2f33, 0xe0b43a, 0x2e7d4f, 0x8a8f96, 0xd35400];
const BOX_COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8, 0x3c8dbc];
const boxHex = (tr, which) => BOX_COLOURS[Math.floor((which === 'in' ? tr.boxColour : tr.boxColour2) * BOX_COLOURS.length)];

/** Tractor unit, front at x = 0, pointing along +x; cab is white (tinted per truck). */
export function tractorGeometry() {
  const dark = 0x2a2c30;
  return mergeGeometries([
    box(6.2, 0.55, 2.3, -3.1, 0.55, dark), // frame
    box(2.3, 2.5, 2.5, -1.25, 1.0, 0xffffff), // cab
    box(0.15, 0.9, 2.2, -0.05, 2.3, 0x1b2430), // windscreen
    box(1.1, 0.95, 2.5, -0.6, 0.15, dark), box(2.6, 0.95, 2.5, -4.6, 0.15, dark), // wheels
  ]);
}
/** Container chassis, kingpin end at x = 0, running back along -x. */
export function trailerGeometry() {
  return mergeGeometries([
    box(TRAILER, 0.3, 2.4, 0.8 - TRAILER / 2, 1.05, 0x6a6e75),
    box(2.6, 0.95, 2.5, -(REAR_AXLE - KINGPIN), 0.15, 0x26282b),
  ]);
}
/** Reach stacker, centre at 0, facing +x: body, counterweight, cab, wheels and boom. Yellow. */
export function stackerGeometry() {
  const y = 0xf2b01e;
  const tyre = 0x1b1d20;
  const boom = new THREE.BoxGeometry(9.5, 0.9, 0.9).toNonIndexed();
  boom.rotateZ(0.42);
  boom.translate(1.4, 4.0, 0);
  return mergeGeometries([
    box(7.2, 1.6, 3.4, 0, 0.6, y), // body
    box(1.6, 1.6, 3.4, -3.2, 2.2, y), // counterweight
    box(1.8, 2.2, 1.4, 0.4, 2.2, 0x2a2c30, -1.0), // cab
    box(1.3, 1.1, 3.6, 2.4, 0, tyre), box(1.3, 1.1, 3.6, -2.4, 0, tyre), // wheels
    paint(boom, y),
  ]);
}
const SPREADER = 6.6; // from a reach stacker's centre to its spreader, along where it faces

const P = { x: 0, z: 0 };
const Q = { x: 0, z: 0 };
const M = new THREE.Matrix4();
const R = new THREE.Matrix4();
const S = new THREE.Matrix4();
const C = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class TruckFleet {
  /**
   * layer: the TrafficLayer; data: traffic.json "trucks" ({ exits, slots }); cfg: settings.trucks;
   * terminal: settings.harbour.terminal; schedule: container ship calls at the terminal.
   */
  constructor(layer, data, cfg, terminal, schedule) {
    this.layer = layer;
    this.cfg = cfg || {};
    this.name = this.cfg.name || 'Container truck';
    this.exits = data.exits.map((e) => ({
      ...e,
      // a place on the map (stop) ends on its street; the rest drive on off the map's edge
      run: e.stop ? 0.1 : EDGE_RUN,
      inPath: new TimedPath(extendFlat(e.in.p, e.stop ? 0.1 : EDGE_RUN, 0), [e.in.v[0], ...e.in.v]),
      outPath: new TimedPath(extendFlat(e.out.p, 0, e.stop ? 0.1 : EDGE_RUN), [...e.out.v, e.out.v[e.out.v.length - 1]]),
    }));
    this.slots = data.slots.map((s) => ({ ...s, inPath: new TimedPath(s.in.p, s.in.v), outPath: new TimedPath(s.out.p, s.out.v) }));
    this.plan = truckPlan(schedule, this.cfg, terminal || {},
      this.exits.map((e) => ({ share: e.share, inT: e.inPath.T, outT: e.outPath.T })),
      this.slots.map((s) => ({ inT: s.inPath.T, outT: s.outPath.T })));
    this.routes = new Map(); // whole drives, joined once and kept: "in:e:s" / "out:s:e"
    this.zones = this.conflictZones();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.tractors = new THREE.InstancedMesh(tractorGeometry(), mat, MAX);
    this.trailers = new THREE.InstancedMesh(trailerGeometry(), mat, MAX);
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    g.deleteAttribute('uv');
    const boxMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.boxes = new THREE.InstancedMesh(g, boxMat, MAX);
    // reach stackers: one per parking spot, with the box each is carrying and its spreader
    const n = Math.max(1, this.slots.length);
    this.rsBodies = new THREE.InstancedMesh(stackerGeometry(), mat, n);
    this.rsBoxes = new THREE.InstancedMesh(g, boxMat, n);
    this.rsSpreaders = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xd99a12 }), n);
    // boxes a reach stacker has just set on a stack, drawn there for a while (the stacks only count boxes)
    this.placed = new THREE.InstancedMesh(g, boxMat, PLACED);
    this.placed.frustumCulled = false;
    this.placed.count = 0;
    layer.group.add(this.placed);
    this.justPlaced = [];
    for (const im of [this.tractors, this.trailers, this.boxes, this.rsBodies, this.rsBoxes, this.rsSpreaders]) {
      im.frustumCulled = false; // they move; bounds would go stale
      im.count = 0;
      layer.group.add(im);
    }
    this.stackers = this.slots.map((s, i) => new ReachStacker(this, s, i));
    this.rsBodies.count = this.rsBoxes.count = this.rsSpreaders.count = this.stackers.length;
    this.state = new Map(); // id -> { x, z, y, ang, on, front, king, rear, tail, w }
    this.delay = new Map(); // id -> seconds behind timetable
    this.handles = new Map();
    this.list = [];
    this.lastT = null;
  }

  /** The whole drive in (map edge -> gate -> parking spot) or out (spot -> gate -> map edge). */
  route(dir, a, b) {
    const k = `${dir}:${a}:${b}`;
    let r = this.routes.get(k);
    if (r) return r;
    const cross = [];
    const add = (list, off) => { for (const c of list || []) cross.push({ s: c.s + off, x: c.x, z: -c.y }); };
    if (dir === 'in') {
      const ex = this.exits[a];
      const sl = this.slots[b];
      const p = extendFlat(ex.in.p, ex.run, 0).concat(sl.in.p.slice(2));
      add(ex.in.x, ex.run);
      add(sl.in.x, ex.inPath.len);
      r = { path: new TimedPath(p, [ex.in.v[0], ...ex.in.v, ...sl.in.v]), t0: 0, cross };
    } else {
      const sl = this.slots[a];
      const ex = this.exits[b];
      // a short straight run-up behind the parking spot, so the trailer starts out behind the cab
      const p = extendFlat(sl.out.p.concat(ex.out.p.slice(2)), RUN_UP, ex.run);
      add(sl.out.x, RUN_UP);
      add(ex.out.x, RUN_UP + sl.outPath.len);
      r = { path: new TimedPath(p, [15, ...sl.out.v, ...ex.out.v, ex.out.v[ex.out.v.length - 1]]), cross };
      r.t0 = r.path.t[1];
    }
    this.routes.set(k, r);
    return r;
  }

  /** Where trip tr's cab front is: { path, s, cross }, from its phase. */
  where(tr) {
    if (tr.phase === 'in' || tr.phase === 'yard' || tr.phase === 'park') {
      const r = this.route('in', tr.e, tr.s);
      const s = tr.phase === 'park' ? r.path.len : r.path.sAt(tr.phase === 'in' ? tr.u : tr.gateAt - tr.start + tr.u);
      const ls = s - this.exits[tr.e].inPath.len;
      return { path: r.path, s, cross: r.cross, leg: ls >= -20 ? `i${tr.s}` : null, ls };
    }
    const r = this.route('out', tr.s, tr.e2);
    const u = tr.phase === 'yardOut' ? tr.u : tr.u + this.slots[tr.s].outPath.T;
    const s = r.path.sAt(r.t0 + u);
    const ls = s - RUN_UP;
    return { path: r.path, s, cross: r.cross, leg: ls - LENGTH <= this.slots[tr.s].outPath.len ? `o${tr.s}` : null, ls };
  }

  /**
   * Where the yard's drives cross or run head-on into each other (two routes coming within 3 m,
   * not side by side in the same direction): for each drive ("i3" = in to spot 3, "o3" = out of
   * it) a list of { other, a0, a1 (metres along this drive), b0, b1 (along the other) }. Only one
   * truck at a time is let through each of these, like a junction with a give-way rule.
   */
  conflictZones() {
    const legs = [];
    this.slots.forEach((sl, i) => { legs.push({ id: `i${i}`, path: sl.inPath }, { id: `o${i}`, path: sl.outPath }); });
    const STEP = 1;
    const CELL = 4;
    const grid = new Map();
    const A = { x: 0, z: 0 };
    const C1 = { x: 0, z: 0 };
    const C2 = { x: 0, z: 0 };
    for (const [li, L] of legs.entries()) {
      L.pts = [];
      for (let s = 0; s <= L.path.len; s += STEP) {
        this.lane(L.path, s, A);
        L.path.at(Math.max(0, s - 1.5), P);
        L.path.at(Math.min(L.path.len, s + 1.5), Q);
        const h = Math.atan2(Q.z - P.z, Q.x - P.x);
        // the lane, and where a trailer cuts across the inside of a bend (the chord of 12 m)
        const mid = { x: 0, z: 0 };
        this.lane(L.path, Math.max(0, s - 6), C1);
        this.lane(L.path, Math.min(L.path.len, s + 6), C2);
        mid.x = (C1.x + C2.x) / 2; mid.z = (C1.z + C2.z) / 2;
        for (const [x, z, main] of [[A.x, A.z, true], [mid.x, mid.z, false]]) {
          if (!main && Math.hypot(x - A.x, z - A.z) < 0.4) continue;
          const pt = { x, z, h, s, li, main };
          L.pts.push(pt);
          const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(pt);
        }
      }
    }
    // a point lies in drive li's own lane, going the same way (shared stretch of road)
    const onLane = (li, p) => {
      const gx = Math.floor(p.x / CELL); const gz = Math.floor(p.z / CELL);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const q of grid.get(`${gx + dx},${gz + dz}`) || []) {
          if (q.li !== li || !q.main || Math.hypot(p.x - q.x, p.z - q.z) > 1.2) continue;
          let dh = Math.abs(p.h - q.h) % (2 * Math.PI);
          if (dh > Math.PI) dh = 2 * Math.PI - dh;
          if (dh < 0.6) return true;
        }
      }
      return false;
    };
    const pairs = new Map(); // "a,b" -> [[sa, sb], ...]
    for (const [li, L] of legs.entries()) {
      for (const p of L.pts) {
        const gx = Math.floor(p.x / CELL); const gz = Math.floor(p.z / CELL);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          for (const q of grid.get(`${gx + dx},${gz + dz}`) || []) {
            if (q.li <= li) continue;
            // lane to lane 3.2 m; where a trailer cuts a bend, it must actually reach the other
            if (Math.hypot(p.x - q.x, p.z - q.z) > (p.main && q.main ? 3.2 : 2.6)) continue;
            let dh = Math.abs(p.h - q.h) % (2 * Math.PI);
            if (dh > Math.PI) dh = 2 * Math.PI - dh;
            if (dh < 0.45) continue; // same way, side by side: just following
            if (onLane(q.li, p) || onLane(li, q)) continue; // sharing one lane the same way: following
            const key = `${li},${q.li}`;
            if (!pairs.has(key)) pairs.set(key, []);
            pairs.get(key).push([p.s, q.s]);
          }
        }
      }
    }
    const zones = new Map(legs.map((L) => [L.id, []]));
    for (const [key, list] of pairs) {
      const [a, b] = key.split(',').map(Number);
      list.sort((u, v) => u[0] - v[0]);
      // runs of nearby metres along drive a, each one zone
      let run = null;
      const flush = () => {
        if (!run) return;
        zones.get(legs[a].id).push({ other: legs[b].id, a0: run.a0, a1: run.a1, b0: run.b0, b1: run.b1 });
        zones.get(legs[b].id).push({ other: legs[a].id, a0: run.b0, a1: run.b1, b0: run.a0, b1: run.a1 });
      };
      // one zone per stretch where the two drives meet (a head-on bit and the turn just after
      // it are one junction: a truck must be let through both at once, or two can lock up)
      for (const [sa, sb] of list) {
        if (run && sa - run.a1 < 40 && sb > run.b0 - 40 && sb < run.b1 + 40 && sa - run.a0 < 80 && Math.max(sb, run.b1) - Math.min(sb, run.b0) < 80) {
          run.a1 = sa; run.b0 = Math.min(run.b0, sb); run.b1 = Math.max(run.b1, sb);
        } else { flush(); run = { a0: sa, a1: sa, b0: sb, b1: sb }; }
      }
      flush();
    }
    return zones;
  }

  /** A truck on the other drive of zone z that has the junction, or is about to take it first. */
  zoneBlocker(st, live) {
    const { leg, ls } = st.w;
    if (!leg) return null;
    const NEAR = 12; // metres before a zone at which a truck asks for it
    for (const z of this.zones.get(leg) || []) {
      const toGo = z.a0 - ls;
      if (toGo > NEAR || ls - LENGTH > z.a1) continue; // not there yet, or all through it
      const mineIn = toGo <= 0;
      for (const o of live) {
        if (o === st || !o.on || o.trip.phase === 'park' || o.w.leg !== z.other) continue;
        const theirGo = z.b0 - o.w.ls;
        if (theirGo > NEAR || o.w.ls - LENGTH > z.b1) continue;
        const theirsIn = theirGo <= 0;
        if (mineIn && !theirsIn) continue; // I'm in it: they wait
        if (theirsIn && !mineIn) return o;
        // both waiting at it, or both somehow in it: the one nearer goes first
        if (theirGo < toGo - 0.5 || (Math.abs(theirGo - toGo) <= 0.5 && o.trip.id < st.trip.id)) return o;
      }
    }
    return null;
  }

  /** Point on a path, moved over into the right-hand lane. */
  lane(path, s, out) {
    path.at(s - 2, P);
    path.at(s + 2, Q);
    let dx = Q.x - P.x;
    let dz = Q.z - P.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    path.at(s, out);
    out.x += -dz * LANE;
    out.z += dx * LANE;
    return out;
  }

  surface(x, z, near) {
    return ground.roadY(x, z, near);
  }

  /** Front, kingpin, rear axle and tail of a trip where its timetable (less its delay) puts it. */
  place(tr, st) {
    const w = this.where(tr);
    st.w = w;
    st.front = this.lane(w.path, w.s, st.front || { x: 0, z: 0 });
    st.king = this.lane(w.path, w.s - KINGPIN, st.king || { x: 0, z: 0 });
    st.rear = this.lane(w.path, w.s - REAR_AXLE, st.rear || { x: 0, z: 0 });
    st.tail = this.lane(w.path, w.s - LENGTH, st.tail || { x: 0, z: 0 });
    st.x = (st.front.x + st.rear.x) / 2;
    st.z = (st.front.z + st.rear.z) / 2;
    st.on = this.layer.onMap(st.front.x, st.front.z) || this.layer.onMap(st.rear.x, st.rear.z);
  }

  /** Rail cars at a crossing: standing on it, or a moving train coming up to it. */
  railBlocks(x, z) {
    for (const v of this.layer.vehicles) {
      if (v.centres) {
        const near = v.state?.moving ? 50 : 13;
        for (const c of v.centres) if (c.on && Math.hypot(c.x - x, c.z - z) < near) return true;
      } else if (v.railPts) {
        const near = v.railMoving ? 35 : 13;
        for (const c of v.railPts) if (Math.hypot(c.x - x, c.z - z) < near) return true;
      }
    }
    return false;
  }

  /** What truck st must stop for now: 'train', another truck's state, or null. */
  blocker(st, live) {
    const { w } = st;
    for (const c of w.cross) {
      const ahead = c.s - w.s;
      if (ahead > 6 && ahead < 16 && this.railBlocks(c.x, c.z)) { st.why = 'train'; return 'train'; }
    }
    // where each truck will be over its next dozen metres, to see paths about to cross
    const fut = (o) => {
      if (o.futAt === this.frame) return o.fut;
      o.futAt = this.frame;
      o.fut = [0, 3, 6, 9, 12, 15].map((d) => this.lane(o.w.path, o.w.s + d, { x: 0, z: 0 }));
      return o.fut;
    };
    st.why = 'zone';
    const z = this.zoneBlocker(st, live);
    if (z) return z;
    st.why = 'truck';
    const mine = fut(st);
    for (const o of live) {
      if (o === st || !o.on || o.trip.phase === 'park') continue;
      if (st.w.leg && o.w.leg) continue; // both in the yard: the junction zones decide
      if (Math.hypot(o.front.x - st.front.x, o.front.z - st.front.z) > 40) continue;
      const theirs = fut(o);
      for (let i = 0; i < mine.length; i++) {
        let hit = -1;
        for (let j = 0; j < theirs.length; j++) {
          if (Math.hypot(mine[i].x - theirs[j].x, mine[i].z - theirs[j].z) < 3.2) { hit = j; break; }
        }
        // both about to use the same bit of road: the one further from it gives way
        if (hit >= 0) {
          if (i > hit || (i === hit && st.trip.id > o.trip.id)) return o;
          break;
        }
      }
    }
    const fx = st.front.x - st.king.x;
    const fz = st.front.z - st.king.z;
    const fl = Math.hypot(fx, fz) || 1;
    const dx = fx / fl;
    const dz = fz / fl;
    for (const o of live) {
      if (o === st || !o.on) continue;
      // points every ~2 m down the other truck, so one that has cut in alongside counts too
      const a = o.front;
      const b = o.tail;
      if (Math.hypot(a.x - st.front.x, a.z - st.front.z) > LENGTH + GAP + 6) continue;
      for (let k = 0; k <= 9; k++) {
        const rx = a.x + ((b.x - a.x) * k) / 9 - st.front.x;
        const rz = a.z + ((b.z - a.z) * k) / 9 - st.front.z;
        const along = rx * dx + rz * dz;
        if (along > 0.3 && along < GAP + 3 && Math.abs(rx * dz - rz * dx) < 2.7) return o;
      }
    }
    return null;
  }

  update(t) {
    // the clock ran on normally: waits carry over; it jumped (scrubbing): start afresh
    const dt = this.lastT == null ? Infinity : t - this.lastT;
    this.lastT = t;
    this.frame = (this.frame || 0) + 1;
    const running = dt > 0 && dt <= 20;
    if (!running && dt !== 0) { this.delay.clear(); this.justPlaced.length = 0; }
    this.now = t;
    const delayOf = (id) => this.delay.get(id) || 0;
    const trips = this.plan.trips(t, delayOf, MAX_DELAY);
    const seen = new Set();
    const live = [];
    for (const tr of trips) {
      seen.add(tr.id);
      let st = this.state.get(tr.id);
      if (!st) { st = {}; this.state.set(tr.id, st); }
      st.trip = tr;
      this.place(tr, st);
      live.push(st);
    }
    // who has to wait: for a train at a level crossing ahead, or for the truck in front
    if (running) {
      const hold = [];
      for (const st of live) {
        if (st.trip.phase === 'park' || !st.on || delayOf(st.trip.id) > MAX_DELAY) continue;
        const b = this.blocker(st, live);
        if (b) hold.push([st, b]);
      }
      // two trucks each waiting for the other (nose to nose at a corner): the earlier one goes
      for (const [st, b] of hold) {
        // (never one waiting its turn at a junction: the other one has it)
        if (b !== 'train' && st.why !== 'zone' && hold.some(([a, c]) => a === b && c === st)
          && (b.why === 'zone' || st.trip.start < b.trip.start)) continue;
        this.delay.set(st.trip.id, delayOf(st.trip.id) + dt);
        const ph = this.plan.phaseOf(st.trip, t - delayOf(st.trip.id));
        if (ph) { st.trip.phase = ph.phase; st.trip.u = ph.u; this.place(st.trip, st); }
      }
    }
    // draw
    let n = 0;
    const parkedAt = new Map(); // parking spot -> the truck standing in it
    for (const st of live) {
      const tr = st.trip;
      if (tr.phase === 'park') parkedAt.set(tr.s, tr);
      if (!st.on || n >= MAX) continue;
      const { front, king, rear } = st;
      const yf = this.surface(front.x, front.z, st.y);
      const yk = this.surface(king.x, king.z, st.y ?? yf);
      const yr = this.surface(rear.x, rear.z, st.y ?? yf);
      st.y = yk;
      // tractor: from its front to the kingpin
      const a1 = Math.atan2(-(front.z - king.z), front.x - king.x);
      M.makeRotationY(a1).multiply(R.makeRotationZ(Math.atan2(yf - yk, KINGPIN)));
      M.setPosition(front.x, yf, front.z);
      this.tractors.setMatrixAt(n, M);
      this.tractors.setColorAt(n, C.setHex(CAB_COLOURS[Math.floor(tr.cabColour * CAB_COLOURS.length)]));
      // trailer: hangs from the kingpin, its rear axle following the road
      const a2 = Math.atan2(-(king.z - rear.z), king.x - rear.x);
      st.ang = a2;
      M.makeRotationY(a2).multiply(R.makeRotationZ(Math.atan2(yk - yr, REAR_AXLE - KINGPIN)));
      M.setPosition(king.x, yk, king.z);
      this.trailers.setMatrixAt(n, M);
      // its box: the export it brought until a reach stacker lifts it off, then the import
      let which = null;
      if (tr.phase === 'in' || tr.phase === 'yard') which = tr.loadedIn ? 'in' : null;
      else if (tr.phase === 'park') which = reachStackerAt(tr.u, tr.loadedIn, tr.loadedOut).truckBox;
      else which = tr.loadedOut ? 'out' : null;
      if (which) {
        M.multiply(S.makeTranslation(0.8 - TRAILER / 2, 1.35, 0)).multiply(R.makeScale(12.2, 2.6, 2.44));
        this.boxes.setColorAt(n, C.setHex(boxHex(tr, which)));
      } else M.copy(ZERO);
      this.boxes.setMatrixAt(n, M);
      n++;
    }
    for (const id of this.state.keys()) if (!seen.has(id)) { this.state.delete(id); this.delay.delete(id); }
    for (const id of this.handles.keys()) if (!seen.has(id) && !this.handles.get(id).keep) this.handles.delete(id);
    this.list = trips;
    for (const im of [this.tractors, this.trailers, this.boxes]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    // reach stackers
    for (const rs of this.stackers) rs.draw(parkedAt.get(rs.index) || null);
    // boxes just set on the stacks: on top of their column, until KEEP seconds have passed
    this.justPlaced = this.justPlaced.filter((b) => t >= b.at && t < b.at + KEEP).slice(-PLACED);
    const T = this.layer.terminal;
    const onCol = new Map();
    this.justPlaced.forEach((b, i) => {
      const above = onCol.get(b.col) || 0;
      onCol.set(b.col, above + 1);
      const tier = (T ? filledIn(T, b.col) : 0) + above;
      if (tier >= 5) { M.copy(ZERO); } else {
        M.makeRotationY(b.col.ang).multiply(S.makeScale(12.2, 2.55, 2.44)).setPosition(b.col.x, ground.heightAt(b.col.x, b.col.z) + tier * 2.6, b.col.z);
      }
      this.placed.setMatrixAt(i, M);
      this.placed.setColorAt(i, C.setHex(b.colour));
    });
    this.placed.count = this.justPlaced.length;
    this.placedOn = onCol;
    for (const im of [this.rsBodies, this.rsBoxes, this.rsSpreaders, this.placed]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /** A handle for one truck's trip, to tap and follow it like the other vehicles. */
  handle(id) {
    let h = this.handles.get(id);
    if (!h) { h = new Truck(this, id); this.handles.set(id, h); }
    return h;
  }

  /** Handles for the trucks drawn on the map now. */
  visibleTrucks() {
    const out = [];
    for (const [id, st] of this.state) if (st.on) out.push(this.handle(id));
    return out;
  }

  // the fleet itself isn't tapped or cycled through (its trucks are, through handles)
  get visible() { return false; }
  points() { return []; }
  position() { return { x: 0, z: 0, offMap: true }; }
  setHighlight() {}
  status() { return ''; }
}

/** One reach stacker, working the trucks that park in one spot of a transfer row. */
class ReachStacker {
  constructor(fleet, slot, index) {
    this.fleet = fleet;
    this.index = index;
    this.name = 'Reach stacker';
    this.home = { x: slot.rs.home[0], z: -slot.rs.home[1] };
    this.truck = { x: slot.rs.truck[0], z: -slot.rs.truck[1] };
    this.toTruck = Math.atan2(-(this.truck.z - this.home.z), this.truck.x - this.home.x);
    this.pos = { x: this.home.x, z: this.home.z, y: 0 };
    this.serving = null;
    this.rs = null;
    fleet.rsBodies.setColorAt(index, C.setHex(0xffffff));
  }

  update() {} // drawn by the fleet, after the trucks have moved

  /**
   * The stacks it can work from its spot. A reach stacker takes a box by its long side, so it
   * works the outer rows of the blocks from the aisles between them: from the truck it backs out
   * to the block end, turns into the aisle and stands beside a stack a bay or two in, facing
   * across the block. Each entry: { col, stand (where it stands), mouth (the aisle's end) }.
   * (Worked out once, when the terminal's stacks exist.)
   */
  columns() {
    if (this.cols) return this.cols;
    const T = this.fleet.layer.terminal;
    if (!T?.slots) return [];
    const all = stackColumns(T);
    const key = (x, z) => `${Math.round(x / 1.5)},${Math.round(z / 1.5)}`;
    const at = new Set(all.map((c) => key(c.x, c.z)));
    const dx = this.home.x - this.truck.x;
    const dz = this.home.z - this.truck.z;
    const l = Math.hypot(dx, dz) || 1;
    const ex = dx / l; // from the truck towards the block end
    const ez = dz / l;
    const out = [];
    for (const c of all) {
      const rx = c.x - this.home.x;
      const rz = c.z - this.home.z;
      const along = rx * ex + rz * ez;
      const side = rx * -ez + rz * ex;
      if (along < 0 || along > 30 || Math.abs(side) > 26) continue;
      // across the block (the box's short way), and which side of it is an open aisle
      const vx = -Math.sin(c.ang);
      const vz = -Math.cos(c.ang);
      for (const sgn of [1, -1]) {
        if (at.has(key(c.x + vx * sgn * 2.9, c.z + vz * sgn * 2.9))) continue;
        const stand = { x: c.x + vx * sgn * SPREADER, z: c.z + vz * sgn * SPREADER };
        // that spot in the aisle must be clear of every stack
        if (all.some((o) => Math.hypot(o.x - stand.x, o.z - stand.z) < 3.5)) continue;
        const back = (stand.x - this.home.x) * ex + (stand.z - this.home.z) * ez;
        out.push({ col: c, stand, mouth: { x: stand.x - ex * back, z: stand.z - ez * back } });
      }
    }
    this.cols = out;
    return out;
  }

  draw(tr) {
    const f = this.fleet;
    this.serving = tr;
    const rs = tr ? reachStackerAt(tr.u, tr.loadedIn, tr.loadedOut) : { pos: 0, face: 0, lift: 3, carry: null, busy: false };
    this.rs = rs;
    // the stack it works this time (a different one for each truck; a truck that drops one box
    // and takes another is served from the same stack), and the top of it
    const cols = this.columns();
    const which = rs.carry || (rs.truckBox === 'out' ? 'out' : 'in');
    const spot = tr && cols.length ? cols[Math.floor(rand(tr.m, 900 + tr.k * 7 + (which === 'out' && !tr.loadedIn ? 1 : 0)) * cols.length)] : null;
    const col = spot?.col || null;
    let stackY = 0;
    if (col) {
      const n = filledIn(f.layer.terminal, col) + (f.placedOn?.get(col) || 0);
      stackY = (which === 'out' ? Math.max(0, n - 1) : n) * 2.6 - 3;
    }
    // it has just let go of an import box on the stack: that box stays there
    if (this.held === 'in' && rs.carry !== 'in' && this.heldCol && this.heldTr === tr) {
      f.justPlaced.push({ col: this.heldCol, colour: boxHex(tr, 'in'), at: f.now });
    }
    this.held = rs.carry;
    this.heldCol = col;
    this.heldTr = tr;
    // where it is: on the way from the truck to the block end, then along the aisle to the stack
    // (pos 1 = at the truck, 0 = beside the stack)
    let x;
    let z;
    if (spot) {
      const l1 = Math.hypot(spot.mouth.x - this.truck.x, spot.mouth.z - this.truck.z);
      const l2 = Math.hypot(spot.stand.x - spot.mouth.x, spot.stand.z - spot.mouth.z);
      const d = (1 - rs.pos) * (l1 + l2);
      if (d <= l1) { const k = l1 ? d / l1 : 1; x = this.truck.x + (spot.mouth.x - this.truck.x) * k; z = this.truck.z + (spot.mouth.z - this.truck.z) * k; }
      else { const k = (d - l1) / (l2 || 1); x = spot.mouth.x + (spot.stand.x - spot.mouth.x) * k; z = spot.mouth.z + (spot.stand.z - spot.mouth.z) * k; }
    } else {
      x = this.home.x + (this.truck.x - this.home.x) * rs.pos;
      z = this.home.z + (this.truck.z - this.home.z) * rs.pos;
    }
    const y = ground.heightAt(x, z);
    Object.assign(this.pos, { x, z, y: y + 4 });
    // turns between facing the stack (across the block, at its long side) and facing the truck
    // (the box it holds lies across its front, so it meets each box by the long side)
    const toTruck = Math.atan2(-(this.truck.z - this.home.z), this.truck.x - this.home.x);
    const toCol = spot ? Math.atan2(-(col.z - spot.stand.z), col.x - spot.stand.x) : toTruck + Math.PI;
    let turn = toTruck - toCol;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn <= -Math.PI) turn += 2 * Math.PI;
    const ang = toCol + turn * rs.face;
    this.ang = ang;
    M.makeRotationY(ang).setPosition(x, y, z);
    f.rsBodies.setMatrixAt(this.index, M);
    // near the stack the box is held at the stack's height, at the truck at the chassis'
    const lift = Math.max(0, rs.lift + stackY * (1 - rs.pos));
    const sx = x + Math.cos(ang) * SPREADER;
    const sz = z - Math.sin(ang) * SPREADER;
    // the spreader runs across the front (along the box it holds), at the top of the box
    M.makeRotationY(ang + Math.PI / 2).multiply(R.makeScale(6.1, 0.45, 0.6)).setPosition(sx, y + lift + 2.6, sz);
    f.rsSpreaders.setMatrixAt(this.index, M);
    if (rs.carry && tr) {
      M.makeRotationY(ang + Math.PI / 2).multiply(R.makeScale(12.2, 2.6, 2.44)).setPosition(sx, y + lift, sz);
      f.rsBoxes.setColorAt(this.index, C.setHex(boxHex(tr, rs.carry)));
    } else M.copy(ZERO);
    f.rsBoxes.setMatrixAt(this.index, M);
  }

  get visible() { return true; }
  points() { return [this.pos]; }
  position() { return { x: this.pos.x, z: this.pos.z, offMap: false }; }
  setHighlight() {}
  footprint() {
    if (!this.rings) this.rings = [{ y: 0.5, ring: [[-5, -2.4], [8.5, -2.4], [8.5, 2.4], [-5, 2.4]] }];
    this.fp = (this.fp || new THREE.Matrix4()).makeRotationY(this.ang || 0).setPosition(this.pos.x, this.pos.y - 4, this.pos.z);
    return { rings: this.rings, matrix: this.fp };
  }
  status() {
    const rs = this.rs;
    if (!this.serving) return 'Waiting for the next truck';
    if (!rs?.busy) return 'Done with this truck';
    if (rs.carry === 'in') return rs.face > 0.5 ? 'Lifting a box off a truck' : 'Setting a box on the stack';
    if (rs.carry === 'out') return rs.face > 0.5 ? 'Lowering a box onto a truck' : 'Taking a box from the stack to a truck';
    return 'Moving between the stack and a truck';
  }
  details() {
    return [['Machine', 'Reach stacker (DP World Saint John works its yard with reach stackers)'], ['Moves', 'Simulated, for the simulated trucks']];
  }
}

const FP = new THREE.Matrix4();

/** One truck's trip, as a vehicle the app can tap, follow and show a card for. */
class Truck {
  constructor(fleet, id) {
    this.fleet = fleet;
    this.id = id;
    const [m, k] = id.split(':').map(Number);
    this.trip = fleet.plan.trip(m, k);
    this.name = fleet.name;
    this.isTruck = true; // leaves the map at the end of its trip: the app stops following then
  }
  get st() { return this.fleet.state.get(this.id); }
  get visible() { return !!this.st?.on; }
  points() {
    const st = this.st;
    return st?.on ? [{ x: st.x, y: (st.y ?? 0) + 3, z: st.z }] : [];
  }
  position() {
    const st = this.st;
    return st ? { x: st.x, z: st.z, offMap: !st.on } : { x: 0, z: 0, offMap: true };
  }
  setHighlight(on) { this.keep = on; } // keep the handle while it's followed
  footprint() {
    const st = this.st;
    if (!st?.on) return { rings: this.rings || [] };
    if (!this.rings) this.rings = [{ y: 0.5, ring: [[-10, -2.6], [10, -2.6], [10, 2.6], [-10, 2.6]] }];
    FP.makeRotationY(st.ang ?? 0).setPosition(st.x, st.y ?? 0, st.z);
    return { rings: this.rings, matrix: FP };
  }

  status(t, fmt) {
    const tr = this.trip;
    const d = this.fleet.delay.get(this.id) || 0;
    const ph = tr && this.fleet.plan.phaseOf(tr, t - d);
    if (!ph) return 'Off the map';
    const ex = this.fleet.exits;
    const from = ex[tr.e];
    const to = ex[tr.e2];
    const st = this.st;
    const waiting = st && ph.phase !== 'park' ? this.fleet.blocker(st, [...this.fleet.state.values()]) : null;
    const wait = waiting === 'train' ? ' · waiting for a train to clear the crossing' : waiting ? ' · waiting for the truck ahead' : '';
    if (ph.phase === 'in') return (tr.loadedIn ? `Bringing a box for export in from ${from.name}` : `Coming in from ${from.name} to pick up a box`) + wait;
    if (ph.phase === 'yard') return (tr.loadedIn ? 'Through the gate, taking its box to the stacks' : 'Through the gate, heading to the stacks') + wait;
    if (ph.phase === 'park') {
      const rs = reachStackerAt(ph.u, tr.loadedIn, tr.loadedOut);
      const what = !rs.busy ? (ph.u < 30 ? 'waiting for the reach stacker' : 'getting ready to leave')
        : rs.carry === 'in' ? 'the reach stacker is lifting its box off'
          : rs.carry === 'out' ? 'the reach stacker is bringing its import box' : 'the reach stacker is at work';
      return `At the stacks · ${what} · leaves about ${fmt(tr.leave + d)}`;
    }
    return (tr.loadedOut ? `Taking an imported box out by ${to.name}` : `Heading out empty by ${to.name}`) + wait;
  }

  /** Card rows. The trip is simulated; the yearly figure is labelled an estimate. */
  details() {
    const tr = this.trip;
    const ex = this.fleet.exits;
    const rows = [['Trip', 'Simulated']];
    if (tr) {
      const a = ex[tr.e];
      const b = ex[tr.e2];
      if (a) rows.push(['Came from', a.to ? `${a.name} (${a.to})` : a.name]);
      if (b) rows.push(['Heading to', b.to ? `${b.name} (${b.to})` : b.name]);
    }
    rows.push(['Port trucks', 'About 150 to 350 a weekday (2025 estimate)']);
    return rows;
  }
}
