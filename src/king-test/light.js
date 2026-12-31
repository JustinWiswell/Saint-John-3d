// The street's lamps and shop windows gathered into a 3D grid, once, at load. The grid leans with the
// hill (its heights are measured from the street) and its cells widen away from the street, so one
// small texture covers everything from King's Square to Market Slip.
import * as THREE from 'three';
import { shared } from './shade.js';
import { height, north, onCross, SOUTH, ease } from './layout.js';

const Z0 = 1, K = 40, R = 66; // z cell spacing: fine near the street, coarse at the edge of the square (same sums in shade.js)
const spread = (q) => { const t = q * 2 - 1, a = Math.abs(t) * R / (R + K); return Z0 + Math.sign(t) * a * K / (1 - a); };
export function bakeLight(lights) {
  const nx = 288, ny = 20, nz = 48, x0 = -290, w = 622, y0 = -3, h = 34;
  const a = new Uint16Array(nx * ny * nz * 4), b = new Uint16Array(a.length), half = THREE.DataUtils.toHalfFloat;
  const near = Array.from({ length: nx }, (_, l) => { const x = x0 + (l + .5) / nx * w; return lights.filter((q) => Math.abs(q.x - x) < 20); });
  let i = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let l = 0; l < nx; l++, i += 4) {
    const x = x0 + (l + .5) / nx * w, up = y0 + (j + .5) / ny * h, y = height(x) + up, z = spread((k + .5) / nz);
    let r = 0, g = 0, bl = 0, dx = 0, dy = 0, dz = 0;
    for (const q of near[l]) {
      const ex = q.x - x, ey = q.y - y, ez = q.z - z, d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > 420) continue;
      const d = Math.sqrt(d2) + 1e-4;
      let p = q.power / (d2 + (q.soft ?? .8)) * Math.max(0, 1 - d2 / 420);
      if (q.nz || q.nx) p *= Math.max(0, -(ez * (q.nz || 0) + ex * (q.nx || 0)) / d) * 1.6 + .04; // shop windows throw light outwards
      if (q.down) p *= .35 + .65 * Math.max(0, ey / d);
      r += p * q.c[0]; g += p * q.c[1]; bl += p * q.c[2];
      const m = p * (q.c[0] + q.c[1] + q.c[2]) / 3 / d;
      dx += ex * m; dy += ey * m; dz += ez * m;
    }
    // how much sky shows between the two rows of buildings (all of it over the squares)
    const open = Math.max(1 - ease(-146, -128, x), ease(134, 150, x)), N = north(Math.min(131, x));
    const ts = Math.max(0, 19 - Math.max(0, up)), tn = Math.max(0, 16 - Math.max(0, up)), ws = Math.max(.3, z - SOUTH), wn = Math.max(.3, N - z);
    let sky = Math.max(.12, .5 * (ws / Math.hypot(ws, ts) + wn / Math.hypot(wn, tn))); sky += (.85 - sky) * open; void onCross;
    a[i] = half(r); a[i + 1] = half(g); a[i + 2] = half(bl); a[i + 3] = half(Math.min(1, .15 + sky));
    b[i] = half(dx); b[i + 1] = half(dy); b[i + 2] = half(dz);
  }
  const tex = (data) => { const t = new THREE.Data3DTexture(data, nx, ny, nz); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  shared.uLight.value = tex(a); shared.uLightDir.value = tex(b);
  shared.uGridMin.value.set(x0, y0, 0); shared.uGridSize.value.set(w, h, 1);
}
/** Street heights for the shaders, one value every 2 m or so. */
export function bakeGround() {
  const n = 256, d = new Uint16Array(n); for (let i = 0; i < n; i++) d[i] = THREE.DataUtils.toHalfFloat(height(-320 + 660 * i / (n - 1)));
  const t = new THREE.DataTexture(d, n, 1, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; shared.uGround.value = t;
}
