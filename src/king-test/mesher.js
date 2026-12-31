// Collects quads per material into a few large meshes.
import * as THREE from 'three';

export const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

export class Mesher {
  constructor() { this.sets = {}; }
  set(name) { return this.sets[name] ??= { p: [], n: [], c: [], i: [], room: [], kind: [] }; }

  /** Quad a-b-c-d facing `out`. shade: one number or four (corner darkening). */
  quad(mat, a, b, c, d, col, out, shade = 1) {
    const s = this.set(mat), k = s.p.length / 3;
    let nx = (c[1] - a[1]) * (d[2] - b[2]) - (c[2] - a[2]) * (d[1] - b[1]);
    let ny = (c[2] - a[2]) * (d[0] - b[0]) - (c[0] - a[0]) * (d[2] - b[2]);
    let nz = (c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0]);
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    const flip = nx * out[0] + ny * out[1] + nz * out[2] < 0; const f = (flip ? -1 : 1) / l;
    s.p.push(...a, ...b, ...c, ...d);
    for (let j = 0; j < 4; j++) { s.n.push(nx * f, ny * f, nz * f); s.c.push(col[0], col[1], col[2], typeof shade === 'number' ? shade : shade[j]); }
    if (flip) s.i.push(k, k + 2, k + 1, k, k + 3, k + 2); else s.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  /** Quad with its own corner normals (rounded things). */
  smooth(mat, pts, nor, col, shade = 1) {
    const s = this.set(mat), k = s.p.length / 3;
    pts.forEach((q, j) => { s.p.push(...q); s.n.push(...nor[j]); s.c.push(col[0], col[1], col[2], typeof shade === 'number' ? shade : shade[j]); });
    const [a, b, c] = pts, u = b.map((x, j) => x - a[j]), v = c.map((x, j) => x - a[j]);
    const t = (u[1] * v[2] - u[2] * v[1]) * nor[0][0] + (u[2] * v[0] - u[0] * v[2]) * nor[0][1] + (u[0] * v[1] - u[1] * v[0]) * nor[0][2];
    if (t < 0) s.i.push(k, k + 2, k + 1, k, k + 3, k + 2); else s.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  glass(a, b, c, d, out, room, kind) {
    const k = this.set('glass').p.length / 3, s = this.set('glass');
    this.quad('glass', a, b, c, d, [1, 1, 1], out);
    // the shader takes "right" from the wall's facing; rooms measured the other way are mirrored to match
    if (((b[0] - a[0]) * out[2] - (b[2] - a[2]) * out[0]) * (room[1][0] - room[0][0]) < 0) room = room.map(([x, y, w, h]) => [w - x, y, w, h]);
    s.room.push(...room.flat()); for (let j = 0; j < 4; j++) s.kind.push(...kind);
    return k;
  }

  box(mat, x0, x1, y0, y1, z0, z1, col, shade = 1) {
    const q = (a, b, c, d, o, s = shade) => this.quad(mat, a, b, c, d, col, o, s);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]); q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]);
    q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]); q([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0]);
    q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]); q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], shade * .5);
  }

  /** Turned shape about a vertical axis. profile: [[radius, height], ...] */
  lathe(mat, x, y, z, profile, col, sides = 12, shade = 1, flute = 0) {
    for (let j = 0; j < profile.length - 1; j++) {
      const [r0, h0] = profile[j], [r1, h1] = profile[j + 1]; const sl = (r0 - r1) / Math.max(.001, Math.hypot(r1 - r0, h1 - h0));
      for (let i = 0; i < sides; i++) {
        const A = i / sides * 2 * Math.PI, B = (i + 1) / sides * 2 * Math.PI;
        const at = (t, r, h) => [x + Math.cos(t) * r, y + h, z + Math.sin(t) * r], n = (t) => { const e = Math.sqrt(1 - sl * sl); return [Math.cos(t) * e, sl, Math.sin(t) * e]; };
        const sh = flute && i % 2 ? shade * (1 - flute) : shade;
        this.smooth(mat, [at(A, r0, h0), at(B, r0, h0), at(B, r1, h1), at(A, r1, h1)], [n(A), n(B), n(B), n(A)], col, sh);
      }
    }
  }

  meshes(materials) {
    const list = [];
    for (const [name, s] of Object.entries(this.sets)) {
      if (!s.i.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(s.p), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(s.n.map((v) => Math.round(v * 127))), 3, true));
      if (s.room.length) { g.setAttribute('room', new THREE.BufferAttribute(new Float32Array(s.room), 4)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(s.kind), 3)); }
      else {
        // colours up to 2 so warm stone can be brightened over its texture
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(s.c), 4));
      }
      g.setIndex(s.p.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(s.i), 1) : new THREE.BufferAttribute(new Uint16Array(s.i), 1));
      const m = new THREE.Mesh(g, materials[name]); m.name = name; m.matrixAutoUpdate = false; g.computeBoundingSphere();
      list.push(m); this.sets[name] = null;
    }
    this.sets = {};
    return list;
  }
}

