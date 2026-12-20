// Night polish (Dec 20): vehicles' headlights and tail lights and the container yard's high-mast
// floodlights (harbour reflections were tried and taken out). Like the rest of night.js these
// are "practical" lights: glow sprites and flat pools added onto the dimmed scene, no real lights.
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
    this.glows = new Glows(scene, { far: 9000, maxPx: 60 });
    this.masts = new THREE.InstancedMesh(mastGeometry(), new THREE.MeshLambertMaterial({ color: 0x8a9097 }), Math.max(1, spots.length));
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMaterial(YARD_ON_GROUND), Math.max(1, spots.length));
    const m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => {
      const y = ground.heightAt(x, z);
      this.masts.setMatrixAt(i, m.makeTranslation(x, y, z));
      this.pools.setMatrixAt(i, m.makeScale(46, 1, 46).setPosition(x, y + 0.45, z));
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) this.glows.add(x + a * 1.2, y + MAST_H - 0.3, z + b * 1.2, MAST_FLOOD, 2.1);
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
