import {onPlaza} from './market-plaza.js';
// Trees for the natural look: low-poly crowns scattered through the mapped woods, parks and scrub
// (OpenStreetMap areas, map.json "green"), made only in blocks near the view. Woods get a mix of
// spruce/fir cones and leafy crowns (Saint John's mixed Acadian forest), parks get scattered
// leafy trees. Kept clear of roads, buildings and the shore.
//
// Level of detail, tied to distance only (nothing grows or fades over time): each tree has a random
// rank (0..1), and the shader draws a tree only while its rank is under the share wanted at its
// distance from the camera (all of them close by, a quarter further out, none past about
// 1.6 km), shrinking it just before it goes. So the woods thin out with distance the way fog
// thickens, and change only as the camera moves. Blocks are made out of sight, beyond where trees
// are drawn (and the ones near the start view behind the loading screen), so none pop in.
// Every tree of one kind in one block is one instanced mesh: two draw calls.
import * as THREE from 'three';
import { PC } from './pc-look.js';
import { ground } from './ground.js';

const CELL = 500; // metres per block of trees
const MAKE = 2300; // make blocks this close to the view's centre (beyond where trees are drawn)
const DROP = 2900; // drop them past this
const FULL = 500; // every tree within this distance of the camera…
const THIN = 1200; // …down to MIN_SHARE of them by here…
const MIN_SHARE = 0.25;
const GONE = 1650; // …and none by here
const SOFT = 0.12; // rank band over which a tree shrinks away
const BUDGET = 3; // ms of tree building per frame
/** The share of trees drawn at distance d from the camera (the shader has the same sum). */
function shareAt(d) {
  if (d <= FULL) return 1;
  if (d <= THIN) return 1 - ((d - FULL) / (THIN - FULL)) * (1 - MIN_SHARE);
  return d >= GONE ? 0 : MIN_SHARE * (1 - (d - THIN) / (GONE - THIN));
}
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

/** The same shape with each corner stored once (positions only). */
function mergeCorners(geo) {
  const p = geo.attributes.position;
  const keys = new Map(); const pos = []; const idx = [];
  const ix = geo.index;
  const n = ix ? ix.count : p.count;
  for (let k = 0; k < n; k++) {
    const v = ix ? ix.getX(k) : k;
    const key = `${p.getX(v).toFixed(4)},${p.getY(v).toFixed(4)},${p.getZ(v).toFixed(4)}`;
    let i = keys.get(key);
    if (i == null) { i = pos.length / 3; keys.set(key, i); pos.push(p.getX(v), p.getY(v), p.getZ(v)); }
    idx.push(i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0), 3)); // flat shading ignores it
  g.setIndex(idx);
  return g;
}

/**
 * A crown with a trunk under it, as one shape (no extra draw call): the trunk is a thin
 * four-sided post from `down` below the crown's base up into the crown, marked by a `bark`
 * attribute (1) so the shader paints it brown instead of the tree's green. Sizes are in the
 * crown's own units (the instance scale stretches both alike).
 */
function withTrunk(crown, r, down, up) {
  const c = crown.attributes.position;
  const pos = Array.from(c.array);
  const idx = Array.from(crown.index.array);
  const bark = new Array(c.count).fill(0);
  const s = pos.length / 3;
  for (const y of [-down, up]) for (const [x, z] of [[-r, -r], [r, -r], [r, r], [-r, r]]) { pos.push(x, y, z); bark.push(1); }
  for (let k = 0; k < 4; k++) {
    const a = s + k; const b = s + ((k + 1) % 4); const c2 = s + 4 + ((k + 1) % 4); const d = s + 4 + k;
    idx.push(a, c2, b, a, d, c2); // outward faces
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0), 3)); // flat shading ignores it
  g.setAttribute('bark', new THREE.Float32BufferAttribute(bark, 1));
  g.setIndex(idx);
  return g;
}

