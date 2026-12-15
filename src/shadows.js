// Building shadows painted on the ground, for the natural look.
//
// A real shadow map would redraw a million building triangles from the sun every time the view
// moves, too much for a phone. The sun here never moves, so each building's shadow is worked out
// once, as flat shapes laid on the ground: its outline pushed away from the sun by its height,
// plus the band each wall sweeps on the way. Pieces overlap, so they are drawn through the
// stencil buffer: each screen pixel is darkened once, however many pieces cover it. Shadows are
// made only for blocks near the camera (like the doors and porches) and dropped further away.
// A block is built a few dozen buildings at a time within a small time budget per frame (no
// stutter). Shadows fade out with distance from the camera (in the shader, like fog), and blocks
// are made beyond where they are drawn (the ones near the start view behind the loading
// screen), so they never pop in.
import * as THREE from 'three';
import { ground, onGround } from './ground.js';
import { SUN } from './look.js';
import { pairsOf } from './packed.js';
import { shadowBatchEnd, joinShadowGeometry, shadowFullyFaded } from './shadow-batch.js';

const OPACITY = 0.36;
const PART = 40; // buildings per piece of a block's shadows
const BUDGET = 3; // ms of shadow building per frame
const MAKE = 2400; // make blocks this close to the view's centre
const DROP = 3000; // drop them past this
const FADE0 = 1300; // shadows fade out between these distances from the camera
const FADE1 = 1800;
const STEP = 12; // metres between ground samples along a long shadow (so it follows hills)
const LIFT = 0.35;
// sideways shift on the ground per metre of height (the sun is SUN.y up)
const DX = -SUN.x / SUN.y;
const DZ = -SUN.z / SUN.y;

let material = null;
export function shadowMaterial() {
  if (material) return material;
  material = onGround(new THREE.MeshBasicMaterial({
    color: 0x1b2433, // a cool shadow (lit by the blue sky only)
    transparent: true,
    opacity: OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  }), 0.003);
  // fade with distance from the camera
  const ground = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    ground(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vCamDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamDist = distance((modelMatrix * vec4(transformed, 1.0)).xyz, cameraPosition);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCamDist;')
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.a *= 1.0 - smoothstep(${FADE0.toFixed(1)}, ${FADE1.toFixed(1)}, vCamDist);`);
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key()}|fade`;
  return material;
}

/**
 * Shadow geometry for a list of buildings [{ outer: [[x, z], …], base, top }] (outer = wall
 * outline, base = lowest ground under it, top = roof height).
 */
export function buildShadows(list) {
  const pos = [];
  const idx = [];
  const vert = (x, z) => { pos.push(x, ground.heightAt(x, z) + LIFT, z); return pos.length / 3 - 1; };
  for (const { pts, outer: given, base, top } of list) {
    const outer = given || pairsOf(pts);
    const h = top - base;
    if (h < 2 || outer.length < 3) continue;
    const dx = DX * h; const dz = DZ * h;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
    // the band each wall sweeps: a strip of quads from the wall's foot out to the roof's shadow
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i]; const q = outer[(i + 1) % outer.length];
      let a = vert(p[0], p[1]); let b = vert(q[0], q[1]);
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const c = vert(p[0] + dx * t, p[1] + dz * t); const d = vert(q[0] + dx * t, q[1] + dz * t);
        idx.push(a, b, d, a, d, c);
        a = c; b = d;
      }
    }
    // the roof's shadow: the outline, moved
    const contour = outer.map(([x, z]) => new THREE.Vector2(x + dx, z + dz));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
    const s = pos.length / 3;
    for (const v of contour) vert(v.x, v.y);
    for (const [i, j, k] of tris) idx.push(s + i, s + j, s + k);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** The shadows of the buildings near the view, block by block (world.chunks). */
