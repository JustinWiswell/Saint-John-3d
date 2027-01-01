// Road, curbs, sidewalks, lamps, benches, planters, parked and moving cars' spots, fallen leaves.
import * as THREE from 'three';
import { lin } from './mesher.js';
import { stalls, NOSE, TAIL, height, curb, crown, island, surface, onCross, south, north, NORTH, WALK, CROSS, rng } from './layout.js';
import { buildPlaces } from './places.js';
import { spot, CROSSWALKS, WATER_CROSSINGS } from './paths.js';

const black = lin(0x15171a), white = [.95, .93, .88];
/** m: heavy pieces, fine: small things drawn only close by; both pick the section for a spot along the street. */
export function buildStreet(m, fine, lights, city = true) {
  const rand = rng(5);
  const U0 = -146, U1 = 184, step = 1.5;
  const strip = (mat, u, v, n0, n1, m0, m1, lift, col, shade = 1, cuts = 1) => { // between u and v, from n0..n1 (at u) and m0..m1 (at v)
    for (let i = 0; i < cuts; i++) {
      const a = i / cuts, b = (i + 1) / cuts, p = (x, n, k) => [x, lift(x, n) + k * 0, n]; const L = (s, t, q) => s + (t - s) * q;
      m.quad(mat, p(u, L(n0, n1, a), 0), p(v, L(m0, m1, a), 0), p(v, L(m0, m1, b), 0), p(u, L(n0, n1, b), 0), col, [0, 1, 0], shade);
    }
  };
  const roadY = (u, n) => height(u) + crown(u, n), walkY = (u) => height(u) + WALK;
  for (let u = U0; u < U1; u += step) {
    const v = u + step, mid = u + step / 2;
    strip('asphalt', u, v, -curb(u, -1), curb(u), -curb(v, -1), curb(v), roadY, [1, 1, 1], 1, 6);
    for (const side of [-1, 1]) {
      const line = side < 0 ? south(mid) : north(mid), x = onCross(mid, side), c = curb(u, side), d = curb(v, side);
      if (x) continue;
      const k = .16, wide = (q) => Math.abs(line) - q < 9 ? Math.min(2.3, (Math.abs(line) - q) * .42) : 2.3, band = wide(c), band2 = wide(d); const s = side;
      m.quad('stone', [u, height(u) - .05, s * c], [v, height(v) - .05, s * d], [v, walkY(v), s * d], [u, walkY(u), s * c], [.85, .87, .9], [0, 0, -s], [.6, .6, 1, 1]);
      strip('stone', u, v, s * c, s * (c + k), s * d, s * (d + k), walkY, [.82, .84, .87]);
      strip('paver', u, v, s * (c + k), s * (c + band), s * (d + k), s * (d + band2), walkY, [1, 1, 1]);
      strip('walk', u, v, s * (c + band), line, s * (d + band2), line, walkY, [1, 1, 1], 1, Math.abs(line) > 30 ? 8 : 3);
    }
    const i = island(u) || [.6, .6], j = island(v) || [.6, .6]; if (i[1] - i[0] + j[1] - j[0] > .1) { // the island below Prince William
      strip('paver', u, v, i[0], i[1], j[0], j[1], walkY, [1, 1, 1], 1, 3);
      for (const e of [0, 1]) m.quad('stone', [u, height(u) - .05, i[e]], [v, height(v) - .05, j[e]], [v, walkY(v), j[e]], [u, walkY(u), i[e]], [.85, .87, .9], [0, 0, e ? 1 : -1], [.6, .6, 1, 1]);
    }
  }
  // cross streets with their own walks
  for (const q of CROSS) for (const s of q.sides) for (let a = 4.5; a < (q.u > 180 && s > 0 ? 12 : city ? 150 : 84); a += 4) { // (inside the map, as far as the map makes room)
    const h = q.half; const z0 = s * a, z1 = s * (a + 4);
    for (let i = 0; i < 4; i++) { const x0 = q.u - h - .8 + 2 * (h + .8) * i / 4, x1 = q.u - h - .8 + 2 * (h + .8) * (i + 1) / 4; const y = (x, n) => height(x) * Math.max(0, 1 - (Math.abs(n) - 7) / 14) + (city ? height(q.u) : height(x)) * Math.min(1, (Math.abs(n) - 7) / 14); m.quad('asphalt', [x0, y(x0, z0), z0], [x1, y(x1, z0), z0], [x1, y(x1, z1), z1], [x0, y(x0, z1), z1], [1, 1, 1], [0, 1, 0]); }
    if (a > 12.5) for (const e of [-1, 1]) { const x0 = q.u + e * h, x1 = q.u + e * (h + 2.6), y = height(city ? q.u : x0) + WALK; if (a < 24 || q.u > 180 || (q.u < -100 && (e < 0 || a < 60))) continue; m.quad(!city && q.u < -100 && e > 0 && s > 0 && a > 44 ? 'paver' : 'walk', [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [1, 1, 1], [0, 1, 0]); m.quad('stone', [x0, y - .2, z0], [x0, y - .2, z1], [x0, y, z1], [x0, y, z0], [.8, .8, .8], [-e, 0, 0]); }
    if (a < 13) for (const e of [-1, 1]) { const x0 = q.u + e * h; m.quad('stone', [x0, height(x0) - .1, z0], [x0, height(x0) - .1, z1], [x0, walkY(x0), z1], [x0, walkY(x0), z0], [.8, .8, .8], [-e, 0, 0]); }
  }
  // painted lines, laid just over the road
  const mark = (u0, u1, n0, n1, col) => { for (let u = u0; u < u1 - .01; u += 1) { const v = Math.min(u1, u + 1); m.quad('mark', [u, roadY(u, n0) + .012, n0], [v, roadY(v, n0) + .012, n0], [v, roadY(v, n1) + .012, n1], [u, roadY(u, n1) + .012, n1], col, [0, 1, 0], .7 + .3 * rand()); } };
  const yellow = lin(0xd9a520).map((x) => x * .8), paint = white.map((x) => x * .72);
  for (const [a, b] of [[-131, -64], [-58, -10], [10, 56], [76, 129]]) { mark(a, b, -.16, -.05, yellow); mark(a, b, .05, .16, yellow); }
  for (const u of CROSSWALKS) for (let n = -4.3; n < 4.4; n += .95) mark(u - 1.3, u + 1.3, n - .24, n + .24, paint);
  for (const [[a, b], [c, d]] of WATER_CROSSINGS) { // bars along the way the cars go
    const l = Math.hypot(c - a, d - b), x = (c - a) / l, z = (d - b) / l, at = (s, o) => { const u = a + x * s - z * o, n = b + z * s + x * o; return [u, roadY(u, n) + .035, n]; };
    for (let s = .8; s < l - .6; s += .95) m.quad('mark', at(s, -1.4), at(s + .48, -1.4), at(s + .48, 1.4), at(s, 1.4), paint, [0, 1, 0], .7 + .3 * rand());
  }
  strip('asphalt', U1, 195.2, -4.6, 4.6, -4.6, 4.6, (u) => height(u) + .01, [1, 1, 1], 1, 2); // Water Street across the foot of King
  mark(10.2, 10.6, -4.4, -.3, paint); mark(128.2, 128.6, .3, 4.4, paint);
  for (const { u, s } of stalls()) for (let i = 0; i < 5; i++) { // each line runs back from the curb at 45 degrees
    const n0 = TAIL + (NOSE - TAIL) * i / 5, n1 = TAIL + (NOSE - TAIL) * (i + 1) / 5, x0 = u - s * (NOSE - n0), x1 = u - s * (NOSE - n1), p = (x, n) => [x, roadY(x, n) + .012, s * n]; m.quad('mark', p(x0 - .07, n0), p(x0 + .07, n0), p(x1 + .07, n1), p(x1 - .07, n1), paint, [0, 1, 0], .75 + .25 * rand());
  }

  // ---- things on the walks: each asks paths.js for a spot clear of every walking and driving path
  // real street trees from the lidar above Germain and below Prince William; illustrative between them
  const spots = [[-68, 8.6, 12.1], [-50, 8.6, 14.4], [-66, -8.6, 12], [-48, -8.6, 12], [150.5, -16, 14.6], [172, -16.4, 8.2], [151, -33.5, 12.4], [170, -40, 8.9], [175.5, .6, 12.5], [158, 34, 13.1]].flatMap(([u, n, h]) => { const p = spot('tree', u, n, .3); return p ? [[...p, h]] : []; });
  const lampAt = [];
  const poles = [];
  for (const u of [-128, -110, -92, -74, -56, -38, -14, 11, 29, 47, 65, 83, 101, 119, 135.5, 155, 172]) for (const s of [-1, 1]) {
    if (onCross(u, s) || (u === 65 && s < 0)) continue; poles.push([u + (s > 0 ? 0 : 2.5), s]);
  }
  for (const [u, s] of poles) lamp(u, s * (curb(u, s) + .5), u > -132 && u < 150);
  function lamp(u0, n0, baskets) {
    const at = spot('lamp', u0, n0, baskets ? 1 : .26, baskets ? .38 : .26); if (!at) return; const [u, n] = at; // baskets included
    const y = surface(u, n);
    m.lathe('metal', u, y, n, [[.24, 0], [.24, .12], [.17, .2], [.16, .75], [.1, .9], [.075, 1.1], [.06, 3.9], [.1, 3.95], [.1, 4.05], [.05, 4.1], [.05, 4.35], [.13, 4.42], [.17, 4.5]], black, 10);
    m.lathe('glow', u, y + 4.5, n, [[.13, 0], [.2, .1], [.235, .26], [.2, .46], [.1, .62]], [9, 6.0, 3.1], 12);
    m.lathe('metal', u, y + 5.1, n, [[.16, -.02], [.13, .06], [.05, .12], [.05, .2], [.0, .3]], black, 10);
    if (baskets) for (const e of [-1, 1]) { // arm with a hanging basket each side
      m.box('metal', Math.min(u, u + e * .62), Math.max(u, u + e * .62), y + 3.42, y + 3.46, n - .015, n + .015, black); m.box('metal', u + e * .6 - .008, u + e * .6 + .008, y + 3.05, y + 3.44, n - .008, n + .008, black);
      fine.lathe('plain', u + e * .6, y + 2.74, n, [[.05, 0], [.17, .1], [.23, .3]], lin(0x3a2b1c), 9); foliage(u + e * .6, y + 3.02, n, .33, 120, .75);
    }
    lights.push({ x: u, y: y + 4.5, z: n, power: 13, c: [1, .69, .38], soft: 1.1 });
    lampAt.push([u, y + 4.78, n]);
  }
  function foliage(x, y, z, r, count, flat = 1, size = 1) { // small leaves and flowers
    for (let i = 0; i < count; i++) {
      const a = rand() * 6.283, t = Math.acos(1 - 1.35 * rand()), R = r * (.7 + .4 * rand()); const d = [Math.cos(a) * Math.sin(t), Math.cos(t) * flat, Math.sin(a) * Math.sin(t)]; const p = [x + d[0] * R, y + d[1] * R, z + d[2] * R];
      const s = (.022 + .026 * rand()) * size, b = rand() * 6.283, U = [Math.cos(b) * s, s * .5 * (rand() - .5), Math.sin(b) * s], V = [-Math.sin(b) * s * .8, s * .8, Math.cos(b) * s * .8 * .3];
      const col = rand() < .26 ? [[.42, .025, .04], [.50, .16, .03], [.34, .05, .12], [.46, .36, .28]][i % 4] : [.035 + .04 * rand(), .075 + .06 * rand(), .02]; const n = [d[0], Math.abs(d[1]) + .3, d[2]], l = Math.hypot(...n), N = n.map((v) => v / l);
      const c = (e, f) => p.map((v, k) => v + U[k] * e + V[k] * f); fine.smooth('leafy', [c(0, -1.5), c(.8, 0), c(0, 1.5), c(-.8, 0)], [N, N, N, N], col, .55 + .45 * d[1]);
    }
  }
  // planters by the curb, benches facing the street, tree grates
  const trees = [];
  for (const s of [-1, 1]) for (const u of [20, 38, 53.5, 90, 109, 126]) if (!onCross(u, s) && !(s > 0 && u === 53.5)) { const p = spot('tree', u, s * (curb(u) + .85), .3); if (p) spots.push(p); }
  for (const [u, n, h] of spots) {
    const y = surface(u, n); trees.push([u, y, n, h || 0]);
    m.quad('metal', [u - .75, y + .012, n - .75], [u + .75, y + .012, n - .75], [u + .75, y + .012, n + .75], [u - .75, y + .012, n + .75], [.05, .045, .04], [0, 1, 0]);
    for (let k = -4; k <= 4; k++) m.quad('metal', [u - .75, y + .02, n + k * .16 - .04], [u + .75, y + .02, n + k * .16 - .04], [u + .75, y + .02, n + k * .16 + .04], [u - .75, y + .02, n + k * .16 + .04], [.12, .11, .10], [0, 1, 0]);
  }
  for (const [u, s] of [[5.8, -1], [14.6, -1], [24.5, 1], [43, 1], [56.6, -1], [76.5, -1], [79, 1], [98, 1], [113.5, -1], [123, 1], [130, -1], [57, 1], [70, 1], [-9.5, -1], [-9.5, 1], [-27, -1], [-36, 1], [-58, -1], [-60, 1], [-79, -1], [-97, -1], [-113, -1], [-127, -1], [-127, 1]]) {
    planter(u, s * (curb(u) + .7));
  }
  function planter(u0, n0) {
    const at = spot('planter', u0, n0, .56); if (!at) return; const [u, n] = at, y = surface(u, n); m.lathe('metal', u, y, n, [[.3, 0], [.42, .1], [.51, .6], [.56, .64], [.56, .72], [.46, .72], [.41, .6]], lin(0x202226), 18); foliage(u, y + .7, n, .52, 460, .85);
  }
  const wood = lin(0x6b3f22);
  for (const [u, s] of [[33.5, 1], [34, -1], [94.5, -1], [104.5, 1], [86.5, 1], [16.8, 1], [-32, -1], [-43, 1], [-73, -1], [-105, -1]]) bench(u, s * (curb(u) + .8), -s); // back to the road
  function bench(u0, n0, f) {
    const at = spot('bench', u0, n0, .88, .32); if (!at) return; const [u, n] = at, y = surface(u, n);
    for (let k = 0; k < 4; k++) fine.box('plain', u - .85, u + .85, y + .44, y + .475, n - .21 + k * .12, n - .11 + k * .12, wood);
    for (let k = 0; k < 3; k++) fine.box('plain', u - .85, u + .85, y + .58 + k * .13, y + .67 + k * .13, n + f * .27 - .02, n + f * .27 + .02, wood);
    for (const e of [-.78, .78]) { fine.box('metal', u + e - .03, u + e + .03, y, y + .46, n - .22, n + .26, black); fine.box('metal', u + e - .03, u + e + .03, y + .4, y + .98, n + f * .27 - .03, n + f * .27 + .03, black); }
  }
  // street name signs, worded like the real corners
  const signs = [];
  for (const [u, s, name] of [[-133.2, -1, 'CHARLOTTE ST'], [-133.2, 1, 'CHARLOTTE ST'], [183, -1, 'WATER ST'], [6.4, -1, 'GERMAIN ST'], [58.4, -1, 'CANTERBURY ST'], [132.6, -1, 'PRINCE WILLIAM ST'], [-6.2, 1, 'GERMAIN ST'], [132.6, 1, 'CHIPMAN HILL']]) {
    const at = spot('sign', u, s * (curb(u, s) + .5), .06); if (!at) continue; const [x, n] = at, y = surface(x, n); m.lathe('metal', x, y, n, [[.045, 0], [.045, 3.05]], black, 8);
    signs.push({ x, y: y + 2.72, z: n, name: 'KING ST', turn: 0 }, { x, y: y + 2.96, z: n, name, turn: 1 });
  }
  const garden = buildPlaces({ m, fine, lights, lamp, bench, planter, foliage, trees, rand, lampAt, city });
  return { lampAt, trees, signs, rand, garden };
}

/** Fallen leaves: thickest along the curbs and under the trees. */
export function leaves(trees, material) {
  const r = rng(9), g = new THREE.BufferGeometry();
  // a five-lobed leaf, folded a little along its middle
  const pts = [[0, -.5], [.16, -.22], [.46, -.3], [.36, -.02], [.5, .22], [.2, .2], [0, .55], [-.2, .2], [-.5, .22], [-.36, -.02], [-.46, -.3], [-.16, -.22]]; const pos = [0, .0, 0]; const idx = [];
  pts.forEach(([x, z]) => pos.push(x, .12 * Math.abs(x), z)); for (let i = 0; i < 12; i++) idx.push(0, 1 + (i + 1) % 12, 1 + i);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(13).fill([0, 1, 0]).flat(), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(13).fill([1, 1, 1, 1]).flat(), 4)); g.setIndex(idx);
  const N = 4600, mesh = new THREE.InstancedMesh(g, material, N), tint = new Float32Array(N * 3); const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const cols = [[.50, .20, .03], [.62, .33, .05], [.42, .08, .03], [.30, .13, .05], [.66, .45, .09], [.36, .20, .08]];
  for (let i = 0; i < N; i++) {
    let u, n; const k = r();
    if (k < .62) { const t = trees[Math.floor(r() * trees.length)], w = Math.max(1, t[3] / 11); u = t[0] + (r() + r() - 1) * 4.5 * w; n = t[2] + (r() + r() - 1) * 3.6 * w; }
    else if (k < .86) { u = -132 + r() * 310; const s = r() < .5 ? -1 : 1; n = s * (curb(u, s) - .05 - Math.abs(r() + r() - 1) * .8); }
    else { u = -132 + r() * 272; n = -12.5 + r() * 28; }
    const s = .075 + .075 * r(), slope = Math.atan(height(u) - height(u + 1));
    e.set((r() - .5) * .5, r() * 6.28, (r() - .5) * .5 - slope); q.setFromEuler(e); M.compose(new THREE.Vector3(u, surface(u, n) + .022, n), q, new THREE.Vector3(s, s, s)); mesh.setMatrixAt(i, M);
    const c = cols[Math.floor(r() * 6)], b = .6 + .7 * r(); tint.set(c.map((v) => v * b), i * 3);
  }
  g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3)); mesh.frustumCulled = false; return mesh;
}

