// Truck routes for the port's container trucks, on the real OpenStreetMap streets in map.json.
// Pure functions only (no network), so they can be tested in Node.
//
// Roads in map.json are pieces of OSM ways in decimetres; pieces that meet at a junction share
// the very same point (same OSM node), so the street network is rebuilt by joining equal points.
// One-way streets are only driven one way. Trucks prefer the big roads: a quiet residential
// street counts as slower than it is, so a route only uses one when there's no sensible way round.

import { Heap } from './traffic-process.mjs';

// Typical truck speeds (km/h) by road type. Estimates: posted limits vary street by street.
export const TRUCK_KMH = {
  motorway: 90, motorway_link: 50, trunk: 80, trunk_link: 50, primary: 50, primary_link: 40,
  secondary: 50, secondary_link: 40, tertiary: 45, tertiary_link: 40, unclassified: 40,
  residential: 40, living_street: 20, road: 30, service: 20,
};
// How much a truck dislikes a road type (route cost = time × this)
const DISLIKE = { residential: 4, living_street: 10, unclassified: 1.5, service: 2, road: 2 };

const key = (x, y) => `${x},${y}`;

/** Directed street graph from map.json roads. Node = shared point (decimetres). */
export function buildRoadGraph(roads) {
  const pos = new Map(); // key -> [x, y] metres
  const adj = new Map(); // key -> [{ to, len, cost, kmh }]
  const add = (a, b, len, kmh, cost) => {
    if (!adj.has(a)) adj.set(a, []);
    const list = adj.get(a);
    const old = list.find((e) => e.to === b);
    if (old) { if (cost < old.cost) Object.assign(old, { len, kmh, cost }); return; }
    list.push({ to: b, len, kmh, cost });
  };
  for (const r of roads) {
    const f = r.f || 0;
    if (f & 8) continue; // drawn only (footpaths, tracks)
    const kmh = TRUCK_KMH[r.k];
    if (!kmh) continue;
    const oneway = f & 1;
    const mult = DISLIKE[r.k] || 1;
    for (let i = 2; i < r.p.length; i += 2) {
      const a = key(r.p[i - 2], r.p[i - 1]);
      const b = key(r.p[i], r.p[i + 1]);
      if (a === b) continue;
      pos.set(a, [r.p[i - 2] / 10, r.p[i - 1] / 10]);
      pos.set(b, [r.p[i] / 10, r.p[i + 1] / 10]);
      const len = Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]) / 10;
      const cost = (len / (kmh / 3.6)) * mult;
      add(a, b, len, kmh, cost);
      if (!oneway) add(b, a, len, kmh, cost);
    }
  }
  return { pos, adj };
}

/** The same graph with every street turned round (for routes *to* a place). */
export function reverseGraph(g) {
  const adj = new Map();
  for (const [a, list] of g.adj) {
    for (const e of list) {
      if (!adj.has(e.to)) adj.set(e.to, []);
      adj.get(e.to).push({ ...e, to: a });
    }
  }
  return { pos: g.pos, adj };
}

/** Cheapest cost from start to every node: { cost: Map, prev: Map }. */
export function dijkstra(g, start) {
  const cost = new Map([[start, 0]]);
  const prev = new Map();
  const heap = new Heap();
  heap.push([0, start]);
  while (heap.size) {
    const [c, u] = heap.pop();
    if (c > cost.get(u)) continue;
    for (const e of g.adj.get(u) || []) {
      const nc = c + e.cost;
      if (nc < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, nc);
        prev.set(e.to, u);
        heap.push([nc, e.to]);
      }
    }
  }
  return { cost, prev };
}

const pathTo = (prev, start, end) => {
  const out = [end];
  for (let n = end; n !== start; ) { n = prev.get(n); if (n == null) return null; out.push(n); }
  return out.reverse();
};

