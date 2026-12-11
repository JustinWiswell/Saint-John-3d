// Shipping lanes that stay on water. The map's own water areas (sea from the OSM coastline,
// rivers, the harbour) are drawn onto a grid; lanes from the harbour mouth to each berth are
// then found with A* on that grid, preferring to keep clear of the shore (like a ship keeping
// to the middle of the channel), and finally smoothed.
// Pure functions only, so they can be tested without the network.
// Units: metres, x = east, y = north (the map file stores decimetres).

const CELL = 25; // metres per grid cell

const fromFlat = (flat) => {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i] / 10, flat[i + 1] / 10]);
  return pts;
};

/** Grid of water (1) and land (0) cells covering the map. */
export function waterGrid(map, cell = CELL) {
  const r = { minX: map.rect.minX / 10, minY: map.rect.minY / 10, maxX: map.rect.maxX / 10, maxY: map.rect.maxY / 10 };
  const w = Math.ceil((r.maxX - r.minX) / cell);
  const h = Math.ceil((r.maxY - r.minY) / cell);
  const g = new Uint8Array(w * h);
  // even-odd scanline fill of a polygon with holes, setting cells to `value`
  const fill = (rings, value) => {
    const edges = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (a[1] !== b[1]) edges.push([a, b]);
      }
    }
    let minRow = h;
    let maxRow = -1;
    for (const ring of rings) for (const p of ring) {
      const row = Math.floor((p[1] - r.minY) / cell);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
    }
    minRow = Math.max(0, minRow);
    maxRow = Math.min(h - 1, maxRow);
    for (let row = minRow; row <= maxRow; row++) {
      const y = r.minY + (row + 0.5) * cell;
      const xs = [];
      for (const [a, b] of edges) {
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - r.minX) / cell - 0.5));
        const c1 = Math.min(w - 1, Math.floor((xs[k + 1] - r.minX) / cell - 0.5));
        for (let c = c0; c <= c1; c++) g[row * w + c] = value;
      }
    }
  };
  for (const a of map.water || []) fill([fromFlat(a.p), ...(a.h || []).map(fromFlat)], 1);
  for (const a of map.land || []) fill([fromFlat(a.p), ...(a.h || []).map(fromFlat)], 0);
  // distance to the nearest land, in cells (8-neighbour steps); the map edge counts as open water
  const dist = new Uint16Array(w * h).fill(65535);
  const queue = new Int32Array(w * h);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < w * h; i++) if (!g[i]) { dist[i] = 0; queue[qt++] = i; }
  while (qh < qt) {
    const i = queue[qh++];
    const cx = i % w;
    const cy = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; queue[qt++] = j; }
    }
  }
  return { g, dist, w, h, cell, r };
}

const cellOf = (G, x, y) => [Math.floor((x - G.r.minX) / G.cell), Math.floor((y - G.r.minY) / G.cell)];
const centre = (G, c, row) => [G.r.minX + (c + 0.5) * G.cell, G.r.minY + (row + 0.5) * G.cell];

