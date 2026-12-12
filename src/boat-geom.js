// Harbour tugs and small craft heard on the AIS receiver, built from real hull outlines (rounded
// or pointed bows, flared sides) instead of stacked boxes.
//
// Flicker rule (Justin, Dec 11: "weird texture flashes and scrapes"): no two faces that face the
// same way may share a plane. The old box boats had a dark rubbing strake whose top sat exactly
// on the hull top, so the two fought on iPhones (stripes and scratches). Here a part that sits on
// another has no bottom face, bands stacked on one outline are walls only, and every roof or rail
// top is at its own height.
import * as THREE from 'three';

const WHITE = 0xf2f2ee;
const GLASS = 0x18222e;
const BLACK = 0x161616;
const GREY = 0x6b6f76;
// Atlantic Towing (Saint John's harbour tugs): green hull, white house, red details
const TUG_GREEN = 0x245c3d;
const TUG_RED = 0xb3261e;
const TUG_DECK = 0x4a5e4f; // worn green-grey deck paint

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The same colour a little darker (a deck painted to match the hull). */
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();

class Builder {
  constructor() { this.pos = []; this.col = []; }

  tri(a, b, c, colour, want) {
    // flip so the face points towards `want` (outward), whatever order the points came in
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) [b, c] = [c, b];
    this.pos.push(...a, ...b, ...c);
    const k = new THREE.Color(colour);
    for (let i = 0; i < 3; i++) this.col.push(k.r, k.g, k.b);
  }

  quad(a, b, c, d, colour, want) { this.tri(a, b, c, colour, want); this.tri(a, c, d, colour, want); }

  /** Horizontal cap over an outline [[x, z], …] at height y, facing up (dir 1) or down (-1). */
  cap(out, y, colour, dir = 1) {
    const idx = THREE.ShapeUtils.triangulateShape(out.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [i, j, k] of idx) this.tri([out[i][0], y, out[i][1]], [out[j][0], y, out[j][1]], [out[k][0], y, out[k][1]], colour, [0, dir, 0]);
  }

  /**
   * Sides from outline `lo` at y0 to outline `hi` at y1 (same number of points), facing out
   * (inward = true for the inside of a bulwark). Optional top / bottom caps.
   */
  loft(lo, y0, hi, y1, colour, { top = null, bottom = null, inward = false } = {}) {
    const n = lo.length;
    const [cx, cz] = centre(hi);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const mx = (lo[i][0] + lo[j][0] + hi[i][0] + hi[j][0]) / 4 - cx;
      const mz = (lo[i][1] + lo[j][1] + hi[i][1] + hi[j][1]) / 4 - cz;
      const s = inward ? -1 : 1;
      this.quad([lo[i][0], y0, lo[i][1]], [lo[j][0], y0, lo[j][1]], [hi[j][0], y1, hi[j][1]], [hi[i][0], y1, hi[i][1]], colour, [mx * s, 0, mz * s]);
    }
    if (top != null) this.cap(hi, y1, top, 1);
    if (bottom != null) this.cap(lo, y0, bottom, -1);
  }

  /** Straight-sided block on an outline. */
  prism(out, y0, y1, colour, opts = {}) { this.loft(out, y0, out, y1, colour, opts); }

  /** Flat band between an outline and the same outline pushed out by d (a fender, a rail). */
  band(inner, outer, y0, y1, colour) {
    this.loft(outer, y0, outer, y1, colour);
    const n = inner.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad([inner[i][0], y1, inner[i][1]], [inner[j][0], y1, inner[j][1]], [outer[j][0], y1, outer[j][1]], [outer[i][0], y1, outer[i][1]], colour, [0, 1, 0]);
      this.quad([inner[i][0], y0, inner[i][1]], [inner[j][0], y0, inner[j][1]], [outer[j][0], y0, outer[j][1]], [outer[i][0], y0, outer[i][1]], colour, [0, -1, 0]);
    }
  }

  /** Thin-walled bulwark (outer face, inner face, rail on top) standing on a deck. */
  bulwark(out, y0, y1, colour, rail, t = 0.2) {
    const inner = offset(out, -t);
    this.prism(out, y0, y1, colour);
    this.prism(inner, y0, y1, colour, { inward: true });
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad([inner[i][0], y1, inner[i][1]], [inner[j][0], y1, inner[j][1]], [out[j][0], y1, out[j][1]], [out[i][0], y1, out[i][1]], rail, [0, 1, 0]);
    }
  }

  box(l, w, x, z, y0, y1, colour, top = colour) { this.prism(rect(l, w, x, z), y0, y1, colour, { top }); }

  cyl(r, x, z, y0, y1, colour, top = colour, seg = 10) {
    const out = [];
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; out.push([x + r * Math.cos(a), z + r * Math.sin(a)]); }
    this.prism(out, y0, y1, colour, { top });
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function centre(out) {
  let x = 0, z = 0;
  for (const p of out) { x += p[0]; z += p[1]; }
  return [x / out.length, z / out.length];
}