/** A wall's own axes: x along it, y up, d out towards the street. */
export class Wall {
  constructor(m, origin, dir, out, length) { Object.assign(this, { m, o: origin, dir, out, length }); this.O = [out[0], 0, out[1]]; this.X = [dir[0], 0, dir[1]]; }
  at(x, y, d = 0) { return [this.o[0] + this.dir[0] * x + this.out[0] * d, y, this.o[1] + this.dir[1] * x + this.out[1] * d]; }
  neg(v) { return v.map((a) => -a); }
  panel(mat, x0, x1, y0, y1, d, col, shade = 1) { if (x1 - x0 < .003 || y1 - y0 < .003) return; this.m.quad(mat, this.at(x0, y0, d), this.at(x1, y0, d), this.at(x1, y1, d), this.at(x0, y1, d), col, this.O, shade); }
  /** Box from depth d0 out to d1. */
  block(mat, x0, x1, y0, y1, d0, d1, col, shade = 1) {
    const { m, O, X } = this, p = (x, y, d) => this.at(x, y, d);
    this.panel(mat, x0, x1, y0, y1, d1, col, shade);
    m.quad(mat, p(x0, y0, d0), p(x0, y0, d1), p(x0, y1, d1), p(x0, y1, d0), col, this.neg(X), shade * .9);
    m.quad(mat, p(x1, y0, d0), p(x1, y0, d1), p(x1, y1, d1), p(x1, y1, d0), col, X, shade * .9);
    m.quad(mat, p(x0, y1, d0), p(x1, y1, d0), p(x1, y1, d1), p(x0, y1, d1), col, [0, 1, 0], shade);
    m.quad(mat, p(x0, y0, d0), p(x1, y0, d0), p(x1, y0, d1), p(x0, y0, d1), col, [0, -1, 0], shade * .5);
  }
  /** A moulding: points [out, up] joined along the wall. */
  moulding(mat, x0, x1, y, points, col, shade = 1) {
    for (let i = 0; i < points.length - 1; i++) {
      const [d0, h0] = points[i], [d1, h1] = points[i + 1]; const n = [h1 - h0, -(d1 - d0)];
      const out = [this.O[0] * n[0], n[1], this.O[2] * n[0]];
      this.m.quad(mat, this.at(x0, y + h0, d0), this.at(x1, y + h0, d0), this.at(x1, y + h1, d1), this.at(x0, y + h1, d1), col, out, shade * (n[1] < 0 ? .6 : 1));
    }
    for (const [x, o] of [[x0, this.neg(this.X)], [x1, this.X]]) for (let i = 0; i < points.length - 1; i++) {
      const [d0, h0] = points[i], [d1, h1] = points[i + 1];
      this.m.quad(mat, this.at(x, y + h0, -.05), this.at(x, y + h0, d0), this.at(x, y + h1, d1), this.at(x, y + h1, -.05), col, o, shade * .85);
    }
  }
  beam(mat, a, b, w, col, shade = 1) { // thin strip between two [x, y, d] points, facing out, with sides
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    this.m.quad(mat, this.at(a[0] + nx, a[1] + ny, a[2]), this.at(a[0] - nx, a[1] - ny, a[2]), this.at(b[0] - nx, b[1] - ny, b[2]), this.at(b[0] + nx, b[1] + ny, b[2]), col, this.O, shade);
  }

