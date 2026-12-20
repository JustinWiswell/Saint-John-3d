// Street-side pieces of the building kit: front door, steps, porch roof on posts, and the
// two-storey bay windows Saint John's old rowhouses are known for. Placed on the wall that faces
// the nearest street, and only built for the blocks near the camera (they're too small to see
// from further away, and this keeps the phone's memory free).
import * as THREE from 'three';
import { T, STYLES } from './building-kit.js';

const DOORS = [0x6b1f1f, 0x1f3b2a, 0x1e2f4f, 0xf0ece2, 0x2b2b2b, 0x7a4a1e, 0x8a2f2a, 0x34505e];
const rgb = (hex, k = 1) => {
  const c = new THREE.Color(hex);
  return [Math.round(Math.min(1, c.r * k) * 255), Math.round(Math.min(1, c.g * k) * 255), Math.round(Math.min(1, c.b * k) * 255)];
};
const TRIM = rgb(0xf0ece2);
const TRIM_DARK = rgb(0xf0ece2, 0.6);
const STONE = rgb(0x9a958c);
const STONE_DARK = rgb(0x9a958c, 0.7);

// sill height above the ground: the old rowhouses sit high over a stone basement
const SILL = { h: 0.45, o: 0.6, w: 0.95, b: 0.8 };

function quad(b, a, c, d, e, color, tile, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
  const s = b.nv;
  b.vert(a[0], a[1], a[2], color, uv[0][0], uv[0][1], tile);
  b.vert(c[0], c[1], c[2], color, uv[1][0], uv[1][1], tile);
  b.vert(d[0], d[1], d[2], color, uv[2][0], uv[2][1], tile);
  b.vert(e[0], e[1], e[2], color, uv[3][0], uv[3][1], tile);
  b.tri(s, s + 1, s + 2);
  b.tri(s, s + 2, s + 3);
}

/**
 * A box standing out from the wall: x0..x1 along the wall (metres from p), out0..out1 outward,
 * y0..y1 up. Draws its front, top and the two ends (the back is against the wall).
 */
function box(b, f, x0, x1, out0, out1, y0, y1, color, dark, tile = T.plain) {
  const P = (t, o, y) => [f.px + f.ux * t + f.nx * o, y, f.pz + f.uz * t + f.nz * o];
  quad(b, P(x0, out1, y0), P(x1, out1, y0), P(x1, out1, y1), P(x0, out1, y1), color, tile); // front
  quad(b, P(x0, out0, y1), P(x0, out1, y1), P(x1, out1, y1), P(x1, out0, y1), color, tile); // top
  quad(b, P(x0, out0, y0), P(x0, out1, y0), P(x0, out1, y1), P(x0, out0, y1), dark, tile); // ends
  quad(b, P(x1, out1, y0), P(x1, out0, y0), P(x1, out0, y1), P(x1, out1, y1), dark, tile);
}

/**
 * The wall of a house that faces a street: { px, pz, ux, uz, nx, nz, len } (start point, unit
 * direction along the wall, unit outward normal, length), or null.
 * outer: [[x, z], …]; nearestRoad(x, z, maxDist) as World.nearestRoad.
 */
export function frontWall(outer, nearestRoad) {
  let area = 0;
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i]; const q = outer[(i + 1) % outer.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  const sgn = area > 0 ? 1 : -1;
  let best = null; let bestScore = Infinity;
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i]; const q = outer[(i + 1) % outer.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 3) continue;
    const ux = (q[0] - p[0]) / len; const uz = (q[1] - p[1]) / len;
    const nx = sgn > 0 ? uz : -uz; const nz = sgn > 0 ? -ux : ux;
    const mx = (p[0] + q[0]) / 2; const mz = (p[1] + q[1]) / 2;
    const road = nearestRoad(mx + nx * 2, mz + nz * 2, 30);
    if (!road) continue;
    const dx = road.x - mx; const dz = road.z - mz;
    const d = Math.hypot(dx, dz) || 1e-6;
    const facing = (dx * nx + dz * nz) / d;
    if (facing < 0.55) continue;
    const score = d - facing * 4 - Math.min(len, 10) * 0.3;
    if (score < bestScore) { bestScore = score; best = { px: p[0], pz: p[1], ux, uz, nx, nz, len }; }
  }
  return best;
}

/**
 * Add the street-side pieces for one house to builder b.
 * h: { outer, style, hash, eave, top, bottom, floorH, wallHex }; groundAt(x, z); nearestRoad.
 */
