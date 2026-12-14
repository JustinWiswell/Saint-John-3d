// Turns an Overpass response with railway lines and ferry routes into public/data/traffic.json:
//   rail   - track pieces to draw (clipped to the map)
//   routes - long train routes along real track, found by routing through the track network
//   ferry  - the ferry route from its Saint John end, plus its total length
// Pure functions only, so they can be tested without the network.
// Coordinates are local metres around the map centre, stored as integer decimetres (x = east, y = north).
import { makeProjection, clipPolyline } from './osm-process.mjs';
import { harbourLanes } from './harbour.mjs';
import { parseCallsCsv, callsFromRows } from './port-calls.mjs';
import { findYards } from './yards.mjs';
import { truckRoutes } from './trucks.mjs';
import { levelCrossings, yardRoutes, crossingsAlong } from './truck-yard.mjs';

const q = (v) => Math.round(v * 10);
const flat = (pts) => pts.flatMap(([x, y]) => [q(x), q(y)]);
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const inside = (p, r) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minY && p[1] <= r.maxY;

const EDGE = 60; // metres: a route end this close to the map edge is where the track leaves the map
export function nearEdge(p, r) {
  return p[0] - r.minX < EDGE || r.maxX - p[0] < EDGE || p[1] - r.minY < EDGE || r.maxY - p[1] < EDGE;
}

export function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len;
}

// A train can only go "straight through" a switch: it can't turn back sharply onto another leg.
const MAX_TURN = (55 * Math.PI) / 180;
// Sidings, yards and spurs cost more, so routes prefer the main line.
const SERVICE_COST = 3;

/** Build the track graph from railway ways that carry node ids ("out geom" includes them). */
export function buildRailGraph(ways, project, r) {
  const pos = new Map(); // node id -> [x, y]
  const adj = new Map(); // node id -> [{ to, len, cost }]
  const exits = new Set(); // nodes inside the map whose track carries on outside it
  const link = (a, b, len, cost) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.get(a).some((e) => e.to === b)) adj.get(a).push({ to: b, len, cost });
  };
  for (const w of ways) {
    const ids = w.nodes || [];
    const geom = w.geometry || [];
    if (ids.length !== geom.length || ids.length < 2) continue;
    const service = Boolean(w.tags?.service);
    for (let i = 0; i < ids.length; i++) {
      if (!geom[i]) continue;
      pos.set(ids[i], project(geom[i].lat, geom[i].lon));
    }
    for (let i = 1; i < ids.length; i++) {
      const a = pos.get(ids[i - 1]);
      const b = pos.get(ids[i]);
      if (!a || !b) continue;
      const ain = inside(a, r);
      const bin = inside(b, r);
      if (ain !== bin) exits.add(ain ? ids[i - 1] : ids[i]);
      if (!ain || !bin) continue;
      const len = dist(a, b);
      if (len < 0.01) continue;
      const cost = len * (service ? SERVICE_COST : 1);
      link(ids[i - 1], ids[i], len, cost);
      link(ids[i], ids[i - 1], len, cost);
    }
  }
  return { pos, adj, exits };
}

export function turn(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1];
  const vx = c[0] - b[0], vy = c[1] - b[1];
  const d = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  return Math.acos(Math.max(-1, Math.min(1, d)));
}

export class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, rr = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (rr < a.length && a[rr][0] < a[m][0]) m = rr;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Cheapest routes from one node to everywhere, moving like a train: states are directed track
 * segments, and a move from one segment to the next may not turn by more than MAX_TURN.
 * Returns the state that reaches furthest (by real track length) and a way to rebuild its path.
 */
