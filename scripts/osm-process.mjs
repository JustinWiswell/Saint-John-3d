// Turns a raw Overpass API response ("out geom") into the compact map file the app loads.
// Pure functions only, so they can be tested without the network.
//
// Output coordinates are local metres around the map centre, stored as integer decimetres:
//   x = east, y = north.

export const DRIVABLE = new Set([
  'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link',
  'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified',
  'residential', 'living_street', 'service', 'road',
]);

const DRAWN_ONLY = new Set(['pedestrian', 'track', 'busway']);
// Harbour Passage (Justin, Dec 20: "has the same red paths", meeting the red sidewalks at Market
// Slip): OSM footways/cycleways/paths by that name come in as kind 'trail'
export const HARBOUR_PASSAGE = /harbou?r\s*passage/i;
const TRAIL_WAYS = new Set(['footway', 'cycleway', 'path', 'pedestrian']);

const ROAD_WIDTH = {
  motorway: 14, trunk: 12, primary: 11, secondary: 10, tertiary: 9,
  motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6,
  unclassified: 7, residential: 7, living_street: 6, road: 7, service: 4.5,
  pedestrian: 5, track: 3, busway: 6,
};

// Rough storey-based guesses when OSM has no height. These are guesses, not survey data.
const BUILDING_HEIGHT = {
  house: 7, detached: 7, semidetached_house: 7, terrace: 8, residential: 8, bungalow: 5,
  garage: 3.5, garages: 3.5, shed: 3, hut: 3, roof: 4, carport: 3,
  apartments: 13, commercial: 11, office: 14, retail: 7, supermarket: 7,
  industrial: 9, warehouse: 9, church: 15, cathedral: 22, school: 10, hospital: 20,
  hotel: 20, university: 14, college: 14, civic: 12, public: 12, government: 12,
};
const DEFAULT_HEIGHT = 8;

export function makeProjection(bbox) {
  // the map's 0,0: bbox.origin if given (so growing the area doesn't move everything placed in
  // map metres), else the middle of the area
  const lat0 = bbox.origin ? bbox.origin[0] : (bbox.south + bbox.north) / 2;
  const lon0 = bbox.origin ? bbox.origin[1] : (bbox.west + bbox.east) / 2;
  const rad = (lat0 * Math.PI) / 180;
  // Metres per degree at this latitude (WGS84 series approximation).
  const mLat = 111132.92 - 559.82 * Math.cos(2 * rad) + 1.175 * Math.cos(4 * rad);
  const mLon = 111412.84 * Math.cos(rad) - 93.5 * Math.cos(3 * rad);
  const project = (lat, lon) => [(lon - lon0) * mLon, (lat - lat0) * mLat];
  const [minX, minY] = project(bbox.south, bbox.west);
  const [maxX, maxY] = project(bbox.north, bbox.east);
  return { lat0, lon0, mLat, mLon, project, rect: { minX, minY, maxX, maxY } };
}

