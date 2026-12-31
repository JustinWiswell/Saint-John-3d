// The buildings on the test block. Footprints, widths and heights come from the City's map data and
// lot lines. Storeys, materials, arches, columns and cornices follow the Canadian Register of
// Historic Places entries for 2, 20, 22, 28-32, 36-38 and 40 King Street. Window counts, colours,
// shop displays and everything the register doesn't mention are estimates.
import { Wall, lin } from './mesher.js';
import { buildUphill } from './uphill.js';
import { buildMerchants, buildSlip } from './slipside.js';
import { height, SOUTH, NORTH, WALK, rng } from './layout.js';
import { spot } from './paths.js';

const sand = [1.0, .93, .82], pale = [1.18, 1.14, 1.06], brown = [.74, .60, .47];
const red = [1, .92, .9], dark = [.62, .55, .55], buff = [1.35, 1.35, 1.2], iron = lin(0x23262a), green = lin(0x1f3b31), cream = lin(0xd9ccb0), wine = lin(0x4a1a1c), navy = lin(0x1c2a3f), black = lin(0x141414), slate = lin(0x3d3e44);
const WARM = [1, .66, .34];

export function buildBlock(m, lights) {
  let seed = 11; const beacons = [];
  const rand = rng(77);
  const signs = [];

  function shopLight(wall, x, y, d, power, c = WARM) { const p = wall.at(x, y, d); lights.push({ x: p[0], y: p[1], z: p[2], power, c, nz: wall.out[1], nx: wall.out[0], soft: 1.6 }); }

  /** Upper floors: rows of windows. rows: [{ y0, y1, s, t, arch, wide }] with y from the street up. */
  function upper(w, x0, x1, bays, rows, o) {
    const step = (x1 - x0) / bays;
    for (const r of rows) for (let i = 0; i < bays; i++) {
      const a = x0 + step * i, c = a + step / 2, half = (r.wide ?? .52) * step / 2; seed++;
      const pair = r.pair && step > 2.2;
      const cells = pair ? [[a, c, c - step * .235], [c, a + step, c + step * .235]] : [[a, a + step, c]];
      for (const [l, rr, mid] of cells) {
        const hw = pair ? half * .46 : half;
        w.opening(l, rr, r.y0, r.y1, {
          a: mid - hw, b: mid + hw, s: r.s, t: r.t, arch: r.arch, mat: o.mat, col: o.col, trim: r.trim === null ? null : o.trim, trimMat: o.trimMat, sill: true, key: r.key,
          frame: o.frame, bars: r.bars ? [mid] : [], band: r.band,
          room: { x: a - .2, y: r.y0 + .1, w: step + .4, h: r.y1 - r.y0 - .2 }, kind: [0, seed + rand() * .5, 4.2],
        });
      }
    }
  }

  /** Shopfront for one bay x0..x1 from the pavement to `top`. */
  function shop(w, x0, x1, top, o = {}) {
    const g0 = streetAt(w, x0), g1 = streetAt(w, x1), floor = Math.max(g0, g1) + .06, low = Math.min(g0, g1) - .3;
    const W = x1 - x0, col = o.col || green, trim = o.trim || cream; seed++;
    const kind = [o.bar ? 2 : 1, seed * 1.7 + rand(), 6.5]; const deep = .32; const head = floor + (o.head ?? 3.05); const pier = o.pier ?? .26;
    // piers, base and the fascia for the sign
    for (const [a, b] of [[x0, x0 + pier], [x1 - pier, x1]]) {
      w.block('paint', a, b, low, top, -.4, .06, col); w.block('paint', a - .03, b + .03, low, floor + .45, -.1, .11, col, .9);
      w.block('paint', a - .03, b + .03, head + .02, head + .20, -.1, .14, trim, .9);
      w.panel('paint', a + .06, b - .06, floor + .65, head - .15, .064, col.map((v) => v * 1.5), .8);
    }
    w.block('paint', x0, x1, head + .2, top, -.4, .10, o.sign || col);
    w.moulding('paint', x0 - .04, x1 + .04, top - .24, [[.10, 0], [.18, .03], [.24, .10], [.40, .16], [.42, .24], [.0, .27]], trim);
    if (o.awning) awning(w, x0 + .15, x1 - .15, head + .12, o.awning);
    else for (let i = 0, n = Math.max(2, Math.round(W / 1.6)); i < n; i++) { // little lamps over the sign
      const x = x0 + W * (i + .5) / n; w.block('metal', x - .02, x + .02, top - .20, top - .16, .1, .52, black);
      w.block('metal', x - .09, x + .09, top - .28, top - .18, .42, .58, black); w.panel('glow', x - .07, x + .07, top - .285, top - .275, .5, [2.6, 1.7, .8]);
      m.quad('glow', w.at(x - .08, top - .285, .43), w.at(x + .08, top - .285, .43), w.at(x + .08, top - .285, .57), w.at(x - .08, top - .285, .57), [3, 2, 1], [0, -1, 0]);
    }
    const a = x0 + pier, b = x1 - pier; const room = { x: a - .1, y: floor, w: b - a + .2, h: Math.max(3.2, top - floor - .25) };
    const pane = (l, r, s, t, d) => m.glass(w.at(l, s, d), w.at(r, s, d), w.at(r, t, d), w.at(l, t, d), w.O, [[l - room.x, s - room.y, room.w, room.h], [r - room.x, s - room.y, room.w, room.h], [r - room.x, t - room.y, room.w, room.h], [l - room.x, t - room.y, room.w, room.h]], kind);
    const doorW = 1.05, door = o.door ?? (b - a) * .5; const dl = a + Math.min(Math.max(.05, door - doorW / 2), b - a - doorW - .05), dr = dl + doorW;
    const base = floor + (o.base ?? .5), trans = head - .62;
    // recessed doorway with angled glass either side
    const rec = 1.0, ang = Math.min(.55, dl - a - .3, b - dr - .3);
    const zone = ang > .1;
    const L = zone ? dl - ang : dl, R = zone ? dr + ang : dr;
    for (const [l, r] of [[a, L], [R, b]]) {
      if (r - l < .12) continue;
      w.block('paint', l, r, low, base, -deep - .02, -deep + .14, col, .8);
      w.panel('paint', l + .1, r - .1, floor + .1, base - .08, -deep + .143, col.map((v) => v * 1.6), .8);
      pane(l, r, base, head + .2, -deep);
      for (const x of [l, r - .06, ...(r - l > 2.6 ? [(l + r) / 2] : [])]) w.block('paint', x, x + .06, base, head + .2, -deep - .02, -deep + .07, o.frame || iron, .9);
      w.block('paint', l, r, trans, trans + .08, -deep - .02, -deep + .08, o.frame || iron, .9); w.block('paint', l, r, base - .02, base + .07, -deep - .02, -deep + .2, trim, .9);
    }
    const back = zone ? -deep - rec : -deep;
    if (zone) for (const [p, q, s] of [[L, dl, 1], [R, dr, -1]]) {
      const n = [w.out[0] * (q - p) * s + w.dir[0] * rec * s, 0, w.out[1] * (q - p) * s + w.dir[1] * rec * s];
      m.quad('paint', w.at(p, low, -deep), w.at(q, low, back), w.at(q, base, back), w.at(p, base, -deep), col, n, .6);
      m.glass(w.at(p, base, -deep), w.at(q, base, back), w.at(q, head + .2, back), w.at(p, head + .2, -deep), n, [[1, base - room.y, 4, room.h], [2, base - room.y, 4, room.h], [2, head + .2 - room.y, 4, room.h], [1, head + .2 - room.y, 4, room.h]], [kind[0], kind[1], 4]);
    }
    // floor of the entry, ceiling with a lamp, door
    m.quad('walk', w.at(L, floor, 0), w.at(R, floor, 0), w.at(R, floor, back), w.at(L, floor, back), [.8, .8, .8], [0, 1, 0], [.8, .8, .5, .5]);
    m.quad('paint', w.at(L, floor, .02), w.at(R, floor, .02), w.at(R, low, .02), w.at(L, low, .02), [.2, .2, .2], w.O);
    m.quad('paint', w.at(L, head + .2, 0), w.at(R, head + .2, 0), w.at(R, head + .2, back), w.at(L, head + .2, back), trim, [0, -1, 0], .8);
    pane(dl + .13, dr - .13, floor + .5, floor + 2.1, back + .02); pane(dl, dr, floor + 2.3, head + .2, back);
    const dc = o.doorCol || wine; for (const [l, r, s, t] of [[dl, dl + .13, floor, floor + 2.24], [dr - .13, dr, floor, floor + 2.24], [dl, dr, floor, floor + .5], [dl, dr, floor + 2.1, floor + 2.26]]) w.block('paint', l, r, s, t, back - .02, back + .05, dc, .9);
    w.block('metal', dr - .10, dr - .07, floor + .95, floor + 1.35, back + .05, back + .10, [.6, .45, .2]);
    m.quad('glow', w.at((L + R) / 2 - .12, head + .19, -.4), w.at((L + R) / 2 + .12, head + .19, -.4), w.at((L + R) / 2 + .12, head + .19, -.64), w.at((L + R) / 2 - .12, head + .19, -.64), [5, 3.4, 1.8], [0, -1, 0]);
    shopLight(w, (x0 + x1) / 2, floor + 1.7, .25, 1.25 * W); if (W > 5) { shopLight(w, x0 + W * .22, floor + 1.7, .25, .5 * W); shopLight(w, x0 + W * .78, floor + 1.7, .25, .5 * W); }
    return { floor, head };
  }
  function awning(w, x0, x1, y, col) {
    const n = Math.round((x1 - x0) / .32), D = 1.35, drop = .8;
    for (let i = 0; i < n; i++) {
      const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n, c = i % 2 && col.length > 3 ? lin(0xe5dcc6) : col.slice(0, 3);
      m.quad('cloth', w.at(a, y + drop, .12), w.at(b, y + drop, .12), w.at(b, y, D), w.at(a, y, D), c, [w.O[0], 1, w.O[2]]);
      m.quad('cloth', w.at(a, y + drop - .02, .12), w.at(b, y + drop - .02, .12), w.at(b, y - .02, D), w.at(a, y - .02, D), c.map((v) => v * 1.4), [-w.O[0] * .4, -1, -w.O[2] * .4], .9);
      m.quad('cloth', w.at(a, y, D), w.at(b, y, D), w.at(b, y - .22, D), w.at(a, y - .22, D), c, w.O);
      m.quad('cloth', w.at(a, y, D - .01), w.at(b, y, D - .01), w.at(b, y - .22, D - .01), w.at(a, y - .22, D - .01), c, w.neg(w.O), .8);
    }
    for (const [x, s] of [[x0, -1], [x1, 1]]) m.quad('cloth', w.at(x, y + drop, .12), w.at(x, y, D), w.at(x, y - .22, D), w.at(x, y - .22, .12), col.slice(0, 3), s < 0 ? w.neg(w.X) : w.X);
  }

  /** Deep bracketed cornice, the block's signature. */
  function cornice(w, x0, x1, y, col, o = {}) {
    const h = o.h ?? 1.25, d = o.d ?? .75, mat = o.mat || 'paint';
    w.block(mat, x0, x1, y - .18, y - .02, 0, .12, col); w.panel(mat, x0, x1, y - .02, y + h * .55, .06, col, .85);
    w.moulding(mat, x0 - .06, x1 + .06, y + h * .55, [[.10, 0], [d * .45, h * .05], [d * .8, h * .1], [d * .84, h * .2], [d, h * .34], [d * 1.02, h * .45], [0, h * .5]], col);
    const n = Math.max(3, Math.round((x1 - x0) / (o.gap ?? 1.1)));
    for (let i = 0; i <= n; i++) {
      const x = x0 + .12 + (x1 - x0 - .24) * i / n;
      w.block(mat, x - .09, x + .09, y + .02, y + h * .55, .05, d * .42, col); w.block(mat, x - .11, x + .11, y + h * .36, y + h * .6, .05, d * .72, col);
      if (i < n && o.arches) { // Roman arch motif on the band (36-38 King)
        const c = x + (x1 - x0 - .24) / n / 2, r = .24; for (let k = 0; k < 8; k++) { const A = Math.PI * k / 8, B = Math.PI * (k + 1) / 8; w.beam(mat, [c + Math.cos(A) * r, y + .12 + Math.sin(A) * r * 1.3, .1], [c + Math.cos(B) * r, y + .12 + Math.sin(B) * r * 1.3, .1], .06, col.map((v) => v * 1.3)); }
      }
    }
    const D = Math.round((x1 - x0) / .22); if (o.dentils !== false) for (let i = 0; i < D; i++) { const x = x0 + (x1 - x0) * (i + .25) / D; w.block(mat, x, x + .11, y + h * .43, y + h * .54, .05, .17, col, .9); }
  }
  function streetAt(w, x) { const p = w.at(x, 0); const n = p[2]; return height(p[0]) + (Math.abs(n) > 30 ? .02 : WALK); }
  const south = (u0, u1) => new Wall(m, [u0, SOUTH], [1, 0], [0, 1], u1 - u0);
  const north = (u0, u1) => new Wall(m, [u0, NORTH], [1, 0], [0, -1], u1 - u0);

  /** Plain side and back walls, party walls and roof for a building behind a modelled front. */
  function shell(u0, u1, z0, z1, top, mat, col, base, windows = []) {
    const lo = Math.min(height(u0), height(u1)) - 1; void base;
    const sides = { e: new Wall(m, [u0, z0], [0, 1], [-1, 0], z1 - z0), w: new Wall(m, [u1, z0], [0, 1], [1, 0], z1 - z0) };
    for (const [k, w] of Object.entries(sides)) {
      const f = windows.find((q) => q.side === k);
      if (!f) { w.panel(mat, 0, w.length, lo, top, 0, col); continue; }
      const y0 = f.from; if (!f.open) w.panel(mat, 0, w.length, lo, y0, 0, col);
      const n = Math.round(w.length / f.bay), fl = (top - .2 - y0) / f.floors;
      upper(w, 0, w.length, n, Array.from({ length: f.floors }, (_, i) => ({ y0: y0 + i * fl, y1: y0 + (i + 1) * fl, s: y0 + i * fl + .75, t: y0 + (i + 1) * fl - .85, arch: f.arch || 'seg', wide: .42 })), { mat, col, trim: f.trim || sand, frame: f.frame });
      w.panel(mat, 0, w.length, top - .2, top, 0, col); if (f.cornice) cornice(w, 0, w.length, top - 1.3, f.cornice, { h: 1.3, d: .5, gap: 1.6 });
    }
    m.quad('roof', [u0, top, z0], [u1, top, z0], [u1, top, z1], [u0, top, z1], slate, [0, 1, 0]);
    const back = z0 < 0 ? z0 : z1; m.quad(mat, [u0, lo, back], [u1, lo, back], [u1, top, back], [u0, top, back], col, [0, 0, z0 < 0 ? -1 : 1]);
  }
  const floors = (y, list) => list.map((r) => { const y0 = y; y += r.h; return { ...r, y0, y1: y, s: y0 + (r.sill ?? .8), t: y0 + (r.sill ?? .8) + r.glass }; });

  // ---- 40 King: five storeys, big Roman arches at street level, round and pointed windows, heavy cornice
  {
    const w = south(8.4, 22.8), L = w.length, y = height(8.4) + 5.3; const n = 3;
    for (let i = 0; i < n; i++) {
      const a = L * i / n, b = L * (i + 1) / n, f = Math.max(streetAt(w, a), streetAt(w, b)) + .08, r = 1.72, c = (a + b) / 2; seed++;
      w.opening(a, b, f - .1, y, { a: c - r, b: c + r, s: f + .55, t: y - r - .75, arch: 'round', mat: 'stone', col: sand, trim: pale, band: .34, key: true, deep: .5, frame: wine, rails: [y - r - .75, f + .62], bars: [c - .62, c + .62], room: { x: a, y: f, w: b - a, h: 4.9 }, kind: [1, seed * 1.3, 7] });
      w.panel('stone', a, b, f - 2, f - .1, 0, sand); w.block('stone', a - .02, a + .62, f - 2, f + .7, 0, .14, sand); w.block('stone', b - .62, b + .02, f - 2, f + .7, 0, .14, sand);
      shopLight(w, c, f + 1.9, .3, 6.5);
      if (i === 1) { w.block('paint', c - .56, c + .56, f + .02, f + 2.5, -.48, -.40, wine); m.glass(w.at(c - .4, f + .8, -.39), w.at(c + .4, f + .8, -.39), w.at(c + .4, f + 2.3, -.39), w.at(c - .4, f + 2.3, -.39), w.O, [[2, .8, 4.6, 4.9], [2.8, .8, 4.6, 4.9], [2.8, 2.3, 4.6, 4.9], [2, 2.3, 4.6, 4.9]], [1, seed * 1.3, 7]); w.block('stone', c - .8, c + .8, f - 1.6, f + .02, -.3, .35, pale); }
    }
    w.moulding('stone', -.05, L + .05, y - .1, [[0, 0], [.16, .06], [.22, .18], [.34, .26], [.34, .36], [0, .42]], pale);
    signs.push({ wall: w, x: L / 2, y: y - .36, h: .34, text: '40 KING STREET', ink: '#3b2a1c', out: .06 });
    upper(w, 0, L, 6, floors(y + .3, [{ h: 4.0, glass: 2.0, arch: 'round', wide: .56, sill: .75, bars: 1 }, { h: 3.7, glass: 1.95, arch: 'point', wide: .54, bars: 1 }, { h: 3.5, glass: 1.95, arch: 'seg', wide: .54 }, { h: 3.4, glass: 1.55, arch: 'round', wide: .54 }]), { mat: 'brick', col: red, trim: sand, frame: lin(0x2d2018) });
    const top = y + .3 + 14.6; cornice(w, 0, L, top - .15, lin(0x5a4634), { h: 1.7, d: 1.0, gap: 1.2 });
    for (const x of [0, L - .5]) w.block('brick', x, x + .5, y + .3, top, 0, .12, red);
    shell(8.4, 22.8, -40, SOUTH, top + .6, 'brick', red, y, [{ side: 'e', from: y, floors: 4, bay: 3.1, cornice: lin(0x5a4634) }]);
  }
  // ---- 36-38 King, the Bardsley Building: five-storey Italianate brick, pilaster up the middle
  {
    const w = south(22.8, 34.8), L = w.length, y = height(22.8) + 5.1;
    for (let i = 0; i < 2; i++) shop(w, L * i / 2, L * (i + 1) / 2, y, { col: i ? navy : lin(0x3a2a20), sign: i ? navy : lin(0x3a2a20), trim: cream, awning: i ? null : [...lin(0x7c1f22), 1] });
    upper(w, 0, L / 2, 2, rows(), st()); upper(w, L / 2, L, 2, rows(), st());
    function rows() { return floors(y, [{ h: 3.9, glass: 1.95, arch: 'point', wide: .5, bars: 1 }, { h: 3.6, glass: 1.9, arch: 'seg', wide: .5, bars: 1 }, { h: 3.4, glass: 1.8, arch: 'seg', wide: .5 }, { h: 3.4, glass: 1.45, arch: 'round', wide: .5 }]); }
    function st() { return { mat: 'brick', col: dark, trim: sand, frame: lin(0x8d8371) }; }
    const top = y + 14.3; for (const x of [0, L / 2 - .3, L - .6]) w.block('brick', x, x + .6, y, top, 0, .16, dark);
    for (const h of [3.9, 7.5, 10.9]) w.block('stone', 0, L, y + h - .08, y + h + .1, 0, .13, sand);
    cornice(w, 0, L, top - .1, lin(0x37503f), { h: 1.5, d: .85, arches: true, gap: 1.0 });
    shell(22.8, 34.8, -40, SOUTH, top + .5, 'brick', dark, y);
  }
  // ---- 28-32 King: segmented arches, a column up the centre, sandstone ledges
  {
    const w = south(34.8, 47.4), L = w.length, y = height(34.8) + 4.9;
    for (let i = 0; i < 3; i++) shop(w, L * i / 3, L * (i + 1) / 3, y, { col: [green, wine, iron][i], sign: [green, wine, iron][i], trim: cream, door: i === 1 ? 2.1 : .9, awning: i === 2 ? [...lin(0x1e4a3a), 1] : null });
    upper(w, 0, L, 6, floors(y, [{ h: 3.8, glass: 2.05, arch: 'seg', wide: .56 }, { h: 3.6, glass: 1.95, arch: 'seg', wide: .56 }, { h: 3.4, glass: 1.8, arch: 'seg', wide: .56 }, { h: 3.2, glass: 1.55, arch: 'seg', wide: .56 }]), { mat: 'brick', col: [1.12, .82, .72], trim: sand, frame: cream });
    const top = y + 14; for (const h of [2.75, 6.45, 9.9]) w.block('stone', 0, L, y + h + .1, y + h + .24, 0, .09, sand);
    m.lathe('stone', w.at(L / 2, 0, .05)[0], y, w.at(L / 2, 0, .05)[2], [[.3, 0], [.3, .3], [.2, .4], [.2, 13], [.3, 13.2], [.32, 13.6]], sand, 14);
    cornice(w, 0, L, top - .2, cream, { h: 1.35, d: .8, gap: 1.05 });
    shell(34.8, 47.4, -40, SOUTH, top + .4, 'brick', [1.12, .82, .72], y);
  }
  // ---- 22 King: the bank. Corinthian columns, recessed entrance under a sculpted pediment
  {
    const w = south(47.4, 60), L = w.length, f = height(47.4) + .75, top = f + 14.6, low = height(60) - .5;
    w.block('stone', 0, L, low, f, -1.6, .35, brown);
    for (let i = 0; i < 3; i++) w.block('stone', L / 2 - 1.8 - i * .3, L / 2 + 1.8 + i * .3, low, f - .22 * i - .02, .3, .44 + i * .2, pale);
    const bays = 4, bw = (L - 1.8) / bays;
    const back = new Wall(m, [47.4, SOUTH - 1.5], [1, 0], [0, 1], L);
    back.panel('stone', 0, .9, f, top - 2, 0, sand); back.panel('stone', L - .9, L, f, top - 2, 0, sand);
    for (let i = 0; i < bays; i++) for (const [y0, y1, s, t, arch] of [[f, f + 5.6, f + 1.1, f + 3.5, 'round'], [f + 5.6, f + 9.2, f + 6.4, f + 8.3, 'flat'], [f + 9.2, top - 2, f + 9.9, f + 11.6, 'flat']]) { const a = .9 + bw * i, c = a + bw / 2; seed++; const first = y0 === f; back.opening(a, a + bw, y0, y1, { a: c - bw * .31, b: c + bw * .31, s, t, arch, mat: 'stone', col: sand, trim: pale, band: .2, sill: !first, key: first, frame: lin(0x3b3227), bars: [c], room: { x: a - .2, y: y0, w: bw + .4, h: y1 - y0 }, kind: [first ? 1 : 0, first ? 5.3 : seed + rand(), first ? 8 : 4.4] }); }
    m.quad('walk', w.at(0, f, 0), w.at(L, f, 0), w.at(L, f, -1.5), w.at(0, f, -1.5), pale, [0, 1, 0], [.9, .9, .5, .5]);
    for (const x of [.45, L - .45]) w.block('stone', x - .45, x + .45, f, top - 2, -1.5, 0, sand);
    for (let i = 1; i < bays; i++) {
      const p = w.at(.9 + bw * i, 0, -.42), H = top - 2 - f;
      w.block('stone', .9 + bw * i - .52, .9 + bw * i + .52, f, f + .28, -.95, .08, pale);
      m.lathe('stone', p[0], f, p[2], [[.52, .28], [.55, .4], [.46, .5], [.5, .6], [.42, .72], [.43, H * .35], [.37, H - 1.15], [.42, H - 1.1]], pale, 24, 1, .32);
      m.lathe('stone', p[0], f, p[2], [[.36, H - 1.1], [.48, H - .8], [.40, H - .72], [.56, H - .42], [.48, H - .36], [.66, H - .1]], pale, 16, .92, .38); // leafy capital
      w.block('stone', .9 + bw * i - .6, .9 + bw * i + .6, top - 2.1, top - 2, -1.02, .16, pale);
      lights.push({ x: p[0], y: f + .4, z: p[2] + .9, power: 3.0, c: [1, .72, .42], soft: .5 }); // lamps at the column bases
    }
    w.block('stone', 0, L, top - 2, top - .9, -1.5, .1, sand); w.panel('stone', .2, L - .2, top - 1.8, top - 1.2, .105, pale);
    m.quad('stone', w.at(0, top - 2.0, .1), w.at(L, top - 2.0, .1), w.at(L, top - 2.0, -1.5), w.at(0, top - 2.0, -1.5), sand, [0, -1, 0], .6);
    signs.push({ wall: w, x: L / 2, y: top - 1.5, h: .42, text: 'XXII · KING STREET', ink: '#4a3826', out: .115 });
    cornice(w, 0, L, top - .9, pale, { h: 1.1, d: .8, mat: 'stone', gap: .8 });
    // pediment over the entrance, with a carved figure group
    const c = L / 2, py = f + 5.0; w.block('stone', c - 2.0, c + 2.0, py, py + .35, -1.5, -.95, pale);
    m.quad('stone', w.at(c - 2.0, py + .35, -1.0), w.at(c + 2.0, py + .35, -1.0), w.at(c, py + 1.35, -1.0), w.at(c, py + 1.35, -1.0), sand, w.O);
    for (const s of [-1, 1]) { const A = [c + s * 2.15, py + .3], B = [c, py + 1.42]; m.quad('stone', w.at(A[0], A[1], -.85), w.at(B[0], B[1], -.85), w.at(B[0], B[1] + .2, -.85), w.at(A[0], A[1] + .2, -.85), pale, w.O); m.quad('stone', w.at(A[0], A[1] + .2, -.85), w.at(B[0], B[1] + .2, -.85), w.at(B[0], B[1] + .2, -1.5), w.at(A[0], A[1] + .2, -1.5), pale, [0, 1, 0]); }
    for (const [x, y, r] of [[c, py + .75, .22], [c, py + 1.02, .11], [c - .5, py + .6, .15], [c + .5, py + .6, .15], [c - .95, py + .52, .11], [c + .95, py + .52, .11]]) { const p = w.at(x, y - r, -.95); m.lathe('stone', p[0], p[1], p[2], [[.02, 0], [r * .8, r * .4], [r, r], [r * .75, r * 1.6], [.02, r * 2]], pale, 9); }
    shell(47.4, 60, -46, SOUTH - 1.5, top + .1, 'stone', brown, f, [{ side: 'w', from: height(60) + 4.6, floors: 3, bay: 3.6, arch: 'flat', trim: pale }]);
    const cw = new Wall(m, [60, SOUTH - 1.5], [0, 1], [1, 0], 1.5); cw.panel('stone', 0, 1.5, low, top + .1, .01, sand); const ce = new Wall(m, [47.4, SOUTH - 1.5], [0, 1], [-1, 0], 1.5); ce.panel('stone', 0, 1.5, low, top, .01, sand);
  }
  // ---- 20 King, Vassie's Corner: four-storey Italianate brick, corbelled, cast iron shopfront
  {
    const w = south(72.6, 94), L = w.length, y = height(72.6) + 4.9;
    for (let i = 0; i < 4; i++) shop(w, L * i / 4, L * (i + 1) / 4, y, { col: iron, sign: [iron, wine, green, navy][i], trim: lin(0x9a8f7c), pier: .2, frame: black, door: i ? 1.2 + i : .8, awning: [null, [...lin(0x2a4d6b), 1], null, [...lin(0x8a2d20), 1]][i] });
    for (let i = 0; i <= 4; i++) { const p = w.at(Math.min(L - .12, Math.max(.12, L * i / 4)), 0, .12), g = height(p[0]) + .1; m.lathe('paint', p[0], g, p[2], [[.17, 0], [.17, .3], [.11, .36], [.10, y - g - .9], [.18, y - g - .7], [.2, y - g - .55]], lin(0x6d6a60), 10); }
    upper(w, 0, L, 8, floors(y, [{ h: 4.0, glass: 2.1, arch: 'seg', wide: .5, bars: 1 }, { h: 3.8, glass: 2.0, arch: 'seg', wide: .5, bars: 1 }, { h: 3.6, glass: 1.8, arch: 'seg', wide: .5 }]), { mat: 'brick', col: [.92, .8, .8], trim: [.8, .5, .42], trimMat: 'brick', frame: lin(0xcfc6b2) });
    const top = y + 11.4; const cc = Math.round(L / .55);
    for (let i = 0; i < cc; i++) { const x = L * (i + .2) / cc; w.block('brick', x, x + .28, top - .55, top - .1, 0, .12, red); w.block('brick', x, x + .28, top - .3, top - .1, .1, .2, red); } // corbelled brick
    for (let i = 0; i <= 4; i++) { const x = Math.min(L - .5, L * i / 4); w.block('brick', x, x + .5, y, top - .5, 0, .13, [.92, .8, .8]); }
    cornice(w, 0, L, top, lin(0x4c5a52), { h: 1.1, d: .8, gap: 1.35 });
    shell(72.6, 94, -46, SOUTH, top + .4, 'brick', [.92, .8, .8], y, [{ side: 'e', open: true, from: y, floors: 3, bay: 3.3, trim: [.8, .5, .42], cornice: lin(0x4c5a52) }]);
    const cs = new Wall(m, [72.6, -46], [0, 1], [-1, 0], 32.9); for (let i = 0; i < 6; i++) shop(cs, 1 + i * 5.3, 6.1 + i * 5.3, y, { col: i % 2 ? iron : green, trim: lin(0x9a8f7c) });
  }
  const kit = { m, lights, signs, beacons, upper, shop, awning, cornice, shell, floors, south, shopLight, streetAt, seedOf: () => ++seed };
  buildMerchants(kit); // 12-18 King
  // ---- 2 King, the Domville Building (Bank of Montreal), from Justin's photo: three storeys of grey-buff stone,
  // seven bays on each street with the door across the cut corner, and a dark metal parapet at the lidar height
  {
    let wall3, pale3; const granite = [.9, 1.0, 1.04], seam = lin(0x3a3c38);
    const f = height(112) + .55, low = height(131.6) - .6, tiers = [4.55, 3.9, 3.3], roof = 24.7, A = [127.5, SOUTH], B = [131.6, -17.4], D = Math.hypot(B[0] - A[0], B[1] - A[1]), dir = [(B[0] - A[0]) / D, (B[1] - A[1]) / D];
    const king = south(112, 127.5), corner = new Wall(m, A, dir, [-dir[1], dir[0]], D), prince = new Wall(m, B, [0, -1], [1, 0], 28.6);
    const column = (w, x, y, H, base, k) => { // a pedestal, a round shaft and its capital
      const p = w.at(x, 0, .24); w.block('ashlar', x - .34, x + .34, y, y + base, 0, .60, k ? pale3 : granite);
      m.lathe('ashlar', p[0], y, p[2], k ? [[.3, base], [.24, base + .12], [.2, H - .62], [.25, H - .5], [.23, H - .42], [.34, H - .1]] : [[.36, base], [.29, base + .14], [.25, H - .34], [.31, H - .24], [.37, H - .1]], pale3, 14, 1, k ? .15 : 0); w.block('ashlar', x - .36, x + .36, y + H - .1, y + H, 0, .62, pale3);
    };
    for (const [w, n] of [[king, 7], [prince, 7], [corner, 1]]) { // the west faces catch the sunset, so their stone is mixed cooler to stay grey
      wall3 = w === king ? [1.10, 1.07, .98] : [1.12, 1.34, 1.42]; pale3 = w === king ? [1.3, 1.26, 1.15] : [1.38, 1.64, 1.72];
      const L = w.length, door = w === corner, edge = door ? 1.1 : .75, bw = (L - edge * 2) / n; let y = f; const sill = door ? height(129.6) + WALK + .85 : f;
      if (!door) w.block('ashlar', 0, L, low, f, -.2, .3, granite); else { for (const [a, b] of [[0, L / 2 - 1.15], [L / 2 + 1.15, L]]) w.block('ashlar', a, b, low, f, -.2, .3, granite); w.panel('ashlar', L / 2 - 1.15, L / 2 + 1.15, low, sill, 0, granite);  for (let q = 0; q < 5; q++) w.block('ashlar', L / 2 - 1.5, L / 2 + 1.5, low, sill - .17 * q, .0, .62 + .32 * q, granite); }
      if (w === prince) for (let i = 0; i < n; i++) { const c = edge + bw * (i + .5); w.panel('paint', c - .5, c + .5, height(131.6) + .4, f - .35, .305, lin(0x1b1d20)); } // basement lights
      tiers.forEach((h, k) => {
        w.panel('ashlar', 0, edge, y, y + h, 0, wall3); w.panel('ashlar', L - edge, L, y, y + h, 0, wall3);
        for (let i = 0; i < n; i++) {
          const a = edge + bw * i, c = a + bw / 2, r = Math.min(k ? .62 : .78, bw * .27); seed++; const room = { x: a - .1, y, w: bw + .2, h };
          if (door && !k) { w.panel('ashlar', a, c - 1.15, y, y + h, 0, wall3); w.panel('ashlar', c + 1.15, a + bw, y, y + h, 0, wall3); w.opening(c - 1.15, c + 1.15, sill, y + h, { a: c - 1.02, b: c + 1.02, s: sill + .02, t: y + h - 1.0, arch: 'flat', mat: 'ashlar', col: wall3, trim: pale3, trimMat: 'ashlar', band: .1, deep: .7, frame: lin(0x24211c), rails: [sill + 2.3, sill + 2.45, y + h - 2.1], bars: [c], room: { x: a, y: sill, w: bw, h: y + h - sill }, kind: [0, 3.2, 7] }); }
          else w.opening(a, a + bw, y, y + h, k ? { a: c - r, b: c + r, s: y + .72, t: y + h - .98 - r, arch: 'round', mat: 'ashlar', col: wall3, trim: pale3, trimMat: 'ashlar', band: .22, key: true, sill: true, deep: .4, frame: lin(0x24211c), room, kind: [0, seed + rand(), 4.4] } : { a: c - r * 1.05, b: c + r * 1.05, s: y + .62, t: y + h - 1.0, arch: 'flat', mat: 'ashlar', col: wall3, trim: pale3, trimMat: 'ashlar', band: .1, deep: .4, frame: lin(0x24211c), rails: [y + h - 1.9], room, kind: [0, seed + rand(), 6] });
          if (!k) shopLight(w, c, y + (door ? 3 : 2.2), w === king ? .5 : 1.3, door ? 8 : w === king ? 1.5 : 3.4, w === king ? undefined : [1, .84, .62]);
        }
        const H = h - .62, base = k ? .55 : .3; for (let i = 0; i <= n; i++) column(w, edge + bw * i, y, H, base, k); if (!door) for (const x of [.3, L - .3]) column(w, x, y, H, base, k);
        w.block('ashlar', 0, L, y + H, y + H + .3, 0, .5, wall3); w.moulding('ashlar', -.12, L + .12, y + h - .34, [[.5, 0], [.56, .08], [.78, .18], [.82, .30], [.0, .38]], pale3); y += h;
      });
      for (let i = 0, q = Math.round(L / .34); i < q; i++) { const x = L * (i + .25) / q; w.block('ashlar', x, x + .17, y + .02, y + .2, 0, .62, pale3); } // dentils
      w.moulding('ashlar', -.2, L + .2, y + .18, [[.5, 0], [.7, .06], [.9, .16], [.94, .30], [.2, .36]], pale3); w.block('metal', 0, L, y + .4, roof, -.3, .18, seam); for (let i = 0, q = Math.round(L / .5); i <= q; i++) { const x = L * i / q; w.block('metal', x - .03, x + .03, y + .4, roof + .02, .18, .24, seam); } w.block('metal', -.05, L + .05, roof, roof + .08, -.3, .28, seam);
    }
    { // the round pediment over the door with its coat of arms
      const w = corner, c = D / 2, py = f + tiers[0] + .02; for (let i = 0; i < 12; i++) { const P = Math.PI * i / 12, Q = Math.PI * (i + 1) / 12, e = (t, r) => [c + Math.cos(t) * 1.75 * r, py + Math.sin(t) * .85 * r]; w.beam('ashlar', [...e(P, 1), .95], [...e(Q, 1), .95], .2, pale3); m.quad('ashlar', w.at(c, py, .85), w.at(c, py, .85), w.at(...e(Q, 1), .85), w.at(...e(P, 1), .85), wall3, w.O); m.quad('ashlar', w.at(...e(P, 1.05), 0), w.at(...e(Q, 1.05), 0), w.at(...e(Q, 1.05), .98), w.at(...e(P, 1.05), .98), pale3, [0, 1, 0]); }
      w.block('ashlar', c - 1.85, c + 1.85, py - .14, py + .04, 0, 1.0, pale3); const p = w.at(c, py, .95); m.lathe('ashlar', p[0], py + .12, p[2], [[.05, 0], [.24, .1], [.3, .34], [.22, .6], [.05, .8]], pale3, 10, .95);
      signs.push({ wall: w, x: c, y: py - .36, h: .34, text: 'BANK OF MONTREAL', ink: '#2d261c', out: .56 }, { wall: w, x: c, y: f + 11.75 - .47, h: .36, text: 'BANK OF MONTREAL', ink: '#4a4334', out: .51 });
    }
    const ring = [[112, SOUTH], A, B, [131.6, -46], [112, -46]]; for (let i = 1; i < 4; i++) m.quad('roof', [112, roof - .5, SOUTH], [ring[i][0], roof - .5, ring[i][1]], [ring[i + 1][0], roof - .5, ring[i + 1][1]], [112, roof - .5, SOUTH], slate, [0, 1, 0]);
    const side = new Wall(m, [112, -46], [0, 1], [-1, 0], 32.9); wall3 = [1.1, 1.07, .98]; side.panel('ashlar', 0, 32.9, low, roof, 0, wall3); m.quad('ashlar', [112, low, -46], [131.6, low, -46], [131.6, roof, -46], [112, roof, -46], wall3, [0, 0, -1]);
    m.quad('walk', [127.4, height(127.4) + WALK + .004, SOUTH + .1], [131.7, height(131.7) + WALK + .004, SOUTH + .1], [131.7, height(131.7) + WALK + .004, -17.6], [131.6, height(131.6) + WALK + .004, -17.6], [1, 1, 1], [0, 1, 0]); m.quad('walk', [131.4, height(131.6) + WALK, SOUTH + .1], [135.6, height(135.6) + WALK, SOUTH + .1], [135.6, height(135.6) + WALK, -46], [131.4, height(131.6) + WALK, -46], [1, 1, 1], [0, 1, 0]); m.quad('ashlar', [135.6, height(135.6) - .3, SOUTH], [135.6, height(135.6) - .3, -46], [135.6, height(135.6) + WALK, -46], [135.6, height(135.6) + WALK, SOUTH], granite, [1, 0, 0]);
    { // the street clock in its granite planter
      const [u, n] = spot('clock', 128.4, -8.6, 1.5, 1), y = height(u) + WALK, black = lin(0x101211), gold = lin(0x9a7a34); m.box('ashlar', u - 1.5, u + 1.5, y - .3, y + .55, n - 1, n + 1, granite); m.box('plain', u - 1.3, u + 1.3, y + .5, y + .6, n - .8, n + .8, [.05, .08, .03]);
      m.box('metal', u - .26, u + .26, y + .55, y + 1.75, n - .26, n + .26, black); m.lathe('metal', u, y, n, [[.3, 1.75], [.2, 1.9], [.11, 2.1], [.1, 3.3], [.2, 3.42], [.3, 3.6]], black, 12); m.box('metal', u - .4, u + .4, y + 3.6, y + 4.55, n - .4, n + .4, black); m.lathe('metal', u, y + 4.55, n, [[.42, 0], [.3, .14], [.1, .24], [.05, .5], [.0, .6]], gold, 10);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // four faces reading twenty to six
        const P = (a, r, o) => [u + dx * o + dz * Math.sin(a) * r, y + 4.08 + Math.cos(a) * r, n + dz * o - dx * Math.sin(a) * r], O = [dx, 0, dz]; for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283, b = (i + 1) / 20 * 6.283; m.quad('glow', P(0, 0, .44), P(0, 0, .44), P(b, .4, .44), P(a, .4, .44), [1.5, 1.35, 1.05], O); m.quad('metal', P(a, .4, .46), P(b, .4, .46), P(b, .48, .46), P(a, .48, .46), black, O); }
        const hand = (a, l, t) => { const q = t / l; m.quad('metal', P(a - 1.57, t, .45), P(a + 1.57, t, .45), P(a + q * .5, l, .45), P(a - q * .5, l, .45), black, O); }; hand(4.19, .33, .018); hand(2.97, .22, .026); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; m.quad('metal', P(a - .03, .31, .45), P(a + .03, .31, .45), P(a + .025, .37, .45), P(a - .025, .37, .45), black, O); }
      }
      lights.push({ x: u, y: y + 4.1, z: n, power: 2, c: [1, .86, .62], soft: 1 });
    }
  }

  // ---- Brunswick Square: brick piers, projecting glass bays, pale upper band and the towers above
  {
    const w = north(16.4, 89), L = w.length, deck = 33.6, n = 8, bw = L / n, stone = pale, br = [.95, .78, .74];
    for (let i = 0; i < n; i++) {
      const a = bw * i, b = a + bw, floorY = height(16.4 + a) + WALK + .1, roof = floorY + 4.1; seed++;
      w.block('brick', a, a + .75, floorY - 2, deck - 5.6, -.6, .35, br); w.block('brick', b - .75, b, floorY - 2, deck - 5.6, -.6, .35, br);
      w.block('cast', a, a + .75, floorY + 4.0, floorY + 4.25, -.6, .42, stone); w.block('cast', b - .75, b, floorY + 4.0, floorY + 4.25, -.6, .42, stone);
      // shop glass, set back under the bay
      const g = -.35, room = [bw - 1.5, 4.1], kind = [1, seed * 2.1, 9], pn = 5, pw = (bw - 1.5) / pn;
      w.block('cast', a + .75, b - .75, floorY - 2, floorY + .22, -.5, -.2, brown);
      for (let k = 0; k < pn; k++) {
        const l = a + .75 + pw * k, r = l + pw; m.glass(w.at(l, floorY + .2, g), w.at(r, floorY + .2, g), w.at(r, roof, g), w.at(l, roof, g), w.O, [[pw * k, .2, ...room], [pw * (k + 1), .2, ...room], [pw * (k + 1), 4.1, ...room], [pw * k, 4.1, ...room]], kind);
        w.block('metal', l - .035, l + .035, floorY + .2, roof, g, g + .1, black);
      }
      w.block('metal', a + .75, b - .75, floorY + 2.75, floorY + 2.84, g, g + .1, black);
      w.block('metal', a + .75, b - .75, roof, roof + .75, -.6, .5, iron); // sign band with downlights
      for (let k = 0; k < 4; k++) { const x = a + .75 + (bw - 1.5) * (k + .5) / 4; m.quad('glow', w.at(x - .1, roof - .005, .1), w.at(x + .1, roof - .005, .1), w.at(x + .1, roof - .005, .3), w.at(x - .1, roof - .005, .3), [6, 4.4, 2.6], [0, -1, 0]); const p = w.at(x, roof - .1, .3); lights.push({ x: p[0], y: p[1], z: p[2], power: 2.3, c: [1, .74, .46], soft: .9, down: 1 }); }
      shopLight(w, a + bw / 2, floorY + 1.8, .3, 7, [1, .76, .5]);
      // glazed bay with a sloping top
      const y0 = roof + .75, y1 = deck - 7.6, out = 1.35, l = a + .75, r = b - .75, rows = Math.max(1, Math.round((y1 - y0) / 2.2)), kp = 6;
      if (y1 - y0 > 1.4) {
        for (let k = 0; k < kp; k++) for (let j = 0; j < rows; j++) {
          const x = l + (r - l) * k / kp, X = l + (r - l) * (k + 1) / kp, s = y0 + (y1 - y0) * j / rows, t = y0 + (y1 - y0) * (j + 1) / rows; const RW = r - l;
          m.glass(w.at(x, s, out), w.at(X, s, out), w.at(X, t, out), w.at(x, t, out), w.O, [[x - l, .7, RW, 3.4], [X - l, .7, RW, 3.4], [X - l, 2.8, RW, 3.4], [x - l, 2.8, RW, 3.4]], [0, seed * 3 + j * 1.3 + Math.floor(k / 3) * 5.1, 7]);
          w.block('metal', x - .03, x + .03, s, t, out, out + .07, iron); if (j) w.block('metal', x, X, s - .04, s + .04, out, out + .08, iron);
        }
        for (const [x, o] of [[l, w.neg(w.X)], [r, w.X]]) m.quad('metal', w.at(x, y0, 0), w.at(x, y0, out), w.at(x, y1, out), w.at(x, y1 + 1.2, 0), iron, o);
        m.quad('slope', w.at(l, y1, out), w.at(r, y1, out), w.at(r, y1 + 1.5, 0), w.at(l, y1 + 1.5, 0), lin(0x6f8290), [w.O[0], 1, w.O[2]]);
        w.block('metal', l, r, y0 - .12, y0, 0, out + .06, iron);
      }
      w.panel('cast', l, r, y1 + 1, deck - 5.6, 0, stone);
      // upper band of windows
      upper(w, a, b, 3, [{ y0: deck - 5.6, y1: deck - 1.4, s: deck - 4.5, t: deck - 2.4, arch: 'flat', wide: .84, trim: null, bars: 1 }], { mat: 'cast', col: stone, trim: null, frame: black });
      if (i % 2) { // cloth banners on the piers
        const x = b; w.block('metal', x - .5, x + .5, floorY + 8.9, floorY + 8.95, .5, .55, black); const c = [lin(0xa8281f), lin(0xc27a1c), lin(0x23486b), lin(0x8d2a4d)][(i - 1) / 2];
        w.panel('cloth', x - .45, x + .45, floorY + 6.2, floorY + 8.9, .53, c);
      }
    }
    w.block('cast', 0, L, deck - 5.7, deck - 5.35, 0, .4, stone); w.panel('cast', 0, L, deck - 1.4, deck, 0, stone); w.moulding('cast', -.1, L + .1, deck - .5, [[0, 0], [.3, .1], [.42, .4], [.42, .6], [0, .7]], stone);
    signs.push({ wall: w, x: L / 2, y: deck - 5.5, h: .95, text: 'BRUNSWICK SQUARE', lit: true, out: .5 });
    shell(16.4, 89, NORTH, 82, deck, 'cast', stone, 0, [{ side: 'e', from: height(16.4) + 5, floors: 3, bay: 4, arch: 'flat', trim: pale }]);
    // towers: hotel, the tall office tower, 1 King Street
    tower(15, 88, 24, 44, deck, 46.8, 4, 24, stone, 3.1); tower(11.3, 54.7, 102.3, 145.7, deck, 101, 17, 0, stone, 3.9); tower(109.6, 130.4, 26, 46.8, height(120) + 6, 66, 12, 0, pale, 3.8);
    // 1 King's glass lobby, set back behind its forecourt
    const lob = new Wall(m, [94, 24.5], [1, 0], [0, -1], 36.8), ly = height(112) + .2, lk = 12, lw = 36.8 / lk;
    for (let k = 0; k < lk; k++) { m.glass(lob.at(lw * k, ly - .3), lob.at(lw * (k + 1), ly - .3), lob.at(lw * (k + 1), ly + 5), lob.at(lw * k, ly + 5), lob.O, [[lw * k, 0, 36.8, 5.2], [lw * (k + 1), 0, 36.8, 5.2], [lw * (k + 1), 5, 36.8, 5.2], [lw * k, 5, 36.8, 5.2]], [1, 31.7, 10]); lob.block('metal', lw * k - .06, lw * k + .06, ly - .3, ly + 5, 0, .2, iron); }
    lob.block('cast', -.5, 37.3, ly + 5, ly + 7.2, -.2, 1.2, pale); m.quad('roof', [94, ly + 7.2, 24], [131, ly + 7.2, 24], [131, ly + 7.2, 47], [94, ly + 7.2, 47], slate, [0, 1, 0]);
    const end = new Wall(m, [130.9, 24.5], [0, 1], [1, 0], 22.5); end.panel('cast', 0, 22.5, ly - 4, ly + 7.2, 0, pale); m.quad('walk', [131.6, height(131.6) + WALK, NORTH], [135.7, height(135.7) + WALK, NORTH], [135.7, height(135.7) + WALK, 62], [131, height(131.6) + WALK, 62], [1, 1, 1], [0, 1, 0]);
    for (const x of [6, 18, 30]) shopLight(lob, x, ly + 2.4, .4, 9, [1, .84, .64]);
    const sideW = new Wall(m, [89, NORTH], [0, 1], [1, 0], 30); sideW.panel('cast', 0, 30, 5, deck, .01, pale);
  }
  function tower(u0, u1, z0, z1, y0, y1, fl, _n, col, bay) {
    const h = (y1 - y0 - 1.5) / fl;
    for (const w of [new Wall(m, [u0, z0], [1, 0], [0, -1], u1 - u0), new Wall(m, [u0, z0], [0, 1], [-1, 0], z1 - z0), new Wall(m, [u1, z0], [0, 1], [1, 0], z1 - z0)]) {
      const n = Math.max(3, Math.round(w.length / bay)), s = w.length / n;
      for (let j = 0; j < fl; j++) {
        const y = y0 + j * h; w.panel('cast', 0, w.length, y, y + h * .36, 0, col);
        for (let i = 0; i < n; i++) {
          seed++; m.glass(w.at(s * i, y + h * .36, -.2), w.at(s * (i + 1), y + h * .36, -.2), w.at(s * (i + 1), y + h, -.2), w.at(s * i, y + h, -.2), w.O, [[0, .9, s, 2.9], [s, .9, s, 2.9], [s, 2.7, s, 2.9], [0, 2.7, s, 2.9]], [0, seed * .77 + rand(), 5]);
          w.panel('cast', s * i - .35 + (i ? 0 : .35), s * i + .35, y + h * .36, y + h, -.05, col, .9);
        }
      }
      w.block('cast', 0, w.length, y1 - 1.5, y1, -.2, .1, col);
    }
    m.quad('roof', [u0, y1, z0], [u1, y1, z0], [u1, y1, z1], [u0, y1, z1], slate, [0, 1, 0]);
  }
  buildUphill(kit); buildSlip(kit);
  return { signs, beacons };
}
