// Fit Saint John Transit's route shapes onto the OpenStreetMap streets in map.json.
//
// The feed's shapes are drawn roughly: a line can cut straight across a park or a block, or
// jog sideways at a junction. Like tracing a route over a street map with a pen, each piece of
// the shape is redrawn along the streets that join its ends: points every few dozen metres are
// put on the nearest street, and the shortest way along the streets from one to the next
// becomes the line. Where that way is a long detour (no street there in OSM, or a point put on
// the wrong street), the shape's own line is kept for that piece. Pure functions, no network.

import { Heap } from './traffic-process.mjs';

const CELL = 50; // m, spatial index
const SNAP = 35; // m: farthest a shape point may be from a street to be put on it
const STEP = 40; // m between the points put on the streets
// how much less a bus likes a road type (driveways and parking aisles only when the shape
// really goes there, e.g. through a mall's bus loop)
const DISLIKE = { service: 2.5, living_street: 2, unclassified: 1.2 };
const SNAP_PENALTY = { service: 8 }; // m: a shape point near a main road and a driveway picks the road

/** Street graph (metres, y north) from map.json roads, with a grid index of its pieces. */
export function streetGraph(roads) {
  const ids = new Map();
  const nx = []; const ny = [];
  const node = (X, Y) => {
    const k = `${X},${Y}`;
    let i = ids.get(k);
    if (i == null) { i = nx.length; ids.set(k, i); nx.push(X / 10); ny.push(Y / 10); }
    return i;
  };
  const ea = []; const eb = []; const elen = []; const emul = []; const epen = [];
  const adj = [];
  const grid = new Map();
  for (const r of roads) {
    if ((r.f || 0) & 8) continue; // footpaths, tracks
    const mul = DISLIKE[r.k] || 1;
    const pen = SNAP_PENALTY[r.k] || 0;
    for (let i = 2; i < r.p.length; i += 2) {
      const a = node(r.p[i - 2], r.p[i - 1]);
      const b = node(r.p[i], r.p[i + 1]);
      if (a === b) continue;
      const e = ea.length;
      ea.push(a); eb.push(b);
      elen.push(Math.hypot(nx[b] - nx[a], ny[b] - ny[a]));
      emul.push(mul); epen.push(pen);
      (adj[a] ||= []).push(e);
      (adj[b] ||= []).push(e);
      const x0 = Math.floor(Math.min(nx[a], nx[b]) / CELL); const x1 = Math.floor(Math.max(nx[a], nx[b]) / CELL);
      const y0 = Math.floor(Math.min(ny[a], ny[b]) / CELL); const y1 = Math.floor(Math.max(ny[a], ny[b]) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const k = `${gx},${gy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      }
    }
  }
  return { nx, ny, ea, eb, elen, emul, epen, adj, grid };
}

/** The nearest street piece to a point: { e, u (0..1 along it), x, y, d } or null. */
export function snapPoint(g, x, y, maxD = SNAP) {
  const cx = Math.floor(x / CELL); const cy = Math.floor(y / CELL);
  let best = null; let bs = Infinity;
  const seen = new Set();
  for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
    for (const e of g.grid.get(`${gx},${gy}`) || []) {
      if (seen.has(e)) continue;
      seen.add(e);
      const ax = g.nx[g.ea[e]]; const ay = g.ny[g.ea[e]];
      const dx = g.nx[g.eb[e]] - ax; const dy = g.ny[g.eb[e]] - ay;
      const L2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + u * dx; const py = ay + u * dy;
      const d = Math.hypot(px - x, py - y);
      if (d > maxD) continue;
      const s = d + g.epen[e];
      if (s < bs) { bs = s; best = { e, u, x: px, y: py, d }; }
    }
  }
  return best;
}

/**
 * Shortest way along the streets between two snapped points: [[x, y], ...] from A to B, or null
 * if there's none within `limit` metres (weighted).
 */
export function streetPath(g, A, B, limit) {
  if (A.e === B.e) return [[A.x, A.y], [B.x, B.y]];
  const cost = new Map(); const prev = new Map();
  const heap = new Heap();
  const start = (n, c) => { if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); prev.set(n, -1); heap.push([c, n]); } };
  start(g.ea[A.e], A.u * g.elen[A.e] * g.emul[A.e]);
  start(g.eb[A.e], (1 - A.u) * g.elen[A.e] * g.emul[A.e]);
  const endA = g.ea[B.e]; const endB = g.eb[B.e];
  const extra = new Map([[endA, B.u * g.elen[B.e] * g.emul[B.e]], [endB, (1 - B.u) * g.elen[B.e] * g.emul[B.e]]]);
  let bestEnd = -1; let bestC = Infinity;
  while (heap.size) {
    const [c, n] = heap.pop();
    if (c > (cost.get(n) ?? Infinity)) continue;
    if (c >= bestC || c > limit) break;
    if (extra.has(n) && c + extra.get(n) < bestC) { bestC = c + extra.get(n); bestEnd = n; }
    for (const e of g.adj[n] || []) {
      const m = g.ea[e] === n ? g.eb[e] : g.ea[e];
      const nc = c + g.elen[e] * g.emul[e];
      if (nc < (cost.get(m) ?? Infinity)) { cost.set(m, nc); prev.set(m, n); heap.push([nc, m]); }
    }
  }
  if (bestEnd < 0) return null;
  const nodes = [];
  for (let n = bestEnd; n !== -1; n = prev.get(n)) nodes.push(n);
  nodes.reverse();
  return [[A.x, A.y], ...nodes.map((n) => [g.nx[n], g.ny[n]]), [B.x, B.y]];
}

const plen = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };

/** Points every `step` metres along a line (its ends included), each with its index into the line. */
function samples(pts, step) {
  const out = [{ x: pts[0][0], y: pts[0][1], i: 0 }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]; const [bx, by] = pts[i];
    const L = Math.hypot(bx - ax, by - ay);
    let s = step - carry;
    while (s < L) { out.push({ x: ax + ((bx - ax) * s) / L, y: ay + ((by - ay) * s) / L, i }); s += step; }
    carry = L - (s - step);
  }
  const [lx, ly] = pts[pts.length - 1];
  out.push({ x: lx, y: ly, i: pts.length });
  return out;
}

/** Take out there-and-back spikes (a point the line goes to and straight back from). */
export function dropSpikes(pts) {
  let out = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.05);
  for (let changed = true; changed;) {
    changed = false;
    const next = [];
    for (const p of out) {
      const n = next.length;
      if (n >= 2 && Math.hypot(p[0] - next[n - 2][0], p[1] - next[n - 2][1]) < 1) { next.pop(); changed = true; continue; }
      next.push(p);
    }
    out = next;
  }
  return out;
}

/**
 * A shape ([[x, y], ...] metres) redrawn along the streets. Returns { pts, snapped (0..1 share
 * of its length now on streets) }.
 */
export function snapShape(g, pts) {
  if (pts.length < 2) return { pts, snapped: 0 };
  const S = samples(pts, STEP);
  const snaps = S.map((s) => snapPoint(g, s.x, s.y));
  const out = [snaps[0] ? [snaps[0].x, snaps[0].y] : [S[0].x, S[0].y]];
  let onStreets = 0; let total = 0;
  // the shape's own line from sample j to sample k
  const own = (j, k) => {
    const o = [[S[j].x, S[j].y]];
    for (let i = S[j].i; i < S[k].i; i++) o.push(pts[i]);
    o.push([S[k].x, S[k].y]);
    return o;
  };
  let j = 0;
  while (j < S.length - 1) {
    // the next sample that is near a street (points that cut a corner well away from any
    // street are skipped over, and the streets between their neighbours used instead)
    let k = j + 1;
    if (snaps[j]) while (k < S.length - 1 && !snaps[k] && k - j < 6) k++;
    const line = own(j, k);
    const ownLen = plen(line);
    total += ownLen;
    const A = snaps[j]; const B = snaps[k];
    let path = null;
    if (A && B) {
      path = streetPath(g, A, B, 3 * ownLen + 150);
      // a long way round means the street isn't really there (or a point went on the wrong one)
      if (path && plen(path) > 1.4 * ownLen + 80) path = null;
    }
    if (path) {
      out.push(...path);
      onStreets += ownLen;
      j = k;
    } else {
      // keep the shape's own line, one sample on
      const k1 = j + 1;
      if (k1 !== k) { total -= ownLen; total += plen(own(j, k1)); }
      const o = own(j, k1);
      out.push(...o.slice(1, -1));
      out.push(snaps[k1] ? [snaps[k1].x, snaps[k1].y] : o[o.length - 1]);
      j = k1;
    }
  }
  return { pts: dropSpikes(out), snapped: total ? onStreets / total : 0 };
}
