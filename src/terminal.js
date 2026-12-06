// The container terminal: ship-to-shore cranes along the container berth that lift boxes off
// and onto the container ship, and the stacks in the yard that grow and shrink with each call.
// Throughput figures are estimates from the port's published TEU (see traffic.config.json).
// The stacks are one InstancedMesh sorted in the order boxes fill in, so showing n boxes is
// just mesh.count = n: no per-frame work at all.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terminalPlan, liftCycle, rand, Path } from './traffic-sim.js';
import { box, paint, glowMaterial, flatQuad, pulse } from './traffic-geom.js';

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
function craneGeometry(gauge, out) {
  const p = [];
  const zw = -2;
  const zl = -2 - gauge;
  const top = 40; // underside of the boom
  const legX = 9;
  // four legs on bogies running along the two rails
  for (const x of [-legX, legX]) {
    for (const z of [zw, zl]) {
      p.push(box(1.9, top, 1.9, x, 0, CRANE_BLUE, z));
      p.push(box(5, 1.6, 2.4, x, 0, 0x3a3d42, z)); // bogie on the rail
    }
    // portal beam across the quay at the top, and a lower one for the truck lanes to pass under
    p.push(box(1.9, 2.2, gauge + 1.9, x, top - 2.2, CRANE_BLUE, (zw + zl) / 2));
    p.push(box(1.6, 1.6, gauge, x, 17, CRANE_BLUE, (zw + zl) / 2));
    // diagonal braces in the side frames
    p.push(beam([x, 17.8, zw], [x, top - 2, (zw + zl) / 2], 0.8, CRANE_BLUE));
    p.push(beam([x, 17.8, zl], [x, top - 2, (zw + zl) / 2], 0.8, CRANE_BLUE));
  }
  // sill beams along each rail, tying the legs together
  for (const z of [zw, zl]) {
    p.push(box(2 * legX + 1.9, 1.8, 1.9, 0, 6, CRANE_BLUE, z));
    p.push(box(2 * legX + 1.9, 2.2, 1.9, 0, top - 2.2, CRANE_BLUE, z));
  }
  // boom out over the ship and back-reach girder over the quay: two parallel girders
  const back = zl - 16;
  for (const x of [-2.2, 2.2]) p.push(box(1.4, 3, out - back, x, top, CRANE_BLUE, (out + back) / 2));
  for (let z = back + 6; z < out; z += 12) p.push(box(5.8, 0.6, 0.8, 0, top + 2.4, CRANE_BLUE, z)); // cross ties
  // A-frame apex over the waterside legs, with stays to the boom tip and the back-reach
  const apex = [0, top + 24, zw - 4];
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
const S = new THREE.Matrix4();

export class Terminal {
  /**
   * layer: the TrafficLayer; berth: the container berth from traffic.json (lane end = where the
   * ship lies, bh = quay heading); t: harbour.terminal from traffic.json; schedule: the
   * container berth's ship calls; shipType: { length, beam }.
   */
  constructor(layer, { berth, t, schedule, shipType, cfg }) {
    this.layer = layer;
    this.name = t.name || 'Container terminal';
    this.cfg = cfg;
    this.plan = terminalPlan(schedule, cfg);
    const group = new THREE.Group();
    layer.group.add(group);
    this.group = group;

    // ---- stacks ----
    const ang = (t.headingDeg * Math.PI) / 180; // along the bays, from east, anticlockwise
    const cx = t.x / 10;
    const cz = -t.y / 10;
    this.centre = { x: cx, z: cz };
    const blocks = t.blocks || 5;
    const rows = t.rows || 6;
    const bays = t.bays || 17;
    const tiers = t.tiers || 4;
    const blockW = rows * 2.9 + 13;
    const W = blocks * blockW - 13;
    const L = bays * 13;
    const slots = [];
    for (let b = 0; b < blocks; b++) {
      for (let r = 0; r < rows; r++) {
        for (let y = 0; y < bays; y++) {
          const g = b * 100 + Math.floor(y / 4);
          const pri = rand(g, 41) * 2.2 + rand(slots.length, 43) * 0.5;
          const u = -L / 2 + 6.5 + y * 13;
          const v = -W / 2 + b * blockW + r * 2.9 + 1.45;
          for (let k = 0; k < tiers; k++) slots.push({ key: pri + k * 0.9, u, v, k });
        }
      }
    }
    slots.sort((p, q) => p.key - q.key);
    this.capacity = slots.length;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    this.stacks = new THREE.InstancedMesh(unitBox(), new THREE.MeshLambertMaterial({ color: 0xffffff }), slots.length);
    const col = new THREE.Color();
    slots.forEach((s, i) => {
      // local (u along, v across) -> world (x east, z south)
      const x = cx + s.u * ca - s.v * sa;
      const z = cz - (s.u * sa + s.v * ca);
      M.makeRotationY(ang).multiply(S.makeScale(12.2, 2.55, 2.44)).setPosition(x, s.k * 2.6, z);
      this.stacks.setMatrixAt(i, M);
      this.stacks.setColorAt(i, col.setHex(COLOURS[Math.floor(rand(i, 47) * COLOURS.length)]));
    });
    this.stacks.count = 0;
    group.add(this.stacks);
    this.glowScale = new THREE.Matrix4().makeScale(L + 60, 1, W + 60);
    this.glowAng = ang;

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
    this.quay = { x: ship.x + land[0] * off, z: ship.z + land[1] * off, along, land, B };
    // crane local +x = along, +z = out over the water (= -land): rotation about y
    this.craneAng = Math.atan2(-along[1], along[0]);
    const n = cfg.cranesOnQuay || 4;
    const spacing = Math.min(48, (shipType.length || 200) / n);
    this.cranes = [];
    const geom = craneGeometry(this.gauge, this.out);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.craneMesh = new THREE.InstancedMesh(geom, mat, n);
    this.craneMesh.frustumCulled = false;
    for (let j = 0; j < n; j++) this.cranes.push({ base: (j - (n - 1) / 2) * spacing, x: 0 });
    group.add(this.craneMesh);
    const rails = new THREE.Mesh(railGeometry(this.gauge, Math.max(260, (shipType.length || 200) + 80)), mat);
    rails.matrixAutoUpdate = false;
    rails.matrix.copy(this.local(0, 0, 0, 1, 1, 1, new THREE.Matrix4()));
    group.add(rails);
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
    this.placeCranes(0, null);
  }

  /** World matrix for a point given in crane-local terms (a along the quay, w out over water). */
  local(a, y, w, sx, sy, sz, out) {
    const { quay } = this;
    const { land } = quay;
    const x = quay.x + quay.along[0] * a - land[0] * w;
    const z = quay.z + quay.along[1] * a - land[1] * w;
    return out.makeRotationY(this.craneAng).multiply(S.makeScale(sx, sy, sz)).setPosition(x, y, z);
  }

  placeCranes(t, work) {
    const { B } = this.quay;
    const rate = this.cfg.movesPerCranePerHour || 25;
    const Tc = 3600 / rate;
    const working = this.cfg.cranes || 3;
    for (let j = 0; j < this.cranes.length; j++) {
      const c = this.cranes[j];
      const busy = work && j < working;
      let a = c.base;
      let lift = { s: 1, h: 1, box: false };
      let across = 0;
      if (busy) {
        const x = (t - work.since) / Tc + j * 0.37;
        const cycle = Math.floor(x);
        const u = x - cycle;
        lift = liftCycle(u, work.discharging);
        // move along the ship one bay every 10 lifts, easing over the first part of a cycle
        const bay = (k) => ((Math.floor(k / 10) % 3) - 1) * 13;
        const e = Math.min(1, u / 0.1);
        a += bay(cycle - 1) + (bay(cycle) - bay(cycle - 1)) * e * e * (3 - 2 * e);
        across = (rand(cycle, j + 3) - 0.5) * (B - 8);
      }
      c.x = a;
      this.craneMesh.setMatrixAt(j, this.local(a, 0, 0, 1, 1, 1, M));
      // trolley runs from over the ship slot (s = 0) to over the quay lane between the legs (s = 1)
      const wShip = 3 + B / 2 + across;
      const wQuay = -2 - this.gauge / 2; // the truck lane between the legs
      const w = wShip + (wQuay - wShip) * lift.s;
      const low = lift.s > 0.5 ? 3.2 : 15; // set down on a truck, or on the ship's deck stack
      const high = 33;
      const ySpreader = low + (high - low) * lift.h;
      this.parts.setMatrixAt(j * 4, this.local(a, 38.2, w, 3.6, 1.8, 6, M));
      this.parts.setMatrixAt(j * 4 + 1, this.local(a, ySpreader + 2.6, w, 12, 0.5, 2.6, M));
      this.parts.setMatrixAt(j * 4 + 2, this.local(a, ySpreader + 3.1, w, 0.3, Math.max(0.1, 38.2 - ySpreader - 3.1), 0.3, M));
      this.parts.setMatrixAt(j * 4 + 3, busy && lift.box ? this.local(a, ySpreader, w, 12.2, 2.55, 2.44, M) : M.makeScale(0, 0, 0));
    }
    this.craneMesh.instanceMatrix.needsUpdate = true;
    this.parts.instanceMatrix.needsUpdate = true;
  }

  update(t) {
    const n = Math.min(this.capacity, this.plan.boxes(t));
    if (n !== this.lastBoxes) { this.stacks.count = n; this.lastBoxes = n; }
    const work = this.plan.cranes(t);
    this.work = work;
    // cranes only need new matrices while they are working (or just stopped)
    if (work || this.wasWorking) this.placeCranes(t, work);
    this.wasWorking = !!work;
    if (this.highlight) {
      const k = pulse();
      this.glow.material.opacity = 0.45 + 0.35 * k;
      this.glow.matrix.makeRotationY(this.glowAng).multiply(this.glowScale).setPosition(this.centre.x, 0.3, this.centre.z);
      this.glow.matrixWorldNeedsUpdate = true;
    }
  }

  get visible() { return true; }
  points() { return [this.centre, { x: this.quay.x, z: this.quay.z }]; }
  position() { return { x: this.centre.x, z: this.centre.z, offMap: false }; }
  setHighlight(on) { this.highlight = on; this.glow.visible = on; }

  status(t, fmt) {
    const n = this.lastBoxes;
    const stacks = `about ${n.toLocaleString('en-CA')} boxes in the stacks (estimate)`;
    const w = this.work;
    if (!w) return `${stacks} · cranes idle until the next container ship`;
    const who = w.c.real || w.c.live ? `the ${w.c.ship}` : 'the container ship';
    const working = this.cfg.cranes || 3;
    const rate = (this.cfg.movesPerCranePerHour || 25) * working;
    const done = Math.round(((t - w.since) / (w.until - w.since)) * (this.cfg.movesPerCall || 880) / 2);
    return `${stacks} · ${working} cranes ${w.discharging ? `lifting import boxes off ${who}` : `loading export boxes onto ${who}`} · about ${rate} moves an hour, ${done} done · ${w.discharging ? 'then loading' : `finished about ${fmt(w.until)}`}`;
  }
}
