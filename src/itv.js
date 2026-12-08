// Terminal tractors at the container terminal: they wait under the ship-to-shore cranes, take
// each box the crane lifts off the ship to a reach stacker beside the stacks (and bring export
// boxes back for loading), on the loop worked out in itv-plan.js. Simulated: where and when
// follows the terminal's crane plan, an estimate, not tracked vehicles.
// Drawn with a few InstancedMeshes, like the road trucks.
import * as THREE from 'three';
import { ground } from './ground.js';
import { rand, reachStackerAt } from './traffic-sim.js';
import { tractorGeometry, trailerGeometry, stackerGeometry } from './trucks.js';
import { itvLayout, itvPlan, KINGPIN, REAR_AXLE, TRAILER } from './itv-plan.js';

export const BOX_COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8, 0x3c8dbc];
/** The colour of crane j's box on move k (the same on the crane, the ship and the tractor). */
export const boxColour = (j, k) => BOX_COLOURS[Math.floor(rand(k, 600 + j) * BOX_COLOURS.length)];
const CAB = 0xf4c430; // terminal tractors: yellow, so they stand out from the road trucks
const SPREADER = 6.6; // from a reach stacker's centre to its spreader
const PLACED = 48; // import boxes just set on the stacks, drawn on top of them for a while
const KEEP = 600; // seconds a box just set down stays drawn on its stack
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const M = new THREE.Matrix4();
const R = new THREE.Matrix4();
const S = new THREE.Matrix4();
const C = new THREE.Color();
const P = { a: 0, w: 0 };

export class Tractors {
  /**
   * terminal: the Terminal (its quay frame, cranes and crane plans); spots: [aMin, aMax] where
   * cranes can stand to work; bays: [a...] handover bays; edge: w of the stack block's quay side.
   */
  constructor(terminal, { spots, bays, edge, Tc, serviceAt }) {
    this.terminal = terminal;
    this.name = 'Terminal tractor';
    this.layout = itvLayout({ gauge: terminal.gauge, spots, bays });
    const N = terminal.cranes.length;
    this.plan = itvPlan(this.layout, { Tc, N, serviceAt });
    this.Tc = Tc;
    const max = N * (this.plan.m + 1);
    const group = terminal.group;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const unit = new THREE.BoxGeometry(1, 1, 1);
    unit.translate(0, 0.5, 0);
    unit.deleteAttribute('uv');
    const boxMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.tractors = new THREE.InstancedMesh(tractorGeometry(), mat, max);
    this.trailers = new THREE.InstancedMesh(trailerGeometry(), mat, max);
    this.boxes = new THREE.InstancedMesh(unit, boxMat, max);
    this.rsBodies = new THREE.InstancedMesh(stackerGeometry(), mat, bays.length);
    this.rsBoxes = new THREE.InstancedMesh(unit, boxMat, bays.length);
    this.rsSpreaders = new THREE.InstancedMesh(unit, new THREE.MeshLambertMaterial({ color: 0xd99a12 }), bays.length);
    // import boxes the reach stackers have just set on the stacks (until the stacks catch up)
    this.placed = new THREE.InstancedMesh(unit, boxMat, PLACED);
    for (const im of [this.tractors, this.trailers, this.boxes, this.rsBodies, this.rsBoxes, this.rsSpreaders, this.placed]) {
      im.frustumCulled = false;
      im.count = 0;
      group.add(im);
    }
    for (let i = 0; i < max; i++) this.tractors.setColorAt(i, C.setHex(CAB));
    for (let i = 0; i < bays.length; i++) this.rsBodies.setColorAt(i, C.setHex(0xffffff));
    this.rsBodies.count = this.rsBoxes.count = this.rsSpreaders.count = bays.length;
    // a reach stacker for each bay: home just off the stack block, working out to the tractor
    this.stackers = bays.map((a, i) => new BayStacker(this, i, a, this.layout.wBay - SPREADER, Math.min(edge + 5, this.layout.wBay - SPREADER - 8)));
    this.list = [];
    this.state = new Map(); // id -> { x, y, z, ang, on }
    this.handles = new Map();
    this.idle = false;
  }