export function parseMetres(value) {
  if (value == null) return null;
  const m = String(value).trim().match(/^(-?\d+(?:\.\d+)?)\s*(m|ft|')?/i);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2] && /ft|'/i.test(m[2])) n *= 0.3048;
  return Number.isFinite(n) ? n : null;
}

export function buildingHeight(tags = {}) {
  const h = parseMetres(tags.height);
  if (h && h > 1 && h < 400) return h;
  const levels = parseFloat(tags['building:levels']);
  if (Number.isFinite(levels) && levels > 0 && levels < 100) {
    const roof = parseFloat(tags['roof:levels']) || 0;
    return (levels + roof * 0.5) * 3.2 + 1;
  }
  return BUILDING_HEIGHT[tags.building] ?? DEFAULT_HEIGHT;
}

export function roadWidth(tags = {}) {
  const lanes = parseInt(tags.lanes, 10);
  const base = ROAD_WIDTH[tags.highway] ?? 6;
  if (Number.isFinite(lanes) && lanes > 0 && lanes < 10 && tags.highway !== 'service') {
    return Math.max(base * 0.7, Math.min(lanes * 3.5 + 1, base * 1.6));
  }
  return base;
}

/**
 * OSM often splits one road into several ways (a bridge over a highway is its own short way),
 * and the pieces don't always carry the same tags: a ramp tagged lanes=1 on its bridge but not on
 * the approaches gets a narrower deck for 20 m, a visible jog. Give each run of same-kind ways
 * joined end to end (where no other road meets) one width: the width over most of its length.
 * Roads are changed in place. roads: [{ k, w, p: [x, y, ...] }].
 */
export function evenRoadWidths(roads) {
  const parent = roads.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const ends = new Map();
  roads.forEach((r, i) => {
    const n = r.p.length;
    for (const k of [`${r.p[0]},${r.p[1]}`, `${r.p[n - 2]},${r.p[n - 1]}`]) {
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(i);
    }
  });
  for (const list of ends.values()) {
    if (list.length !== 2) continue; // a junction (or a dead end): the road may change there
    const [a, b] = list;
    if (a !== b && roads[a].k === roads[b].k) parent[find(a)] = find(b);
  }
  const byWidth = new Map(); // group -> Map(width -> length)
  roads.forEach((r, i) => {
    let len = 0;
    for (let j = 2; j < r.p.length; j += 2) len += Math.hypot(r.p[j] - r.p[j - 2], r.p[j + 1] - r.p[j - 1]);
    const g = find(i);
    if (!byWidth.has(g)) byWidth.set(g, new Map());
    const m = byWidth.get(g);
    m.set(r.w, (m.get(r.w) || 0) + len);
  });
  let changed = 0;
  roads.forEach((r, i) => {
    let best = r.w; let most = -1;
    for (const [w, len] of byWidth.get(find(i))) if (len > most || (len === most && w > best)) { best = w; most = len; }
    if (best !== r.w) { r.w = best; changed++; }
  });
  return changed;
}

// ---------- geometry helpers ----------

const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

/** Join open ways (arrays of [lat,lon]) into closed rings by matching endpoints. */
export function assembleRings(ways) {
  const pending = ways.filter((w) => w.length >= 2).map((w) => w.slice());
  const rings = [];
  while (pending.length) {
    let ring = pending.pop();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 10000) {
      const endK = key(ring[ring.length - 1]);
      const idx = pending.findIndex((w) => key(w[0]) === endK || key(w[w.length - 1]) === endK);
      if (idx < 0) break;
      let next = pending.splice(idx, 1)[0];
      if (key(next[0]) !== endK) next = next.reverse();
      ring = ring.concat(next.slice(1));
    }
    if (key(ring[0]) === key(ring[ring.length - 1]) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

/** Join open polylines that share endpoints in the same direction (used for coastline). */
export function joinChains(ways) {
  const chains = ways.filter((w) => w.length >= 2).map((w) => w.slice());
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < chains.length; i++) {
      for (let j = 0; j < chains.length; j++) {
        if (i === j) continue;
        const a = chains[i];
        const b = chains[j];
        if (key(a[a.length - 1]) === key(b[0])) {
          chains[i] = a.concat(b.slice(1));
          chains.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return chains;
}

export function signedArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Sutherland–Hodgman clip of a polygon (array of [x,y]) to an axis-aligned rectangle. */
export function clipPolygon(pts, r) {
  const edges = [
    [(p) => p[0] >= r.minX, (a, b) => lerpX(a, b, r.minX)],
    [(p) => p[0] <= r.maxX, (a, b) => lerpX(a, b, r.maxX)],
    [(p) => p[1] >= r.minY, (a, b) => lerpY(a, b, r.minY)],
    [(p) => p[1] <= r.maxY, (a, b) => lerpY(a, b, r.maxY)],
  ];
  let out = pts;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    if (!input.length) break;
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cut(prev, cur));
        out.push(cur);
      } else if (pi) {
        out.push(cut(prev, cur));
      }
    }
  }
  return out;
}
function lerpX(a, b, x) {
  const t = (x - a[0]) / (b[0] - a[0]);
  return [x, a[1] + (b[1] - a[1]) * t];
}
function lerpY(a, b, y) {
  const t = (y - a[1]) / (b[1] - a[1]);
  return [a[0] + (b[0] - a[0]) * t, y];
}

const insideRect = (p, r) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minY && p[1] <= r.maxY;

/** Intersection of segment a→b with the rectangle border (first hit from a). */
function borderHit(a, b, r) {
  let best = null;
  const tryT = (t) => {
    if (t < 0 || t > 1) return;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const eps = 1e-6;
    if (p[0] < r.minX - eps || p[0] > r.maxX + eps || p[1] < r.minY - eps || p[1] > r.maxY + eps) return;
    if (!best || t < best.t) best = { t, p: [Math.min(r.maxX, Math.max(r.minX, p[0])), Math.min(r.maxY, Math.max(r.minY, p[1]))] };
  };
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx) { tryT((r.minX - a[0]) / dx); tryT((r.maxX - a[0]) / dx); }
  if (dy) { tryT((r.minY - a[1]) / dy); tryT((r.maxY - a[1]) / dy); }
  return best;
}

