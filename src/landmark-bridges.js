// The steelwork of the two bridges over the Reversing Falls, built from map.config.json
// "landmarkBridges": the road bridge's braced steel arch (1915) with its spandrel columns, and the
// railway's green through truss (1922) standing on a curved cantilever chord, on stone and
// concrete piers. Everything else on the map stands on the lidar ground; these hang over the
// gorge, so they are drawn here from measured positions (lidar, photos).
//
// Each bridge runs straight from `from` to `to` ([lat, lon]); positions along it (`at`, `spring`,
// `piers`, `posts`) are metres from `from`. Heights follow the deck the traffic uses (the road deck
// or the rails, see ground.js), so cars and trains always ride on the structure. A few thousand
// triangles per bridge, one draw call per material.
import * as THREE from 'three';
import { ground } from './ground.js';

const Y = new THREE.Vector3(0, 1, 0);

/** Collects boxes (beams, posts, piers) into one geometry with flat normals and vertex colours. */
class Kit {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }

  /** A beam from a to b (THREE.Vector3), w wide (sideways) and h deep (in the vertical plane through it). */
  beam(a, b, w, h, color, side = null) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 0.05) return;
    d.divideScalar(len);
    let s = new THREE.Vector3().crossVectors(d, Y);
    if (s.lengthSq() < 1e-6) s = side ? side.clone() : new THREE.Vector3(1, 0, 0);
    s.normalize();
    const u = new THREE.Vector3().crossVectors(s, d).normalize();
    const c = (p, i, j) => p.clone().addScaledVector(s, (i * w) / 2).addScaledVector(u, (j * h) / 2);
    this.box([c(a, -1, -1), c(a, 1, -1), c(a, 1, 1), c(a, -1, 1), c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1)], color);
  }

  /** A box from 8 corners: 0-3 around one end, 4-7 around the other, in the same order. */
  box(p, color, uvScale = 0) {
    const col = new THREE.Color(color);
    const quad = (a, b, c, d) => {
      const n = new THREE.Vector3().subVectors(p[b], p[a]).cross(new THREE.Vector3().subVectors(p[d], p[a])).normalize();
      // make every face point outwards (from the box's centre)
      const ctr = p.reduce((m, q) => m.add(q), new THREE.Vector3()).divideScalar(8);
      const mid = new THREE.Vector3().add(p[a]).add(p[b]).add(p[c]).add(p[d]).multiplyScalar(0.25);
      const flip = n.dot(mid.sub(ctr)) < 0;
      const order = flip ? [a, d, c, a, c, b] : [a, b, c, a, c, d];
      if (flip) n.negate();
      // texture: metres across the face (horizontal) and up it
      const e = new THREE.Vector3().subVectors(p[b], p[a]);
      const horiz = Math.abs(e.y) < 0.5 * e.length() ? e.normalize() : new THREE.Vector3().subVectors(p[d], p[a]).normalize();
      for (const k of order) {
        const q = p[k];
        this.pos.push(q.x, q.y, q.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(col.r, col.g, col.b);
        if (uvScale) this.uv.push((q.x * horiz.x + q.z * horiz.z) / uvScale, q.y / uvScale);
        else this.uv.push(0, 0);
      }
    };
    quad(0, 1, 2, 3); quad(4, 7, 6, 5);
    quad(0, 4, 5, 1); quad(1, 5, 6, 2); quad(2, 6, 7, 3); quad(3, 7, 4, 0);
  }

  mesh(material) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false;
    return m;
  }
}

/** Rough cut-stone blocks in courses, drawn once (the piers' texture, 4 m across). */
let stoneTex = null;
function stoneTexture() {
  if (stoneTex) return stoneTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#4c443d';
  x.fillRect(0, 0, 128, 128);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const h = 128 / rows;
    let x0 = r % 2 ? -12 : 0;
    while (x0 < 128) {
      const w = 18 + rnd() * 16;
      const g = 0.75 + rnd() * 0.3;
      x.fillStyle = `rgb(${Math.round(150 * g)},${Math.round(136 * g)},${Math.round(118 * g)})`;
      x.fillRect(x0 + 1.5, r * h + 1.5, w - 3, h - 3);
      x0 += w;
    }
  }
  stoneTex = new THREE.CanvasTexture(c);
  stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
  stoneTex.colorSpace = THREE.SRGBColorSpace;
  return stoneTex;
}

