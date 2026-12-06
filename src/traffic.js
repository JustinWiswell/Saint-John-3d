// Simulated rail and port traffic on real geometry: railway track from OpenStreetMap, freight
// and container trains running along it, ships sailing water-only lanes to the port's terminals,
// harbour tugs, and the Saint John - Digby ferry on its timetable.
// Every position comes from the clock (see traffic-sim.js), never from frame-by-frame nudging,
// so movement stays smooth at any frame rate and at 10x or 60x.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  Path, trainPlan, ferryPlan, makeConsist, localSeconds, extendFlat,
  trapezoid, timedTrip, berthSchedule, containerTrainPlan, rand, realSchedule, avoiding, latestOf,
  together, liveCallsFor,
} from './traffic-sim.js';

// Live ship calls worked out from the free Open Waters AIS feed every 15 minutes by a GitHub
// Action (scripts/live-ships.mjs), kept on the repo's live-data branch. Public data, no key.
export const LIVE_URL = 'https://raw.githubusercontent.com/JustinWiswell/Saint-John-3d/live-data/ships.json';

/** The live data, or null if it can't be had quickly (the layer then runs on simulation alone). */
async function fetchLive(url) {
  try {
    const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const TRACK_COLOR = 0x5d544c;
const TRACK_ORDER = -3.5; // above roads, below road markings (see LAYERS in world.js)
const GLOW = 0xff1fcf; // same magenta as a selected lot

// ---------- geometry ----------

/** Box (l long along +x, h tall, w wide) with its own colour, centred at (x, y + h/2, z). */
function box(l, h, w, x, y, color, z = 0) {
  const g = new THREE.BoxGeometry(l, h, w).toNonIndexed();
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}
function paint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
function trucks(len) {
  const t = 0x26282b;
  return [box(3, 1, 2.6, -len / 2 + 2.6, 0, t), box(3, 1, 2.6, len / 2 - 2.6, 0, t)];
}

function carGeometry(type, len) {
  const parts = trucks(len);
  if (type === 'loco') {
    parts.push(box(len - 0.6, 3.2, 3.1, 0, 1, 0x7d2a22));
    parts.push(box(4, 0.9, 3.1, len / 2 - 3.6, 4.2, 0x7d2a22)); // cab roof
    parts.push(box(0.2, 0.9, 2.6, len / 2 - 1.55, 3.3, 0x1b2430)); // windscreen
    parts.push(box(len - 0.6, 0.35, 3.15, 0, 2.2, 0xe0b43a)); // stripe
  } else if (type === 'tank') {
    const c = new THREE.CylinderGeometry(1.5, 1.5, len - 1, 12).toNonIndexed();
    c.rotateZ(Math.PI / 2);
    c.translate(0, 2.7, 0);
    parts.push(paint(c, 0x34373c));
  } else if (type === 'box') {
    parts.push(box(len - 0.4, 3.4, 3.1, 0, 1, 0x7a4a32));
  } else if (type === 'well') {
    // container well car: white here, tinted per car with instance colours
    parts.push(box(len - 0.4, 0.8, 3, 0, 0.9, 0x55585c));
    parts.push(box(len - 1.6, 2.6, 2.5, 0, 1.4, 0xffffff));
    parts.push(box(len - 1.6, 2.6, 2.5, 0, 4.0, 0xe8e8e8));
  } else {
    parts.push(box(len - 0.4, 3.1, 3.2, 0, 1, 0xa9a397)); // covered hopper (potash, grain)
    parts.push(box(len - 1.4, 0.5, 2.2, 0, 4.1, 0x8f897d));
  }
  return mergeGeometries(parts);
}

/** Simple low-poly ships, bow towards +x. */
function shipGeometry(kind, L, B) {
  const p = [];
  const bow = (h, color, y = 0) => {
    // a narrower block at the bow, so the hull reads as a ship from above
    p.push(box(L * 0.12, h, B * 0.62, L / 2 - L * 0.06, y, color));
  };
  if (kind === 'ferry') {
    p.push(box(L * 0.88, 4, B, -L * 0.06, 0, 0x1d2c4a), box(L * 0.86, 4, B, -L * 0.07, 4, 0xf2f2f0));
    bow(8, 0xf2f2f0);
    p.push(box(L * 0.58, 7, B * 0.9, -L * 0.11, 8, 0xf4f4f2));
    p.push(box(L * 0.13, 3.5, B, L * 0.13, 15, 0xe9e9e6), box(L * 0.126, 1.1, B * 0.98, L * 0.131, 16.4, 0x1b2430));
    p.push(box(6, 7, 5, -L * 0.23, 15, 0x34373c));
    return mergeGeometries(p);
  }
  if (kind === 'tug') {
    p.push(box(L * 0.85, 3, B, -L * 0.07, 0, 0x2b2b2b), box(L * 0.85, 1.2, B, -L * 0.07, 3, 0xb3261e));
    bow(4.2, 0xb3261e);
    p.push(box(L * 0.35, 4, B * 0.7, L * 0.05, 4.2, 0xf2f2f0), box(L * 0.36, 1, B * 0.72, L * 0.05, 6.4, 0x1b2430));
    return mergeGeometries(p);
  }
  if (kind === 'cruise') {
    p.push(box(L * 0.88, 6, B, -L * 0.06, 0, 0x1d2c4a), box(L * 0.88, 8, B, -L * 0.06, 6, 0xf7f7f5));
    bow(12, 0xf7f7f5);
    for (let d = 0; d < 4; d++) p.push(box(L * (0.72 - d * 0.08), 4, B * (0.92 - d * 0.06), -L * 0.08, 14 + d * 4, d % 2 ? 0xeaeaea : 0xffffff));
    p.push(box(L * 0.7, 1, B * 0.95, -L * 0.08, 16, 0x2f4b6e)); // windows band
    p.push(box(12, 8, 8, -L * 0.3, 30, 0xb3261e));
    return mergeGeometries(p);
  }
  const hull = { container: 0x23395b, bulk: 0x6b2622, tanker: 0x7a2420, cargo: 0x2e5a43 }[kind] || 0x333333;
  p.push(box(L * 0.88, 8, B, -L * 0.06, 0, hull), box(L * 0.88, 1.4, B, -L * 0.06, 8, 0x2b2b2b));
  bow(9.4, hull);
  // bridge and funnel at the stern
  p.push(box(L * 0.09, 14, B * 0.92, -L * 0.42, 9.4, 0xf2f2f0), box(L * 0.092, 1.4, B * 0.94, -L * 0.42, 20, 0x1b2430));
  p.push(box(5, 6, 5, -L * 0.47, 23.4, 0x3a3d42));
  if (kind === 'container') {
    const colours = [0xb3261e, 0x1f6feb, 0x2e8b57, 0xe0b43a, 0x7a4a32, 0x6b6f76, 0xd9822b, 0x14417a];
    const bays = Math.floor((L * 0.72) / 13);
    for (let i = 0; i < bays; i++) {
      const x = -L * 0.34 + 10 + i * 13;
      const h = 5 + ((i * 7) % 4) * 2.6;
      p.push(box(12, h, B * 0.9, x, 9.4, colours[(i * 5) % colours.length]));
    }
  } else if (kind === 'bulk' || kind === 'cargo') {
    const n = kind === 'bulk' ? 7 : 4;
    for (let i = 0; i < n; i++) p.push(box(L * 0.06, 1.6, B * 0.6, -L * 0.3 + i * (L * 0.68) / n + 8, 9.4, 0x8a8f96));
    if (kind === 'cargo') for (let i = 0; i < 3; i++) p.push(box(2, 14, 2, -L * 0.22 + i * L * 0.2, 9.4, 0xe0b43a));
  } else if (kind === 'tanker') {
    p.push(box(L * 0.7, 1.2, 2, -L * 0.02, 9.4, 0x8a8f96)); // pipe deck
    p.push(box(L * 0.05, 6, 3, L * 0.05, 9.4, 0x8a8f96)); // manifold crane
  }
  return mergeGeometries(p);
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
const glowMaterial = () => new THREE.MeshBasicMaterial({
  color: GLOW, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9,
});
const flatQuad = () => {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
};

/** Flat ribbon along a polyline (mitred joins), for the track bed. */
function ribbon(pos, flatDm, hw) {
  const n = flatDm.length / 2;
  const P = [];
  for (let i = 0; i < n; i++) P.push([flatDm[2 * i] / 10, -flatDm[2 * i + 1] / 10]);
  const side = [];
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)];
    const b = P[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    side.push([-dz * hw, dx * hw]);
  }
  for (let i = 1; i < n; i++) {
    const [ax, az] = P[i - 1];
    const [bx, bz] = P[i];
    const [sax, saz] = side[i - 1];
    const [sbx, sbz] = side[i];
    pos.push(ax + sax, 0, az + saz, ax - sax, 0, az - saz, bx + sbx, 0, bz + sbz);
    pos.push(ax - sax, 0, az - saz, bx - sbx, 0, bz - sbz, bx + sbx, 0, bz + sbz);
  }
}

const pulse = () => 0.5 + 0.5 * Math.sin(performance.now() / 260);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------- vehicles ----------
// Each vehicle: update(t), position() -> { x, z, offMap }, points() for tapping,
// setHighlight(on), name, status(t, fmt).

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
      if (type === 'well' && colours) {
        const c = new THREE.Color();
        cars.forEach((_, i) => im.setColorAt(i, c.setHex(colours[Math.floor(rand(i, 7) * colours.length)])));
      }
      layer.group.add(im);
      this.meshes.push({ im, cars });
    }
    this.glow = new THREE.InstancedMesh(flatQuad(), glowMaterial(), consist.cars.length);
    this.glow.frustumCulled = false;
    this.glow.visible = false;
    this.glow.renderOrder = 1;
    layer.group.add(this.glow);
    this.centres = consist.cars.map(() => ({ x: 0, z: 0, on: false }));
    this.state = { b: 0 };
  }

  update(t) {
    this.state = this.plan.at(t);
    const { b } = this.state;
    const p1 = { x: 0, z: 0 };
    const p2 = { x: 0, z: 0 };
    const m = new THREE.Matrix4();
    const gm = new THREE.Matrix4();
    const glowOn = this.highlight;
    if (glowOn) {
      const k = pulse();
      this.glow.material.opacity = 0.55 + 0.4 * k;
      this.mat.emissive.setRGB(0.35 + 0.25 * k, 0.03, 0.28 + 0.2 * k);
    }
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
          m.makeRotationY(Math.atan2(-(p2.z - p1.z), p2.x - p1.x));
          m.setPosition(cx, 0, cz);
          if (glowOn) {
            gm.makeScale(c.len + 16, 1, 22).premultiply(m);
            gm.elements[13] = 0.3;
            this.glow.setMatrixAt(c.index, gm);
          }
        } else {
          m.copy(ZERO); // past the edge of the map: hidden, car by car
          if (glowOn) this.glow.setMatrixAt(c.index, ZERO);
        }
        im.setMatrixAt(i, m);
      }
      im.instanceMatrix.needsUpdate = true;
    }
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
    this.glow.visible = on;
    if (!on) this.mat.emissive.setHex(0x000000);
  }

  status(t, fmt) { return this.describe(this.state, t, fmt); }
}

