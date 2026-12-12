// Harbour tugs, small craft and the big ships (container ships, bulk carriers, tankers, general
// cargo, cruise ships, ferries), built from real hull outlines (rounded or pointed bows, flared
// sides, transom sterns) instead of stacked boxes.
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

// ---------- big ships ----------
//
// Same rule as the small boats: nothing that faces the same way shares a plane with anything
// else. Coloured bands on a hull or a house are stacked walls (one band ends where the next
// starts), a part standing on another has no bottom face, and every top is at its own height.

/** Top of a container ship's hatch covers: the boxes on deck (traffic.js) stand on it. */
export const CONTAINER_DECK_Y = 10;

const BOOT = 0x8e2a22; // red antifouling showing at the waterline
const NAVY = 0x1d2c4a;
const ACCOM = 0xf1f0ea;
const ACCOM_TOP = 0xd9d8d2;
const DARK = 0x2a2d31;

/** The part of an outline with x >= xmin (keep = 1) or x <= xmin (keep = -1). */
function clipX(out, xmin, keep = 1) {
  const r = [];
  const inside = (p) => (p[0] - xmin) * keep >= 0;
  for (let i = 0; i < out.length; i++) {
    const p = out[i], q = out[(i + 1) % out.length];
    if (inside(p)) r.push(p);
    if (inside(p) !== inside(q)) {
      const t = (xmin - p[0]) / (q[0] - p[0]);
      r.push([xmin, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return dedupe(r);
}

/** Half the width of an outline at x (the narrowest crossing, so a part placed there fits). */
function halfWidthAt(out, x) {
  let w = Infinity;
  for (let i = 0; i < out.length; i++) {
    const p = out[i], q = out[(i + 1) % out.length];
    if ((p[0] - x) * (q[0] - x) > 0 || p[0] === q[0]) continue;
    const t = (x - p[0]) / (q[0] - p[0]);
    w = Math.min(w, Math.abs(p[1] + (q[1] - p[1]) * t));
  }
  return w === Infinity ? 0 : w;
}

const lerpOut = (a, b, t) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);
const moveOut = (out, dx, dz = 0) => out.map(([x, z]) => [x + dx, z + dz]);

/**
 * Ship's hull from the waterline to the deck, painted in horizontal bands [[y, colour], …]
 * (each colour runs up to the next band's y; the last one to the deck at hd). Sides flare a
 * little; the stem rakes forward and the stern overhangs. Returns the deck outline.
 */
function shipHull(b, L, B, hd, bands, deck, plan) {
  const top = hullPlan(L, B, plan);
  const wl = hullPlan(L, B * 0.95, { ...plan, x0: -L / 2 + L * 0.012, x1: L / 2 - L * 0.03 });
  if (wl.length !== top.length) { b.loft(wl, 0, top, hd, bands[0][1], { top: deck }); return top; }
  for (let i = 0; i < bands.length; i++) {
    const y0 = bands[i][0];
    const y1 = i + 1 < bands.length ? bands[i + 1][0] : hd;
    b.loft(lerpOut(wl, top, y0 / hd), y0, lerpOut(wl, top, y1 / hd), y1, bands[i][1], i + 1 === bands.length ? { top: deck } : {});
  }
  return top;
}

/** A house of `floors` storeys on outline `plan`: plain wall, then a row of windows, per floor. */
function storeys(b, plan, y0, floors, fh, wall = ACCOM, top = ACCOM_TOP, win = GLASS) {
  let y = y0;
  for (let i = 0; i < floors; i++) {
    b.prism(plan, y, y + fh * 0.62, wall);
    b.prism(plan, y + fh * 0.62, y + fh, win, i + 1 === floors ? { top } : {});
    y += fh;
  }
  return y;
}

/** Wheelhouse with bridge wings reaching out to the ship's sides (w wide, l long, front at xf). */
function bridge(b, xf, l, w, y0, wall = ACCOM) {
  const plan = rect(l, w, xf - l / 2, 0);
  b.prism(plan, y0, y0 + 1.0, wall, { bottom: wall });
  b.prism(plan, y0 + 1.0, y0 + 2.3, GLASS);
  b.prism(offset(plan, 0.4), y0 + 2.3, y0 + 2.7, wall, { top: ACCOM_TOP, bottom: wall });
  return y0 + 2.7;
}

/** Funnel: a rounded block in the company colour with a black top. */
function funnel(b, x, z, l, w, y0, y1, colour, topCol = BLACK) {
  const plan = house(l, w, x, w * 0.35, w * 0.2).map(([px, pz]) => [px, pz + z]);
  b.prism(plan, y0, y1 - 1.4, colour);
  b.prism(plan, y1 - 1.4, y1, topCol, { top: topCol });
}

/** Mast: a thin post with a cross-tree (radar / lights). */
function mast(b, x, y0, h, w, colour = ACCOM) {
  b.box(0.6, 0.6, x, 0, y0, y0 + h, colour);
  b.prism(rect(0.4, w, x, 0), y0 + h * 0.75, y0 + h * 0.75 + 0.3, DARK, { top: DARK, bottom: DARK });
}

/** Raised forecastle over the bow, from x = xf forward, `h` tall. */
function forecastle(b, deckOut, hd, xf, h, colour, deckCol) {
  const fc = clipX(deckOut, xf, 1);
  if (fc.length >= 3) b.prism(fc, hd, hd + h, colour, { top: deckCol });
  return fc;
}

/** Deck crane: pedestal, cab, and a jib resting at an angle towards `dir` (+1 forward). */
function deckCrane(b, x, z, hd, reach, colour, dir = 1) {
  b.cyl(1.3, x, z, hd, hd + 6, colour, colour, 10);
  b.prism(rect(3.4, 3, x, z), hd + 6, hd + 9, colour, { top: colour, bottom: colour });
  b.prism(rect(1.4, 1.2, x + dir * 0.9, z), hd + 8.2, hd + 9.4, GLASS);
  const lo = rect(1.2, 1.1, x + dir * 1.2, z), hi = rect(1.2, 1.1, x + dir * (1.2 + reach), z);
  b.loft(lo, hd + 9.1, hi, hd + 9.1 + reach * 0.28, colour, { top: colour, bottom: colour });
}

/** Container ship: long box-shaped hull, hatch covers bay by bay (the boxes sit on them), house aft. */
function containerShip(b, L, B) {
  const hd = CONTAINER_DECK_Y - 1.6;
  const plan = { bl: 0.2, k: 1.4, r: 0.1 };
  const deck = shipHull(b, L, B, hd, [[0, BOOT], [1.4, 0x23395b]], 0x4b5057, plan);
  // hatch covers: one per 40 ft bay, laid out like the boxes (deckSlots in traffic-sim.js)
  const x0 = -L * 0.36 + 1, x1 = L * 0.37;
  const bays = Math.max(1, Math.floor((x1 - x0) / 13));
  for (let i = 0; i < bays; i++) {
    const x = x0 + 6.5 + i * 13;
    const w = Math.min(B * 0.86, 2 * halfWidthAt(deck, x + 6.2) - 2.4);
    if (w < 4) continue;
    b.prism(rect(12.2, w, x, 0), hd, CONTAINER_DECK_Y - 0.25, 0x3c4148);
    b.prism(rect(12.4, w + 0.3, x, 0), CONTAINER_DECK_Y - 0.25, CONTAINER_DECK_Y, 0x6a7078, { top: 0x6a7078, bottom: 0x3c4148 });
  }
  // forecastle with a breakwater, a mast on it
  const xf = x1 + 4;
  const fcH = 2.8;
  forecastle(b, deck, hd, xf, fcH, 0x23395b, 0x4b5057);
  const bw = halfWidthAt(deck, xf + 1) * 2 - 1;
  if (bw > 2) b.prism(rect(0.5, bw, xf + 1.2, 0), hd + fcH, hd + fcH + 2.2, ACCOM, { top: ACCOM });
  mast(b, L * 0.45, hd + fcH, 9, 3);
  // accommodation aft, tall enough to see over the stacks, bridge wings out to the sides
  const al = clamp(L * 0.075, 9, 18), aw = B * 0.78;
  const ax = -L * 0.405;
  const floors = Math.round(clamp(2 + L / 40, 4, 9));
  const yb = storeys(b, house(al, aw, ax, 0.6, 0.6), hd, floors, 2.8);
  const roof = bridge(b, ax + al / 2, al * 0.55, B, yb);
  mast(b, ax - al * 0.1, roof, 6, aw * 0.5);
  // engine casing and funnel just aft of it
  const fx = -L * 0.462;
  b.prism(house(L * 0.04, B * 0.4, fx, 0.5, 0.5), hd, hd + 7, ACCOM, { top: ACCOM_TOP });
  funnel(b, fx, 0, L * 0.035, B * 0.24, hd + 7, Math.max(yb + 2, hd + 14), 0x23395b);
}

/** Bulk carrier / general cargo ship: raised hatches with ridged covers, deck cranes, house aft. */
function bulker(b, L, B, { hull, deckCol, covers, crane, nHatch, cranes }) {
  const hd = clamp(L * 0.045, 5.5, 9.5);
  const plan = { bl: 0.16, k: 1.9, r: 0.12 };
  const deck = shipHull(b, L, B, hd, [[0, BOOT], [1.6, hull]], deckCol, plan);
  const xa = -L * 0.34, xb = L * 0.37;
  const pitch = (xb - xa) / nHatch;
  const hl = pitch * 0.68;
  const hatchX = [];
  for (let i = 0; i < nHatch; i++) {
    const x = xa + pitch * (i + 0.5);
    hatchX.push(x);
    const w = Math.min(B * 0.6, 2 * halfWidthAt(deck, x + hl / 2) - 4);
    if (w < 3) continue;
    b.prism(rect(hl, w, x, 0), hd, hd + 1.6, deckCol === covers ? DARK : deckCol);
    b.loft(rect(hl + 0.4, w + 0.4, x, 0), hd + 1.6, rect(hl, w * 0.35, x, 0), hd + 2.5, covers, { top: covers, bottom: covers });
  }
  // cranes between the hatches, alternating sides, jibs resting forward
  for (let i = 0; i < cranes && i + 1 < hatchX.length; i++) {
    const x = (hatchX[i] + hatchX[i + 1]) / 2;
    deckCrane(b, x, (i % 2 ? 1 : -1) * B * 0.08, hd, pitch * 0.9, crane);
  }
  forecastle(b, deck, hd, xb + 3, 2.6, hull, deckCol);
  mast(b, L * 0.45, hd + 2.6, 7, 2.5);
  const al = clamp(L * 0.08, 8, 16), aw = B * 0.74;
  const ax = -L * 0.41;
  const floors = Math.round(clamp(L / 40, 3, 6));
  const yb = storeys(b, house(al, aw, ax, 0.6, 0.6), hd, floors, 2.8);
  const roof = bridge(b, ax + al / 2, al * 0.55, B * 0.98, yb);
  mast(b, ax - al * 0.1, roof, 5, aw * 0.5);
  funnel(b, ax - al * 0.25, 0, al * 0.42, B * 0.26, roof, roof + 6.5, hull);
}

/** Tanker: flat deck painted green, pipes and catwalk down the middle, manifold amidships. */
function tanker(b, L, B) {
  const hd = clamp(L * 0.04, 5, 8.5);
  const plan = { bl: 0.15, k: 2.1, r: 0.12 };
  const hull = 0x7a2420;
  const dk = 0x4f6b4a;
  const deck = shipHull(b, L, B, hd, [[0, 0x2a2c30], [1.6, hull]], dk, plan);
  const xa = -L * 0.35, xb = L * 0.38;
  // three pipes on low stands, the catwalk above them on legs
  for (const z of [-1.3, 0, 1.3]) b.prism(rect(xb - xa, 0.55, (xa + xb) / 2, z), hd + 0.9, hd + 1.45, 0x9aa0a6, { top: 0x9aa0a6, bottom: 0x9aa0a6 });
  b.prism(rect(xb - xa, 1.3, (xa + xb) / 2, 0), hd + 2.6, hd + 2.85, 0xb8bcc0, { top: 0xb8bcc0, bottom: 0xb8bcc0 });
  for (let x = xa + 6; x < xb; x += 18) {
    for (const z of [-2, 2]) b.box(0.35, 0.35, x, z, hd, hd + 2.6, 0x9aa0a6);
  }
  // cargo manifold across the deck amidships, a hose crane beside it
  const mx = -L * 0.02;
  for (const dx of [-1.6, 1.6]) b.prism(rect(0.8, B * 0.84, mx + dx, 0), hd + 0.4, hd + 1.2, 0xc9a227, { top: 0xc9a227, bottom: 0xc9a227 });
  deckCrane(b, mx + 6, B * 0.18, hd, 11, ACCOM, -1);
  forecastle(b, deck, hd, xb + 3, 2.6, hull, dk);
  mast(b, L * 0.45, hd + 2.6, 7, 2.5);
  const al = clamp(L * 0.085, 8, 16), aw = B * 0.76;
  const ax = -L * 0.405;
  const yb = storeys(b, house(al, aw, ax, 0.6, 0.6), hd, Math.round(clamp(L / 36, 3, 6)), 2.8);
  const roof = bridge(b, ax + al / 2, al * 0.55, B * 0.98, yb);
  mast(b, ax - al * 0.1, roof, 5, aw * 0.5);
  funnel(b, ax - al * 0.3, 0, al * 0.42, B * 0.26, roof, roof + 6.5, hull);
}

/** Cruise ship: white hull and a tall white superstructure of balcony decks, stepped at both ends. */
function cruiseShip(b, L, B) {
  const hd = clamp(L * 0.045, 6, 13);
  const plan = { bl: 0.22, k: 1.35, r: 0.32 };
  const fh = 2.9;
  // navy at the waterline, white hull with two rows of portholes
  const deck = shipHull(b, L, B, hd, [[0, NAVY], [hd * 0.28, WHITE], [hd * 0.55, GLASS], [hd * 0.62, WHITE], [hd * 0.8, GLASS], [hd * 0.86, WHITE]], 0xc9b38c, plan);
  const n = Math.round(clamp(L / 32, 3, 10));
  let y = hd;
  let top = null;
  for (let i = 0; i < n; i++) {
    // each deck a little shorter at both ends: terraces aft, a stepped rounded front
    const xs0 = -L / 2 + L * (0.06 + 0.012 * i);
    const xs1 = L / 2 - L * (0.12 + 0.012 * i);
    const bs = B * (i === 0 ? 0.84 : 0.94);
    top = hullPlan(xs1 - xs0, bs, { x0: xs0, x1: xs1, bl: 0.14, k: 1.6, r: 0.15 });
    b.prism(top, y, y + fh * 0.55, WHITE);
    b.prism(top, y + fh * 0.55, y + fh, i % 3 === 2 ? 0x2f4b6e : GLASS, { top: 0xe6e4de });
    y += fh;
  }
  // lifeboats along both sides on the ledge beside the first deck
  const nb = Math.round(clamp(L / 30, 3, 9));
  for (let i = 0; i < nb; i++) {
    const x = -L * 0.2 + (i / Math.max(1, nb - 1)) * L * 0.38;
    for (const s of [-1, 1]) {
      const zz = s * (B / 2 - 2);
      const boat = house(9, 2.6, x, 1, 1).map(([px, pz]) => [px, pz + zz]);
      b.prism(boat, hd + 0.8, hd + 2.2, 0xf07c1a, { bottom: 0xf07c1a });
      b.prism(boat, hd + 2.2, hd + 3.0, WHITE, { top: WHITE });
    }
  }
  // bridge near the front of the top decks, wings to the full beam
  // (sits on the second-highest deck and pokes out ahead of the top one)
  const xf = L / 2 - L * (0.12 + 0.012 * (n - 1)) + 3;
  bridge(b, xf, 7, B, y - fh);
  // pool and sun deck on top, funnel aft
  b.prism(rect(L * 0.07, B * 0.3, -L * 0.02, 0), y, y + 0.6, ACCOM, { top: 0x2fa8d8 });
  funnel(b, -L * 0.25, 0, L * 0.08, B * 0.32, y, y + 11, 0x1d3f8a);
  mast(b, xf - 12, y, 6, 3);
}

/** Car ferry (like Saint John's Digby ferry): navy hull, white upperworks, bridge forward, two funnels. */
function ferryShip(b, L, B) {
  const hd = clamp(L * 0.07, 5, 9);
  const plan = { bl: 0.2, k: 1.5, r: 0.2 };
  shipHull(b, L, B, hd, [[0, BOOT], [0.8, NAVY], [hd * 0.62, WHITE], [hd * 0.78, GLASS], [hd * 0.88, WHITE]], 0x8c8f93, plan);
  const fh = 2.8;
  let y = hd;
  for (let i = 0; i < 3; i++) {
    const xs0 = -L * (0.3 - 0.03 * i), xs1 = L * (0.32 - 0.03 * i);
    const p = hullPlan(xs1 - xs0, B * (0.96 - 0.05 * i), { x0: xs0, x1: xs1, bl: 0.18, k: 1.6, r: 0.1 });
    b.prism(p, y, y + fh * 0.5, WHITE);
    b.prism(p, y + fh * 0.5, y + fh, GLASS, { top: 0xe6e4de });
    y += fh;
  }
  const xf = L * (0.32 - 0.06) - 1;
  const roof = bridge(b, xf, 5, B, y);
  mast(b, xf - 4, roof, 6, 3);
  for (const z of [-B * 0.22, B * 0.22]) funnel(b, -L * 0.16, z, 6, 3.2, y, y + 6, WHITE, NAVY);
}

/** Model for a big ship, bow towards +x, waterline at y = 0. */
export function bigShipGeometry(kind, L, B) {
  const b = new Builder();
  L = Math.max(L, 40);
  B = clamp(B, 8, L * 0.25);
  if (kind === 'container') containerShip(b, L, B);
  else if (kind === 'cruise' || (kind === 'ferry' && L >= 160)) cruiseShip(b, L, B);
  else if (kind === 'ferry') ferryShip(b, L, B);
  else if (kind === 'tanker') tanker(b, L, B);
  else if (kind === 'bulk') bulker(b, L, B, { hull: 0x2a2c30, deckCol: 0x7a3b2e, covers: 0x7d8a6e, crane: 0xe0b43a, nHatch: L > 170 ? 7 : 5, cranes: 4 });
  else bulker(b, L, B, { hull: 0x2e5a43, deckCol: 0x6e6a64, covers: 0x2e5a43, crane: 0xe0b43a, nHatch: L > 110 ? 4 : 3, cranes: L > 110 ? 2 : 1 });
  return b.geometry();
}