/** A bridge's frame: s metres along from `from`, off metres to its right, at height y. */
function frame(b, origin) {
  const w = ([lat, lon]) => [(lon - origin.lon) * origin.mLon, -(lat - origin.lat) * origin.mLat];
  const [ax, az] = w(b.from);
  const [bx, bz] = w(b.to);
  const L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L; const uz = (bz - az) / L;
  return {
    L,
    side: new THREE.Vector3(-uz, 0, ux),
    xz: (s, off = 0) => [ax + ux * s - uz * off, az + uz * s + ux * off],
    at: (s, off, y) => new THREE.Vector3(ax + ux * s - uz * off, y, az + uz * s + ux * off),
  };
}

/** Lowest ground under a pier's footprint (so it never stands on air at a cliff edge). */
function groundUnder(f, s, half, across) {
  let g = Infinity;
  for (const ds of [-half, 0, half]) for (const o of [-across, 0, across]) g = Math.min(g, ground.heightAt(...f.xz(s + ds, o)));
  return g;
}

/** A pier: a block from the ground (or riverbed) up to `top`, `along` x `across` m, a little wider at the foot. */
function pier(kit, f, s, top, along, across, color, uvScale) {
  const bottom = groundUnder(f, s, along / 2, across / 2) - 1;
  if (top - bottom < 0.5) return;
  const flare = Math.min(1.2, (top - bottom) * 0.03);
  const c = (ds, o, y, k) => f.at(s + ds * (along / 2 + k), o * (across / 2 + k), y);
  kit.box([c(-1, -1, bottom, flare), c(1, -1, bottom, flare), c(1, 1, bottom, flare), c(-1, 1, bottom, flare),
    c(-1, -1, top, 0), c(1, -1, top, 0), c(1, 1, top, 0), c(-1, 1, top, 0)], color, uvScale);
  // a cap stone, a little wider than the pier
  kit.box([c(-1, -1, top - 0.6, 0.3), c(1, -1, top - 0.6, 0.3), c(1, 1, top - 0.6, 0.3), c(-1, 1, top - 0.6, 0.3),
    c(-1, -1, top, 0.3), c(1, -1, top, 0.3), c(1, 1, top, 0.3), c(-1, 1, top, 0.3)], 0x8f8a80);
}

/** Positions of panel points between s0 and s1, about `panel` m apart (both ends included). */
function panels(s0, s1, panel) {
  const n = Math.max(1, Math.round((s1 - s0) / panel));
  return Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
}

/**
 * The railway's through truss: two Warren trusses with verticals `height` m tall, inclined end
 * posts, top bracing and portals, a floor of cross beams, and under the deck a curved cantilever
 * chord between the main piers with its own web, like the photos of the 1922 bridge.
 */
