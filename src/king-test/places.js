// The two ends of King Street: King's Square (paths in the shape of the Union Jack, the 1908 bandstand
// with its copper roof) and the open ground at the head of Market Slip. The bandstand's outline and
// height, the trees in the square and the island tree come from the lidar and the City's map data; lamps, benches,
// railings and paving patterns are illustrative.
import { lin } from './mesher.js';
import { height, WALK, SQUARE, WEST } from './layout.js';
import { spot, SQUARE_WALKS, WATER_ST } from './paths.js';
import { buildPlaza } from './plaza.js';

const black = lin(0x15171a), grass = [.50, .98, .30], grey = [1, 1, 1], copper = lin(0x5f8f7c), iron = lin(0x24433c), cream = lin(0xe6d9bd);
// treetops in King's Square: [u, n, height]
const TREES = [[-240, -56, 17.5], [-226, -52, 17], [-192, -50, 16.2], [-164, -46, 21], [-264, -36, 17.2], [-244, -36, 21], [-155, -36, 20], [-232, -30, 18.7], [-155.5, -27, 18], [-213, -24, 20], [-178, -24, 13.5], [-268, -18, 15.2], [-156, -7, 15.5], [-269, -6, 15.5], [-172, 5, 21], [-263, 10, 12.9], [-224, 16, 10.5], [-177, 22, 11.2], [-206, 22, 20], [-267, 26, 15.9], [-254, 29, 11.6], [-238, 28, 19.2], [-156, 28, 19.5], [-166, 32, 19], [-264, 40, 18.4], [-219, 43, 20], [-200, 42, 16.8], [-260, 51, 18], [-226, 52, 20], [-192, 52, 14.6], [-167, 52, 13.8]];

