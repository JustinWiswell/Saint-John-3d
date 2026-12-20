// The container terminal: ship-to-shore cranes along the container berth that lift boxes off
// and onto the container ship, and the stacks in the yard that grow and shrink with each call.
// Throughput figures are estimates from the port's published TEU (see traffic.config.json).
// The stacks are one InstancedMesh sorted in the order boxes fill in, so showing n boxes is
// just mesh.count = n: no per-frame work at all.
import * as THREE from 'three';
import { ground } from './ground.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terminalPlan, liftCycle, craneLayout, rand, Path, obstacleTest } from './traffic-sim.js';
import { box, paint, glowMaterial, flatQuad, pulse } from './traffic-geom.js';
import { Tractors, boxColour } from './itv.js';
import { QuayFrame, quayBend } from './quay-frame.js';

const COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8, 0x3c8dbc];
const CRANE_BLUE = 0x2d6cb5;

/** A straight girder of square section t from point a to point b (local [x, y, z]). */
function beam(a, b, t, color) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.BoxGeometry(t, t, d.length()).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return paint(g, color);
}

/**
 * A ship-to-shore crane. Local axes: +x along the quay (the crane runs on two rails parallel to
 * the water), +z out over the water. The waterside rail is 2 m in from the quay edge (z = -2),
 * the landside rail `gauge` metres behind it. The boom reaches `out` metres past the edge.
 */
function craneGeometry(gauge, out, top = 40, blue = CRANE_BLUE) {
  const p = [];
  const zw = -2;
  const zl = -2 - gauge;
  // top = underside of the boom
  const legX = 9;
  // four legs on bogies running along the two rails
  for (const x of [-legX, legX]) {
    for (const z of [zw, zl]) {
      p.push(box(1.9, top, 1.9, x, 0, blue, z));
      p.push(box(5, 1.6, 2.4, x, 0, 0x3a3d42, z)); // bogie on the rail
    }
    // portal beam across the quay at the top, and a lower one for the truck lanes to pass under
    p.push(box(1.9, 2.2, gauge + 1.9, x, top - 2.2, blue, (zw + zl) / 2));
    p.push(box(1.6, 1.6, gauge, x, 17, blue, (zw + zl) / 2));
    // diagonal braces in the side frames
    p.push(beam([x, 17.8, zw], [x, top - 2, (zw + zl) / 2], 0.8, blue));
    p.push(beam([x, 17.8, zl], [x, top - 2, (zw + zl) / 2], 0.8, blue));
  }
  // sill beams along each rail, tying the legs together
  for (const z of [zw, zl]) {
    p.push(box(2 * legX + 1.9, 1.8, 1.9, 0, 6, blue, z));
    p.push(box(2 * legX + 1.9, 2.2, 1.9, 0, top - 2.2, blue, z));
  }
  // boom out over the ship and back-reach girder over the quay: two parallel girders
  const back = zl - 16;
  for (const x of [-2.2, 2.2]) p.push(box(1.4, 3, out - back, x, top, blue, (out + back) / 2));
  for (let z = back + 6; z < out; z += 12) p.push(box(5.8, 0.6, 0.8, 0, top + 2.4, blue, z)); // cross ties
  // A-frame apex over the waterside legs, with stays to the boom tip and the back-reach
  const apex = [0, top + 14 + out * 0.17, zw - 4];
  for (const x of [-legX, legX]) {
    p.push(beam([x, top, zw], apex, 1.3, 0xe9e9e6));
    p.push(beam([x, top, zl], apex, 1.3, 0xe9e9e6));
  }
  for (const x of [-2.2, 2.2]) {
    p.push(beam([x, top + 3, out - 2], [x * 0.3, apex[1], apex[2]], 0.45, 0xe9e9e6));
    p.push(beam([x, top + 3, out * 0.45], [x * 0.3, apex[1], apex[2]], 0.45, 0xe9e9e6));
    p.push(beam([x, top + 3, back + 1], [x * 0.3, apex[1], apex[2]], 0.45, 0xe9e9e6));
  }
  // machinery house on the back-reach, and the boom-tip light
  p.push(box(9, 5.5, 12, 0, top + 3, 0xf2f2f0, back + 7));
  p.push(box(9.2, 0.6, 12.2, 0, top + 8.5, 0xb3261e, back + 7));
  p.push(box(5, 1.2, 1.5, 0, top + 3, 0xe0b43a, out - 0.8));
  return mergeGeometries(p);
}

