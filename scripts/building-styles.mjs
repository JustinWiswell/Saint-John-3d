// Picks a building-kit style for every building (see src/building-style.js): from the property
// lot it stands on (assessment description), its size and height, and whether it is in one of
// the old-city areas. Adds `k` (one letter) to each building item.
import { useOf, coreAreas, coreAt, styleFor, ringStats } from '../src/building-style.js';

const CELL = 200; // metres, lot lookup grid

function lotIndex(parcels) {
  const grid = new Map();
  for (const p of parcels) {
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < p.p.length; i += 2) {
      const x = p.p[i] / 10; const y = p.p[i + 1] / 10;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const lot = { p: p.p, d: p.d, minX, maxX, minY, maxY };
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
        const k = `${gx},${gy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(lot);
      }
    }
  }
  return grid;
}

function inside(x, y, flat) {
  let c = false;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2] / 10; const yi = flat[i * 2 + 1] / 10;
    const xj = flat[j * 2] / 10; const yj = flat[j * 2 + 1] / 10;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Assessment description of the lot containing (x, y) metres, or null. */
function lotAt(grid, x, y) {
  const list = grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
  if (!list) return null;
  for (const l of list) {
    if (x < l.minX || x > l.maxX || y < l.minY || y > l.maxY) continue;
    if (inside(x, y, l.p)) return l;
  }
  return null;
}

/**
 * buildings: map.json items ({ p, z, … }); parcels: parcels.json "parcels" (or []);
 * project(lat, lon) -> [x, y] metres. Returns counts per style.
 */
export function classifyBuildings(buildings, parcels, project) {
  const grid = lotIndex(parcels || []);
  const areas = coreAreas(project);
  const counts = {};
  const principal = new Map();
  for (const b of buildings) {
    const { area, x, y } = ringStats(b.p);
    const lot = lotAt(grid, x, y);
    const k = styleFor({ area, height: b.z || 8, use: lot ? useOf(lot.d) : null, core: coreAt(x, y, areas), roof: b.r });
    b.k = k;
    // Fallback for new surveys and assessments. Avoid turning every shed,
    // parking lot or rectory on an institutional parcel into a landmark.
    delete b.institution;
    const d = lot?.d || '';
    if (area < 65 || /PARKING|ENTRANCE TO|REMNANT|SCHOOL YARD/i.test(d)) continue;
    const school = /\bSCHO(?:OL)?\b/i.test(d);
    if (!school && !/\b(CHURCH|CATHEDRAL)\b/i.test(d)) continue;
    const prior = principal.get(lot);
    if (!prior || area > prior.area) principal.set(lot, { b, area, school });
  }
  for (const { b, school } of principal.values()) {
    b.institution = school ? (b.z >= 10 ? 'campus' : 'primary')
      : (b.r === 'g' || b.r === 'p' ? 'chapel' : 'hall');
  }
  for (const b of buildings) counts[b.k] = (counts[b.k] || 0) + 1;
  return counts;
}
