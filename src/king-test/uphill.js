// Germain Street up to King's Square, and the fronts around Market Slip. Widths are the lot lines and
// heights the lidar roofs. What the Canadian Register of Historic Places says about 12-14, 44, 46-52,
// 56, 58, 68 and 84-88 King Street is followed; everything else on the fronts is an estimate.
import { Wall, lin } from './mesher.js';
import { height, SOUTH, NORTH_UP as NORTH, WALK } from './layout.js';

const sand = [1.0, .93, .82], pale = [1.18, 1.14, 1.06], brown = [.74, .60, .47], red = [1, .92, .9], dark = [.62, .55, .55], buff = [1.35, 1.35, 1.2], rose = [1.12, .82, .72];
const iron = lin(0x23262a), green = lin(0x1f3b31), cream = lin(0xd9ccb0), wine = lin(0x4a1a1c), navy = lin(0x1c2a3f), black = lin(0x141414), slate = lin(0x3d3e44), white = [1.7, 1.66, 1.56], grey = [.94, .95, .96], ash = [1.2, 1.2, 1.19];

export function buildUphill(k) {
  const { m, signs, upper, shop, cornice, shell, floors, south, shopLight, lights, streetAt, awning, seedOf } = k;
  const northUp = (a, b) => new Wall(m, [a, NORTH], [1, 0], [0, -1], b - a);
  const up = (u, h) => height(u) + h; const aw = (hex) => [...lin(hex), 1];
  /** An ordinary commercial front: shops, then rows of windows, then a cornice at the lidar roof. */
  function front(w, a, b, o) {
    const L = w.length, y = up((a + b) / 2, o.shop ?? 4.7), roof = o.roof, body = roof - y - (o.cap ?? 1.2), h = body / o.floors, n = o.shops ?? 1, back = w.out[1] > 0 ? [-42, SOUTH] : [NORTH, 46.5];
    for (let i = 0; i < n; i++) shop(w, L * i / n, L * (i + 1) / n, y, { col: o.shopCol?.[i] || iron, sign: o.shopCol?.[i], trim: o.shopTrim || cream, awning: o.awnings?.[i] || null, door: o.doors?.[i], frame: black, ...o.front });
    const st = { mat: o.mat || 'brick', col: o.col || red, trim: o.trim === undefined ? sand : o.trim, frame: o.frame || lin(0x2d2018) };
    upper(w, 0, L, o.bays, floors(y, Array.from({ length: o.floors }, (_, i) => ({ h, glass: h * (o.glass ?? .54), sill: h * .2, arch: Array.isArray(o.arch) ? o.arch[i] : o.arch || 'seg', wide: o.wide || .54, bars: o.bars && i < o.bars, trim: st.trim === null ? null : undefined }))), st);
    const top = y + body; w.panel(st.mat, 0, L, top, roof, 0, st.col);
    if (o.cap !== 0) cornice(w, 0, L, top - .05, o.cornice || cream, { h: (o.cap ?? 1.2) + .1, d: o.deep ?? .7, gap: o.gap ?? 1.1, ...o.capping });
    if (o.quoins) for (const x of [0, ...(o.quoins > 2 ? [L / 2 - .28] : []), L - .56]) for (let q = 0; y + q * .42 < top - .3; q++) w.block('stone', x + (q % 2 ? .08 : 0), x + (q % 2 ? .48 : .56), y + q * .42 + .02, y + q * .42 + .38, 0, .09, o.quoinCol || sand);
    for (const f of o.bands || []) w.block('stone', 0, L, y + f * h - .08, y + f * h + .1, 0, .12, st.trim || sand);
    shell(a, b, Math.min(...back), Math.max(...back), roof, st.mat, st.col, y, o.sides || []);
    return { L, y, h, top, roof };
  }

  // ======== south side, Germain to Charlotte
  { // 44 King, the bank: two tall storeys, big Corinthian columns, all grey stone (Justin), emblems under bracketed ledges
    const a = -20.9, b = -7.5, w = south(a, b), L = w.length, f = up(b, .55) + .35, roof = 31.2, low = up(b, -1), n = 5, bw = L / n, y2 = f + 5.1;
    w.block('ashlar', 0, L, low, f, -.3, .25, grey);
    for (let i = 0; i < n; i++) {
      const c = bw * (i + .5), mid = i === 2;
      w.opening(bw * i, bw * (i + 1), f, y2, { a: c - .8, b: c + .8, s: mid ? f + .05 : f + 1.0, t: f + 3.3, arch: 'round', mat: 'ashlar', trimMat: 'ashlar', col: grey, trim: ash, band: .2, key: true, sill: !mid, deep: .4, frame: iron, bars: [c], room: { x: bw * i, y: f, w: bw, h: 4.8 }, kind: [mid ? 1 : 0, seedOf() + .4, 6] });
      w.opening(bw * i, bw * (i + 1), y2, roof - 1.7, { a: c - .72, b: c + .72, s: y2 + .95, t: y2 + 2.75, arch: 'flat', mat: 'ashlar', trimMat: 'ashlar', col: grey, trim: ash, band: .16, sill: true, frame: iron, bars: [c], room: { x: bw * i, y: y2, w: bw, h: 3.4 }, kind: [0, seedOf() + .7, 5] });
      w.block('ashlar', c - .95, c + .95, y2 + .62, y2 + .8, 0, .34, ash); for (const e of [-.72, .72]) w.block('ashlar', c + e - .09, c + e + .09, y2 + .3, y2 + .62, 0, .26, ash);
      w.block('ashlar', c - .34, c + .34, y2 - .1, y2 + .5, 0, .1, ash); const p = w.at(c, y2 + .2, .1); m.lathe('metal', p[0], p[1] - .2, p[2], [[.02, 0], [.2, .1], [.2, .3], [.02, .4]], [.55, .4, .16], 10);
    }
    { const c = L / 2, g = up(w.at(c, 0, 0)[0], WALK), rise = f - g, q = Math.max(1, Math.round(rise / .18)); for (let j = 0; j < q; j++) w.block('ashlar', c - 1.1, c + 1.1, g - .4, f - rise * j / q, .2, .55 + j * .3, ash); } // steps to the door
    for (let i = 1; i < n; i++) { // the columns stand between the bays
      const p = w.at(bw * i, 0, .55), H = roof - 1.75 - f; const foot = up(p[0], WALK) - .35; // each pedestal runs down into the sloping sidewalk
      w.block('ashlar', bw * i - .5, bw * i + .5, foot, f + .3, .05, 1.05, ash); w.block('ashlar', bw * i - .56, bw * i + .56, foot, up(p[0], WALK) + .32, .05, 1.11, grey);
      m.lathe('ashlar', p[0], f, p[2], [[.48, .3], [.5, .42], [.42, .52], [.45, .62], [.38, .72], [.385, H * .35], [.33, H - 1.0], [.38, H - .95]], ash, 24, 1, .3); m.lathe('ashlar', p[0], f, p[2], [[.32, H - .95], [.43, H - .7], [.36, H - .62], [.5, H - .36], [.44, H - .3], [.6, H - .06]], ash, 16, .92, .38);
      lights.push({ x: p[0], y: f + .5, z: p[2] + .8, power: 2.6, c: [1, .72, .42], soft: .5 });
    }
    w.block('ashlar', 0, L, roof - 1.75, roof - .8, -.1, 1.15, grey); signs.push({ wall: w, x: L / 2, y: roof - 1.27, h: .4, text: '44 KING STREET', ink: '#4a3826', out: 1.165 }); cornice(w, 0, L, roof - .8, ash, { h: 1.0, d: 1.5, mat: 'ashlar', gap: .8 });
    m.quad('walk', [b, height(b) + WALK, SOUTH + .1], [-4, height(-4) + WALK, SOUTH + .1], [-4, height(-4) + WALK, -26], [b, height(b) + WALK, -26], [1, 1, 1], [0, 1, 0]);
    shell(a, b, -44, SOUTH, roof, 'ashlar', grey, f, [{ side: 'w', from: f + .4, floors: 2, bay: 3.5, arch: 'round', trim: ash, cornice: ash }]);
  }
  { // 46-52 King, the Holman Building: triple windows under decorative heads, three doors, columns, cornices
    const a = -33.4, b = -20.9, r = front(south(a, b), a, b, { roof: 34.1, floors: 2, bays: 1, shops: 3, shop: 4.9, shopCol: [green, black, wine], doors: [1.6, 2.05, 2.4], shopTrim: sand, col: [1.05, .86, .8], cornice: lin(0x6b5a44), deep: .8, cap: 1.4, arch: 'flat', wide: .01, trim: null });
    const w = south(a, b); // sets of three windows, set proud of the plain wall
    for (let f = 0; f < 2; f++) for (let i = 0; i < 3; i++) for (let j = -1; j < 2; j++) {
      const c = r.L * (i + .5) / 3 + j * 1.06, s = r.y + f * r.h + r.h * .2, t = s + r.h * .5; for (const x of [c - .5, c + .42]) w.block('stone', x, x + .08, s, t, -.05, .12, sand);
      m.glass(w.at(c - .42, s, .03), w.at(c + .42, s, .03), w.at(c + .42, t, .03), w.at(c - .42, t, .03), w.O, [[j * 1.06 + 1.2, .8, 4, 3.1], [j * 1.06 + 2.04, .8, 4, 3.1], [j * 1.06 + 2.04, 2.7, 4, 3.1], [j * 1.06 + 1.2, 2.7, 4, 3.1]], [0, f * 31 + i * 7.3 + .5, 4.5]);
      w.block('paint', c - .42, c + .42, (s + t) / 2 - .03, (s + t) / 2 + .03, .03, .07, lin(0x2d2018)); if (!j) { w.block('stone', c - 1.75, c + 1.75, t, t + .3, 0, .2, sand); w.block('stone', c - 1.85, c + 1.85, t + .3, t + .42, 0, .3, pale); w.block('stone', c - .3, c + .3, t + .05, t + .62, 0, .34, pale); w.block('stone', c - 1.7, c + 1.7, s - .16, s, 0, .2, sand); }
    }
    for (let i = 0; i <= 3; i++) { const p = w.at(Math.min(r.L - .2, Math.max(.2, r.L * i / 3)), 0, .2), g = height(p[0]) + .1; m.lathe('stone', p[0], g, p[2], [[.24, 0], [.24, .4], [.17, .5], [.15, 3.3], [.24, 3.5], [.26, 3.65]], sand, 14); }
  }
  { // 56 King: rows of sandstone, corbel bands, a date stone, arches over the second floor
    const a = -45.5, b = -33.4, w = south(a, b), r = front(w, a, b, { roof: 39.7, floors: 3, bays: 4, shops: 2, shopCol: [navy, lin(0x3a2a20)], awnings: [null, aw(0x7c1f22)], col: rose, arch: ['round', 'flat', 'flat'], wide: .5, bars: 1, bands: [1, 2], cornice: lin(0x4f4638), cap: 1.5 });
    for (let f = 0; f < 3; f++) for (const q of [.25, .6]) w.block('stone', 0, r.L, r.y + (f + q) * r.h, r.y + (f + q) * r.h + .1, 0, .02, sand);
    for (let i = 0; i < 24; i++) for (const f of [1.92, 2.92]) { const x = r.L * (i + .25) / 24; w.block('brick', x, x + .25, r.y + f * r.h - .28, r.y + f * r.h - .04, 0, .12, rose); }
    w.block('stone', r.L / 2 - .5, r.L / 2 + .5, r.y + 1.98 * r.h, r.y + 1.98 * r.h + .6, 0, .14, pale); signs.push({ wall: w, x: r.L / 2, y: r.y + 1.98 * r.h + .3, h: .34, text: '56', ink: '#4a3826', out: .15 });
  }
  { // 58 King, the Skinner Building (1877): quoins, segmental windows with keystones, small stone arches under the cornice
    const a = -58.1, b = -45.5, w = south(a, b), r = front(w, a, b, { roof: 42.1, floors: 3, bays: 6, shops: 2, shopCol: [wine, green], awnings: [aw(0x2a4d6b), null], col: [.95, .8, .76], arch: 'seg', wide: .52, cornice: sand, cap: 1.6, deep: .95, capping: { arches: true, gap: 1.05 }, quoins: 3, frame: lin(0xcfc6b2) });
    for (let i = 0; i < 6; i++) for (const f of [1, 2]) { const c = r.L * (i + .5) / 6; w.panel('brick', c - .5, c + .5, r.y + f * r.h - .2, r.y + f * r.h + .38, .012, [.6, .45, .42]); w.block('brick', c - .62, c + .62, r.y + f * r.h + .4, r.y + f * r.h + .52, 0, .1, [.95, .8, .76]); }
    for (const [x, t] of [[r.L * .27, 'J. DOHERTY'], [r.L * .73, '1877']]) { w.block('stone', x - 1.15, x + 1.15, r.y + 1.93 * r.h, r.y + 1.93 * r.h + .5, 0, .13, pale); signs.push({ wall: w, x, y: r.y + 1.93 * r.h + .25, h: .32, text: t, ink: '#4a3826', out: .14 }); }
  }
  // 68 King, the Gilmour Building: one narrow shop with large windows; then two plain Victorian fronts
  front(south(-63.1, -58.1), -63.1, -58.1, { roof: 40.3, floors: 2, bays: 2, shop: 5.6, front: { head: 3.8 }, shopCol: [lin(0x6a4a1c)], col: buff, arch: ['round', 'seg'], wide: .6, cornice: green, bars: 2 });
  front(south(-70.1, -63.1), -70.1, -63.1, { roof: 40.1, floors: 3, bays: 3, shopCol: [navy], awnings: [aw(0x1e4a3a)], col: dark, wide: .52, cornice: lin(0x5a4634) });
  front(south(-82.6, -70.1), -82.6, -70.1, { roof: 41.6, floors: 3, bays: 5, shops: 2, shopCol: [iron, lin(0x20405a)], awnings: [aw(0x8a2d20), null], col: red, trim: pale, arch: ['seg', 'seg', 'round'], cornice: cream, bands: [1, 2] });
  // 84-88 King, the George Nixon Building: cornice, tall upper windows, a deeply recessed entrance
  front(south(-95.4, -82.6), -95.4, -82.6, { roof: 40.4, floors: 2, bays: 5, shops: 2, shop: 4.9, shopCol: [green, black], shopTrim: sand, col: [.88, .74, .7], trim: sand, arch: ['flat', 'round'], wide: .56, bars: 2, cornice: lin(0x6f6350), cap: 1.5, deep: .9 });
  { // 83-85 Charlotte: the big four-storey bank and office corner on the square
    const a = -132.5, b = -95.4, w = south(a, b), L = w.length, y = up(-108, 5.6), roof = 49.7, h = (roof - 1.8 - y) / 3, n = 7;
    const face = (q, bays, lo) => {
      const W = q.length, bw = W / bays;
      for (let i = 0; i < bays; i++) {
        const l = bw * i, c = l + bw / 2, g = streetAt(q, c) + .1; q.panel('cast', l, l + bw, g - 2.5, g, 0, brown);
        q.opening(l, l + bw, g, y, { a: l + .75, b: l + bw - .75, s: g + .35, t: y - 1.2, arch: 'flat', mat: 'cast', col: pale, trim: sand, band: .2, deep: .5, frame: iron, rails: [y - 2.1], bars: [c - bw * .16, c + bw * .16], room: { x: l, y: g, w: bw, h: y - g }, kind: [1, seedOf() * 1.7, 7] }); shopLight(q, c, g + 2, .3, 5);
      }
      q.moulding('cast', -.05, W + .05, y - .35, [[0, 0], [.22, .08], [.3, .24], [.4, .32], [.4, .46], [0, .54]], pale);
      upper(q, 0, W, bays * 2, floors(y + .3, [0, 1, 2].map((i) => ({ h: h - .1, glass: h * .56, sill: h * .17, arch: i === 2 ? 'seg' : 'flat', wide: .66, bars: 1 }))), { mat: 'brick', col: buff, trim: pale, frame: iron });
      for (let i = 0; i <= bays; i++) { const x = Math.min(W - .9, Math.max(0, bw * i - .45)); q.block('brick', x, x + .9, y + .3, roof - 1.8, 0, .28, buff); q.block('cast', x - .06, x + .96, roof - 2.3, roof - 1.8, 0, .36, pale); }
      cornice(q, 0, W, roof - 1.9, pale, { h: 1.7, d: 1.1, mat: 'cast', gap: 1.5 }); void lo;
    };
    face(w, n); face(new Wall(m, [a, -44], [0, 1], [-1, 0], 44 + SOUTH), 6);
    signs.push({ wall: w, x: L * .5, y: y - .85, h: .5, text: "KING'S SQUARE", lit: true, out: .32 });
    shell(a + .02, b, -44, SOUTH - .02, roof, 'brick', buff, y);
  }

  // ======== north side, Germain to Charlotte
  { // 53 King: seven-storey office corner; 57 King, the credit union, stands two metres proud of its neighbours
    const a = -22.5, b = -9.5, w = northUp(a, b), L = w.length, y = up(b, 5), roof = 46.3, n = 6, h = (roof - 1 - y) / n;
    for (let i = 0; i < 2; i++) shop(w, L * i / 2, L * (i + 1) / 2, y, { col: black, sign: lin(0x2b2f36), trim: lin(0x77736b), frame: black, pier: .4, base: .25, head: 3.5 });
    const st = { mat: 'cast', col: sand, trim: null, frame: black }; const rows = floors(y, Array.from({ length: n }, () => ({ h, glass: 1.75, sill: .95, arch: 'flat', wide: .8, bars: 1, trim: null }))); upper(w, 0, L, 5, rows, st);
    for (let i = 0; i <= 5; i++) { const x = Math.min(L - .3, L * i / 5); w.block('cast', x, x + .3, y, roof, 0, .22, pale); } w.block('cast', 0, L, roof - 1, roof + .4, -.2, .3, pale);
    shell(a, b, NORTH, 46.5, roof, 'cast', sand, y, [{ side: 'w', from: y, floors: n, bay: 3, arch: 'flat', trim: pale, open: false }]);
  }
  {
    const a = -34.4, b = -22.5, z = NORTH - 2, w = new Wall(m, [a, z], [1, 0], [0, -1], b - a), L = w.length, g = up(b, .25), roof = 40.9, n = 5, h = (roof - 1 - g - 4.4) / 4, pn = 6;
    for (let f = 0; f < n; f++) for (let i = 0; i < pn; i++) { const s = f ? g + 4.4 + (f - 1) * h : g, t = g + 4.4 + f * h, l = L * i / pn, r = L * (i + 1) / pn; m.glass(w.at(l, s, 0), w.at(r, s, 0), w.at(r, t, 0), w.at(l, t, 0), w.O, [[l, 0, L, t - s], [r, 0, L, t - s], [r, t - s, L, t - s], [l, t - s, L, t - s]], [f ? 0 : 1, f * 3.7 + 12.2 + (f ? Math.floor(i / 2) * 5.3 : 0), 8]); w.block('metal', l - .04, l + .04, s, t, 0, .12, iron); if (!i) w.block('cast', 0, L, t - .28, t + .22, -.1, .16, f === 4 ? pale : lin(0x7f8a8e)); }
    w.block('brick', -.02, .7, g - 1.6, roof, -.2, .3, rose); w.block('brick', L - .7, L + .02, g - 1.6, roof, -.2, .3, rose); w.block('cast', 0, L, roof - 1, roof + .3, -.2, .35, pale); w.panel('cast', 0, L, g - 2, g, .02, brown);
    signs.push({ wall: w, x: L / 2, y: g + 4.4, h: .36, text: 'CREDIT UNION', lit: true, out: .2 }); shopLight(w, L / 2, g + 2, .4, 9, [1, .84, .64]); shell(a, b, z, 46.5, roof - .05, 'brick', rose, g);
    void awning;
  }
  front(northUp(-47.5, -34.4), -47.5, -34.4, { roof: 36.9, floors: 2, bays: 5, shops: 2, shopCol: [wine, iron], awnings: [null, aw(0x1e4a3a)], col: [.92, .8, .8], arch: 'seg', wide: .56, cornice: lin(0x4c5a52), bars: 2 });
  front(northUp(-60, -47.5), -60, -47.5, { roof: 35.1, floors: 2, bays: 6, shops: 2, shop: 4.3, front: { head: 2.7 }, shopCol: [navy, lin(0x3a2a20)], awnings: [aw(0x7c1f22), null], col: red, trim: pale, arch: ['seg', 'round'], cornice: cream, cap: 1 });
  front(northUp(-77, -60), -77, -60, { roof: 39.7, floors: 3, bays: 6, shops: 3, shopCol: [black, green, lin(0x2b2f36)], awnings: [null, null, aw(0x2a4d6b)], col: buff, trim: pale, frame: black, mat: 'brick', arch: 'flat', wide: .7, cornice: pale, cap: 1.1, deep: .45, capping: { mat: 'stone', gap: 1.6 } });
  { // 81-91 King: the old Woolworth's block is gone. The latest lidar shows bare ground and a tower crane.
    const a = -132.7, b = -77, dirt = lin(0x5a4a3a), y0 = 26.6; m.quad('plain', [a, 28.8, NORTH], [b, y0, NORTH], [b, y0, 46.5], [a, 29.2, 46.5], dirt, [0, 1, 0]);
    const art = [lin(0x24506e), lin(0xb9552b), lin(0x2f5d49), lin(0xc9b98c), lin(0x6d2b45)];
    for (const w of [new Wall(m, [a, NORTH - .6], [1, 0], [0, -1], b - a), new Wall(m, [a - .3, NORTH - .6], [0, 1], [-1, 0], 30)]) {
      const n = Math.round(w.length / 2.44), s = w.length / n; for (let i = 0; i < n; i++) { const x = s * i, g = Math.min(streetAt(w, x), streetAt(w, x + s)), t = g + 2.55; w.block('paint', x, x + s - .02, g - .5, t, -.06, .02, i % 4 === 1 ? art[(i >> 2) % 5] : lin(0x39424a), i % 2 ? .95 : 1); w.block('paint', x, x + s, t, t + .1, -.08, .06, lin(0x8b7a5c)); if (i % 4 === 1) { w.panel('paint', x + .3, x + s - .3, g + .5, t - .5, .03, art[(i + 2 >> 1) % 5].map((v) => v * 1.4)); } if (i % 6 === 3) { w.block('metal', x - .05, x + .05, t, t + .5, 0, .35, black); const p = w.at(x, t + .42, .32); m.lathe('glow', p[0], p[1], p[2], [[.04, 0], [.09, .06], [.04, .12]], [8, 6, 3.6], 8); lights.push({ x: p[0], y: p[1] - .1, z: p[2], power: 2.6, c: [1, .8, .55], soft: .8 }); } }
      const inner = new Wall(m, [w.o[0] - w.out[0] * .1, w.o[1] - w.out[1] * .1], w.dir, w.out.map((v) => -v), w.length); inner.panel('plain', 0, w.length, 25, 31, 0, lin(0x6b5940)); void inner;
    }
    // crane: mast in the lot, jib over King Street, as measured
    const y = 28, yel = lin(0xc79a2a), mu = -93.5, mn = 37, J = 78, top = J - y, leg = .85;
    const strut = (p, q, w = .07) => { const d = q.map((v, i) => v - p[i]), l = Math.hypot(...d), s = Math.abs(d[1]) > l * .9 ? [1, 0, 0] : [0, 1, 0]; const X = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]].map((v) => v / l), Y = [d[1] * X[2] - d[2] * X[1], d[2] * X[0] - d[0] * X[2], d[0] * X[1] - d[1] * X[0]].map((v) => v / l); for (const V of [X, Y]) for (const f of [1, -1]) { const o = V.map((v) => v * f), T = V === X ? Y : X; m.quad('metal', p.map((v, i) => v + (o[i] - T[i]) * w), q.map((v, i) => v + (o[i] - T[i]) * w), q.map((v, i) => v + (o[i] + T[i]) * w), p.map((v, i) => v + (o[i] + T[i]) * w), yel, o); } };
    const L4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([e, g]) => [mu + e * leg, mn + g * leg]); for (let i = 0; i < 4; i++) { const p = L4[i], q = L4[(i + 1) % 4]; strut([p[0], y - 2, p[1]], [p[0], J, p[1]], .09); for (let h = 0; h < top; h += 2.5) { strut([p[0], y + h, p[1]], [q[0], y + h + 2.5, q[1]], .04); strut([p[0], y + h, p[1]], [q[0], y + h, q[1]], .04); } }
    const dir = [-.443, -.896], at = (s, h, o = 0) => [mu + dir[0] * s - dir[1] * o, J + h, mn + dir[1] * s + dir[0] * o]; // jib points across King toward the square's corner
    for (const [s0, s1] of [[0, 51], [-14, 0]]) { const R = s1 - s0; for (const [h, o] of [[0, -.7], [0, .7], [1.3, 0]]) strut(at(s0, h, o), at(s1, h, o), .07); for (let s = s0; s < s1 - .1; s += R / Math.round(R / 2.4)) for (const o of [-.7, .7]) { const e = R / Math.round(R / 2.4) / 2; strut(at(s, 0, o), at(s + e, 1.3, 0), .035); strut(at(s + e, 1.3, 0), at(s + 2 * e, 0, o), .035); } }
    strut(at(0, 0), at(0, 7), .2); strut(at(0, 7), at(34, 1.3), .03); strut(at(0, 7), at(-13, 1.3), .03); m.box('cast', at(-12.5, 0)[0] - 1, at(-12.5, 0)[0] + 1, J - 2.6, J, at(-12.5, 0)[2] - 1, at(-12.5, 0)[2] + 1, brown); m.box('paint', mu + .9, mu + 2.3, J - 2.4, J - .3, mn - .8, mn + .8, lin(0xd8d8d2));
    k.beacons.push(at(50.6, 1.7), at(0, 7.4), at(-13.6, 1.7)); void WALK; void slate; void dark; void white;
  }
}