export function farthestFrom(graph, start) {
  const { pos, adj } = graph;
  const best = new Map(); // "u>v" -> { cost, len, prev }
  const heap = new Heap();
  for (const e of adj.get(start) || []) {
    const k = `${start}>${e.to}`;
    best.set(k, { cost: e.cost, len: e.len, prev: null, u: start, v: e.to });
    heap.push([e.cost, k]);
  }
  let far = null;
  while (heap.size) {
    const [cost, k] = heap.pop();
    const s = best.get(k);
    if (cost > s.cost) continue;
    if (!far || s.len > far.len) far = s;
    const a = pos.get(s.u);
    const b = pos.get(s.v);
    for (const e of adj.get(s.v) || []) {
      if (e.to === s.u) continue;
      if (turn(a, b, pos.get(e.to)) > MAX_TURN) continue;
      const nk = `${s.v}>${e.to}`;
      const nc = s.cost + e.cost;
      const old = best.get(nk);
      if (!old || nc < old.cost) {
        best.set(nk, { cost: nc, len: s.len + e.len, prev: k, u: s.v, v: e.to });
        heap.push([nc, nk]);
      }
    }
  }
  if (!far) return null;
  const nodes = [far.v];
  for (let s = far; s; s = s.prev ? best.get(s.prev) : null) nodes.push(s.u);
  nodes.reverse();
  return { end: far.v, len: far.len, nodes };
}

/**
 * Cheapest train-like route from a node to wherever the track leaves the map
 * (used for the container train: terminal -> main line -> off the map).
 */
export function routeToExit(graph, start) {
  const { pos, adj, exits } = graph;
  const best = new Map();
  const heap = new Heap();
  for (const e of adj.get(start) || []) {
    const k = `${start}>${e.to}`;
    best.set(k, { cost: e.cost, len: e.len, prev: null, u: start, v: e.to });
    heap.push([e.cost, k]);
  }
  while (heap.size) {
    const [cost, k] = heap.pop();
    const s = best.get(k);
    if (cost > s.cost) continue;
    if (exits.has(s.v)) {
      const nodes = [s.v];
      for (let t = s; t; t = t.prev ? best.get(t.prev) : null) nodes.push(t.u);
      nodes.reverse();
      return { len: s.len, nodes, pts: nodes.map((id) => pos.get(id)) };
    }
    const a = pos.get(s.u);
    const b = pos.get(s.v);
    for (const e of adj.get(s.v) || []) {
      if (e.to === s.u) continue;
      if (turn(a, b, pos.get(e.to)) > MAX_TURN) continue;
      const nk = `${s.v}>${e.to}`;
      const nc = s.cost + e.cost;
      const old = best.get(nk);
      if (!old || nc < old.cost) {
        best.set(nk, { cost: nc, len: s.len + e.len, prev: k, u: s.v, v: e.to });
        heap.push([nc, nk]);
      }
    }
  }
  return null;
}

