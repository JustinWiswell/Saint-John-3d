// How container trucks get around the DP World yard without driving through anything.
// Pure functions only (no network), so they can be tested in Node. Map metres, x = east, y = north.
//
// DP World Saint John works its yard with reach stackers (it bought over a dozen more in 2022,
// with internal transfer vehicles; no RTGs or straddle carriers). Here a road truck parks in a
// transfer row along the end of a stack block, and a reach stacker working from the aisle between
// the block end and the row lifts the box off the truck and puts another on. Trucks drive in a
// lane beside the row, so a parked truck never blocks one going past. Across the open yard trucks
// follow a path found on a 3 m grid that keeps clear of buildings, stacks, water, the transfer
// rows and railway track (crossing track only at real level crossings from OpenStreetMap).

import { Heap } from './traffic-process.mjs';

const TRUCK = 21; // tractor + 40 ft chassis, metres
const ROW_GAP = 34; // between parked trucks, front to front
const AISLE = 14; // reach stacker aisle between the block end and the transfer row
const ROW_TO_LANE = 5; // transfer row centre to driving lane centre
const SIDE = 1.8; // trucks are drawn this far right of their path (right-hand traffic)

/** A drawable route { p (dm), v (km/h per stretch), len } from points in metres. */
export function routeFrom(pts, kmh = 15) {
  const p = [];
  for (const [x, y] of pts) p.push(Math.round(x * 10), Math.round(y * 10));
  let len = 0;
  for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10;
  return { p, v: pts.slice(1).map(() => kmh), len: Math.round(len) };
}

// ---------- level crossings ----------

const segX = (a, b, c, d) => {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (!den) return null;
  const u = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const v = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { x: a[0] + u * r[0], y: a[1] + u * r[1], u } : null;
};
const ptsOf = (flatDm) => { const o = []; for (let i = 0; i < flatDm.length; i += 2) o.push([flatDm[i] / 10, flatDm[i + 1] / 10]); return o; };

/**
 * Where drivable roads cross railway track on the level (not on a road or rail bridge, not in a
 * tunnel): [[x, y], ...] metres, merged within 6 m. roads: map.json roads; rail: traffic.json rail.
 */
