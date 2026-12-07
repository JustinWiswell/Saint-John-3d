// Stored rail cars and yard switching on the real yard, siding and spur track from OpenStreetMap.
// Parked cars are one InstancedMesh for every yard, and only the tracks whose count changed get
// new matrices. Each yard has one switcher that shoves cuts of cars in and pulls them out,
// along the real track from the yard's throat. All of it is a pure function of the clock
// (see yardPlan and shuntMotion in traffic-sim.js).
import * as THREE from 'three';
import { Path, yardPlan, shuntMotion, rand } from './traffic-sim.js';
import { carGeometry, glowMaterial, flatQuad, pulse, ZERO } from './traffic-geom.js';
import { ground } from './ground.js';

const CONTAINER_COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8];

// car look by type: [colour, height]
const CAR = {
  box: [0x7a4a32, 4.2],
  tank: [0x2f3236, 3.9],
  hopper: [0xa9a397, 4.1],
  potash: [0x8d8a84, 4.1],
  gondola: [0x4a4f55, 1.9],
  lumber: [0xc8a873, 4.0],
  double: [0, 5.6], // well car with two boxes, colour from the boxes
  single: [0, 3.4],
};
const MIX = {
  freight: [['box', 0.25], ['tank', 0.25], ['hopper', 0.25], ['gondola', 0.1], ['lumber', 0.15]],
  industrial: [['tank', 0.4], ['box', 0.4], ['lumber', 0.2]],
  potash: [['potash', 1]],
  intermodal: [['double', 0.7], ['single', 0.3]],
  mixed: [['double', 0.35], ['single', 0.15], ['box', 0.2], ['tank', 0.15], ['hopper', 0.15]],
};
const KIND_WORDS = {
  freight: 'freight cars',
  industrial: 'tank cars, boxcars and lumber cars',
  potash: 'potash hoppers',
  intermodal: 'container well cars',
  mixed: 'well cars and freight cars',
};

function carType(kind, a, b) {
  const mix = MIX[kind] || MIX.freight;
  let r = rand(a, b);
  for (const [type, w] of mix) { if ((r -= w) < 0) return type; }
  return mix[mix.length - 1][0];
}

/** Plain unit box sitting on y = 0, for instanced cars (one per car keeps it cheap). */
function unitCar() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  g.deleteAttribute('uv');
  return g;
}

const tmpA = { x: 0, z: 0 };
const tmpB = { x: 0, z: 0 };
const M = new THREE.Matrix4();
const S = new THREE.Matrix4();

/** Matrix for a car whose middle is at distance s along a path (car body len x h x 3 m). */
function carMatrix(path, s, len, h, out) {
  path.at(s - len / 2, tmpA);
  path.at(s + len / 2, tmpB);
  out.makeRotationY(Math.atan2(-(tmpB.z - tmpA.z), tmpB.x - tmpA.x));
  out.multiply(S.makeScale(len, h, 3));
  const x = (tmpA.x + tmpB.x) / 2;
  const z = (tmpA.z + tmpB.z) / 2;
  out.setPosition(x, ground.railY(x, z) + 0.9, z);
  return out;
}

