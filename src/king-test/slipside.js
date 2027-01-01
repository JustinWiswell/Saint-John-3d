// Prince William down to Market Slip: the merchants at 12-18 King, the Market Square corner, and the
// brick warehouses rebuilt after the 1877 fire along the slip's north side. Outlines and roof
// heights are from the City's map and the lidar. 12-14 King follows its register entry; window
// patterns, colours and shopfronts elsewhere are estimates.
import { Wall, lin } from './mesher.js';
import { height, WALK } from './layout.js';
import { PATIO } from './plaza.js';

const sand = [1.0, .93, .82], pale = [1.18, 1.14, 1.06], brown = [.74, .60, .47], red = [1, .92, .9], dark = [.62, .55, .55], buff = [1.35, 1.35, 1.2], rose = [1.12, .82, .72], white = [1.75, 1.7, 1.6];
const iron = lin(0x23262a), green = lin(0x1f3b31), cream = lin(0xd9ccb0), wine = lin(0x4a1a1c), navy = lin(0x1c2a3f), black = lin(0x141414), slate = lin(0x3d3e44);

export function buildMerchants(k) {
  const { m, upper, shop, cornice, shell, floors, south } = k;
  { // 16-18 King, the Clinch Building
    const a = 94, b = 103, w = south(a, b), L = w.length, y = height(a) + 5, roof = 29.3, h = (roof - 1.2 - y) / 3;
    shop(w, 0, L, y, { col: green, sign: green, trim: cream, awning: [...lin(0x1e4a3a), 1], door: 4 });
    upper(w, 0, L, 4, floors(y, [['seg', 1], ['seg', 1], ['round', 0]].map(([arch, bars]) => ({ h, glass: h * .52, sill: h * .2, arch, wide: .54, bars }))), { mat: 'brick', col: rose, trim: sand, frame: lin(0xcfc6b2) });
    for (const f of [1, 2]) w.block('stone', 0, L, y + f * h - .08, y + f * h + .1, 0, .12, sand); w.panel('brick', 0, L, roof - 1.2, roof, 0, rose); cornice(w, 0, L, roof - 1.25, lin(0x4f4638), { h: 1.3, d: .8 }); shell(a, b, -46, -13.1, roof, 'brick', rose, y);
  }
  { // 12-14 King, the Commercial Palace: red brick with white enamelled brick, round lights over the third floor
    const a = 103, b = 112, w = south(a, b), L = w.length, y = height(a) + 5, roof = 28.4, h = (roof - 1.1 - y) / 3;
    shop(w, 0, L / 2, y, { col: wine, sign: wine, trim: cream, door: 1.2 }); shop(w, L / 2, L, y, { col: wine, sign: wine, trim: cream, door: 3.1 });
    for (const x of [L * .25 - .8, L * .25 + .8, L * .75 - .8, L * .75 + .8]) { const p = w.at(x, 0, .16), g = height(p[0]) + .12; m.lathe('stone', p[0], g, p[2], [[.2, 0], [.2, .25], [.14, .32], [.12, 2.9], [.2, 3.05], [.22, 3.2]], pale, 12); }
    upper(w, 0, L, 4, floors(y, [{ h, glass: h * .44, sill: h * .2, arch: 'round', wide: .52, bars: 1 }, { h, glass: h * .36, sill: h * .16, arch: 'round', wide: .52, bars: 1 }, { h, glass: h * .44, sill: h * .2, arch: 'round', wide: .52, bars: 1, key: true }]), { mat: 'brick', col: red, trim: white, frame: lin(0x2d2018) });
    for (let i = 0; i < 4; i++) { const c = L * (i + .5) / 4, q = y + h * 1.93; for (let j = 0; j < 14; j++) { const A = j / 14 * 6.283, B = (j + 1) / 14 * 6.283, P = (t, r, d) => w.at(c + Math.cos(t) * r, q + Math.sin(t) * r, d); m.quad('stone', P(A, .22, .06), P(B, .22, .06), P(B, .34, .06), P(A, .34, .06), white, w.O); m.quad('paint', w.at(c, q, .05), w.at(c, q, .05), P(B, .23, .05), P(A, .23, .05), [.5, .32, .14], w.O); } }
    for (const f of [.12, .97, 2.12, 2.9]) for (let i = 0; i < 18; i++) { const x = L * (i + .2) / 18; w.block('stone', x, x + .22, y + f * h, y + f * h + .12, 0, .03, white); }
    for (const x of [0, L / 2 - .22, L - .44]) w.block('brick', x, x + .44, y, roof - 1, 0, .16, red);
    w.panel('brick', 0, L, roof - 1.1, roof, 0, red); cornice(w, 0, L, roof - 1.15, lin(0x5a4634), { h: 1.2, d: .75, gap: .9 }); shell(a, b, -46, -13.1, roof, 'brick', red, y);
  }
}

