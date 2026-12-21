// Simulated rail and port traffic on real geometry: railway track from OpenStreetMap, freight
// and container trains running along it, ships sailing water-only lanes to the port's terminals,
// and the Saint John - Digby ferry on its timetable.
// Every position comes from the clock (see traffic-sim.js), never from frame-by-frame nudging,
// so movement stays smooth at any frame rate and at 10x or 60x.
import { fetchOnce } from './prefetch.js';
import { shipFacts, kindLabel, shipSize, flagOf, portName } from './ship-info.js';
import { liveUrls, fetchFirst } from './live-data.js';
import { HarbourAis, aisKind, sameName, berthStay, aisStays, STATION_PAGE } from './ais.js';
import * as THREE from 'three';
import {
  carGeometry, shipGeometry, glowMaterial, flatQuad, ribbon, pulse, ZERO,
} from './traffic-geom.js';
import {
  Path, trainPlan, ferryPlan, makeConsist, localSeconds, extendFlat,
  trapezoid, berthSchedule, containerTrainPlan, rand, realSchedule, avoiding, latestOf,
  together, liveCallsFor, isLiveFresh, deckSlots, deckLoad, terminalPlan,
} from './traffic-sim.js';
import { YardSet } from './yards.js';
import { ground, onGround, decksFromData } from './ground.js';
import { joinLines } from './world.js';
import { Terminal } from './terminal.js';
import { TruckFleet } from './trucks.js';
import { BusFleet } from './buses.js';
import { CONTAINER_DECK_Y } from './boat-geom.js';

// Live ship calls worked out from the free Open Waters AIS feed every 15 minutes by a GitHub
// Action (scripts/live-ships.mjs), served from the map's own site (see live-data.js). Public data, no key.
export const LIVE_URL = liveUrls('ships.json');

/** The live data, or null if it can't be had quickly (the layer then runs on simulation alone). */
function fetchLive(urls) {
  return fetchFirst([].concat(urls), {}, 5000);
}

const TRACK_COLOR = 0x5d544c;
const TRACK_ORDER = -3.5; // above roads, below road markings (see LAYERS in world.js)

// ---------- vehicles ----------
// Each vehicle: update(t), position() -> { x, z, offMap }, points() for tapping,
// setHighlight(on), name, status(t, fmt).

const bm = new THREE.Matrix4();
const tilt = new THREE.Matrix4();
const bt = new THREE.Matrix4();
const bs = new THREE.Matrix4();
const TM = new THREE.Matrix4();
const TG = new THREE.Matrix4();
const P1 = { x: 0, z: 0 };
const P2 = { x: 0, z: 0 };

class Train {
  constructor(layer, { name, path, consist, plan, colours, describe }) {
    Object.assign(this, { layer, name, path, consist, plan, describe });
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const byType = new Map();
    consist.cars.forEach((c, i) => {
      if (!byType.has(c.type)) byType.set(c.type, { len: c.len, cars: [] });
      byType.get(c.type).cars.push(c);
      c.index = i;
    });
    this.meshes = [];
    for (const [type, { len, cars }] of byType) {
      const im = new THREE.InstancedMesh(carGeometry(type, len), this.mat, cars.length);
      im.frustumCulled = false; // the train moves; its bounds would go stale
      layer.group.add(im);
      this.meshes.push({ im, cars });
    }
    // boxes on the container well cars, two high, drawn separately so the train can be
    // loaded and unloaded (plan.at(t).load = 0..1)
    this.wells = consist.cars.filter((c) => c.type === 'well');
    if (this.wells.length) {
      const g = new THREE.BoxGeometry(1, 1, 1);
      g.translate(0, 0.5, 0);
      g.deleteAttribute('uv');
      this.boxes = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), this.wells.length * 2);
      this.boxes.frustumCulled = false;
      const c = new THREE.Color();
      const list = colours || [0x888888];
      for (let i = 0; i < this.wells.length * 2; i++) this.boxes.setColorAt(i, c.setHex(list[Math.floor(rand(i, 7) * list.length)]));
      layer.group.add(this.boxes);
    }
    this.glow = new THREE.InstancedMesh(flatQuad(), glowMaterial(), consist.cars.length);
    this.glow.frustumCulled = false;
    this.glow.visible = false;
    this.glow.renderOrder = 1;
    layer.group.add(this.glow);
    this.centres = consist.cars.map(() => ({ x: 0, z: 0, on: false }));
    this.wells.forEach((c, i) => { c.wellIndex = i; });
    this.state = { b: 0 };
    this.wasOn = true; // send the first frame's matrices even if it starts off the map
  }

  update(t) {
    this.state = this.plan.at(t);
    const { b } = this.state;
    const p1 = P1;
    const p2 = P2;
    const m = TM;
    const gm = TG;
    const glowOn = this.highlight;
    if (glowOn) {
      const k = pulse();
      this.glow.material.opacity = 0.55 + 0.4 * k;
      this.mat.emissive.setRGB(0.35 + 0.25 * k, 0.03, 0.28 + 0.2 * k);
    }
    const loaded = this.boxes ? Math.round((this.state.load ?? 1) * this.wells.length * 2) : 0;
    let anyOn = false;
    for (const { im, cars } of this.meshes) {
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        // each car hangs between two points on the track, like a bead on a string:
        // it follows curves the way a real car's two trucks do
        this.path.at(b + c.off + 2.6, p1);
        this.path.at(b + c.off + c.len - 2.6, p2);
        const cx = (p1.x + p2.x) / 2;
        const cz = (p1.z + p2.z) / 2;
        const ctr = this.centres[c.index];
        ctr.x = cx; ctr.z = cz;
        ctr.on = this.layer.onMap(cx, cz);
        if (ctr.on) {
          // on the rails: height under each truck, tilted on a grade
          const y1 = ground.railY(p1.x, p1.z);
          const y2 = ground.railY(p2.x, p2.z);
          const cy = (y1 + y2) / 2;
          ctr.y = cy + 3;
          anyOn = true;
          m.makeRotationY(Math.atan2(-(p2.z - p1.z), p2.x - p1.x));
          m.multiply(tilt.makeRotationZ(Math.atan2(y2 - y1, Math.hypot(p2.x - p1.x, p2.z - p1.z) || 1)));
          m.setPosition(cx, cy, cz);
          if (glowOn) {
            gm.makeScale(c.len + 16, 1, 22).premultiply(m);
            gm.elements[13] = cy + 0.3;
            this.glow.setMatrixAt(c.index, gm);
          }
        } else {
          m.copy(ZERO); // past the edge of the map: hidden, car by car
          if (glowOn) this.glow.setMatrixAt(c.index, ZERO);
        }
        im.setMatrixAt(i, m);
        if (c.type === 'well' && this.boxes) {
          // two boxes per car; the front cars are loaded first
          const w = c.wellIndex;
          for (let k = 0; k < 2; k++) {
            const on = ctr.on && w * 2 + k < loaded;
            if (on) bm.copy(m).multiply(bt.makeTranslation(0, 1.4 + k * 2.65, 0)).multiply(bs.makeScale(c.len - 4, 2.6, 2.5));
            this.boxes.setMatrixAt(w * 2 + k, on ? bm : ZERO);
          }
        }
      }
    }
    // while the whole train is off the map (most of the day) every car stays hidden: skip
    // re-sending its matrices to the GPU, once the frame that hid it has gone out
    if (!anyOn && !this.wasOn) return;
    this.wasOn = anyOn;
    for (const { im } of this.meshes) im.instanceMatrix.needsUpdate = true;
    if (this.boxes) this.boxes.instanceMatrix.needsUpdate = true;
    if (glowOn) this.glow.instanceMatrix.needsUpdate = true;
  }

  get visible() { return this.centres.some((c) => c.on); }
  points() { return this.centres.filter((c) => c.on); }

  position() {
    const b = this.state.b;
    const p = this.path.at(b + this.consist.len / 2);
    const front = this.path.at(b + this.consist.len);
    const back = this.path.at(b);
    const L = this.layer;
    p.offMap = !L.onMap(p.x, p.z) && !L.onMap(front.x, front.z) && !L.onMap(back.x, back.z);
    return p;
  }

  setHighlight(on) {
    this.highlight = on;
    this.wasOn = true; // send the glow's matrices on the next frame
    this.glow.visible = on;
    if (!on) { this.mat.emissive.setHex(0x000000); this.deck?.material.emissive.setHex(0x000000); }
  }

  status(t, fmt) { return this.describe(this.state, t, fmt); }
}

