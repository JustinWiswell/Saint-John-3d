// The wharves' water edges: which sides of a level deck face the harbour (see world.addBoardwalks).

/**
 * Runs of a deck's outline (a ring of [x, z] with a positive areaXZ) that face the water: edges whose
 * outside, 3 m out from their middle, is well below the deck (the seabed or the harbour). Returns
 * lists of points, each run in order along the ring.
 */
export function waterRuns(ring, y, heightAt) {
  const n = ring.length;
  const wet = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    // ring with a positive areaXZ: (dz, -dx) points out of it
    const ox = (bz - az) / l * 3; const oz = -(bx - ax) / l * 3;
    const mx = (ax + bx) / 2 + ox; const mz = (az + bz) / 2 + oz;
    wet.push(heightAt(mx, mz) < Math.min(1, y - 3));
  }
  if (wet.every(Boolean)) return [ring.concat([ring[0]])];
  const runs = [];
  // start just after a dry edge, so no run is split across the ring's first point
  const start = wet.indexOf(false) + 1;
  let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (wet[i]) {
      if (!cur) cur = [ring[i]];
      cur.push(ring[(i + 1) % n]);
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs;
}


/**
 * A boardwalk's line along a water run, evened out: spikes (a point the edge runs out to and
 * straight back from) dropped, then the small jogs of the traced outline straightened
 * (Douglas-Peucker, tol metres), so the planks and railing run in clean straight lengths. The
 * run's two ends stay where they are.
 */
export function smoothRun(run, tol = 2) {
  let pts = run.slice();
  // spikes: the edge turns back on itself by more than 120 degrees
  for (let changed = true; changed && pts.length > 2;) {
    changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i]; const [cx, cz] = pts[i + 1];
      const ux = bx - ax; const uz = bz - az; const vx = cx - bx; const vz = cz - bz;
      const cos = (ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
      if (cos < -0.5) { pts.splice(i, 1); changed = true; break; }
    }
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a]; const [bx, bz] = pts[b];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    let far = -1; let dmax = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / l;
      if (d > dmax) { dmax = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