class Ship {
  constructor(layer, { name, kind, length, beam, solve, describe }) {
    Object.assign(this, { layer, name, kind, solve, describe, length });
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.Mesh(shipGeometry(kind, length, beam), this.mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    layer.group.add(this.mesh);
    this.glow = new THREE.Mesh(flatQuad(), glowMaterial());
    this.glow.matrixAutoUpdate = false;
    this.glow.visible = false;
    this.glow.renderOrder = 1;
    this.glowScale = new THREE.Matrix4().makeScale(length + 70, 1, beam + 60);
    layer.group.add(this.glow);
    this.pos = { x: 0, z: 0, offMap: true };
  }

  /** solve(t) -> { path, s, dir, ... } or null when the ship is elsewhere. */
  update(t) {
    const st = this.solve(t);
    this.state = st;
    if (!st) { this.mesh.visible = false; this.glow.visible = false; this.pos.offMap = true; return; }
    const { path, s, dir } = st;
    const p = path.at(s);
    this.pos.x = p.x;
    this.pos.z = p.z;
    const on = this.layer.onMap(p.x, p.z);
    this.pos.offMap = !on;
    this.mesh.visible = on;
    this.glow.visible = on && this.highlight;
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
      if (Math.cos(berth - along) < 0) berth += Math.PI;
      let diff = Math.atan2(Math.sin(ang - berth), Math.cos(ang - berth));
      if (diff < -0.9 * Math.PI) diff += 2 * Math.PI; // near a half turn, always turn the same way (no flicker)
      const e = st.swing * st.swing * (3 - 2 * st.swing);
      ang = berth + diff * (1 - e);
    }
    this.mesh.matrix.makeRotationY(ang).setPosition(p.x, 0, p.z);
    this.mesh.matrixWorldNeedsUpdate = true;
    if (this.highlight) {
      const k = pulse();
      this.glow.material.opacity = 0.55 + 0.4 * k;
      this.mat.emissive.setRGB(0.3 + 0.2 * k, 0.02, 0.24 + 0.18 * k);
      this.glow.matrix.makeRotationY(ang).multiply(this.glowScale).setPosition(p.x, 0.3, p.z);
      this.glow.matrixWorldNeedsUpdate = true;
    }
  }