/** The nearest water cell at least `clear` cells from land, within maxM metres of (x, y). */
export function nearestWater(G, x, y, clear = 2, maxM = 800) {
  const [c0, r0] = cellOf(G, x, y);
  const R = Math.ceil(maxM / G.cell);
  let best = null;
  let bestD = Infinity;
  for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
    const c = c0 + dc;
    const row = r0 + dr;
    if (c < 0 || row < 0 || c >= G.w || row >= G.h) continue;
    const i = row * G.w + c;
    if (G.dist[i] < clear) continue;
    const d = dc * dc + dr * dr;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** A* over water cells from cell index a to b. Cells near the shore cost more. */
export function waterPath(G, a, b, clear = 2) {
  const { w, h, dist } = G;
  const n = w * h;
  const cost = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  const prev = new Int32Array(n).fill(-1);
  const heap = [];
  const push = (f, i) => {
    heap.push([f, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  const bx = b % w;
  const by = (b / w) | 0;
  const hfun = (i) => Math.hypot((i % w) - bx, ((i / w) | 0) - by);
  cost[a] = 0;
  push(hfun(a), a);
  while (heap.length) {
    const [, i] = pop();
    if (done[i]) continue; // a stale heap entry: this cell was already settled more cheaply
    done[i] = 1;
    if (i === b) break;
    const cx = i % w;
    const cy = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (dist[j] < clear && j !== b) continue;
      // keep off the shore: steps within ~6 cells (150 m) of land cost more
      const step = (dx && dy ? Math.SQRT2 : 1) * (1 + 3 / Math.min(dist[j], 6));
      const nc = cost[i] + step;
      if (nc < cost[j]) {
        cost[j] = nc;
        prev[j] = i;
        push(nc + hfun(j), j);
      }
    }
  }
  if (prev[b] < 0 && a !== b) return null;
  const cells = [];
  for (let i = b; i >= 0; i = prev[i]) { cells.push(i); if (i === a) break; }
  cells.reverse();
  return cells.map((i) => centre(G, i % w, (i / w) | 0));
}

/** Douglas-Peucker simplification. */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1;
    let wd = 0;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((bx - ax) * (ay - pts[k][1]) - (ax - pts[k][0]) * (by - ay)) / L;
      if (d > wd) { wd = d; worst = k; }
    }
    if (wd > tol) { keep[worst] = 1; stack.push([i, worst], [worst, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

/** Chaikin corner cutting: rounds the turns so ships swing through them. */
export function smooth(pts, rounds = 3) {
  let p = pts;
  for (let r = 0; r < rounds; r++) {
    if (p.length < 3) return p;
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/**
 * Direction along the shore at a water cell (radians, x = east, y = north): ships lie alongside
 * the quay, at right angles to the way the distance-from-land grows.
 */
export function shoreHeading(G, i) {
  const c = i % G.w;
  const r = (i / G.w) | 0;
  const d = (cc, rr) => G.dist[Math.min(G.h - 1, Math.max(0, rr)) * G.w + Math.min(G.w - 1, Math.max(0, cc))];
  let gx = 0;
  let gy = 0;
  for (let k = 1; k <= 3; k++) {
    gx += d(c + k, r) - d(c - k, r);
    gy += d(c, r + k) - d(c, r - k);
  }
  return Math.atan2(gx, -gy); // the gradient (gx, gy) turned a quarter turn
}

/**
 * The straight quay edge nearest a point in the water: rays are cast towards land (a quarter
 * turn anticlockwise from heading h) from points spread along the quay, and a line is fitted
 * through where they hit land. Returns { heading, n (unit, towards land), edge (the point on
 * the edge level with p), depth (metres of land behind the edge before water again) } or null.
 */
export function quayEdge(F, p, h) {
  const isWater = (x, y) => {
    const c = Math.floor((x - F.r.minX) / F.cell);
    const r = Math.floor((y - F.r.minY) / F.cell);
    return c < 0 || r < 0 || c >= F.w || r >= F.h || F.g[r * F.w + c] === 1;
  };
  const along = [Math.cos(h), Math.sin(h)];
  const n0 = [Math.cos(h + Math.PI / 2), Math.sin(h + Math.PI / 2)];
  const hits = [];
  for (let o = -90; o <= 90; o += 10) {
    const sx = p[0] + along[0] * o;
    const sy = p[1] + along[1] * o;
    if (!isWater(sx, sy)) continue;
    for (let d = 0; d < 300; d += 1) {
      if (!isWater(sx + n0[0] * d, sy + n0[1] * d)) { hits.push([sx + n0[0] * d, sy + n0[1] * d]); break; }
    }
  }
  if (hits.length < 5) return null;
  // keep the hits on the main face (drop rays that ran into a slip or round a corner)
  const dists = hits.map((q) => (q[0] - p[0]) * n0[0] + (q[1] - p[1]) * n0[1]).sort((a, b) => a - b);
  const med = dists[dists.length >> 1];
  const face = hits.filter((q) => Math.abs((q[0] - p[0]) * n0[0] + (q[1] - p[1]) * n0[1] - med) < 20);
  // line through the hits (principal direction)
  const mx = face.reduce((s, q) => s + q[0], 0) / face.length;
  const my = face.reduce((s, q) => s + q[1], 0) / face.length;
  let sxx = 0; let sxy = 0; let syy = 0;
  for (const q of face) { const dx = q[0] - mx; const dy = q[1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  let heading = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  if (Math.cos(heading - h) < 0) heading += Math.PI; // keep the way the old heading ran
  const n = [Math.cos(heading + Math.PI / 2), Math.sin(heading + Math.PI / 2)];
  // the edge point level with p, and how deep the land is behind it
  const t = (p[0] - mx) * Math.cos(heading) + (p[1] - my) * Math.sin(heading);
  const edge = [mx + Math.cos(heading) * t, my + Math.sin(heading) * t];
  let depth = 0;
  while (depth < 200 && !isWater(edge[0] + n[0] * (depth + 2), edge[1] + n[1] * (depth + 2))) depth += 1;
  return { heading, n, edge, depth: depth + 2 };
}

const q = (v) => Math.round(v * 10);
const flat = (pts) => pts.flatMap(([x, y]) => [q(x), q(y)]);
const len = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

/**
 * Lanes for the harbour: entrance -> each berth, and the tug base -> each berth.
 * cfg: { entrance: [x, y], tugBase: [x, y], berths: [{ id, x, y, ... }] } in local metres.
 * Returns { berths: [{ id, lane, laneLen, tug, tugLen, ... }], problems: [text] }.
 */
export function harbourLanes(map, cfg) {
  const G = waterGrid(map);
  const problems = [];
  const lane = (from, to, label) => {
    if (from == null || to == null) { problems.push(`${label}: no open water nearby`); return null; }
    const cells = waterPath(G, from, to);
    if (!cells) { problems.push(`${label}: no water route`); return null; }
    return smooth(simplify(cells, G.cell * 0.6), 3);
  };
  const entrance = nearestWater(G, cfg.entrance[0], cfg.entrance[1], 4, 1500);
  const tugBase = cfg.tugBase ? nearestWater(G, cfg.tugBase[0], cfg.tugBase[1], 2, 800) : null;
  const done = new Map();
  const fits = new Map(); // quay edge fitted at each berth, for berths that share its quay line
  let fine = null;
  // berths that lie along another berth's quay line (quayAs) go after the others
  const order = [...cfg.berths].sort((p, r) => (p.quayAs && !p.quayLine ? 1 : 0) - (r.quayAs && !r.quayLine ? 1 : 0));
  for (const b of order) {
    if (b.quayLine && b.pullToQuay) {
      // A quay edge given as a straight line (read off the aerial photo, from quayLine[0] to
      // quayLine[1]), where the mapped shore is out of date. The ship lies alongside it with its
      // middle quayAlong metres from the first end; land is a quarter turn anticlockwise from the
      // heading, so the line must run with the water on its right.
      const [p0, p1] = b.quayLine;
      const h = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      const n = [Math.cos(h + Math.PI / 2), Math.sin(h + Math.PI / 2)];
      const e = [p0[0] + Math.cos(h) * (b.quayAlong || 0), p0[1] + Math.sin(h) * (b.quayAlong || 0)];
      const spot = [e[0] - n[0] * b.pullToQuay, e[1] - n[1] * b.pullToQuay];
      const at = nearestWater(G, spot[0], spot[1], 2, 800);
      const ln = lane(entrance, at, b.id);
      if (!ln || ln.length < 2) continue;
      ln.push(spot);
      done.set(b.id, finish(b, ln, h, { depth: b.quayDepth || 34 }, at));
      fits.set(b.id, { heading: h, n, edge: e, depth: b.quayDepth || 34 });
      continue;
    }
    const ref = b.quayAs ? fits.get(b.quayAs) : null;
    if (b.quayAs && !ref) problems.push(`${b.id}: no quay line at ${b.quayAs} to line up with`);
    if (ref && b.pullToQuay) {
      // Same straight quay as berth quayAs, quayAlong metres further along it (positive = the way
      // its heading runs): where the photo shows the cranes, even where the mapped shore bends
      const h = ref.heading;
      const e = [ref.edge[0] + Math.cos(h) * (b.quayAlong || 0), ref.edge[1] + Math.sin(h) * (b.quayAlong || 0)];
      const spot = [e[0] - ref.n[0] * b.pullToQuay, e[1] - ref.n[1] * b.pullToQuay];
      const at = nearestWater(G, spot[0], spot[1], 2, 800);
      const ln = lane(entrance, at, b.id);
      if (!ln || ln.length < 2) continue;
      ln.push(spot);
      done.set(b.id, finish(b, ln, h, { depth: ref.depth }, at));
      continue;
    }
    // ships lie about 40-60 m off the quay line, in water at least 2 cells from land
    const at = nearestWater(G, b.x, b.y, 2, 800);
    const ln = lane(entrance, at, b.id);
    if (!ln || ln.length < 2) continue;
    let bh = shoreHeading(G, at);
    let quay = null;
    if (b.pullToQuay) {
      // The lane ends a cell or two out in open water. Find the real quay edge on a fine 4 m
      // grid (the lane grid's 25 m cells are too coarse), line the ship up with it, and bring it
      // in alongside with b.pullToQuay metres from its middle to the edge.
      fine = fine || waterGrid(map, 4);
      const fit = quayEdge(fine, ln[ln.length - 1], bh);
      if (fit) {
        bh = fit.heading;
        ln.push([fit.edge[0] - fit.n[0] * b.pullToQuay, fit.edge[1] - fit.n[1] * b.pullToQuay]);
        quay = { depth: Math.round(fit.depth) };
        fits.set(b.id, { ...fit, depth: quay.depth });
      } else problems.push(`${b.id}: no quay edge found near the berth`);
    }
    done.set(b.id, finish(b, ln, bh, quay, at));
  }
  function finish(b, ln, bh, quay, at) {
    const out = { ...b, lane: flat(ln), laneLen: Math.round(len(ln)), bh: +bh.toFixed(3) };
    if (quay) out.quayDepth = quay.depth;
    for (const k of ['pullToQuay', 'x', 'y', 'quayAs', 'quayAlong', 'quayLine']) delete out[k];
    if (tugBase != null) {
      const t = lane(tugBase, at, `tugs to ${b.id}`);
      if (t && t.length >= 2) { out.tug = flat(t); out.tugLen = Math.round(len(t)); }
    }
    return out;
  }
  // in the order the config lists them
  const berths = cfg.berths.map((b) => done.get(b.id)).filter(Boolean);
  return { berths, problems };
}
