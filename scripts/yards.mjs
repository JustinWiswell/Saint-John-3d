// Rail yards, sidings and spurs from OpenStreetMap, for the "stored cars and shunting" part of
// the traffic layer. Finds every storage track (a run of yard/siding/spur track between two
// switches or a switch and a buffer stop), groups them into named yards, and works out how a
// yard switcher gets from the yard's connection to the main line ("throat") to each track,
// along the real track.
// Pure functions only, so they can be tested without the network.
import { Heap, turn } from './traffic-process.mjs';

const q = (v) => Math.round(v * 10);
const flat = (pts) => pts.flatMap(([x, y]) => [q(x), q(y)]);
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const MAX_TURN = (55 * Math.PI) / 180;
const STORAGE = new Set(['yard', 'siding', 'spur']);

/** Service (yard/siding/spur) segments as an adjacency map, from ways that carry node ids. */
function serviceAdjacency(ways, graph) {
  const sAdj = new Map();
  const add = (a, b) => {
    if (!sAdj.has(a)) sAdj.set(a, new Set());
    sAdj.get(a).add(b);
  };
  for (const w of ways) {
    if (!STORAGE.has(w.tags?.service)) continue;
    const ids = w.nodes || [];
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1];
      const b = ids[i];
      // only segments that made it into the (clipped) track graph
      if (!graph.adj.get(a)?.some((e) => e.to === b)) continue;
      add(a, b);
      add(b, a);
    }
  }
  return sAdj;
}

/**
 * Storage tracks: runs of service track broken at switches (a node with more than two
 * neighbours in the whole track network), at buffer stops, and where service track meets
 * the main line. Returns [{ nodes, len }].
 */
export function storageTracks(ways, graph, minLen = 80) {
  const sAdj = serviceAdjacency(ways, graph);
  const deg = (n) => graph.adj.get(n)?.length || 0;
  const isBreak = (n) => deg(n) !== 2 || (sAdj.get(n)?.size || 0) !== 2;
  const seen = new Set();
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const out = [];
  for (const [start, nbrs] of sAdj) {
    if (!isBreak(start)) continue;
    for (const first of nbrs) {
      if (seen.has(key(start, first))) continue;
      const nodes = [start, first];
      seen.add(key(start, first));
      let prev = start;
      let cur = first;
      while (!isBreak(cur)) {
        const next = [...sAdj.get(cur)].find((n) => n !== prev);
        if (next == null || seen.has(key(cur, next))) break;
        seen.add(key(cur, next));
        nodes.push(next);
        prev = cur;
        cur = next;
      }
      let len = 0;
      for (let i = 1; i < nodes.length; i++) len += dist(graph.pos.get(nodes[i - 1]), graph.pos.get(nodes[i]));
      if (len >= minLen) out.push({ nodes, len });
    }
  }
  return { tracks: out, sAdj };
}

/** Groups of service track that touch each other (union-find over service segments). */
function clusters(sAdj) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); }
    return x;
  };
  for (const n of sAdj.keys()) parent.set(n, n);
  for (const [a, nbrs] of sAdj) for (const b of nbrs) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  return find;
}

/**
 * Cheapest train-like moves from `start` to every directed track segment, within maxCost
 * metres. Returns the "u>v" -> { cost, prev, u, v } map (see farthestFrom in traffic-process).
 */
function sweep(graph, start, maxCost = 4000) {
  const { pos, adj } = graph;
  const best = new Map();
  const heap = new Heap();
  for (const e of adj.get(start) || []) {
    const k = `${start}>${e.to}`;
    best.set(k, { cost: e.len, prev: null, u: start, v: e.to });
    heap.push([e.len, k]);
  }
  while (heap.size) {
    const [cost, k] = heap.pop();
    const s = best.get(k);
    if (cost > s.cost || cost > maxCost) continue;
    const a = pos.get(s.u);
    const b = pos.get(s.v);
    for (const e of adj.get(s.v) || []) {
      if (e.to === s.u) continue;
      if (turn(a, b, pos.get(e.to)) > MAX_TURN) continue;
      const nk = `${s.v}>${e.to}`;
      const nc = s.cost + e.len;
      const old = best.get(nk);
      if (!old || nc < old.cost) {
        best.set(nk, { cost: nc, prev: k, u: s.v, v: e.to });
        heap.push([nc, nk]);
      }
    }
  }
  return best;
}