  get visible() { return this.mesh.visible; }
  points() { return this.visible ? [this.pos] : []; }
  position() { return { x: this.pos.x, z: this.pos.z, offMap: this.pos.offMap }; }

  setHighlight(on) {
    this.highlight = on;
    this.glow.visible = on && this.mesh.visible;
    if (!on) this.mat.emissive.setHex(0x000000);
  }

  status(t, fmt) { return this.describe(this.state, t, fmt); }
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

  async load(url, liveUrl = LIVE_URL) {
    // 'no-cache' = check with the server for a newer copy (cheap if unchanged), so an update to the
    // data shows up straight away instead of after GitHub Pages' 10-minute browser cache.
    const [res, live] = await Promise.all([fetch(url, { cache: 'no-cache' }), liveUrl ? fetchLive(liveUrl) : null]);
    if (!res.ok) throw new Error(`Traffic data not found (${res.status})`);
    this.live = live;
    this.build(await res.json());
    this.loaded = true;
  }

  build(data) {
    this.data = data;
    const settings = data.settings || {};
    const R = data.rect;
    // the map area in world coordinates; trains and ships outside it are hidden
    this.rect = R ? { minX: R.minX / 10, maxX: R.maxX / 10, minZ: -R.maxY / 10, maxZ: -R.minY / 10 } : null;

    // track bed
    const pos = [];
    for (const r of data.rail || []) ribbon(pos, r.p, r.s ? 1.4 : 1.8);
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.MeshBasicMaterial({ color: TRACK_COLOR, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = TRACK_ORDER;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }

    this.buildMainTrain(data.routes?.find((r) => r.name === 'main'), settings.train);
    const harbour = this.buildHarbour(data.harbour, settings.harbour);
    this.buildContainerTrain(data.routes?.find((r) => r.name === 'container'), settings.harbour, harbour);
    this.buildFerry(data.ferry, settings.ferry);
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
        return `Loading at ${berth}${st.next ? ` · leaves ${fmt(st.next)}` : ''}`;
      },
    }));
  }

  buildHarbour(h, cfg) {
    if (!h || !cfg) return null;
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
    h.berths.forEach((b, index) => {
      names.set(b.id, b.name);
      // the lane starts near the harbour mouth: carry it back out past the edge of the map
      const path = new Path(extendFlat(b.lane, 2500, 0));
      const trip = trapezoid(path.len, v, v / 300);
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
      let liveSched = null;
      if (liveCalls.length) {
        liveSched = realSchedule(liveCalls, trip.T);
        this.liveCalls.push(...liveSched.calls);
        ships.push({ sched: liveSched, type, kind: b.ships });
      }
      if (type && !realKinds.has(b.ships)) {
        const sched = avoiding(berthSchedule(index, type, trip.T), together(realSched, liveSched));
        schedules.set(b.id, liveSched ? latestOf([sched, liveSched]) : sched);
        ships.push({ sched, type, kind: b.ships });
      }
      for (const sh of ships) this.addBerthShip(b, path, trip, sh);
      if (b.tug && ships.length) this.addTugs(b, latestOf(ships.map((sh) => sh.sched)), ships[0].type);
    });
    return { schedules, names };
  }

  /** One ship that sails in along a berth's lane, lies alongside, and sails out, per its schedule. */
  addBerthShip(b, path, trip, { sched, type, kind }) {
    // over the last few hundred metres the ship swings round to lie alongside the quay
    const swing = (s) => Math.min(1, Math.max(0, 1 - (path.len - s) / 400));
    const ship = new Ship(this, {
      name: type.label, kind, length: type.length, beam: type.beam,
      solve: (t) => {
        const c = sched.at(t);
        if (!c) return null;
        if (c.real) ship.name = c.ship;
        if (t < c.arrive) { const s = trip.at(t - c.start); return { path, s, dir: 1, phase: 'in', c, bh: b.bh, swing: swing(s) }; }
        if (t < c.depart) return { path, s: path.len, dir: 1, phase: 'berth', c, bh: b.bh, swing: 1 };
        const s = path.len - trip.at(t - c.depart);
        return { path, s, dir: -1, phase: 'out', c, bh: b.bh, swing: swing(s) };
      },
      describe: (st, t, fmt) => {
        if (!st) return 'At sea';
        const c = st.c;
        if (c.live) {
          const how = c.heardIn ? 'Live AIS: heard in the harbour' : `Live AIS: ${c.left ? 'heard coming and going' : 'heard heading here'}, berth is a guess`;
          if (st.phase === 'in') return `${how} · due alongside about ${fmt(c.arrive)}`;
          if (st.phase === 'berth') return `${how} · in port, likely sails around ${fmt(c.depart)}`;
          return `${how} · leaving for the Bay of Fundy`;
        }
        const who = c.real ? `${c.line ? `${c.line} · ` : ''}${c.pax ? `${c.pax.toLocaleString('en-CA')} passengers · ` : ''}on the port's cruise schedule` : 'Simulated call';
        if (st.phase === 'in') return `${who} · inbound to ${b.name} · alongside ${fmt(c.arrive)}`;
        if (st.phase === 'berth') return `${who} · alongside at ${b.name} · sails ${fmt(c.depart)}`;
        return `${who} · leaving ${b.name} for the Bay of Fundy`;
      },
    });
    this.vehicles.push(ship);
  }

  /** Two harbour tugs: out from the tug base to meet each ship at the berth, and back. */
  addTugs(b, sched, type) {
    const tugSpeed = 5;
    const tpath = new Path(b.tug);
    const ttrip = timedTrip(tpath.len, tpath.len / tugSpeed + 60, 60);
    // jobs: [leave base, reach ship, leave ship]
    const jobs = (c) => [
      [c.arrive - 300 - ttrip.T, c.arrive - 300, c.arrive + 600],
      [c.depart - 900 - ttrip.T, c.depart - 900, c.depart + 120],
    ];
    for (let k = 0; k < 2; k++) {
      const lag = k * 45; // second tug a little behind the first
      const s0 = Math.max(0, Math.max(0, tpath.len - type.length * 0.55 - 30) - lag); // wait just off the ship's bow
      this.vehicles.push(new Ship(this, {
        name: 'Harbour tug', kind: 'tug', length: 30, beam: 11,
        solve: (t) => {
          const c = sched.latest(t + 1200 + ttrip.T);
          if (!c) return null;
          for (const [leaveBase, there, leaveShip] of jobs(c)) {
            if (t >= leaveBase && t < there) return { path: tpath, s: Math.min(s0, ttrip.at(t - leaveBase)), dir: 1, job: 'going', c };
            if (t >= there && t < leaveShip) return { path: tpath, s: s0, dir: 1, job: 'helping', c };
            if (t >= leaveShip && t < leaveShip + ttrip.T) return { path: tpath, s: Math.max(0, s0 - ttrip.at(t - leaveShip)), dir: -1, job: 'back', c };
          }
          return null; // tied up at the tug base
        },
        describe: (st) => {
          if (!st) return 'Tied up at the tug base';
          if (st.job === 'back') return 'Heading back to the tug base';
          return `Helping ${st.c.real ? `the ${st.c.ship}` : `the ${type.label.toLowerCase()}`} at ${b.name}`;
        },
      }));
    }
  }

  buildFerry(f, cfg) {
    if (!f) return;
    // the route is cut at the map edge: carry it on so the ship sails off the map, not stops at it
    const path = new Path(extendFlat(f.p, 0, 1000));
    const plan = ferryPlan(cfg);
    this.vehicles.push(new Ship(this, {
      name: 'Digby ferry', kind: 'ferry', length: 124, beam: 21,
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

  /** Simulated time in ms. Anchored to the real clock, so it stays right even if frames are skipped. */
  now() { return this.anchorSim + (Date.now() - this.anchorReal) * this.speed; }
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

  /** The vehicle drawn nearest to a screen point (within maxPx), for tapping. */
  pick(camera, sx, sy, width, height, maxPx = 40) {
    const p = new THREE.Vector3();
    let best = null;
    let bd = maxPx;
    for (const v of this.vehicles) {
      for (const q of v.points()) {
        p.set(q.x, 4, q.z).project(camera);
        if (p.z > 1) continue; // behind the camera
        const d = Math.hypot(((p.x + 1) / 2) * width - sx, ((1 - p.y) / 2) * height - sy);
        if (d < bd) { bd = d; best = v; }
      }
    }
    return best;
  }
}
