// Justin's rule: posts, lamps, planters, benches and trees never stand where people walk or cars drive.
// Everything placed on the ground asks `spot` for a place. It moves to the nearest free one, or is left out.
import { TO_WATER_ST, TRAIL, WATER_ST_WALK } from '../waterfront.js';
import { plazaXZ } from '../market-plaza.js';
import { toBlock, CROSS, SQUARE, WEST, curb, north, onRoad, south } from './layout.js';

export const CROSSWALKS = [-131.2, -61, -7.2, 7.2, 59, 73, 132.4, 147.6];
export const WATER_ST = [[189.5, 11], [193, 17], [202, 27], [216, 47], [232, 71], [263, 113], [296, 160]]; // its bend north, 12 m wide
export const CLEAR = 11.3; // on King the walk is kept open from here to the fronts; furniture stays by the curb
/** Market Slip: the way past the patios, and the red Harbour Passage path. */
export const PATIO_WALK = [205, 309, 15.1, 17.1];
const RED = [[TRAIL, 1.6], [TO_WATER_ST, 1], [WATER_ST_WALK, 1.3]].map(([line, half]) => ({ half, line: line.map(([u, v]) => toBlock(...plazaXZ(u, v))) })); // half: metres kept clear to each side
/** Crossings of Water Street, from walk to walk (the City's curb ramps): King's south side, and the red path to King's north side. */
export const WATER_CROSSINGS = [[[183.6, -15.5], [195.6, -15.5]], [[207, 15.6], [192.2, 25.6]]];
const { u0, u1, n: N, bu, bn } = SQUARE;
export const SQUARE_WALKS = [[u1, -N + 1.5], [u1, N - 1.5], [u0, -N + 1.5], [u0, N - 1.5], [u1, bn], [u0, bn], [bu, -N], [bu, N]];
const STAGE = [253, 278, -15, -1];

const toLine = (u, n, a, b) => { const x = b[0] - a[0], z = b[1] - a[1], t = Math.max(0, Math.min(1, ((u - a[0]) * x + (n - a[1]) * z) / (x * x + z * z))); return Math.hypot(u - a[0] - x * t, n - a[1] - z * t); };
const inside = ([a, b, c, d], u, n) => u > a && u < b && n > c && n < d;

/** What moves through this spot: 'drive', 'walk' or nothing. */
export function pathAt(u, n) {
  const s = n < 0 ? -1 : 1, d = Math.abs(n);
  if (u < -145.6) { // King's Square: the streets round it, the walk round its edge, and its paths
    if ((d > N + 2.4 && d < N + 11.4) || (u > -283 && u < u0 - 2.4)) return 'drive';
    if (d > N || u > u1 || u < u0) return 'walk';
    const r = Math.hypot(u - bu, n - bn); if (r < 10.2) return r > 5.5 ? 'walk' : null; // round the bandstand
    return SQUARE_WALKS.some((e) => toLine(u, n, [bu, bn], e) < 2.05) ? 'walk' : null;
  }
  const bend = u > 180 && n > 12; // Water Street swings away here
  if (!bend && (onRoad(u, n) || CROSS.some((c) => c.sides.includes(s) && d > curb(u, s) && Math.abs(u - c.u) < c.half + .1))) return 'drive';
  for (let i = 1; i < WATER_ST.length; i++) if (toLine(u, n, WATER_ST[i - 1], WATER_ST[i]) < 6) return 'drive';
  if (u >= 195) return inside(PATIO_WALK, u, n) || RED.some(({ line, half }) => line.some((p, i) => i && toLine(u, n, line[i - 1], p) < half)) ? 'walk' : null;
  if (CROSSWALKS.some((c) => Math.abs(u - c) < 1.5) && d < CLEAR) return 'walk'; // crossings and the way onto them
  if (!bend && CROSS.some((c) => c.sides.includes(s) && Math.abs(u - c.u) < c.half + 1.2) && d > CLEAR) return 'walk';
  if (d > Math.abs(s < 0 ? south(u) : north(u)) - (s > 0 && u < 0 ? 2.2 : .9)) return null; // the fronts and their columns
  if (u < 143) return (n < 0 && u > -22 && u < -7 ? d > 9.4 && d < CLEAR : d > CLEAR) ? 'walk' : null; // steps wide of the columns at 44 King
  return null;
}

const placed = [];
const rect = (u, n, a, b, m) => [u - a - m, u + a + m, n - b - m, n + b + m];
function free(u, n, a, b) {
  const r = rect(u, n, a, b, .12), i = Math.max(1, Math.ceil((r[1] - r[0]) / .3)), j = Math.max(1, Math.ceil((r[3] - r[2]) / .3));
  for (let x = 0; x <= i; x++) for (let z = 0; z <= j; z++) { const p = r[0] + (r[1] - r[0]) * x / i, q = r[2] + (r[3] - r[2]) * z / j; if (pathAt(p, q) || (p > -145.6 && p < 143 && Math.abs(q) > CLEAR)) return false; }
  return ![...placed.map((p) => rect(p.u, p.n, p.a, p.b, .15)), STAGE].some((q) => q[0] < r[1] && q[1] > r[0] && q[2] < r[3] && q[3] > r[2]);
}
const RINGS = []; for (let x = -7; x <= 7; x += .25) for (let z = -7; z <= 7; z += .25) { const d = Math.hypot(x, z); if (d <= 7) RINGS.push([x, z, d]); } RINGS.sort((p, q) => p[2] - q[2]);
/** The nearest spot to (u, n) for something reaching a along the street and b across it, clear of every path. */
export function spot(kind, u, n, a, b = a) {
  for (const [x, z] of RINGS) if ((n < 0 ? n + z < 0 : n + z > 0) && free(u + x, n + z, a, b)) { placed.push({ kind, u: u + x, n: n + z, a, b, moved: Math.hypot(x, z) }); return [u + x, n + z]; }
  placed.dropped.push([kind, u, n]); return null;
}
placed.dropped = [];
export const placements = () => placed;
export function clearPlacements() { placed.length = 0; placed.dropped = []; }
