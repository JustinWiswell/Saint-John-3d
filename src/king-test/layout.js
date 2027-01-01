// King Street in its own axes: u = metres downhill (west) from Germain Street along King,
// n = metres north of the centreline. In the scene x = u, y = height above sea, z = n.
// The street runs from King's Square (u = -280) through Charlotte (-140), Germain (0) and
// Prince William (140) to Water Street (190) and the head of Market Slip (322).
const OX = -49, OZ = -349, C = 0.9705, S = 0.2408;
export function toBlock(x, z) { const a = x - OX, b = z - OZ; return [-C * a + S * b, -S * a - C * b]; }
toBlock.back = (u, n) => [OX - C * u - S * n, OZ + S * u - C * n];

// Street heights every 15 m from the lidar ground, smoothed (about 1 in 11 down to Prince William)
const H0 = -315, STEP = 15;
const H = [33.6, 33.3, 32.95, 32.7, 32.4, 32.1, 31.8, 31.6, 31.35, 30.95, 30.35, 29.8, 29.2, 28.35, 27.15, 26.05,
  25, 24, 22.9, 21.9, 20.95, 20.1, 18.75, 17.2, 15.85, 14.6, 13.4, 12.15, 10.95, 9.95, 9.2, 8.55, 7.95, 7.5, 7.2, 7.0, 6.7, 6.2, 5.9, 5.7, 5.6, 5.5, 5.4, 5.35, 5.35];
const at = (i) => H[Math.max(0, Math.min(H.length - 1, i))];
export function height(u) {
  const t = Math.max(0, Math.min(H.length - 1.001, (u - H0) / STEP)), i = Math.floor(t), f = t - i;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

// Curbs stand 9.9 m from the centreline (the City's sidewalk lines run at 11.7 m), room for cars parked
// at an angle, and come out to 4.7 m at the crossings, one of them halfway up from Germain to Charlotte. Below Prince William the
// two directions part around an island and meet Water Street.
export const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CORNERS = [[-136, -124], [-70, -46], [-14, -4], [4, 14], [52, 80], [125, 146]];
export function curb(u, side = 1) {
  if (u > 146) return 4.7 + (side < 0 ? 7.4 : 8.7) * ease(146, 164, u);
  let c = 0;
  for (const [a, b] of CORNERS) c = Math.max(c, ease(a - 3, a, u) * (1 - ease(b, b + 3, u)));
  return 9.9 - 5.2 * c;
}
/** Angled stalls: where each row starts and ends along the street. */
export const STALLS = [[-120, -74], [-42, -18], [18, 48], [84, 121]], STALL = 3.9, NOSE = 9.75, TAIL = 4.9;
export function stalls() { const out = []; for (const [a, b] of STALLS) for (const s of [-1, 1]) { const lo = s > 0 ? a + 5 : a, hi = s > 0 ? b : b - 5, n = Math.floor((hi - lo) / STALL); for (let i = 0; i <= n; i++) out.push({ u: lo + i * STALL, s, end: i === n }); } return out; } // u: where the line meets the curb
/** The island between the two directions west of Prince William: [south edge, north edge] or null. */
export function island(u) { if (u < 153 || u > 181) return null; const w = Math.sqrt(Math.max(0, Math.min(1, (u - 153) / 9) * Math.min(1, (181 - u) / 2.2))); return [-4.0 * w + .6 * (1 - w), 5.0 * w + .6 * (1 - w)]; }
export const WALK = 0.15; // curb height
export const SOUTH = -13.1, NORTH = 18.9, NORTH_UP = 16.2; // building lines (NORTH_UP: Charlotte to Germain)
export const WEST = { edge: 310, south: -62, north: 30, plaza: -28 }; // paved ground around Market Slip: the tidal steps start at edge; the gathering space ends at plaza
export const SQUARE = { u0: -272, u1: -148, n: 55, bu: -209.6, bn: 1.35 }; // King's Square and its bandstand
export const north = (u) => (u < 0 ? NORTH_UP : u < 89 ? NORTH : u < 131.6 ? NORTH + 6 : 44.5);
export const south = (u) => (u > 143 ? -44 : SOUTH);
// cross streets: [from, to, sides]
export const CROSS = [
  { u: -140, half: 5.6, sides: [-1, 1] }, // Charlotte Street
  { u: 0, half: 4, sides: [-1, 1] }, // Germain Street
  { u: 66, half: 3.6, sides: [-1] }, // Canterbury Street
  { u: 140, half: 4.4, sides: [-1, 1] }, // Prince William Street and Chipman Hill
  { u: 189.5, half: 5.5, sides: [-1, 1] }, // Water Street and St. Patrick Street
];
export function onCross(u, side) { return CROSS.find((c) => c.sides.includes(side) && Math.abs(u - c.u) < c.half); }
/** Is this spot on the carriageway? */
export function onRoad(u, n) {
  if (u < -145.6 || u > 195) return false; const side = n < 0 ? -1 : 1;
  if (onCross(u, side)) return true; const i = island(u); if (i && n > i[0] && n < i[1]) return false;
  return Math.abs(n) < curb(u, side);
}
export const crown = (u, n) => (Math.abs(n) < 10 && u < 150 && u > -134 ? 0.10 * (1 - (n / 10) ** 2) * (1 - ease(140, 150, u)) * ease(-134, -128, u) : 0);
/** Height of whatever is underfoot. */
export function surface(u, n) { return height(u) + (onRoad(u, n) ? crown(u, n) : WALK); }
/** Keep a walker out of the buildings, the bandstand and the water. */
export function keepIn(u, n) {
  u = Math.max(-280, Math.min(WEST.edge - 1.2, u));
  if (u < -145) { n = Math.max(-62, Math.min(62, n)); const a = u - SQUARE.bu, b = n - SQUARE.bn, d = Math.hypot(a, b) || 1; if (d < 6) { u = SQUARE.bu + a / d * 6; n = SQUARE.bn + b / d * 6; } return [u, n]; }
  if (u > 195) return [u, Math.max(WEST.south + 2, Math.min(WEST.north - 1.6, n))];
  const lo = onCross(u, -1) ? -60 : south(u) + .7, hi = onCross(u, 1) ? 45 : north(u) - .9;
  return [u, Math.max(lo, Math.min(hi, n))];
}
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
