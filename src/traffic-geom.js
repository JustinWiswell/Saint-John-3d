// Low-poly geometry and small helpers shared by the traffic layer (trains, ships, yards, the
// container terminal). Everything is plain boxes with vertex colours, merged or instanced, so a
// phone draws the whole harbour in a handful of draw calls.
import * as THREE from 'three';
import { PC } from './pc-look.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { onGround } from './ground.js';
import { smallCraftGeometry, bigShipGeometry } from './boat-geom.js';

export const GLOW = PC.on ? 0xd63f28 : 0xff1fcf; // same magenta as a selected lot (PeopleCity look: red)

// ---------- geometry ----------

/** Box (l long along +x, h tall, w wide) with its own colour, centred at (x, y + h/2, z). */
export function box(l, h, w, x, y, color, z = 0) {
  const g = new THREE.BoxGeometry(l, h, w).toNonIndexed();
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}
export function paint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
export function trucks(len) {
  const t = 0x26282b;
  return [box(3, 1, 2.6, -len / 2 + 2.6, 0, t), box(3, 1, 2.6, len / 2 - 2.6, 0, t)];
}

export function carGeometry(type, len) {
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
    // container well car: just the car; the boxes on it are drawn separately so they can be
    // loaded and unloaded
    parts.push(box(len - 0.4, 0.8, 3, 0, 0.9, 0x55585c));
    parts.push(box(len - 0.6, 0.9, 0.3, 0, 1.0, 0x55585c, 1.35), box(len - 0.6, 0.9, 0.3, 0, 1.0, 0x55585c, -1.35));
  } else {
    parts.push(box(len - 0.4, 3.1, 3.2, 0, 1, 0xa9a397)); // covered hopper (potash, grain)
    parts.push(box(len - 1.4, 0.5, 2.2, 0, 4.1, 0x8f897d));
  }
  return mergeGeometries(parts);
}

/** Ships, bow towards +x, waterline at y = 0: real hull shapes, see boat-geom.js. */
export function shipGeometry(kind, L, B, colour, style) {
  if (kind === 'boat' || kind === 'tug') return smallCraftGeometry(kind, L, B, colour, style);
  // a barge or small coaster the receiver calls "cargo" or "tanker" (IRVING HAZELNUT, 19 m): a workboat
  if (kind !== 'ferry' && kind !== 'cruise' && L < 50) return smallCraftGeometry('boat', L, B, colour, 'work');
  return bigShipGeometry(kind, L, B);
}

let glowTex = null;
export function glowTexture() {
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
export const glowMaterial = () => onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
  color: GLOW, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9,
}));
export const flatQuad = () => {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
};

/**
 * Ribbon along a polyline, for the track bed. y(x, z) gives its height; long pieces are split
 * every `step` metres so it follows the ground.
 */
export function ribbon(pos, flatDm, hw, y = () => 0, step = Infinity) {
  const P = [];
  for (let i = 0; i < flatDm.length / 2; i++) {
    const q = [flatDm[2 * i] / 10, -flatDm[2 * i + 1] / 10];
    const p = P[P.length - 1];
    if (p) {
      const k = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step);
      for (let j = 1; j < k; j++) P.push([p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k]);
    }
    P.push(q);
  }
  const n = P.length;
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
    const ya = y(ax, az);
    const yb = y(bx, bz);
    pos.push(ax + sax, ya, az + saz, ax - sax, ya, az - saz, bx + sbx, yb, bz + sbz);
    pos.push(ax - sax, ya, az - saz, bx - sbx, yb, bz - sbz, bx + sbx, yb, bz + sbz);
  }
}

export const pulse = () => 0.5 + 0.5 * Math.sin(performance.now() / 260);
export const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