/** Split a polyline into pieces that lie inside the rectangle, each starting and ending on the border. */
export function clipPolyline(pts, r) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const pin = insideRect(p, r);
    if (i === 0) {
      if (pin) cur = { pts: [p], openStart: true };
      continue;
    }
    const prev = pts[i - 1];
    const prevIn = insideRect(prev, r);
    if (prevIn && pin) {
      cur.pts.push(p);
    } else if (prevIn && !pin) {
      const hit = borderHit(p, prev, r); // closest to the outside point = the exit
      const exit = hit ? hit.p : prev;
      cur.pts.push(exit);
      pieces.push(cur);
      cur = null;
    } else if (!prevIn && pin) {
      const hit = borderHit(prev, p, r);
      cur = { pts: [hit ? hit.p : p, p], openStart: false };
    } else {
      // both outside: the segment might still cross the rectangle
      const h1 = borderHit(prev, p, r);
      const h2 = borderHit(p, prev, r);
      if (h1 && h2 && (h1.p[0] !== h2.p[0] || h1.p[1] !== h2.p[1])) {
        pieces.push({ pts: [h1.p, h2.p], openStart: false });
      }
    }
  }
  if (cur) { cur.openEnd = true; pieces.push(cur); }
  return pieces;
}

/** Position of a border point measured clockwise from the top-left corner. */
function perimeterT(p, r) {
  const W = r.maxX - r.minX;
  const H = r.maxY - r.minY;
  const eps = 1e-3;
  if (Math.abs(p[1] - r.maxY) < eps) return p[0] - r.minX; // top, going east
  if (Math.abs(p[0] - r.maxX) < eps) return W + (r.maxY - p[1]); // right, going south
  if (Math.abs(p[1] - r.minY) < eps) return W + H + (r.maxX - p[0]); // bottom, going west
  return 2 * W + H + (p[1] - r.minY); // left, going north
}

function cornersBetween(t0, t1, r) {
  // corners passed when walking clockwise from t0 to t1
  const W = r.maxX - r.minX;
  const H = r.maxY - r.minY;
  const P = 2 * (W + H);
  const corners = [
    [W, [r.maxX, r.maxY]],
    [W + H, [r.maxX, r.minY]],
    [2 * W + H, [r.minX, r.minY]],
    [P, [r.minX, r.maxY]],
  ];
  let span = (t1 - t0 + P) % P;
  const out = [];
  for (const [ct, cp] of corners) {
    const d = (ct - t0 + P) % P;
    if (d > 1e-9 && d < span) out.push([d, cp]);
  }
  // also corner at t=0 (top-left) appears as P
  return out.sort((a, b) => a[0] - b[0]).map((c) => c[1]);
}

/**
 * Build sea polygons inside the rectangle from coastline polylines.
 * OSM convention: land is on the left of the coastline direction, water on the right.
 * Returns { sea: [ring...], islands: [ring...] } with rings as arrays of [x,y].
 */