class Yard {
  constructor(set, data, index, cfg) {
    this.set = set;
    this.name = data.name;
    this.operator = data.operator;
    this.kind = data.kind;
    this.note = data.note;
    this.pitch = cfg.carPitch || 19;
    this.carLen = this.pitch - 1.6;
    this.centre = { x: data.x / 10, z: -data.y / 10 };
    this.centre.y = ground.heightAt(this.centre.x, this.centre.z) + 4;
    this.tracks = data.tracks.map((t, i) => {
      const approach = new Path(t.a);
      const track = new Path(t.p);
      // the switcher's path: way in from the throat, then the track itself
      const join = t.a.length >= 2 ? t.a.concat(t.p.slice(2)) : t.p;
      return { i, cap: t.cap, A: approach.len, L: track.len, track, path: new Path(join) };
    });
    this.plan = yardPlan(this.tracks, { fill: data.fill, everySec: (cfg.shuntEveryMinutes || 20) * 60, seed: index * 7919 + 13 });
    this.speed = (cfg.switcherKmh || 12) / 3.6;
    // slots: where each parked car sits, worked out once
    this.first = set.slots; // index of this yard's first slot in the shared mesh
    const colour = new THREE.Color();
    for (const t of this.tracks) {
      t.first = set.slots;
      t.types = [];
      for (let k = 0; k < t.cap; k++) {
        const type = carType(this.kind, set.slots, index + 5);
        const [c, h] = CAR[type];
        const hex = c || CONTAINER_COLOURS[Math.floor(rand(set.slots, 77) * CONTAINER_COLOURS.length)];
        t.types.push({ hex, h });
        const s = t.L - 4 - (k + 0.5) * this.pitch;
        // never leave a car standing across a level crossing: that spot stays empty
        const mid = t.track.at(s, tmpA);
        const onCrossing = set.crossings.some(([cx, cz]) => Math.hypot(cx - mid.x, cz - mid.z) < this.carLen / 2 + 5);
        set.slotMatrix.push(onCrossing ? ZERO.toArray() : carMatrix(t.track, s, this.carLen, h, new THREE.Matrix4()).toArray());
        set.slotColour.push(colour.setHex(hex).toArray());
        set.slots++;
      }
      t.shown = -1;
    }
    this.maxCut = Math.max(1, ...this.tracks.map((t) => t.cap));

    // the switcher and the cut of cars it is moving
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.loco = new THREE.Mesh(carGeometry('loco', 18), this.mat);
    this.loco.matrixAutoUpdate = false;
    this.loco.visible = false;
    set.group.add(this.loco);
    this.cut = new THREE.InstancedMesh(set.carGeom, set.carMat, this.maxCut);
    this.cut.count = 0;
    this.cut.frustumCulled = false;
    this.cut.setColorAt(0, colour.setHex(0xffffff));
    set.group.add(this.cut);
    this.glow = new THREE.Mesh(flatQuad(), glowMaterial());
    this.glow.matrixAutoUpdate = false;
    this.glow.visible = false;
    this.glow.renderOrder = 1;
    set.group.add(this.glow);
    this.pos = { x: this.centre.x, z: this.centre.z, offMap: false };
    this.m = null;
  }

  get visible() { return true; }
  points() { return [this.pos, this.centre]; }
  position() { return { x: this.pos.x, z: this.pos.z, offMap: false }; }

  setHighlight(on) {
    this.highlight = on;
    this.glow.visible = on;
    if (!on) this.mat.emissive.setHex(0x000000);
  }

  stored() { return this.counts ? this.counts.reduce((a, b) => a + b, 0) : 0; }

  status() {
    const cap = this.tracks.reduce((a, t) => a + t.cap, 0);
    const n = this.stored();
    const who = this.operator ? ` (${this.operator})` : '';
    let doing = 'switcher waiting at the throat';
    const st = this.st;
    if (st && this.motion && this.motion.n && st.u < this.motion.T) {
      const tr = `track ${this.move.track + 1}`;
      doing = this.motion.adding ? `switcher shoving ${this.motion.n} cars into ${tr}` : `switcher pulling ${this.motion.n} cars off ${tr}`;
    }
    return `${this.name}${who} · ${n.toLocaleString('en-CA')} ${KIND_WORDS[this.kind] || 'cars'} stored on ${this.tracks.length} tracks (room for ${cap.toLocaleString('en-CA')}) · ${doing} · simulated`;
  }