function crownGeometries() {
  // leafy: a rough ball; spruce: a five-sided cone, each with its base at y = 0
  // indexed (shared corners: 12 and 6 per tree), shaded flat by the material; each with a trunk
  // reaching down to the ground (leafy crowns sit 1.5-3 m up, cones 1.2 m: see makeCell)
  const ball = mergeCorners(new THREE.IcosahedronGeometry(1, 0));
  ball.translate(0, 1, 0);
  const leafy = withTrunk(ball, 0.035, 1.15, 0.6);
  const cone = mergeCorners(new THREE.ConeGeometry(1, 1, 5, 1, true));
  cone.translate(0, 0.5, 0);
  const spruce = withTrunk(cone, 0.045, 0.16, 0.25);
  return { leafy, spruce };
}

export class Trees {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.areas = null;
    this.cells = new Map(); // key -> { cx, cz, meshes }
    this.job = null; // the block being made: { key, gen (a generator) }
    this.nextPlan = 0;
    this.geo = crownGeometries();
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float rank;\nattribute float bark;\nvarying float vBark;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vBark = bark;
          {
            vec3 at = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float d = distance(at, cameraPosition);
            float share = d <= ${FULL.toFixed(1)} ? 1.0
              : d <= ${THIN.toFixed(1)} ? 1.0 - (d - ${FULL.toFixed(1)}) / ${(THIN - FULL).toFixed(1)} * ${(1 - MIN_SHARE).toFixed(3)}
              : max(0.0, ${MIN_SHARE.toFixed(3)} * (1.0 - (d - ${THIN.toFixed(1)}) / ${(GONE - THIN).toFixed(1)}));
            transformed *= clamp((share - rank) / ${SOFT.toFixed(2)}, 0.0, 1.0);
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBark;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vBark > 0.5) diffuseColor.rgb = vec3(0.1, 0.07, 0.045); // the trunk: bark, not leaves');
    };
    mat.customProgramCacheKey = () => 'trees-lod-trunk';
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
   * Every frame. (x, z): the view's centre (blocks are made round it); eye: the camera. Trees
   * are hidden while the buildings are (the tax layer).
   */
  update(x, z, eye) {
    if (!this.areas) return;
    const hidden = !!this.world.buildingsHidden;
    const now = performance.now();
    if (now > this.nextPlan) {
      this.nextPlan = now + 250;
      for (const [k, c] of this.cells) {
        if (Math.hypot(c.cx - x, c.cz - z) > DROP) {
          for (const m of c.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
          this.cells.delete(k);
          if (this.job?.key === k) this.job = null;
        }
      }
      // no new blocks while zoomed far out (no trees are drawn up there anyway)
      if (!this.job && eye.distanceTo({ x, y: eye.y, z }) < 2500) this.planNext(x, z);
    }
    // make the current block, a little each frame
    if (this.job) {
      const t0 = performance.now();
      while (performance.now() - t0 < BUDGET) {
        if (this.job.gen.next().done) { this.job = null; break; }
      }
    }
    this.fit(eye, hidden);
  }

  /** Start the nearest block not made yet (whose buildings are in), if any. */
  planNext(x, z, want = () => true) {
    let best = null; let bestD = MAKE;
    const r = Math.ceil(MAKE / CELL);
    const ci = Math.floor(x / CELL); const cj = Math.floor(z / CELL);
    for (let i = ci - r; i <= ci + r; i++) {
      for (let j = cj - r; j <= cj + r; j++) {
        const k = `${i},${j}`;
        if (this.cells.has(k) || !this.byCell.has(k)) continue;
        const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
        const cx = (i + 0.5) * CELL; const cz = (j + 0.5) * CELL;
        if (d < bestD && want(cx, cz) && this.world.builtNear(cx, cz, CELL)) { bestD = d; best = [i, j, k]; }
      }
    }
    if (!best) return false;
    const [i, j, k] = best;
    const cell = { cx: (i + 0.5) * CELL, cz: (j + 0.5) * CELL, meshes: [] };
    this.cells.set(k, cell);
    this.job = { key: k, gen: this.makeCell(i, j, k, cell) };
    return true;
  }

  /** Draw only as many trees of each block as its nearest corner could show (the rest are hidden by the shader anyway). */
  fit(eye, hidden) {
    const h = Math.max(0, eye.y - ground.heightAt(eye.x, eye.z));
    for (const c of this.cells.values()) {
      const dx = Math.max(0, Math.abs(eye.x - c.cx) - CELL / 2);
      const dz = Math.max(0, Math.abs(eye.z - c.cz) - CELL / 2);
      const share = hidden ? 0 : shareAt(Math.hypot(dx, dz, h * 0.9));
      for (const m of c.meshes) {
        m.count = Math.min(m.userData.n, Math.ceil(share * m.userData.n));
        m.visible = m.count > 0;
      }
    }
  }

  /** Behind the loading screen: make at once every block that shows trees from the start view. */
  prebuild(x, z, eye) {
    if (!this.areas) return;
    const h = Math.max(0, eye.y - ground.heightAt(eye.x, eye.z));
    const seen = (cx, cz) => shareAt(Math.hypot(Math.max(0, Math.abs(eye.x - cx) - CELL / 2), Math.max(0, Math.abs(eye.z - cz) - CELL / 2), h * 0.9)) > 0;
    for (;;) {
      if (!this.job && !this.planNext(x, z, seen)) break;
      while (!this.job.gen.next().done);
      this.job = null;
    }
    this.fit(eye, !!this.world.buildingsHidden);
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
          if ((this.world.plazaSites?.size && onPlaza(px,pz)) || !pointInFlat(px, pz, a.ring)) continue;
          // Keep the BGC court and its hoop clear of procedural park trees.
          if (px > 588 && px < 603 && pz > -971 && pz < -953) continue;
          if (this.world.hitsBuilding(px, pz, 4) || this.offStreet(px, pz)) continue;
          if (ground.levelAt(px, pz) != null) continue; // not on the wharves' concrete decks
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
          if (PC.on) colour.setHSL(0, 0, 0.5 + shade * 0.08); // PeopleCity: trees in light grey (planning drawings)
        } else {
          const w = 3.4 + size * 2.6;
          dummy.position.set(px, y + 1.5 + size * 1.5, pz);
          dummy.scale.set(w, w * 0.8, w);
          colour.setHSL(0.24 + shade * 0.1, 0.42, 0.2 + shade * 0.09);
          if (PC.on) colour.setHSL(0, 0, 0.55 + shade * 0.08);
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
      this.scene.add(mesh);
      cell.meshes.push(mesh);
    };
    add(leafy, this.geo.leafy, 'leafy');
    yield;
    add(spruce, this.geo.spruce, 'spruce');
  }

  /**
   * Whether a tree here would stand in a street: within 3 m of the road's mapped edge, on a
   * municipal sidewalk, or between a road and its sidewalk (a wide street such as King Street
   * is paved well past its mapped width).
   */
  offStreet(x, z) {
    const hit = this.world.nearestRoad(x, z, 30);
    if (hit && hit.dist < Math.max(7, hit.road.w / 2 + 3)) return true;
    const walk = this.world.onSidewalk;
    if (!walk) return false;
    if (walk(x, z, 1.5)) return true;
    // between the road and its sidewalk is still the street (wide uptown carriageways)
    if (!hit || hit.dist > 30 || hit.dist < 0.1) return false;
    const ux = (x - hit.x) / hit.dist; const uz = (z - hit.z) / hit.dist;
    for (let d = 1; d <= 8; d += 1) if (walk(x + ux * d, z + uz * d, 0)) return true;
    return false;
  }

  /** Number of trees drawn now (for checks). */
  get count() {
    let n = 0;
    for (const c of this.cells.values()) for (const m of c.meshes) if (m.visible) n += m.count;
    return n;
  }
}
