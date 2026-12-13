// Building shadows painted on the ground, for the natural look.
//
// A real shadow map would redraw a million building triangles from the sun every time the view
// moves, too much for a phone. The sun here never moves, so each building's shadow is worked out
// once, as flat shapes laid on the ground: its outline pushed away from the sun by its height,
// plus the band each wall sweeps on the way. Pieces overlap, so they are drawn through the
// stencil buffer: each screen pixel is darkened once, however many pieces cover it. Shadows are
// made only for blocks near the camera (like the doors and porches) and dropped further away.
// A block is built a few dozen buildings at a time within a small time budget per frame (no
// stutter), and its shadows fade in over about half a second instead of popping.
import * as THREE from 'three';
import { ground, onGround } from './ground.js';
import { SUN } from './look.js';

const OPACITY = 0.36;
const PART = 40; // buildings per piece of a block's shadows
const BUDGET = 3; // ms of shadow building per frame
const NEAR = 1900; // make blocks this close to the view's centre
const FAR = 2600; // drop them past this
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
  for (const { outer, base, top } of list) {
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
  }

  /** Every frame: pick the next block now and then, build a little, fade blocks in and out. */
  update(x, z, show, dt) {
    const w = this.world;
    if (w.buildingsLoading) return;
    show = show && !w.buildingsHidden;
    const now = performance.now();
    if (now > this.nextPlan) {
      this.nextPlan = now + 250;
      for (const c of this.live) {
        if (Math.hypot(c.cx - x, c.cz - z) > FAR) this.drop(c);
      }
      if (!this.job && show) {
        let best = null; let bestD = NEAR;
        for (const c of w.chunks.values()) {
          if (!c.shadowSrc || c.shadowMeshes) continue;
          const d = Math.hypot(c.cx - x, c.cz - z);
          if (d < bestD) { bestD = d; best = c; }
        }
        if (best) {
          best.shadowMeshes = [];
          best.shadowFade = 0;
          this.live.add(best);
          this.job = { c: best, i: 0 };
        }
      }
    }
    // build within the budget
    const t0 = performance.now();
    while (this.job && performance.now() - t0 < BUDGET) {
      const { c } = this.job;
      const g = buildShadows(c.shadowSrc.slice(this.job.i, this.job.i + PART));
      this.job.i += PART;
      if (g) {
        const mesh = new THREE.Mesh(g, shadowMaterial());
        mesh.renderOrder = 5;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrixWorld(true);
        // each block's own fade, on the shared material just before it is drawn
        mesh.onBeforeRender = (r, s, cam, geo, mat) => { mat.opacity = OPACITY * c.shadowFade; mat.uniformsNeedUpdate = true; };
        this.scene.add(mesh);
        c.shadowMeshes.push(mesh);
      }
      if (this.job.i >= c.shadowSrc.length) this.job = null;
    }
    // fade in (about half a second) while wanted, out when not
    for (const c of this.live) {
      const want = show && c.meshes.some((m) => m.visible) ? 1 : 0;
      c.shadowFade += Math.max(-dt * 3, Math.min(dt * 2, want - c.shadowFade));
      for (const m of c.shadowMeshes) m.visible = c.shadowFade > 0.01;
    }
  }

  drop(c) {
    for (const m of c.shadowMeshes) { this.scene.remove(m); m.geometry.dispose(); }
    c.shadowMeshes = null;
    this.live.delete(c);
    if (this.job?.c === c) this.job = null;
  }
}
