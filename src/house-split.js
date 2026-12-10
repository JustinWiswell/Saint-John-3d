// A row of attached houses is one lidar outline whose wall edges carry a house number each
// (`hs`, from the lot lines; see scripts/split-rows.mjs markHouses). This cuts the outline into
// one piece per house along straight party walls, joining each place where the front wall
// passes from house a to house b with the place where the back wall passes from b back to a.
// Used at build time (to read each house's roof from the lidar) and in the app (to give each
// house its own roof). Works in any 2D plane; pieces keep the outline's winding.

const MIN_WIDTH = 3.5; // m

/** Narrowest width of a ring (a ruler laid along each edge in turn). */
function minWidth(r) {
  let best = Infinity;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]; const b = r[(i + 1) % r.length];
    const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l = Math.hypot(dx, dy);
    if (l < 0.3) continue;
    let lo = Infinity; let hi = -Infinity;
    for (const [x, y] of r) { const c = (-(x - a[0]) * dy + (y - a[1]) * dx) / l; lo = Math.min(lo, c); hi = Math.max(hi, c); }
    best = Math.min(best, hi - lo);
  }
  return best;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function segsCross(p, q, a, b) {
  const d1 = cross(p, q, a); const d2 = cross(p, q, b);
  const d3 = cross(a, b, p); const d4 = cross(a, b, q);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

function insideRing(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * ring: [[x, y], …] (edge i runs from corner i to i+1), hs: house number per edge.
 * Returns [{ house, ring, wall }] — wall[k] is null for an outside wall edge of the piece, or the
 * house number on the other side of a party wall — or null when the row can't be cut cleanly
 * (an L-shaped row, a house that reaches the street twice, lot lines that cross badly).
 */
export function splitHouses(ring, hs) {
  if (!hs || hs.length !== ring.length) return null;
  // a lot that only touches the outline along one short bit of wall (a shed or porch over the
  // line) joins the house beside it; try a few of those before giving up
  // (or a strip of a house under 3.5 m wide, where the lot line runs just past a wall)
  let h = hs.slice();
  for (let tries = 0; tries < 6; tries++) {
    const r = cut(ring, h);
    let least = null;
    if (r) {
      const narrow = r.map((pc) => [pc.house, minWidth(pc.ring)]).sort((a, b) => a[1] - b[1])[0];
      if (narrow[1] >= MIN_WIDTH) return r;
      least = narrow[0];
    }
    const len = new Map();
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]; const q = ring[(i + 1) % ring.length];
      len.set(h[i], (len.get(h[i]) || 0) + Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    if (len.size < 3) return null;
    if (least == null) least = [...len].sort((a, b) => a[1] - b[1])[0][0];
    const n = h.length;
    let start = h.findIndex((x, i) => x !== least && h[(i + 1) % n] === least);
    const next = h.slice();
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (next[i] === least) next[i] = next[(i + n - 1) % n];
    }
    h = next;
  }
  return null;
}

function cut(ring, hs) {
  const n = ring.length;
  if (!hs || hs.length !== n || n < 4) return null;
  // corners where the wall passes from one house to the next
  const turns = [];
  for (let i = 0; i < n; i++) {
    const a = hs[(i + n - 1) % n]; const b = hs[i];
    if (a !== b) turns.push({ i, a, b });
  }
  if (turns.length < 2) return null;
  const pairs = [];
  const used = new Set();
  for (const t of turns) {
    if (used.has(t.i)) continue;
    const m = turns.filter((u) => !used.has(u.i) && u.i !== t.i && u.a === t.b && u.b === t.a);
    if (m.length !== 1) return null;
    used.add(t.i); used.add(m[0].i);
    pairs.push([t.i, m[0].i]);
  }
  // cut the outline along each party wall in turn (pieces are lists of corner indexes)
  let pieces = [[...Array(n).keys()]];
  const chords = new Set();
  for (const [i, j] of pairs) {
    const k = pieces.findIndex((pc) => pc.includes(i) && pc.includes(j));
    if (k < 0) return null;
    const pc = pieces[k];
    const a = pc.indexOf(i); const b = pc.indexOf(j);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const one = pc.slice(lo, hi + 1);
    const two = [...pc.slice(hi), ...pc.slice(0, lo + 1)];
    if (one.length < 3 || two.length < 3) return null;
    // the party wall must run inside the outline
    const p = ring[i]; const q = ring[j];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1) return null;
    if (!insideRing((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, ring)) return null;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n;
      if (e === i || f === i || e === j || f === j) continue;
      if (segsCross(p, q, ring[e], ring[f])) return null;
    }
    chords.add(`${i},${j}`); chords.add(`${j},${i}`);
    pieces.splice(k, 1, one, two);
  }
  const out = [];
  for (const pc of pieces) {
    let house = null;
    const wall = [];
    for (let k = 0; k < pc.length; k++) {
      const i = pc[k]; const j = pc[(k + 1) % pc.length];
      if (chords.has(`${i},${j}`)) { wall.push(-1); continue; }
      if (j !== (i + 1) % n) return null;
      if (house == null) house = hs[i];
      else if (hs[i] !== house) return null;
      wall.push(null);
    }
    if (house == null) return null;
    out.push({ house, ring: pc.map((i) => ring[i]), wall, idx: pc });
  }
  // each house once, and who is on the other side of each party wall
  if (new Set(out.map((o) => o.house)).size !== out.length) return null;
  for (const o of out) {
    for (let k = 0; k < o.wall.length; k++) {
      if (o.wall[k] !== -1) continue;
      const i = o.idx[k]; const j = o.idx[(k + 1) % o.idx.length];
      const other = out.find((x) => x !== o && x.idx.some((v, m) => v === j && x.idx[(m + 1) % x.idx.length] === i));
      if (!other) return null;
      o.wall[k] = other.house;
    }
  }
  for (const o of out) delete o.idx;
  out.hs = hs; // the house of each outline edge, after any small bits joined their neighbour
  return out;
}
