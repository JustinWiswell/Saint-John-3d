// The street's lamps and shop windows gathered into a 3D grid, once, at load.
import * as THREE from 'three';
import { shared } from './shade.js';
import { height, SOUTH, NORTH } from './layout.js';

export function bakeLight(lights) {
  const nx = 112, ny = 20, nz = 36;
  const min = new THREE.Vector3(-44, 4, -26), size = new THREE.Vector3(216, 38, 54);
  const a = new Uint16Array(nx * ny * nz * 4), b = new Uint16Array(a.length);
  const half = THREE.DataUtils.toHalfFloat;
  let i = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let l = 0; l < nx; l++, i += 4) {
    const x = min.x + (l + .5) / nx * size.x, y = min.y + (j + .5) / ny * size.y, z = min.z + (k + .5) / nz * size.z;
    let r = 0, g = 0, bl = 0, dx = 0, dy = 0, dz = 0;
    for (const q of lights) {
      const ex = q.x - x; if (ex > 20 || ex < -20) continue;
      const ey = q.y - y, ez = q.z - z, d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > 420) continue;
      const d = Math.sqrt(d2) + 1e-4;
      let p = q.power / (d2 + (q.soft ?? .8)) * Math.max(0, 1 - d2 / 420);
      if (q.nz) p *= Math.max(0, -(ez * q.nz) / d) * 1.6 + .04; // shop windows throw light outwards
      if (q.down) p *= .35 + .65 * Math.max(0, ey / d);
      r += p * q.c[0]; g += p * q.c[1]; bl += p * q.c[2];
      const m = p * (q.c[0] + q.c[1] + q.c[2]) / 3 / d;
      dx += ex * m; dy += ey * m; dz += ez * m;
    }
    // how much sky shows between the two rows of buildings
    const s = height(x), up = Math.max(0, y - s), ts = Math.max(0, 19 - up), tn = Math.max(0, 16 - up);
    const ws = Math.max(.3, z - SOUTH), wn = Math.max(.3, NORTH - z);
    const sky = Math.max(.12, .5 * (ws / Math.hypot(ws, ts) + wn / Math.hypot(wn, tn)));
    a[i] = half(r); a[i + 1] = half(g); a[i + 2] = half(bl); a[i + 3] = half(Math.min(1, .15 + sky));
    b[i] = half(dx); b[i + 1] = half(dy); b[i + 2] = half(dz);
  }
  const tex = (data) => { const t = new THREE.Data3DTexture(data, nx, ny, nz); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  shared.uLight.value = tex(a); shared.uLightDir.value = tex(b);
  shared.uGridMin.value.copy(min); shared.uGridSize.value.copy(size);
}
