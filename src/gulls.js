// Herring gulls roosting on the port warehouse roofs by the Harbour Bridge (map.config.json
// "gulls"). Most sit facing into the wind; now and then one lifts off, circles over the harbour
// for a while and comes back to land on its own spot.
//
// Cheap on phones: all gulls are one InstancedMesh (a few dozen triangles each). Wing flapping and
// folding happen in the vertex shader from one small per-gull attribute, so only the gulls in the
// air (a handful) get a new matrix each frame. Far away, nothing is updated or drawn at all.
import * as THREE from 'three';
import { pointInPoly, distToPoly } from './world.js';
import { ground } from './ground.js';

const WHITE = [0.96, 0.96, 0.94];
const GREY = [0.62, 0.66, 0.7]; // herring gull mantle
const BLACK = [0.08, 0.08, 0.09]; // wing tips
const YELLOW = [0.95, 0.78, 0.2]; // bill
const SPEED = 9; // m/s in the air
const MAX_TURN = 0.9; // rad/s when cruising
const SPACING = 2.6; // metres between roosting gulls (room for them drawn bigger than life)
const SHOW_ZOOM = 3000; // zoomed out further than this (metres to the map centre), gulls are hidden and not updated

/**
 * One gull, about 0.6 m long with a 1.4 m wingspan. Local frame: x across (left wing -x),
 * y up, z forward; the feet are at the origin. Attribute `wing` is 1 on wing vertices, which the
 * shader swings up and down (flap) or pulls in along the back (fold).
 */