const SCALE = new THREE.Matrix4();
const BOX_COLOURS = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a, 0xe8e8e8, 0x3c8dbc];
const BOX = new THREE.Matrix4();

/**
 * How far to move a ship sideways so its hull stays clear of land and quays (Justin, Dec 11: a
 * moored ship rising on the tide showed the terminal's concrete cutting through its side).
 * Samples both sides of the hull, 2 m out (fenders); anything higher than both the water and
 * mean sea level counts as land (exposed mud at low tide doesn't). If one side touches land, the
 * ship steps away from it a metre at a time, up to 40 m. Returns [dx, dz].
 */
const LAND_CACHE = new WeakMap();
export function clearOfLand(owner, x, z, ang, L, B, sea) {
  const key = `${Math.round(x)},${Math.round(z)},${ang.toFixed(2)},${Math.round(L)},${Math.round(B)},${sea.toFixed(1)}`;
  const was = LAND_CACHE.get(owner);
  if (was && was.key === key) return was.off;
  const cx = Math.cos(ang); const cz = -Math.sin(ang); // bow
  const sx = Math.sin(ang); const sz = Math.cos(ang); // the ship's +z side
  const high = Math.max(sea + 0.4, 1);
  const hits = (ox, oz, side) => {
    let n = 0;
    for (const u of [-0.47, -0.3, -0.1, 0.1, 0.3, 0.45]) {
      for (const w of [0.5, 0.25]) {
        const px = x + ox + cx * u * L + sx * side * (B * w + (w === 0.5 ? 2 : 0));
        const pz = z + oz + cz * u * L + sz * side * (B * w + (w === 0.5 ? 2 : 0));
        if (ground.heightAt(px, pz) > high) n++;
      }
    }
    return n;
  };
  let off = [0, 0];
  const a = hits(0, 0, 1);
  const b = hits(0, 0, -1);
  if (a || b) {
    const dir = a > b ? -1 : 1; // step away from the side with more land
    for (let d = 1; d <= 40; d++) {
      const ox = sx * dir * d; const oz = sz * dir * d;
      if (!hits(ox, oz, 1) && !hits(ox, oz, -1)) { off = [ox, oz]; break; }
    }
  }
  LAND_CACHE.set(owner, { key, off });
  return off;
}

class Ship {
  /** load(c, t) -> 0..1: how full the deck is (container ships; boxes drawn one by one). */
  constructor(layer, { name, kind, length, beam, solve, describe, facts, load, colour, style }) {
    Object.assign(this, { layer, name, kind, solve, describe, facts, length, beam, load });
    this.isShip = true;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.Mesh(shipGeometry(kind, length, beam, colour, style), this.mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    layer.group.add(this.mesh);
    this.pos = { x: 0, z: 0, offMap: true };
  }

  /** solve(t) -> { path, s, dir, ... } or null when the ship is elsewhere. */
  update(t) {
    const st = this.solve(t);
    this.state = st;
    if (!st) { this.mesh.visible = false; this.pos.offMap = true; if (this.deck) this.deck.visible = false; return; }
    const { path, s, dir } = st;
    const p = path.at(s);
    // where the harbour receiver heard it lying alongside (see addBerthShip), eased in as it swings in
    if (st.shift && st.swing > 0) {
      const e = st.swing * st.swing * (3 - 2 * st.swing);
      p.x += st.shift.x * e;
      p.z += st.shift.z * e;
    }
    this.pos.x = p.x;
    this.pos.z = p.z;
    const on = this.layer.onMap(p.x, p.z);
    this.pos.offMap = !on;
    this.mesh.visible = on;
    if (this.deck) this.deck.visible = on;
    if (!on) return;
    // heading from a chord around the ship's position, so it swings smoothly through turns
    const half = Math.min(60, this.length / 2);
    const a = path.at(s - half);
    const c = path.at(s + half);
    const along = Math.atan2(-(c.z - a.z), c.x - a.x); // direction of the lane at this point
    let ang = dir < 0 ? along + Math.PI : along;
    if (st.bh != null && st.swing > 0) {
      // Alongside, the ship lies on the quay line, facing whichever way along it is nearer the
      // way it came in. Coming in it eases round onto that line; leaving it eases back off it.
      let berth = st.bh;
      // (at a spot heard on AIS it lies exactly as the real ship did)
      if (!st.shift && Math.cos(berth - along) < 0) berth += Math.PI;
      let diff = Math.atan2(Math.sin(ang - berth), Math.cos(ang - berth));
      if (diff < -0.9 * Math.PI) diff += 2 * Math.PI; // near a half turn, always turn the same way (no flicker)
      const e = st.swing * st.swing * (3 - 2 * st.swing);
      ang = berth + diff * (1 - e);
    }
    this.ang = ang;
    // live calls carry the real ship's size (see shipSize): stretch the model to it, and keep a
    // wider ship's near side on the quay by moving it out by the extra half-beam
    const z = this.kind === 'tug' ? null : st.c?.size; // tugs carry the ship's call, not its size
    let px = p.x;
    let pz = p.z;
    let sy = 1;
    const sea = this.layer.seaY || 0; // ships float on the tide (main.js sets it from the CHS predictions)
    if (z && (z.length !== this.length || z.beam !== this.beam)) {
      const sx = z.length / this.length;
      const sz = z.beam / this.beam;
      sy = Math.min(1.6, Math.max(0.7, Math.sqrt(sx * sz)));
      // (not at a spot heard on AIS: that's already the real hull's middle)
      if (st.bh != null && st.swing > 0 && !st.shift) {
        const e = st.swing * st.swing * (3 - 2 * st.swing);
        const off = ((z.beam - this.beam) / 2) * e;
        px -= Math.cos(st.bh + Math.PI / 2) * off;
        pz += Math.sin(st.bh + Math.PI / 2) * off;
      }
    }
    if (this.kind !== 'ferry') {
      const [ox, oz] = clearOfLand(this, px, pz, ang, z?.length || this.length, z?.beam || this.beam, sea);
      px += ox; pz += oz;
    }
    if (z && (z.length !== this.length || z.beam !== this.beam)) {
      this.mesh.matrix.makeRotationY(ang).multiply(SCALE.makeScale(z.length / this.length, sy, z.beam / this.beam)).setPosition(px, sea, pz);
    } else this.mesh.matrix.makeRotationY(ang).setPosition(px, sea, pz);
    this.hull = { x: px, z: pz, ang, length: z?.length || this.length };
    this.mesh.matrixWorldNeedsUpdate = true;
    if (this.load) this.updateDeck(st, t, z?.length || this.length, z?.beam || this.beam, sy);
    if (this.highlight) {
      const k = pulse();
      this.mat.emissive.setRGB(0.3 + 0.2 * k, 0.02, 0.24 + 0.18 * k);
      if (this.deck) this.deck.material.emissive.copy(this.mat.emissive);
    }
  }

  /**
   * The boxes on a container ship's deck, one instance each, laid out for this ship's real size
   * (deckSlots) and sorted so that showing n boxes is just mesh.count = n. How many are aboard
   * comes from load(c, t): an estimate that follows the cranes unloading and loading.
   */
  updateDeck(st, t, L, B, sy) {
    const key = `${L}x${B}`;
    if (this.deckKey !== key) {
      this.deckKey = key;
      const slots = deckSlots(L, B);
      if (!this.deck || this.deck.instanceMatrix.count < slots.length) {
        if (this.deck) { this.layer.group.remove(this.deck); this.deck.dispose(); }
        const g = new THREE.BoxGeometry(1, 1, 1);
        g.translate(0, 0.5, 0);
        g.deleteAttribute('uv');
        this.deck = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), slots.length);
        this.deck.frustumCulled = false;
        this.deck.matrixAutoUpdate = false;
        this.layer.group.add(this.deck);
      }
      const col = new THREE.Color();
      slots.forEach((s, i) => {
        this.deck.setMatrixAt(i, BOX.makeScale(12.2, 2.55, 2.44).setPosition(s.x, s.k * 2.6, s.z));
        this.deck.setColorAt(i, col.setHex(BOX_COLOURS[Math.floor(rand(i, 83) * BOX_COLOURS.length)]));
      });
      this.deck.instanceMatrix.needsUpdate = true;
      this.deck.instanceColor.needsUpdate = true;
      this.deckSlots = slots.length;
    }
    // on the hatch covers (top of the hull model, scaled with it)
    this.deck.matrix.makeRotationY(this.ang).setPosition(this.hull.x, CONTAINER_DECK_Y * sy + (this.layer.seaY || 0), this.hull.z);
    this.deck.matrixWorldNeedsUpdate = true;
    this.deck.count = Math.round(this.load(st.c, t) * this.deckSlots);
    this.deck.visible = this.mesh.visible;
  }

  get visible() { return this.mesh.visible; }
  points() {
    if (!this.visible) return [];
    const h = this.hull;
    if (!h) return [this.pos];
    // the whole hull is tappable, not just its middle: points every ~15 m from stern to bow
    const n = Math.max(1, Math.round(h.length / 15));
    const dx = Math.cos(h.ang);
    const dz = -Math.sin(h.ang);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const u = (i / n - 0.5) * h.length * 0.9;
      out.push({ x: h.x + dx * u, z: h.z + dz * u, y: 6 + (this.layer.seaY || 0) });
    }
    return out;
  }
  position() { return { x: this.pos.x, z: this.pos.z, offMap: this.pos.offMap }; }

  /** Hull outline (with a pointed bow) in the ship's own frame, for the selection sparkle. */
  footprint() {
    if (!this.mesh.visible) return { rings: this.rings || [] };
    const h = this.hull || { x: this.pos.x, z: this.pos.z, ang: 0, length: this.length };
    const z = this.kind === 'tug' ? null : this.state?.c?.size;
    const L = (z?.length || this.length) / 2 + 3;
    const B = (z?.beam || this.beam) / 2 + 3;
    if (!this.rings || this.ringL !== L) {
      this.ringL = L;
      this.rings = [{ y: 0.5, ring: [[-L, -B], [L - B * 1.6, -B], [L, 0], [L - B * 1.6, B], [-L, B]] }];
    }
    this.fpMatrix = (this.fpMatrix || new THREE.Matrix4()).makeRotationY(h.ang).setPosition(h.x, this.layer.seaY || 0, h.z);
    return { rings: this.rings, matrix: this.fpMatrix };
  }

  setHighlight(on) {
    this.highlight = on; // the selection sparkle (main.js) marks it
    if (!on) { this.mat.emissive.setHex(0x000000); this.deck?.material.emissive.setHex(0x000000); }
  }

  status(t, fmt) { return this.describe(this.state, t, fmt); }
  /** [label, value] rows for the card (type, from, to), or [] */
  details(fmtMs) { return this.facts ? this.facts(this.state, fmtMs) : []; }
}

