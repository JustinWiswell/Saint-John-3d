// Night polish (Dec 20): vehicles' headlights and tail lights, the container yard's high-mast
// floodlights, and the city's lights reflected in the harbour. Like the rest of night.js these
// are "practical" lights: glow sprites and flat pools added onto the dimmed scene, no real lights.
//
// Think of the reflections like a road at night after rain: each light near the water throws a
// long wobbling streak across the water towards you. Where the streak lands is worked out from
// the eye and the light (the light's mirror image under the water, seen through the surface), so
// it slides as you move like the real thing, and is only drawn where that spot is open water.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEAD = [1.0, 0.95, 0.82];
const TAIL = [0.9, 0.05, 0.03];
const HEAD_ON_ROAD = [0.26, 0.24, 0.2];

/** Every visible instanced vehicle body, with where its lamps are (local +x is forward). */
function lampSpecs(tr) {
  const out = [];
  const add = (mesh, head, tail) => {
    if (!mesh?.isInstancedMesh) return;
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    const half = Math.max(0.6, (b.max.z - b.min.z) * 0.36);
    const y0 = b.min.y;
    out.push({
      mesh,
      head: head ? [b.max.x + 0.05, y0 + 0.95, half] : null,
      tail: tail ? [b.min.x - 0.05, y0 + 1.05, half] : null,
    });
  };
  add(tr.buses?.bodies, true, true);
  for (const f of [tr.trucks, tr.terminal?.tractors]) {
    if (!f) continue;
    add(f.tractors, true, false);
    add(f.trailers, false, true);
    add(f.rsBodies, true, true);
  }
  return out;
}

function shown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

export class VehicleLights {
  constructor(scene, Glows, poolMaterial) {
    this.max = 900;
    this.glows = new Glows(scene, { far: 4000, maxPx: 34 }, this.max);
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMaterial(HEAD_ON_ROAD), 300);
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 49;
    this.pools.count = 0;
    scene.add(this.pools);
    this.specs = null;
    this.M = new THREE.Matrix4(); this.W = new THREE.Matrix4(); this.L = new THREE.Matrix4(); this.v = new THREE.Vector3();
  }
  update(tr, eye, on) {
    const g = this.glows;
    g.mat.uniforms.on.value = on;
    this.pools.material.uniforms.on.value = on;
    g.points.visible = this.pools.visible = on > 0.001;
    if (!g.points.visible || !tr?.loaded) return;
    if (!this.specs || this.specs.n !== (tr.buses ? 1 : 0) + (tr.trucks ? 2 : 0) + (tr.terminal ? 4 : 0)) {
      this.specs = lampSpecs(tr);
      this.specs.n = (tr.buses ? 1 : 0) + (tr.trucks ? 2 : 0) + (tr.terminal ? 4 : 0);
    }
    const { M, W, L, v } = this;
    g.n = 0;
    let pools = 0;
    for (const s of this.specs) {
      const mesh = s.mesh;
      if (!mesh.count || !shown(mesh)) continue;
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, M);
        W.multiplyMatrices(mesh.matrixWorld, M);
        const e = W.elements;
        const dx = e[12] - eye.x, dz = e[14] - eye.z;
        if (dx * dx + dz * dz > 3500 * 3500) continue;
        for (const [lamp, colour, size] of [[s.head, HEAD, 1.3], [s.tail, TAIL, 0.8]]) {
          if (!lamp) continue;
          for (const side of [-1, 1]) {
            v.set(lamp[0], lamp[1], lamp[2] * side).applyMatrix4(W);
            g.put(v.x, v.y, v.z, colour, size);
          }
        }
        // the beam on the road ahead
        if (s.head && pools < this.pools.instanceMatrix.count && dx * dx + dz * dz < 900 * 900) {
          L.makeScale(7, 1, 3.2).setPosition(s.head[0] + 6.5, 0.3, 0);
          this.pools.setMatrixAt(pools++, M.multiplyMatrices(W, L));
        }
      }
    }
    g.flush();
    this.pools.count = pools;
    this.pools.instanceMatrix.needsUpdate = true;
  }
}

// ---------- the container yard's high-mast floodlights ----------

const MAST_H = 30;
const MAST_FLOOD = [1.0, 0.9, 0.72]; // high-pressure sodium-ish, a little warm
const YARD_ON_GROUND = [0.3, 0.27, 0.2];

function mastGeometry() {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.22, 0.42, MAST_H, 6).translate(0, MAST_H / 2, 0),
    new THREE.BoxGeometry(3.2, 0.5, 3.2).translate(0, MAST_H + 0.1, 0), // the head frame
  ]);
}