/** Plain shortest paths (reversing allowed) from several start nodes: node -> { cost, prev }. */
function plainSweep(graph, starts, maxCost = 4000) {
  const best = new Map();
  const heap = new Heap();
  for (const s of starts) { best.set(s, { cost: 0, prev: null }); heap.push([0, s]); }
  while (heap.size) {
    const [cost, n] = heap.pop();
    if (cost > best.get(n).cost || cost > maxCost) continue;
    for (const e of graph.adj.get(n) || []) {
      const nc = cost + e.len;
      const old = best.get(e.to);
      if (!old || nc < old.cost) { best.set(e.to, { cost: nc, prev: n }); heap.push([nc, e.to]); }
    }
  }
  return best;
}

function pathTo(best, k) {
  const nodes = [];
  let s = best.get(k);
  if (!s) return null;
  nodes.push(s.v);
  for (; s; s = s.prev ? best.get(s.prev) : null) nodes.push(s.u);
  return nodes.reverse();
}

/**
 * Yards from the storage tracks.
 * cfg.anchors: [{ name, lat, lon, kind, fill, radiusKm, operator }] - named places; a group of
 *   service track is given to the nearest anchor within its radius. OSM railway=yard nodes are
 *   used as extra anchors (names only).
 * Unclaimed groups become "Rail spur" yards with cfg.otherKind / cfg.otherFill.
 * Output per yard: { name, operator, kind, fill, x, y (centre, dm), tracks: [{ p, a, cap }] }
 *   p = the track from its entry end (switch) to its far end; a = the switcher's way in from the
 *   throat, along real track, ending where p begins; cap = cars that fit.
 */
