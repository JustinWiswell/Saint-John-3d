// The container quay as one crane rail: a along the quay (metres), w out over the water (metres,
// negative = inland). The rail can bend once, where the north berth's quay face turns away from
// the south berth's (Dec 11: the real north face runs about 12 degrees further west, see
// traffic.config.json). The bend is smoothed over a few tens of metres so cranes and tractors
// turn through it instead of jumping. World x is east, z is south (three.js), headings are in
// map terms (angle from east, anticlockwise, as berth.bh).

const STEP = 1; // metres between table points

export class QuayFrame {
  /**
   * x, z: the quay point at a = 0; q: the quay heading there (map terms).
   * bend (optional): { a: where the two straight faces meet, q: the heading of the other face,
   *   side: +1 if the other face is at a > bend.a, -1 if at a < bend.a, len: metres to turn over }.
   */
  constructor(x, z, q, bend = null, range = 2500) {
    this.x = x;
    this.z = z;
    this.q0 = q;
    this.bend = bend;
    // the main face's frame, for callers that only need a rough direction
    this.along = [Math.cos(q), -Math.sin(q)];
    this.land = [-Math.sin(q), -Math.cos(q)];
    this.n = Math.round(range / STEP);
    // heading and point every STEP metres from -range to +range, walked out from a = 0
    const N = this.n * 2 + 1;
    this.qs = new Float64Array(N);
    this.xs = new Float64Array(N);
    this.zs = new Float64Array(N);
    const i0 = this.n;
    this.xs[i0] = x;
    this.zs[i0] = z;
    this.qs[i0] = this.headingAt(0);
    for (const dir of [1, -1]) {
      for (let k = 1; k <= this.n; k++) {
        const i = i0 + dir * k;
        const prev = i - dir;
        const aMid = (dir * (k - 0.5)) * STEP;
        const qm = this.headingAt(aMid);
        this.xs[i] = this.xs[prev] + dir * Math.cos(qm) * STEP;
        this.zs[i] = this.zs[prev] - dir * Math.sin(qm) * STEP;
        this.qs[i] = this.headingAt(dir * k * STEP);
      }
    }
  }

  /** The quay heading at a (map terms). */
  headingAt(a) {
    const b = this.bend;
    if (!b) return this.q0;
    const L = b.len || 40;
    // 0 on the main face, 1 on the other face, eased in between
    const s = Math.min(1, Math.max(0, (b.side * (a - b.a)) / L + 0.5));
    return this.q0 + (b.q - this.q0) * s;
  }

  /** Index and fraction into the table for a. */
  idx(a) {
    const f = Math.min(this.n * 2 - 1e-9, Math.max(0, a / STEP + this.n));
    const i = Math.floor(f);
    return [i, f - i];
  }

  /** The point on the quay line at a, with its heading: { x, z, q, along: [x, z], land: [x, z] }. */
  at(a) {
    const [i, t] = this.idx(a);
    const x = this.xs[i] + (this.xs[i + 1] - this.xs[i]) * t;
    const z = this.zs[i] + (this.zs[i + 1] - this.zs[i]) * t;
    const q = this.qs[i] + (this.qs[i + 1] - this.qs[i]) * t;
    return { x, z, q, along: [Math.cos(q), -Math.sin(q)], land: [-Math.sin(q), -Math.cos(q)] };
  }

  /** World x/z of the quay point a along, w out over the water (da: metres further along, square to the quay at a). */
  world(a, w, da = 0) {
    const p = this.at(a);
    return { x: p.x + p.along[0] * da - p.land[0] * w, z: p.z + p.along[1] * da - p.land[1] * w };
  }

  /** Quay terms [a, w] of a world point (the nearest point on the quay line). */
  toAW(x, z) {
    let a = (x - this.x) * this.along[0] + (z - this.z) * this.along[1];
    let p = this.at(a);
    for (let k = 0; k < 6; k++) {
      const d = (x - p.x) * p.along[0] + (z - p.z) * p.along[1];
      a += d;
      p = this.at(a);
      if (Math.abs(d) < 0.01) break;
    }
    return [a, -((x - p.x) * p.land[0] + (z - p.z) * p.land[1])];
  }
}

/**
 * The bend between the main berth's quay line and the second berth's, if they meet at an angle:
 * main: { x, z, q } (a quay point and heading), other: the same for the second berth. Returns
 * { a, q, side, len } for QuayFrame, or null when the two lines are (nearly) straight on.
 */
export function quayBend(main, other, len = 40) {
  let q2 = other.q;
  // the same way along the quay as the main heading
  while (q2 - main.q > Math.PI) q2 -= 2 * Math.PI;
  while (q2 - main.q < -Math.PI) q2 += 2 * Math.PI;
  if (Math.abs(q2 - main.q) > Math.PI / 2) q2 += q2 > main.q ? -Math.PI : Math.PI;
  if (Math.abs(q2 - main.q) < (0.5 * Math.PI) / 180) return null;
  const d1 = [Math.cos(main.q), -Math.sin(main.q)];
  const d2 = [Math.cos(q2), -Math.sin(q2)];
  // main.x + s d1 = other.x + t d2
  const det = d1[0] * -d2[1] - d1[1] * -d2[0];
  const rx = other.x - main.x;
  const rz = other.z - main.z;
  const s = (rx * -d2[1] - rz * -d2[0]) / det;
  const t = (d1[0] * rz - d1[1] * rx) / det;
  // the other berth lies beyond the meeting point: which way along the main line?
  const otherA = s + -t; // the other berth's quay point is -t further from the meeting point along d2
  const side = otherA > s ? 1 : -1;
  return { a: s, q: q2, side, len };
}
