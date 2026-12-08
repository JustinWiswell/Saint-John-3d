// Shared by the app (src/world.js) and the data build (scripts/fetch-osm.mjs): no three.js here.

/**
 * A ramp or bridge is often several OSM ways in a row (the piece over a highway is its own way,
 * and a road is split again wherever a ramp leaves or joins it). Drawn one by one, each deck is
 * rounded and capped on its own, so the deck kinks and its sides and barriers step where two
 * pieces meet. Join bridge ways that run on from one another into one road, so each road over a
 * bridge is one smooth deck: the same kind of road, the same way round, carrying straight on
 * (under 50 degrees), and the only such pair at that point (a ramp of another kind leaving or
 * joining there stays its own deck). Where the pieces differ in width the joined road keeps each
 * point's width in ws (metres), for the deck to widen gradually; w is the widest. Other roads
 * pass through unchanged.
 */
export function joinBridgeWays(roads) {
  const isBridge = (r) => ((r.f || 0) & 2) && r.p.length >= 4;
  const head = (r) => `${r.p[0]},${r.p[1]}`;
  const tail = (r) => `${r.p[r.p.length - 2]},${r.p[r.p.length - 1]}`;
  const kind = (r) => `${r.k}|${r.f || 0}`;
  const heads = new Map();
  const tails = new Map();
  const add = (m, k, r) => { if (!m.has(k)) m.set(k, []); m.get(k).push(r); };
  for (const r of roads) if (isBridge(r)) { add(heads, head(r), r); add(tails, tail(r), r); }
  const dir = (x0, y0, x1, y1) => Math.atan2(y1 - y0, x1 - x0);
  const next = (r) => {
    const k = tail(r);
    const outs = (heads.get(k) || []).filter((o) => o !== r && kind(o) === kind(r));
    const ins = (tails.get(k) || []).filter((o) => kind(o) === kind(r));
    if (outs.length !== 1 || ins.length !== 1) return null;
    const o = outs[0];
    const n = r.p.length;
    const a = dir(r.p[n - 4], r.p[n - 3], r.p[n - 2], r.p[n - 1]);
    const b = dir(o.p[0], o.p[1], o.p[2], o.p[3]);
    let turn = Math.abs(b - a);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    return turn < (50 * Math.PI) / 180 ? o : null;
  };
  const prevOf = new Set();
  for (const r of roads) if (isBridge(r)) { const o = next(r); if (o) prevOf.add(o); }
  const out = [];
  const used = new Set();
  const chain = (start) => {
    const p = start.p.slice();
    const ws = new Array(p.length / 2).fill(start.w);
    used.add(start);
    for (let o = next(start); o && !used.has(o); o = next(o)) {
      used.add(o);
      p.push(...o.p.slice(2));
      for (let i = 1; i < o.p.length / 2; i++) ws.push(o.w);
    }
    if (p.length === start.p.length) return start;
    const joined = { ...start, p, w: Math.max(...ws) };
    if (ws.some((w) => w !== start.w)) joined.ws = ws;
    return joined;
  };
  for (const r of roads) {
    if (!isBridge(r)) { out.push(r); continue; }
    if (used.has(r) || prevOf.has(r)) continue; // drawn as part of the chain it continues
    out.push(chain(r));
  }
  for (const r of roads) if (isBridge(r) && !used.has(r)) out.push(chain(r)); // closed loops
  return out;
}