export function addHouseDetails(b, h, groundAt, nearestRoad) {
  const f = frontWall(h.outer, nearestRoad);
  if (!f) return false;
  const st = STYLES[h.style];
  const row = h.style === 'w' || h.style === 'b';
  const L = f.len;
  const at = (t) => [f.px + f.ux * t, f.pz + f.uz * t];

  const fits=(l,r,depth)=>!h.clearance || h.clearance(at(l),at(r),depth)>=depth;
  // door, a third of the way along (near one end on a narrow rowhouse front)
  const dt = row ? Math.min(Math.max(1.1, L * 0.22), L - 1) : Math.max(1.1, L * 0.35);
  const [dx, dz] = at(dt);
  const g = groundAt(dx + f.nx * 1.2, dz + f.nz * 1.2);
  const sill = Math.max(g, h.bottom) + (SILL[h.style] ?? 0.5);
  if (sill + 2.2 > Math.max(h.eave + 0.4, h.top - 1) || sill > h.bottom + 3.5) return false;
  const door = rgb(DOORS[(h.hash >>> 5) % DOORS.length]);
  const D = (t, y) => [f.px + f.ux * t + f.nx * 0.05, y, f.pz + f.uz * t + f.nz * 0.05];
  quad(b, D(dt - 0.5, sill), D(dt + 0.5, sill), D(dt + 0.5, sill + 2.15), D(dt - 0.5, sill + 2.15), door, T.door, [[0, 1], [1, 1], [1, 0], [0, 0]]);

  // steps up to it
  const rise = sill - g;
  if (rise > 0.15 && fits(dt-0.75,dt+0.75,Math.max(0.7,rise*1.4))) box(b, f, dt - 0.75, dt + 0.75, 0, Math.max(0.7, rise * 1.4), g - 0.3, sill, STONE, STONE_DARK);

  // porch roof on two posts (houses and cottages)
  if ((h.style === 'h' || h.style === 'o') && L >= 4.5) {
    const y = sill + 2.4;
    const x0 = Math.max(0, dt - 1.4); const x1 = Math.min(L, dt + 1.4);
    if (y + 0.2 < h.eave + 0.15 && fits(x0,x1,1.7)) {
      box(b, f, x0, x1, 0, 1.7, y, y + 0.18, TRIM, TRIM_DARK);
      for (const x of [x0 + 0.1, x1 - 0.25]) box(b, f, x, x + 0.15, 1.45, 1.6, g, y, TRIM, TRIM_DARK);
    }
  }

  // bay window: a three-sided box of windows up the front (old-city rowhouses and cottages)
  if ((h.style === 'w' || h.style === 'o') && L >= 4.6 && h.eave - h.bottom >= 5) {
    const half = L < 6 ? 1.05 : 1.3;
    const c = dt < L / 2 ? Math.min(L - half - 0.25, dt + 0.75 + half + 0.2) : Math.max(half + 0.25, dt - 0.75 - half - 0.2); const inset = 0.5; const depth = 0.75;
    const y0 = sill - 0.1;
    const y1 = h.style === 'w' ? h.top - 0.85 : h.eave - 0.15;
    if (fits(c-half,c+half,depth+0.1) && y1 - y0 > 2.5 && Math.abs(c - dt) >= half + 0.6) {
      const wall = rgb(h.wallHex);
      const Q = (t, o, y) => [f.px + f.ux * t + f.nx * o, y, f.pz + f.uz * t + f.nz * o];
      const v = (y) => (h.eave - y) / h.floorH;
      const faces = [[c - half, 0, c - half + inset, depth], [c - half + inset, depth, c + half - inset, depth], [c + half - inset, depth, c + half, 0]];
      for (const [t0, o0, t1, o1] of faces) {
        const w = Math.hypot(t1 - t0, o1 - o0) / st.bay;
        const u0 = 0.5 - w / 2; const u1 = 0.5 + w / 2;
        quad(b, Q(t0, o0, y0), Q(t1, o1, y0), Q(t1, o1, y1), Q(t0, o0, y1), wall, st.wall, [[u0, v(y0)], [u1, v(y0)], [u1, v(y1)], [u0, v(y1)]]);
      }
      // cap and stone base
      const capY = y1 + 0.12;
      const a = Q(c - half, 0, capY); const bq = Q(c - half + inset, depth + 0.1, capY); const cq = Q(c + half - inset, depth + 0.1, capY); const d = Q(c + half, 0, capY);
      quad(b, a, bq, cq, d, TRIM, T.plain);
      quad(b, Q(c - half + inset, depth + 0.1, y1), Q(c + half - inset, depth + 0.1, y1), cq, bq, TRIM, T.plain);
      box(b, f, c - half + 0.1, c + half - 0.1, 0, depth, g - 0.3, y0, STONE, STONE_DARK);
    }
  }
  return true;
}
