// Container trucks to and from the DP World terminal, on the real streets (routes worked out at
// build time in scripts/trucks.mjs). How many and when follows the terminal's crane plan
// (truckPlan in traffic-sim.js): an estimate, not tracked trucks. Every truck is a pure function
// of the clock, so scrubbing time back and forth always shows the same trucks in the same places.
// All trucks are drawn with a few InstancedMeshes (a handful of draw calls on a phone).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box } from './traffic-geom.js';
import { TimedPath, truckPlan, extendFlat } from './traffic-sim.js';
import { ground } from './ground.js';

const MAX = 160; // trucks drawn at once (a busy weekday has about 30 on the map)
const LANE = 1.8; // metres right of the road's centre line (drive on the right)
const EDGE_RUN = 300; // routes carry on this far past the map edge, so trucks drive off it
const KINGPIN = 4.6; // from the cab front back to where the trailer hangs on
const TRAILER = 13.6;
const REAR_AXLE = KINGPIN + 11.6; // trailer's rear axle, from the cab front
const CAB_COLOURS = [0xc0392b, 0xf1f1f1, 0x1f4e8c, 0x2d2f33, 0xe0b43a, 0x2e7d4f, 0x8a8f96, 0xd35400];
const BOX_COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8, 0x3c8dbc];

/** Tractor unit, front at x = 0, pointing along +x; cab is white (tinted per truck). */
function tractorGeometry() {
  const dark = 0x2a2c30;
  return mergeGeometries([
    box(6.2, 0.55, 2.3, -3.1, 0.55, dark), // frame
    box(2.3, 2.5, 2.5, -1.25, 1.0, 0xffffff), // cab
    box(0.15, 0.9, 2.2, -0.05, 2.3, 0x1b2430), // windscreen
    box(1.1, 0.95, 2.5, -0.6, 0.15, dark), box(2.6, 0.95, 2.5, -4.6, 0.15, dark), // wheels
  ]);
}
/** Container chassis, kingpin end at x = 0, running back along -x. */
function trailerGeometry() {
  const dark = 0x6a6e75;
  return mergeGeometries([
    box(TRAILER, 0.3, 2.4, 0.8 - TRAILER / 2, 1.05, dark),
    box(2.6, 0.95, 2.5, -(REAR_AXLE - KINGPIN), 0.15, 0x26282b),
  ]);
}