/** Mast spots over each stacking area: in the lanes between blocks, about 70 m apart. */
export function mastSpots(areas, spacing = 70) {
  const out = [];
  for (const A of areas || []) {
    const ca = Math.cos(A.ang), sa = Math.sin(A.ang);
    const lanes = [];
    for (let k = 0; k <= A.blocks; k++) lanes.push(-A.W / 2 - 6.5 + k * A.blockW);
    const nv = Math.max(2, Math.round((A.W + 13) / spacing) + 1);
    const vs = new Set();
    for (let i = 0; i < nv; i++) {
      const want = -A.W / 2 - 6.5 + (i * (A.W + 13)) / (nv - 1);
      vs.add(lanes.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)));
    }
    const nu = Math.max(2, Math.round(A.L / spacing) + 1);
    for (const v of vs) {
      for (let i = 0; i < nu; i++) {
        const u = -A.L / 2 + (i * A.L) / (nu - 1);
        out.push([A.cx + u * ca - v * sa, A.cz - (u * sa + v * ca)]);
      }
    }
  }
  return out;
}

export class YardMasts {
  constructor(scene, Glows, poolMaterial, term, ground, world) {
    const spots = mastSpots(term.yardAreas).filter(([x, z]) => !world.hitsBuilding?.(x, z, 2));
    this.heads = []; // x, y, z for the reflections
    this.glows = new Glows(scene, { far: 9000, maxPx: 60 });
    this.masts = new THREE.InstancedMesh(mastGeometry(), new THREE.MeshLambertMaterial({ color: 0x8a9097 }), Math.max(1, spots.length));
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMaterial(YARD_ON_GROUND), Math.max(1, spots.length));
    const m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => {
      const y = ground.heightAt(x, z);
      this.masts.setMatrixAt(i, m.makeTranslation(x, y, z));
      this.pools.setMatrixAt(i, m.makeScale(46, 1, 46).setPosition(x, y + 0.45, z));
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) this.glows.add(x + a * 1.2, y + MAST_H - 0.3, z + b * 1.2, MAST_FLOOD, 2.1);
      this.heads.push([x, y + MAST_H, z]);
    });
    this.glows.finish();
    this.masts.count = this.pools.count = spots.length;
    this.masts.computeBoundingSphere();
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 49;
    this.masts.matrixAutoUpdate = this.pools.matrixAutoUpdate = false;
    scene.add(this.masts, this.pools);
    this.count = spots.length;
  }
  update(on) {
    this.glows.mat.uniforms.on.value = on;
    this.pools.material.uniforms.on.value = on;
    this.glows.points.visible = this.pools.visible = on > 0.001;
  }
}

// ---------- reflections on the harbour ----------

function streakMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { on: { value: 0 }, time: { value: 0 }, sea: { value: 0 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 corner;
      attribute vec3 iPos; attribute vec2 iDir; attribute vec2 iSize; attribute vec3 iColor; attribute float iSeed;
      uniform float sea;
      varying vec2 vC; varying vec3 vColor; varying float vSeed; varying float vLen;
      void main() {
        vec2 perp = vec2(-iDir.y, iDir.x);
        vec2 xz = iPos.xz + iDir * corner.y * iSize.y + perp * corner.x * iSize.x;
        vec4 mv = viewMatrix * vec4(xz.x, sea + 0.08, xz.y, 1.0);
        mv.xyz *= 0.988; // the water itself is drawn pulled 0.8% towards the eye (ground.js onGround)
        gl_Position = projectionMatrix * mv;
        vC = corner; vColor = iColor; vSeed = iSeed; vLen = iSize.y;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform float on, time;
      varying vec2 vC; varying vec3 vColor; varying float vSeed; varying float vLen;
      void main() {
        #include <logdepthbuf_fragment>
        float along = vC.y * vLen; // metres along the streak
        // broken into wobbling bands by the ripples, swaying a little from side to side
        float sway = 0.25 * sin(along * 0.35 + time * 1.3 + vSeed * 6.0);
        float x = vC.x + sway;
        float across = exp(-x * x * 5.0);
        float ends = 1.0 - smoothstep(0.35, 1.0, abs(vC.y));
        float bands = 0.45 + 0.55 * smoothstep(-0.2, 0.9, sin(along * 1.7 - time * 2.1 + vSeed * 17.0) * sin(along * 0.61 + time * 0.9 + vSeed * 5.0));
        float k = across * ends * bands * on;
        if (k < 0.004) discard;
        gl_FragColor = vec4(vColor * k, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/** Where a light at (lx, ly, lz) shows on water at height sea, seen from the eye (null: no spot). */
export function reflectionSpot(eye, lx, ly, lz, sea) {
  const above = eye.y - sea;
  if (above < 0.5 || ly - sea < 0.8) return null;
  const my = 2 * sea - ly; // the mirror image, under the water
  const t = above / (eye.y - my);
  return [eye.x + (lx - eye.x) * t, eye.z + (lz - eye.z) * t];
}

export class HarbourReflections {
  constructor(scene, max = 1200) {
    this.max = max;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    const attr = (name, n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = attr('iPos', 3); this.dir = attr('iDir', 2); this.size = attr('iSize', 2); this.col = attr('iColor', 3); this.seed = attr('iSeed', 1);
    g.instanceCount = 0;
    this.geo = g;
    this.mat = streakMaterial();
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 48;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.statics = []; // [x, y, z, r, g, b, size] lights that stand still near the water
  }
  /** Lit windows of the taller buildings by the water, one light per building (flag 1: dims as the windows go dark). */
  addWindows(blds, ground, sea) {
    const list = [];
    for (const it of blds || []) {
      const h = it.z || 0;
      const p = it.p;
      if (h < 10 || !p || p.length < 6) continue;
      let cx = 0, cz = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const m = p.length / 2;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i] / 10, z = -p[i + 1] / 10;
        cx += x; cz += z;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      cx /= m; cz /= m;
      const wide = Math.min(9, Math.max(2.5, Math.min(maxX - minX, maxZ - minZ) * 0.3));
      const base = ground.heightAt(cx, cz);
      for (const f of h > 20 ? [0.4, 0.85] : [0.6]) list.push([cx, base + h * f, cz, 1.0 * 1.4, 0.7 * 1.4, 0.38 * 1.4, wide, 1]);
    }
    this.addStatic(list, ground, sea, 220);
  }
  /** Keep the fixed lights near open water (within reach metres of a water point). */
  addStatic(list, ground, sea, reach = 160) {
    const water = (x, z) => ground.heightAt(x, z) < sea - 1.5;
    for (const L of list) {
      const [x, , z] = L;
      let near = water(x, z);
      for (let k = 0; !near && k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        for (const r of [reach * 0.4, reach]) if (water(x + Math.cos(a) * r, z + Math.sin(a) * r)) { near = true; break; }
      }
      if (near) this.statics.push(L);
    }
  }
  update(eye, sea, on, time, ground, moving, windows = 1) {
    this.mat.uniforms.on.value = on;
    this.mat.uniforms.time.value = time;
    this.mat.uniforms.sea.value = sea;
    this.mesh.visible = on > 0.001 && eye.y - sea > 0.5;
    if (!this.mesh.visible) return;
    const P = this.pos.array, D = this.dir.array, S = this.size.array, C = this.col.array, E = this.seed.array;
    let n = 0;
    const put = (x, y, z, r, g, b, size, seed) => {
      if (n >= this.max) return;
      const dx0 = x - eye.x, dz0 = z - eye.z;
      if (dx0 * dx0 + dz0 * dz0 > 5000 * 5000) return;
      const spot = reflectionSpot(eye, x, y, z, sea);
      if (!spot) return;
      const [px, pz] = spot;
      if (ground.heightAt(px, pz) > sea - 0.4) return; // that spot is land, a wharf or mud
      let dx = eye.x - px, dz = eye.z - pz;
      const flat = Math.hypot(dx, dz) || 1;
      dx /= flat; dz /= flat;
      const dist = Math.hypot(flat, eye.y - sea);
      const grazing = Math.min(6, flat / Math.max(1, eye.y - sea)); // low views stretch it out
      const len = Math.min(90, 2 + (y - sea) * 0.35 * (1 + grazing) + dist * 0.006);
      const fade = 1 - Math.min(1, Math.max(0, (dist - 3000) / 2000));
      const k = 0.75 * fade;
      P[n * 3] = px; P[n * 3 + 1] = sea; P[n * 3 + 2] = pz;
      D[n * 2] = dx; D[n * 2 + 1] = dz;
      S[n * 2] = size * 0.9 + dist * 0.0012; S[n * 2 + 1] = len;
      C[n * 3] = r * k; C[n * 3 + 1] = g * k; C[n * 3 + 2] = b * k;
      E[n] = seed;
      n++;
    };
    // the fixed lights only move on the water when the eye or the tide does (or the windows change)
    const key = `${eye.x.toFixed(1)},${eye.y.toFixed(1)},${eye.z.toFixed(1)},${sea.toFixed(2)},${windows.toFixed(2)}`;
    if (key !== this.staticKey) {
      this.staticKey = key;
      const L = this.statics;
      for (let i = 0; i < L.length; i++) {
        const l = L[i]; const w = l[7] ? windows : 1;
        if (w > 0.01) put(l[0], l[1], l[2], l[3] * w, l[4] * w, l[5] * w, l[6], (i * 0.618) % 1);
      }
      this.staticN = n;
    } else n = this.staticN;
    for (const g of moving) {
      if (!g?.P) continue;
      for (let i = 0; i < g.n; i++) put(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2], g.C[i * 3], g.C[i * 3 + 1], g.C[i * 3 + 2], g.S[i], (i * 0.37) % 1);
    }
    this.geo.instanceCount = n;
    for (const a of [this.pos, this.dir, this.size, this.col, this.seed]) {
      a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true;
    }
    this.count = n;
  }
}
