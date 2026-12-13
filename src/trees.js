// Trees for the natural look: low-poly crowns scattered through the mapped woods, parks and scrub
// (OpenStreetMap areas, map.json "green"), made only in blocks near the camera like the doors
// and porches. Woods get a mix of spruce/fir cones and leafy crowns (Saint John's mixed Acadian
// forest), parks get scattered leafy trees. Kept clear of roads and buildings.
//
// Every tree of one kind in one block is a single instanced mesh, so a block of trees is two
// draw calls; crowns have 5 to 20 triangles.
import * as THREE from 'three';
import { ground } from './ground.js';

const CELL = 500; // metres per block of trees
const NEAR = 1150; // make blocks this close to the view's centre
const FAR = 1700; // drop them past this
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
  // leafy: a squashed octahedron; spruce: a five-sided cone, each with its base at y = 0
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
    this.areas = null; // [{ kind, ring (flat x, z), minX, maxX, minZ, maxZ }]
    this.cells = new Map(); // key -> { meshes }
    this.geo = crownGeometries();
    this.mat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.visible = true;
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

  setVisible(v) {
    this.visible = v;
    for (const c of this.cells.values()) for (const m of c.meshes) m.visible = v;
  }

  /** Make the blocks near (x, z), nearest first, one per call (so a frame never stalls). */
  update(x, z, show) {
    if (!this.areas) return;
    for (const [k, c] of this.cells) {
      if (Math.hypot(c.cx - x, c.cz - z) > FAR) {
        for (const m of c.meshes) { this.scene.remove(m); m.dispose?.(); }
        this.cells.delete(k);
      }
    }
    if (!show) return;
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
    if (best) this.makeCell(...best);
  }

  makeCell(i, j, key) {
    const x0 = i * CELL; const z0 = j * CELL;
    const cell = { cx: x0 + CELL / 2, cz: z0 + CELL / 2, meshes: [] };
    this.cells.set(key, cell);
    let seed = ((i * 73856093) ^ (j * 19349663)) >>> 0 || 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const leafy = []; const spruce = [];
    for (const a of this.byCell.get(key)) {
      const ax0 = Math.max(x0, a.minX); const ax1 = Math.min(x0 + CELL, a.maxX);
      const az0 = Math.max(z0, a.minZ); const az1 = Math.min(z0 + CELL, a.maxZ);
      if (ax1 <= ax0 || az1 <= az0) continue;
      // a jittered grid, so trees are spread out but not in rows
      const step = Math.sqrt(DENSITY[a.kind]);
      for (let gz = Math.ceil(az0 / step) * step; gz < az1; gz += step) {
        for (let gx = Math.ceil(ax0 / step) * step; gx < ax1; gx += step) {
          if (leafy.length + spruce.length >= MAX_PER_CELL) break;
          const px = gx + (rnd() - 0.5) * step * 0.9;
          const pz = gz + (rnd() - 0.5) * step * 0.9;
          const pick = rnd(); const size = rnd(); const shade = rnd();
          if (!pointInFlat(px, pz, a.ring)) continue;
          if (this.world.hitsBuilding(px, pz, 4) || this.world.nearestRoad(px, pz, 7)) continue;
          const y = ground.heightAt(px, pz);
          if (y < 4) continue; // not on the shore or the mud
          const conifer = a.kind === 'wood' ? pick < 0.45 : a.kind === 'scrub' ? pick < 0.3 : pick < 0.15;
          (conifer ? spruce : leafy).push([px, y, pz, size, shade]);
        }
      }
    }
    const dummy = new THREE.Object3D();
    const colour = new THREE.Color();
    const add = (list, geo, kind) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geo, this.mat, list.length);
      list.forEach(([px, y, pz, size, shade], n) => {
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
      mesh.computeBoundingSphere();
      mesh.visible = this.visible;
      this.scene.add(mesh);
      cell.meshes.push(mesh);
    };
    add(leafy, this.geo.leafy, 'leafy');
    add(spruce, this.geo.spruce, 'spruce');
  }

  /** Number of trees standing now (for checks). */
  get count() {
    let n = 0;
    for (const c of this.cells.values()) for (const m of c.meshes) n += m.count;
    return n;
  }
}