  /**
   * Piece of wall x0..x1, y0..y1 with one window or door set back in it.
   * w: { a, b, s, t, arch: 'flat'|'seg'|'round'|'point', trim, trimMat, mat, col, bars, sill, key, room, kind, deep }
   */
  opening(x0, x1, y0, y1, w) {
    const { m, O, X } = this; const { a, b, s, t, mat, col } = w; const deep = w.deep ?? .24; const mid = (a + b) / 2, r = (b - a) / 2;
    const rise = w.arch === 'round' ? r : w.arch === 'point' ? r * 1.25 : w.arch === 'seg' ? r * .36 : 0;
    const N = w.arch === 'flat' || !w.arch ? 1 : w.arch === 'seg' ? 6 : 12;
    const curve = (k, g = 0) => { // k 0..1 along the arch, g grows it outwards
      if (rise === 0) return [a - g + (b - a + 2 * g) * k, t + g];
      if (w.arch === 'round') { const h = Math.PI * (1 - k); return [mid + Math.cos(h) * (r + g), t + Math.sin(h) * (r + g)]; }
      if (w.arch === 'point') { const q = Math.abs(2 * k - 1); return [mid + (2 * k - 1) * (r + g), t + (rise + g) * Math.pow(1 - Math.pow(q, 1.8), .8)]; }
      return [mid + (2 * k - 1) * (r + g), t + (rise + g) * (1 - (2 * k - 1) ** 2) + (g > 0 ? 0 : 0)];
    };
    this.panel(mat, x0, a, y0, y1, 0, col); this.panel(mat, b, x1, y0, y1, 0, col); this.panel(mat, a, b, y0, s, 0, col);
    for (let i = 0; i < N; i++) {
      const p = curve(i / N), q = curve((i + 1) / N);
      m.quad(mat, this.at(p[0], p[1]), this.at(q[0], q[1]), this.at(q[0], y1), this.at(p[0], y1), col, O);
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];
      m.quad(mat, this.at(p[0], p[1]), this.at(q[0], q[1]), this.at(q[0], q[1], -deep), this.at(p[0], p[1], -deep), col, [-X[0] * nx, -ny, -X[2] * nx], [.75, .75, .32, .32]);
      if (w.trim) { // stone band round the arch
        const g = w.band ?? .16, P = curve(i / N, g), Q = curve((i + 1) / N, g), z = .05, tm = w.trimMat || 'stone';
        m.quad(tm, this.at(p[0], p[1], z), this.at(q[0], q[1], z), this.at(Q[0], Q[1], z), this.at(P[0], P[1], z), w.trim, O);
        m.quad(tm, this.at(P[0], P[1], 0), this.at(Q[0], Q[1], 0), this.at(Q[0], Q[1], z), this.at(P[0], P[1], z), w.trim, [X[0] * nx, ny, X[2] * nx], .95);
      }
    }
    m.quad(mat, this.at(a, s), this.at(a, t), this.at(a, t, -deep), this.at(a, s, -deep), col, X, [.8, .8, .35, .35]);
    m.quad(mat, this.at(b, s), this.at(b, t), this.at(b, t, -deep), this.at(b, s, -deep), col, this.neg(X), [.8, .8, .35, .35]);
    m.quad(mat, this.at(a, s), this.at(b, s), this.at(b, s, -deep), this.at(a, s, -deep), col, [0, 1, 0], [.8, .8, .4, .4]);
    if (w.sill) this.block(w.trimMat || 'stone', a - .12, b + .12, s - .13, s + .02, -.05, .10, w.trim || col);
    if (w.key) this.block(w.trimMat || 'stone', mid - .13, mid + .13, t + rise - .04, t + rise + .36, 0, .12, w.trim);
    // sash: outer frame, meeting rail, bars
    const f = w.frame || [.055, .045, .04], z = -deep + .05, F = .055, top = t + rise;
    if (!w.noFrame) {
      this.panel('paint', a, a + F, s, t, z, f, .7); this.panel('paint', b - F, b, s, t, z, f, .7); this.panel('paint', a, b, s, s + F * 1.3, z, f, .8);
      for (let i = 0; i < N; i++) { const p = curve(i / N), q = curve((i + 1) / N), P = curve(i / N, -F), Q = curve((i + 1) / N, -F); m.quad('paint', this.at(p[0], p[1], z), this.at(q[0], q[1], z), this.at(Q[0], Q[1], z), this.at(P[0], P[1], z), f, O, .55); }
      for (const h of w.rails ?? [(s + t + rise * .7) / 2]) this.block('paint', a, b, h - .03, h + .03, z - .03, z + .02, f, .85);
      for (const x of w.bars ?? []) this.panel('paint', x - .018, x + .018, s, top - Math.abs(x - mid) / r * rise * .9, z, f, .8);
    }
    const g = -deep, k = w.kind, q = w.room;
    m.glass(this.at(a, s, g), this.at(b, s, g), this.at(b, top, g), this.at(a, top, g), O,
      [[a - q.x, s - q.y, q.w, q.h], [b - q.x, s - q.y, q.w, q.h], [b - q.x, top - q.y, q.w, q.h], [a - q.x, top - q.y, q.w, q.h]], k);
  }
}

/** Several meshers side by side along the street, so what's behind you or far off can be skipped. */
export class Split {
  constructor(cuts) { this.cuts = cuts; this.parts = [...cuts, 0].map(() => new Mesher()); }
  at(u) { let i = 0; while (i < this.cuts.length && u >= this.cuts[i]) i++; return this.parts[i]; }
  quad(mat, a, b, c, ...rest) { this.at((a[0] + c[0]) / 2).quad(mat, a, b, c, ...rest); }
  smooth(mat, pts, ...rest) { this.at(pts[0][0]).smooth(mat, pts, ...rest); }
  glass(a, b, c, ...rest) { this.at((a[0] + c[0]) / 2).glass(a, b, c, ...rest); }
  box(mat, x0, x1, ...rest) { this.at((x0 + x1) / 2).box(mat, x0, x1, ...rest); }
  lathe(mat, x, ...rest) { this.at(x).lathe(mat, x, ...rest); }
  meshes(materials) { return this.parts.flatMap((p) => p.meshes(materials)); }
}