// ---------- real boats heard on AIS ----------

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
/** '2 min ago', 'just now', '3 h ago'. */
export function ago(ms) {
  const m = Math.round(ms / 60e3);
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
const AIS_DEFAULT = { tug: [30, 11], boat: [16, 5], ferry: [100, 18], cargo: [150, 24], tanker: [150, 24] };

/**
 * A vessel the harbour AIS receiver hears (see ais.js): drawn at its real position, heading and
 * size, at whatever time the clock shows; hidden while it isn't being heard.
 */
class AisShip extends Ship {
  /** Model, size and matching listed call, from what we know of the vessel so far. */
  static look(layer, v) {
    const k = aisKind(v.type);
    // a ship that is also on the port's lists: same model as there (boxes on a container ship)
    const call = (layer.liveCalls || []).find((c) => sameName(c.ship || c.name, v.name)) || null;
    // AIS types only say "cargo" for a box ship: DP World's list (container ships only) or a
    // pilot job to the container berth says it's a container ship (LIVORNO EXPRESS, Dec 11)
    const ship = k.kind !== 'tug' && k.kind !== 'boat';
    const kind = !ship ? k.kind
      : call?.kind === 'container' || layer.onContainerList(v.name) ? 'container'
        : call && ['bulk', 'tanker', 'cargo'].includes(call.kind) ? call.kind : k.kind;
    const [dl, db] = AIS_DEFAULT[k.kind] || AIS_DEFAULT.boat;
    let length = v.length || call?.size?.length || dl;
    let beam = v.beam || call?.size?.beam || db;
    // some transponders have length and beam swapped (ATLANTIC TAMARACK "12 m long, 20 m wide")
    if (beam > length) [length, beam] = [beam, length];
    // a small passenger boat (BAY LINER, 12 m) is a launch, not a car ferry
    if (kind === 'ferry' && length < 40) return { k: { ...k, style: 'launch', colour: 0x1d2c4a }, call, kind: 'boat', length, beam, key: `${length}x${beam}xlaunchx${v.name || ''}` };
    return { k, call, kind, length, beam, key: `${length}x${beam}x${kind}x${k.style || ''}x${v.name || ''}` };
  }

  constructor(layer, ais, v) {
    const o = AisShip.look(layer, v);
    super(layer, {
      name: v.name || `${o.k.label} (MMSI ${v.mmsi})`, kind: o.kind, length: o.length, beam: o.beam, colour: o.k.colour, style: o.k.style,
      load: AisShip.loader(layer),
    });
    Object.assign(this, { ais, v, k: o.k, call: o.call, isAis: true, lookKey: o.key });
  }

  static loader(layer) {
    const work = terminalPlan(null, layer.harbourCfg?.terminal || {}).work;
    return (c, t) => deckLoad(c, t, work);
  }

  update(t) {
    // name, type and size can arrive after the first report (AIS sends them separately)
    const o = AisShip.look(this.layer, this.v);
    if (o.key !== this.lookKey) {
      this.lookKey = o.key;
      Object.assign(this, { k: o.k, call: o.call, kind: o.kind, length: o.length, beam: o.beam });
      this.mesh.geometry.dispose();
      this.mesh.geometry = shipGeometry(o.kind, o.length, o.beam, o.k.colour, o.k.style);
    }
    if (this.v.name && this.name !== this.v.name) this.name = this.v.name;
    const ms = this.layer.now();
    // Ships are only drawn up to now (their schedules cover the future). Tugs and small boats
    // stay where they were last heard, also when they go quiet and in the future, where the card
    // says it's simulated (Justin, Dec 12).
    const small = this.kind === 'tug' || this.kind === 'boat';
    const future = ms > Date.now() + 60e3;
    let st = future && !small ? null : this.ais.stateAt(this.v, future ? Date.now() : ms, { hold: small });
    if (st && future) st = { ...st, sog: 0, quiet: false, future: true };
    this.state = st;
    const hide = () => { this.mesh.visible = false; this.pos.offMap = true; if (this.deck) this.deck.visible = false; };
    if (!st) return hide();
    this.pos.x = st.x;
    this.pos.z = st.z;
    const on = this.layer.onMap(st.x, st.z);
    this.pos.offMap = !on;
    if (!on) return hide();
    this.mesh.visible = true;
    const ang = ((90 - st.hdg) * Math.PI) / 180;
    this.ang = ang;
    const sea = this.layer.seaY || 0;
    const [ox, oz] = clearOfLand(this, st.x, st.z, ang, this.length, this.beam, sea);
    this.pos.x = st.x + ox; this.pos.z = st.z + oz;
    this.mesh.matrix.makeRotationY(ang).setPosition(this.pos.x, sea, this.pos.z);
    this.mesh.matrixWorldNeedsUpdate = true;
    this.hull = { x: this.pos.x, z: this.pos.z, ang, length: this.length };
    if (this.kind === 'container' && this.call) this.updateDeck({ c: this.call }, t, this.length, this.beam, 1);
    else if (this.deck) this.deck.visible = false;
    if (this.highlight) {
      const k = pulse();
      this.mat.emissive.setRGB(0.3 + 0.2 * k, 0.02, 0.24 + 0.18 * k);
      if (this.deck) this.deck.material.emissive.copy(this.mat.emissive);
    }
  }

  footprint() {
    if (!this.mesh.visible) return { rings: this.rings || [] };
    const L = this.length / 2 + 3;
    const B = this.beam / 2 + 3;
    if (!this.rings || this.ringL !== L) {
      this.ringL = L;
      this.rings = [{ y: 0.5, ring: [[-L, -B], [L - B * 1.6, -B], [L, 0], [L - B * 1.6, B], [-L, B]] }];
    }
    this.fpMatrix = (this.fpMatrix || new THREE.Matrix4()).makeRotationY(this.ang || 0).setPosition(this.pos.x, this.layer.seaY || 0, this.pos.z);
    return { rings: this.rings, matrix: this.fpMatrix };
  }

  status(t, fmt) {
    const st = this.state;
    if (!st) return 'Not being heard right now';
    if (st.future) return 'Simulated · where it was last heard';
    if (st.quiet) return `Quiet on the radio · shown where it was last heard`;
    if (st.sog >= 0.6) return `Under way · ${st.sog.toFixed(1)} knots, heading ${compass(st.hdg)}`;
    const c = this.call;
    if (c && c.depart > t && !c.open && c.depart - t < 86400 * 2) return `Stopped · due to sail ${fmt(c.depart)}`;
    return 'Stopped';
  }

  details(fmtMs) {
    const v = this.v;
    const rows = [];
    const flag = flagOf(v.mmsi);
    const label = this.kind === 'container' ? `${kindLabel('container')} (on DP World's schedule)` : this.k.label;
    rows.push(['Type', `${label}${flag ? ` · ${flag} flag` : ''}`]);
    if (v.length && v.beam) rows.push(['Size', `${Math.round(v.length)} m long, ${Math.round(v.beam)} m wide`]);
    const to = portName(v.dest);
    // a port code is spelled out, with the code alongside; free text is shown as sent
    if (to) rows.push(['To', /^[A-Z]{2} ?[A-Z]{3}$/.test(v.dest) && to !== v.dest ? `${to} (its AIS says "${v.dest}")` : to]);
    if (this.state?.heard) rows.push(['Heard', `${fmtMs(this.state.heard)} (${ago(Math.min(this.layer.now(), Date.now()) - this.state.heard)}) by the harbour AIS receiver`]);
    if (this.state?.future) rows.push(['Simulated', 'This time is in the future, so nothing has been heard yet. The boat is shown where it was last heard; it may well have moved.']);
    else if (this.state?.quiet) rows.push(['Position', 'Not heard since then (gone quiet on the radio or out of range), so it is shown where it was last heard.']);
    rows.push(['MMSI', String(v.mmsi)]);
    rows.push(['Source', [{ text: 'Open Waters AIS · Uptown Saint John receiver', href: STATION_PAGE }]]);
    return rows;
  }
}

// ---------- the layer ----------

export class TrafficLayer {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.loaded = false;
    this.speed = 1;
    this.anchorReal = Date.now();
    this.anchorSim = Date.now();
    this.vehicles = [];
  }

  async load(url, liveUrl = LIVE_URL, transitUrl = url.replace(/traffic\.json$/, 'transit.json')) {
    // 'no-cache' = check with the server for a newer copy (cheap if unchanged), so an update to the
    // data shows up straight away instead of after GitHub Pages' 10-minute browser cache.
    const [res, live, transit] = await Promise.all([
      fetchOnce(url, { cache: 'no-cache' }),
      liveUrl ? fetchLive(liveUrl) : null,
      // Saint John Transit's routes and timetable (optional: no file = no buses)
      transitUrl ? fetchOnce(transitUrl, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
    ]);
    if (!res.ok) throw new Error(`Traffic data not found (${res.status})`);
    this.live = live;
    this.build(await res.json());
    if (transit?.blocks?.length) {
      try {
        this.buses = new BusFleet(this, transit);
        this.vehicles.push(this.buses);
        if (this.busRoutesOn) this.buses.showLines(true);
      } catch (err) {
        console.warn('Buses unavailable', err);
      }
    }
    this.loaded = true;
  }

  /** Every bus route's line and stops on (🗂 Transit layer) or off; applied once the buses load. */
  showBusRoutes(on) { this.busRoutesOn = on; this.buses?.showLines(on); }

  build(data) {
    this.data = data;
    const settings = data.settings || {};
    const R = data.rect;
    // the map area in world coordinates; trains and ships outside it are hidden
    this.rect = R ? { minX: R.minX / 10, maxX: R.maxX / 10, minZ: -R.maxY / 10, maxZ: -R.minY / 10 } : null;

    // railway bridges (the lidar ground is bare earth, so under a bridge it is the river or the
    // valley floor): measured deck heights, or else straight between the bridge's ends
    const flatXZ = (p) => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i] / 10, -p[i + 1] / 10]); return o; };
    if (data.decks?.length) ground.addDecks(decksFromData(data.decks)); // measured from lidar
    else ground.addDecks(joinLines((data.rail || []).filter((r) => r.b).map((r) => ({ pts: flatXZ(r.p), hw: 2.5 }))).map((l) => ({ ...l, kind: 'rail' })));

    // track bed, on the ground (or bridge)
    const pos = [];
    const bedY = (x, z) => ground.railY(x, z) + 0.18;
    for (const r of data.rail || []) ribbon(pos, r.p, r.s ? 1.4 : 1.8, bedY, 10);
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = onGround(new THREE.MeshBasicMaterial({ color: TRACK_COLOR, side: THREE.DoubleSide, depthWrite: false }));
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = TRACK_ORDER;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }

    this.buildMainTrain(data.routes?.find((r) => r.name === 'main'), settings.train);
    const harbour = this.buildHarbour(data.harbour, settings.harbour);
    this.buildContainerTrain(data.routes?.find((r) => r.name === 'container'), settings.harbour, harbour);
    this.buildFerry(data.ferry, settings.ferry);
    this.buildTerminal(data.harbour, settings.harbour, harbour);
    // level crossings in world metres (x, z)
    this.crossings = (data.crossings || []).map(([x, y]) => [x / 10, -y / 10]);
    this.buildYards(data.yards, settings.yards);
    this.buildTrucks(data.trucks, settings, harbour);
  }

  /** Container trucks between the terminal gate and the main roads off the map. */
  buildTrucks(data, settings, harbour) {
    const tc = settings.harbour?.terminal;
    const sched = harbour?.schedules?.get(tc?.berth);
    if (!data?.exits?.length || !data.slots?.length || !sched) return;
    // ships at the second berth (real ones only) bring trucks too
    const s2 = harbour.schedules.get(tc.secondBerth);
    const both = s2 ? { around: (a, b) => [...sched.around(a, b), ...s2.around(a, b)] } : sched;
    this.trucks = new TruckFleet(this, data, settings.trucks, tc, both);
    this.vehicles.push(this.trucks);
    this.vehicles.push(...this.trucks.stackers);
  }

  buildMainTrain(route, cfg = {}) {
    if (!route) return;
    const trackLen = new Path(route.p).len;
    let consist = makeConsist(cfg.cars ?? 30);
    // short network: shorten the train so it has room to run
    while (consist.cars.length > 4 && consist.len > trackLen * 0.4) consist = makeConsist(consist.cars.length - 4);
    // Where the track leaves the map, carry it on out of view far enough for the whole train
    // plus its braking distance: the train crosses the edge at full speed and waits off-map.
    const ext = consist.len + 350;
    const path = new Path(extendFlat(route.p, route.e0 ? ext : 0, route.e1 ? ext : 0));
    const plan = trainPlan(path.len, consist.len, cfg);
    if (!plan) return;
    this.vehicles.push(new Train(this, {
      name: 'Freight train', path, consist, plan,
      describe: (st) => (st.moving ? 'Simulated freight on the real tracks · on the move' : 'Simulated freight on the real tracks · waiting for a signal'),
    }));
  }

  buildContainerTrain(route, hcfg = {}, harbour) {
    const sched = harbour?.schedules?.get(route?.berth);
    if (!route || !sched) return;
    const cfg = hcfg.containerTrain || {};
    const n = cfg.cars ?? 24;
    const cars = [{ type: 'loco', len: 22 }, { type: 'loco', len: 22 }];
    for (let i = 0; i < n; i++) cars.push({ type: 'well', len: 20 });
    let off = 0;
    for (let i = cars.length - 1; i >= 0; i--) { cars[i].off = off; off += cars[i].len + 1.2; }
    const consist = { cars, len: off - 1.2 };
    const path = new Path(extendFlat(route.p, 0, consist.len + 350));
    const plan = containerTrainPlan(sched, path.len, consist.len, cfg);
    if (!plan) return;
    const berth = harbour.names.get(route.berth) || 'the container terminal';
    this.vehicles.push(new Train(this, {
      name: 'Container train', path, consist, plan,
      colours: [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a],
      describe: (st, t, fmt) => {
        if (st.where === 'out') return `Carrying boxes from ${berth} inland`;
        if (st.where === 'in') return `Bringing boxes to ${berth} · arrives ${fmt(st.next)}`;
        if (st.where === 'away') return `Inland, back ${fmt(st.next)}`;
        const boxes = `${Math.round((st.load ?? 0) * n * 2)} of ${n * 2} boxes on`;
        if (st.next) return `Loading at ${berth} · ${boxes} · leaves ${fmt(st.next)}`;
        return `Unloading at ${berth} · ${boxes}`;
      },
    }));
  }

  buildTerminal(h, cfg, harbour) {
    const t = h?.terminal;
    const sched = harbour?.schedules?.get(t?.berth);
    const berth = h?.berths?.find((b) => b.id === t?.berth);
    if (!t || !sched || !berth) return;
    // the second container berth (real ships only), worked by the same cranes when a ship is there
    const id2 = cfg.terminal?.secondBerth;
    const berth2 = h.berths.find((b) => b.id === id2);
    const schedule2 = harbour.schedules.get(id2);
    this.terminal = new Terminal(this, { berth, berth2, t, schedule: sched, schedule2, shipType: cfg.ships?.[berth.ships] || {}, cfg: cfg.terminal || {}, rail: [...(this.data?.rail || []), ...(this.data?.yards || []).flatMap((y) => y.tracks || [])] });
    this.terminal.name = t.name || 'Container terminal';
    this.vehicles.push(this.terminal, ...(this.terminal.units || []), ...(this.terminal.tractors?.stackers || []));
  }

  buildYards(yards, cfg) {
    if (!yards?.length) return;
    this.yardSet = new YardSet(this.group, yards, cfg || {}, this.crossings);
    this.vehicles.push(...this.yardSet.yards);
  }

  buildHarbour(h, cfg) {
    if (!h || !cfg) return null;
    this.harbourCfg = cfg;
    const v = ((cfg.speedKnots || 7) * 1852) / 3600; // m/s
    const schedules = new Map();
    const names = new Map();
    // published calls (the port's cruise schedule), by berth
    const real = new Map();
    for (const c of h.calls || []) {
      if (!real.has(c.b)) real.set(c.b, []);
      real.get(c.b).push(c);
    }
    // where there are published cruise calls, they replace the made-up cruise ships everywhere
    const realKinds = new Set((h.calls || []).map((c) => c.kind));
    this.realCalls = [];
    this.liveCalls = [];
    this.berthSpots = []; // where each berth's lane ends (the ship's spot alongside), by kind of ship
    const liveFresh = isLiveFresh(this.live, Date.now());
    this.liveFresh = liveFresh;
    // How far the real ship data reaches: from the first arrival in it to the last known sailing.
    // The clock can't be moved outside this (no simulating beyond the data).
    this.shipRange = null;
    if (liveFresh) {
      let lo = Infinity; let hi = -Infinity;
      for (const c of this.live.calls) {
        const a = Date.parse(c.arrive); const d = Date.parse(c.depart);
        if (!(a > 0)) continue;
        lo = Math.min(lo, a);
        hi = Math.max(hi, a, c.open || !(d > a) ? a : d);
      }
      if (lo < hi) this.shipRange = { min: lo, max: hi };
    }
    h.berths.forEach((b, index) => {
      names.set(b.id, b.name);
      // the lane starts near the harbour mouth: carry it back out past the edge of the map
      const path = new Path(extendFlat(b.lane, 2500, 0));
      const trip = trapezoid(path.len, v, v / 300);
      this.berthSpots.push({ id: b.id, ships: b.ships, ...path.at(path.len) });
      const ships = [];
      let realSched = null;
      if (real.has(b.id)) {
        realSched = realSchedule(real.get(b.id), trip.T);
        this.realCalls.push(...realSched.calls);
        const type = cfg.ships?.[real.get(b.id)[0].kind] || { label: 'Cruise ship', length: 290, beam: 36 };
        ships.push({ sched: realSched, type, kind: real.get(b.id)[0].kind });
      }
      const type = cfg.ships?.[b.ships];
      // live AIS calls at this berth; none (or stale data) = simulated ships only
      const liveCalls = type ? liveCallsFor(this.live, b.id, Date.now()) : [];
      for (const c of liveCalls) c.size = shipSize(c, b.ships, cfg.shipSizes || {}, type);
      let liveSched = null;
      if (liveCalls.length) {
        liveSched = realSchedule(liveCalls, trip.T);
        this.liveCalls.push(...liveSched.calls);
        ships.push({ sched: liveSched, type, kind: b.ships });
      }
      // Real ships replace the made-up ones: while the live feed is fresh (the port's daily report,
      // DP World and the pilot board list every call), a cargo berth shows real ships only, and is
      // empty between them. Simulated ships only fill in when the feed is stale or missing.
      if (type && !b.liveOnly && !realKinds.has(b.ships) && !liveFresh) {
        const sched = avoiding(berthSchedule(index, type, trip.T), together(realSched, liveSched));
        schedules.set(b.id, this.heardOnly(liveSched ? latestOf([sched, liveSched]) : sched));
        ships.push({ sched, type, kind: b.ships });
      } else if (liveSched) schedules.set(b.id, this.heardOnly(liveSched));
      else if (liveFresh && type) schedules.set(b.id, realSchedule([], trip.T)); // no real calls: berth stays empty
      for (const sh of ships) this.addBerthShip(b, path, trip, sh);
      // no made-up tugs: the real ones come from the harbour AIS receiver (Justin, Dec 11)
    });
    return { schedules, names };
  }

  /** One ship that sails in along a berth's lane, lies alongside, and sails out, per its schedule. */
  addBerthShip(b, path, trip, { sched, type, kind }) {
    // over the last few hundred metres the ship swings round to lie alongside the quay
    const swing = (s) => Math.min(1, Math.max(0, 1 - (path.len - s) / 400));
    const end = path.at(path.len);
    // Where the harbour receiver heard this call's ship lying alongside, if that's at a berth for
    // its kind of ship (this one or the other container berth): it's drawn there, not at the berth
    // the lists gave it. Dec 14: MSC ZONDA III lay at the north container berth on AIS while the
    // lists had it at the south one, so it jumped south whenever its schedule drew it (times
    // ahead of now, or the receiver quiet for 2 hours) and back north when AIS drew it.
    const aisBerth = (c) => {
      const p = c.aisSpot;
      if (!p) return null;
      const near = (this.berthSpots || []).some((o) => o.ships === b.ships && Math.hypot(o.x - p.x, o.z - p.z) < 250);
      return near ? { dx: p.x - end.x, dz: p.z - end.z, bh: p.hdg != null ? ((90 - p.hdg) * Math.PI) / 180 : b.bh } : null;
    };
    const st = (c, s, dir, phase, w) => {
      const a = aisBerth(c);
      // eases from the lane onto the real spot over the last few hundred metres, as it swings in
      return a ? { path, s, dir, phase, c, bh: a.bh, swing: w, shift: { x: a.dx, z: a.dz } } : { path, s, dir, phase, c, bh: b.bh, swing: w };
    };
    const ship = new Ship(this, {
      name: type.label, kind, length: type.length, beam: type.beam,
      solve: (t) => {
        const c = sched.at(t);
        if (!c || c.notShip) return null;
        if (c.real) ship.name = c.ship;
        if (t < c.arrive) { const s = trip.at(t - c.start); return st(c, s, 1, 'in', swing(s)); }
        if (t < c.depart) return st(c, path.len, 1, 'berth', 1);
        const s = path.len - trip.at(t - c.depart);
        return st(c, s, -1, 'out', swing(s));
      },
      describe: (st, t, fmt) => {
        if (!st) return 'At sea';
        const c = st.c;
        // Short status only: the source, berth and cargo are rows on the card below.
        if (c.live && !c.mmsi) {
          // the port's daily report, DP World's schedule or the pilot board
          const st8 = c.dpworld && c.status ? ` · ${c.status}` : '';
          // drawn ahead of now from its booking, not heard yet: say so (Justin, Dec 12 and 18)
          if (this.bookedAhead(c, this.localToMs(t)) && !this.heardFor(c, this.localToMs(t))) {
            if (st.phase === 'in') return `Simulated · booked alongside ${fmt(c.arrive)}`;
            if (st.phase === 'berth') return `Simulated · booked to sail ${c.open ? '(not booked yet)' : fmt(c.depart)}`;
            return 'Simulated · leaving for the Bay of Fundy';
          }
          const sails = c.open ? 'sailing not booked yet' : `sails ${fmt(c.depart)}`;
          if (st.phase === 'in') return `Arriving · alongside ${fmt(c.arrive)}${st8}`;
          if (st.phase === 'berth') return `Alongside · ${sails}${st8}`;
          return 'Leaving for the Bay of Fundy';
        }
        if (c.live) {
          // heard out in the Bay heading here, not in yet: where it will be is a guess
          if (this.bookedAhead(c, this.localToMs(t)) && !this.heardFor(c, this.localToMs(t))) {
            if (st.phase === 'in') return `Simulated · due alongside about ${fmt(c.arrive)}`;
            if (st.phase === 'berth') return `Simulated · likely sails around ${fmt(c.depart)}`;
            return 'Simulated · leaving for the Bay of Fundy';
          }
          if (st.phase === 'in') return `Due alongside about ${fmt(c.arrive)}`;
          if (st.phase === 'berth') return `In port · likely sails around ${fmt(c.depart)}`;
          return 'Leaving for the Bay of Fundy';
        }
        if (st.phase === 'in') return `Arriving · alongside ${fmt(c.arrive)}`;
        if (st.phase === 'berth') return `Alongside · sails ${fmt(c.depart)}`;
        return 'Leaving for the Bay of Fundy';
      },
      facts: (st, fmtMs) => {
        const rows = shipFacts(st?.c, kind, b.name, fmtMs);
        // a listed ship drawn from its schedule: say whether the harbour receiver has heard it
        const radio = st?.c?.live && !st.c.mmsi ? this.radioRow(st.c, fmtMs) : null;
        if (radio) rows.splice(1, 0, radio);
        return rows;
      },
      // container ships: boxes on deck follow the terminal's crane plan (estimate, like the stacks)
      load: kind === 'container' ? ((work) => (c, t) => deckLoad(c, t, work))(terminalPlan(null, this.harbourCfg?.terminal || {}).work) : null,
    });
    this.vehicles.push(ship);
  }

  buildFerry(f, cfg) {
    if (!f) return;
    // the route is cut at the map edge: carry it on so the ship sails off the map, not stops at it
    const path = new Path(extendFlat(f.p, 0, 1000));
    const plan = ferryPlan(cfg);
    this.vehicles.push(new Ship(this, {
      name: 'Digby ferry', kind: 'ferry', length: 124, beam: 21,
      facts: (st) => [['Type', kindLabel('ferry')],
        ...(st?.moving && st.dir < 0 ? [['From', 'Digby, NS'], ['To', 'Saint John, NB']] : [['From', 'Saint John, NB'], ['To', 'Digby, NS']]),
        ['Route', 'Bay of Fundy crossing, about 2¼ hours']],
      solve: (t) => {
        const st = plan.at(t);
        if (!st) return null;
        return { ...st, path, s: Math.max(70, st.s + 70) }; // berth: keep the hull clear of the land end
      },
      describe: (st) => {
        const times = `leaves Saint John ${(cfg?.fromSaintJohn || []).join(', ')}, Digby ${(cfg?.fromDigby || []).join(', ')}`;
        if (!st) return `Over in Digby · ${times}`;
        if (!st.moving) return `At the Saint John terminal · ${times}`;
        return st.dir > 0 ? 'Crossing to Digby, Nova Scotia' : 'Coming in from Digby';
      },
    }));
  }

  setVisible(on) { this.group.visible = on; }

  /** Move the sim clock to a moment given in local seconds (keeps the speed). */
  jumpTo(localSec) {
    this.anchorSim = this.now() + (localSec - localSeconds(this.now())) * 1000;
    this.anchorReal = Date.now();
  }

  /**
   * The next published call to show: the first one arriving after the sim clock (so tapping
   * again moves on to the next one), or back to the first of the list once the season's over.
   */
  nextRealCall() {
    const list = [...(this.realCalls || [])].sort((p, q) => p.arrive - q.arrive);
    if (!list.length) return null;
    const t = localSeconds(this.now());
    return list.find((c) => c.start > t + 60) || list[0];
  }

  /**
   * How far the clock can move (ms): the span of the real ship data, cut to the span of any other
   * real data that follows the clock (the tide predictions, see limitTo). null = nothing to move through.
   */
  get range() {
    let r = this.shipRange;
    // real boats heard in the harbour: the clock can go back as far as their reports do
    const a = this.ais?.first;
    if (a != null) r = { min: Math.min(r?.min ?? Date.now(), a), max: Math.max(this.heardMax() ?? r?.max ?? Date.now(), Date.now()) };
    const c = this.dataLimit;
    if (!r || !c) return r || null;
    const min = Math.max(r.min, c.min);
    const max = Math.min(r.max, c.max);
    return { min, max, tideEnd: c.max < r.max, tideStart: c.min > r.min };
  }
  /**
   * While the harbour receiver works, the clock reaches ahead as far as the last sailing of a ship
   * it has heard, or of a booked ship due in after now (drawn ahead of now from its booking).
   * null = receiver not working (the schedules' own reach applies). Worked out every 20 s.
   */
  heardMax() {
    const now = Date.now();
    if (this.heardMaxAt && now - this.heardMaxAt < 20000) return this.heardMaxVal;
    this.heardMaxAt = now;
    let max = null;
    if (this.ais && this.ais.covers(now)) {
      max = now;
      for (const c of [...(this.liveCalls || []), ...(this.realCalls || [])]) {
        const d = this.localToMs(c.depart);
        if (d > max && (this.heardFor(c, now) || this.bookedAhead(c, d))) max = d;
      }
    }
    this.heardMaxVal = max;
    return max;
  }

  /** Other real data the clock must stay inside ({ min, max } ms, or null). */
  limitTo(span) { this.dataLimit = span; }

  /** Simulated time in ms. Anchored to the real clock, so it stays right even if frames are skipped. */
  now() {
    const t = this.anchorSim + (Date.now() - this.anchorReal) * this.speed;
    const r = this.range;
    if (!r) return Date.now(); // no real data to move through: the clock stays at now
    return Math.min(Math.max(t, Math.min(r.min, Date.now())), Math.max(r.max, Date.now()));
  }
  /** -1 or 1 when the clock is held at the start or end of the data, else 0. */
  atLimit() {
    const r = this.range;
    if (!r) return 0;
    const t = this.now();
    if (t <= Math.min(r.min, Date.now()) + 1000) return -1;
    if (t >= Math.max(r.max, Date.now()) - 1000) return 1;
    return 0;
  }
  /** Put the sim clock at time ms (the ribbon keeps it inside the range). Keeps the speed. */
  setTime(ms) {
    this.anchorSim = ms;
    this.anchorReal = Date.now();
  }
  setSpeed(x) {
    this.anchorSim = this.now();
    this.anchorReal = Date.now();
    this.speed = x;
  }
  resetToNow() {
    this.anchorSim = Date.now();
    this.anchorReal = Date.now();
  }

  update() {
    if (!this.loaded || !this.group.visible) return;
    const t = localSeconds(this.now());
    for (const v of this.vehicles) v.update(t);
    if (this.ais) this.preferHeard();
    this.yardSet?.flush();
  }

  /**
   * Real boats heard on AIS win over the schedules. While the harbour receiver is working:
   * - a listed ship that hasn't been heard in the harbour yet isn't drawn at all (Justin, Dec 11:
   *   MSC Zonda was drawn at its berth while still at sea); it appears once the receiver hears it;
   * - a listed ship that is being heard is drawn once, where AIS puts it;
   * - one that was heard and has since gone quiet is placed from its schedule.
   * If the receiver isn't working (Open Waters and the site's copy both out of reach, or nothing
   * heard for a while), or the clock is before it started, listed ships are drawn from their
   * schedules as before.
   */
  preferHeard() {
    const heard = [];
    for (const v of this.aisShips.values()) if (v.mesh.visible && v.v.name) heard.push(v.v.name);
    const t = this.now();
    const working = this.aisWorking();
    // the timetable Digby ferry and the real one heard on AIS (FUNDY ROSE) were drawn on top of
    // each other, two hulls in one place flickering: while a ferry is heard, it's the only one
    const aisFerry = [...this.aisShips.values()].some((v) => v.mesh.visible && v.kind === 'ferry');
    for (const v of this.vehicles) {
      if (!v.isShip || v.isAis) continue;
      if (v.kind === 'ferry' && aisFerry && v.mesh.visible) { v.mesh.visible = false; v.pos.offMap = true; continue; }
      const c = v.state?.c;
      if (!c?.real) continue;
      const hide = (working && !this.heardFor(c, t) && !this.bookedAhead(c, t)) || (heard.length && heard.some((n) => sameName(n, c.ship || v.name)));
      if (hide && v.mesh.visible) {
        v.mesh.visible = false;
        v.pos.offMap = true;
        if (v.deck) v.deck.visible = false;
      }
    }
  }

  /** True if this ship is on DP World's container schedule or the pilot board sends it to Berth 8. */
  onContainerList(name) {
    if (!name || !this.live) return false;
    const rows = this.live.dpworld?.rows || [];
    if (rows.slice(1).some((r) => sameName(r[0], name))) return true;
    return (this.live.pilotJobs || []).some((j) => /\bBERTH 8\b|RODNEY|DP WORLD/i.test(j.where || '') && sameName(j.name, name));
  }

  /** True if the harbour receiver is hearing (as of the clock, or of now for a time ahead of now). */
  aisWorking() {
    return !!this.ais && this.ais.covers(Math.min(this.now(), Date.now()));
  }

  /** A moment given in local seconds (as calls carry them), as ms. */
  localToMs(sec) {
    const n = Date.now(); // not the sim clock: now() reads the range, which uses this
    return n + (sec - localSeconds(n)) * 1000;
  }

  /**
   * True if the harbour receiver heard this listed ship by time t (ms, capped at now), from
   * half a day before its arrival on.
   */
  heardFor(c, t) {
    const name = c.ship || c.name;
    if (!this.ais || !name) return false;
    const since = this.localToMs(c.arrive) - 12 * 3600e3;
    const until = Math.min(t, Date.now());
    if (until < since) return false;
    // asked many times a frame (ships, cranes, trucks): remember answers for a few seconds
    const key = `${name}|${c.arrive}|${Math.floor(until / 5000)}|${this.ais.vessels.size}`;
    const memo = (this.heardMemo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    if (memo.size > 2000) memo.clear();
    const val = this.heardScan(name, since, until);
    memo.set(key, val);
    return val;
  }

  heardScan(name, since, until) {
    for (const v of this.ais.vessels.values()) {
      if (!v.name || !sameName(v.name, name)) continue;
      for (let i = v.fixes.length - 1; i >= 0; i--) {
        const ft = v.fixes[i].t;
        if (ft <= until) { if (ft >= since) return true; break; }
      }
    }
    return false;
  }

  /**
   * A berth's schedule as the cranes, terminal tractors, trucks and container train see it: only
   * calls whose ship is drawn (see preferHeard), so nothing works a ship that isn't there
   * (Justin, Dec 11: cranes kept working an empty berth while MSC Zonda was still at sea).
   */
  heardOnly(sched) {
    const ok = (c, t) => !c || (!c.notShip && (!c.real || this.wouldShow(c, t)));
    return {
      ...sched,
      at(t) { const c = sched.at?.(t); return c && ok(c, t) ? c : null; },
      latest(t) {
        let c = sched.latest(t);
        for (let k = 0; c && !ok(c, t) && k < 50; k++) c = sched.latest(c.start - 1);
        return c && ok(c, t) ? c : null;
      },
      around(a, b) { return sched.around(a, b).filter((c) => ok(c, b)); },
    };
  }

  /** Would this listed call be drawn at local time tSec (for the ship hops and the clock's reach)? */
  wouldShow(c, tSec) {
    if (c.notShip) return false;
    const t = this.localToMs(tSec);
    return !this.aisWorking() || this.heardFor(c, t) || this.bookedAhead(c, t);
  }

  /**
   * True if this listed call is a booked ship (or one AIS heard out in the Bay heading here) due in after now and the clock (ms) is ahead of now:
   * it's drawn from its booking even though the harbour receiver can't have heard it yet. Times
   * ahead may be simulated as long as they say so (Justin, Dec 12), and booked ships are the only
   * way to see further ahead than the ships already here (Justin chose this Dec 18). Now and the
   * past stay real: an unheard ship whose booked arrival has passed isn't drawn (it may be late or
   * at anchor). A port-report "expected" row more than a day overdue isn't either (the report keeps
   * pushing those to "in an hour").
   */
  bookedAhead(c, t) {
    const now = Date.now();
    if (!c || c.notShip || !c.live || !(t > now)) return false;
    if (!(this.localToMs(c.arrive) > now)) return false;
    if (c.report && !c.dpworld && !c.pilot && Number.isFinite(c.eta) && c.eta < now - 24 * 3600e3) return false;
    return true;
  }

  /**
   * Card row for a ship drawn from the port's lists: when the harbour AIS receiver last heard it
   * (as of the clock), and that its place on the map comes from the schedule meanwhile.
   */
  radioRow(c, fmtMs) {
    if (!this.ais) return null;
    const t = this.now();
    let last = 0;
    for (const v of this.ais.vessels.values()) {
      if (!v.name || !sameName(v.name, c.ship || c.name)) continue;
      for (const f of v.fixes) if (f.t <= t && f.t > last) last = f.t;
    }
    const src = c.dpworld ? 'the DP World schedule' : c.report ? "the port's daily report" : c.pilot ? 'the pilot board' : 'the schedule';
    if (this.bookedAhead(c, t) && !this.heardFor(c, t)) {
      const how = c.etaFrom === 'ais' && c.heardAt
        ? `Its arrival is worked out from where AIS heard it out in the Bay at ${fmtMs(Date.parse(c.heard))} and how fast it was going${c.booked ? ` (booked for ${fmtMs(Date.parse(c.booked))})` : ''}.`
        : `Times are from ${src}; it may be early or late.`;
      return ['Simulated', `This time is in the future and the ship isn't in yet, so it's drawn where it's booked. ${how}`];
    }
    if (!this.aisWorking()) return ['AIS', `The harbour receiver isn't being heard right now, so placed from ${src}`];
    if (!last) return ['AIS', `Not heard by the harbour receiver yet, so placed from ${src}`];
    return ['AIS', `Last heard ${fmtMs(last)} (${ago(t - last)}); not heard since, so placed from ${src}`];
  }

  /**
   * A listed ship heard leaving its berth has sailed: its call ends when it moved off (more than
   * 20 m from where it lay), so the cranes stop working it and its schedule doesn't draw it back
   * at the berth (Justin, Dec 13: cranes kept working after the ship had pulled away). Only times
   * up to now (the past is real data); the schedule's sailing time is kept for later ones.
   */
  fitCallsToAis() {
    if (!this.ais) return;
    const now = Date.now();
    const ms = (sec) => this.localToMs(sec);
    let changed = false;
    for (const c of this.liveCalls || []) {
      if (c.departListed == null) { c.departListed = c.depart; c.endGap = c.end - c.depart; }
      const v = [...this.ais.vessels.values()].find((x) => x.name && sameName(x.name, c.ship || c.name));
      if (!v) continue;
      // a tug or service boat on a list (ATLANTIC LARCH "Towing Barge", Dec 13) isn't a ship at a
      // berth: the receiver draws it where it is, so its call is dropped (see notShip)
      const k = aisKind(v.type).kind;
      if ((k === 'tug' || k === 'boat') && !c.notShip) { c.notShip = true; changed = true; continue; }
      const stay = berthStay(v.fixes, ms(c.arrive) - 6 * 3600e3, Math.min(now, ms(c.departListed) + 12 * 3600e3));
      // where the ship really lay (the middle of its hull, from the antenna offsets), so the cranes
      // work it there, whichever berth the lists gave it (Dec 13: CMA CGM HOMERE lay at the north
      // berth while the board's "Berth 8" put it at the south one, and the cranes went there)
      if (stay) {
        const mid = this.ais.stateAt(v, stay.stopped + Math.min(30 * 60e3, ((stay.left ?? now) - stay.stopped) / 2));
        const spot = mid ? { x: mid.x, z: mid.z } : { x: stay.x, z: stay.z };
        spot.hdg = mid?.hdg ?? null; // its heading there, so a schedule-drawn hull lies the same way
        if (!c.aisSpot || Math.hypot(c.aisSpot.x - spot.x, c.aisSpot.z - spot.z) > 1 || c.aisSpot.hdg !== spot.hdg) { c.aisSpot = spot; changed = true; }
      }
      if (!stay?.left || stay.left > now) continue;
      const left = localSeconds(stay.left);
      // ships leave about when listed; a "left" far off the call (another visit) isn't this one
      if (left <= c.arrive || left > c.departListed + 12 * 3600) continue;
      // the cranes finish half an hour before it sails (terminalPlan.work)
      const depart = Math.min(c.departListed, left);
      if (depart !== c.depart) {
        c.depart = depart;
        c.end = depart + (c.endGap || 0);
        c.leftHeard = stay.left;
        changed = true;
      }
    }
    if (changed) { this.terminal?.layoutCache?.clear(); this.heardMemo?.clear(); }
  }

  /**
   * Ship pins for the time ribbon from what the radio heard, not the schedules: a ship that has
   * sailed drops off the port's lists, so before these its visit had no pin (Justin, Dec 21).
   * For every ship of 50 m or more (not tugs, boats or the Digby ferry): each time it lay still,
   * at a berth "docks"/"sails", out at anchor "anchors"/"weighs". A berth = land within 300 m of
   * where its radio lay (the potash and Courtenay Bay piers aren't in the ground model, so ships
   * there lie 120-140 m from it); the anchorages are kilometres out in the Bay (Dec 21 log:
   * GLASGOW EXPRESS, ELANDRA BAY, IVER PROSPERITY ~10-12 km from land).
   * -> [{ ms, verb, name, mmsi }]
   */
  aisShipEvents() {
    if (!this.ais) return [];
    const out = [];
    const memo = (this.stayMemo ||= new Map());
    for (const v of this.ais.vessels.values()) {
      const k = aisKind(v.type).kind;
      if (!v.name || !(v.length >= 50) || k === 'tug' || k === 'boat' || (k === 'ferry' && v.length < 160)) continue;
      const key = `${v.fixes.length}|${v.fixes[0]?.t}|${v.fixes.at(-1)?.t}`;
      let ev = memo.get(v.mmsi);
      if (!ev || ev.key !== key) {
        ev = { key, list: [] };
        const stays = aisStays(v.fixes);
        stays.forEach((st, i) => {
          const berth = this.landNear(st.x, st.z, 300);
          // a shift of under half an hour (CMA CGM ARISTOTE Berth 8 to 7, Dec 20; ELANDRA BAY
          // re-anchoring, Dec 17) is no new visit: no pins for it
          const prev = stays[i - 1]; const next = stays[i + 1];
          const shiftedIn = prev?.left && st.stopped - prev.left < 30 * 60e3;
          const shiftsOut = st.left && next && next.stopped - st.left < 30 * 60e3;
          if (st.seen && !shiftedIn) ev.list.push({ ms: st.stopped, verb: berth ? 'docks' : 'anchors', name: v.name, mmsi: v.mmsi });
          if (st.left && !shiftsOut) ev.list.push({ ms: st.left, verb: berth ? 'sails' : 'weighs', name: v.name, mmsi: v.mmsi });
        });
        memo.set(v.mmsi, ev);
      }
      out.push(...ev.list);
    }
    return out;
  }

  /** True if there's land (a quay, a pier, the shore) within r m of x, z. */
  landNear(x, z, r) {
    const sea = this.seaY || 0;
    const high = Math.max(sea + 0.4, 1);
    for (let d = 20; d <= r; d += 20) {
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        if (ground.heightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) > high) return true;
      }
    }
    return false;
  }

  /** Start drawing the real boats the harbour AIS receiver hears (origin: map.json origin). */
  startAis(origin) {
    if (this.ais || !origin) return;
    this.ais = new HarbourAis(origin);
    this.aisShips = new Map();
    this.ais.onChange(() => {
      this.fitCallsToAis();
      for (const v of this.ais.vessels.values()) {
        if (this.aisShips.has(v.mmsi) || !v.fixes.length) continue;
        const ship = new AisShip(this, this.ais, v);
        this.aisShips.set(v.mmsi, ship);
        this.vehicles.push(ship);
      }
    });
    return this.ais.start();
  }

  onMap(x, z) {
    const r = this.rect;
    return !r || (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  }

  /** "10:42 a.m." for a moment given in local seconds. */
  fmt(localSec) {
    const ms = this.now() + (localSec - localSeconds(this.now())) * 1000;
    return new Date(ms).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  }

  statusOf(v) { return v.status(localSeconds(this.now()), (s) => this.fmt(s)); }

  /** Card rows ([label, value]) for a vehicle; times in them are real moments (ms). */
  detailsOf(v) {
    if (!v.details) return [];
    return v.details((ms) => new Date(ms).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }));
  }

  /** The vehicle drawn nearest to a screen point (within maxPx), for tapping. */
  pick(camera, sx, sy, width, height, maxPx = 40, { shipsOnly = false } = {}) {
    const p = new THREE.Vector3();
    let best = null;
    let bd = maxPx;
    const trucks = shipsOnly ? [] : [...(this.trucks?.visibleTrucks() || []), ...(this.terminal?.tractors?.visibleTrucks() || []), ...(this.buses?.visibleBuses() || []), ...(this.buses?.visibleStops() || [])];
    for (const v of [...this.vehicles, ...trucks]) {
      const ship = v instanceof Ship;
      if (shipsOnly && !ship) continue;
      // Ships win close calls: they sit under the cranes and over big harbour lots, and are
      // what people usually mean to tap there. Cranes and the terminal give way a little.
      const bias = ship ? -14 : v === this.terminal || v.isCrane ? 10 : v.isStop ? 6 : 0; // a bus beats the stop it's at
      for (const q of v.points()) {
        p.set(q.x, q.y ?? 4, q.z).project(camera);
        if (p.z > 1) continue; // behind the camera
        const d = Math.hypot(((p.x + 1) / 2) * width - sx, ((1 - p.y) / 2) * height - sy) + bias;
        if (d < bd) { bd = d; best = v; }
      }
    }
    return best;
  }
}