  /**
   * Stack columns along the quay-side face of the block near quay point a (within 24 m), each
   * { x, z, nx, nz (unit step out of the block, towards the quay), slots: indices in fill order }.
   */
  columnsNear(a) {
    const T = this.terminal;
    if (!this.allCols) {
      const q = T.quay;
      const map = new Map();
      (T.slots || []).forEach((sl, i) => {
        const key = `${sl.x.toFixed(1)},${sl.z.toFixed(1)}`;
        let c = map.get(key);
        if (!c) {
          const dx = sl.x - q.x;
          const dz = sl.z - q.z;
          c = { x: sl.x, z: sl.z, ang: sl.ang, a: dx * q.along[0] + dz * q.along[1], w: -(dx * q.land[0] + dz * q.land[1]), slots: [] };
          map.set(key, c);
        }
        c.slots.push(i);
      });
      this.allCols = [...map.values()];
      // the columns in the row facing the quay
      const edge = Math.max(-Infinity, ...this.allCols.filter((c) => c.w < -(T.gauge + 45)).map((c) => c.w));
      this.faceCols = this.allCols.filter((c) => c.w > edge - 2.5);
      for (const c of this.faceCols) { c.nx = -q.land[0]; c.nz = -q.land[1]; }
    }
    return this.faceCols.filter((c) => Math.abs(c.a - a) < 24);
  }

  /** Boxes standing in a stack column now. */
  filled(col) {
    const n = this.terminal.stacks.count;
    let k = 0;
    for (const i of col.slots) if (i < n) k++;
    return k;
  }

  /** World x/z of a quay point (a along, w out over the water). */
  world(a, w, out) {
    const q = this.terminal.quay;
    out.x = q.x + q.along[0] * a - q.land[0] * w;
    out.z = q.z + q.along[1] * a - q.land[1] * w;
    return out;
  }

  /** Ground under a quay point: the quay slab, or the yard beyond it. */
  y(a, w, x, z) {
    const T = this.terminal;
    return w > -(T.gauge + 43) && T.base > 1 ? T.base : ground.heightAt(x, z);
  }

