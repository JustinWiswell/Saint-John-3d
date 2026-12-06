// Builds three.js meshes from the compact map file and keeps spatial indexes
// for "nearest road" and "did the car hit a building" queries.
//
// World axes: x = east, z = south (so north is -z), y = up. Units are metres.
// The ground is flat (y = 0) in this version: no terrain yet.
import * as THREE from 'three';

const CHUNK = 500; // metres per side of a mesh chunk

// Flat layers are drawn first, without depth testing, in this order.
// Everything solid sits above y = 0, so it always correctly covers them,
// and the flat layers never flicker against each other.
const LAYERS = {
  ground: { order: -10, color: 0x9fb48a },
  water: { order: -9, color: 0x4f86b5 },
  land: { order: -8, color: 0x9fb48a },
  park: { order: -7, color: 0x86ad6d },
  wood: { order: -7, color: 0x6f9a5c },
  scrub: { order: -7, color: 0x93a970 },
  pitch: { order: -7, color: 0x7fb46a },
  path: { order: -6, color: 0xb9b2a3 },
  road: { order: -5, color: 0x45484e },
  major: { order: -4, color: 0x3b3e44 },
  marking: { order: -3, color: 0xe8c547 },
};

const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link']);
const CENTER_LINE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

const WALL_COLORS = [0xd8cfc0, 0xc9b9a3, 0xb08a74, 0x9c6b57, 0xcfd2d4, 0xe6e1d6, 0xa8a49c, 0xbfae95, 0x8f8f8f, 0xd9c7a8];
const ROOF_COLORS = [0x6b6b6b, 0x5a5550, 0x7a7068, 0x4f5358, 0x8a8580];

/** Growable typed-array geometry accumulator (indexed). */
class GeoBuilder {
  constructor(withColor) {
    this.pos = new Float32Array(3 * 1024);
    this.col = withColor ? new Uint8Array(3 * 1024) : null;
    this.idx = new Uint32Array(3 * 1024);
    this.nv = 0;
    this.ni = 0;
  }
  vert(x, y, z, c) {
    if ((this.nv + 1) * 3 > this.pos.length) {
      this.pos = grow(this.pos);
      if (this.col) this.col = grow(this.col);
    }
    const o = this.nv * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    if (this.col) { this.col[o] = c[0]; this.col[o + 1] = c[1]; this.col[o + 2] = c[2]; }
    return this.nv++;
  }
  tri(a, b, c) {
    if (this.ni + 3 > this.idx.length) this.idx = grow(this.idx);
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
  get empty() { return this.ni === 0; }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    if (this.col) g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, this.nv * 3), 3, true));
    g.setIndex(new THREE.BufferAttribute(this.nv > 65535 ? this.idx.slice(0, this.ni) : Uint16Array.from(this.idx.subarray(0, this.ni)), 1));
    g.computeBoundingSphere();
    return g;
  }
}
function grow(a) {
  const b = new a.constructor(a.length * 2);
  b.set(a);
  return b;
}

const rgb8 = (hex, k = 1) => {
  // vertex colours are stored as linear values
  const c = new THREE.Color(hex);
  return [Math.round(Math.min(1, c.r * k) * 255), Math.round(Math.min(1, c.g * k) * 255), Math.round(Math.min(1, c.b * k) * 255)];
};

/** Decimetre flat array [x,y,x,y,…] (y = north) -> array of [x, z] in metres. */
function toXZ(flat) {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i] / 10, -flat[i + 1] / 10]);
  if (out.length > 2) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

function areaXZ(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function addFlatPolygon(b, outer, holes, y = 0) {
  if (outer.length < 3) return;
  const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
  const holeV = (holes || []).filter((h) => h.length >= 3).map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  let tris;
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, holeV);
  } catch {
    return;
  }
  const all = contour.concat(...holeV);
  const base = b.nv;
  for (const p of all) b.vert(p.x, y, p.y);
  for (const [i, j, k] of tris) b.tri(base + i, base + j, base + k);
}