function buildTruss(b, f, steel, kit, stone, concrete) {
  const W = (b.width ?? 6.4) / 2;
  const H = b.height ?? 7;
  const railY = (s) => ground.railY(...f.xz(s, 0));
  const yb = (s) => railY(s) - 0.55; // bottom chord, under the floor
  const P = panels(0, f.L, b.panel ?? 9.5);
  const n = P.length - 1;
  for (const o of [-W, W]) {
    for (let i = 0; i < n; i++) kit.beam(f.at(P[i], o, yb(P[i])), f.at(P[i + 1], o, yb(P[i + 1])), 0.6, 0.9, steel);
    for (let i = 1; i < n - 1; i++) kit.beam(f.at(P[i], o, yb(P[i]) + H), f.at(P[i + 1], o, yb(P[i + 1]) + H), 0.7, 0.7, steel);
    // inclined end posts
    kit.beam(f.at(P[0], o, yb(P[0])), f.at(P[1], o, yb(P[1]) + H), 0.7, 0.7, steel);
    kit.beam(f.at(P[n], o, yb(P[n])), f.at(P[n - 1], o, yb(P[n - 1]) + H), 0.7, 0.7, steel);
    for (let i = 1; i < n; i++) kit.beam(f.at(P[i], o, yb(P[i])), f.at(P[i], o, yb(P[i]) + H), 0.4, 0.5, steel, f.side);
    // Warren diagonals, alternating
    for (let i = 1; i < n - 1; i++) {
      const up = i % 2 === 1;
      kit.beam(f.at(P[i], o, yb(P[i]) + (up ? 0 : H)), f.at(P[i + 1], o, yb(P[i + 1]) + (up ? H : 0)), 0.45, 0.45, steel);
    }
  }
  for (let i = 0; i <= n; i++) {
    const s = P[i];
    // floor beam
    kit.beam(f.at(s, -W - 0.3, yb(s)), f.at(s, W + 0.3, yb(s)), 0.5, 0.8, steel);
    if (i > 0 && i < n) {
      // top strut and X bracing over the track
      kit.beam(f.at(s, -W, yb(s) + H), f.at(s, W, yb(s) + H), 0.35, 0.5, steel);
      if (i < n - 1) {
        kit.beam(f.at(s, -W, yb(s) + H), f.at(P[i + 1], W, yb(P[i + 1]) + H), 0.2, 0.2, steel);
        kit.beam(f.at(s, W, yb(s) + H), f.at(P[i + 1], -W, yb(P[i + 1]) + H), 0.2, 0.2, steel);
      }
    }
  }
  // portals: a deep strut and knee braces under the top at each end
  for (const i of [1, n - 1]) {
    const s = P[i]; const y = yb(s) + H - 1.3;
    kit.beam(f.at(s, -W, y), f.at(s, W, y), 0.3, 0.4, steel);
    kit.beam(f.at(s, -W, y - 1), f.at(s, -W + 1.4, y), 0.25, 0.25, steel);
    kit.beam(f.at(s, W, y - 1), f.at(s, W - 1.4, y), 0.25, 0.25, steel);
  }
  // stringers and the steel deck under the track (the track bed itself is drawn by traffic.js)
  for (let i = 0; i < n; i++) {
    for (const o of [-1, 1]) kit.beam(f.at(P[i], o, yb(P[i]) + 0.25), f.at(P[i + 1], o, yb(P[i + 1]) + 0.25), 0.4, 0.5, 0x3a3f3c);
    kit.beam(f.at(P[i], 0, railY(P[i]) - 0.2), f.at(P[i + 1], 0, railY(P[i + 1]) - 0.2), 4.2, 0.25, 0x4a4640);
  }

  // the curved cantilever chord under the deck, from pier to pier, meeting the deck at mid-span
  const a = b.arch;
  if (a) {
    const mid = (a.from + a.to) / 2; const half = (a.to - a.from) / 2;
    const curve = (s) => { const t = (s - mid) / half; return yb(s) - (yb(s) - a.spring) * t * t; };
    const Q = panels(a.from, a.to, b.panel ?? 9.5);
    for (const o of [-W, W]) {
      for (let i = 0; i < Q.length - 1; i++) kit.beam(f.at(Q[i], o, curve(Q[i])), f.at(Q[i + 1], o, curve(Q[i + 1])), 0.8, 1.1, steel);
      for (let i = 1; i < Q.length - 1; i++) {
        const s = Q[i];
        if (yb(s) - curve(s) > 1) kit.beam(f.at(s, o, curve(s)), f.at(s, o, yb(s)), 0.4, 0.4, steel, f.side);
      }
      // diagonals lean towards mid-span, from the chord up to the deck
      for (let i = 0; i < Q.length - 1; i++) {
        const [p, q] = Q[i] < mid ? [Q[i], Q[i + 1]] : [Q[i + 1], Q[i]];
        if (yb(p) - curve(p) > 1.5) kit.beam(f.at(p, o, yb(p)), f.at(q, o, curve(q)), 0.35, 0.35, steel);
      }
    }
    for (let i = 0; i < Q.length; i++) {
      const s = Q[i];
      if (yb(s) - curve(s) < 1) continue;
      kit.beam(f.at(s, -W, curve(s)), f.at(s, W, curve(s)), 0.35, 0.45, steel);
      if (i < Q.length - 1) {
        kit.beam(f.at(s, -W, curve(s)), f.at(Q[i + 1], W, curve(Q[i + 1])), 0.2, 0.2, steel);
        kit.beam(f.at(s, W, curve(s)), f.at(Q[i + 1], -W, curve(Q[i + 1])), 0.2, 0.2, steel);
      }
    }
  }
  for (const p of b.piers || []) {
    const top = p.top === 'arch' && a ? a.spring - 0.5 : yb(p.at) - 0.45;
    if (p.kind === 'stone') pier(stone, f, p.at, top, p.along ?? 5, 2 * W + 2.5, 0xffffff, 5);
    else pier(concrete, f, p.at, top, p.along ?? 4.5, 2 * W + 2.5, 0x9a958b);
  }
}

/**
 * The road bridge's steel arch: two ribs springing from the rock on each bank, spandrel columns up
 * to the deck with a diagonal in each panel, bracing between the ribs, and columns carrying the
 * deck from the rock beyond each end of the arch.
 */
