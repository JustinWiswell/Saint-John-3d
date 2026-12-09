// Splits lidar building outlines that cover several property lots into one piece per lot.
// The provincial lidar traces a row of attached houses (or a block of shops) as one outline;
// the lot lines say where each house is. Each piece keeps the row's height for now (the roof
// measurement sets its own height later) and remembers its row in `g`.
import polygonClipping from 'polygon-clipping';

const CELL = 200;
const MIN_PIECE = 15; // m²: smaller bits are slivers where lot lines and outlines disagree
const MIN_WIDTH = 3; // m: narrower pieces are strips where a lot line runs just beside a wall

const toPoly = (flat) => {
  const ring = [];
  for (let i = 0; i < flat.length; i += 2) ring.push([flat[i] / 10, flat[i + 1] / 10]);
  ring.push(ring[0]);
  return [ring];
};
const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
const polyArea = (poly) => poly.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * Math.abs(ringArea(r)), 0);
const centre = (poly) => { const r = poly[0]; let x = 0; let y = 0; for (let i = 0; i < r.length - 1; i++) { x += r[i][0]; y += r[i][1]; } return [x / (r.length - 1), y / (r.length - 1)]; };
const perimeter = (poly) => poly[0].reduce((s, p, i, r) => (i ? s + Math.hypot(p[0] - r[i - 1][0], p[1] - r[i - 1][1]) : 0), 0);
/** Narrowest width of the outline (rotating a ruler to each edge direction). */
export function minWidth(poly) {
  const r = poly[0];
  let best = Infinity;
  for (let i = 0; i < r.length - 1; i++) {
    const dx = r[i + 1][0] - r[i][0]; const dy = r[i + 1][1] - r[i][1];
    const l = Math.hypot(dx, dy);
    if (l < 0.3) continue;
    let lo = Infinity; let hi = -Infinity;
    for (const [x, y] of r) { const c = (-(x - r[i][0]) * dy + (y - r[i][1]) * dx) / l; lo = Math.min(lo, c); hi = Math.max(hi, c); }
    best = Math.min(best, hi - lo);
  }
  return best;
}
const sliver = (poly) => polyArea(poly) < MIN_PIECE || minWidth(poly) < MIN_WIDTH;
const toFlat = (ring) => ring.slice(0, -1).flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);

function lotGrid(parcels) {
  const grid = new Map();
  for (const p of parcels) {
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < p.p.length; i += 2) {
      const x = p.p[i] / 10; const y = p.p[i + 1] / 10;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const lot = { p: p.p, d: p.d, minX, maxX, minY, maxY, poly: null };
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

/**
 * Pieces of one outline (decimetre flat ring), one per lot it covers, or null to leave it whole.
 * lots: candidate lots ({ p, poly }).
 */
export function splitOutline(flat, lots) {
  const bpoly = toPoly(flat);
  const pieces = [];
  for (const lot of lots) {
    if (!lot.poly) lot.poly = toPoly(lot.p);
    let inter;
    try { inter = polygonClipping.intersection(bpoly, lot.poly); } catch { return null; }
    for (const poly of inter) if (polyArea(poly) >= MIN_PIECE) pieces.push(poly);
  }
  if (pieces.length < 2) return null;
  // whatever the lots didn't cover (lot lines and lidar outlines rarely agree exactly)
  let rest;
  try { rest = polygonClipping.difference(bpoly, ...pieces); } catch { return null; }
  for (const bit of rest) if (polyArea(bit) >= 0.5) pieces.push(bit);
  // slivers (small, or narrow strips that would stand up like a lone wall) join the piece they
  // share the most boundary with
  for (;;) {
    const i = pieces.findIndex(sliver);
    if (i < 0 || pieces.length < 2) break;
    const bit = pieces[i];
    let best = -1; let bestShared = 0.05; let bestU = null;
    pieces.forEach((p, j) => {
      if (j === i) return;
      let u;
      try { u = polygonClipping.union(p, bit); } catch { return; }
      if (u.length !== 1) return;
      const shared = (perimeter(p) + perimeter(bit) - perimeter(u[0])) / 2;
      if (shared > bestShared) { bestShared = shared; best = j; bestU = u[0]; }
    });
    if (best < 0) { pieces.splice(i, 1); continue; } // touches nothing: drop it
    pieces[best] = bestU;
    pieces.splice(i, 1);
  }
  if (pieces.length < 2) return null;
  // pieces with holes (a courtyard) keep only the outer ring's area; rare for houses
  return pieces.filter((p) => p[0].length >= 4).map((p) => toFlat(p[0]));
}

/**
 * Replace outlines that span several lots with one outline per lot. Skips big or tall
 * buildings (malls, towers, factories: one building on several lots), and ones with courtyards.
 * Returns { buildings, split, pieces }.
 */
export function splitRows(buildings, parcels, { maxArea = 4000, maxHeight = 22, skip = () => false } = {}) {
  const grid = lotGrid(parcels || []);
  const out = [];
  let split = 0; let pieceCount = 0;
  buildings.forEach((b, gi) => {
    if (b.h?.length || (b.z || 0) > maxHeight || b.p.length < 6 || skip(b)) { out.push(b); return; }
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      const x = b.p[i] / 10; const y = b.p[i + 1] / 10;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if ((maxX - minX) * (maxY - minY) > maxArea * 3) { out.push(b); return; }
    const seen = new Set();
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
        for (const l of grid.get(`${gx},${gy}`) || []) {
          if (l.maxX < minX || l.minX > maxX || l.maxY < minY || l.minY > maxY) continue;
          seen.add(l);
        }
      }
    }
    if (seen.size < 2) { out.push(b); return; }
    const area = Math.abs(ringArea(toPoly(b.p)[0]));
    if (area > maxArea) { out.push(b); return; }
    const pieces = splitOutline(b.p, [...seen]);
    if (!pieces) { out.push(b); return; }
    split++;
    for (const p of pieces) {
      const { p: _p, ...rest } = b;
      out.push({ ...rest, p, g: gi });
      pieceCount++;
    }
  });
  return { buildings: out, split, pieces: pieceCount };
}
