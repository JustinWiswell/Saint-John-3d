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

/** Point in a decimetre flat ring (x, y metres). */
function insideFlat(x, y, flat) {
  let c = false;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2] / 10; const yi = flat[i * 2 + 1] / 10;
    const xj = flat[j * 2] / 10; const yj = flat[j * 2 + 1] / 10;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Houses along a row, without cutting it up: the outline stays one building (one roof, one
 * cornice), but gets an extra corner wherever a lot line meets its wall, and `hs` gives each
 * wall edge the number (0, 1, 2…) of the house (lot) it belongs to, so each house can be painted
 * its own colour. Same limits as splitRows. Returns { marked, houses }.
 */
export function markHouses(buildings, parcels, { maxArea = 4000, maxHeight = 22 } = {}) {
  const grid = lotGrid(parcels || []);
  let marked = 0; let houses = 0;
  for (const b of buildings) {
    if (b.h?.length || (b.z || 0) > maxHeight || b.p.length < 6) continue;
    let ring = [];
    for (let i = 0; i < b.p.length; i += 2) ring.push([b.p[i] / 10, b.p[i + 1] / 10]);
    const f = ring[0]; const l = ring[ring.length - 1];
    if (ring.length > 3 && f[0] === l[0] && f[1] === l[1]) ring.pop();
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const [x, y] of ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const area = Math.abs(ringArea([...ring, ring[0]]));
    if (area > maxArea) continue;
    const lots = new Set();
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
        for (const lt of grid.get(`${gx},${gy}`) || []) {
          if (lt.maxX < minX || lt.minX > maxX || lt.maxY < minY || lt.minY > maxY) continue;
          lots.add(lt);
        }
      }
    }
    if (lots.size < 2) continue;
    const segs = [];
    for (const lt of lots) {
      const n = lt.p.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        segs.push([lt.p[i * 2] / 10, lt.p[i * 2 + 1] / 10, lt.p[j * 2] / 10, lt.p[j * 2 + 1] / 10]);
      }
    }
    // corners where lot lines cross the walls
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]; const q = ring[(i + 1) % ring.length];
      out.push(p);
      const dx = q[0] - p[0]; const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy);
      const ts = [];
      for (const [ax, ay, bx, by] of segs) {
        const ex = bx - ax; const ey = by - ay;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - p[0]) * ey - (ay - p[1]) * ex) / den;
        const s = ((ax - p[0]) * dy - (ay - p[1]) * dx) / den;
        if (s < 0 || s > 1 || t * len < 1 || (1 - t) * len < 1) continue; // not within 1 m of a corner
        ts.push(t);
      }
      ts.sort((a, c) => a - c);
      let last = 0;
      for (const t of ts) if ((t - last) * len >= 1) { out.push([p[0] + dx * t, p[1] + dy * t]); last = t; }
    }
    // which lot each wall edge is in (tested just inside the wall)
    const sgn = ringArea([...out, out[0]]) > 0 ? 1 : -1;
    const lotList = [...lots];
    const ids = new Map();
    const hs = out.map((p, i) => {
      const q = out[(i + 1) % out.length];
      const dx = q[0] - p[0]; const dy = q[1] - p[1]; const L = Math.hypot(dx, dy) || 1;
      const mx = (p[0] + q[0]) / 2 - (sgn * dy / L) * 0.6; const my = (p[1] + q[1]) / 2 + (sgn * dx / L) * 0.6;
      const lot = lotList.find((lt) => mx >= lt.minX && mx <= lt.maxX && my >= lt.minY && my <= lt.maxY && insideFlat(mx, my, lt.p));
      if (!lot) return -1;
      if (!ids.has(lot)) ids.set(lot, ids.size);
      return ids.get(lot);
    });
    if (ids.size < 2) continue;
    // edges outside every lot take the house before them
    for (let k = 0; k < 2; k++) for (let i = 0; i < hs.length; i++) if (hs[i] < 0) hs[i] = hs[(i + hs.length - 1) % hs.length];
    for (let i = 0; i < hs.length; i++) if (hs[i] < 0) hs[i] = 0;
    b.p = out.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
    b.hs = hs;
    marked++; houses += ids.size;
  }
  return { marked, houses };
}