/** Two crane rails along the quay edge, as flat dark strips (local x along, z out). */
function railGeometry(gauge, length) {
  const p = [];
  for (const z of [-2, -2 - gauge]) p.push(box(length, 0.25, 0.9, 0, 0.05, 0x2b2b2b, z));
  return mergeGeometries(p);
}

function unitBox() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  return g;
}

const M = new THREE.Matrix4();
const PAD = 900; // cranes take about 15 minutes to travel along the rail to a ship and back
const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const S = new THREE.Matrix4();
const COL = new THREE.Color();

export class Terminal {
  /**
   * layer: the TrafficLayer; berth: the container berth from traffic.json (lane end = where the
   * ship lies, bh = quay heading); t: harbour.terminal from traffic.json; schedule: the
   * container berth's ship calls; shipType: { length, beam }.
   */
  constructor(layer, { berth, berth2, t, schedule, schedule2, shipType, cfg, rail = [] }) {
    this.layer = layer;
    this.name = t.name || 'Container terminal';
    this.cfg = cfg;
    // one plan per berth on the quay (a = where its ship lies, metres along the quay)
    this.plans = [{ plan: terminalPlan(schedule, cfg), a: 0 }];
    this.shipLength = shipType.length || 200;
    const group = new THREE.Group();
    layer.group.add(group);
    this.group = group;

    // ---- stacks ----
    // the main stacking area, plus any more around the yard (t.more), each with its own heading
    const areas = [t, ...(t.more || [])];
    const slots = [];
    // no stack through a railway track or a building: drop those stack positions
    const flatToXZ = (p) => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i] / 10, -p[i + 1] / 10]); return o; };
    const onTrack = obstacleTest(rail.map((r) => flatToXZ(r.p)), (t.buildings || []).map(flatToXZ));
    // nor across one of the yard's roads (Dec 13: the main-yard rows moved 38 m southeast and
    // their ends would have run over the cross road)
    const onRoad = obstacleTest((t.roads || []).map((r) => flatToXZ(r.p)), [], { trackClear: Math.max(3, ...(t.roads || []).map((r) => (r.w || 5) / 2 + 0.5)) });
    const blocked = (x, z, ang) => onTrack(x, z, ang) || onRoad(x, z, ang);
    let main = null;
    this.yardAreas = []; // each stacking area's frame, for the yard's high-mast floodlights (night.js)
    areas.forEach((A, ai) => {
      const ang = (A.headingDeg * Math.PI) / 180; // along the bays, from east, anticlockwise
      const cx = A.x / 10;
      const cz = -A.y / 10;
      const blocks = A.blocks || 5;
      const rows = A.rows || 6;
      const bays = A.bays || 17;
      const tiers = A.tiers || 4;
      const blockW = rows * 2.9 + 13;
      const W = blocks * blockW - 13;
      const L = bays * 13;
      if (!main) main = { ang, cx, cz, W, L };
      this.yardAreas.push({ ang, cx, cz, W, L, blocks, blockW });
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // the main area's blocks (world x/z corners), for the tractors' handover bays
      if (ai === 0) {
        main.blocks = [];
        const at = (u, v) => [cx + u * ca - v * sa, cz - (u * sa + v * ca)];
        for (let b = 0; b < blocks; b++) {
          const v0 = -W / 2 + b * blockW;
          main.blocks.push([at(-L / 2, v0), at(L / 2, v0), at(L / 2, v0 + rows * 2.9), at(-L / 2, v0 + rows * 2.9)]);
        }
      }
      for (let b = 0; b < blocks; b++) {
        for (let r = 0; r < rows; r++) {
          for (let y = 0; y < bays; y++) {
            const g = ai * 10000 + b * 100 + Math.floor(y / 4);
            const pri = rand(g, 41) * 2.2 + rand(slots.length, 43) * 0.5;
            const u = -L / 2 + 6.5 + y * 13;
            const v = -W / 2 + b * blockW + r * 2.9 + 1.45;
            // local (u along, v across) -> world (x east, z south)
            const x = cx + u * ca - v * sa;
            const z = cz - (u * sa + v * ca);
            if (blocked(x, z, ang)) continue;
            for (let k = 0; k < tiers; k++) slots.push({ key: pri + k * 0.9, x, z, k, ang });
          }
        }
      }
    });
    this.centre = { x: main.cx, z: main.cz };
    this.centre.y = ground.heightAt(main.cx, main.cz) + 4;
    slots.sort((p, q) => p.key - q.key);
    this.capacity = slots.length;
    this.slots = slots; // in the order they fill (the first n are the boxes in the stacks)
    this.stacks = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), slots.length);
    const col = new THREE.Color();
    slots.forEach((s, i) => {
      M.makeRotationY(s.ang).multiply(S.makeScale(12.2, 2.55, 2.44)).setPosition(s.x, ground.heightAt(s.x, s.z) + s.k * 2.6, s.z);
      this.stacks.setMatrixAt(i, M);
      this.stacks.setColorAt(i, col.setHex(COLOURS[Math.floor(rand(i, 47) * COLOURS.length)]));
    });
    this.stacks.count = 0;
    group.add(this.stacks);
    this.glowScale = new THREE.Matrix4().makeScale(main.L + 60, 1, main.W + 60);
    this.glowAng = main.ang;

    // ---- cranes ----
    const lane = new Path(berth.lane);
    const ship = lane.at(lane.len);
    const B = shipType.beam || 30;
    // bh is the quay heading in map terms (x east, y north); land is a quarter turn anticlockwise
    const q = berth.bh;
    const along = [Math.cos(q), -Math.sin(q)]; // world x, z
    const land = [Math.cos(q + Math.PI / 2), -Math.sin(q + Math.PI / 2)];
    // the quay edge: the ship lies alongside with 3 m to spare (see quayEdge in harbour.mjs)
    const off = B / 2 + 3;
    // crane gauge: rails as far apart as the quay is deep allows (real ones here are ~30 m)
    this.gauge = Math.max(14, Math.min(30, (berth.quayDepth || 34) - 5));
    this.out = B + 18;
    const q0 = { x: ship.x + land[0] * off, z: ship.z + land[1] * off, q };
    // the second container berth's quay line: if it meets this one at an angle (the north face
    // bends at the kink by the light-blue cranes), the crane rail bends there too
    let bend = null;
    if (berth2 && schedule2) {
      const p2 = new Path(berth2.lane);
      const s2 = p2.at(p2.len);
      const q2 = berth2.bh;
      const land2 = [Math.cos(q2 + Math.PI / 2), -Math.sin(q2 + Math.PI / 2)];
      bend = quayBend(q0, { x: s2.x + land2[0] * off, z: s2.z + land2[1] * off, q: q2 });
    }
    this.quay = new QuayFrame(q0.x, q0.z, q, bend);
    this.quay.B = B;
    // the quay's height: the yard ground inland of the crane rails, the higher readings (the yard
    // is flat). The lidar (2015-2018) predates the newer quay, so right at the edge it still shows water.
    const hs = [];
    for (let a = -200; a <= 200; a += 10) {
      for (const w of [10, 30, 60, 90]) hs.push(ground.heightAt(this.quay.x + along[0] * a + land[0] * (this.gauge + w), this.quay.z + along[1] * a + land[1] * (this.gauge + w)));
    }
    hs.sort((p, r) => p - r);
    this.base = Math.max(0, hs[Math.floor(hs.length * 0.85)]);
    // on the terminal's level concrete deck (map.config.json levelAreas), the cranes stand on it
    const deck = ground.levelAt(this.quay.x + land[0] * this.gauge / 2, this.quay.z + land[1] * this.gauge / 2);
    if (deck != null) this.base = deck;
    // the second container berth, if it lies on the same quay face, shares the crane rail
    if (berth2 && schedule2) {
      const l2 = new Path(berth2.lane);
      const p2 = l2.at(l2.len);
      const [a2, w2] = this.quay.toAW(p2.x, p2.z);
      // the ship lies off the quay by about off (w2 = off): on the same rail
      if (Math.abs(w2 - off) < 40) {
        this.plans.push({ plan: terminalPlan(schedule2, { ...cfg, baseBoxes: 0 }), a: a2 });
      }
    }
    // the crane fleet, pair by pair (traffic.config.json); the first pair parks nearest the main berth
    const fleet = cfg.fleet?.length ? cfg.fleet : [{ count: cfg.cranesOnQuay || 4, outreach: B + 20, lift: 35 }];
    this.fleet = fleet;
    const n = fleet.reduce((k, f) => k + (f.count || 1), 0);
    const a2 = this.plans[1]?.a;
    const dir = a2 < 0 ? -1 : 1;
    // parking spots: each pair parks at its berth (park: "second" = the second berth, if there is
    // one), side by side parkSpacing m apart (about 38 m in Justin's satellite view), in fleet order
    // going from the main berth towards the second
    const gapPark = cfg.parkSpacing || 45;
    // cfg.parkAlong: the main berth's cranes park this far along from where its ship lies
    // cfg.parkSecondFromBend: the second berth's cranes park this far past the quay bend (towards
    // the second berth) instead of at its ship (Dec 13, Justin: the 2017 pair sits up by the curve)
    const bd0 = this.quay.bend;
    const second = a2 != null && bd0 && cfg.parkSecondFromBend != null ? bd0.a + bd0.side * cfg.parkSecondFromBend : a2;
    const groups = [cfg.parkAlong || 0, second ?? 0];
    const parkOf = (f) => (f.park === 'second' && a2 != null ? 1 : 0);
    const per = [0, 1].map((g) => fleet.filter((f) => parkOf(f) === g).reduce((k, f) => k + (f.count || 1), 0));
    const seen = [0, 0];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.cranes = [];
    this.craneMeshes = fleet.map((f, fi) => {
      const top = (f.lift || 35) + 5;
      const colour = f.colour ? parseInt(f.colour.replace('#', ''), 16) : CRANE_BLUE;
      const mesh = new THREE.InstancedMesh(craneGeometry(this.gauge, (f.outreach || B + 20) - 2, top, colour), mat, f.count || 1);
      mesh.frustumCulled = false;
      const g = parkOf(f);
      for (let i = 0; i < (f.count || 1); i++) {
        const k = seen[g]++;
        const home = groups[g] + dir * (k - (per[g] - 1) / 2) * gapPark;
        this.cranes.push({ home, x: 0, mesh, i, top, lift: f.lift || 35, fleet: fi });
      }
      group.add(mesh);
      return mesh;
    });
    // rail order (cranes can't pass each other)
    this.cranes.sort((p, q) => p.home - q.home);
    // each crane can be tapped on its own (see CraneUnit)
    const numbered = {};
    this.units = this.cranes.map((c) => {
      numbered[c.fleet] = (numbered[c.fleet] || 0) + 1;
      return new CraneUnit(this, c, fleet[c.fleet], numbered[c.fleet], parkOf(fleet[c.fleet]) === 1 ? 'south' : 'north');
    });
    this.setupTractors(main.blocks || []);
    const ends = [...this.cranes.map((c) => c.home), ...this.plans.flatMap((p) => [p.a - (shipType.length || 200) / 2, p.a + (shipType.length || 200) / 2])];
    const r0 = Math.min(...ends) - 40;
    const r1 = Math.max(...ends) + 40;
    // the rails in pieces: long straight ones, short ones round the bend (if the quay bends)
    const cuts = [r0];
    const bd = this.quay.bend;
    if (bd) {
      const b0 = bd.a - (bd.len || 40) / 2 - 1;
      const b1 = bd.a + (bd.len || 40) / 2 + 1;
      for (let a = b0; a <= b1; a += 2) if (a > r0 && a < r1) cuts.push(a);
    }
    cuts.push(r1);
    const railBits = [];
    const RM = new THREE.Matrix4();
    for (let i = 0; i + 1 < cuts.length; i++) {
      const g = railGeometry(this.gauge, cuts[i + 1] - cuts[i] + 0.3);
      g.applyMatrix4(this.local((cuts[i] + cuts[i + 1]) / 2, 0, 0, 1, 1, 1, RM));
      railBits.push(g);
    }
    const rails = new THREE.Mesh(mergeGeometries(railBits), mat);
    group.add(rails);
    // The quay apron, as a solid slab from the water's edge back into the yard. The lidar ground
    // (2015-2018) still has water where the newer quay is, so without it the cranes would stand in
    // the harbour. Not needed where the level terminal deck (world.js addLevelDecks) is.
    if (this.base > 1 && deck == null) {
      const deep = this.gauge + 45;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x9a9c9e }));
      slab.matrixAutoUpdate = false;
      const h = this.base + 3 - 0.15; // from below the water up to just under the yard's ground
      slab.matrix.copy(this.local((r0 + r1) / 2, -this.base - 3 + h / 2, -deep / 2 + 1, r1 - r0, h, deep, new THREE.Matrix4()));
      group.add(slab);
    }
    // trolley + spreader + hoist ropes + the box being lifted, one instance each per crane
    this.parts = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), n * 4);
    this.parts.frustumCulled = false;
    for (let j = 0; j < n; j++) {
      this.parts.setColorAt(j * 4, col.setHex(0x3a3d42)); // trolley
      this.parts.setColorAt(j * 4 + 1, col.setHex(0xe0b43a)); // spreader
      this.parts.setColorAt(j * 4 + 2, col.setHex(0x222222)); // ropes
      this.parts.setColorAt(j * 4 + 3, col.setHex(COLOURS[j % COLOURS.length])); // box
    }
    group.add(this.parts);
    this.glow = new THREE.Mesh(flatQuad(), glowMaterial());
    this.glow.matrixAutoUpdate = false;
    this.glow.visible = false;
    this.glow.renderOrder = 1;
    group.add(this.glow);
    this.lastBoxes = -1;
    this.placeCranes(0);
  }

  /** World matrix for a point given in crane-local terms (a along the quay, w out over water). */
  local(a, y, w, sx, sy, sz, out) {
    const p = this.quay.at(a);
    const x = p.x - p.land[0] * w;
    const z = p.z - p.land[1] * w;
    // crane local +x = along, +z = out over the water (= -land): rotation about y
    return out.makeRotationY(p.q).multiply(S.makeScale(sx, sy, sz)).setPosition(x, y + this.base, z);
  }

  /**
   * Terminal tractors: they wait in lanes between the crane legs, and swap boxes with reach
   * stackers at handover bays along the quay side of the nearest stack block (see itv-plan.js).
   */
  setupTractors(blocks) {
    const cfg = this.cfg;
    this.Tc = 3600 / (cfg.movesPerCranePerHour || 25);
    // where working cranes can stand: up to (cranes per ship - 1) / 2 spacings either side of a ship
    const most = Math.max(cfg.cranes || 3, cfg.cranesBigShip ?? (cfg.cranes || 3) + 1);
    const half = ((most - 1) / 2) * 45;
    const centres = this.plans.map((p) => p.a);
    const spots = [Math.min(...centres) - half, Math.max(...centres) + half];
    // the stack block nearest the quay, in quay terms (a along, w out over the water)
    const { quay } = this;
    const toAW = ([x, z]) => quay.toAW(x, z);
    let near = null;
    for (const ring of blocks) {
      const pts = ring.map(toAW);
      const edge = Math.max(...pts.map((p) => p[1]));
      if (edge < -(this.gauge + 45) && (!near || edge > near.edge)) near = { edge, a0: Math.min(...pts.map((p) => p[0])), a1: Math.max(...pts.map((p) => p[0])) };
    }
    // six bays (three for tractors bringing a box, three for those fetching one), about 36 m apart
    const span = 5 * 36;
    let a0 = near ? Math.max(near.a0 + 15, Math.min(near.a1 - 15 - span, (near.a0 + near.a1) / 2 - span / 2)) : -span / 2;
    if (near && near.a1 - near.a0 - 30 < span) a0 = (near.a0 + near.a1) / 2 - span / 2;
    const bays = [0, 1, 2, 3, 4, 5].map((i) => a0 + span - i * 36); // in driving order (heading -a)
    this.tractors = new Tractors(this, {
      spots, bays, edge: near ? near.edge : -(this.gauge + 70), Tc: this.Tc,
      serviceAt: (j, k) => this.serviceAt(j, k),
    });
    this.layoutCache = new Map();
  }

  /**
   * Where along the quay call c's ship lies: where the harbour AIS receiver heard it moored (the
   * middle of its hull), if that's alongside this quay, else its berth's spot (a).
   */
  shipAlong(c, a) {
    const s = c?.aisSpot;
    if (!s) return a;
    const [sa, sw] = this.quay.toAW(s.x, s.z);
    // alongside: the hull's middle within about a beam and a half of the quay edge
    return Math.abs(sw) < 60 ? sa : a;
  }

  /** The ships being worked at moment t, and where every crane is: { works, jobs, at }. */
  jobsAt(t) {
    let L = this.layoutCache?.get(t);
    if (L) return L;
    const works = this.plans.map((p) => p.plan.cranes(t, PAD));
    const working = this.cfg.cranes || 3;
    const jobs = [];
    works.forEach((w, pi) => {
      if (!w) return;
      const f = ease((t - (w.w.a - PAD)) / PAD) * (1 - ease((t - w.w.end) / PAD));
      const n = w.w.n || working;
      const len = w.c?.size?.length || this.shipLength || 200; // the real ship's length where we know it
      // when two rows of cranes are equally close, which one works this call (so each crane gets its turn)
      const flip = rand(Math.floor((w.c?.arrive || 0) / 1000), 89) < 0.5;
      // cranes at least 40 m apart, so the tractors under neighbouring cranes have room to pull in and out
      const spacing = Math.max(40, Math.min(45, (len - 20) / n));
      jobs.push({ centre: this.shipAlong(w.c, this.plans[pi].a), n, f, w, flip, spacing, beam: w.c?.size?.beam || 0, lifting: t >= w.w.a && t < w.w.end });
    });
    const at = craneLayout(this.cranes.map((c) => c.home), jobs, { spacing: Math.max(40, Math.min(45, ((this.shipLength || 200) - 20) / working)), gap: 27, reach: this.cranes.map((c) => this.fleet[c.fleet]?.outreach || 0) });
    L = { works, jobs, at };
    if (this.layoutCache) {
      if (this.layoutCache.size > 300) this.layoutCache.clear();
      this.layoutCache.set(t, L);
    }
    return L;
  }

  /**
   * Crane j's move k (k counts moves from 1970, crane j's starting at (k + j / N) Tc), or null if
   * it isn't working a ship then: { a (where it stands), mode: 'dis' unloading | 'load', job }.
   * Only whole moves inside the ship's working time count.
   */
  serviceAt(j, k) {
    const N = this.cranes.length;
    const T = (k + j / N) * this.Tc;
    const { jobs, at } = this.jobsAt(T);
    const job = jobs[at[j].job];
    if (!job) return null;
    const w = job.w.w;
    if (T < w.a || T + this.Tc > w.end) return null;
    return { a: at[j].x, mode: T + this.Tc / 2 < w.mid ? 'dis' : 'load', job: job.w };
  }

  /** Moves the cranes, their trolleys and the boxes they carry for moment t. */
  placeCranes(t) {
    const { jobs, at } = this.jobsAt(t);
    const N = this.cranes.length;
    const Tc = this.Tc;
    const lanes = this.tractors.layout.wWork;
    for (let j = 0; j < N; j++) {
      const c = this.cranes[j];
      const job = jobs[at[j].job];
      const x = t / Tc - j / N;
      const k = Math.floor(x);
      const svc = job ? this.serviceAt(j, k) : null;
      const B = job?.w?.c?.size?.beam || this.quay.B; // the real ship's beam where we know it
      const a = at[j].x;
      let lift = { s: 1, h: 1, box: false };
      let across = 0;
      let wQuay = lanes[1];
      if (svc) {
        lift = liftCycle(x - k, svc.mode === 'dis');
        across = (rand(k, j + 3) - 0.5) * (B - 8);
        wQuay = lanes[((k % 3) + 3) % 3];
      }
      c.x = a;
      c.busy = !!svc;
      c.job = job ? job.w : null;
      c.moving = !!job && !job.lifting && job.f > 0 && job.f < 1;
      c.mesh.setMatrixAt(c.i, this.local(a, 0, 0, 1, 1, 1, M));
      // trolley runs from over the ship slot (s = 0) to over the tractor's lane between the legs (s = 1)
      const wShip = 3 + B / 2 + across;
      const w = wShip + (wQuay - wShip) * lift.s;
      // set down on a tractor's chassis, or on the ship's deck stack (ships float on the tide)
      const low = lift.s > 0.5 ? 1.35 : 15 + (this.layer.seaY || 0) - this.base;
      const ty = c.top - 1.8; // trolley under the boom
      const high = Math.min(c.lift - 2, ty - 6);
      const ySpreader = low + (high - low) * lift.h;
      this.parts.setMatrixAt(j * 4, this.local(a, ty, w, 3.6, 1.8, 6, M));
      this.parts.setMatrixAt(j * 4 + 1, this.local(a, ySpreader + 2.6, w, 12, 0.5, 2.6, M));
      this.parts.setMatrixAt(j * 4 + 2, this.local(a, ySpreader + 3.1, w, 0.3, Math.max(0.1, ty - ySpreader - 3.1), 0.3, M));
      this.parts.setMatrixAt(j * 4 + 3, svc && lift.box ? this.local(a, ySpreader, w, 12.2, 2.55, 2.44, M) : M.makeScale(0, 0, 0));
      if (svc && lift.box) this.parts.setColorAt(j * 4 + 3, COL.setHex(boxColour(j, k)));
    }
    for (const m of this.craneMeshes) m.instanceMatrix.needsUpdate = true;
    this.parts.instanceMatrix.needsUpdate = true;
    if (this.parts.instanceColor) this.parts.instanceColor.needsUpdate = true;
  }

  update(t) {
    const n = Math.min(this.capacity, this.plans.reduce((k, p) => k + p.plan.boxes(t), 0));
    if (n !== this.lastBoxes) { this.stacks.count = n; this.lastBoxes = n; }
    const { works } = this.jobsAt(t);
    this.works = works;
    const any = works.some(Boolean);
    // cranes only need new matrices while they are moving or working (or just stopped)
    if (any || this.wasWorking) this.placeCranes(t);
    this.wasWorking = any;
    this.tractors.update(t);
    if (this.highlight) {
      const k = pulse();
      this.glow.material.opacity = 0.45 + 0.35 * k;
      this.glow.matrix.makeRotationY(this.glowAng).multiply(this.glowScale).setPosition(this.centre.x, this.centre.y - 3.7, this.centre.z);
      this.glow.matrixWorldNeedsUpdate = true;
    }
  }

  get visible() { return true; }
  points() { return [this.centre]; }
  position() { return { x: this.centre.x, z: this.centre.z, offMap: false }; }
  setHighlight(on) { this.highlight = on; this.glow.visible = on; }

  /** One line on the crane fleet, e.g. "2017 pair: 44 m outreach, Panamax". */
  fleetText() {
    return this.fleet.filter((f) => f.name).map((f) => `${f.name}: ${f.outreach} m outreach, ${f.rowsWide} boxes wide${f.vessel ? `, ${f.vessel}` : ''}`).join(' · ');
  }

  status(t, fmt) {
    const n = this.lastBoxes;
    const stacks = `about ${n.toLocaleString('en-CA')} boxes in the stacks (estimate)`;
    const fleet = `${this.cranes.length} ship-to-shore cranes (${this.fleetText()})`;
    const lines = [];
    (this.works || []).forEach((w, pi) => {
      if (!w || t < w.w.a || t >= w.w.end) return;
      const who = w.c.real || w.c.live ? `the ${w.c.ship}` : 'the container ship';
      const busy = this.cranes.filter((c) => c.busy && c.job === w);
      const crew = busy.map((c) => this.fleet[c.fleet]?.short).filter(Boolean);
      const working = busy.length || w.w.n || this.cfg.cranes || 3;
      const rate = (this.cfg.movesPerCranePerHour || 25) * working;
      const done = Math.round(((t - w.since) / (w.until - w.since)) * (this.cfg.movesPerCall || 880) / 2);
      const which = crew.length ? ` (${[...new Set(crew)].join(' + ')})` : '';
      lines.push(`${working} cranes${which} ${w.discharging ? `lifting import boxes off ${who}` : `loading export boxes onto ${who}`} · about ${rate} moves an hour, ${done} done · ${w.discharging ? 'then loading' : `finished about ${fmt(w.until)}`}`);
    });
    if (!lines.length) return `${stacks} · ${fleet} · idle until the next container ship`;
    return `${stacks} · ${lines.join(' · ')}`;
  }
}