export function levelCrossings(roads, rail) {
  const lines = rail.filter((r) => !r.b).map((r) => ptsOf(r.p));
  // cell index of rail segments
  const C = 50;
  const grid = new Map();
  for (const l of lines) {
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]];
      for (let gx = Math.floor(Math.min(a[0], b[0]) / C); gx <= Math.floor(Math.max(a[0], b[0]) / C); gx++) {
        for (let gy = Math.floor(Math.min(a[1], b[1]) / C); gy <= Math.floor(Math.max(a[1], b[1]) / C); gy++) {
          const k = `${gx},${gy}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push([a, b]);
        }
      }
    }
  }
  const out = [];
  for (const r of roads) {
    const f = r.f || 0;
    if (f & (2 | 4 | 8)) continue; // bridge, tunnel, not drivable
    const pts = ptsOf(r.p);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const seen = new Set();
      for (let gx = Math.floor(Math.min(a[0], b[0]) / C); gx <= Math.floor(Math.max(a[0], b[0]) / C); gx++) {
        for (let gy = Math.floor(Math.min(a[1], b[1]) / C); gy <= Math.floor(Math.max(a[1], b[1]) / C); gy++) {
          for (const sg of grid.get(`${gx},${gy}`) || []) {
            if (seen.has(sg)) continue;
            seen.add(sg);
            const h = segX(a, b, sg[0], sg[1]);
            if (h && !out.some(([x, y]) => Math.hypot(x - h.x, y - h.y) < 6)) out.push([h.x, h.y]);
          }
        }
      }
    }
  }
  return out;
}

/** Metres along a route (flat dm) at which it passes within `r` m of each crossing point. */
export function crossingsAlong(flatDm, crossings, r = 6) {
  const pts = ptsOf(flatDm);
  const out = [];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L = Math.hypot(dx, dy);
    for (const [x, y] of crossings) {
      const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (L * L || 1)));
      if (Math.hypot(a[0] + u * dx - x, a[1] + u * dy - y) < r) {
        const at = s + u * L;
        if (!out.some((o) => Math.abs(o.s - at) < 15)) out.push({ s: Math.round(at * 10) / 10, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
      }
    }
    s += L;
  }
  return out;
}

// ---------- the yard grid ----------

/** Grid of blocked cells over a box: polygons and lines are drawn into it as obstacles. */
export function makeGrid(minX, minY, maxX, maxY, cell = 3) {
  const nx = Math.ceil((maxX - minX) / cell);
  const ny = Math.ceil((maxY - minY) / cell);
  const blocked = new Uint8Array(nx * ny);
  const extra = new Uint8Array(nx * ny); // extra cost to cross a cell (level crossings)
  const g = {
    minX, minY, cell, nx, ny, blocked, extra,
    idx: (i, j) => j * nx + i,
    cellOf: (x, y) => [Math.floor((x - minX) / cell), Math.floor((y - minY) / cell)],
    centre: (i, j) => [minX + (i + 0.5) * cell, minY + (j + 0.5) * cell],
    free(x, y) {
      const [i, j] = g.cellOf(x, y);
      return i >= 0 && j >= 0 && i < nx && j < ny && !blocked[j * nx + i];
    },
    /** Fill a polygon ([[x, y], ...]) grown by pad metres. */
    polygon(ring, pad = 0, v = 1) {
      if (ring.length < 3) return;
      let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
      for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const [ia, ja] = g.cellOf(x0 - pad, y0 - pad);
      const [ib, jb] = g.cellOf(x1 + pad, y1 + pad);
      if (ib < 0 || jb < 0 || ia >= nx || ja >= ny) return;
      for (let j = Math.max(0, ja); j <= Math.min(ny - 1, jb); j++) {
        const cy = minY + (j + 0.5) * cell;
        const xs = [];
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
          const [px, py] = ring[a]; const [qx, qy] = ring[b];
          if ((py > cy) !== (qy > cy)) xs.push(px + ((cy - py) / (qy - py)) * (qx - px));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const [i0] = g.cellOf(xs[k], cy);
          const [i1] = g.cellOf(xs[k + 1], cy);
          for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) blocked[j * nx + i] = v;
        }
      }
      if (pad > 0) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) g.line(ring[b], ring[a], pad, v);
    },
    /** Mark cells within r metres of a segment. */
    line(a, b, r, v = 1, keep = null) {
      const [ia, ja] = g.cellOf(Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r);
      const [ib, jb] = g.cellOf(Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r);
      const dx = b[0] - a[0]; const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy || 1e-9;
      for (let j = Math.max(0, ja); j <= Math.min(ny - 1, jb); j++) {
        for (let i = Math.max(0, ia); i <= Math.min(nx - 1, ib); i++) {
          const [cx, cy] = g.centre(i, j);
          const u = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / l2));
          if (Math.hypot(a[0] + u * dx - cx, a[1] + u * dy - cy) > r + cell * 0.5) continue;
          if (keep && keep(cx, cy)) extra[j * nx + i] = 250; // open, but only used when there's no other way
          else blocked[j * nx + i] = v;
        }
      }
    },
  };
  return g;
}

/** Shortest free path between two points on the grid (8 neighbours), smoothed by line of sight. */
export function gridPath(g, from, to) {
  const [si, sj] = g.cellOf(...from);
  const [ti, tj] = g.cellOf(...to);
  const { nx, ny, blocked } = g;
  const ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && !blocked[j * nx + i];
  if (!ok(si, sj) || !ok(ti, tj)) return null;
  const start = sj * nx + si;
  const goal = tj * nx + ti;
  const cost = new Float64Array(nx * ny).fill(Infinity);
  const prev = new Int32Array(nx * ny).fill(-1);
  const h = (k) => Math.hypot((k % nx) - ti, Math.floor(k / nx) - tj);
  const heap = new Heap();
  cost[start] = 0;
  heap.push([h(start), start]);
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.size) {
    const [f, k] = heap.pop();
    if (k === goal) break;
    if (f - h(k) > cost[k] + 1e-6) continue;
    const i = k % nx; const j = Math.floor(k / nx);
    for (const [di, dj, c] of D) {
      const a = i + di; const b = j + dj;
      if (!ok(a, b)) continue;
      if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue; // no cutting corners
      const nk = b * nx + a;
      const nc = cost[k] + c * (1 + g.extra[nk]);
      if (nc < cost[nk]) { cost[nk] = nc; prev[nk] = k; heap.push([nc + h(nk), nk]); }
    }
  }
  if (prev[goal] < 0 && goal !== start) return null;
  const cells = [goal];
  for (let k = goal; k !== start; ) { k = prev[k]; cells.push(k); }
  cells.reverse();
  const pts = cells.map((k) => g.centre(k % nx, Math.floor(k / nx)));
  pts[0] = from.slice();
  pts[pts.length - 1] = to.slice();
  return smooth(g, pts);
}

/**
 * The yard's own roads: cheapest ways from one root point (just inside the gate) to every free
 * cell, as a tree. Every route in or out of the yard follows this tree, so a truck coming in
 * and one going out on the same stretch use the same line, one each side (they drive on the
 * right), instead of two separate lines that might put them nose to nose.
 */
export function gridTree(g, root) {
  const { nx, ny, blocked } = g;
  const [si, sj] = g.cellOf(...root);
  const ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && !blocked[j * nx + i];
  const cost = new Float64Array(nx * ny).fill(Infinity);
  const prev = new Int32Array(nx * ny).fill(-1);
  if (!ok(si, sj)) return null;
  const start = sj * nx + si;
  cost[start] = 0;
  const heap = new Heap();
  heap.push([0, start]);
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.size) {
    const [c, k] = heap.pop();
    if (c > cost[k]) continue;
    const i = k % nx; const j = Math.floor(k / nx);
    for (const [di, dj, d] of D) {
      const a = i + di; const b = j + dj;
      if (!ok(a, b)) continue;
      if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue;
      const nk = b * nx + a;
      const nc = c + d * (1 + g.extra[nk]);
      if (nc < cost[nk]) { cost[nk] = nc; prev[nk] = k; heap.push([nc, nk]); }
    }
  }
  const segs = new Map(); // smoothed stretches between branch points, shared by every route
  const used = new Map(); // cell -> set of next cells taken from it by the routes asked for so far
  return {
    root, start, cost, prev,
    reaches(p) { const [i, j] = g.cellOf(...p); return ok(i, j) && cost[j * nx + i] < Infinity; },
    /** Cells from the root to point p (or null). */
    cells(p) {
      const [i, j] = g.cellOf(...p);
      if (!ok(i, j) || cost[j * nx + i] === Infinity) return null;
      const out = [j * nx + i];
      for (let k = out[0]; k !== start; ) { k = prev[k]; out.push(k); }
      return out.reverse();
    },
    /** Register routes (cell lists) first, so branch points are known; then path() them. */
    use(cells) {
      for (let q = 0; q + 1 < cells.length; q++) {
        if (!used.has(cells[q])) used.set(cells[q], new Set());
        used.get(cells[q]).add(cells[q + 1]);
      }
    },
    /** Smoothed polyline from the root to p along the tree. */
    path(p) {
      const cells = this.cells(p);
      if (!cells) return null;
      // split at branch points (where routes part), smooth each stretch once
      const cuts = [0];
      for (let q = 1; q < cells.length - 1; q++) if ((used.get(cells[q])?.size || 0) > 1) cuts.push(q);
      cuts.push(cells.length - 1);
      const pts = [root.slice()];
      for (let c = 0; c + 1 < cuts.length; c++) {
        const a = cells[cuts[c]]; const b = cells[cuts[c + 1]];
        const key = `${a}>${b}`;
        let seg = segs.get(key);
        if (!seg) {
          const raw = cells.slice(cuts[c], cuts[c + 1] + 1).map((k) => g.centre(k % nx, Math.floor(k / nx)));
          if (c === 0) raw[0] = root.slice();
          seg = smooth(g, raw);
          segs.set(key, seg);
        }
        pts.push(...seg.slice(1));
      }
      pts[pts.length - 1] = p.slice();
      return pts;
    },
  };
}

/**
 * Round the corners of a polyline (arcs of up to `R` metres, smaller where the stretches are
 * short or the arc would leave free ground), so a long truck's trailer doesn't swing wide of
 * its lane at a sharp turn. The ends stay where they are.
 */
export function roundCorners(g, pts, R = 16) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const u1 = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1];
    const u2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
    const turn = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (turn < 0.05 || !l1 || !l2) { out.push(b); continue; }
    let done = false;
    for (let r = R; r >= 4 && !done; r *= 0.7) {
      const cut = Math.min(r * Math.tan(turn / 2), l1 * 0.45, l2 * 0.45);
      const p0 = [b[0] - u1[0] * cut, b[1] - u1[1] * cut];
      const p1 = [b[0] + u2[0] * cut, b[1] + u2[1] * cut];
      // quadratic curve p0 -> b -> p1, a point every ~3 m
      const n = Math.max(2, Math.ceil((2 * cut) / 3));
      const arc = [];
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        arc.push([(1 - t) * (1 - t) * p0[0] + 2 * t * (1 - t) * b[0] + t * t * p1[0], (1 - t) * (1 - t) * p0[1] + 2 * t * (1 - t) * b[1] + t * t * p1[1]]);
      }
      if (arc.every((p, k) => k === 0 || clear(g, arc[k - 1], p, 1.2))) { out.push(...arc); done = true; }
    }
    if (!done) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** True if a truck-wide strip from a to b stays on free cells. */
function clear(g, a, b, half = 1.6) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / (g.cell / 2)));
  const nxv = -(b[1] - a[1]) / (L || 1);
  const nyv = (b[0] - a[0]) / (L || 1);
  for (let k = 0; k <= n; k++) {
    const x = a[0] + ((b[0] - a[0]) * k) / n;
    const y = a[1] + ((b[1] - a[1]) * k) / n;
    for (const o of [-half, 0, half]) if (!g.free(x + nxv * o, y + nyv * o)) return false;
  }
  return true;
}

function smooth(g, pts) {
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clear(g, pts[i], pts[j])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

// ---------- transfer rows and reach stackers ----------

/**
 * Transfer rows at the ends of the stack blocks, with parking spots, and the reach stacker for
 * each. areas: stacking areas as in traffic.json harbour.terminal ({ x, y dm, headingDeg, blocks,
 * rows, bays }). gate: [x, y]. ok(x, y): true where the ground is free of track, buildings, water.
 * Returns { rows: [{ lane: [[x, y], ...] in driving order, spots: [...] }], blocks: rings }.
 */
export function transferRows(gate, areas, ok) {
  const rows = [];
  const blocks = [];
  for (const A of areas) {
    const ang = (A.headingDeg * Math.PI) / 180;
    const ca = Math.cos(ang); const sa = Math.sin(ang);
    const cx = A.x / 10; const cy = A.y / 10;
    const nb = A.blocks || 5; const nr = A.rows || 6; const bays = A.bays || 17;
    const blockW = nr * 2.9 + 13;
    const W = nb * blockW - 13;
    const L = bays * 13;
    const at = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
    for (let b = 0; b < nb; b++) {
      const v0 = -W / 2 + b * blockW; const v1 = v0 + nr * 2.9;
      blocks.push([at(-L / 2, v0), at(L / 2, v0), at(L / 2, v1), at(-L / 2, v1)]);
    }
    // a row at each end of the blocks, if there's room for it
    const gv = -(gate[0] - cx) * sa + (gate[1] - cy) * ca;
    for (const end of [1, -1]) {
      const uEnd = end * (L / 2);
      const uRow = end * (L / 2 + AISLE + 1.5);
      const uLane = end * (L / 2 + AISLE + 1.5 + ROW_TO_LANE);
      // drive along the row starting from the end nearer the gate
      const dir = gv >= 0 ? -1 : 1;
      const vStart = -dir * (W / 2 + 25);
      const vEnd = dir * (W / 2 + 25);
      // the truck's path runs SIDE metres left of where it is drawn: shift the lines by that
      // (left of the driving direction +dir along v is -dir along u)
      const sh = (u) => u - dir * SIDE;
      const spots = [];
      const nSpots = Math.max(0, Math.floor((W - 6) / ROW_GAP) + 1);
      const first = -((nSpots - 1) * ROW_GAP) / 2;
      for (let k = 0; k < nSpots; k++) {
        const vc = first + k * ROW_GAP; // truck centre along the row
        // everything this spot needs must be on free ground: the parked truck, the reach
        // stacker's patch of aisle and the lane past it
        const need = [];
        for (let t = -12; t <= 12; t += 3) { need.push(at(uRow, vc + t)); need.push(at(uLane, vc + t)); }
        for (let u = uEnd + end * 1; Math.abs(u) <= Math.abs(uRow); u += end * 3) need.push(at(u, vc));
        if (!need.every(([x, y]) => ok(x, y))) continue;
        const front = vc + dir * (TRUCK / 2);
        spots.push({
          vc, front,
          // reach stacker: home in the aisle just off the block end, working towards the truck
          rs: { home: at(uEnd + end * 5, vc), truck: at(uRow - end * 6.6, vc) },
          inPts: [at(sh(uLane), front - dir * 36), at(sh(uRow), front - dir * 16), at(sh(uRow), front)],
          outPts: [at(sh(uRow), front), at(sh(uRow), front + dir * 3), at(sh(uLane), front + dir * 15)],
        });
      }
      if (!spots.length) continue;
      // the lane runs on past the first and last spots; where something is in the way it ends
      // sooner (but always leaves room for the trucks to pull in and out)
      const vFirst = spots[0].front - dir * 40;
      const vLast = spots[spots.length - 1].front + dir * 18;
      const laneAt = (v) => at(sh(uLane), v);
      const laneEnds = (from, to) => {
        const out = [];
        for (let v = from; dir * (to - v) >= 0; v += dir * 3) out.push(laneAt(v));
        return out;
      };
      rows.push({ end, dir, starts: laneEnds(vStart, vFirst), ends: laneEnds(vLast, vEnd).reverse(), spots, area: A, zone: [at(uEnd, -W / 2 - 3), at(uEnd, W / 2 + 3), at(uRow + end * 3, W / 2 + 3), at(uRow + end * 3, -W / 2 - 3)] });
    }
  }
  return { rows, blocks };
}

/**
 * Everything trucks need in the yard: for each parking spot, the path in from the gate and the
 * path back out to it, where the truck stands, and its reach stacker.
 *   gate      [x, y] where the street route ends (the gate)
 *   areas     stacking areas (traffic.json harbour.terminal and its .more)
 *   map       { buildings: [{ p }], water: [{ p }] } from map.json (flat dm polygons)
 *   rail      [{ p }] track lines (flat dm); crossings: [[x, y]] level crossings
 */
export function yardRoutes(gate, areas, { buildings = [], water = [], rail = [], crossings = [], gateDir = null }, { cell = 3, margin = 250 } = {}) {
  const problems = [];
  // the box the trucks move in
  let x0 = gate[0]; let x1 = gate[0]; let y0 = gate[1]; let y1 = gate[1];
  for (const A of areas) { x0 = Math.min(x0, A.x / 10); x1 = Math.max(x1, A.x / 10); y0 = Math.min(y0, A.y / 10); y1 = Math.max(y1, A.y / 10); }
  const g = makeGrid(x0 - margin, y0 - margin, x1 + margin, y1 + margin, cell);
  const inBox = (pts) => pts.some(([x, y]) => x > g.minX - 50 && y > g.minY - 50 && x < g.minX + g.nx * cell + 50 && y < g.minY + g.ny * cell + 50);
  for (const w of water) { const r = ptsOf(w.p); if (inBox(r)) g.polygon(r, 2); }
  for (const b of buildings) { const r = ptsOf(b.p); if (inBox(r)) g.polygon(r, 2.5); }
  const nearCrossing = (x, y) => crossings.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 9);
  for (const r of rail) {
    const l = ptsOf(r.p);
    if (!inBox(l)) continue;
    for (let i = 1; i < l.length; i++) g.line(l[i - 1], l[i], 3.5, 1, nearCrossing);
  }
  const ground = (x, y) => g.free(x, y);
  const { rows, blocks } = transferRows(gate, areas, ground);
  for (const b of blocks) g.polygon(b, 3);
  // the transfer rows and reach stacker aisles are off limits except through their own lane
  for (const row of rows) g.polygon(row.zone, 1);
  // Trucks carry on straight through the gate for a little way (in on the right, out on the
  // left) before heading off across the yard, so ones coming and going don't cut across each other
  let inner = gate;
  if (gateDir) {
    const l = Math.hypot(gateDir[0], gateDir[1]) || 1;
    for (const d of [25, 18, 12]) {
      const p = [gate[0] + (gateDir[0] / l) * d, gate[1] + (gateDir[1] / l) * d];
      if (g.free(...p) && clear(g, gate, p)) { inner = p; break; }
    }
  }
  if (!g.free(...inner)) problems.push('gate point is on blocked ground');
  const slots = [];
  const tree = gridTree(g, inner);
  if (!tree) return { slots, problems: [...problems, 'the gate is boxed in'], grid: g, rows };
  // the furthest-out lane ends the yard roads reach (with clear lane from there to the spots)
  const clearFrom = (list, i) => list.slice(i).every((p) => g.free(...p));
  const pick = (list) => { for (let i = 0; i < list.length; i++) if (clearFrom(list, i) && tree.reaches(list[i])) return list[i]; return null; };
  for (const row of rows) {
    row.lane = [pick(row.starts), pick(row.ends)];
    if (!row.lane[0] || !row.lane[1]) { problems.push(`no clear way to the transfer row at ${row.area.x / 10 | 0},${row.area.y / 10 | 0} (${row.end > 0 ? 'near' : 'far'} end)`); continue; }
    tree.use(tree.cells(row.lane[0]));
    tree.use(tree.cells(row.lane[1]));
  }
  for (const row of rows) {
    if (!row.lane[0] || !row.lane[1]) continue;
    const lead = inner !== gate ? [gate] : [];
    const wayIn = roundCorners(g, [...lead, ...tree.path(row.lane[0])]);
    const wayOut = roundCorners(g, [...lead, ...tree.path(row.lane[1])]).reverse();
    for (const sp of row.spots) {
      slots.push({
        in: routeFrom([...wayIn, ...sp.inPts]),
        out: routeFrom([...sp.outPts, ...wayOut]),
        rs: { home: sp.rs.home.map((v) => Math.round(v * 10) / 10), truck: sp.rs.truck.map((v) => Math.round(v * 10) / 10) },
      });
    }
  }
  return { slots, problems, grid: g, rows };
}