  update(t) {
    const m = this.plan.index(t);
    if (m !== this.m) {
      // a new move began (or the clock jumped): fresh counts, and the move's motion
      this.m = m;
      this.counts = this.plan.after(m - 1);
      this.move = this.plan.move(m);
      const tr = this.tracks[this.move.track];
      this.motion = shuntMotion(this.move, tr.A, tr.L, { pitch: this.pitch, speed: this.speed, maxT: this.plan.E * 0.9 });
      // the cut's cars look like the ones they become (adding) or came from (taking)
      const lo = Math.min(this.move.from, this.move.to);
      for (let j = 0; j < this.motion.n; j++) {
        const ty = tr.types[lo + j];
        this.cut.setColorAt(j, new THREE.Color(ty.hex));
      }
      if (this.cut.instanceColor) this.cut.instanceColor.needsUpdate = true;
      this.drawn = null;
    }
    const tr = this.tracks[this.move.track];
    const u = t - this.move.start;
    const st = this.motion.at(u);
    this.st = { ...st, u };
    // parked cars: every track at its count, the worked track at what the move shows now
    let dirty = false;
    for (const k of this.tracks) {
      const want = k === tr ? st.parked : this.counts[k.i];
      if (want !== k.shown) { this.set.showSlots(k, want); k.shown = want; dirty = true; }
    }
    if (dirty) this.set.dirty = true;

    // the switcher
    const P = tr.path;
    const front = st.front;
    P.at(front - 18 + 2.6, tmpA);
    P.at(front - 2.6, tmpB);
    const ang = Math.atan2(-(tmpB.z - tmpA.z), tmpB.x - tmpA.x);
    this.pos.x = (tmpA.x + tmpB.x) / 2;
    this.pos.z = (tmpA.z + tmpB.z) / 2;
    const y = ground.railY(this.pos.x, this.pos.z);
    this.pos.y = y + 3;
    this.loco.matrix.makeRotationY(ang).setPosition(this.pos.x, y, this.pos.z);
    this.loco.matrixWorldNeedsUpdate = true;
    this.loco.visible = true;
    // where the switcher and its cut are, for trucks waiting at level crossings
    this.railPts = [{ x: this.pos.x, z: this.pos.z }];
    this.railMoving = !!(this.motion?.n && st.u < this.motion.T);
    if (this.highlight) {
      const k = pulse();
      this.glow.material.opacity = 0.55 + 0.4 * k;
      this.mat.emissive.setRGB(0.35 + 0.25 * k, 0.03, 0.28 + 0.2 * k);
      this.glow.matrix.makeRotationY(ang).multiply(S.makeScale(40, 1, 24)).setPosition(this.pos.x, y + 0.3, this.pos.z);
      this.glow.matrixWorldNeedsUpdate = true;
    }

    // the moving cut: n cars ahead of the switcher, the first at the far end
    if (st.cut != null && this.motion.n) {
      const n = this.motion.n;
      const lo = Math.min(this.move.from, this.move.to);
      for (let j = 0; j < n; j++) {
        // car j of the cut is the one for slot lo + j (counted from the far end of the track)
        const s = st.cut - (j + 0.5) * this.pitch;
        this.cut.setMatrixAt(j, carMatrix(P, s, this.carLen, tr.types[lo + j].h, M));
        this.railPts.push({ x: M.elements[12], z: M.elements[14] });
      }
      this.cut.count = n;
      this.cut.instanceMatrix.needsUpdate = true;
    } else if (this.cut.count) {
      this.cut.count = 0;
    }
  }
}

export class YardSet {
  /** crossings: level crossings [[x, z], ...] in world metres, kept clear of parked cars. */
  constructor(group, yards, cfg = {}, crossings = []) {
    this.crossings = crossings;
    this.group = new THREE.Group();
    group.add(this.group);
    this.carGeom = unitCar();
    this.carMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.slots = 0;
    this.slotMatrix = [];
    this.slotColour = [];
    this.yards = yards.filter((y) => y.tracks?.length).map((y, i) => new Yard(this, y, i, cfg));
    const n = Math.max(1, this.slots);
    this.parked = new THREE.InstancedMesh(this.carGeom, this.carMat, n);
    this.parked.frustumCulled = false; // spread over the whole map; its bounds would be the map
    const col = new THREE.Color();
    for (let i = 0; i < this.slots; i++) {
      this.parked.setMatrixAt(i, ZERO);
      this.parked.setColorAt(i, col.fromArray(this.slotColour[i]));
    }
    this.group.add(this.parked);
    this.dirty = true;
  }

  /** Show the first `count` slots of a track (from the far end), hide the rest. */
  showSlots(track, count) {
    for (let k = 0; k < track.cap; k++) {
      const i = track.first + k;
      if (k < count) M.fromArray(this.slotMatrix[i]); else M.copy(ZERO);
      this.parked.setMatrixAt(i, M);
    }
  }

  /** After the yards have updated (they are vehicles of the layer): upload changed parked cars. */
  flush() {
    if (this.dirty) { this.parked.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }

  get stored() { return this.yards.reduce((a, y) => a + y.stored(), 0); }
}
