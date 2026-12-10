// Drops lidar buildings that stand on land the property tax roll calls vacant (Justin, Dec 9:
// "if the lidar says there's a building but the property tax data says vacant, remove it",
// e.g. the old coast guard site Uptown). The lidar was flown in 2015-18 and the assessment roll
// is this year's, so a vacant lot under a lidar outline almost always means the building has
// since been knocked down.
//
// Edge cases:
// - A building over a lot line is dropped only when most of it (MIN_SHARE of its footprint) is on
//   vacant lots; one mostly on a built lot stays.
// - "Vacant lot w/garage" and the like are not vacant (src/vacant.js), so those buildings stay.
// - A "vacant" lot that holds other assessed property inside it (mobile homes, mini-homes and
//   townhouses mapped as small lots inside a park's or trustee's land, or condo units) is the
//   shared land under them, not an empty lot, so its buildings stay.
// - Sheds and other small outlines on a vacant lot go too: the roll says nothing is there.
import polygonClipping from 'polygon-clipping';
import { isVacant } from '../src/vacant.js';

export const MIN_SHARE = 0.6;
const SMALL_LOT = 1500; // m²: a mobile home, townhouse or condo square, not a neighbouring lot
const CELL = 200; // metres, lookup grid

const toPoly = (flat) => {
  const ring = [];
  for (let i = 0; i < flat.length; i += 2) ring.push([flat[i] / 10, flat[i + 1] / 10]);
  ring.push(ring[0]);
  return [ring];
};
const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
const area = (multi) => multi.reduce((s, poly) => s + poly.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(ringArea(r)), 0), 0);
function bounds(flat) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i] / 10; const y = flat[i + 1] / 10;
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  }
  return b;
}
const overlaps = (a, b) => !(a[0] > b[2] || a[2] < b[0] || a[1] > b[3] || a[3] < b[1]);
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

function grid(items) {
  const g = new Map();
  for (const it of items) {
    for (let gx = Math.floor(it.box[0] / CELL); gx <= Math.floor(it.box[2] / CELL); gx++) {
      for (let gy = Math.floor(it.box[1] / CELL); gy <= Math.floor(it.box[3] / CELL); gy++) {
        const k = `${gx},${gy}`;
        if (!g.has(k)) g.set(k, []);
        g.get(k).push(it);
      }
    }
  }
  return g;
}
function near(g, box) {
  const out = new Set();
  for (let gx = Math.floor(box[0] / CELL); gx <= Math.floor(box[2] / CELL); gx++) {
    for (let gy = Math.floor(box[1] / CELL); gy <= Math.floor(box[3] / CELL); gy++) {
      for (const it of g.get(`${gx},${gy}`) || []) if (overlaps(it.box, box)) out.add(it);
    }
  }
  return out;
}

/**
 * buildings: map.json items ({ p }); parcels: parcels.json "parcels" ({ p, d });
 * units: parcels.json "units" ({ c }) or []. Returns { buildings (kept), dropped (removed),
 * list (the removed ones for map.json "demolished") }.
 */
export function dropOnVacantLots(buildings, parcels, units = []) {
  const lots = parcels.map((p) => ({ p: p.p, a: p.a, d: p.d, box: bounds(p.p), vacant: isVacant(p.d) }));
  // Assessed things mapped inside a "vacant" lot (small lots, condo units) make it shared land
  const marks = [
    ...lots.filter((l) => !l.vacant && Math.abs(ringArea(toPoly(l.p)[0])) < SMALL_LOT).map((l) => [(l.box[0] + l.box[2]) / 2, (l.box[1] + l.box[3]) / 2]),
    ...units.filter((u) => u.c).map((u) => [u.c[0] / 10, u.c[1] / 10]),
  ];
  const vacantGrid = grid(lots.filter((l) => l.vacant));
  for (const [x, y] of marks) {
    for (const l of near(vacantGrid, [x, y, x, y])) if (l.vacant && inside(x, y, l.p)) l.vacant = false;
  }
  const lotGrid = grid(lots);
  const kept = []; const dropped = []; const info = [];
  for (const b of buildings) {
    const box = bounds(b.p);
    const cand = [...near(lotGrid, box)];
    if (!cand.some((l) => l.vacant)) { kept.push(b); continue; }
    const poly = toPoly(b.p);
    const total = area([poly]);
    let onVacant = 0; let lot = null; let most = 0;
    if (total > 0) {
      for (const l of cand) {
        if (!l.vacant) continue;
        let a = 0;
        try { a = area(polygonClipping.intersection([poly], [toPoly(l.p)])); } catch { /* bad ring: skip */ }
        onVacant += a;
        if (a > most) { most = a; lot = l; }
      }
    }
    if (total > 0 && onVacant / total >= MIN_SHARE) { dropped.push(b); info.push({ area: total, lot }); }
    else kept.push(b);
  }
  return { buildings: kept, dropped, list: demolishedList(dropped, info) };
}

/**
 * The removed buildings as map.json "demolished": biggest first, so they can be checked one by
 * one in the app (Justin, Dec 9). p: outline, z: height the lidar measured, m: footprint m²,
 * a / d: address and description of the vacant lot it stood on.
 */
function demolishedList(dropped, info) {
  return dropped
    .map((b, i) => ({ p: b.p, z: b.z, m: Math.round(info[i].area), a: info[i].lot?.a || '', d: info[i].lot?.d || '' }))
    .sort((x, y) => y.m - x.m);
}