/** The graph node nearest to (x, y), within maxM metres. */
export function nearestNode(graph, x, y, maxM = 800) {
  let best = null;
  let bd = maxM;
  for (const id of graph.adj.keys()) {
    const p = graph.pos.get(id);
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}

/** Centre of an OSM element (from "out center", a node, or its geometry). */
function elementCentre(el) {
  if (el.center) return [el.center.lat, el.center.lon];
  if (el.lat != null) return [el.lat, el.lon];
  const g = (el.geometry || []).filter(Boolean);
  if (!g.length) return null;
  return [g.reduce((t, p) => t + p.lat, 0) / g.length, g.reduce((t, p) => t + p.lon, 0) / g.length];
}

/** The longest sensible run through the network, found with two "farthest point" sweeps. */
export function longestRoute(graph) {
  let bestRoute = null;
  const seen = new Set();
  // Try each separate piece of network (from its first unseen node), keep the longest route.
  for (const start of graph.adj.keys()) {
    if (seen.has(start)) continue;
    const first = farthestFrom(graph, start);
    if (!first) continue;
    const second = farthestFrom(graph, first.end) || first;
    for (const n of second.nodes) seen.add(n);
    for (const n of first.nodes) seen.add(n);
    // mark the rest of this piece as seen so we don't sweep it again
    const stack = [start];
    while (stack.length) {
      const n = stack.pop();
      for (const e of graph.adj.get(n) || []) if (!seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
    }
    if (!bestRoute || second.len > bestRoute.len) bestRoute = second;
  }
  if (!bestRoute) return null;
  return { len: bestRoute.len, nodes: bestRoute.nodes, pts: bestRoute.nodes.map((id) => graph.pos.get(id)) };
}

/** Join ways (each [{lat,lon}] plus node ids) into chains, flipping ways where needed. */
export function joinWays(ways) {
  const chains = ways
    .filter((w) => (w.geometry || []).length >= 2 && (w.nodes || []).length === w.geometry.length)
    .map((w) => ({ ids: w.nodes.slice(), geom: w.geometry.slice() }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) {
      for (let j = 0; j < chains.length && !merged; j++) {
        if (i === j) continue;
        const a = chains[i];
        let b = chains[j];
        const aEnd = a.ids[a.ids.length - 1];
        if (b.ids[b.ids.length - 1] === aEnd) b = { ids: b.ids.slice().reverse(), geom: b.geom.slice().reverse() };
        else if (b.ids[0] !== aEnd) {
          if (a.ids[0] === b.ids[0] || a.ids[0] === b.ids[b.ids.length - 1]) {
            // join at a's start instead: flip a and try again next round
            chains[i] = { ids: a.ids.slice().reverse(), geom: a.geom.slice().reverse() };
            merged = true;
          }
          continue;
        }
        chains[i] = { ids: a.ids.concat(b.ids.slice(1)), geom: a.geom.concat(b.geom.slice(1)) };
        chains.splice(j, 1);
        merged = true;
      }
    }
  }
  return chains.map((c) => c.geom);
}

export function processTraffic(raw, config, settings = {}, map = null, callsCsv = null) {
  const proj = makeProjection(config.bbox);
  const r = proj.rect;
  const toXY = (geom) => geom.filter(Boolean).map((g) => proj.project(g.lat, g.lon));

  const railWays = [];
  const ferryWays = [];
  for (const el of raw.elements || []) {
    if (el.type !== 'way') continue;
    const t = el.tags || {};
    if (t.railway === 'rail') railWays.push(el);
    else if (t.route === 'ferry') ferryWays.push(el);
  }

  // Track to draw.
  const rail = [];
  for (const w of railWays) {
    for (const piece of clipPolyline(toXY(w.geometry || []), r)) {
      if (piece.pts.length < 2) continue;
      const item = { p: flat(piece.pts) };
      if (w.tags.service) item.s = 1;
      if (w.tags.bridge && w.tags.bridge !== 'no') item.b = 1; // the deck runs between its ends
      rail.push(item);
    }
  }

  // One long route for the train.
  const routes = [];
  let yardProblems = [];
  const graph = buildRailGraph(railWays, proj.project, r);
  const longest = longestRoute(graph);
  if (longest && longest.len > 1500) {
    const route = { name: 'main', len: Math.round(longest.len), p: flat(longest.pts) };
    // Ends that reach the map edge: the train runs on out of view there instead of stopping.
    const last = longest.nodes.length - 1;
    if (graph.exits.has(longest.nodes[0]) || nearEdge(longest.pts[0], r)) route.e0 = 1;
    if (graph.exits.has(longest.nodes[last]) || nearEdge(longest.pts[last], r)) route.e1 = 1;
    routes.push(route);
  }

  // Rail yards, sidings and spurs where cars are stored and shunted.
  let yards = [];
  if (settings.yards) {
    const osmYards = (raw.elements || []).filter((el) => el.type === 'node' && el.tags?.railway === 'yard' && el.tags.name)
      .map((el) => ({ name: el.tags.name, operator: el.tags.operator, lat: el.lat, lon: el.lon }));
    const found = findYards(railWays, graph, proj.project, settings.yards, osmYards);
    yards = found.yards;
    yardProblems = found.problems;
  }

  // Harbour: berths (moved onto the matching named OpenStreetMap feature when there is one),
  // water-only lanes from the harbour mouth, and a container train route from the terminal.
  let harbour = null;
  const hc = settings.harbour;
  if (hc && map) {
    // named places that could be a terminal (not a street, shop or gas station of the same name)
    const named = (raw.elements || []).filter((el) => el.tags?.name && !el.tags.highway && !el.tags.shop && !el.tags.brand && el.tags.amenity !== 'fuel');
    const found = [];
    const berths = hc.berths.map((b) => {
      let ll = [b.lat, b.lon];
      if (b.osmName) {
        const re = new RegExp(b.osmName, 'i');
        const hits = named.filter((el) => re.test(el.tags.name)).map(elementCentre).filter(Boolean);
        if (hits.length) {
          // the match closest to the configured spot (names can repeat, e.g. a street and a terminal)
          hits.sort((p, q2) => Math.hypot(p[0] - b.lat, p[1] - b.lon) - Math.hypot(q2[0] - b.lat, q2[1] - b.lon));
          if (Math.hypot((hits[0][0] - b.lat) * 111, (hits[0][1] - b.lon) * 78) < 2) { ll = hits[0]; found.push(b.id); }
        }
      }
      const [x, y] = proj.project(ll[0], ll[1]);
      // container ships come right in alongside so the cranes can reach them: half the beam plus a little
      const pullToQuay = b.alongside ? (hc.ships?.[b.ships]?.beam || 30) / 2 + 3 : undefined;
      // a quay edge read off the aerial photo ([lat, lon] at each end), in map metres
      const quayLine = b.quayLine ? b.quayLine.map(([la, lo]) => proj.project(la, lo)) : undefined;
      return { id: b.id, name: b.name, ships: b.ships, x, y, pullToQuay, liveOnly: b.liveOnly || undefined, quayAs: b.quayAs, quayAlong: b.quayAlong, quayLine, quayDepth: b.quayDepth };
    });
    const { berths: laid, problems } = harbourLanes(map, {
      entrance: proj.project(...hc.entrance),
      tugBase: hc.tugBase ? proj.project(...hc.tugBase) : null,
      berths,
    });
    harbour = { berths: laid, osmMatched: found, problems, calls: [] };
    // the container terminal's stacking area (read off the aerial photo), in map metres
    if (hc.terminal?.stacks) {
      const st = hc.terminal.stacks;
      const [tx, ty] = proj.project(st.lat, st.lon);
      harbour.terminal = { ...st, name: hc.terminal.name, berth: hc.terminal.berth, x: q(tx), y: q(ty) };
      delete harbour.terminal.lat;
      delete harbour.terminal.lon;
      // more stacking areas around the yard, each with its own spot and heading
      harbour.terminal.more = (hc.terminal.moreStacks || []).map(({ lat, lon, comment, ...a }) => {
        const [mx, my] = proj.project(lat, lon);
        return { ...a, x: q(mx), y: q(my) };
      });
      // building outlines around the yard (decimetres), so no stack is drawn through one
      const R = 700;
      harbour.terminal.buildings = (map?.buildings || []).filter((b) => {
        for (let i = 0; i < b.p.length; i += 2) if (Math.hypot(b.p[i] / 10 - tx, b.p[i + 1] / 10 - ty) < R) return true;
        return false;
      }).map((b) => b.p);
      // the yard's service roads (decimetres + width in metres), so no stack is drawn across one
      harbour.terminal.roads = (map?.roads || []).filter((r) => {
        if (r.k !== 'service') return false;
        for (let i = 0; i < r.p.length; i += 2) if (Math.hypot(r.p[i] / 10 - tx, r.p[i + 1] / 10 - ty) < R) return true;
        return false;
      }).map((r) => ({ w: r.w, p: r.p }));
    }
    // real ship calls from a public schedule (cruise ships), at the berths we drew lanes to
    if (hc.realCalls && callsCsv) {
      const ids = new Set(laid.filter((b) => b.lane).map((b) => b.id));
      const { calls, problems: bad } = callsFromRows(parseCallsCsv(callsCsv), hc.realCalls, ids);
      harbour.calls = calls;
      problems.push(...bad);
    }
    // container train: from the rail nearest the container terminal to where the track leaves the map
    const ct = hc.berths.find((b) => b.containerTrain);
    if (ct) {
      const cb = berths.find((b) => b.id === ct.id);
      const start = cb && nearestNode(graph, cb.x, cb.y, 1200);
      const run = start != null ? routeToExit(graph, start) : null;
      if (run && run.len > 800) routes.push({ name: 'container', berth: ct.id, len: Math.round(run.len), p: flat(run.pts), e1: 1 });
      else problems.push('container train: no track from the terminal to the edge of the map');
    }
  }

  // Level crossings (roads over track on the level): trucks wait there for trains, and stored
  // cars are never left standing across one
  const crossings = map?.roads ? levelCrossings(map.roads, rail) : [];

  // Container trucks: real streets from the terminal gate to where the main roads leave the map,
  // and a way across the yard (clear of track, buildings, water and stacks) to transfer rows
  // at the ends of the stack blocks, where reach stackers load them
  let trucks = null;
  let truckProblems = [];
  const tc = settings.trucks;
  if (tc && map?.roads && harbour?.terminal) {
    const exits = (tc.exits || []).map((e) => { const [x, y] = proj.project(e.lat, e.lon); return { ...e, x, y }; });
    const boundary = [];
    for (let k = 0; k + 1 < (map.boundary || []).length; k += 2) boundary.push([map.boundary[k] / 10, map.boundary[k + 1] / 10]);
    const found = truckRoutes(map.roads, { gate: proj.project(tc.gate.lat, tc.gate.lon), exits, rect: r, boundary });
    truckProblems = found.problems || [];
    if (found.exits?.length) {
      const t = harbour.terminal;
      // the way the street runs into the gate
      const ip = found.exits[0].in.p;
      const n = ip.length;
      const gateDir = n >= 4 ? [ip[n - 2] - ip[n - 4], ip[n - 1] - ip[n - 3]] : null;
      const yard = yardRoutes(found.gate, [t, ...(t.more || [])], { buildings: map.buildings, water: map.water, rail, crossings, gateDir });
      truckProblems.push(...yard.problems);
      const withX = (route) => ({ ...route, x: crossingsAlong(route.p, crossings) });
      if (yard.slots.length) {
        trucks = {
          exits: found.exits.map(({ name, to, share, in: i, out: o }) => ({ name, to, share, in: withX(i), out: withX(o) })),
          slots: yard.slots.map((sl) => ({ ...sl, in: withX(sl.in), out: withX(sl.out) })),
        };
      }
    }
  }

  // The ferry: the longest joined route with one end inside the map, starting from that end.
  let ferry = null;
  for (const geom of joinWays(ferryWays)) {
    let pts = toXY(geom);
    const a = inside(pts[0], r);
    const b = inside(pts[pts.length - 1], r);
    if (!a && !b) continue;
    if (!a) pts = pts.reverse();
    const len = polylineLength(pts);
    const piece = clipPolyline(pts, r)[0];
    if (!piece || piece.pts.length < 2) continue;
    if (!ferry || len > ferry.osmLen) ferry = { osmLen: len, pts: piece.pts };
  }

  return {
    v: 1,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    rect: { minX: q(r.minX), minY: q(r.minY), maxX: q(r.maxX), maxY: q(r.maxY) },
    settings,
    rail,
    routes,
    ferry: ferry ? { p: flat(ferry.pts), osmLen: Math.round(ferry.osmLen) } : null,
    harbour,
    yards,
    yardProblems,
    trucks,
    truckProblems,
    crossings: crossings.map(([x, y]) => [q(x), q(y)]),
  };
}
