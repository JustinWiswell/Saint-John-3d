// Shared by the app (src/world.js) and the data build (scripts/fetch-osm.mjs): no three.js here.

/**
 * A ramp or bridge is often several OSM ways in a row (the piece over a highway is its own way).
 * Drawn one by one, each deck is rounded and capped on its own, so the deck kinks and its sides
 * step where two pieces meet. Join bridge ways that run on from one another (the same kind of
 * road, the same way round, nothing else starting or ending there) into one road, so each ramp is
 * one smooth deck. Other roads pass through unchanged.
 */
export function joinBridgeWays(roads) {
  const isBridge = (r) => ((r.f || 0) & 2) && r.p.length >= 4;
  const head = (r) => `${r.p[0]},${r.p[1]}`;
  const tail = (r) => `${r.p[r.p.length - 2]},${r.p[r.p.length - 1]}`;
  const count = new Map();
  for (const r of roads) if (isBridge(r)) for (const k of [head(r), tail(r)]) count.set(k, (count.get(k) || 0) + 1);
  const byHead = new Map();
  for (const r of roads) if (isBridge(r) && count.get(head(r)) === 2) byHead.set(head(r), r);
  const same = (a, b) => a.k === b.k && a.w === b.w && (a.f || 0) === (b.f || 0);
  const next = (r) => {
    const k = tail(r);
    const o = count.get(k) === 2 ? byHead.get(k) : null;
    return o && o !== r && same(r, o) ? o : null;
  };
  const prevOf = new Map();
  for (const r of roads) if (isBridge(r)) { const o = next(r); if (o) prevOf.set(o, r); }
  const out = [];
  const used = new Set();
  const chain = (start) => {
    const p = start.p.slice();
    used.add(start);
    for (let o = next(start); o && !used.has(o); o = next(o)) { used.add(o); p.push(...o.p.slice(2)); }
    return p.length === start.p.length ? start : { ...start, p };
  };
  for (const r of roads) {
    if (!isBridge(r)) { out.push(r); continue; }
    if (used.has(r) || prevOf.has(r)) continue; // drawn as part of the chain it continues
    out.push(chain(r));
  }
  for (const r of roads) if (isBridge(r) && !used.has(r)) out.push(chain(r)); // closed loops
  return out;
}
