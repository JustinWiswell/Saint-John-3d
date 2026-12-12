// The Ugwug (Justin, Dec 12: "We gotta get the ug wug under reversing falls").
//
// A Saint John tall tale: a friendly creature, half salmon and half seal, about 30 m long, with big
// red eyes, that lives in caves under the Reversing Falls and comes out in the basin below the
// whirlpools on the ebb tide (CBC, "How a sea monster myth was born in west Saint John", 2020: the
// earliest written version is a 1950s essay crediting the Reversing Falls trading post; a mural
// of it hung there in 1951). Nobody agrees on what it looks like beyond that, so this one is our
// own: a seal's head, whiskers and front flippers, a salmon's speckled back, fins and forked tail.
//
// It follows the real tide on the map's clock (src/tides.js): while the tide falls (the ebb, when
// the river pours out over the falls) it swims lazy laps of the lower basin and now and then
// leaps; while the tide rises it dozes at its cave mouth under the bridges, only its head and red
// eyes above the water. One small mesh (~3k triangles), the tail sways in the vertex shader.
//
// Its spots come from map.config.json "ugwug": cave = [lat, lon] it rests at, basin = [lat, lon]
// the middle of its laps, laps = [across, along] half-sizes of the lap (m), lapAngle = which way
// the lap's long side points (degrees from north).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const LENGTH = 30; // metres nose to tail, as the legend says
const SEAL = new THREE.Color(0x6b655c);
const SEAL_BELLY = new THREE.Color(0xb9ad98);
const SALMON_BACK = new THREE.Color(0x3f5f66);
const SALMON_SIDE = new THREE.Color(0xc9d2d4);
const SALMON_PINK = new THREE.Color(0xd98a86);
const FIN = new THREE.Color(0x40525a);
const SPOT = new THREE.Color(0x1d2427);

/** Body half-widths (x), half-heights (y) and centre lift along the body (z = metres from the middle, + is the nose). */
const PROFILE = [
  // z, rx, ry, lift
  [-13.2, 0.7, 1.3, 0.2],
  [-11, 1.2, 2.0, 0.1],
  [-7, 2.1, 3.0, 0],
  [-2, 2.9, 3.4, 0],
  [3, 3.2, 3.2, 0],
  [7.5, 2.7, 2.6, 0.3],
  [9.5, 2.3, 2.3, 0.7],
  [11.5, 2.6, 2.5, 1.1],
  [13.4, 2.1, 1.9, 1.0],
  [14.6, 1.25, 1.1, 0.7],
  [15.2, 0.2, 0.2, 0.55],
];

