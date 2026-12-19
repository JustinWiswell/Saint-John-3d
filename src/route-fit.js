// Bus routes over interchanges. The GTFS shapes (even snapped to the streets, scripts/bus-snap.mjs)
// wander a few metres off the ramp decks, which are drawn smoothed through their bends, so a route
// read point by point drops to the ground beside a ramp and climbs back (and a route that passes
// UNDER an overpass jumps up onto it). This walks each shape the way a bus drives it: the height
// carries on from the last point (a deck counts only near the height the bus is at), and where the
// shape slips off the side of the deck it is on, the point is moved back onto that deck.

const STEP = 5; // m between points of the fitted shape
const JUMP = 1.5; // m: a bigger height change between two points means the shape slipped off a deck
const REACH = 22; // m: how far off its deck a shape can have slipped
const TOL = 2.5; // m: the deck found there must be this close to the height the bus is at

/**
 * flat: packed shape [x*10, -z*10, ...]. g: { roadY(x, z, near), deckNear(x, z, near, reach, tol) }
 * where deckNear returns { x, z, y, hw, ox, oz } (the nearest point of a road deck's centre line,
 * its half width and the unit vector from the centre line towards (x, z)) or null.
 * Returns { p: packed fitted shape, ys: road height at each point, held: 1 where moved onto a
 * deck, 2 at the old shape's corners, map(d): distance along the old shape -> distance along the fitted one }.
 */
export function fitRouteToDecks(flat, g) {
  const n = flat.length / 2;
  const xs = []; const zs = []; const old = []; const vertex = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const x = flat[2 * i] / 10; const z = -flat[2 * i + 1] / 10;
    if (i) {
      const px = flat[2 * i - 2] / 10; const pz = -flat[2 * i - 1] / 10;
      const len = Math.hypot(x - px, z - pz);
      const k = Math.max(1, Math.ceil(len / STEP));
      for (let j = 1; j < k; j++) { xs.push(px + ((x - px) * j) / k); zs.push(pz + ((z - pz) * j) / k); old.push(s + (len * j) / k); vertex.push(0); }
      s += len;
    }
    xs.push(x); zs.push(z); old.push(s); vertex.push(1);
  }
  const m = xs.length;
  const ys = new Float32Array(m);
  const held = new Uint8Array(m); // 1: moved onto a deck; 2: a corner of the original shape
  for (let i = 0; i < m; i++) if (vertex[i]) held[i] = 2;
  let prev = null;
  let deck = null; // the deck the last point was moved onto: stay on it while it carries on
  for (let i = 0; i < m; i++) {
    let y = g.roadY(xs[i], zs[i], prev);
    if (prev != null && Math.abs(y - prev) > JUMP) {
      const hit = g.deckNear(xs[i], zs[i], prev, REACH, TOL, deck);
      deck = hit ? hit.id : null;
      if (hit) {
        // back onto the deck, keeping a little of the shape's offset (a lane) if it was on it
        const off = Math.min(Math.max(0, hit.hw - 2.5), hit.d ?? 0);
        xs[i] = hit.x + hit.ox * off; zs[i] = hit.z + hit.oz * off;
        y = hit.y;
        held[i] = 1;
      }
    }
    ys[i] = y;
    prev = y;
  }
  // Divided bridges (two one-way decks side by side, each drawn in its direction of travel): a
  // shape that runs along the deck for the other direction belongs on its twin
  for (let i = 0; i < m; i++) {
    const a = Math.max(0, i - 2); const b = Math.min(m - 1, i + 2);
    let tx = xs[b] - xs[a]; let tz = zs[b] - zs[a];
    const tl = Math.hypot(tx, tz);
    if (tl < 1) continue;
    tx /= tl; tz /= tl;
    const cur = g.deckNear(xs[i], zs[i], ys[i], 6, 2.5);
    if (!cur || cur.d > cur.hw + 1 || cur.dx * tx + cur.dz * tz > -0.5) continue;
    const alt = g.deckNear(xs[i], zs[i], ys[i], 30, 3, null, (sg) => {
      const l = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1;
      return ((sg.bx - sg.ax) * tx + (sg.bz - sg.az) * tz) / l > 0.5;
    });
    if (!alt) continue; // a two-way bridge: no twin
    xs[i] = alt.x; zs[i] = alt.z; ys[i] = alt.y;
    held[i] = 1;
  }
  // Up on the decks, where ramps merge, the shape hops between the ramp and the road beside it
  // (one point here, the next 5-10 m over): smooth it into one line, as a bus would drive
  if (g.heightAt) {
    const up = Array.from({ length: m }, (_, i) => ys[i] - g.heightAt(xs[i], zs[i]) > 2);
    const W = [1, 2, 3, 4, 3, 2, 1];
    const sx = xs.slice(); const sz = zs.slice();
    for (let i = 0; i < m; i++) {
      if (!up[i]) continue;
      // a window even on both sides, so straight stretches and the ends of a deck stay put
      let h = 0;
      while (h < 3 && i - h - 1 >= 0 && i + h + 1 < m && up[i - h - 1] && up[i + h + 1]) h++;
      let wx = 0; let wz = 0; let w = 0;
      for (let k = -h; k <= h; k++) {
        const j = i + k;
        wx += sx[j] * W[k + 3]; wz += sz[j] * W[k + 3]; w += W[k + 3];
      }
      xs[i] = wx / w; zs[i] = wz / w;
    }
  }
  const p = new Array(m * 2);
  const now = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    p[2 * i] = Math.round(xs[i] * 10); p[2 * i + 1] = Math.round(-zs[i] * 10);
    if (i) now[i] = now[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  const map = (d) => {
    if (d <= 0 || m < 2) return d;
    if (d >= old[m - 1]) return now[m - 1] + (d - old[m - 1]);
    let lo = 0; let hi = m - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (old[mid] <= d) lo = mid; else hi = mid; }
    const f = (d - old[lo]) / (old[hi] - old[lo] || 1);
    return now[lo] + (now[hi] - now[lo]) * f;
  };
  return { p, ys, held, map };
}

/** Height along a fitted shape at distance d (s: distances of its points). */
export function heightAlong(s, ys, d) {
  const n = s.length;
  if (!n) return 0;
  if (d <= 0) return ys[0];
  if (d >= s[n - 1]) return ys[n - 1];
  let lo = 0; let hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid] <= d) lo = mid; else hi = mid; }
  const f = (d - s[lo]) / (s[hi] - s[lo] || 1);
  return ys[lo] + (ys[hi] - ys[lo]) * f;
}