/** Nearest graph node to (x, y) metres, optionally only among nodes that pass `ok`. */
export function nearestRoadNode(g, x, y, maxM = 500, ok = () => true) {
  let best = null;
  let bd = maxM;
  for (const [k, p] of g.pos) {
    if (!g.adj.has(k) || !ok(k)) continue;
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/**
 * A node list as a drawable route: flat decimetres [x, y, ...] plus the truck speed (km/h)
 * on each stretch (v[i] = speed from point i to point i + 1).
 */
export function routeOf(g, nodes) {
  const p = [];
  const v = [];
  for (let i = 0; i < nodes.length; i++) {
    const [x, y] = g.pos.get(nodes[i]);
    p.push(Math.round(x * 10), Math.round(y * 10));
    if (i) v.push(g.adj.get(nodes[i - 1]).find((e) => e.to === nodes[i]).kmh);
  }
  let len = 0;
  for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10;
  return { p, v, len: Math.round(len) };
}

/**
 * Truck routes between the terminal gate and the edges of the map.
 *   gate   - [x, y] metres: the terminal's truck gate (on the public street side)
 *   exits  - [{ name, x, y, share }]: where the main truck routes leave the map
 *   rect   - map rectangle in metres { minX, minY, maxX, maxY }
 * Returns { gate: [x, y] metres (the street point used), exits: [{ name, share, to, in, out }], problems }.
 */
export function truckRoutes(roads, { gate, exits = [], rect }, { edgeM = 3, exitRadius = 600 } = {}) {
  const g = buildRoadGraph(roads);
  const rg = reverseGraph(g);
  const problems = [];
  const onEdge = (k) => {
    const [x, y] = g.pos.get(k);
    return x - rect.minX < edgeM || rect.maxX - x < edgeM || y - rect.minY < edgeM || rect.maxY - y < edgeM;
  };
  // the gate: the nearest street point that can both be reached and left
  let gateNode = null;
  for (const maxM of [80, 200, 400]) {
    gateNode = nearestRoadNode(g, gate[0], gate[1], maxM, (k) => rg.adj.has(k));
    if (gateNode) break;
  }
  if (!gateNode) return { problems: ['no street near the truck gate'] };
  const from = dijkstra(g, gateNode); // gate -> anywhere
  const to = dijkstra(rg, gateNode); // anywhere -> gate (on the turned-round graph)

  const out = [];
  for (const ex of exits) {
    const near = (k) => onEdge(k) && Math.hypot(g.pos.get(k)[0] - ex.x, g.pos.get(k)[1] - ex.y) < exitRadius;
    let bestOut = null;
    let bestIn = null;
    for (const k of g.pos.keys()) {
      if (!near(k)) continue;
      const co = from.cost.get(k);
      if (co != null && (!bestOut || co < bestOut.c)) bestOut = { k, c: co };
      const ci = to.cost.get(k);
      if (ci != null && (!bestIn || ci < bestIn.c)) bestIn = { k, c: ci };
    }
    if (!bestOut || !bestIn) { problems.push(`no truck route to ${ex.name}`); continue; }
    const outNodes = pathTo(from.prev, gateNode, bestOut.k);
    const inNodes = pathTo(to.prev, gateNode, bestIn.k).reverse();
    out.push({ name: ex.name, share: ex.share ?? 1, to: ex.to, in: routeOf(g, inNodes), out: routeOf(g, outNodes) });
  }

  return { gate: g.pos.get(gateNode), exits: out, problems };
}

/**
 * Loading spots in the container stacks and the drive to and from each, across the open yard
 * (OpenStreetMap has hardly any of the terminal's own lanes). Stacks are laid out as in
 * src/terminal.js: blocks of `rows` boxes with 13 m truck lanes between them, `bays` boxes long.
 * A truck comes in from the gate to the near end of a lane, drives up it to its spot beside the
 * stack, then carries on to the far end and comes back down the outside of the stacks.
 *   gate  - [x, y] metres (north = +y)
 *   areas - stacking areas: { x, y (decimetres), headingDeg, blocks, rows, bays }
 * Returns [{ in: { p, v }, out: { p, v } }] like truckRoutes' slots.
 */
export function yardSlots(gate, areas, { everyBays = 2, kmh = 15 } = {}) {
  const slots = [];
  const dm = (pts) => pts.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
  const route = (pts) => {
    const p = dm(pts);
    let len = 0;
    for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10;
    return { p, v: pts.slice(1).map(() => kmh), len: Math.round(len) };
  };
  for (const A of areas) {
    const ang = (A.headingDeg * Math.PI) / 180;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const cx = A.x / 10;
    const cy = A.y / 10;
    const blocks = A.blocks || 5;
    const rows = A.rows || 6;
    const bays = A.bays || 17;
    const blockW = rows * 2.9 + 13;
    const W = blocks * blockW - 13;
    const L = bays * 13;
    // local (u along the bays, v across) -> map metres
    const at = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
    // which end of the lanes, and which outside edge, is nearer the gate
    const gu = (gate[0] - cx) * ca + (gate[1] - cy) * sa;
    const gv = -(gate[0] - cx) * sa + (gate[1] - cy) * ca;
    const near = gu >= 0 ? 1 : -1;
    const side = gv >= 0 ? 1 : -1;
    const endU = near * (L / 2 + 8);
    const farU = -endU;
    const outsideV = side * (W / 2 + 6.5);
    const lanes = [];
    for (let b = 0; b < blocks - 1; b++) lanes.push(-W / 2 + b * blockW + rows * 2.9 + 6.5);
    for (const v of lanes) {
      for (let y = 1; y < bays; y += everyBays) {
        const u = -L / 2 + 6.5 + y * 13;
        slots.push({
          in: route([gate, at(endU, v), at(u, v)]),
          out: route([at(u, v), at(farU, v), at(farU, outsideV), at(endU, outsideV), gate]),
        });
      }
    }
  }
  return slots;
}
