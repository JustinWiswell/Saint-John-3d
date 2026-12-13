// Trees for the natural look: low-poly crowns scattered through the mapped woods, parks and scrub
// (OpenStreetMap areas, map.json "green"), made only in blocks near the view. Woods get a mix of
// spruce/fir cones and leafy crowns (Saint John's mixed Acadian forest), parks get scattered
// leafy trees. Kept clear of roads, buildings and the shore.
//
// Level of detail: each tree of a block gets a random rank (0..1) and the block's trees are stored
// in rank order, so drawing only the first part of the list thins the whole block evenly. A
// block's share of trees eases toward a target: all of them in blocks close to the camera, a
// quarter further out, fewer when zoomed out. Trees near the cut-off are drawn smaller by the
// shader, so they grow in and shrink away smoothly instead of popping, and a new block grows in
// from nothing. Blocks are made a little at a time (a small time budget per frame), so a frame
// never stalls. Every tree of one kind in one block is one instanced mesh: two draw calls.
import * as THREE from 'three';
import { ground } from './ground.js';

const CELL = 500; // metres per block of trees
const NEAR = 1150; // make blocks this close to the view's centre
const FAR = 1700; // drop them past this
const FULL = 550; // every tree in blocks within this distance of the camera…
const THIN = 1400; // …down to MIN_SHARE of them by here
const MIN_SHARE = 0.25;
const SOFT = 0.12; // rank band over which trees grow in at the cut-off
const BUDGET = 3; // ms of tree building per frame
// metres² of area per tree
const DENSITY = { wood: 100, scrub: 380, park: 600 };
const MAX_PER_CELL = 6000;