function gullGeometry() {
  const pos = [];
  const col = [];
  const wing = [];
  const tri = (a, b, c, color, w = 0) => {
    for (const p of [a, b, c]) { pos.push(...p); col.push(...color); wing.push(w === 2 ? 2 : w && Math.abs(p[0]) > 0.06 ? 1 : 0); }
  };
  // body: a stretched diamond
  const nose = [0, 0.2, 0.2];
  const tail = [0, 0.15, -0.34];
  const top = [0, 0.27, -0.02];
  const belly = [0, 0.09, -0.02];
  const L = [-0.08, 0.18, -0.02];
  const R = [0.08, 0.18, -0.02];
  tri(nose, R, top, WHITE); tri(nose, top, L, WHITE);
  tri(nose, belly, R, WHITE); tri(nose, L, belly, WHITE);
  tri(tail, top, R, GREY); tri(tail, L, top, GREY);
  tri(tail, R, belly, WHITE); tri(tail, belly, L, WHITE);
  // head and bill
  const crown = [0, 0.33, 0.2];
  const cheekL = [-0.045, 0.25, 0.17];
  const cheekR = [0.045, 0.25, 0.17];
  const chin = [0, 0.2, 0.28];
  tri(crown, cheekR, chin, WHITE); tri(crown, chin, cheekL, WHITE); tri(crown, cheekL, cheekR, WHITE);
  tri(cheekL, chin, cheekR, WHITE);
  const bill = [0, 0.25, 0.37];
  tri([-0.02, 0.27, 0.25], [0.02, 0.27, 0.25], bill, YELLOW);
  tri([0.02, 0.27, 0.25], [0, 0.23, 0.25], bill, YELLOW);
  tri([0, 0.23, 0.25], [-0.02, 0.27, 0.25], bill, YELLOW);
  // legs (wing = 2: tucked away in flight)
  for (const s of [-1, 1]) tri([s * 0.03, 0.1, 0], [s * 0.04, 0, 0.02], [s * 0.04, 0.1, -0.04], YELLOW, 2);
  // wings: inner part, outer part, black tip; both sides, both faces
  for (const s of [-1, 1]) {
    const root0 = [s * 0.05, 0.2, 0.08];
    const root1 = [s * 0.05, 0.2, -0.14];
    const mid0 = [s * 0.38, 0.2, 0.04];
    const mid1 = [s * 0.38, 0.2, -0.16];
    const tip0 = [s * 0.62, 0.2, -0.06];
    const tip1 = [s * 0.7, 0.2, -0.18];
    const faces = [
      [root0, mid0, mid1, GREY], [root0, mid1, root1, GREY],
      [mid0, tip0, mid1, GREY], [tip0, tip1, mid1, BLACK],
    ];
    for (const [a, b, c, color] of faces) {
      if (s > 0) { tri(a, c, b, color, 1); tri(a, b, c, color, 1); } else { tri(a, b, c, color, 1); tri(a, c, b, color, 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wing', new THREE.Float32BufferAttribute(wing, 1));
  return g;
}

function gullMaterial(scaleUniform) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGullScale = scaleUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wing;\nattribute vec2 aGull;\nuniform float uGullScale;')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
        if (wing > 1.5) transformed.y = mix(0.1, transformed.y, aGull.y); // legs only when standing
        else if (wing > 0.5) {
          // aGull.x: wing angle (up is positive), aGull.y: 0 spread .. 1 folded along the back
          float r = abs(transformed.x) * (1.0 - 0.86 * aGull.y);
          transformed.x = sign(transformed.x) * r * cos(aGull.x);
          transformed.y += r * sin(aGull.x) + 0.04 * aGull.y;
          transformed.z -= 0.12 * aGull.y * abs(position.x);
        }
        transformed *= uGullScale;`);
  };
  return m;
}

/** A random number generator with a fixed seed, so the flock looks the same on every visit. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const toXZ = ([lat, lon], o) => [(lon - o.lon) * o.mLon, -(lat - o.lat) * o.mLat];

export class Gulls {
  constructor(scene) {
    this.scene = scene;
    this.gulls = [];
    this.mesh = null;
    this.scale = { value: 1 };
    this.time = 0;
  }

  /** Place the flock on the roofs. `config` is map.config.json's "gulls"; needs world.build done. */
  build(config, world, origin) {
    if (!config?.roofs?.length || !origin) return;
    const random = rng(20261208);
    const roofs = config.roofs
      .map((ll) => { const [x, z] = toXZ(ll, origin); return world.buildingUnder(x, z); })
      .filter(Boolean);
    if (!roofs.length) return;
    this.circles = (config.circles || []).map((c) => ({ ...c, xz: toXZ(c.centre, origin) }));
    this.roamShare = config.scatter?.roamShare;
    if (!this.circles.length) this.circles = [{ xz: [roofs[0].ring[0][0], roofs[0].ring[0][1]], radius: 80 }];
    // gulls share out by roof area; on each roof about half line the edges, half sit anywhere
    const areas = roofs.map((r) => Math.abs(polyArea(r.pts)));
    const total = areas.reduce((a, b) => a + b, 0);
    const wind = random() * Math.PI * 2; // they all face roughly into the wind
    let cx = 0; let cz = 0;
    for (let i = 0; i < roofs.length; i++) {
      const roof = roofs[i];
      const want = Math.round(((config.count || 120) * areas[i]) / total);
      const box = bounds(roof.pts);
      const spots = [];
      for (let tries = 0; spots.length < want && tries < want * 60; tries++) {
        let x; let z;
        if (random() < 0.5) {
          // along the edge, just in from the parapet
          const n = roof.pts.length / 2;
          const k = Math.floor(random() * n);
          const j = (k + 1) % n;
          const t = random();
          const ax = roof.pts[k * 2]; const az = roof.pts[k * 2 + 1];
          const bx = roof.pts[j * 2]; const bz = roof.pts[j * 2 + 1];
          const len = Math.hypot(bx - ax, bz - az) || 1;
          // inward normal: try one side, flip if it lands outside
          let nx = -(bz - az) / len; let nz = (bx - ax) / len;
          x = ax + (bx - ax) * t + nx * 0.7; z = az + (bz - az) * t + nz * 0.7;
          if (!pointInPoly(x, z, roof.pts)) { nx = -nx; nz = -nz; x += nx * 1.4; z += nz * 1.4; }
        } else {
          x = box.minX + random() * (box.maxX - box.minX);
          z = box.minZ + random() * (box.maxZ - box.minZ);
        }
        if (!pointInPoly(x, z, roof.pts) || distToPoly(x, z, roof.pts) < 0.5) continue;
        if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < SPACING)) continue;
        spots.push([x, z]);
      }
      for (const [x, z] of spots) {
        this.addGull(x, roof.top, z, wind + (random() - 0.5) * 0.9, 15 + random() * 240, random);
        cx += x; cz += z;
      }
    }
    this.centre = new THREE.Vector3(cx / this.gulls.length, roofs[0].top, cz / this.gulls.length);
    this.random = random;
    this.world = world;
    if (config.scatter) this.scatter(config.scatter, world, roofs, wind, random);
    if (config.gary) this.commuter = this.pickCommuter(config.gary, origin);
    if (config.teeth) this.finder = this.addFinder(config.teeth, origin);

    const geo = gullGeometry();
    this.wingAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.gulls.length * 2), 2);
    this.wingAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGull', this.wingAttr);
    this.mesh = new THREE.InstancedMesh(geo, gullMaterial(this.scale), this.gulls.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // flying gulls leave the bounding box of the roofs
    this.scene.add(this.mesh);
    this.gulls.forEach((g, i) => this.place(g, i));
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.commuter) this.dressCommuter(this.commuter);
    if (this.finder) this.dressFinder(this.finder);
    this.wingAttr.needsUpdate = true;
  }

  addGull(x, y, z, heading, timer, random, extra = {}) {
    const g = {
      home: new THREE.Vector3(x, y, z),
      homeHeading: heading,
      pos: new THREE.Vector3(x, y, z),
      heading, pitch: 0, roll: 0,
      state: 'roost',
      timer, // stagger: the first flights start within a few minutes, never all at once
      random: random() * 1000,
      flap: 0, fold: 1,
      ...extra,
    };
    this.gulls.push(g);
    return g;
  }

  /**
   * A natural smattering round the rest of the city (Justin, Dec 8): ones and twos (now and then
   * a small group) on flat roofs, mostly near the water, where gulls are. Each loafs over its own
   * neighbourhood when it flies, not over the harbour.
   */
  scatter(cfg, world, skip, wind, random) {
    const nearWater = waterCells(world.data?.water || [], cfg.nearWater || 300);
    const skipTops = new Set(skip.map((r) => r.pts));
    const seen = new Set();
    const near = []; const inland = [];
    for (const list of world.bldGrid.values()) {
      for (const b of list) {
        if (seen.has(b)) continue;
        seen.add(b);
        if (skipTops.has(b.pts) || b.lift > 2.5) continue;
        // flat roofs only (a pitched roof's eave is well below its top)
        if (b.eave != null && b.top - b.eave > 0.3) continue;
        const w = b.maxX - b.minX; const d = b.maxZ - b.minZ;
        if (w < 8 || d < 8) continue;
        const cx = (b.minX + b.maxX) / 2; const cz = (b.minZ + b.maxZ) / 2;
        (nearWater.has(cellKey(cx, cz)) ? near : inland).push(b);
      }
    }
    // a fixed share near the water; the rest anywhere
    const picks = [];
    const take = (pool, n) => {
      for (let k = 0; k < n && pool.length; k++) picks.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    };
    // extra gulls in named areas first (Justin, Dec 8: more on the Uptown side), mostly at the water
    for (const area of cfg.areas || []) {
      const [ax, az] = toXZ(area.centre, world.data.origin);
      const inArea = (b) => Math.hypot((b.minX + b.maxX) / 2 - ax, (b.minZ + b.maxZ) / 2 - az) < area.radius;
      const n0 = near.filter(inArea); const i0 = inland.filter(inArea);
      const before = picks.length;
      take(n0, Math.round((area.buildings || 30) * (area.waterShare ?? cfg.waterShare ?? 0.75)));
      take(i0, (area.buildings || 30) - (picks.length - before));
      const got = new Set(picks.slice(before));
      for (const pool of [near, inland]) for (let k = pool.length - 1; k >= 0; k--) if (got.has(pool[k])) pool.splice(k, 1);
    }
    const want = picks.length + (cfg.buildings || 120);
    take(near, Math.round((cfg.buildings || 120) * (cfg.waterShare ?? 0.75)));
    take(inland, want - picks.length);
    for (const b of picks) {
      const r = random();
      const n = r < 0.55 ? 1 : r < 0.85 ? 2 : r < 0.96 ? 3 : 5;
      const spots = [];
      const box = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
      for (let tries = 0; spots.length < n && tries < 80; tries++) {
        // most sit at the roof's edge; groups stay close together
        const ref = spots[0];
        const x = ref ? ref[0] + (random() - 0.5) * 8 : box.minX + random() * (box.maxX - box.minX);
        const z = ref ? ref[1] + (random() - 0.5) * 8 : box.minZ + random() * (box.maxZ - box.minZ);
        if (!pointInPoly(x, z, b.pts)) continue;
        const edge = distToPoly(x, z, b.pts);
        if (edge < 0.5 || (!ref && edge > 3 && random() < 0.7)) continue;
        if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < SPACING)) continue;
        spots.push([x, z]);
      }
      if (!spots.length) continue;
      // its own loafing circle, nearby and above the rooftops
      const a = random() * Math.PI * 2;
      const own = { xz: [spots[0][0] + Math.cos(a) * 40, spots[0][1] + Math.sin(a) * 40], radius: 35 + random() * 40 };
      // above its own roof and any taller building it circles over
      const alt = Math.max(b.top + 18, this.tallestNear(world, own.xz[0], own.xz[1], own.radius + 30) + 12, 30) + random() * 12;
      for (const [x, z] of spots) {
        this.addGull(x, b.top, z, wind + (random() - 0.5) * 1.4, 30 + random() * 600, random, { own, ownAlt: alt, lazy: true });
      }
    }
  }

  /** The highest roof within r metres of (x, z). */
  tallestNear(world, x, z, r) {
    const gs = world.gridSize;
    let top = 0;
    for (let i = Math.floor((x - r) / gs); i <= Math.floor((x + r) / gs); i++) {
      for (let j = Math.floor((z - r) / gs); j <= Math.floor((z + r) / gs); j++) {
        for (const b of world.bldGrid.get(`${i},${j}`) || []) if (b.top > top && b.maxX > x - r && b.minX < x + r && b.maxZ > z - r && b.minZ < z + r) top = b.top;
      }
    }
    return top;
  }

  place(g, i) {
    _e.set(g.pitch, g.heading, g.roll, 'YXZ');
    _q.setFromEuler(_e);
    _v.setScalar(g.size || 1);
    _m.compose(g.pos, _q, _v);
    this.mesh.setMatrixAt(i, _m);
    this.wingAttr.setXY(i, g.flap, g.fold);
  }

  /**
   * Gary (Justin, Dec 8): one gull on the warehouse roofs wears a necktie and now and then
   * says "I forgot my briefcase!". It is the flock gull nearest config.near ([lat, lon]) and faces
   * config.face ([lat, lon]) when perched. He flies off to look for his briefcase more often than
   * the others (Justin: "Gary should fly"), circling the harbour and coming back to his spot.
   */
  pickCommuter(cfg, origin) {
    const [nx, nz] = toXZ(cfg.near, origin);
    let best = null;
    for (const g of this.gulls) {
      if (g.own) continue;
      const d = Math.hypot(g.home.x - nx, g.home.z - nz);
      if (!best || d < best.d) best = { g, d };
    }
    if (!best) return null;
    const g = best.g;
    g.gary = true;
    g.timer = 8 + this.random() * 10; // first search soon after the map opens
    g.size = cfg.size || 1.6; // a big lad, so his tie shows
    if (cfg.face) { const [fx, fz] = toXZ(cfg.face, origin); g.homeHeading = g.heading = Math.atan2(fx - g.home.x, fz - g.home.z); }
    g.text = cfg.says || 'I forgot my briefcase!';
    // he can be found with 🔍 and followed like a ship or a bus
    const name = cfg.name || 'Gary';
    this.gary = {
      name,
      isGull: true,
      visible: true,
      position: () => ({ x: g.pos.x, z: g.pos.z }),
      heading: () => g.heading,
      height: () => g.pos.y + 0.3 * this.scale.value * g.size,
      setHighlight() {},
      status: () => 'Looking for his briefcase',
      details: () => [['Where', g.state === 'roost' ? cfg.where || 'On a port warehouse roof by the Harbour Bridge' : 'Flying over the harbour'], ['Wearing', 'A red tie'], ['Briefcase', 'Last seen under the Reversing Falls']],
    };
    g.every = cfg.every || 12;
    g.showFor = cfg.showFor || 4.5;
    return g;
  }

  /** A little red necktie on the commuter's chest, and the speech bubble (a plain page element). */
  dressCommuter(g) {
    const RED = [0.78, 0.08, 0.1];
    const DARK = [0.5, 0.04, 0.06];
    const pos = []; const col = [];
    const tri = (a, b, c, color) => { for (const p of [a, b, c]) { pos.push(...p); col.push(...color); } };
    // knot just under the bill, blade down the chest (a touch bigger than life, so it shows)
    const k0 = [-0.035, 0.235, 0.235]; const k1 = [0.035, 0.235, 0.235]; const k2 = [0, 0.195, 0.24];
    const b0 = [-0.04, 0.2, 0.235]; const b1 = [0.04, 0.2, 0.235];
    const tipL = [-0.05, 0.075, 0.205]; const tipR = [0.05, 0.075, 0.205]; const tip = [0, 0.04, 0.2];
    tri(k0, k2, k1, DARK);
    tri(b0, tipL, b1, RED); tri(b1, tipL, tipR, RED); tri(tipL, tip, tipR, RED);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.tie = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.tie.matrixAutoUpdate = false;
    this.tie.frustumCulled = false;
    this.scene.add(this.tie);
    const el = document.createElement('div');
    el.className = 'gull-bubble';
    el.textContent = g.text;
    el.hidden = true;
    document.body.appendChild(el);
    this.bubble = el;
  }

  /** Keep the tie on the commuter and show its bubble now and then, over its head on screen. */
  updateCommuter(camera, zoom) {
    const g = this.commuter;
    if (!g || !this.tie) return;
    const s = this.scale.value * g.size;
    _e.set(g.pitch, g.heading, g.roll, 'YXZ');
    _q.setFromEuler(_e);
    _v.set(s, s, s);
    this.tie.matrix.compose(g.pos, _q, _v);
    this.tie.matrixWorldNeedsUpdate = true;
    this.tie.visible = this.mesh.visible;
    let show = this.mesh.visible && zoom < 900 && (this.time % g.every) < g.showFor;
    if (show) {
      _p.set(g.pos.x, g.pos.y + 0.42 * s, g.pos.z).project(camera);
      show = _p.z < 1 && Math.abs(_p.x) < 0.95 && Math.abs(_p.y) < 0.95;
      if (show) {
        this.bubble.style.left = `${((_p.x + 1) / 2) * window.innerWidth}px`;
        this.bubble.style.top = `${((1 - _p.y) / 2) * window.innerHeight}px`;
      }
    }
    if (this.bubble.hidden === show) this.bubble.hidden = !show;
  }

  /**
   * The gull with the false teeth (Justin, Dec 20: "We need a seagull with a set of false teeth it
   * found in King's Square"). It stays down on the ground in King's Square (no flying: it is not
   * letting go of them), strolls about near its spot by the bandstand, and clacks the teeth now and
   * then. It can be found with 🔍 and followed like Gary.
   */
  addFinder(cfg, origin) {
    const [x, z] = toXZ(cfg.at, origin);
    const g = this.addGull(x, ground.heightAt(x, z), z, 0, 4, this.random, { walker: true, size: cfg.size || 2 });
    if (cfg.face) { const [fx, fz] = toXZ(cfg.face, origin); g.homeHeading = g.heading = Math.atan2(fx - x, fz - z); }
    g.roam = cfg.roam || 5;
    if (cfg.avoid) { const [ax, az] = toXZ(cfg.avoid.at, origin); g.avoid = { x: ax, z: az, r: cfg.avoid.radius || 7 }; }
    g.text = cfg.says || 'Finderth keeperth!';
    g.every = cfg.every || 11;
    g.showFor = cfg.showFor || 4;
    g.bite = 0;
    const name = cfg.name || 'Chompers';
    this.teethItem = {
      name,
      isGull: true,
      visible: true,
      position: () => ({ x: g.pos.x, z: g.pos.z }),
      heading: () => g.heading,
      height: () => g.pos.y + 0.3 * this.scale.value * g.size,
      setHighlight() {},
      status: () => (g.walkTo ? 'Strutting about with his teeth' : 'Showing off his teeth'),
      details: () => [['Where', cfg.where || "King's Square, by the bandstand"], ['Holding', 'A set of false teeth'], ['Found them', "In King's Square"], ['Giving them back', 'No']],
    };
    return g;
  }

  /** Pink gums and white teeth in the finder's bill (top and bottom plates, the bottom one clacks). */
  dressFinder(g) {
    const GUM = [0.86, 0.42, 0.48]; const GUM_DARK = [0.7, 0.3, 0.36];
    const TOOTH = [0.98, 0.97, 0.9];
    // a horseshoe plate held crosswise across the bill tip; drawn a bit bigger than life so it shows
    const plate = (up) => {
      const pos = []; const col = [];
      const tri = (a, b, c, color) => { for (const p of [a, b, c]) { pos.push(...p); col.push(...color); } };
      const N = 7; const W = 0.06; const D = 0.05; const gum = 0.014; const tooth = 0.024;
      const s = up ? 1 : -1;
      const arc = (i, r) => { const a = Math.PI * (i / N); return [Math.cos(a) * W * r, 0, Math.sin(a) * D * r]; };
      for (let i = 0; i < N; i++) {
        const o0 = arc(i, 1); const o1 = arc(i + 1, 1); const i0 = arc(i, 0.6); const i1 = arc(i + 1, 0.6);
        const y = (p, h) => [p[0], p[1] + h * s, p[2]];
        // gum: top of the plate and its outer lip
        tri(y(o0, gum), y(o1, gum), y(i1, gum), GUM); tri(y(o0, gum), y(i1, gum), y(i0, gum), GUM);
        tri(o0, o1, y(o1, gum), GUM_DARK); tri(o0, y(o1, gum), y(o0, gum), GUM_DARK);
        // a tooth on each step of the arc, pointing at the other plate
        const m = arc(i + 0.5, 0.82); const a0 = arc(i + 0.08, 0.95); const a1 = arc(i + 0.92, 0.95);
        const b0 = arc(i + 0.08, 0.7); const b1 = arc(i + 0.92, 0.7);
        const tip = [m[0], -tooth * s, m[2]];
        tri(a0, a1, tip, TOOTH); tri(a1, b1, tip, TOOTH); tri(b1, b0, tip, TOOTH); tri(b0, a0, tip, TOOTH);
        tri(a0, a1, [m[0], -tooth * 0.4 * s, m[2] + 0.002], TOOTH);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      return geo;
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    this.teeth = new THREE.Group();
    this.teeth.matrixAutoUpdate = false;
    // the plates' open side faces the gull, their front curve sticks out past the bill tip
    this.upperPlate = new THREE.Mesh(plate(true), mat);
    this.lowerPlate = new THREE.Mesh(plate(false), mat);
    for (const m of [this.upperPlate, this.lowerPlate]) { m.position.set(0, 0.25, 0.335); m.frustumCulled = false; this.teeth.add(m); }
    this.upperPlate.position.y += 0.016;
    this.lowerPlate.position.y -= 0.016;
    this.scene.add(this.teeth);
    this.finderBubble = this.makeBubble(g.text);
  }

  makeBubble(text) {
    const el = document.createElement('div');
    el.className = 'gull-bubble';
    el.textContent = text;
    el.hidden = true;
    document.body.appendChild(el);
    return el;
  }

  /** Show a gull's bubble over its head on screen for g.showFor seconds every g.every seconds. */
  placeBubble(el, g, camera, zoom, s, offset = 0) {
    let show = this.mesh.visible && zoom < 900 && ((this.time + offset) % g.every) < g.showFor;
    if (show) {
      _p.set(g.pos.x, g.pos.y + 0.42 * s, g.pos.z).project(camera);
      show = _p.z < 1 && Math.abs(_p.x) < 0.95 && Math.abs(_p.y) < 0.95;
      if (show) {
        el.style.left = `${((_p.x + 1) / 2) * window.innerWidth}px`;
        el.style.top = `${((1 - _p.y) / 2) * window.innerHeight}px`;
      }
    }
    if (el.hidden === show) el.hidden = !show;
  }

  /** The finder strolls a few metres at a time round its spot, pausing to clack its teeth. */
  walk(g, dt) {
    const p = g.pos;
    if (g.walkTo) {
      const dx = g.walkTo.x - p.x; const dz = g.walkTo.z - p.z;
      const d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      g.heading += THREE.MathUtils.clamp(angleDiff(want, g.heading), -4 * dt, 4 * dt);
      if (Math.abs(angleDiff(want, g.heading)) < 0.4) {
        const step = Math.min(d, 0.7 * dt);
        p.x += Math.sin(g.heading) * step; p.z += Math.cos(g.heading) * step;
      }
      // a waddle: rock side to side and bob the head with each step
      const t = this.time * 7;
      g.roll = Math.sin(t) * 0.07;
      g.pitch = Math.abs(Math.sin(t)) * 0.05;
      if (d < 0.05) { g.walkTo = null; g.timer = 3 + this.random() * 6; g.roll = 0; g.pitch = 0; }
    } else {
      g.timer -= dt;
      g.roll *= 0.8; g.pitch *= 0.8;
      if (g.timer <= 0) {
        // somewhere new nearby, not up on the bandstand
        for (let k = 0; k < 10; k++) {
          const a = this.random() * Math.PI * 2; const r = Math.sqrt(this.random()) * g.roam;
          const x = g.home.x + Math.cos(a) * r; const z = g.home.z + Math.sin(a) * r;
          if (g.avoid && Math.hypot(x - g.avoid.x, z - g.avoid.z) < g.avoid.r) continue;
          g.walkTo = { x, z };
          break;
        }
        if (!g.walkTo) g.timer = 2;
      }
    }
    p.y = ground.heightAt(p.x, p.z);
    g.fold = 1; g.flap = 0;
    // clack clack: a quick chatter of the bottom plate every few seconds while standing
    const c = (this.time + g.random) % 5;
    g.bite = !g.walkTo && c < 1.2 ? Math.max(0, Math.sin(c * Math.PI * 5)) : 0;
  }

  updateFinder(camera, zoom) {
    const g = this.finder;
    if (!g || !this.teeth) return;
    const s = this.scale.value * g.size;
    _e.set(g.pitch, g.heading, g.roll, 'YXZ');
    _q.setFromEuler(_e);
    _v.set(s, s, s);
    this.teeth.matrix.compose(g.pos, _q, _v);
    this.teeth.matrixWorldNeedsUpdate = true;
    this.teeth.visible = this.mesh.visible;
    this.lowerPlate.rotation.x = g.bite * 0.6;
    this.placeBubble(this.finderBubble, g, camera, zoom, s, 5);
  }

  /**
   * Move the flock on. dt in seconds; camera to hide the flock when far away; zoom = the map
   * camera's distance to the point it looks at (gulls are drawn bigger when zoomed out).
   */
  update(dt, camera, zoom = 40) {
    if (!this.mesh) return;
    this.mesh.visible = zoom < SHOW_ZOOM;
    if (!this.mesh.visible) {
      if (this.tie) { this.tie.visible = false; this.bubble.hidden = true; }
      if (this.teeth) { this.teeth.visible = false; this.finderBubble.hidden = true; }
      return;
    }
    // The map never lets the camera nearer than 40 m, where a real-size gull is a few pixels: draw
    // them twice life size up close, growing as you zoom out so the flock still reads as gulls.
    this.scale.value = THREE.MathUtils.clamp(zoom / 40, 2, 6);
    this.time += dt;
    let moved = false;
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      if (g.walker) { this.walk(g, dt); this.place(g, i); moved = true; continue; }
      g.timer -= dt;
      if (g.state === 'roost') {
        if (g.timer > 0) {
          // now and then shuffle round a little
          if (Math.sin(this.time * 0.3 + g.random) > 0.999) { g.heading = g.homeHeading + (this.random() - 0.5) * 0.8; this.place(g, i); moved = true; }
          continue;
        }
        // only a few in the air at once (Gary goes whenever he likes)
        if (!g.gary && this.gulls.reduce((n, o) => n + (o.state !== 'roost' && !o.walker), 0) >= Math.max(3, this.gulls.length * 0.12)) { g.timer = 10 + this.random() * 30; continue; }
        this.takeOff(g);
      }
      this.fly(g, dt);
      this.place(g, i);
      moved = true;
    }
    if (moved) { this.mesh.instanceMatrix.needsUpdate = true; this.wingAttr.needsUpdate = true; }
    this.updateCommuter(camera, zoom);
    this.updateFinder(camera, zoom);
  }

  takeOff(g) {
    g.state = 'takeoff';
    g.timer = 1.6;
    g.speed = SPEED * (0.9 + this.random() * 0.25);
    // Justin (Dec 8): gulls roam the harbour, Uptown and the North End, not just their own roof.
    // Flock gulls visit one to three of the circles before heading home; the scattered ones mostly
    // loaf over their own block, but now and then join the others.
    const roam = !g.own || this.random() < (this.roamShare ?? 0.3);
    g.tour = roam ? Math.floor(this.random() * 3) : 0;
    this.nextCircle(g, roam ? null : g.own);
  }

  /** Off to circle c (or a random one of the shared circles, not the one it is at now). */
  nextCircle(g, c) {
    if (!c) {
      const others = this.circles.length > 1 ? this.circles.filter((o) => o !== g.circle) : this.circles;
      c = others[Math.floor(this.random() * others.length)];
    }
    g.circle = c;
    g.radius = c.radius * (0.7 + this.random() * 0.6);
    g.dir = this.random() < 0.5 ? 1 : -1;
    const [lo, hi] = c.alt || [28, 50]; // the default: above the warehouse roofs and the bridge deck
    g.alt = c === g.own ? g.ownAlt : lo + this.random() * (hi - lo);
    g.laps = (c === g.own ? 15 : 20) + this.random() * (c === g.own ? 30 : 40); // seconds circling
  }

  fly(g, dt) {
    const p = g.pos;
    const t = this.time + g.random;
    if (g.state === 'land') {
      // a smooth glide down onto its own spot (a curve from where it was, ahead of it, to home)
      g.u = Math.min(1, g.u + dt / g.dur);
      const u = g.u; const v = 1 - u;
      const s = u * u * (3 - 2 * u);
      const ax = v * v * g.from.x + 2 * v * s * g.ctrl.x + s * s * g.home.x;
      const az = v * v * g.from.z + 2 * v * s * g.ctrl.z + s * s * g.home.z;
      const y = g.from.y + (g.home.y - g.from.y) * (1 - (1 - u) * (1 - u));
      const dx = ax - p.x; const dz = az - p.z;
      if (Math.hypot(dx, dz) > 1e-4 && u < 0.92) g.heading = Math.atan2(dx, dz);
      else g.heading += angleDiff(g.homeHeading, g.heading) * Math.min(1, dt * 4);
      p.set(ax, y, az);
      g.pitch = 0; g.roll *= 0.9;
      g.flap = u > 0.75 ? 0.8 + Math.sin(t * 14) * 0.5 : 0.25; // wings up, back-flapping to stop
      g.fold = Math.max(0, (u - 0.85) / 0.15); // wings fold away as it touches down
      if (u >= 1) {
        p.copy(g.home); g.heading = g.homeHeading; g.state = 'roost'; g.fold = 1; g.flap = 0; g.roll = 0;
        g.timer = g.gary ? 25 + this.random() * 35 : g.lazy ? 200 + this.random() * 900 : 60 + this.random() * 300;
      }
      return;
    }
    // steering: which way does it want to go?
    let want = g.heading;
    let climb = 0;
    if (g.state === 'takeoff') {
      climb = 3;
      if (g.timer <= 0) g.state = 'out';
    } else {
      const [cx, cz] = g.circle.xz;
      const dx = p.x - cx; const dz = p.z - cz;
      const d = Math.hypot(dx, dz) || 1;
      if (g.state === 'out' || g.state === 'circle') {
        if (g.state === 'out' && d < g.radius * 1.3) g.state = 'circle';
        if (g.state === 'circle') {
          g.laps -= dt;
          // tangent to the circle, pulled in or out toward its radius
          const tx = (-dz / d) * g.dir; const tz = (dx / d) * g.dir;
          const k = THREE.MathUtils.clamp((d - g.radius) / g.radius, -1, 1) * 1.2;
          want = Math.atan2(tx - (dx / d) * k, tz - (dz / d) * k);
          if (g.laps <= 0) {
            if (g.tour > 0) { g.tour--; this.nextCircle(g, null); g.state = 'out'; } else g.state = 'home';
          }
        } else want = Math.atan2(-dx, -dz);
      }
      if (g.state === 'home') {
        const hx = g.home.x - p.x; const hz = g.home.z - p.z;
        const hd = Math.hypot(hx, hz);
        want = Math.atan2(hx, hz);
        // come down to just above the roofs once near home (not while still over Uptown's towers)
        if (hd < 400) g.alt = Math.min(g.alt, g.home.y + 20);
        if (hd < 45 && p.y - g.home.y < 32 && Math.abs(angleDiff(want, g.heading)) < 0.5) {
          g.state = 'land';
          g.u = 0;
          g.dur = hd / 6 + 1;
          g.from = p.clone();
          g.ctrl = new THREE.Vector3(p.x + Math.sin(g.heading) * hd * 0.45, 0, p.z + Math.cos(g.heading) * hd * 0.45);
          return;
        }
      }
      // keep clear of the roofs it is crossing: look a little ahead every half second or so
      g.check = (g.check || 0) - dt;
      if (g.check <= 0 && this.world) {
        g.check = 0.4;
        const ax = p.x + Math.sin(g.heading) * 45; const az = p.z + Math.cos(g.heading) * 45;
        g.floor = Math.max(this.tallestNear(this.world, p.x, p.z, 20), this.tallestNear(this.world, ax, az, 30)) + 8;
      }
      const target = g.state === 'home' && Math.hypot(g.home.x - p.x, g.home.z - p.z) < 45 ? g.alt : Math.max(g.alt, g.floor || 0);
      climb = THREE.MathUtils.clamp((target - p.y) * 0.5, -2, p.y < (g.floor || 0) ? 7 : 2.5);
      // a lazy rise and fall on the breeze
      climb += Math.sin(t * 0.7) * 0.6;
    }
    const turn = THREE.MathUtils.clamp(angleDiff(want, g.heading), -MAX_TURN * dt, MAX_TURN * dt);
    g.heading += turn;
    g.roll += (-(turn / dt) * 0.55 - g.roll) * Math.min(1, dt * 3);
    p.x += Math.sin(g.heading) * g.speed * dt;
    p.z += Math.cos(g.heading) * g.speed * dt;
    p.y += climb * dt;
    g.pitch = -Math.atan2(climb, g.speed);
    g.fold = Math.max(0, g.fold - dt * 4);
    // flap hard taking off and climbing; otherwise mostly glide, with a few beats now and then
    const beating = g.state === 'takeoff' || climb > 1.2 || Math.sin(t * 0.9) > 0.55;
    g.flap = beating ? Math.sin(t * 11) * 0.6 + 0.05 : 0.08 + Math.sin(t * 2) * 0.03;
  }
}

const CELL = 50;
// a grid cell as one number (cells within ±32k of the map's middle, 1,600 km): numbers make a Set
// several times faster than "x,z" strings, and the shoreline marks ~100k cells
const cellNum = (gx, gz) => (gx + 32768) * 65536 + (gz + 32768);
const cellKey = (x, z) => cellNum(Math.floor(x / CELL), Math.floor(z / CELL));

/** Grid cells (CELL metres) within `dist` of any shoreline of the map's water polygons. */
function waterCells(water, dist) {
  const cells = new Set();
  const r = Math.ceil(dist / CELL);
  // the disc of cells round a shoreline cell, as offsets
  const disc = [];
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (i * i + j * j <= r * r) disc.push(i * 65536 + j);
  const done = new Set();
  for (const w of water) {
    const p = w.p;
    const n = p.length / 2;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const ax = p[k * 2] / 10; const az = -p[k * 2 + 1] / 10;
      const bx = p[j * 2] / 10; const bz = -p[j * 2 + 1] / 10;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / CELL));
      for (let s = 0; s < steps; s++) {
        const key = cellKey(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps);
        if (done.has(key)) continue;
        done.add(key);
        for (let d = 0; d < disc.length; d++) cells.add(key + disc[d]);
      }
    }
  }
  return cells;
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function polyArea(pts) {
  let a = 0;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1];
  return a / 2;
}

function bounds(pts) {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < pts.length; i += 2) {
    b.minX = Math.min(b.minX, pts[i]); b.maxX = Math.max(b.maxX, pts[i]);
    b.minZ = Math.min(b.minZ, pts[i + 1]); b.maxZ = Math.max(b.maxZ, pts[i + 1]);
  }
  return b;
}