export function coastlineToSea(chains, r) {
  const W = r.maxX - r.minX;
  const H = r.maxY - r.minY;
  const P = 2 * (W + H);
  const islands = [];
  const pieces = [];
  for (let c of chains) {
    const closed = c.length > 3 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1];
    if (closed && c.every((p) => insideRect(p, r))) {
      islands.push(c.slice(0, -1));
      continue;
    }
    if (closed) {
      // Start the loop outside the area so clipping yields whole border-to-border pieces.
      const ring = c.slice(0, -1);
      const k = ring.findIndex((p) => !insideRect(p, r));
      if (k >= 0) c = ring.slice(k).concat(ring.slice(0, k + 1));
    }
    for (const piece of clipPolyline(c, r)) {
      // Pieces that start or end inside the area (truncated data) can't be closed reliably.
      if (piece.openStart || piece.openEnd) continue;
      if (piece.pts.length < 2) continue;
      pieces.push({
        pts: piece.pts,
        tIn: perimeterT(piece.pts[0], r),
        tOut: perimeterT(piece.pts[piece.pts.length - 1], r),
        used: false,
      });
    }
  }
  const sea = [];
  for (const start of pieces) {
    if (start.used) continue;
    const ring = [];
    let cur = start;
    let guard = 0;
    while (guard++ < pieces.length + 2) {
      cur.used = true;
      ring.push(...cur.pts);
      // Walk clockwise along the border (keeps water on the right) to the next entry point.
      let next = null;
      let bestD = Infinity;
      for (const cand of pieces) {
        if (cand.used && cand !== start) continue;
        let d = (cand.tIn - cur.tOut + P) % P;
        if (d < 1e-9 && cand !== start) d = 0;
        if (d < bestD) { bestD = d; next = cand; }
      }
      if (!next) break;
      ring.push(...cornersBetween(cur.tOut, next.tIn, r));
      if (next === start) break;
      cur = next;
    }
    if (ring.length >= 3) sea.push(ring);
  }
  // No coastline crossing the area: nothing to add (all land or all sea is unknowable here).
  return { sea, islands };
}

// ---------- main conversion ----------

const q = (v) => Math.round(v * 10); // metres -> integer decimetres

function flat(pts) {
  const out = [];
  let px = null;
  let py = null;
  for (const [x, y] of pts) {
    const ix = q(x);
    const iy = q(y);
    if (ix === px && iy === py) continue;
    out.push(ix, iy);
    px = ix;
    py = iy;
  }
  return out;
}

function geomToLatLon(geometry) {
  return (geometry || []).filter(Boolean).map((g) => [g.lat, g.lon]);
}

function closeRing(ring) {
  // drop duplicated closing point
  if (ring.length > 1) {
    const a = ring[0];
    const b = ring[ring.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) return ring.slice(0, -1);
  }
  return ring;
}