/**
 * One ship-to-shore crane, tappable on its own: a thin wrapper over the terminal's crane state
 * (the terminal moves and draws all cranes; this just answers where it is and what it's doing).
 */
export class CraneUnit {
  constructor(terminal, c, spec, n, where) {
    this.terminal = terminal;
    this.c = c;
    this.isCrane = true;
    this.spec = spec || {};
    this.where = where;
    this.name = `${this.spec.short ? this.spec.short.replace(/ pair$/, '') : 'Ship-to-shore'} crane ${n}`;
  }

  /** A point given in crane terms (a along the quay from the crane, w out over the water), in world x/z. */
  at(da, w) {
    return this.terminal.quay.world(this.c.x, w, da);
  }

  // the terminal moves and draws the cranes; the selection sparkle (main.js) marks this one
  update() {}

  get visible() { return true; }
  points() {
    // the legs, the top of the portal and the boom out over the water (all easy to tap)
    const top = this.c.top;
    const legs = this.at(0, -2 - this.terminal.gauge / 2);
    const tip = this.at(0, (this.spec.outreach || 50) * 0.7);
    const b = this.terminal.base;
    return [{ ...legs, y: b + 4 }, { ...legs, y: b + top }, { ...tip, y: b + top }];
  }

  position() { const p = this.at(0, -2 - this.terminal.gauge / 2); return { x: p.x, z: p.z, offMap: false }; }
  setHighlight(on) { this.highlight = on; }