export function buildPlaces({ m, fine, lights, lamp, bench, planter, foliage, trees, rand, lampAt, city }) {
  const top = (u, lift = 0) => height(u) + WALK + lift;
  /** Level-across slab from u0 to u1, following the hill. */
  const slab = (mat, u0, u1, n0, n1, col, lift = 0, du = 4, dn = 6) => {
    const a = Math.ceil((u1 - u0) / du), b = Math.ceil((n1 - n0) / dn);
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const p = u0 + (u1 - u0) * i / a, q = u0 + (u1 - u0) * (i + 1) / a, s = n0 + (n1 - n0) * j / b, t = n0 + (n1 - n0) * (j + 1) / b; m.quad(mat, [p, height(p) + lift, s], [q, height(q) + lift, s], [q, height(q) + lift, t], [p, height(p) + lift, t], col, [0, 1, 0]); }
  };
  const curbU = (u, n0, n1, out) => { for (let n = n0; n < n1; n += 4) { const e = Math.min(n1, n + 4); m.quad('stone', [u, height(u) - .1, n], [u, height(u) - .1, e], [u, top(u), e], [u, top(u), n], [.82, .84, .87], [out, 0, 0]); } };
  const curbN = (n, u0, u1, out) => { for (let u = u0; u < u1; u += 4) { const v = Math.min(u1, u + 4); m.quad('stone', [u, height(u) - .1, n], [v, height(v) - .1, n], [v, top(v), n], [u, top(u), n], [.82, .84, .87], [0, 0, out]); } };

  // ---- King's Square
  const { u0, u1, n: N, bu, bn } = SQUARE;
  slab('grass', u0, u1, -N, N, grass, WALK);
  slab('walk', u1, -145.6, -N - 2.4, N + 2.4, grey, WALK); slab('walk', u0 - 2.4, u0, -N - 2.4, N + 2.4, grey, WALK);
  for (const s of [-1, 1]) {
    slab('walk', u0, u1, s > 0 ? N : -N - 2.4, s > 0 ? N + 2.4 : -N, grey, WALK); curbN(s * (N + 2.4), u0 - 2.4, -145.6, s);
    slab('asphalt', -285, -145.6, s > 0 ? N + 2.4 : -N - 11.4, s > 0 ? N + 11.4 : -N - 2.4, grey);
    slab('walk', -285, -145.6, s > 0 ? N + 11.4 : -N - 20, s > 0 ? N + 20 : -N - 11.4, grey, WALK); curbN(s * (N + 11.4), -285, -145.6, -s);
  }
  slab('asphalt', -283, u0 - 2.4, -90, 90, grey); slab('walk', -289, -283, -90, 90, grey, WALK); curbU(-145.6, -N - 2.4, N + 2.4, 1); curbU(u0 - 2.4, -N - 2.4, N + 2.4, -1); curbU(-283, -90, 90, 1);
  const path = (a, b, c, d, w = 1.7) => { // paved walk with a brick edge
    const L = Math.hypot(c - a, d - b), k = Math.ceil(L / 3), x = (c - a) / L, z = (d - b) / L;
    for (let i = 0; i < k; i++) for (const [mat, p, q, lift] of [['walk', -w, w, .035], ['paver', -w - .35, -w, .04], ['paver', w, w + .35, .04]]) {
      const P = (t, o) => { const u = a + x * L * t - z * o, n = b + z * L * t + x * o; return [u, top(u, lift), n]; };
      m.quad(mat, P(i / k, p), P((i + 1) / k, p), P((i + 1) / k, q), P(i / k, q), grey, [0, 1, 0]);
    }
  };
  const planted = TREES.flatMap(([u, n, h]) => { const p = spot('tree', u, n, .45); return p ? [[...p, h]] : []; }), beds = []; for (const t of [65, 115, 245, 295]) { const a = t * Math.PI / 180, p = spot('bed', bu + Math.cos(a) * 13.6, bn + Math.sin(a) * 13.6, 1.76); if (p) beds.push(p); }
  for (const [a, b] of SQUARE_WALKS) { const l = Math.hypot(a - bu, b - bn), x = (a - bu) / l, z = (b - bn) / l; path(bu + x * 9, bn + z * 9, a, b); for (const t of [.36, .62, .88]) { const p = bu + x * l * t - z * 2.5, q = bn + z * l * t + x * 2.5; lamp(p, q, false); if (t > .4 && rand() < .7) bench(bu + x * l * (t - .1) + z * 2.7, bn + z * l * (t - .1) - x * 2.7, z * -1 > 0 ? 1 : -1); } }
  for (let i = 0; i < 40; i++) { // round the bandstand
    const A = i / 40 * Math.PI * 2, B = (i + 1) / 40 * Math.PI * 2, P = (t, r) => { const u = bu + Math.cos(t) * r, n = bn + Math.sin(t) * r; return [u, top(u, .055), n]; };
    for (const [r, R] of [[0, 4], [4, 7], [7, 10.2]]) m.quad(R > 9 ? 'paver' : 'walk', P(A, r), P(B, r), P(B, R), P(A, R), grey, [0, 1, 0]);
  }
  bandstand();
  for (const [u, n, h] of planted) trees.push([u, top(u), n, h]);
  for (const [u, n] of beds) { m.lathe('stone', u, top(u), n, [[1.7, 0], [1.75, .4], [1.55, .42], [1.5, .34]], [.8, .78, .74], 20); foliage(u, top(u) + .3, n, 1.42, 900, .42, 2.4); }

  function bandstand() {
    const y = top(bu, .05), R = 4.85, H = 10.1, ang = (i) => (i + .5) * Math.PI / 4, P = (i, r, h) => [bu + Math.cos(ang(i)) * r, y + h, bn + Math.sin(ang(i)) * r];
    const ring = (mat, rows) => { for (let k = 1; k < rows.length; k++) for (let i = 0; i < 8; i++) { const [r, h] = rows[k - 1], [s, t, c] = rows[k], a = ang(i) + Math.PI / 8, o = [Math.cos(a) * (t - h), -(s - r), Math.sin(a) * (t - h)]; if (r + s > .02) m.quad(mat, P(i, Math.max(r, .01), h), P(i + 1, Math.max(r, .01), h), P(i + 1, Math.max(s, .01), t), P(i, Math.max(s, .01), t), c, o, o[1] < 0 ? .6 : 1); } };
    ring('stone', [[R + .5, -.3], [R + .5, .2, [.8, .78, .74]], [R + .2, .2, [.8, .78, .74]], [R + .2, .4, [.8, .78, .74]], [0, .4, [.8, .78, .74]]]);
    ring('paint', [[0, 3.55], [R - .1, 3.55, cream], [R + .05, 3.7, iron], [R + .05, 4.0, iron], [R - .1, 4.05, iron], [0, 4.05, cream]]);
    ring('paint', [[0, 7.3], [R + .2, 7.2, cream], [R + .25, 7.45, iron]]);
    ring('metal', [[R + .25, 7.45], [R * .84, 7.72, copper], [R * .66, 8.3, copper], [R * .42, 9.15, copper], [R * .22, 9.7, copper], [R * .07, 9.95, copper], [.01, H, copper]]);
    m.lathe('metal', bu, y + H - .1, bn, [[.06, 0], [.2, .15], [.05, .3], [.04, .8]], [.7, .5, .2], 8);
    for (let i = 0; i < 8; i++) {
      const p = P(i, R - .25, 0), q = P(i + 1, R - .25, 0), c = [(p[0] + q[0]) / 2, (p[2] + q[2]) / 2];
      m.lathe('metal', p[0], y, p[2], [[.2, .4], [.2, .6], [.11, .7], [.09, 3.3], [.2, 3.5]], iron, 10); m.lathe('metal', p[0], y, p[2], [[.12, 4.05], [.08, 4.2], [.07, 7], [.17, 7.2]], iron, 10);
      const bar = (h, w) => { const o = [Math.cos(ang(i) + Math.PI / 8), 0, Math.sin(ang(i) + Math.PI / 8)]; for (const f of [1, -1]) m.quad('metal', [p[0] + o[0] * .02 * f, y + h, p[2] + o[2] * .02 * f], [q[0] + o[0] * .02 * f, y + h, q[2] + o[2] * .02 * f], [q[0] + o[0] * .02 * f, y + h + w, q[2] + o[2] * .02 * f], [p[0] + o[0] * .02 * f, y + h + w, p[2] + o[2] * .02 * f], iron, o.map((v) => v * f)); };
      bar(4.22, .05); bar(5.05, .07); bar(3.05, .06); bar(3.42, .1); bar(6.7, .06); bar(7.05, .1);
      for (let k = 1; k < 16; k++) { const t = k / 16, a = p[0] + (q[0] - p[0]) * t, b = p[2] + (q[2] - p[2]) * t; fine.box('metal', a - .012, a + .012, y + 4.24, y + 5.08, b - .012, b + .012, iron); }
      for (let k = 0; k < 7; k++) { const t = (k + .5) / 7, a = p[0] + (q[0] - p[0]) * t, b = p[2] + (q[2] - p[2]) * t; for (const h of [3.36, 7.08]) m.lathe('glow', a, y + h, b, [[.0, 0], [.05, .05], [.0, .1]], [7, 4.8, 2.4], 6); } // strings of bulbs under each edge
      if (i % 2) { fine.lathe('plain', c[0], y + 2.3, c[1], [[.05, 0], [.2, .12], [.26, .32]], lin(0x3a2b1c), 9); foliage(c[0], y + 2.62, c[1], .36, 120, .75); m.box('metal', c[0] - .01, c[0] + .01, y + 2.6, y + 3.4, c[1] - .01, c[1] + .01, black); }
      lights.push({ x: c[0], y: y + 3.1, z: c[1], power: 3.2, c: [1, .7, .4], soft: 1 }, { x: c[0], y: y + 6.8, z: c[1], power: 2.6, c: [1, .7, .4], soft: 1 });
    }
  }

  // ---- Water Street's bend to the north and the ground around it
  const line = WATER_ST;
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 3; k++) {
    const f = (j) => { const [a, b] = line[Math.max(0, j - 1)], [c, d] = line[Math.min(line.length - 1, j + 1)], l = Math.hypot(c - a, d - b); return [-(d - b) / l, (c - a) / l]; }, [p, q] = [line[i], line[i + 1]], P = f(i), Q = f(i + 1), w = (t) => -6 + 12 * t / 3;
    const at = (o, v, t) => [o[0] + v[0] * w(t), height(o[0]) + .02, o[1] + v[1] * w(t)]; m.quad('asphalt', at(p, P, k), at(q, Q, k), at(q, Q, k + 1), at(p, P, k + 1), grey, [0, 1, 0]);
  }
  slab('walk', 184, 195, 11.5, 45, grey, -.02); // levels with the road where it bends
  if (city) slab('asphalt', 195, 322, -110, WEST.south, grey, -.02); slab('walk', 143, 184, -48.5, -44, grey, WALK);

  // ---- the head of Market Slip: the gathering space with its stage, planting, patios and tidal steps
  const E = WEST.edge, south = city ? WEST.south : WEST.plaza, ey = top(E); // inside the map, the map's own ground carries on past the gathering space
  slab('walk', 195, E, south, 11, grey, WALK); slab('walk', 207, E, 11, 31, grey, WALK); slab('walk', 195, 207, 11, 27, grey, -.03); curbU(195, south, 11, -1); curbU(207, 11, 31, -1); curbU(184, 11.5, 45, 1);
  for (let u = 195; u < 207; u += 3) m.quad('stone', [u, height(u) - .1, 11], [u + 3, height(u + 3) - .1, 11], [u + 3, top(u + 3), 11], [u, top(u), 11], [.82, .84, .87], [0, 0, 1]); // the curb where Water Street bends away
  for (let n = south; n < 30; n += 4) m.quad('cast', [E, -1, n], [E, -1, Math.min(30, n + 4)], [E, ey, Math.min(30, n + 4)], [E, ey, n], [.7, .68, .64], [1, 0, 0]);
  for (let u = E; u < (city ? 400 : 358); u += 6) { // the walk past the restaurants; the south wharf
    for (const [a, b, mat, col] of [[14, 31, 'walk', grey], [-62, -30, 'cast', [.8, .78, .74]]]) { if (a < 0 && !city) continue; m.quad(mat, [u, ey, a], [u + 6, ey, a], [u + 6, ey, b], [u, ey, b], col, [0, 1, 0]); const s = a > 0 ? a : b, o = a > 0 ? -1 : 1; m.quad('cast', [u, -1, s], [u + 6, -1, s], [u + 6, ey, s], [u, ey, s], [.62, .60, .56], [0, 0, o]); }
    if (u > 325 && u % 18 < 6) { m.lathe('metal', u, ey, 15, [[.12, 0], [.06, .3], [.05, 3.9]], black, 8); m.lathe('glow', u, ey + 3.9, 15, [[.1, 0], [.2, .2], [.1, .5]], [9, 6, 3.1], 10); lampAt.push([u, ey + 4.15, 15]); }
  }
  if (city) for (const u of [222, 262, 302]) lamp(u, -42, false);
  for (const [u, n] of [[176, -3.0], [163, .5]]) planter(u, n);
  // strings of bulbs and a few tables outside the west warehouses
  for (let i = 0; i <= 4; i++) { const s = 7.5, u = 326 + s * i, base = (x) => top(Math.min(x, 355)); m.lathe('metal', u, base(u), 19.6, [[.05, 0], [.04, 3.7]], black, 6); if (i < 4) for (let j = 1; j < 12; j++) { const t = j / 12, x = u + s * t, y = base(x) + 3.6 - 1.6 * t * (1 - t); m.box('glow', x - .035, x + .035, y - .05, y + .03, 19.565, 19.635, [6, 3.7, 1.5]); } }
  for (let i = 0; i < 4; i++) {
    const u = 329.5 + i * 7.5, n = 21.6, y = top(u), c = [lin(0x1e4a3a), lin(0xd8c8a4)][i % 2];
    m.lathe('metal', u, y, n, [[.3, 0], [.3, .05], [.03, .08], [.03, 2.55]], black, 8); m.lathe('cloth', u, y + 2.05, n, [[1.45, 0], [1.4, .1], [.05, .62]], c, 8); m.lathe('plain', u, y + .72, n, [[.5, 0], [.5, .04], [.01, .04]], lin(0x6b3f22), 12);
    for (const a of [.6, 2.7, 4.4]) { const x = u + Math.cos(a) * .95, z = n + Math.sin(a) * .95; fine.box('plain', x - .2, x + .2, y + .43, y + .47, z - .2, z + .2, lin(0x4a2c18)); for (const [e, g] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) fine.box('metal', x + e * .17 - .015, x + e * .17 + .015, y, y + .45, z + g * .17 - .015, z + g * .17 + .015, black); }
    m.lathe('glow', u, y + .77, n, [[.03, 0], [.045, .06], [.02, .13]], [5, 3, 1.2], 6); lights.push({ x: u, y: y + 1.6, z: n, power: 1.1, c: [1, .62, .3], soft: .6 });
  }
  return buildPlaza({ m, lights, lamp, trees });
}