/** Outline pushed out (d > 0) or in along each corner's bisector; d may be a function of x. */
function offset(out, d) {
  const n = out.length;
  return out.map((p, i) => {
    const a = out[(i - 1 + n) % n], b = out[(i + 1) % n];
    // edge normals of the two edges at this corner, pointing away from the centre
    const [cx, cz] = centre(out);
    const en = (u, v) => {
      let nx = v[1] - u[1], nz = -(v[0] - u[0]);
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      const mx = (u[0] + v[0]) / 2 - cx, mz = (u[1] + v[1]) / 2 - cz;
      return nx * mx + nz * mz < 0 ? [-nx, -nz] : [nx, nz];
    };
    const n1 = en(a, p), n2 = en(p, b);
    let bx = n1[0] + n2[0], bz = n1[1] + n2[1];
    const l = Math.hypot(bx, bz) || 1;
    bx /= l; bz /= l;
    const cos = Math.max(0.5, bx * n1[0] + bz * n1[1]);
    const dd = (typeof d === 'function' ? d(p[0], p[1]) : d) / cos;
    return [p[0] + bx * dd, p[1] + bz * dd];
  });
}

/** Rectangle l (along x) by w, centred at (x, z). */
function rect(l, w, x = 0, z = 0) {
  return [[x - l / 2, z - w / 2], [x + l / 2, z - w / 2], [x + l / 2, z + w / 2], [x - l / 2, z + w / 2]];
}

/** Rectangle with its corners cut off (c at the front, cb at the back): a deckhouse plan. */
function house(l, w, x, c, cb = c * 0.5) {
  const a = x - l / 2, f = x + l / 2, h = w / 2;
  return [[a + cb, -h], [f - c, -h], [f, -h + c], [f, h - c], [f - c, h], [a + cb, h], [a, h - cb], [a, -h + cb]];
}

/**
 * Hull plan from stern to bow, bow towards +x: square stern with rounded corners (radius r),
 * parallel sides, then a bow `bl` long; k = 2 is a full round tug bow, smaller k is finer and
 * more pointed. The same outline, narrower and shorter, makes the waterline.
 */
function hullPlan(L, B, { bl = 0.3, k = 2, r = 0.15, x0 = -L / 2, x1 = L / 2 } = {}) {
  const w = B / 2;
  const rr = clamp(r * B, 0.05, w * 0.95);
  const xb = x1 - bl * (x1 - x0);
  const half = [];
  half.push([x0, 0]);
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2); // stern corner arc
    half.push([x0 + rr - rr * Math.cos(a), w - rr + rr * Math.sin(a)]);
  }
  const N = 10;
  for (let i = 0; i <= N; i++) {
    const u = Math.sin((i / N) * (Math.PI / 2));
    const z = i === N ? 0 : w * Math.pow(1 - Math.pow(u, k), 1 / k);
    half.push([xb + (x1 - xb) * u, z]);
  }
  // mirror: down the port side then back along starboard (dropping the shared ends)
  const other = half.slice(1, -1).reverse().map(([x, z]) => [x, -z]);
  return dedupe([...half, ...other]);
}
function dedupe(out) {
  const r = [];
  for (const p of out) {
    const q = r[r.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3) r.push(p);
  }
  if (r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-3) r.pop();
  return r;
}