/** City beyond the block: real footprints with lit windows, dark ground and the harbour. */
export function backdrop(data, material, groundMaterial, waterMaterial) {
  const p = [], n = [], w = [], idx = []; let seed = 0; const group = [];
  for (const b of data.buildings) {
    seed++; const base = b[0] / 10 - 1.5, top = b[0] / 10 + b[1] / 10, ring = []; for (let i = 3; i < b.length; i += 2) ring.push(new THREE.Vector2(b[i] / 10, b[i + 1] / 10));
    const cw = THREE.ShapeUtils.isClockWise(ring);
    // hidden behind the modelled fronts
    ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length], l = a.distanceTo(c); if (l < .4) return; let nx = (c.y - a.y) / l, nz = -(c.x - a.x) / l; if (cw) { nx = -nx; nz = -nz; }
      const k = p.length / 3; p.push(a.x, base, a.y, c.x, base, c.y, c.x, top, c.y, a.x, top, a.y);
      for (let j = 0; j < 4; j++) n.push(nx, 0, nz); w.push(0, 0, seed, l, l, 0, seed, l, l, top - base, seed, l, 0, top - base, seed, l);
      if (cw) idx.push(k, k + 1, k + 2, k, k + 2, k + 3); else idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    });
    const k = p.length / 3; ring.forEach((a) => { p.push(a.x, top, a.y); n.push(0, 1, 0); w.push(0, top - base, seed, 1); });
    for (const [a, c, d] of THREE.ShapeUtils.triangulateShape(ring, [])) idx.push(k + a, k + d, k + c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(n.map((v) => v * 127)), 3, true)); g.setAttribute('wall', new THREE.Float32BufferAttribute(w, 4)); g.setIndex(idx);
  const far = new THREE.Mesh(g, material); far.material.side = THREE.DoubleSide; group.push(far);
  const { u0, n0, step, nu, nn, h } = data.grid, gp = [], gi = [], gc = [], gn = [];
  for (let j = 0; j < nn; j++) for (let i = 0; i < nu; i++) { const u = u0 + i * step, v = n0 + j * step; const near = u > -330 && u < 345 && Math.abs(v) < 160; gp.push(u, h[j * nu + i] / 10 - (near ? (u > 175 ? 7 : 2.6) : .3), v); gc.push(.05, .05, .045, .8); gn.push(0, 1, 0); if (i < nu - 1 && j < nn - 1) { const k = j * nu + i; gi.push(k, k + nu, k + 1, k + 1, k + nu, k + nu + 1); } }
  const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); t.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3)); t.setAttribute('color', new THREE.Float32BufferAttribute(gc, 4)); t.setIndex(gi); group.push(new THREE.Mesh(t, groundMaterial));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2).translate(1500, 1.4, 0), waterMaterial); group.push(water);
  // lights along the far streets and shores
  const r = rng(3), pts = [], cl = []; for (let i = 0; i < 1500; i++) { const a = Math.floor(r() * nu * nn), i0 = a % nu, j0 = Math.floor(a / nu), y = h[a] / 10; if (y < 2) continue; const u = u0 + (i0 + r()) * step, v = n0 + (j0 + r()) * step; if (u < 400 && Math.abs(v) < 150) continue; pts.push(u, y + 6 + 3 * r(), v); cl.push(...(r() < .8 ? [1, .62, .30] : [.8, .85, 1])); }
  return { group, pts, cl };
}
