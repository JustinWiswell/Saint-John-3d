// Low-poly geometry and small helpers shared by the traffic layer (trains, ships, yards, the
// container terminal). Everything is plain boxes with vertex colours, merged or instanced, so a
// phone draws the whole harbour in a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { onGround } from './ground.js';

export const GLOW = 0xff1fcf; // same magenta as a selected lot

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

/** Simple low-poly ships, bow towards +x. */
export function shipGeometry(kind, L, B, colour) {
  const p = [];
  if (kind === 'boat') {
    // A small harbour boat (pilot boat, launch, workboat) heard on AIS: a hull in its trade's
    // colour, a white cabin with dark windows a little forward of midships.
    const h = Math.max(1.2, Math.min(3, L * 0.08));
    const c = colour ?? 0x6b6f76;
    p.push(box(L * 0.8, h, B, -L * 0.08, 0, c));
    p.push(box(L * 0.14, h, B * 0.6, L * 0.39, 0, c));
    p.push(box(L * 0.82, 0.25, B * 1.04, -L * 0.08, h - 0.25, 0x1f1f1f)); // rubbing strake
    const ch = Math.max(1.6, Math.min(3, B * 0.35));
    p.push(box(L * 0.32, ch, B * 0.7, L * 0.06, h, 0xf2f2f0));
    p.push(box(L * 0.325, ch * 0.35, B * 0.71, L * 0.06, h + ch * 0.5, 0x1b2430));
    p.push(box(L * 0.34, 0.25, B * 0.74, L * 0.06, h + ch, 0x3a3d42));
    return mergeGeometries(p);
  }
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
    // A harbour ASD tug like Saint John's (about 30 m x 11 m): black hull with a red sheer
    // strake and a thick black fender all round, a two-level white house forward of midships
    // with the wheelhouse on top (windows all round), a mast, twin exhausts and a bow winch.
    const red = 0xb3261e;
    p.push(box(L * 0.8, 2.6, B, -L * 0.08, 0, 0x1f1f1f)); // hull
    p.push(box(L * 0.16, 2.6, B * 0.72, L * 0.38, 0, 0x1f1f1f)); // bow shoulders
    p.push(box(L * 0.08, 2.6, B * 0.4, L * 0.47, 0, 0x1f1f1f)); // round bow
    p.push(box(L * 0.8, 1.1, B * 1.04, -L * 0.08, 2.6, red)); // sheer strake / bulwark
    p.push(box(L * 0.16, 1.1, B * 0.76, L * 0.38, 2.6, red));
    p.push(box(L * 0.82, 0.9, B * 1.1, -L * 0.08, 1.6, 0x111111)); // fender band
    p.push(box(L * 0.17, 1.6, B * 0.8, L * 0.4, 1.4, 0x111111)); // bow fender
    p.push(box(L * 0.4, 2.6, B * 0.72, L * 0.04, 3.7, 0xf2f2f0)); // lower house
    p.push(box(L * 0.24, 2.4, B * 0.62, L * 0.08, 6.3, 0xf2f2f0)); // wheelhouse
    p.push(box(L * 0.245, 0.9, B * 0.63, L * 0.08, 7.3, 0x1b2430)); // windows all round
    p.push(box(L * 0.26, 0.35, B * 0.66, L * 0.08, 8.7, 0x3a3d42)); // roof
    p.push(box(0.5, 4.2, 0.5, L * 0.06, 9, 0xe9e9e6)); // mast
    for (const z of [-B * 0.18, B * 0.18]) p.push(box(1.1, 3.4, 1.1, -L * 0.12, 6.3, red, z)); // exhausts
    p.push(box(L * 0.08, 1.4, B * 0.36, L * 0.3, 3.7, 0x6b6f76)); // bow winch
    p.push(box(L * 0.14, 0.8, B * 0.5, -L * 0.38, 3.7, 0x6b6f76)); // aft deck gear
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
    // grey hatch covers; the boxes on top are their own instanced mesh (see Ship in traffic.js)
    p.push(box(L * 0.73, 0.6, B * 0.86, (-L * 0.36 + 1 + L * 0.37) / 2, 9.4, 0x5c6168));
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
export const glowMaterial = () => onGround(new THREE.MeshBasicMaterial({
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