export function findYards(ways, graph, project, cfg = {}, osmYards = []) {
  const pitch = cfg.carPitch || 19;
  const { tracks, sAdj } = storageTracks(ways, graph, cfg.minTrackM || 80);
  if (!tracks.length) return { yards: [], problems: [] };
  const find = clusters(sAdj);
  const anchors = [
    ...(cfg.anchors || []).map((a) => ({ ...a, xy: project(a.lat, a.lon) })),
    ...osmYards.filter((y) => !(cfg.anchors || []).some((a) => a.name && y.name && a.name.toLowerCase().startsWith(y.name.toLowerCase())))
      .map((y) => ({ name: y.name, operator: y.operator, xy: project(y.lat, y.lon), radiusKm: 0.8 })),
  ];

  // each track goes to the nearest anchor (by its middle) within that anchor's radius;
  // the rest are grouped by which piece of service track they're on
  const yards = new Map();
  for (const t of tracks) {
    const mid = graph.pos.get(t.nodes[t.nodes.length >> 1]);
    let best = null;
    let bd = Infinity;
    for (const a of anchors) {
      const d = dist(a.xy, mid);
      if (d < (a.radiusKm || 1) * 1000 && d < bd) { bd = d; best = a; }
    }
    const id = best ? best.name : `other-${find(t.nodes[0])}`;
    if (!yards.has(id)) {
      yards.set(id, best
        ? { name: best.name, operator: best.operator, kind: best.kind || 'freight', fill: best.fill ?? 0.5, note: best.note, list: [] }
        : { name: cfg.otherName || 'Rail spur', kind: cfg.otherKind || 'freight', fill: cfg.otherFill ?? 0.3, list: [] });
    }
    yards.get(id).list.push(t);
  }

  // the switcher's way in to each track, from the yard's throat(s)
  const problems = [];
  const out = [];
  for (const y of yards.values()) {
    const list = y.list;
    const inYard = new Set(list.flatMap((t) => t.nodes));
    // throats: yard nodes with a neighbour on non-service track (the main line or a branch),
    // or failing that, on service track that isn't part of this yard
    let throats = [];
    for (const n of inYard) {
      for (const e of graph.adj.get(n) || []) {
        if (!sAdj.get(n)?.has(e.to)) { throats.push(n); break; }
      }
    }
    if (!throats.length) {
      for (const n of inYard) {
        for (const e of graph.adj.get(n) || []) {
          if (!inYard.has(e.to)) { throats.push(n); break; }
        }
      }
    }
    if (!throats.length) {
      // a yard that only touches other service track: its most connected node
      let best = list[0].nodes[0];
      for (const n of inYard) if ((graph.adj.get(n)?.length || 0) > (graph.adj.get(best)?.length || 0)) best = n;
      throats.push(best);
    }
    const sweeps = throats.slice(0, 12).map((t) => ({ t, best: sweep(graph, t) }));
    let plain = null;
    const ytracks = [];
    let totalLen = 0;
    let cx = 0; let cz = 0;
    for (const t of list) {
      let pick = null;
      for (const flip of [false, true]) {
        const nodes = flip ? t.nodes.slice().reverse() : t.nodes;
        const k = `${nodes[0]}>${nodes[1]}`;
        for (const { best } of sweeps) {
          const s = best.get(k);
          if (s && (!pick || s.cost < pick.cost)) pick = { cost: s.cost, nodes, approach: pathTo(best, k).slice(0, -1) };
        }
      }
      if (!pick) {
        // no smooth way in: the switcher reverses somewhere on the way (a switchback), so allow it
        plain = plain || plainSweep(graph, throats);
        for (const flip of [false, true]) {
          const nodes = flip ? t.nodes.slice().reverse() : t.nodes;
          const s = plain.get(nodes[0]);
          if (!s || (pick && s.cost >= pick.cost)) continue;
          const approach = [];
          for (let n = nodes[0]; n != null; n = plain.get(n).prev) approach.push(n);
          approach.reverse();
          pick = { cost: s.cost, nodes, approach: approach.slice(0, -1) };
        }
      }
      if (!pick) {
        // not connected to the yard's throat at all: the switcher appears at the track end nearest a switch
        const dEnd = (id) => (graph.adj.get(id)?.length || 0);
        const nodes = dEnd(t.nodes[t.nodes.length - 1]) > dEnd(t.nodes[0]) ? t.nodes.slice().reverse() : t.nodes;
        pick = { nodes, approach: [nodes[0]] };
        problems.push(`${y.name}: no smooth way in to a ${Math.round(t.len)} m track`);
      }
      const pts = pick.nodes.map((n) => graph.pos.get(n));
      const a = pick.approach.map((n) => graph.pos.get(n));
      const cap = Math.max(1, Math.min(cfg.maxCarsPerTrack || 70, Math.floor((t.len - 12) / pitch)));
      ytracks.push({ p: flat(pts), a: flat(a.length ? a : [pts[0]]), cap, len: Math.round(t.len) });
      totalLen += t.len;
      for (const p of pts) { cx += p[0]; cz += p[1]; }
    }
    const np = list.reduce((s, t) => s + t.nodes.length, 0);
    out.push({
      name: y.name, operator: y.operator, kind: y.kind, fill: y.fill, note: y.note,
      x: q(cx / np), y: q(cz / np), len: Math.round(totalLen),
      tracks: ytracks.sort((p, r) => r.len - p.len),
    });
  }
  out.sort((p, r) => r.len - p.len);
  // a lone short spur isn't worth a switcher (and a draw call) of its own
  const min = cfg.minYardCars ?? 20;
  return { yards: out.filter((y) => y.tracks.reduce((a, t) => a + t.cap, 0) >= min), problems };
}