/** Hull from the waterline (y 0) to the deck: flared sides, deck on top. */
function hull(b, L, B, hd, colour, deck, plan) {
  const top = hullPlan(L, B, plan);
  const wl = hullPlan(L, B * 0.86, { ...plan, x0: -L / 2 + L * 0.03, x1: L / 2 - L * 0.06 });
  b.loft(wl, 0, top, hd, colour, { top: deck });
  return top;
}

/** Wheelhouse: plain lower walls, glass all round, a roof with a little overhang. */
function cabin(b, plan, y0, lower, glass, roofCol = WHITE, overhang = 0.15, wall = WHITE) {
  if (lower > 0) b.prism(plan, y0, y0 + lower, wall);
  b.prism(plan, y0 + lower, y0 + lower + glass, GLASS);
  const yr = y0 + lower + glass;
  b.prism(offset(plan, overhang), yr, yr + 0.22, roofCol, { top: roofCol, bottom: roofCol });
  return yr + 0.22;
}

/** A harbour ASD tug like Atlantic Towing's in Saint John (about 30 m x 11 m). */
function tug(b, L, B) {
  const hd = clamp(L * 0.085, 1.6, 3); // deck above the water
  const plan = { bl: 0.24, k: 2.2, r: 0.3 };
  const deck = hull(b, L, B, hd, TUG_GREEN, TUG_DECK, plan);
  // a thick black fender all round, fatter on the bow and the stern (push bow)
  const bowStart = L / 2 - plan.bl * L;
  const fat = (x) => 0.35 + 0.65 * clamp((x - bowStart) / (L * plan.bl), 0, 1) + 0.35 * clamp((-L / 2 + 2 - x) / 2, 0, 1);
  b.band(deck, offset(deck, fat), hd - 1.1, hd - 0.15, BLACK);
  b.bulwark(deck, hd, hd + 0.9, TUG_GREEN, WHITE, 0.22);
  // two-level white house forward of midships, wheelhouse on top with windows all round
  const hx = L * 0.06;
  const hl = L * 0.4, hw = B * 0.64;
  const y1 = hd + clamp(L * 0.085, 1.8, 2.6);
  b.prism(house(hl, hw, hx, hw * 0.22, hw * 0.12), hd, y1, WHITE, { top: 0xdedcd6 });
  // portholes / door band on the house sides: dark strip set just proud of the wall
  const wl = L * 0.24, ww = B * 0.56;
  const wx = hx + L * 0.04;
  const wh = house(wl, ww, wx, ww * 0.25, ww * 0.1);
  const roof = cabin(b, wh, y1, 0.6, 1.25, WHITE, 0.3);
  // mast with radar on the wheelhouse roof, fire monitors in front of it
  b.box(0.35, 0.35, wx - wl * 0.15, 0, roof, roof + 3.4, WHITE);
  b.box(0.25, B * 0.32, wx - wl * 0.15, 0, roof + 2.3, roof + 2.5, 0x2a2d31);
  b.box(1.8, 0.3, wx - wl * 0.15, 0, roof + 2.7, roof + 2.9, 0x2a2d31);
  for (const z of [-ww * 0.25, ww * 0.25]) b.cyl(0.28, wx + wl * 0.28, z, roof, roof + 0.7, TUG_RED);
  // twin exhaust stacks aft of the wheelhouse: white with black tops
  const sx = hx - hl / 2 + L * 0.06;
  for (const z of [-hw * 0.3, hw * 0.3]) {
    b.cyl(0.55, sx, z, y1, y1 + 2.4, WHITE, null, 12);
    b.cyl(0.55, sx, z, y1 + 2.4, y1 + 3.0, BLACK, BLACK, 12);
  }
  // bow winch on the foredeck, towing winch and H-bitt aft
  b.cyl(0.6, L * 0.33, -B * 0.12, hd, hd + 1.3, GREY);
  b.cyl(0.6, L * 0.33, B * 0.12, hd, hd + 1.3, GREY);
  b.box(L * 0.08, B * 0.42, -L * 0.24, 0, hd, hd + 1.4, GREY, 0x55585c);
  b.box(0.5, B * 0.5, -L * 0.36, 0, hd + 1.4, hd + 1.7, TUG_RED);
  for (const z of [-B * 0.2, B * 0.2]) b.box(0.5, 0.5, -L * 0.36, z, hd, hd + 1.4, TUG_RED);
}