export function processOverpass(raw, config) {
  const bbox = config.bbox;
  const proj = makeProjection(bbox);
  const r = proj.rect;
  const toXY = (ll) => ll.map(([lat, lon]) => proj.project(lat, lon));

  const roads = [];
  const buildings = [];
  const water = [];
  const green = [];
  const coast = [];
  const names = [];
  const nameIdx = new Map();
  const nameId = (n) => {
    if (!n) return -1;
    if (!nameIdx.has(n)) { nameIdx.set(n, names.length); names.push(n); }
    return nameIdx.get(n);
  };

  const addArea = (list, outerLL, innersLL = [], extra = {}) => {
    const outer = clipPolygon(closeRing(toXY(outerLL)), r);
    if (outer.length < 3 || Math.abs(signedArea(outer)) < 1) return;
    const holes = innersLL
      .map((h) => clipPolygon(closeRing(toXY(h)), r))
      .filter((h) => h.length >= 3)
      .map(flat);
    const item = { p: flat(outer), ...extra };
    if (holes.length) item.h = holes;
    list.push(item);
  };

  const relRings = (el) => {
    const outers = [];
    const inners = [];
    for (const m of el.members || []) {
      if (m.type !== 'way' || !m.geometry) continue;
      (m.role === 'inner' ? inners : outers).push(geomToLatLon(m.geometry));
    }
    return { outers: assembleRings(outers), inners: assembleRings(inners) };
  };

  for (const el of raw.elements || []) {
    const t = el.tags || {};
    if (el.type === 'way') {
      const ll = geomToLatLon(el.geometry);
      if (ll.length < 2) continue;
      if (t.highway && (DRIVABLE.has(t.highway) || DRAWN_ONLY.has(t.highway))) {
        if (t.area === 'yes') continue;
        const pts = toXY(ll);
        for (const piece of clipPolyline(pts, r)) {
          if (piece.pts.length < 2) continue;
          const road = { k: t.highway, w: Math.round(roadWidth(t) * 10) / 10, p: flat(piece.pts) };
          const n = nameId(t.name || t.ref);
          if (n >= 0) road.n = n;
          let f = 0;
          if (t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || t.highway === 'motorway') f |= 1;
          if (t.bridge && t.bridge !== 'no') f |= 2;
          if (t.tunnel && t.tunnel !== 'no') f |= 4;
          if (!DRIVABLE.has(t.highway)) f |= 8;
          if (t.oneway === '-1') { road.p = flat(piece.pts.slice().reverse()); f |= 1; }
          if (f) road.f = f;
          roads.push(road);
        }
      } else if (HARBOUR_PASSAGE.test(t.name || '') && TRAIL_WAYS.has(t.highway) && t.area !== 'yes') {
        // Harbour Passage, the red waterfront trail (drawn red, on the ground, not driven)
        for (const piece of clipPolyline(toXY(ll), r)) {
          if (piece.pts.length < 2) continue;
          const road = { k: 'trail', w: Math.round((parseMetres(t.width) || 3.5) * 10) / 10, p: flat(piece.pts), f: 8 };
          const n = nameId(t.name);
          if (n >= 0) road.n = n;
          roads.push(road);
        }
      } else if (t.building && t.building !== 'no') {
        if (t.location === 'underground') continue;
        const min = parseMetres(t.min_height) || 0;
        addArea(buildings, ll, [], { z: Math.round(buildingHeight(t) * 10) / 10, ...(min > 0 ? { m: min } : {}) });
      } else if (t.natural === 'coastline') {
        coast.push(ll);
      } else if (t.natural === 'water' || t.waterway === 'riverbank') {
        addArea(water, ll);
      } else if (t.leisure || t.landuse || t.natural) {
        addArea(green, ll, [], { c: greenClass(t) });
      }
    } else if (el.type === 'relation') {
      const { outers, inners } = relRings(el);
      for (const o of outers) {
        if (t.building) {
          addArea(buildings, o, inners, { z: Math.round(buildingHeight(t) * 10) / 10 });
        } else {
          addArea(water, o, inners);
        }
      }
    }
  }

  // one width along each road, however OSM split it into ways
  evenRoadWidths(roads);

  // Sea from coastline (projected, clipped, closed along the map edge).
  let sea = [];
  let islands = [];
  try {
    const chains = joinChains(coast).map(toXY);
    ({ sea, islands } = coastlineToSea(chains, r));
  } catch (err) {
    console.warn('Coastline processing failed, continuing without sea:', err.message);
  }

  return {
    v: 1,
    name: config.name,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    origin: { lat: proj.lat0, lon: proj.lon0, mLat: proj.mLat, mLon: proj.mLon },
    rect: { minX: q(r.minX), minY: q(r.minY), maxX: q(r.maxX), maxY: q(r.maxY) },
    start: config.start ? proj.project(config.start.lat, config.start.lon).map(q) : [0, 0],
    names,
    roads,
    buildings,
    water: water.concat(sea.map((s) => ({ p: flat(s) }))),
    land: islands.map((s) => ({ p: flat(s) })),
    green,
  };
}

function greenClass(t) {
  if (t.landuse === 'forest' || t.natural === 'wood') return 'wood';
  if (t.natural === 'scrub') return 'scrub';
  if (t.leisure === 'pitch' || t.leisure === 'golf_course') return 'pitch';
  return 'park';
}