function profileAt(z) {
  for (let i = 1; i < PROFILE.length; i++) {
    const [z1] = PROFILE[i];
    if (z <= z1) {
      const a = PROFILE[i - 1]; const b = PROFILE[i];
      const u = (z - a[0]) / (b[0] - a[0]);
      const s = u * u * (3 - 2 * u);
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  return [0.2, 0.2, 0.55];
}

// a tiny repeatable hash for the salmon's spots and the seal's mottling
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

function bodyGeometry() {
  const RINGS = 44; const SEG = 22;
  const pos = []; const col = []; const idx = [];
  const z0 = PROFILE[0][0]; const z1 = PROFILE[PROFILE.length - 1][0];
  const c = new THREE.Color();
  for (let i = 0; i <= RINGS; i++) {
    const z = z0 + ((z1 - z0) * i) / RINGS;
    const [rx, ry, lift] = profileAt(z);
    const seal = THREE.MathUtils.smoothstep(z, 1, 6); // 0 = salmon, 1 = seal
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const sx = Math.sin(a); const cy = Math.cos(a); // a = 0 is the top of the back
      pos.push(sx * rx, lift + cy * ry, z);
      const up = (cy + 1) / 2; // 1 on the back, 0 on the belly
      // salmon: blue-green back, silver sides with a pink band, black spots on the back
      const salmon = c.copy(SALMON_SIDE).lerp(SALMON_BACK, THREE.MathUtils.smoothstep(up, 0.62, 0.85));
      const band = Math.exp(-(((up - 0.5) / 0.08) ** 2)) * 0.8;
      salmon.lerp(SALMON_PINK, band);
      if (up > 0.55 && hash(Math.round(z * 1.3), Math.round(a * 4)) > 0.82) salmon.lerp(SPOT, 0.85);
      const sr = salmon.r; const sg = salmon.g; const sb = salmon.b;
      // seal: mottled grey-brown, pale belly
      const sealC = c.copy(SEAL_BELLY).lerp(SEAL, THREE.MathUtils.smoothstep(up, 0.2, 0.5));
      if (up > 0.4 && hash(Math.round(z * 2), Math.round(a * 6)) > 0.86) sealC.multiplyScalar(0.8);
      col.push(sr + (sealC.r - sr) * seal, sg + (sealC.g - sg) * seal, sb + (sealC.b - sb) * seal);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j; const b = a + SEG + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Flat fins as triangles (both sides drawn), coloured. */
function finGeometry(tris, color) {
  const pos = []; const col = [];
  for (const t of tris) for (const p of t) { pos.push(...p); col.push(color.r, color.g, color.b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function sphere(r, x, y, z, color, sx = 1, sy = 1, sz = 1) {
  const g = new THREE.SphereGeometry(r, 12, 8);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g.toNonIndexed();
}

function flipper(side) {
  // a seal's front flipper: a flattened paddle off the chest, swept back and down
  const g = new THREE.SphereGeometry(1, 10, 6);
  g.scale(0.35, 1, 2.6);
  g.rotateX(0.5);
  g.rotateZ(side * 1.0);
  g.translate(side * 3.2, -1.6, 4.2);
  g.rotateY(side * -0.35);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([SEAL.r * 0.85, SEAL.g * 0.85, SEAL.b * 0.85], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g.toNonIndexed();
}

/**
 * Gary's briefcase (Justin, Dec 12: "a funnier bit for him"): Gary the seagull keeps saying he
 * forgot his briefcase. The Ugwug found it, and carries it about balanced on its head (its
 * mouth is at the waterline, so anything held there would be under water).
 */
function briefcase() {
  const LEATHER = new THREE.Color(0x5a3318);
  const BRASS = new THREE.Color(0xd8b24a);
  const paint = (g, c) => {
    g.deleteAttribute('uv');
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g.toNonIndexed();
  };
  // standing on end on top of its head, just behind the eyes, handle up
  const Y = 3.3; const Z = 10.6;
  const box = paint(new THREE.BoxGeometry(1.1, 2.8, 4.0).translate(0, Y + 1.4, Z), LEATHER);
  const handle = paint(new THREE.TorusGeometry(0.6, 0.16, 6, 12, Math.PI).rotateY(Math.PI / 2).translate(0, Y + 2.8, Z), LEATHER);
  const clasps = [-1.1, 1.1].map((dz) => paint(new THREE.BoxGeometry(1.2, 0.35, 0.4).translate(0, Y + 2.55, Z + dz), BRASS));
  return [box, handle, ...clasps];
}

function ugwugGeometry() {
  const tail = finGeometry([
    // forked salmon tail, standing upright
    [[0, 0.2, -12.6], [0, 4.6, -17.6], [0, 1.2, -15.6]],
    [[0, 0.2, -12.6], [0, 1.2, -15.6], [0, 0.2, -14.6]],
    [[0, 0.2, -12.6], [0, 0.2, -14.6], [0, -0.8, -15.6]],
    [[0, 0.2, -12.6], [0, -0.8, -15.6], [0, -4.2, -17.6]],
    // dorsal fin
    [[0, 3.2, -4.5], [0, 6.4, -2.6], [0, 3.4, -0.6]],
    // adipose fin, a little nub near the tail
    [[0, 1.8, -10.2], [0, 2.8, -9.4], [0, 2.1, -8.6]],
    // belly fins
    [[1.4, -2.6, -6.5], [2.4, -4.2, -8], [1.2, -2.2, -8.5]],
    [[-1.4, -2.6, -6.5], [-2.4, -4.2, -8], [-1.2, -2.2, -8.5]],
  ], FIN);
  const nose = sphere(0.45, 0, 1.25, 15.15, new THREE.Color(0x1a1a1a), 1.3, 0.9, 0.8);
  return mergeGeometries([bodyGeometry(), tail, flipper(1), flipper(-1), nose, ...briefcase()]);
}

/** The bits that glow: big red eyes (with a pupil and a glint) and pale whiskers. */
function eyeGeometry() {
  const parts = [];
  for (const s of [1, -1]) {
    parts.push(sphere(1.05, s * 1.75, 2.35, 12.2, new THREE.Color(0xff1a10), 1, 1, 0.9));
    parts.push(sphere(0.45, s * 2.35, 2.5, 12.85, new THREE.Color(0x120404)));
    parts.push(sphere(0.18, s * 2.45, 2.95, 13.0, new THREE.Color(0xffffff)));
  }
  const pos = []; const col = [];
  for (const s of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      // whiskers: thin flat blades fanning out from the muzzle
      const y = 1.0 + k * 0.35; const z = 14.4;
      const tip = [s * 4.4, y - 0.4 + k * 0.5, z - 0.6 + k * 0.4];
      pos.push(s * 1.1, y, z, ...tip, s * 1.1, y + 0.12, z, s * 1.1, y + 0.12, z, ...tip, tip[0], tip[1] + 0.06, tip[2]);
      for (let v = 0; v < 6; v++) col.push(0.92, 0.9, 0.84);
    }
  }
  const w = new THREE.BufferGeometry();
  w.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  w.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  parts.push(w);
  for (const p of parts) { p.deleteAttribute('normal'); p.deleteAttribute('uv'); }
  return mergeGeometries(parts);
}

/**
 * Lambert with the tail swaying side to side (the further back, the bigger the sway), and nothing
 * drawn under the water: the harbour is an opaque sheet that doesn't hide what's below it (ships
 * are drawn from the waterline up for the same reason), so whatever is under uSea is cut away.
 */
function swayMaterial(uniforms, sway = true) {
  const m = sway ? new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }) : new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'uniform float uTime;\nuniform float uSway;\nvarying float vWorldY;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      ${sway ? `float back = smoothstep(6.0, -17.6, transformed.z);
      transformed.x += uSway * back * back * sin(transformed.z * 0.22 + uTime * 2.2);` : ''}`,
    ).replace('#include <project_vertex>', '#include <project_vertex>\n  vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = 'uniform float uSea;\nvarying float vWorldY;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n  if (vWorldY < uSea) discard;');
  };
  return m;
}

/** A pale ring of foam on the water where the body breaks the surface. */
function foamRing() {
  const g = new THREE.RingGeometry(0.75, 1, 40, 1);
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();

export class Ugwug {
  constructor(scene) {
    this.scene = scene;
    this.group = null;
    this.time = 0;
    this.out = 0; // 0 = dozing at the cave, 1 = out swimming laps
    this.lap = 0; // where it is round its lap (radians)
    this.leap = -1; // seconds into a leap (-1: not leaping)
    this.nextLeap = 20;
    this.sea = 0;
    this.ebb = true;
  }

  build(cfg, origin) {
    if (!cfg || !origin) return;
    const toXZ = ([lat, lon]) => [(lon - origin.lon) * origin.mLon, -(lat - origin.lat) * origin.mLat];
    this.cave = toXZ(cfg.cave);
    this.caveHeading = Math.atan2(...(() => { const b = toXZ(cfg.basin); return [b[0] - this.cave[0], b[1] - this.cave[1]]; })());
    this.basin = toXZ(cfg.basin);
    [this.lapA, this.lapB] = cfg.laps || [35, 70];
    this.lapAngle = ((cfg.lapAngle || 0) * Math.PI) / 180;
    this.uniforms = { uTime: { value: 0 }, uSway: { value: 0.6 }, uSea: { value: 0 } };
    const g = new THREE.Group();
    const body = new THREE.Mesh(ugwugGeometry(), swayMaterial(this.uniforms));
    const eyes = new THREE.Mesh(eyeGeometry(), swayMaterial(this.uniforms, false));
    g.add(body, eyes);
    this.eyes = eyes;
    g.rotation.order = 'YXZ';
    this.scene.add(g);
    this.group = g;
    this.foam = foamRing();
    this.scene.add(this.foam);
    this.pos = new THREE.Vector3(this.cave[0], 0, this.cave[1]);
    this.heading = this.caveHeading;
    this.pitch = 0;
    const bubble = document.createElement('div');
    bubble.className = 'gull-bubble';
    bubble.hidden = true;
    document.body.appendChild(bubble);
    this.bubble = bubble;

    // found with 🔍 and followed like Gary, with a little card
    const me = this;
    this.item = {
      name: cfg.name || 'The Ugwug',
      isUgwug: true,
      visible: true,
      position: () => ({ x: me.pos.x, z: me.pos.z }),
      heading: () => me.heading,
      height: () => me.sea,
      setHighlight() {},
      points: () => [-12, 0, 12].map((d) => ({ x: me.pos.x + Math.sin(me.heading) * d, y: me.pos.y + 1, z: me.pos.z + Math.cos(me.heading) * d })),
      status: () => me.statusText(),
      details: (fmt) => me.detailRows(fmt),
      footprint: () => me.footprint(),
    };
  }

  statusText() {
    if (this.leap >= 0) return 'Leaping in the basin below the falls';
    if (this.ebb) return this.out > 0.9 ? 'Asking around about a briefcase' : 'Swimming out of its cave';
    return this.out < 0.1 ? 'Dozing in its cave under the falls' : 'Heading home to its cave';
  }

  detailRows(fmt) {
    const next = this.tides?.info(this.now)?.next;
    const rows = [
      ['Legend', 'Half salmon, half seal, about 30 m long, with big red eyes'],
      ['Lives', 'In caves under the Reversing Falls'],
    ];
    if (next) rows.push(this.ebb ? ['Heads home', `At low tide, ${fmt(next.ms)}`] : ['Comes out', `On the ebb tide, after ${fmt(next.ms)}`]);
    rows.push(['Holding', "A briefcase. Not its own"]);
    rows.push(['Friendly', 'Yes, by every account']);
    rows.push(['Story', 'Told at the Reversing Falls since the 1950s']);
    return rows;
  }

  footprint() {
    if (!this.group?.visible) return { rings: this.rings || [] };
    if (!this.rings) {
      const ring = [];
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; ring.push([Math.sin(a) * 6.5, Math.cos(a) * (LENGTH / 2 + 3)]); }
      this.rings = [{ y: 0.4, ring }];
    }
    this.fp = (this.fp || new THREE.Matrix4()).makeRotationY(this.heading).setPosition(this.pos.x, this.sea, this.pos.z);
    return { rings: this.rings, matrix: this.fp };
  }

  /** Where the lap puts it at angle a: point and heading (it swims anticlockwise seen from above). */
  lapPoint(a, out) {
    const c = Math.cos(this.lapAngle); const s = Math.sin(this.lapAngle);
    const u = Math.cos(a) * this.lapA; const v = Math.sin(a) * this.lapB;
    out.x = this.basin[0] + u * c + v * s;
    out.z = this.basin[1] - u * s + v * c;
    const du = -Math.sin(a) * this.lapA; const dv = Math.cos(a) * this.lapB;
    return Math.atan2(du * c + dv * s, -du * s + dv * c);
  }

  /**
   * dt: real seconds; now: the map clock (ms); sea: water level on the map (m); tides: Tides.
   * zoom: camera distance to what it looks at.
   */
  update(dt, camera, zoom, now, sea, tides) {
    if (!this.group) return;
    this.time += dt;
    this.now = now;
    this.tides = tides;
    this.sea = sea;
    const show = zoom < 4000;
    this.group.visible = show;
    this.foam.visible = show;
    if (!show) { this.bubble.hidden = true; return; }
    // ebb = the tide is falling (the river pours out over the falls); no tide data: out swimming
    const later = tides ? tides.levelAt(now + 10 * 60000) : sea;
    this.ebb = !tides?.data || later <= tides.levelAt(now);
    // swim out or home over ~20 s
    this.out = THREE.MathUtils.clamp(this.out + (this.ebb ? dt : -dt) / 20, 0, 1);
    const o = this.out * this.out * (3 - 2 * this.out);

    // round the lap at a lazy 3.5 m/s
    this.lap += (dt * 3.5) / ((this.lapA + this.lapB) / 2);
    const lp = { x: 0, z: 0 };
    const lapHeading = this.lapPoint(this.lap, lp);
    const x = this.cave[0] + (lp.x - this.cave[0]) * o;
    const z = this.cave[1] + (lp.z - this.cave[1]) * o;
    let heading;
    if (o <= 0.001) heading = this.caveHeading + Math.sin(this.time * 0.15) * 0.25;
    else if (o >= 0.999) heading = lapHeading;
    else heading = Math.atan2(x - this.pos.x, z - this.pos.z); // face where it's going
    if (o > 0.001 && o < 0.999 && Math.hypot(x - this.pos.x, z - this.pos.z) < 1e-4) heading = this.heading;
    // turn smoothly
    let dh = heading - this.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += dh * Math.min(1, dt * 2);

    // how deep: at the cave only the head and eyes are out; swimming, its back breaks the surface
    const bob = Math.sin(this.time * 0.9) * 0.35;
    let y = sea + bob + (-2.9 * (1 - o) + -0.9 * o);
    let pitch = 0.16 * (1 - o) + Math.sin(this.time * 0.7) * 0.03;
    // now and then, out in the basin, a playful leap (a 6 s arc up out of the water and back in)
    if (o > 0.99) {
      this.nextLeap -= dt;
      if (this.leap < 0 && this.nextLeap <= 0) { this.leap = 0; this.nextLeap = 35 + Math.random() * 40; }
    }
    if (this.leap >= 0) {
      this.leap += dt;
      const t = this.leap / 6;
      if (t >= 1) this.leap = -1;
      else {
        y += Math.sin(t * Math.PI) * 9 - t * 3;
        pitch += Math.cos(t * Math.PI) * 0.55;
      }
    }
    this.pitch = pitch;
    this.pos.set(x, y, z);
    this.group.position.copy(this.pos);
    this.group.rotation.set(-pitch, this.heading, 0);
    this.uniforms.uTime.value = this.time;
    this.uniforms.uSea.value = sea;
    // foam round where it meets the water (stretched along it; smaller when only the head is up)
    const wet = this.leap >= 0 ? 0.6 : 1;
    this.foam.position.set(x + Math.sin(this.heading) * 4 * (1 - o), sea + 0.15, z + Math.cos(this.heading) * 4 * (1 - o));
    this.foam.rotation.y = this.heading;
    this.foam.scale.set((4 + 1.5 * o) * wet, 1, (7 + 11 * o) * wet);
    this.uniforms.uSway.value = 0.25 + 0.55 * o;
    // blink now and then
    const blink = (this.time % 5.3) < 0.15;
    this.eyes.scale.set(1, blink ? 0.15 : 1, 1);
    this.eyes.position.y = blink ? 2.3 * 0.85 : 0;
    this.updateBubble(camera, zoom);
  }

  /** A speech bubble over its head now and then, when zoomed in. */
  updateBubble(camera, zoom) {
    let show = zoom < 600 && (this.time % 16) > 11;
    if (show) {
      this.bubble.textContent = this.leap >= 0 ? 'Wheee!' : this.ebb ? 'Anyone lose a briefcase?' : 'Zzz… finders keepers…';
      _p.set(0, 4.5, 12).applyMatrix4(_m.compose(this.pos, this.group.quaternion, this.group.scale)).project(camera);
      show = _p.z < 1 && Math.abs(_p.x) < 0.95 && Math.abs(_p.y) < 0.95;
      if (show) {
        this.bubble.style.left = `${((_p.x + 1) / 2) * window.innerWidth}px`;
        this.bubble.style.top = `${((1 - _p.y) / 2) * window.innerHeight}px`;
      }
    }
    if (this.bubble.hidden === show) this.bubble.hidden = !show;
  }

  /** Screen distance (px) from a tap to the Ugwug, or Infinity when it isn't drawn. */
  tapDistance(camera, sx, sy, width, height) {
    if (!this.group?.visible) return Infinity;
    let best = Infinity;
    for (const q of this.item.points()) {
      _p.set(q.x, q.y, q.z).project(camera);
      if (_p.z > 1) continue;
      best = Math.min(best, Math.hypot(((_p.x + 1) / 2) * width - sx, ((1 - _p.y) / 2) * height - sy));
    }
    return best;
  }
}