  /** Outlines for the selection sparkle: the legs on the quay, and the boom at its height. */
  footprint() {
    const T = this.terminal;
    if (!this.rings) {
      const zl = -2 - T.gauge;
      const out = (this.spec.outreach || 50) - 2;
      const back = zl - 16;
      this.rings = [
        { y: 0, ring: [[-12, zl - 2], [12, zl - 2], [12, 0], [-12, 0]] },
        { y: this.c.top + 3, ring: [[-4, back], [4, back], [4, out], [-4, out]] },
      ];
      this.fpMatrix = new THREE.Matrix4();
    }
    T.local(this.c.x, 0, 0, 1, 1, 1, this.fpMatrix);
    return { rings: this.rings, matrix: this.fpMatrix };
  }

  status(t, fmt) {
    const c = this.c;
    const w = c.job;
    const who = w && (w.c.real || w.c.live ? `the ${w.c.ship}` : 'the container ship');
    if (c.busy) return `${w.discharging ? `Lifting import boxes off ${who}` : `Loading export boxes onto ${who}`} · about ${this.terminal.cfg.movesPerCranePerHour || 25} moves an hour`;
    if (c.moving) return `Rolling along the quay rail to ${who}`;
    return `Parked at the ${this.where} berth`;
  }

  details() {
    const f = this.spec;
    const rows = [];
    if (f.name) rows.push(['Pair', f.name]);
    if (f.outreach) rows.push(['Outreach', `${f.outreach} m (${Math.round(f.outreach * 3.281)} ft)${f.rowsWide ? `, ${f.rowsWide} boxes wide` : ''}`]);
    rows.push(['Lift height', f.lift && !f.liftNote ? `${f.lift} m` : 'Not available']);
    if (f.vessel) rows.push(['Built for', f.vessel]);
    return rows;
  }
}
