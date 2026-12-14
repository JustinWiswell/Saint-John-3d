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

