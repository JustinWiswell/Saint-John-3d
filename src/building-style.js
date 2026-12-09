// Which piece of the building kit each building gets. Used at build time (with the property
// assessment descriptions) and in the browser as a fallback for older map files (without them).
//
//   b  Uptown brick and stone: flat roof, stone cornice, tall windows
//   w  old-city wooden rowhouse (South End, North End, Waterloo Village, Lower West Side):
//      flat roof, deep bracketed cornice, clapboard
//   h  house: pitched (gable) roof, siding
//   o  old-city cottage: steep gable roof, clapboard with white trim (where the lidar shows a
//      pitched roof in the old city, e.g. Lansdowne and Wellesley Avenues)
//   i  industrial shed or warehouse: corrugated metal walls and roof
//   c  apartment, office, shop or anything else: window grid, flat roof
import { NEIGHBOURHOODS } from './neighbourhoods.js';

const RES = /RESID|\bHOUSE|DWELL|BUNGALOW|GARDEN ?HOME|TOWN ?HOUSE|\bMINI|MOBILE|SPLIT|COTTAGE|DUPLEX|SEMI|STOREY|\bSTY\b|TWO ST|\bRES\b|CHALET|CAMP/i;
const APT = /APT|APART|CONDO|FLATS|UNITS|PLEX\b/i;
const IND = /WAREHOUSE|INDUST|PLANT|FACTORY|\bMILL\b|REFIN|TERMINAL|STORAGE|DEPOT|TANK|WORKS|QUARRY|HANGAR/i;
const SHED = /SHOP|SERVICE STATION|GARAGE|YARD|BARN/i; // industrial unless it's beside a home

/** Kind of property from an assessment description: 'res', 'apt', 'ind' or null. */
export function useOf(descript) {
  if (!descript) return null;
  if (IND.test(descript)) return 'ind';
  if (APT.test(descript)) return 'apt';
  if (RES.test(descript)) return 'res'; // "RESIDENCE, GARAGE & LOT" is a house
  if (SHED.test(descript)) return 'ind';
  return 'other';
}

/**
 * Old-city areas as circles in map metres: [{ x, y, r, core }] (y = north).
 * project(lat, lon) -> [x, y] in metres.
 */
export function coreAreas(project) {
  return NEIGHBOURHOODS.filter((n) => n.core).map((n) => {
    const [x, y] = project(n.lat, n.lon);
    return { x, y, r: n.r * 1000, core: n.core };
  });
}

/** The old-city area a point (metres, y = north) is in, or null (nearest one if several). */
export function coreAt(x, y, areas) {
  let best = null;
  let bestF = 1;
  for (const a of areas) {
    const f = Math.hypot(x - a.x, y - a.y) / a.r;
    if (f < bestF) { bestF = f; best = a.core; }
  }
  return best;
}

/**
 * Style letter for one building. area in m², height in metres, use from useOf (or null when
 * no lot was found), core from coreAt, roof from the lidar ('f' flat, 'g' or 'x' pitched, or
 * undefined when unknown).
 */
export function styleFor({ area, height, use, core, roof }) {
  if ((use === 'ind' && area >= 100) || (area >= 1800 && height <= 16 && use !== 'res' && use !== 'apt') || (area >= 4000 && height <= 22)) return 'i';
  const pitched = roof === 'g' || roof === 'x' || roof === 'p';
  if (pitched && area <= 600 && height <= 16) return core ? 'o' : 'h';
  if (core) return height <= 22 && area <= 2500 ? (core === 'brick' ? 'b' : 'w') : 'c';
  if ((use === 'res' || use == null) && area <= 400 && height <= 13) return roof === 'f' && height >= 7 ? 'w' : 'h'; // flat-roofed wooden houses
  if (area <= 120 && height <= 6) return 'h'; // sheds and garages
  return 'c';
}

/** Area (m²) and middle of a flat decimetre ring [x, y, x, y, …]. */
export function ringStats(flat) {
  let a = 0; let cx = 0; let cy = 0;
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = flat[i * 2] / 10; const y0 = flat[i * 2 + 1] / 10;
    const x1 = flat[j * 2] / 10; const y1 = flat[j * 2 + 1] / 10;
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-6) {
    let sx = 0; let sy = 0;
    for (let i = 0; i < n; i++) { sx += flat[i * 2] / 10; sy += flat[i * 2 + 1] / 10; }
    return { area: 0, x: sx / n, y: sy / n };
  }
  return { area: Math.abs(a / 2), x: cx / (3 * a), y: cy / (3 * a) };
}

/**
 * Houses split from one row (same `g`) with flat roofs take the row's most common style
 * (by floor area), so a terrace reads as one: same wall pattern, a cornice along all of it.
 * Pitched pieces keep their own. Returns how many pieces changed.
 */
export function unifyRows(buildings) {
  const groups = new Map();
  for (const b of buildings) {
    if (b.g == null || !b.k || b.r === 'g' || b.r === 'x' || b.r === 'p') continue;
    if (!'bwch'.includes(b.k)) continue;
    let l = groups.get(b.g);
    if (!l) groups.set(b.g, (l = []));
    l.push(b);
  }
  let changed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const w = {};
    for (const b of list) w[b.k] = (w[b.k] || 0) + ringStats(b.p).area;
    const k = Object.keys(w).sort((a, c) => w[c] - w[a])[0];
    for (const b of list) if (b.k !== k) { b.k = k; changed++; }
  }
  return changed;
}
