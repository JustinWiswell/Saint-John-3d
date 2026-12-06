// Simulated rail and port traffic: railway track from OpenStreetMap, one freight train running
// along the real track, and the Saint John - Digby ferry on its timetable.
// Positions come from the clock (see traffic-sim.js), never from frame-by-frame nudging.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Path, trainPlan, ferryPlan, makeConsist, localSeconds, extendFlat } from './traffic-sim.js';

const TRACK_COLOR = 0x5d544c;
const TRACK_ORDER = -3.5; // above roads, below road markings (see LAYERS in world.js)

/** Box (w across, h tall, l long along +x) with its own colour, centred at (x, y + h/2, 0). */
function box(l, h, w, x, y, color) {
  const g = new THREE.BoxGeometry(l, h, w).toNonIndexed();
  g.translate(x, y + h / 2, 0);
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
  } else {
    parts.push(box(len - 0.4, 3.1, 3.2, 0, 1, 0xa9a397)); // covered hopper (potash, grain)
    parts.push(box(len - 1.4, 0.5, 2.2, 0, 4.1, 0x8f897d));
  }
  return mergeGeometries(parts);
}

function ferryGeometry() {
  const L = 124;
  return mergeGeometries([
    box(L, 4, 21, 0, 0, 0x1d2c4a),
    box(L - 2, 4, 21, -1, 4, 0xf2f2f0),
    box(L * 0.18, 3.2, 15, L / 2 - 8, 4.2, 0xf2f2f0), // bow
    box(72, 7, 19, -14, 8, 0xf4f4f2),
    box(16, 3.5, 21, 16, 15, 0xe9e9e6), // bridge
    box(15.6, 1.1, 20.6, 16.2, 16.4, 0x1b2430), // bridge windows
    box(6, 7, 5, -28, 15, 0x34373c), // funnel
  ]);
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
  }

  async load(url) {
    // 'no-cache' = check with the server for a newer copy (cheap if unchanged), so an update to the
    // data shows up straight away instead of after GitHub Pages' 10-minute browser cache.
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Traffic data not found (${res.status})`);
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

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

    // the train: one instanced mesh per kind of car, so 30+ cars cost a handful of draw calls
    const route = data.routes?.[0];
    if (route) {
      const trackLen = new Path(route.p).len;
      let consist = makeConsist(settings.train?.cars ?? 30);
      // short network: shorten the train so it has room to run
      while (consist.cars.length > 4 && consist.len > trackLen * 0.4) consist = makeConsist(consist.cars.length - 4);
      this.consist = consist;
      // Where the track leaves the map, carry it on out of view far enough for the whole train
      // plus its braking distance: the train crosses the edge at full speed and waits off-map.
      const ext = consist.len + 350;
      this.route = new Path(extendFlat(route.p, route.e0 ? ext : 0, route.e1 ? ext : 0));
      this.plan = trainPlan(this.route.len, consist.len, settings.train);
      if (this.plan) {
        const byType = new Map();
        for (const c of consist.cars) {
          if (!byType.has(c.type)) byType.set(c.type, { len: c.len, cars: [] });
          byType.get(c.type).cars.push(c);
        }
        this.carMeshes = [];
        this.trainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
        for (const [type, { len, cars }] of byType) {
          const im = new THREE.InstancedMesh(carGeometry(type, len), this.trainMat, cars.length);
          im.frustumCulled = false; // the train moves; its bounds would go stale
          this.group.add(im);
          this.carMeshes.push({ im, cars });
        }
        // Highlight while the camera follows the train: a soft magenta glow on the ground under
        // each car (one instanced quad per car) plus a pulsing magenta tint on the cars themselves.
        const glowGeo = new THREE.PlaneGeometry(1, 1);
        glowGeo.rotateX(-Math.PI / 2);
        this.glow = new THREE.InstancedMesh(glowGeo, new THREE.MeshBasicMaterial({
          color: 0xff1fcf, map: glowTexture(), transparent: true, depthWrite: false,
          blending: THREE.AdditiveBlending, opacity: 0.9,
        }), consist.cars.length);
        this.glow.frustumCulled = false;
        this.glow.visible = false;
        this.glow.renderOrder = 1;
        this.group.add(this.glow);
      }
    }

    // the ferry
    if (data.ferry) {
      // the route is cut at the map edge: carry it on so the ship sails off the map, not stops at it
      this.ferryPath = new Path(extendFlat(data.ferry.p, 0, 1000));
      this.ferryPlan = ferryPlan(settings.ferry);
      this.ferry = new THREE.Mesh(ferryGeometry(), mat);
      this.ferry.matrixAutoUpdate = false;
      this.group.add(this.ferry);
    }
  }

  setVisible(on) { this.group.visible = on; }

  setHighlight(on) {
    this.highlight = on;
    if (this.glow) this.glow.visible = on;
    if (this.trainMat && !on) this.trainMat.emissive.setHex(0x000000);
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
    this.updateTrain(t);
    this.updateFerry(t);
  }

  updateTrain(t) {
    if (!this.plan) return;
    const { b } = this.plan.at(t);
    const p1 = { x: 0, z: 0 };
    const p2 = { x: 0, z: 0 };
    const m = new THREE.Matrix4();
    const gm = new THREE.Matrix4();
    const glowOn = this.highlight && this.glow;
    let gi = 0;
    if (glowOn) {
      // gentle pulse, on the real clock so it looks the same at 1x and 60x
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      this.glow.material.opacity = 0.55 + 0.4 * pulse;
      this.trainMat.emissive.setRGB(0.35 + 0.25 * pulse, 0.03, 0.28 + 0.2 * pulse);
    }
    for (const { im, cars } of this.carMeshes) {
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        // each car hangs between two points on the track, like a bead on a string:
        // it follows curves the way a real car's two trucks do
        this.route.at(b + c.off + 2.6, p1);
        this.route.at(b + c.off + c.len - 2.6, p2);
        const cx = (p1.x + p2.x) / 2;
        const cz = (p1.z + p2.z) / 2;
        if (this.onMap(cx, cz)) {
          m.makeRotationY(Math.atan2(-(p2.z - p1.z), p2.x - p1.x));
          m.setPosition(cx, 0, cz);
          if (glowOn) {
            gm.makeScale(c.len + 16, 1, 22).premultiply(m);
            gm.elements[13] = 0.3;
            this.glow.setMatrixAt(gi, gm);
          }
        } else {
          m.makeScale(0, 0, 0); // past the edge of the map: hidden, car by car
          if (glowOn) this.glow.setMatrixAt(gi, m);
        }
        gi++;
        im.setMatrixAt(i, m);
      }
      im.instanceMatrix.needsUpdate = true;
    }
    if (glowOn) this.glow.instanceMatrix.needsUpdate = true;
  }

  updateFerry(t) {
    if (!this.ferry) return;
    const st = this.ferryPlan.at(t);
    const path = this.ferryPath;
    // tied up in Digby
    if (!st) { this.ferry.visible = false; return; }
    const s = Math.max(70, st.s + 70); // berth: keep the whole hull clear of the land end of the route
    const p = path.at(s);
    // out in the Bay of Fundy, past the edge of the map
    this.ferry.visible = this.onMap(p.x, p.z);
    if (!this.ferry.visible) return;
    const a = path.at(s - 40);
    const c = path.at(s + 40);
    let ang = Math.atan2(-(c.z - a.z), c.x - a.x);
    if (st.dir < 0) ang += Math.PI;
    this.ferry.matrix.makeRotationY(ang).setPosition(p.x, 0, p.z);
    this.ferry.matrixWorldNeedsUpdate = true;
  }

  onMap(x, z) {
    const r = this.rect;
    return !r || (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  }

  /** Where the train is now (for "show me the train"); offMap when it is out past the edge. */
  trainPosition() {
    if (!this.plan) return null;
    const { b } = this.plan.at(localSeconds(this.now()));
    const p = this.route.at(b + this.consist.len / 2);
    const front = this.route.at(b + this.consist.len);
    const back = this.route.at(b);
    p.offMap = !this.onMap(p.x, p.z) && !this.onMap(front.x, front.z) && !this.onMap(back.x, back.z);
    return p;
  }
}