function buildArch(b, f, steel, kit, concrete) {
  const R = b.ribs ?? 3.6;
  const deckY = (s) => { const [x, z] = f.xz(s, 0); return ground.deckAt(x, z, 'road') ?? ground.heightAt(x, z); };
  const yd = (s) => deckY(s) - 1.9; // under the deck's side face
  const { from: s0, to: s1, y: yS } = b.spring;
  const mid = (s0 + s1) / 2; const half = (s1 - s0) / 2;
  const crown = yd(mid) - 0.3;
  const rib = (s) => { const t = (s - mid) / half; return yS + (crown - yS) * (1 - t * t); };
  const P = panels(s0, s1, b.panel ?? 9);
  const depth = (s) => 2.6 - 0.8 * (1 - ((s - mid) / half) ** 2); // ribs deeper at the springs
  for (const o of [-R, R]) {
    for (let i = 0; i < P.length - 1; i++) {
      const dm = (depth(P[i]) + depth(P[i + 1])) / 2;
      kit.beam(f.at(P[i], o, rib(P[i]) - dm / 2), f.at(P[i + 1], o, rib(P[i + 1]) - dm / 2), 1.0, dm, steel);
    }
    // spandrel columns and diagonals (top towards the bank, foot towards the crown)
    for (let i = 1; i < P.length - 1; i++) {
      if (yd(P[i]) - rib(P[i]) > 0.6) kit.beam(f.at(P[i], o, rib(P[i])), f.at(P[i], o, yd(P[i])), 0.6, 0.6, steel, f.side);
    }
    for (let i = 0; i < P.length - 1; i++) {
      const [p, q] = P[i] < mid ? [P[i], P[i + 1]] : [P[i + 1], P[i]];
      if (yd(p) - rib(p) > 2) kit.beam(f.at(p, o, yd(p)), f.at(q, o, rib(q)), 0.4, 0.4, steel);
    }
    // the deck girder the columns carry
    kit.beam(f.at(0, o, yd(0) + 0.4), f.at(f.L, o, yd(f.L) + 0.4), 0.5, 1.0, steel);
  }
  for (let i = 0; i < P.length; i++) {
    const s = P[i];
    kit.beam(f.at(s, -R, rib(s) - 0.3), f.at(s, R, rib(s) - 0.3), 0.4, 0.6, steel);
    kit.beam(f.at(s, -R - 0.5, yd(s)), f.at(s, R + 0.5, yd(s)), 0.4, 0.7, steel);
    if (i < P.length - 1) {
      kit.beam(f.at(s, -R, rib(s) - 0.3), f.at(P[i + 1], R, rib(P[i + 1]) - 0.3), 0.25, 0.25, steel);
      kit.beam(f.at(s, R, rib(s) - 0.3), f.at(P[i + 1], -R, rib(P[i + 1]) - 0.3), 0.25, 0.25, steel);
    }
  }
  // the springings: concrete blocks on the rock
  for (const s of [s0, s1]) pier(concrete, f, s, yS - 0.8, 3.5, 2 * R + 2.5, 0x9a958b);
  // columns beyond the arch: from the rock up to the deck, braced across
  for (const s of b.posts || []) {
    const g = groundUnder(f, s, 0.5, R);
    if (yd(s) - g < 1.5) continue;
    for (const o of [-R, R]) kit.beam(f.at(s, o, g - 0.5), f.at(s, o, yd(s)), 0.7, 0.7, steel, f.side);
    kit.beam(f.at(s, -R, g + 0.5), f.at(s, R, yd(s) - 0.3), 0.3, 0.3, steel);
    kit.beam(f.at(s, R, g + 0.5), f.at(s, -R, yd(s) - 0.3), 0.3, 0.3, steel);
    kit.beam(f.at(s, -R, yd(s) - 0.3), f.at(s, R, yd(s) - 0.3), 0.4, 0.5, steel);
  }
}

/**
 * Build the bridges of one kind ('road' needs the road decks, 'rail' the railway decks, already
 * added to the ground). Returns a group to add to the scene (empty if none).
 */
export function buildLandmarkBridges(list = [], origin, kind) {
  const group = new THREE.Group();
  group.name = `landmark-bridges-${kind}`;
  if (!origin || !ground.ready) return group;
  const steelKit = new Kit(); const stoneKit = new Kit(); const concreteKit = new Kit();
  for (const b of list) {
    if (b.kind !== kind) continue;
    const f = frame(b, origin);
    const steel = new THREE.Color(b.color ?? (kind === 'rail' ? 0x3e7d74 : 0xb9b1a1)).getHex();
    if (b.type === 'truss') buildTruss(b, f, steel, steelKit, stoneKit, concreteKit);
    else if (b.type === 'arch') buildArch(b, f, steel, steelKit, concreteKit);
  }
  const meshes = [
    steelKit.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })),
    concreteKit.mesh(new THREE.MeshLambertMaterial({ vertexColors: true })),
    stoneKit.mesh(new THREE.MeshLambertMaterial({ map: stoneTexture() })),
  ];
  // drawn before the track bed and road paint, which lie on top without writing depth
  for (const m of meshes) if (m) { m.renderOrder = -10; group.add(m); }
  return group;
}
