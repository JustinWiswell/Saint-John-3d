// Tugs and small craft must have no z-fighting faces: two faces that point the same way, lie in
// the same plane (within 2 cm) and overlap flicker on iPhones (Justin, Dec 11: "texture flashes
// and scrapes" on the old box boats).
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallCraftGeometry } from '../src/boat-geom.js';

const CASES = [
  ['tug', 30, 11], ['tug', 24, 10], ['tug', 12, 7],
  ['boat', 16, 5, 0xe0662a, 'pilot'], ['boat', 10, 4, 0xe0662a, 'pilot'], ['boat', 20, 6, 0xc62828, 'patrol'],
  ['boat', 14, 5, 0x546e7a, 'fishing'], ['boat', 12, 4, 0xf2f2f0, 'sail'], ['boat', 11, 4, 0xf2f2f0, 'pleasure'],
  ['boat', 45, 12, 0x6b6f76, 'work'], ['boat', 30, 8, 0x6b6f76, 'work'], ['boat', 8, 3, 0x2b4c7e, 'launch'],
];

const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
function clip(subj, a, b) { // keep the part left of a->b
  const out = [];
  const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  for (let i = 0; i < subj.length; i++) {
    const p = subj[i], q = subj[(i + 1) % subj.length];
    const sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}

function fightingPairs(g) {
  const P = g.attributes.position.array;
  const T = [];
  for (let i = 0; i < P.length; i += 9) {
    const a = [P[i], P[i + 1], P[i + 2]], b = [P[i + 3], P[i + 4], P[i + 5]], d = [P[i + 6], P[i + 7], P[i + 8]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    n = n.map((x) => x / l);
    const m = n.map(Math.abs);
    const ax = m[0] > m[1] ? (m[0] > m[2] ? 0 : 2) : (m[1] > m[2] ? 1 : 2);
    const [i1, i2] = [[1, 2], [0, 2], [0, 1]][ax];
    let pts = [a, b, d].map((p) => [p[i1], p[i2]]);
    if (area(pts) < 0) pts.reverse();
    T.push({ n, dd: n[0] * a[0] + n[1] * a[1] + n[2] * a[2], ax, pts });
  }
  let hits = 0;
  for (let i = 0; i < T.length; i++) {
    for (let j = i + 1; j < T.length; j++) {
      const s = T[i], t = T[j];
      if (s.ax !== t.ax || s.n[0] * t.n[0] + s.n[1] * t.n[1] + s.n[2] * t.n[2] < 0.999 || Math.abs(s.dd - t.dd) > 0.02) continue;
      let poly = s.pts;
      for (let k = 0; k < 3 && poly.length; k++) poly = clip(poly, t.pts[k], t.pts[(k + 1) % 3]);
      if (poly.length > 2 && Math.abs(area(poly)) > 1e-3) hits++;
    }
  }
  return { hits, tris: T.length };
}

for (const c of CASES) {
  test(`${c[0]} ${c[1]} m ${c[4] || ''}: no z-fighting faces, light on phones`, () => {
    const { hits, tris } = fightingPairs(smallCraftGeometry(c[0], c[1], c[2], c[3], c[4]));
    assert.equal(hits, 0);
    assert.ok(tris < 1200, `${tris} triangles`);
  });
}
