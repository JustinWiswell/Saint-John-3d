// The test block in its own axes: u = metres downhill (west) from Germain Street along King,
// n = metres north of the centreline. In the scene x = u, y = height above sea, z = n.
const OX = -49, OZ = -349, C = 0.9705, S = 0.2408;
export function toBlock(x, z) { const a = x - OX, b = z - OZ; return [-C * a + S * b, -S * a - C * b]; }
toBlock.back = (u, n) => [OX - C * u - S * n, OZ + S * u - C * n];

// Street heights every 15 m from the lidar ground, smoothed (about 1 in 11 down to Prince William)
const H0 = -75, STEP = 15;
const H = [25, 24, 22.9, 21.9, 20.95, 20.1, 18.75, 17.2, 15.85, 14.6, 13.4, 12.15, 10.95, 9.95, 9.2, 8.55, 7.95, 7.5, 7.2, 7.0, 6.7, 6.2, 5.9, 5.7, 5.6];
const at = (i) => H[Math.max(0, Math.min(H.length - 1, i))];
export function height(u) {
  const t = Math.max(0, Math.min(H.length - 1.001, (u - H0) / STEP)), i = Math.floor(t), f = t - i;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

// Curbs stand 7.3 m from the centreline and come out to 4.7 m at the crossings (the City's sidewalk
// lines show the same corners), which leaves parking bays between them.
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CORNERS = [[-40, -4], [4, 14], [52, 80], [125, 137], [143, 175]];
export function curb(u) {
  let c = 0;
  for (const [a, b] of CORNERS) c = Math.max(c, ease(a - 4, a, u) * (1 - ease(b, b + 4, u)));
  return 7.3 - 2.6 * c;
}
export const WALK = 0.15; // curb height
export const SOUTH = -13.1, NORTH = 18.9; // building lines
// cross streets: [from, to, sides]
export const CROSS = [
  { u: 0, half: 4, sides: [-1, 1] }, // Germain Street
  { u: 66, half: 3.6, sides: [-1] }, // Canterbury Street
  { u: 140, half: 4.4, sides: [-1, 1] }, // Prince William Street and Chipman Hill
];
export function onCross(u, side) { return CROSS.find((c) => c.sides.includes(side) && Math.abs(u - c.u) < c.half); }
/** Height of whatever is underfoot. */
export function surface(u, n) {
  const side = n < 0 ? -1 : 1;
  const road = Math.abs(n) < curb(u) || onCross(u, side);
  const crown = Math.abs(n) < 7.4 ? 0.10 * (1 - (n / 7.4) ** 2) : 0;
  return height(u) + (road ? crown : WALK);
}
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