export class Shadows {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.job = null; // { c, i } the block being built, and how far
    this.live = new Set(); // blocks with shadows
    this.nextPlan = 0;
    this.optimized=false;
    this.measure=false;
    this.drawCalls=0;
  }

  setOptimized(value) {
    if(this.optimized===value)return;
    for(const c of this.live)this.drop(c);
    this.job=null; this.nextPlan=0; this.optimized=value;
  }

  /** Every frame. (x, z): the view's centre (blocks are made round it). */
  update(x, z, eye) {
    const w = this.world;
    const now = performance.now();
    if (now > this.nextPlan) {
      this.nextPlan = now + 250;
      for (const c of this.live) if (Math.hypot(c.cx - x, c.cz - z) > DROP) this.drop(c);
      if (!this.job) this.planNext(x, z);
    }
    const t0 = performance.now();
    while (this.job && performance.now() - t0 < BUDGET) this.step();
    const show = !w.buildingsHidden;
    for (const c of this.live) {
      const vis = show && c.meshes.some((m) => m.visible);
      for (const m of c.shadowMeshes) m.visible = vis && (!this.optimized || !shadowFullyFaded(m.geometry.boundingSphere, eye, FADE1));
    }
  }

  /** Start the nearest block without shadows yet (whose buildings are in), if any. */
  planNext(x, z, want = () => true) {
    let best = null; let bestD = MAKE;
    for (const c of this.world.chunks.values()) {
      if (!c.shadowSrc || c.shadowMeshes || !c.flushed || !want(c)) continue;
      const d = Math.hypot(c.cx - x, c.cz - z);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (!best) return false;
    best.shadowMeshes = [];
    this.live.add(best);
    this.job = { c: best, i: 0, compactAt: null };
    return true;
  }

  /** Build the next piece of the current block. */
  step() {
    const { c } = this.job;
    if (!c.shadowSrc) { this.job = null; return; } // its block went back to plain boxes (world.dropDetail)
    if (this.job.compactAt !== null) { this.compactStep(); return; }
    const g = buildShadows(c.shadowSrc.slice(this.job.i, this.job.i + PART));
    this.job.i += PART;
    if (g) {
      c.shadowMeshes.push(this.addMesh(g));
    }
    if (this.job.i >= c.shadowSrc.length) {
      if (this.optimized && c.shadowMeshes.length > 1) this.job.compactAt = 0;
      else this.job = null;
    }
  }

  addMesh(g) {
    const mesh = new THREE.Mesh(g, shadowMaterial());
    mesh.renderOrder = 5;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrixWorld(true);
    mesh.visible = !this.world.buildingsHidden;
    let before=0;
    mesh.onBeforeRender=renderer=>{if(this.measure)before=renderer.info.render.calls;};
    mesh.onAfterRender=renderer=>{if(this.measure)this.drawCalls+=Math.max(0,renderer.info.render.calls-before);};
    this.scene.add(mesh);
    return mesh;
  }

  /** Swap one bounded run of finished pieces atomically. Never hide partial construction,
   * and never hold duplicate merged geometry beyond this step. Large chunks retain several
   * batches to limit transient memory and work per step. */
  compactStep() {
    const job = this.job, meshes = job.c.shadowMeshes;
    const start = job.compactAt;
    const end = shadowBatchEnd(meshes, start);
    if (end - start > 1) {
      const pieces = meshes.slice(start, end);
      const g = joinShadowGeometry(pieces, THREE);
      if (g) {
        const merged = this.addMesh(g);
        merged.visible = pieces.some(m => m.visible);
        meshes.splice(start, pieces.length, merged);
        for (const m of pieces) { this.scene.remove(m); m.geometry.dispose(); }
        job.compactAt = start + 1;
      } else job.compactAt = end;
    } else job.compactAt = end;
    if (job.compactAt >= meshes.length) this.job = null;
  }

  /** Behind the loading screen: at once, every block whose shadows show from the start view. */
  prebuild(x, z, eye) {
    const seen = (c) => Math.hypot(Math.max(0, Math.abs(eye.x - c.cx) - 250), Math.max(0, Math.abs(eye.z - c.cz) - 250), eye.y) < FADE1;
    for (;;) {
      if (!this.job && !this.planNext(x, z, seen)) break;
      while (this.job) this.step();
    }
  }

  drop(c) {
    for (const m of c.shadowMeshes) { this.scene.remove(m); m.geometry.dispose(); }
    c.shadowMeshes = null;
    this.live.delete(c);
    if (this.job?.c === c) this.job = null;
  }
}