  update(t) {
    const list = this.plan.at(t);
    if (!list.length && this.idle) return;
    this.idle = !list.length;
    this.list = list;
    const seen = new Set();
    const inBay = new Map();
    let n = 0;
    const f = { x: 0, z: 0 };
    const k = { x: 0, z: 0 };
    const r = { x: 0, z: 0 };
    for (const tr of list) {
      seen.add(tr.id);
      if (tr.phase === 'bay') inBay.set(tr.trip.b, tr);
      const d = tr.drive;
      d.at(tr.s, P); this.world(P.a, P.w, f); const yf = this.y(P.a, P.w, f.x, f.z);
      d.at(tr.s - KINGPIN, P); this.world(P.a, P.w, k); const yk = this.y(P.a, P.w, k.x, k.z);
      d.at(tr.s - REAR_AXLE, P); this.world(P.a, P.w, r);
      const a1 = Math.atan2(-(f.z - k.z), f.x - k.x);
      M.makeRotationY(a1).setPosition(f.x, yf, f.z);
      this.tractors.setMatrixAt(n, M);
      const a2 = Math.atan2(-(k.z - r.z), k.x - r.x);
      M.makeRotationY(a2).setPosition(k.x, yk, k.z);
      this.trailers.setMatrixAt(n, M);
      let box = tr.box;
      if (tr.phase === 'bay') {
        const rs = this.stackers[tr.trip.b].motion(tr);
        box = rs.truckBox === 'in' ? tr.k : rs.truckBox === 'out' ? tr.k + this.plan.m : null;
      }
      if (box != null) {
        M.multiply(S.makeTranslation(0.8 - TRAILER / 2, 1.35, 0)).multiply(R.makeScale(12.2, 2.6, 2.44));
        this.boxes.setColorAt(n, C.setHex(boxColour(tr.j, box)));
      } else M.copy(ZERO);
      this.boxes.setMatrixAt(n, M);
      let st = this.state.get(tr.id);
      if (!st) { st = {}; this.state.set(tr.id, st); }
      Object.assign(st, { x: (f.x + r.x) / 2, z: (f.z + r.z) / 2, y: yk, ang: a2, on: true, tr });
      n++;
    }
    for (const [id, st] of this.state) if (!seen.has(id)) { st.on = false; st.tr = null; if (!this.handles.get(id)?.keep) this.state.delete(id); }
    for (const im of [this.tractors, this.trailers, this.boxes]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    this.drawPlaced(t);
    for (const rs of this.stackers) rs.draw(inBay.get(rs.index) || null);
    for (const im of [this.rsBodies, this.rsBoxes, this.rsSpreaders, this.placed]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Import boxes set on the stacks over the last KEEP seconds, each on top of the column the
   * reach stacker chose (the stacks themselves only count boxes, so these show where they went).
   */
  drawPlaced(t) {
    const P2 = this.plan;
    const N = this.terminal.cranes.length;
    const back = Math.ceil((KEEP + P2.C.dis + P2.Kr) / this.Tc) + 1;
    const onCol = new Map();
    let n = 0;
    for (let j = 0; j < N; j++) {
      const k1 = Math.floor(t / this.Tc - j / N);
      for (let k = k1 - back; k <= k1 && n < PLACED; k++) {
        const s = P2.svc(j, k);
        if (!s || s.mode !== 'dis') continue;
        const trip = P2.trip(j, k);
        const rs = this.stackers[trip.b];
        const at = rs.setTime(trip);
        if (t < at || t >= at + KEEP) continue;
        const col = rs.column({ j, k }, 'in');
        if (!col) continue;
        const above = onCol.get(col) || 0;
        onCol.set(col, above + 1);
        const tier = this.filled(col) + above;
        if (tier >= 5) continue; // as high as they stack here: count it in the stack
        M.makeRotationY(col.ang).multiply(S.makeScale(12.2, 2.55, 2.44)).setPosition(col.x, ground.heightAt(col.x, col.z) + tier * 2.6, col.z);
        this.placed.setMatrixAt(n, M);
        this.placed.setColorAt(n, C.setHex(boxColour(j, k)));
        n++;
      }
    }
    this.placed.count = n;
    this.placedOn = onCol;
  }

  /** Handles for the tractors drawn now, to tap and follow. */
  visibleTrucks() {
    const out = [];
    for (const [id, st] of this.state) {
      if (!st.on) continue;
      let h = this.handles.get(id);
      if (!h) { h = new Tractor(this, id); this.handles.set(id, h); }
      out.push(h);
    }
    return out;
  }
}

/** The reach stacker at one handover bay. */
class BayStacker {
  constructor(fleet, index, a, wTruck, wHome) {
    this.fleet = fleet;
    this.index = index;
    this.name = 'Reach stacker';
    this.a = a;
    this.truck = fleet.world(a, wTruck, { x: 0, z: 0 });
    this.home = fleet.world(a, wHome, { x: 0, z: 0 });
    this.cols = fleet.columnsNear(a);
    this.pos = { x: this.home.x, z: this.home.z, y: 0 };
    this.serving = null;
    this.rs = null;
    this.draw(null);
  }

  /** How much faster than reachStackerAt it works, to fit tractor tr's stop. */
  speed(tr) {
    const { off, on } = tr.trip || tr;
    return Math.max(1, (20 + (off ? 72 : 0) + (on ? 74 : 0)) / (this.fleet.plan.stop - 3));
  }

  /** What it's doing for tractor tr (in its bay): reachStackerAt, sped up to fit the stop. */
  motion(tr) {
    return reachStackerAt(tr.u * this.speed(tr), tr.trip.off, tr.trip.on);
  }

  /**
   * The stack it works for tractor tr's box (a different one each time, along the face of the
   * block): which column for the box it sets down ('in') and the one it takes from ('out').
   */
  column(tr, which) {
    if (!this.cols.length) return null;
    const k = which === 'in' ? tr.k : tr.k + this.fleet.plan.m;
    return this.cols[Math.floor(rand(k, 700 + tr.j) * this.cols.length)];
  }

  /** When it sets tractor trip tr's import box on the stack (seconds). */
  setTime(trip) {
    return trip.bayArr + (20 + 72) / this.speed(trip);
  }

  update() {} // drawn by the fleet

  draw(tr) {
    const f = this.fleet;
    this.serving = tr;
    const rs = tr ? this.motion(tr) : { pos: 0, face: 0, lift: 3, carry: null, busy: false };
    this.rs = rs;
    // where it works at the stack this time: in front of the column, facing it
    const col = tr && this.column(tr, rs.carry === 'out' || (!rs.carry && rs.truckBox === 'out') ? 'out' : 'in');
    let home = this.home;
    let stackY = 0;
    if (col) {
      home = { x: col.x + col.nx * SPREADER, z: col.z + col.nz * SPREADER };
      // the top of that stack: boxes already there (an import goes on top; an export comes off the top)
      const n = f.filled(col) + (f.placedOn?.get(col) || 0);
      stackY = (rs.carry === 'out' ? Math.max(0, n - 1) : n) * 2.6 - 3;
    }
    const x = home.x + (this.truck.x - home.x) * rs.pos;
    const z = home.z + (this.truck.z - home.z) * rs.pos;
    const y = ground.heightAt(x, z);
    Object.assign(this.pos, { x, z, y: y + 4 });
    // turns between facing the stack column and facing the tractor
    const toTruck = Math.atan2(-(this.truck.z - home.z), this.truck.x - home.x);
    const toCol = col ? Math.atan2(-(col.z - home.z), col.x - home.x) : toTruck + Math.PI;
    let turn = toTruck - toCol;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn <= -Math.PI) turn += 2 * Math.PI;
    const ang = toCol + turn * rs.face;
    this.ang = ang;
    M.makeRotationY(ang).setPosition(x, y, z);
    f.rsBodies.setMatrixAt(this.index, M);
    // near the stack the box is held at the stack's height, at the tractor at the chassis'
    const lift = Math.max(0, rs.lift + stackY * (1 - rs.pos));
    const sx = x + Math.cos(ang) * SPREADER;
    const sz = z - Math.sin(ang) * SPREADER;
    M.makeRotationY(ang + Math.PI / 2).multiply(R.makeScale(6.1, 0.45, 0.6)).setPosition(sx, y + lift + 2.6, sz);
    f.rsSpreaders.setMatrixAt(this.index, M);
    if (rs.carry && tr) {
      M.makeRotationY(ang + Math.PI / 2).multiply(R.makeScale(12.2, 2.6, 2.44)).setPosition(sx, y + lift, sz);
      f.rsBoxes.setColorAt(this.index, C.setHex(boxColour(tr.j, rs.carry === 'in' ? tr.k : tr.k + f.plan.m)));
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
    if (!this.serving) return 'Waiting for the next terminal tractor';
    if (!rs?.busy) return 'Done with this tractor';
    if (rs.carry === 'in') return rs.face > 0.5 ? 'Lifting an import box off a terminal tractor' : 'Setting an import box on the stack';
    if (rs.carry === 'out') return rs.face > 0.5 ? 'Lowering an export box onto a terminal tractor' : 'Taking an export box from the stack';
    return 'Moving between the stack and a terminal tractor';
  }
  details() {
    return [['Machine', 'Reach stacker (DP World Saint John works its yard with reach stackers)'], ['Moves', 'Simulated, following the crane plan (estimate)']];
  }
}

const FP = new THREE.Matrix4();

/** One terminal tractor, to tap and follow. */
class Tractor {
  constructor(fleet, id) {
    this.fleet = fleet;
    this.id = id;
    this.name = fleet.name;
    this.isTruck = true; // parks out of sight when the ship's work is done: following stops then
  }
  get st() { return this.fleet.state.get(this.id); }
  get visible() { return !!this.st?.on; }
  points() { const st = this.st; return st?.on ? [{ x: st.x, y: (st.y ?? 0) + 3, z: st.z }] : []; }
  position() { const st = this.st; return st?.on ? { x: st.x, z: st.z, offMap: false } : { x: st?.x ?? 0, z: st?.z ?? 0, offMap: true }; }
  setHighlight(on) { this.keep = on; }
  footprint() {
    const st = this.st;
    if (!st?.on) return { rings: this.rings || [] };
    if (!this.rings) this.rings = [{ y: 0.5, ring: [[-10, -2.6], [10, -2.6], [10, 2.6], [-10, 2.6]] }];
    FP.makeRotationY(st.ang ?? 0).setPosition(st.x, st.y ?? 0, st.z);
    return { rings: this.rings, matrix: FP };
  }

  status() {
    const tr = this.st?.tr;
    if (!tr) return 'Parked in the yard';
    const T = this.fleet.terminal;
    const crane = T.units?.[tr.j]?.name || 'its crane';
    const job = this.fleet.plan.svc(tr.j, tr.k)?.job;
    const ship = job && (job.c.real || job.c.live) ? `the ${job.c.ship}` : 'the ship';
    const s = this.fleet.plan.svc(tr.j, tr.k);
    if (tr.phase === 'back') return tr.box != null ? `Bringing an export box for ${ship} to ${crane}` : `Heading to ${crane} for the next box off ${ship}`;
    if (tr.phase === 'crane') {
      if (s?.mode === 'dis') return tr.box != null ? `Under ${crane} with an import box off ${ship}, about to head for the stacks` : `Waiting under ${crane} for a box off ${ship}`;
      return tr.box != null ? `Under ${crane}, waiting for it to lift the export box onto ${ship}` : `Under ${crane}, box lifted off, about to head back to the stacks`;
    }
    if (tr.phase === 'out') return tr.box != null ? `Taking an import box off ${ship} to the stacks` : 'Heading back to the stacks for another box';
    const rs = this.fleet.stackers[tr.trip.b]?.motion(tr);
    if (rs?.carry === 'in') return 'At the stacks · the reach stacker is lifting its box off';
    if (rs?.carry === 'out') return 'At the stacks · the reach stacker is bringing an export box';
    return 'At the stacks, by a reach stacker';
  }

  details() {
    return [['Machine', 'Terminal tractor and chassis, carrying boxes between the cranes and the stacks'], ['Moves', 'Simulated, following the crane plan (estimate)']];
  }
}