export function buildSlip(k) {
  const { m, signs, upper, shop, cornice, floors, shopLight, seedOf } = k;
  const plain = (a, b, mat, col, y0, y1) => m.quad(mat, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col, [-(b[1] - a[1]), 0, b[0] - a[0]]);
  const roofOf = (u0, u1, z0, z1, y) => m.quad('roof', [u0, y, z0], [u1, y, z0], [u1, y, z1], [u0, y, z1], slate, [0, 1, 0]);

  // ---- the Market Square corner opposite Prince William: a low wing, a brick middle, and the arched stone corner
  {
    const w = new Wall(m, [147.6, 45], [1, 0], [0, -1], 8.6), y = height(152) + 7.3; shop(w, 0, 8.6, height(152) + 4.8, { col: iron, trim: lin(0x9a8f7c), frame: black }); w.panel('brick', 0, 8.6, height(152) + 4.8, y, 0, rose); w.moulding('stone', 0, 8.6, y - .3, [[0, 0], [.2, .1], [.25, .3], [0, .4]], pale); roofOf(147.6, 156.2, 45, 70, y); plain([156.2, 45], [156.2, 60], 'brick', rose, 6, y); plain([147.6, 45], [147.6, 70], 'brick', rose, 6, y);
    const c = new Wall(m, [158.8, 42], [1, 0], [0, -1], 16.3), g = height(162) + 4.9, r = 24.1, h = (r - 1.2 - g) / 3; for (let i = 0; i < 3; i++) shop(c, 16.3 * i / 3, 16.3 * (i + 1) / 3, g, { col: [navy, iron, wine][i], sign: [navy, iron, wine][i], trim: cream });
    upper(c, 0, 16.3, 6, floors(g, [0, 1, 2].map((i) => ({ h, glass: h * .54, sill: h * .2, arch: i === 2 ? 'round' : 'seg', wide: .56, bars: 1 }))), { mat: 'brick', col: red, trim: sand, frame: lin(0x2d2018) }); cornice(c, 0, 16.3, r - 1.25, sand, { h: 1.3, d: .7 }); roofOf(158.8, 175.1, 42, 72, r); for (const u of [158.8, 175.1]) plain([u, 42], [u, 72], 'brick', red, 6, r);
    // three straight stretches turn the stone corner toward St. Patrick Street
    const pts = [[178, 45], [194, 45], [203.6, 49], [211.2, 57.6], [218.6, 68.8]], y2 = 25.2, f0 = height(190) + WALK + .05, a1 = f0 + 5.6;
    for (let i = 0; i < 4; i++) {
      const [p, q] = [pts[i], pts[i + 1]], L = Math.hypot(q[0] - p[0], q[1] - p[1]), d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], w = new Wall(m, p, d, [d[1], -d[0]], L), n = Math.round(L / 3.4), bw = L / n; w.panel('stone', 0, L, f0 - 2, f0, 0, brown);
      for (let j = 0; j < n; j++) { const c = bw * (j + .5); w.opening(bw * j, bw * (j + 1), f0, a1, { a: c - 1.15, b: c + 1.15, s: f0 + .4, t: a1 - 2.0, arch: 'round', mat: 'stone', col: sand, trim: pale, band: .28, key: true, deep: .5, frame: iron, bars: [c - .4, c + .4], rails: [a1 - 2.0], room: { x: bw * j, y: f0, w: bw, h: 5.4 }, kind: [1, seedOf() * 1.3, 7] }); shopLight(w, c, f0 + 2, .3, 4.4); }
      w.moulding('stone', 0, L, a1 - .1, [[0, 0], [.2, .08], [.3, .24], [.3, .36], [0, .44]], pale);
      upper(w, 0, L, n, floors(a1 + .3, [0, 1, 2].map((t) => ({ h: (y2 - 1.4 - a1) / 3, glass: 1.9, sill: .9, arch: t === 2 ? 'round' : 'flat', wide: .56, bars: 1 }))), { mat: 'stone', col: sand, trim: pale, frame: iron }); cornice(w, 0, L, y2 - 1.45, pale, { h: 1.5, d: .8, mat: 'stone', gap: 1.0 });
    }
    for (let i = 1; i < 4; i++) m.quad('roof', [178, y2, 45], [pts[i][0], y2, pts[i][1]], [pts[i + 1][0], y2, pts[i + 1][1]], [178, y2, 76], slate, [0, 1, 0]); plain([178, 45], [178, 76], 'stone', sand, 6, y2); const sw = new Wall(m, pts[0], [1, 0], [0, -1], 16); signs.push({ wall: sw, x: 8, y: a1 + .02, h: .5, text: '1 MARKET SQUARE', lit: true, out: .34 });
  }

  // ---- the seven warehouses, 30 m north of the slip's middle
  const looks = [ // width, roof, storeys above the shops, bays, colour, arches, cornice
    [16, 18.6, 3, 5, red, ['seg', 'seg', 'round'], cream], [15, 20.2, 3, 5, rose, ['seg', 'seg', 'seg'], lin(0x4f4638)], [13.5, 19.2, 3, 4, dark, ['round', 'seg', 'seg'], sand], [14.5, 21.4, 3, 5, [.95, .8, .76], ['flat', 'seg', 'round'], lin(0x37503f)], [15.5, 20.4, 3, 5, buff, ['seg', 'seg', 'round'], lin(0x5a4634)], [14, 21.6, 3, 5, red, ['round', 'round', 'round'], cream], [14.5, 19.6, 3, 5, rose, ['seg', 'flat', 'seg'], iron]];
  let u = 236.5; const shops = [wine, green, navy, iron, lin(0x6a4a1c), green, wine], names = ['', 'MARKET SQUARE', '', '', '', '', ''];
  // the bars on the Market Square boardwalk (marketsquaresj.com, Dec 2026); their order, from Water Street, is from the
  // map pins on discoversaintjohn.com and opentable.ca, with Grannan's in the one front left over
  const bars = ['LEMONGRASS', 'PEPPERS PUB', 'GRANNAN’S', 'SAINT JOHN ALE HOUSE', 'THE COUNTRY CLUB', '', ''], paint = [green, wine, navy, black, lin(0x24402f), iron, wine];
  looks.forEach(([W, roof, fl, bays, col, arch, corn], i) => {
    if (i === 4) u = 314; // the glazed entrance stands back between the two groups
    const w = new Wall(m, [u, 29.7], [1, 0], [0, -1], W), y = height(u) + 4.7, h = (roof - 1.2 - y) / fl;
    for (let s = 0; s < 2; s++) shop(w, W * s / 2, W * (s + 1) / 2, y, { bar: true, col: paint[i], sign: paint[i], trim: cream, awning: null, door: 1.2 + s * 3 });
    upper(w, 0, W, bays, floors(y, arch.map((a, j) => ({ h, glass: h * .52, sill: h * .2, arch: a, wide: .54, bars: j < 2 }))), { mat: 'brick', col, trim: i % 3 === 1 ? pale : sand, frame: i % 2 ? lin(0xcfc6b2) : lin(0x2d2018) }); if (i % 2) for (const f of [1, 2]) w.block('stone', 0, W, y + f * h - .08, y + f * h + .08, 0, .11, sand);
    w.panel('brick', 0, W, roof - 1.2, roof, 0, col); cornice(w, 0, W, roof - 1.25, corn, { h: 1.3, d: .75 }); roofOf(u, u + W, 29.7, 46, roof); plain([u, 29.7], [u, 46], 'brick', col, 3, roof); plain([u + W, 46], [u + W, 29.7], 'brick', col, 3, roof); plain([u, 46], [u + W, 46], 'brick', col, 3, roof);
    if (i < 4) { const p = new Wall(m, [u, PATIO.n], [1, 0], [0, -1], W), c = W / 2, y1 = height(u + c) + PATIO.sign, half = bars[i].length * .24 + .5; p.block('paint', c - half, c + half, y1 - .42, y1 + .42, 0, .1, paint[i]); signs.push({ wall: p, x: c, y: y1, h: .62, text: bars[i], lit: true, out: .13 }); } // over the front edge of its glass patio
    else if (bars[i]) signs.push({ wall: w, x: W / 2, y: y - .72, h: .62, text: bars[i], lit: true, out: .13 });
    if (names[i]) signs.push({ wall: w, x: W / 2, y: y + h - .02, h: .6, text: names[i], lit: true, out: .2 }); u += W;
  });
  { // the row's end wall, facing Water Street
    const w = new Wall(m, [236.45, 29.7], [0, 1], [-1, 0], 16.3), y = height(236) + 1.2; upper(w, 0, 16.3, 5, floors(y, [0, 1, 2, 3].map((i) => ({ h: 3.6, glass: 1.8, sill: 1.1, arch: i > 2 ? 'round' : 'seg', wide: .42, bars: 1 }))), { mat: 'brick', col: red, trim: sand, frame: lin(0x2d2018) }); w.panel('brick', 0, 16.3, y - 3, y, 0, red); w.panel('brick', 0, 16.3, y + 14.4 - 3.0, 18.6, -.02, red);
  }
  { // glazed entrance hall between them
    const x0 = 236.5 + 59, w = new Wall(m, [x0, 40], [1, 0], [0, -1], 314 - x0), L = w.length, g = height(300) + WALK, n = 7; for (let f = 0; f < 4; f++) for (let i = 0; i < n; i++) { const a = L * i / n, b = L * (i + 1) / n, s = g + f * 3.4, t = s + 3.4; m.glass(w.at(a, s), w.at(b, s), w.at(b, t), w.at(a, t), w.O, [[a, f ? .4 : 0, L, 3.8], [b, f ? .4 : 0, L, 3.8], [b, 3.6, L, 3.8], [a, 3.6, L, 3.8]], [1, 44.4 + f, 10]); w.block('metal', a - .05, a + .05, s, t, 0, .14, iron); w.block('metal', a, b, t - .06, t + .06, 0, .16, iron); } w.block('cast', 0, L, g + 13.6, g + 14.6, -.2, .4, pale); shopLight(w, L / 2, g + 2.5, .5, 16, [1, .84, .64]); m.quad('walk', [x0, g, 29], [314, g, 29], [314, g, 40], [x0, g, 40], [1, 1, 1], [0, 1, 0]); roofOf(x0, 314, 40, 46, g + 14.6);
  }

  // ---- south of the island: the pavilion, and the pale stone former bank across from it
  {
    const w = new Wall(m, [158.4, -24], [1, 0], [0, 1], 9.2), g = height(163) + WALK, r = g + 5.2; w.panel('brick', 0, 9.2, g - 2, g, 0, brown); for (const [q, len] of [[w, 9.2], [new Wall(m, [167.6, -37], [0, 1], [1, 0], 13), 13], [new Wall(m, [158.4, -37], [0, 1], [-1, 0], 13), 13]]) { const n = Math.round(len / 1.9), s = len / n; for (let i = 0; i < n; i++) { m.glass(q.at(s * i, g + .3), q.at(s * (i + 1), g + .3), q.at(s * (i + 1), r - .9), q.at(s * i, r - .9), q.O, [[s * i, .3, len, 4.3], [s * (i + 1), .3, len, 4.3], [s * (i + 1), 4.2, len, 4.3], [s * i, 4.2, len, 4.3]], [1, 21.3, 6]); q.block('metal', s * i - .05, s * i + .05, g, r - .9, 0, .12, iron); } q.block('cast', 0, len, g - .5, g + .3, -.1, .08, brown); q.block('cast', -.5, len + .5, r - .9, r, -.2, .7, pale); shopLight(q, len / 2, g + 2, .3, 6); } roofOf(157.8, 168.2, -37, -23.4, r);
    const b = new Wall(m, [149, -46], [1, 0], [0, 1], 27.4), f = height(165) + 1.1, t = f + 9.4, n = 7, bw = 27.4 / n; b.block('cast', 0, 27.4, f - 3, f, -.3, .3, brown); for (let i = 0; i < n; i++) { const c = bw * (i + .5); b.opening(bw * i, bw * (i + 1), f, t, { a: c - .95, b: c + .95, s: f + .9, t: t - 1.7, arch: 'flat', mat: 'cast', col: pale, trim: white.map((v) => v * .8), band: .16, sill: true, deep: .45, frame: iron, rails: [f + 3.4, f + 5.6], bars: [c], room: { x: bw * i, y: f, w: bw, h: 9 }, kind: [0, seedOf() + .2, 6] }); }
    for (let i = 0; i <= n; i++) { const x = Math.min(26.7, Math.max(0, bw * i - .35)); b.block('cast', x, x + .7, f, t - .7, 0, .3, pale); } b.block('cast', -.1, 27.5, t - .7, t + .9, -.3, .5, pale); b.moulding('cast', -.1, 27.5, t + .9, [[.5, 0], [.8, .1], [.85, .4], [0, .5]], pale); roofOf(149, 176.4, -70, -46, t + .9); for (const u of [149, 176.4]) plain([u, -70], [u, -46], 'cast', pale, 4, t + .9);
  }
}
