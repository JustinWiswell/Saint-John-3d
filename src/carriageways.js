// Where the roads are, as areas: every street's carriageway and every bridge deck (with its own
// width on each side and its height), so a street light can be kept off all of them, including
// another road it happens to stand beside, a crossing street at a corner, the other carriageway
// of a divided road or a ramp merging into a deck.

const CELL = 40;

export class Carriageways {
  /**
   * streets: optional, the streets already indexed elsewhere (World.roadGrid: cells of gridSize
   * m holding { ax, az, bx, bz, road } with road.w the width; bridges, road.f & 2, left out here).
   */
  constructor(streets = null, gridSize = 0) {
    this.grid = new Map();
    this.streets = streets;
    this.gridSize = gridSize;
  }

  /**
   * pts [[x, z], ...]; widths(i) -> [left, right] half widths at point i (left = the +normal side,
   * normal (-dz, dx)); ys: heights at the points (decks) or null (on the ground); id: which road.
   */
  add(pts, widths, ys, id) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const wa = widths(i - 1); const wb = widths(i);
      const s = { ax, az, bx, bz, len, ya: ys ? ys[i - 1] : null, yb: ys ? ys[i] : null, wl: Math.max(wa[0], wb[0]), wr: Math.max(wa[1], wb[1]), id };
      const pad = Math.max(s.wl, s.wr) + 2;
      for (let a = Math.floor((Math.min(ax, bx) - pad) / CELL); a <= Math.floor((Math.max(ax, bx) + pad) / CELL); a++) {
        for (let b = Math.floor((Math.min(az, bz) - pad) / CELL); b <= Math.floor((Math.max(az, bz) + pad) / CELL); b++) {
          const k = `${a},${b}`;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(s);
        }
      }
    }
  }

  /**
   * Is (x, z) on a carriageway (within margin m of its edge)? skip: a road id to leave out.
   * With y (a light standing on a deck at that height), only roads within tol m of y count; a
   * ground road's height comes from groundAt(x, z). Without y every road counts, decks included
   * (a light standing under a bridge would poke up through it).
   */
  hit(x, z, { margin = 0.5, skip = null, y = null, tol = 4, groundAt = null, deckMargin = margin } = {}) {
    if (this.streets) {
      const g = this.gridSize;
      for (const s of this.streets.get(`${Math.floor(x / g)},${Math.floor(z / g)}`) || []) {
        const r = s.road;
        if ((r.f || 0) & 2 || r === skip) continue;
        const dx = s.bx - s.ax; const dz = s.bz - s.az;
        const l2 = dx * dx + dz * dz || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
        const px = s.ax + dx * t; const pz = s.az + dz * t;
        const lim = r.w / 2 + margin;
        if ((x - px) * (x - px) + (z - pz) * (z - pz) > lim * lim) continue;
        if (y != null && groundAt && Math.abs(groundAt(px, pz) - y) > tol) continue;
        return true;
      }
    }
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) {
      if (skip != null && s.id === skip) continue;
      const dx = (s.bx - s.ax) / s.len; const dz = (s.bz - s.az) / s.len;
      const along = (x - s.ax) * dx + (z - s.az) * dz;
      const t = Math.max(0, Math.min(s.len, along));
      const px = s.ax + dx * t; const pz = s.az + dz * t;
      const d = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
      const side = (x - s.ax) * -dz + (z - s.az) * dx > 0 ? s.wl : s.wr;
      const deck = s.ya != null;
      if (d > side + (deck ? deckMargin : margin)) continue;
      if (y != null) {
        const ry = deck ? s.ya + ((s.yb - s.ya) * t) / s.len : groundAt ? groundAt(px, pz) : y;
        if (Math.abs(ry - y) > tol) continue;
      }
      return true;
    }
    return false;
  }
}