const P = { x: 0, z: 0 };
const Q = { x: 0, z: 0 };
const M = new THREE.Matrix4();
const R = new THREE.Matrix4();
const S = new THREE.Matrix4();
const C = new THREE.Color();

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
      // in from past the map edge; out to past it
      inPath: new TimedPath(extendFlat(e.in.p, EDGE_RUN, 0), [e.in.v[0], ...e.in.v]),
      outPath: new TimedPath(extendFlat(e.out.p, 0, EDGE_RUN), [...e.out.v, e.out.v[e.out.v.length - 1]]),
    }));
    this.slots = data.slots.map((s) => ({ ...s, inPath: new TimedPath(s.in.p, s.in.v), outPath: new TimedPath(s.out.p, s.out.v) }));
    this.plan = truckPlan(schedule, this.cfg, terminal || {},
      this.exits.map((e) => ({ share: e.share, inT: e.inPath.T, outT: e.outPath.T })),
      this.slots.map((s) => ({ inT: s.inPath.T, outT: s.outPath.T })));
    this.routes = new Map(); // whole drives, joined once and kept: "in:e:s" / "out:s:e"

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.tractors = new THREE.InstancedMesh(tractorGeometry(), mat, MAX);
    this.trailers = new THREE.InstancedMesh(trailerGeometry(), mat, MAX);
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    g.deleteAttribute('uv');
    this.boxes = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX);
    for (const im of [this.tractors, this.trailers, this.boxes]) {
      im.frustumCulled = false; // they move; bounds would go stale
      im.count = 0;
      layer.group.add(im);
    }
    // per-truck state from the last frame: id -> { x, z, y, ang, on }
    this.state = new Map();
    this.handles = new Map();
    this.list = [];
  }

  /** The whole drive in (map edge -> gate -> spot in the stacks) or out (spot -> gate -> edge). */
  route(dir, a, b) {
    const k = `${dir}:${a}:${b}`;
    let r = this.routes.get(k);
    if (r) return r;
    if (dir === 'in') {
      const e = this.exits[a].in;
      const s = this.slots[b].in;
      const p = extendFlat(e.p, EDGE_RUN, 0).concat(s.p.slice(2));
      r = { path: new TimedPath(p, [e.v[0], ...e.v, ...s.v]), s0: 0 };
    } else {
      const s = this.slots[a].out;
      const e = this.exits[b].out;
      // a short run-up behind the parking spot, so the trailer starts out straight behind the cab
      const p = extendFlat(s.p.concat(e.p.slice(2)), 25, EDGE_RUN);
      r = { path: new TimedPath(p, [15, ...s.v, ...e.v, e.v[e.v.length - 1]]), s0: 25 };
      r.t0 = r.path.t[1];
    }
    this.routes.set(k, r);
    return r;
  }

  /** Where trip tr's cab front is: { route, s }, from its phase. */
  where(tr) {
    if (tr.phase === 'in' || tr.phase === 'yard') {
      const r = this.route('in', tr.e, tr.s);
      return { path: r.path, s: r.path.sAt(tr.phase === 'in' ? tr.u : tr.gateAt - tr.start + tr.u) };
    }
    if (tr.phase === 'park') {
      const r = this.route('in', tr.e, tr.s);
      return { path: r.path, s: r.path.len };
    }
    const r = this.route('out', tr.s, tr.e2);
    const u = tr.phase === 'yardOut' ? tr.u : tr.u + this.slots[tr.s].outPath.T;
    return { path: r.path, s: r.path.sAt(r.t0 + u) };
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
    const d = ground.deckAt(x, z, 'road', near);
    return d ?? ground.heightAt(x, z);
  }

  update(t) {
    const trips = this.plan.trips(t);
    const seen = new Set();
    let n = 0;
    const front = { x: 0, z: 0 };
    const king = { x: 0, z: 0 };
    const rear = { x: 0, z: 0 };
    const back = { x: 0, z: 0 };
    for (const tr of trips) {
      const { path, s } = this.where(tr);
      this.lane(path, s, front);
      this.lane(path, s - KINGPIN, king);
      this.lane(path, s - REAR_AXLE, rear);
      seen.add(tr.id);
      let st = this.state.get(tr.id);
      if (!st) { st = { trip: tr }; this.state.set(tr.id, st); }
      st.trip = tr;
      const cx = (front.x + rear.x) / 2;
      const cz = (front.z + rear.z) / 2;
      st.x = cx; st.z = cz;
      st.on = this.layer.onMap(front.x, front.z) || this.layer.onMap(rear.x, rear.z);
      if (!st.on || n >= MAX) continue;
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
      path.at(s - REAR_AXLE, back); // (centre-line point only for the angle; the lane shift is parallel)
      const a2 = Math.atan2(-(king.z - rear.z), king.x - rear.x);
      st.ang = a2;
      M.makeRotationY(a2).multiply(R.makeRotationZ(Math.atan2(yk - yr, REAR_AXLE - KINGPIN)));
      M.setPosition(king.x, yk, king.z);
      this.trailers.setMatrixAt(n, M);
      // the box on it, if it carries one (an export on the way in, an import on the way out)
      const inbound = tr.phase === 'in' || tr.phase === 'yard' || (tr.phase === 'park' && tr.u < 300);
      const loaded = inbound ? tr.loadedIn : tr.loadedOut;
      if (loaded) {
        M.multiply(S.makeTranslation(0.8 - TRAILER / 2, 1.35, 0)).multiply(R.makeScale(12.2, 2.6, 2.44));
      } else M.makeScale(0, 0, 0);
      this.boxes.setMatrixAt(n, M);
      this.boxes.setColorAt(n, C.setHex(BOX_COLOURS[Math.floor(tr.boxColour * BOX_COLOURS.length)]));
      n++;
    }
    for (const id of this.state.keys()) if (!seen.has(id)) this.state.delete(id);
    for (const id of this.handles.keys()) if (!seen.has(id) && !this.handles.get(id).keep) this.handles.delete(id);
    this.list = trips;
    for (const im of [this.tractors, this.trailers, this.boxes]) {
      im.count = n;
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
    if (!this.rings) this.rings = [{ y: 0.5, ring: [[-11.5, -2.6], [11.5, -2.6], [11.5, 2.6], [-11.5, 2.6]] }];
    FP.makeRotationY(st.ang ?? 0).setPosition(st.x, st.y ?? 0, st.z);
    return { rings: this.rings, matrix: FP };
  }

  status(t, fmt) {
    const tr = this.trip;
    const ph = tr && this.fleet.plan.phaseOf(tr, t);
    if (!ph) return 'Off the map';
    const ex = this.fleet.exits;
    const from = ex[tr.e];
    const to = ex[tr.e2];
    if (ph.phase === 'in') return tr.loadedIn ? `Bringing a box for export in from ${from.name}` : `Coming in from ${from.name} to pick up a box`;
    if (ph.phase === 'yard') return tr.loadedIn ? 'Through the gate, taking its box to the stacks' : 'Through the gate, heading to the stacks';
    if (ph.phase === 'park') return `At the stacks · leaves about ${fmt(tr.leave)}`;
    return tr.loadedOut ? `Taking an imported box out by ${to.name}` : `Heading out empty by ${to.name}`;
  }

  /** Card rows. The trip is simulated; the street route and the yearly figure are labelled. */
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