function chunkKey(x, z) {
  return `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map(); // key -> { cx, cz, meshes: [] }
    this.roadGrid = new Map();
    this.bldGrid = new Map();
    this.gridSize = 40;
    this.materials = {};
    this.buildingMeshes = [];
  }

  material(layer) {
    if (!this.materials[layer]) {
      const m = new THREE.MeshBasicMaterial({ color: LAYERS[layer].color, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
      this.materials[layer] = m;
    }
    return this.materials[layer];
  }

  chunk(x, z, global = false) {
    const k = global ? 'global' : chunkKey(x, z);
    let c = this.chunks.get(k);
    if (!c) {
      const [cx, cz] = global ? [0, 0] : k.split(',').map(Number);
      c = { cx: (cx + 0.5) * CHUNK, cz: (cz + 0.5) * CHUNK, global, builders: {}, meshes: [] };
      this.chunks.set(k, c);
    }
    return c;
  }

  builder(x, z, layer, global = false) {
    const c = this.chunk(x, z, global);
    if (!c.builders[layer]) c.builders[layer] = new GeoBuilder(layer === 'buildings');
    return c.builders[layer];
  }

  /** Build everything. onProgress(fraction, label) lets the UI update between steps. */
  async build(data, onProgress = () => {}) {
    this.data = data;
    this.names = data.names || [];
    const r = data.rect;
    this.rect = { minX: r.minX / 10, maxX: r.maxX / 10, minZ: -r.maxY / 10, maxZ: -r.minY / 10 };
    const tick = () => new Promise((res) => requestAnimationFrame(() => res()));

    // ground
    const R = this.rect;
    const groundGeo = new THREE.PlaneGeometry(R.maxX - R.minX + 4000, R.maxZ - R.minZ + 4000);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, this.material('ground'));
    ground.position.set((R.minX + R.maxX) / 2, 0, (R.minZ + R.maxZ) / 2);
    ground.renderOrder = LAYERS.ground.order;
    this.scene.add(ground);

    onProgress(0.05, 'Water and parks');
    await tick();
    for (const w of data.water || []) this.addArea('water', w);
    for (const w of data.land || []) this.addArea('land', w);
    for (const w of data.green || []) this.addArea(w.c && LAYERS[w.c] ? w.c : 'park', w);

    onProgress(0.15, 'Roads');
    await tick();
    for (const road of data.roads || []) this.addRoad(road);

    const blds = data.buildings || [];
    this.buildings = [];
    for (let i = 0; i < blds.length; i++) {
      this.addBuilding(blds[i], i);
      if (i % 4000 === 3999) {
        onProgress(0.3 + 0.6 * (i / blds.length), `Buildings ${i + 1} of ${blds.length}`);
        await tick();
      }
    }

    onProgress(0.92, 'Uploading to graphics');
    await tick();
    const bMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const c of this.chunks.values()) {
      for (const [layer, b] of Object.entries(c.builders)) {
        if (b.empty) continue;
        const mesh = new THREE.Mesh(b.toGeometry(), layer === 'buildings' ? bMat : this.material(layer));
        if (layer !== 'buildings') mesh.renderOrder = LAYERS[layer].order;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrixWorld(true);
        if (layer === 'buildings') this.buildingMeshes.push(mesh);
        this.scene.add(mesh);
        c.meshes.push(mesh);
      }
      c.builders = null;
    }
    onProgress(1, 'Ready');
  }

  addArea(layer, item) {
    const outer = toXZ(item.p);
    if (outer.length < 3) return;
    const holes = (item.h || []).map(toXZ);
    let cx = 0;
    let cz = 0;
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (const [x, z] of outer) {
      cx += x; cz += z;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    cx /= outer.length;
    cz /= outer.length;
    // big areas (sea, river) are never hidden by distance
    const big = maxX - minX > CHUNK || maxZ - minZ > CHUNK;
    addFlatPolygon(this.builder(cx, cz, layer, big), outer, holes);
  }

  addRoad(road) {
    const f = road.f || 0;
    // Tunnels are drawn as normal streets: the ground is flat, and in the city they
    // are short covered stretches under buildings (which are raised over them).
    const all = toXZ(road.p);
    if (all.length < 2) return;
    if (!(f & 8)) this.indexRoad(road, all);
    const dense = densify(all, 100);
    // split long roads so each piece lands in the chunk it is in
    let piece = [dense[0]];
    let len = 0;
    for (let i = 1; i < dense.length; i++) {
      len += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
      piece.push(dense[i]);
      if (len > 150 && i < dense.length - 1) {
        this.addRoadPiece(road, piece);
        piece = [dense[i]];
        len = 0;
      }
    }
    this.addRoadPiece(road, piece);
  }

  addRoadPiece(road, pts) {
    const f = road.f || 0;
    const drivable = !(f & 8);
    const layer = !drivable ? 'path' : MAJOR.has(road.k) ? 'major' : 'road';
    const hw = road.w / 2;
    const mid = pts[Math.floor(pts.length / 2)];
    const b = this.builder(mid[0], mid[1], layer);
    ribbon(b, pts, hw);
    // round-ish caps so joins and intersections look filled
    disc(b, pts[0], hw);
    disc(b, pts[pts.length - 1], hw);
    for (let i = 1; i < pts.length - 1; i++) {
      if (turnAngle(pts[i - 1], pts[i], pts[i + 1]) > 0.5) disc(b, pts[i], hw);
    }
    if (drivable && CENTER_LINE.has(road.k) && !(f & 1) && road.w >= 6) {
      const solid = MAJOR.has(road.k);
      const m = this.builder(mid[0], mid[1], 'marking');
      if (solid) ribbon(m, pts, 0.12);
      else dashes(m, pts, 0.1, 3, 6);
    }
  }

  indexRoad(road, pts) {
    const g = this.gridSize;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const seg = { ax, az, bx, bz, road };
      const pad = road.w / 2 + 2;
      const x0 = Math.floor((Math.min(ax, bx) - pad) / g);
      const x1 = Math.floor((Math.max(ax, bx) + pad) / g);
      const z0 = Math.floor((Math.min(az, bz) - pad) / g);
      const z1 = Math.floor((Math.max(az, bz) + pad) / g);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const k = `${x},${z}`;
          let list = this.roadGrid.get(k);
          if (!list) this.roadGrid.set(k, (list = []));
          list.push(seg);
        }
      }
    }
  }

  addBuilding(item, index) {
    let outer = toXZ(item.p);
    if (outer.length < 3) return;
    if (areaXZ(outer) > 0) outer.reverse(); // walls face outward
    const holes = (item.h || []).map(toXZ).filter((h) => h.length >= 3).map((h) => (areaXZ(h) < 0 ? h.reverse() : h));
    const bottom = item.m || 0;
    const top = Math.max(bottom + 2, item.z || 8);

    let cx = 0;
    let cz = 0;
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (const [x, z] of outer) {
      cx += x; cz += z;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    cx /= outer.length;
    cz /= outer.length;
    const b = this.builder(cx, cz, 'buildings');
    const hash = (index * 2654435761) >>> 0;
    const wall = rgb8(WALL_COLORS[hash % WALL_COLORS.length]);
    const wallDark = rgb8(WALL_COLORS[hash % WALL_COLORS.length], 0.72);
    const roof = rgb8(ROOF_COLORS[(hash >>> 8) % ROOF_COLORS.length]);

    for (const ring of [outer, ...holes]) {
      const n = ring.length;
      const base = b.nv;
      for (const [x, z] of ring) { b.vert(x, bottom, z, wallDark); b.vert(x, top, z, wall); }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const b0 = base + i * 2;
        const t0 = b0 + 1;
        const b1 = base + j * 2;
        const t1 = b1 + 1;
        b.tri(b0, b1, t1);
        b.tri(b0, t1, t0);
      }
    }
    // roof
    const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const holeV = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holeV); } catch { /* skip roof */ }
    const all = contour.concat(...holeV);
    const rb = b.nv;
    for (const p of all) b.vert(p.x, top, p.y, roof);
    for (const [i, j, k] of tris) {
      const A = all[i]; const B = all[j]; const C = all[k];
      const ny = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
      if (ny > 0) b.tri(rb + i, rb + j, rb + k);
      else b.tri(rb + i, rb + k, rb + j);
    }

    // collision index (outer ring only)
    const flat = new Float32Array(outer.length * 2);
    outer.forEach(([x, z], i) => { flat[i * 2] = x; flat[i * 2 + 1] = z; });
    const bld = { pts: flat, minX, maxX, minZ, maxZ, bottom, top };
    const g = this.gridSize;
    for (let x = Math.floor(minX / g); x <= Math.floor(maxX / g); x++) {
      for (let z = Math.floor(minZ / g); z <= Math.floor(maxZ / g); z++) {
        const k = `${x},${z}`;
        let list = this.bldGrid.get(k);
        if (!list) this.bldGrid.set(k, (list = []));
        list.push(bld);
      }
    }
  }

  /** Nearest drivable road segment to (x, z) within maxDist metres, or null. */
  nearestRoad(x, z, maxDist = 30, servicePenalty = 0) {
    const g = this.gridSize;
    let best = null;
    let bestD = maxDist;
    const r = Math.ceil(maxDist / g);
    const gx = Math.floor(x / g);
    const gz = Math.floor(z / g);
    for (let i = gx - r; i <= gx + r; i++) {
      for (let j = gz - r; j <= gz + r; j++) {
        const list = this.roadGrid.get(`${i},${j}`);
        if (!list) continue;
        for (const s of list) {
          const dx = s.bx - s.ax;
          const dz = s.bz - s.az;
          const len2 = dx * dx + dz * dz || 1e-9;
          let t = ((x - s.ax) * dx + (z - s.az) * dz) / len2;
          t = Math.max(0, Math.min(1, t));
          const px = s.ax + dx * t;
          const pz = s.az + dz * t;
          const d = Math.hypot(x - px, z - pz) + (s.road.k === 'service' ? servicePenalty : 0);
          if (d < bestD) {
            bestD = d;
            const len = Math.sqrt(len2);
            best = { dist: Math.hypot(x - px, z - pz), x: px, z: pz, dirX: dx / len, dirZ: dz / len, road: s.road };
          }
        }
      }
    }
    return best;
  }

  roadName(road) {
    return road && road.n != null ? this.names[road.n] : null;
  }

  /**
   * The building whose roof or wall is at the point a tap hit (x, y, z), or null.
   * Returns { ring: [[x, z], ...], top } for drawing its outline.
   */
  buildingAt(x, y, z) {
    const g = this.gridSize;
    const list = this.bldGrid.get(`${Math.floor(x / g)},${Math.floor(z / g)}`);
    if (!list) return null;
    let best = null;
    let bestScore = Infinity;
    for (const b of list) {
      if (x < b.minX - 1 || x > b.maxX + 1 || z < b.minZ - 1 || z > b.maxZ + 1) continue;
      if (y < b.bottom - 0.5 || y > b.top + 0.5) continue;
      // a roof hit is inside the footprint; a wall hit sits right on its edge
      const edge = pointInPoly(x, z, b.pts) ? 0 : distToPoly(x, z, b.pts);
      if (edge > 0.6) continue;
      const score = edge * 10 + Math.abs(b.top - y);
      if (score < bestScore) { bestScore = score; best = b; }
    }
    if (!best) return null;
    const ring = [];
    for (let i = 0; i < best.pts.length; i += 2) ring.push([best.pts[i], best.pts[i + 1]]);
    return { ring, top: best.top };
  }

  /** True if a circle at (x, z) with the given radius overlaps a building footprint. */
  hitsBuilding(x, z, radius) {
    const g = this.gridSize;
    const list = this.bldGrid.get(`${Math.floor(x / g)},${Math.floor(z / g)}`);
    if (!list) return false;
    for (const b of list) {
      if (b.bottom > 2.5) continue; // raised parts (overhangs, skywalks) don't block the street
      if (x < b.minX - radius || x > b.maxX + radius || z < b.minZ - radius || z > b.maxZ + radius) continue;
      if (pointInPoly(x, z, b.pts) || distToPoly(x, z, b.pts) < radius) return true;
    }
    return false;
  }

  /** Show only chunks near the given point. */
  updateVisibility(x, z, maxDist) {
    const lim = maxDist + CHUNK * 0.75;
    for (const c of this.chunks.values()) {
      if (c.global) continue;
      const vis = Math.hypot(c.cx - x, c.cz - z) < lim;
      for (const m of c.meshes) m.visible = vis;
    }
  }
}

/** Insert points so no segment is longer than maxLen metres. */
function densify(pts, maxLen) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen);
    for (let k = 1; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    out.push(pts[i]);
  }
  return out;
}

function turnAngle(a, b, c) {
  const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = Math.abs(a2 - a1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

function ribbon(b, pts, hw, y = 0) {
  const n = pts.length;
  const base = b.nv;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let n1x = 0; let n1z = 0; let n2x = 0; let n2z = 0;
    if (i > 0) { const dx = p[0] - prev[0]; const dz = p[1] - prev[1]; const l = Math.hypot(dx, dz) || 1; n1x = -dz / l; n1z = dx / l; }
    if (i < n - 1) { const dx = next[0] - p[0]; const dz = next[1] - p[1]; const l = Math.hypot(dx, dz) || 1; n2x = -dz / l; n2z = dx / l; }
    if (i === 0) { n1x = n2x; n1z = n2z; }
    if (i === n - 1) { n2x = n1x; n2z = n1z; }
    let mx = n1x + n2x;
    let mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = mx * n1x + mz * n1z;
    const scale = Math.min(2.5, 1 / Math.max(cos, 0.4));
    b.vert(p[0] + mx * hw * scale, y, p[1] + mz * hw * scale);
    b.vert(p[0] - mx * hw * scale, y, p[1] - mz * hw * scale);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    b.tri(a, a + 1, a + 3);
    b.tri(a, a + 3, a + 2);
  }
}

function disc(b, p, r, y = 0, seg = 10) {
  const c = b.vert(p[0], y, p[1]);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    b.vert(p[0] + Math.cos(a) * r, y, p[1] + Math.sin(a) * r);
  }
  for (let i = 0; i < seg; i++) b.tri(c, c + 1 + i, c + 1 + ((i + 1) % seg));
}

function dashes(b, pts, hw, on, off) {
  let phase = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    let s = 0;
    while (s < len) {
      const period = on + off;
      const inDash = phase < on;
      const step = Math.min(len - s, inDash ? on - phase : period - phase);
      if (inDash && step > 0.05) {
        const x0 = ax + ux * s; const z0 = az + uz * s;
        const x1 = ax + ux * (s + step); const z1 = az + uz * (s + step);
        const v = b.vert(x0 - uz * hw, 0, z0 + ux * hw);
        b.vert(x0 + uz * hw, 0, z0 - ux * hw);
        b.vert(x1 - uz * hw, 0, z1 + ux * hw);
        b.vert(x1 + uz * hw, 0, z1 - ux * hw);
        b.tri(v, v + 1, v + 3);
        b.tri(v, v + 3, v + 2);
      }
      s += step;
      phase = (phase + step) % period;
    }
  }
}

function pointInPoly(x, z, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]; const zi = pts[i * 2 + 1];
    const xj = pts[j * 2]; const zj = pts[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToPoly(x, z, pts) {
  let best = Infinity;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = pts[j * 2]; const az = pts[j * 2 + 1];
    const bx = pts[i * 2]; const bz = pts[i * 2 + 1];
    const dx = bx - ax; const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}