/**
 * Small fast craft: pilot boat, rescue / police launch, port tender. Fine pointed bow, D-fender
 * all round, a cabin forward of midships with windows all round.
 */
function launch(b, L, B, colour, style) {
  const hd = clamp(L * 0.11, 0.9, 2.2);
  const plan = { bl: 0.38, k: 1.5, r: 0.12 };
  const deck = hull(b, L, B, hd, colour, shade(colour, 0.78), plan);
  b.band(deck, offset(deck, 0.22), hd - 0.45, hd - 0.05, BLACK);
  const cl = L * (style === 'pilot' ? 0.4 : 0.36), cw = B * 0.7;
  const cx = L * 0.02;
  const plan2 = house(cl, cw, cx, cw * 0.3, cw * 0.1);
  const lower = clamp(L * 0.03, 0.35, 0.8);
  const glass = clamp(L * 0.055, 0.8, 1.3);
  const roof = cabin(b, plan2, hd, lower, glass, WHITE, 0.12);
  // radar arch / mast with lights
  const mx = cx - cl * 0.2;
  b.box(0.24, 0.24, mx, 0, roof, roof + clamp(L * 0.12, 1, 2.4), WHITE);
  b.box(0.12, cw * 0.55, mx, 0, roof + clamp(L * 0.08, 0.7, 1.6), roof + clamp(L * 0.08, 0.7, 1.6) + 0.14, 0x2a2d31);
  if (style === 'patrol') {
    for (const z of [-cw * 0.2, cw * 0.2]) b.box(0.3, 0.3, cx + cl * 0.15, z, roof, roof + 0.25, z > 0 ? 0x1f6feb : 0xd32f2f);
  }
}

/** Fishing boat: high wheelhouse forward, open working deck aft with a mast and boom. */
function fishing(b, L, B, colour) {
  const hd = clamp(L * 0.1, 0.9, 2.4);
  const plan = { bl: 0.3, k: 1.7, r: 0.2 };
  const deck = hull(b, L, B, hd, colour, 0x8c8f88, plan);
  b.bulwark(deck, hd, hd + 0.7, colour, WHITE, 0.15);
  const cl = L * 0.24, cw = B * 0.62;
  const cx = L * 0.17;
  const plan2 = house(cl, cw, cx, cw * 0.2, 0.1);
  const roof = cabin(b, plan2, hd, clamp(L * 0.06, 0.6, 1.4), clamp(L * 0.05, 0.7, 1.1), WHITE, 0.12);
  b.box(0.25, 0.25, cx, 0, roof, roof + clamp(L * 0.18, 2, 5), WHITE);
  const mx = -L * 0.15, mh = clamp(L * 0.3, 3, 8);
  b.box(0.3, 0.3, mx, 0, hd, hd + mh, 0xe0b43a);
  b.box(L * 0.25, 0.2, mx - L * 0.12, 0, hd + mh * 0.6, hd + mh * 0.6 + 0.2, 0xe0b43a); // boom
}