function pointInFlat(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]; const zi = ring[i + 1]; const xj = ring[j]; const zj = ring[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function crownGeometries() {
  // leafy: a rough ball; spruce: a five-sided cone, each with its base at y = 0
  const leafy = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  leafy.translate(0, 1, 0);
  leafy.computeVertexNormals();
  const spruce = new THREE.ConeGeometry(1, 1, 5, 1, true).toNonIndexed();
  spruce.translate(0, 0.5, 0);
  spruce.computeVertexNormals();
  return { leafy, spruce };
}

export class Trees {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.areas = null;
    this.cells = new Map(); // key -> { cx, cz, meshes, share }
    this.job = null; // the block being made: { key, gen (a generator) }
    this.nextPlan = 0;
    this.geo = crownGeometries();
    // the share of a block's trees drawn now, set per block just before it is drawn
    this.uShare = { value: 1 };
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.share = this.uShare;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float rank;\nuniform float share;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed *= clamp((share - rank) / ${SOFT.toFixed(2)}, 0.0, 1.0);`);
    };
    mat.customProgramCacheKey = () => 'trees-lod';
    this.mat = mat;
  }

  /** map.json "green" areas (decimetre flat [x, y north, …]) once the map is in. */
  setAreas(green = []) {
    this.areas = [];
    this.byCell = new Map();
    for (const a of green) {
      const kind = a.c;
      if (!DENSITY[kind]) continue;
      const ring = new Float32Array(a.p.length);
      let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
      for (let i = 0; i < a.p.length; i += 2) {
        const x = a.p[i] / 10; const z = -a.p[i + 1] / 10;
        ring[i] = x; ring[i + 1] = z;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const area = { kind, ring, minX, maxX, minZ, maxZ };
      this.areas.push(area);
      for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
        for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
          const k = `${i},${j}`;
          if (!this.byCell.has(k)) this.byCell.set(k, []);
          this.byCell.get(k).push(area);
        }
      }
    }
  }

  /**
   * Every frame. (x, z): the view's centre (blocks are made round it); show: trees wanted at all
   * (zoomed in close enough); eye: the camera's position (blocks thin out with distance from it).
   */
  update(x, z, show, dt, eye) {
    if (!this.areas) return;
    show = show && !this.world.buildingsHidden;
    const now = performance.now();
    if (now > this.nextPlan) {
      this.nextPlan = now + 250;
      for (const [k, c] of this.cells) {
        if (Math.hypot(c.cx - x, c.cz - z) > FAR) {
          for (const m of c.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
          this.cells.delete(k);
          if (this.job?.key === k) this.job = null;
        }
      }
      if (!this.job && show) {
        let best = null; let bestD = NEAR;
        const r = Math.ceil(NEAR / CELL);
        const ci = Math.floor(x / CELL); const cj = Math.floor(z / CELL);
        for (let i = ci - r; i <= ci + r; i++) {
          for (let j = cj - r; j <= cj + r; j++) {
            const k = `${i},${j}`;
            if (this.cells.has(k) || !this.byCell.has(k)) continue;
            const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
            if (d < bestD) { bestD = d; best = [i, j, k]; }
          }
        }
        if (best) {
          const [i, j, k] = best;
          const cell = { cx: (i + 0.5) * CELL, cz: (j + 0.5) * CELL, meshes: [], share: 0 };
          this.cells.set(k, cell);
          this.job = { key: k, gen: this.makeCell(i, j, k, cell) };
        }
      }
    }
    // make the current block, a little each frame
    if (this.job) {
      const t0 = performance.now();
      while (performance.now() - t0 < BUDGET) {
        if (this.job.gen.next().done) { this.job = null; break; }
      }
    }
    // each block's share eases toward its target: trees grow in and thin out smoothly
    for (const c of this.cells.values()) {
      // distance from the camera to the block's nearest edge (and down to the ground)
      const dx = Math.max(0, Math.abs(eye.x - c.cx) - CELL / 2);
      const dz = Math.max(0, Math.abs(eye.z - c.cz) - CELL / 2);
      const d = Math.hypot(dx, dz, Math.max(0, eye.y - ground.heightAt(eye.x, eye.z)));
      const near = d <= FULL ? 1 : d >= THIN ? MIN_SHARE : 1 - ((d - FULL) / (THIN - FULL)) * (1 - MIN_SHARE);
      const target = show ? near : 0;
      c.share += Math.max(-dt * 1.5, Math.min(dt * 0.8, target - c.share));
      for (const m of c.meshes) {
        m.count = Math.min(m.userData.n, Math.ceil(c.share * m.userData.n));
        m.visible = m.count > 0;
      }
    }
  }

  /** Make one block of trees (a generator: it pauses now and then so a frame never stalls). */
  * makeCell(i, j, key, cell) {
    const x0 = i * CELL; const z0 = j * CELL;
    let seed = ((i * 73856093) ^ (j * 19349663)) >>> 0 || 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const leafy = []; const spruce = [];
    let tested = 0;
    for (const a of this.byCell.get(key)) {
      const ax0 = Math.max(x0, a.minX); const ax1 = Math.min(x0 + CELL, a.maxX);
      const az0 = Math.max(z0, a.minZ); const az1 = Math.min(z0 + CELL, a.maxZ);
      if (ax1 <= ax0 || az1 <= az0) continue;
      // a jittered grid, so trees are spread out but not in rows
      const step = Math.sqrt(DENSITY[a.kind]);
      for (let gz = Math.ceil(az0 / step) * step; gz < az1; gz += step) {
        for (let gx = Math.ceil(ax0 / step) * step; gx < ax1; gx += step) {
          if (leafy.length + spruce.length >= MAX_PER_CELL) break;
          if (++tested % 150 === 0) yield;
          const px = gx + (rnd() - 0.5) * step * 0.9;
          const pz = gz + (rnd() - 0.5) * step * 0.9;
          const pick = rnd(); const size = rnd(); const shade = rnd(); const rank = rnd();
          if (!pointInFlat(px, pz, a.ring)) continue;
          if (this.world.hitsBuilding(px, pz, 4) || this.world.nearestRoad(px, pz, 7)) continue;
          const y = ground.heightAt(px, pz);
          if (y < 4) continue; // not on the shore or the mud
          const conifer = a.kind === 'wood' ? pick < 0.45 : a.kind === 'scrub' ? pick < 0.3 : pick < 0.15;
          (conifer ? spruce : leafy).push([px, y, pz, size, shade, rank]);
        }
      }
    }
    yield;
    const dummy = new THREE.Object3D();
    const colour = new THREE.Color();
    const add = (list, geo, kind) => {
      if (!list.length) return;
      list.sort((p, q) => p[5] - q[5]); // rank order: the first part of the list is an even thinning
      const g = geo.clone(); // this block's own copy, carrying its trees' ranks
      const rank = new Float32Array(list.length);
      const mesh = new THREE.InstancedMesh(g, this.mat, list.length);
      list.forEach(([px, y, pz, size, shade, r], n) => {
        rank[n] = r;
        if (kind === 'spruce') {
          const h = 9 + size * 9;
          dummy.position.set(px, y + 1.2, pz);
          dummy.scale.set(h * 0.3, h, h * 0.3);
          colour.setHSL(0.38 + shade * 0.05, 0.35, 0.14 + shade * 0.06);
        } else {
          const w = 3.4 + size * 2.6;
          dummy.position.set(px, y + 1.5 + size * 1.5, pz);
          dummy.scale.set(w, w * 0.8, w);
          colour.setHSL(0.24 + shade * 0.1, 0.42, 0.2 + shade * 0.09);
        }
        dummy.rotation.y = shade * 6.28;
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
        mesh.setColorAt(n, colour);
      });
      g.setAttribute('rank', new THREE.InstancedBufferAttribute(rank, 1));
      mesh.userData.n = list.length;
      mesh.computeBoundingSphere();
      mesh.count = 0;
      mesh.visible = false;
      // this block's share, on the shared material just before it is drawn
      mesh.onBeforeRender = (r, s, cam, geom, mat) => { this.uShare.value = cell.share; mat.uniformsNeedUpdate = true; };
      this.scene.add(mesh);
      cell.meshes.push(mesh);
    };
    add(leafy, this.geo.leafy, 'leafy');
    yield;
    add(spruce, this.geo.spruce, 'spruce');
  }

  /** Number of trees drawn now (for checks). */
  get count() {
    let n = 0;
    for (const c of this.cells.values()) for (const m of c.meshes) if (m.visible) n += m.count;
    return n;
  }
}