/** Sailboat: white hull, low coachroof, tall mast. */
function sail(b, L, B) {
  const hd = clamp(L * 0.08, 0.6, 1.4);
  const deck = hull(b, L, B, hd, WHITE, 0xc9b38c, { bl: 0.45, k: 1.6, r: 0.25 });
  b.band(deck, offset(deck, 0.06), hd - 0.18, hd - 0.04, 0x1f3f7a);
  cabin(b, house(L * 0.3, B * 0.55, -L * 0.02, B * 0.15, 0.1), hd, 0.2, 0.35, WHITE, 0.03);
  b.box(0.18, 0.18, L * 0.08, 0, hd, hd + L * 1.25, 0xd8d8d8);
  b.box(L * 0.38, 0.12, -L * 0.11, 0, hd + 1.5, hd + 1.62, 0xd8d8d8); // boom
}

/** Motor cruiser: white hull, windscreen and a flybridge-ish top. */
function pleasure(b, L, B) {
  const hd = clamp(L * 0.1, 0.7, 1.8);
  const deck = hull(b, L, B, hd, WHITE, 0xc9b38c, { bl: 0.4, k: 1.6, r: 0.25 });
  b.band(deck, offset(deck, 0.08), hd - 0.3, hd - 0.1, 0x2b4c7e);
  cabin(b, house(L * 0.36, B * 0.72, L * 0.02, B * 0.3, 0.1), hd, 0.3, clamp(L * 0.05, 0.5, 1), WHITE, 0.06);
}

/** Workboat / supply-type vessel: house forward, long open deck aft behind bulwarks. */
function work(b, L, B, colour) {
  const hd = clamp(L * 0.07, 1.2, 4);
  const plan = { bl: 0.2, k: 2, r: 0.12 };
  const deck = hull(b, L, B, hd, colour, 0x6e6a64, plan);
  b.bulwark(deck, hd, hd + clamp(L * 0.025, 0.7, 1.2), colour, WHITE, 0.2);
  b.band(deck, offset(deck, 0.25), hd - 0.8, hd - 0.2, BLACK);
  const levels = L > 40 ? 2 : 1;
  const hl = L * 0.26, hw = B * 0.78;
  const hx = L * 0.2;
  let y = hd;
  for (let i = 0; i < levels; i++) {
    const s = 1 - i * 0.12;
    b.prism(house(hl * s, hw * s, hx, hw * 0.12, 0.2), y, y + 2.6, WHITE, { top: 0xdedcd6 });
    y += 2.6;
  }
  const wl = hl * 0.7, ww = hw * 0.8;
  const roof = cabin(b, house(wl, ww, hx, ww * 0.12, 0.2), y, 0.5, 1.2, WHITE, 0.25);
  b.box(0.35, 0.35, hx - wl * 0.2, 0, roof, roof + 3, WHITE);
  b.box(0.25, ww * 0.6, hx - wl * 0.2, 0, roof + 2, roof + 2.2, 0x2a2d31);
  b.cyl(0.5, hx - hl / 2 - 0.8, -hw * 0.3, hd, y + 0.8, colour, BLACK);
}

/** Model for a tug or small craft heard on AIS, bow towards +x, waterline at y = 0. */
export function smallCraftGeometry(kind, L, B, colour, style) {
  const b = new Builder();
  L = Math.max(L, 4);
  B = clamp(B, 1.5, L * 0.6);
  if (kind === 'tug') tug(b, L, B);
  else if (style === 'fishing') fishing(b, L, B, colour ?? 0x546e7a);
  else if (style === 'sail') sail(b, L, B);
  else if (style === 'pleasure') pleasure(b, L, B);
  else if (style === 'work' || L >= 25) work(b, L, B, colour ?? GREY);
  else launch(b, L, B, colour ?? GREY, style);
  return b.geometry();
}
