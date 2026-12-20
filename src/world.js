import {mirrorLayer} from './slip-reflection.js';
import {splitSlip,waterline} from './slip-water.js';
import {marketArch,marketLane,marketBuildings,civicSite,civicBuilding,clubGrounds,clubGarden} from './civic-landmarks.js';
import {villageBuildings,villageStack,villageDetails,villageHeight} from './container-village.js';
import {church,germainSite} from './germain.js';
import {plantingMesh,warmPlanting,quayMaterial,quayV} from './market-materials.js';
import {shore,rockGarden,coping} from './market-shore.js';
import {nearbySite,backdrop} from './market-blocks.js';
import {plazaUV,gatheringSpaceOverrides} from './market-plaza.js';
import {stage,plazaDetails,gardenDetails,planting} from './waterfront.js';
import {landmarkFor,bandstand,market} from './landmarks.js';
import {grade} from './street-fit.js';
// Builds three.js meshes from the compact map file and keeps spatial indexes
// for "nearest road" and "did the car hit a building" queries.
//
// World axes: x = east, z = south (so north is -z), y = up. Units are metres.
// The ground has real heights (see ground.js); water lies flat at its own level (the sea at 0).
import * as THREE from 'three';
import { pavement, finishPaving, CURB_PROFILED } from './sidewalks.js';
export const sidewalkURL = new URL('./sidewalk-data.json', import.meta.url);
import { smoothRun, waterRuns } from './wharf.js';
import { gpuOnly, uploadNow } from './gpu-only.js';
import { pairsOf } from './packed.js';
import { ground, onGround, decksFromData, onOtherLine, shadeSlope } from './ground.js';
import { joinBridgeWays } from './road-join.js';
import { blocks, lattice } from './terrain-tiers.js';
import { TILE, PER as FINE_PER, SIDE as FINE_SIDE } from './terrain-fine.js';
import { addKitBuilding, kitMaterial, orientedBox } from './building-kit.js';
import { buildingLook, canopyGrain, groundGrain, waterLook } from './look.js';
import { addHouseDetails } from './building-details.js';
import { elevationPlan } from './uptown.js';
import { coreAreas, coreAt, styleFor } from './building-style.js';
import mapConfig from '../map.config.json';
import { junctionBoxes, inBox, outsideRuns, smoothBox, triangles, INSET } from './junction-paving.js';

import { staticBatchKey, staticBatchVisible, staticBatchFor } from './static-batch.js';

const CHUNK = 500; // metres per side of a mesh chunk

const ASPHALT = 0x45484e;

// The ground is drawn first. The layers lying on it (water, parks, roads...) follow in this
// order, tested against the ground but not against each other, so they never flicker into the
// ground or into each other, and hills still hide what is behind them. Each is lifted a little
// and pulled towards the camera (onGround) so it stays on top of the ground under it.
const LAYERS = {
  terrain: { order: -11, color: 0x9fb48a },
  ground: { order: -12, color: 0x9fb48a },
  water: { order: -9, color: 0x4f86b5 },
  slip: { order: -9, color: 0x4f86b5 },
  slipFlat: { order: -9, color: 0x4f86b5 },
  tide: { order: -9, color: 0x4f86b5 }, // the harbour and everything below the falls: rises and falls with the tide
  land: { order: -8, color: 0x93b277 },
  park: { order: -7, color: 0x86ad6d },
  wood: { order: -7, color: 0x6f9a5c },
  scrub: { order: -7, color: 0x93a970 },
  pitch: { order: -7, color: 0x7fb46a },
  // one smooth road surface where several streets meet (src/junction-paving.js): under the
  // sidewalks, which draw over it
  pave: { order: -5.8, color: ASPHALT },
  // Harbour Passage: the red asphalt trail along the waterfront
  trail: { order: -5.7, color: 0x9b4a3d },
  sidewalk: { order: -5.5, color: 0xffffff },
  // red brick sidewalks round a smoothed junction, over the City's sidewalk lines
  curbwalk: { order: -5.4, color: 0xffffff },
  path: { order: -6, color: 0xb9b2a3 },
  // one asphalt for every street, main road, ramp and bridge deck, so they meet with no seam
  road: { order: -5, color: ASPHALT },
  major: { order: -4, color: ASPHALT },
  marking: { order: -3, color: 0xe8c547 },
  bridge: { order: -2, color: ASPHALT },
  // lines on a bridge deck: drawn after the deck (the deck is solid and would cover them)
  deckmark: { order: -1.5, color: 0xe8c547 },
  barrier: { order: -1, color: 0xffffff }, // bridge sides and safety barriers (vertex colours)
};
// how far each layer sits above the ground (metres)
const LIFT = { water: 0.3, tide: 0.3, land: 0.3, park: 0.3, wood: 0.3, scrub: 0.3, pitch: 0.3, path: 0.12, trail: 0.13, road: 0.15, major: 0.15, pave: 0.15, marking: 0.2, bridge: 0 };
// longest edge of a draped piece (metres): short enough to follow the ground's shape, long
// enough to stay cheap on a phone. Roads follow it closely; woods and parks (huge areas) more
// loosely, sitting a little higher and pulled further towards the camera to make up for it.
const DRAPE = 20;
const DRAPE_AREA = 40;
const AREA = new Set(['land', 'park', 'wood', 'scrub', 'pitch', 'water', 'tide']);
// ground colours (linear RGB, relative to full light): grass, shore stone, and the seabed where
// the tide uncovers it (wet mud and stones). Grass drift and rock are added in the shader.
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mixRGB = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const GRASS = lin(0x9db47a);
const SHORE = mixRGB(GRASS, lin(0xb3a88f), 0.75);
const MUD_C = lin(0x8a7a66);
// ground outside the city limits: times the green ground colour, a plain grey
const OUTSIDE = [0.86, 0.76, 0.98];
// Woods and scrub are painted into the ground's own colours (addTerrain) rather than laid over it as
// meshes of their own: across the whole city those meshes were ~650k triangles and ~47 MB of
// graphics memory, enough to tip iPhones over. Parks and pitches (small, sharp edges) stay meshes.
// Detailed buildings (the kit) only within DETAIL_NEAR of the view; further out every building is a
// plain box (buildBasic), built once for the whole city. Detailed blocks past DETAIL_DROP are thrown
// away again. The whole city in kit detail was ~80 MB of graphics memory, too much for iPhones.
const DETAIL_NEAR = 1800;
const DETAIL_DROP = 3200; // past shadows.js DROP, so a block's shadows are always gone first
const PAINTED = { wood: lin(0x6f9a5c), scrub: lin(0x93a970) };
// draped layers kept at least this far (m) above the ground everywhere (see raiseAbove)
const RAISE = { sidewalk: 0.04, curbwalk: 0.04, trail: 0.06, bridge: 0.08, road: 0.08, pave: 0.08, major: 0.08, path: 0.06, marking: 0.12, park: 0.03, wood: 0.03, scrub: 0.03, pitch: 0.03, land: 0.03 };

const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link']);
const CENTER_LINE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

// sample points inside a triangle (barycentric u, v) for raiseAbove
const W_ALL = [[1 / 3, 1 / 3], [0.5, 0.5], [0, 0.5], [0.5, 0], [2 / 3, 1 / 6], [1 / 6, 2 / 3], [1 / 6, 1 / 6], [0.25, 0.75], [0.75, 0.25], [0, 0.25], [0.25, 0], [0, 0.75], [0.75, 0]];

const NO_WINDOWS = 65535;
/** A round outline (a tank or silo): many corners, close to a circle. No windows on those. */
export function isRound(ring) {
  if (ring.length < 10) return false;
  let per = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i]; const q = ring[(i + 1) % ring.length]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); }
  return (4 * Math.PI * Math.abs(areaXZ(ring))) / (per * per) > 0.85;
}
/** Growable typed-array geometry accumulator (indexed). */
class GeoBuilder {
  constructor(withColor, kit = false, foot = kit) {
    this.pos = new Float32Array(3 * 1024);
    this.col = withColor ? new Uint8Array(3 * 1024) : null;
    // building kit: texture coordinates and which kit texture each corner uses
    this.uv = kit ? new Float32Array(2 * 1024) : null;
    this.tile = kit ? new Uint8Array(1024) : null;
    // buildings: each corner's wall-foot height (decimetres), for the shade near the ground
    this.foot = foot ? new Int16Array(1024) : null;
    this.footDm = -3000; // set per building; this default (300 m down) means no shade
    // plain boxes: metres along each building's walls (x4), for the night windows; NO_WINDOWS = none
    this.wu = null;
    this.wuNow = NO_WINDOWS;
    this.idx = new Uint32Array(3 * 1024);
    this.nv = 0;
    this.ni = 0;
  }
  vert(x, y, z, c, u = 0, v = 0, t = 0) {
    if ((this.nv + 1) * 3 > this.pos.length) {
      this.pos = grow(this.pos);
      if (this.col) this.col = grow(this.col);
      if (this.uv) { this.uv = grow(this.uv); this.tile = grow(this.tile); }
      if (this.foot) this.foot = grow(this.foot);
      if (this.wu) this.wu = grow(this.wu);
    }
    const o = this.nv * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    if (this.col) { this.col[o] = c[0]; this.col[o + 1] = c[1]; this.col[o + 2] = c[2]; }
    if (this.uv) { this.uv[this.nv * 2] = u; this.uv[this.nv * 2 + 1] = v; this.tile[this.nv] = t; }
    if (this.foot) this.foot[this.nv] = this.footDm;
    if (this.wu) this.wu[this.nv] = this.wuNow;
    return this.nv++;
  }
  tri(a, b, c) {
    if (this.ni + 3 > this.idx.length) this.idx = grow(this.idx);
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
  get empty() { return this.ni === 0; }

  /**
   * Lift triangles that dip into the ground. A flat triangle laid over a hump or ridge of the
   * ground (where the ground's own triangles fold) sinks below it in the middle, and the ground
   * shows through as a missing patch. Sample each triangle inside; where the ground is higher
   * than `clear` below the triangle, raise its corners by that much (only ever up, a few cm to
   * a metre, so neighbours sharing a corner stay above the ground too).
   */
  raiseAbove(ground, clear) {
    // only what was added since the last raise (the map worker raises its own part, and what the
    // page adds after it, e.g. the sidewalks' road aprons, uses vertices of its own)
    const t0 = this.raisedNi || 0; const v0 = this.raisedNv || 0;
    if (t0 < this.ni) {
      const up = ground.liftOver(this.pos, this.idx.subarray(t0), this.ni - t0, this.nv, clear, W_ALL, v0);
      const P = this.pos;
      for (let v = v0; v < this.nv; v++) P[v * 3 + 1] += up[v];
    }
    this.raisedNi = this.ni; this.raisedNv = this.nv;
  }
  /** Add another builder's triangles after this one's (as if they had been made here next). */
  append(o) {
    const base = this.nv;
    const PER = { pos: 3, col: 3, uv: 2, tile: 1, foot: 1, wu: 1 };
    while ((this.nv + o.nv) * 3 > this.pos.length) for (const k in PER) if (this[k]) this[k] = grow(this[k]);
    for (const [k, per] of Object.entries(PER)) {
      if (!this[k]) continue;
      if (o[k]) this[k].set(o[k].subarray(0, o.nv * per), base * per);
      else this[k].fill(k === 'foot' ? this.footDm : k === 'wu' ? NO_WINDOWS : 0, base * per, (base + o.nv) * per);
    }
    this.nv += o.nv;
    while (this.ni + o.ni > this.idx.length) this.idx = grow(this.idx);
    for (let t = 0; t < o.ni; t++) this.idx[this.ni + t] = o.idx[t] + base;
    this.ni += o.ni;
  }
  /**
   * The arrays as they are (with room to spare: toGeometry cuts them to size later, as it always
   * did), to hand from the map worker to the page without copying them (transferable).
   */
  export() {
    const { pos, col, uv, tile, foot, wu, idx, nv, ni } = this;
    return { pos, col, uv, tile, foot, wu, idx, nv, ni, raisedNv: this.raisedNv || 0, raisedNi: this.raisedNi || 0 };
  }
  /** A builder holding arrays from export() (more can still be added to it). */
  static from(o) {
    const b = new GeoBuilder(false);
    Object.assign(b, o);
    return b;
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    if (this.col) g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, this.nv * 3), 3, true));
    if (this.uv) {
      g.setAttribute('kitUv', new THREE.BufferAttribute(this.uv.slice(0, this.nv * 2), 2));
      g.setAttribute('kitTile', new THREE.BufferAttribute(this.tile.slice(0, this.nv), 1));
    }
    if (this.foot) g.setAttribute('foot', new THREE.BufferAttribute(this.foot.slice(0, this.nv), 1));
    if (this.wu) g.setAttribute('wallU', new THREE.BufferAttribute(this.wu.slice(0, this.nv), 1));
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

// the basic look's plain colours (the first version's)
const BASIC_WALLS = [0xd8cfc0, 0xc9b9a3, 0xb08a74, 0x9c6b57, 0xcfd2d4, 0xe6e1d6, 0xa8a49c, 0xbfae95, 0x8f8f8f, 0xd9c7a8];
const BASIC_ROOFS = [0x6b6b6b, 0x5a5550, 0x7a7068, 0x4f5358, 0x8a8580];
const rgb8Cache = new Map(); // a handful of colours, asked for once per building
const rgb8 = (hex, k = 1) => {
  const key = `${hex},${k}`;
  let out = rgb8Cache.get(key);
  if (!out) {
    // vertex colours are stored as linear values
    const c = new THREE.Color(hex);
    out = [Math.round(Math.min(1, c.r * k) * 255), Math.round(Math.min(1, c.g * k) * 255), Math.round(Math.min(1, c.b * k) * 255)];
    rgb8Cache.set(key, out);
  }
  return out;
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

function addFlatPolygon(b, outer, holes, y = 0, slip = null) {
  const shade = [204, 204, 204];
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
  if (slip) return splitSlip(all,tris,b,slip.near,slip.far,ground,y);
  const base = b.nv;
  for (const p of all) b.vert(p.x, y, p.y, shade);
  for (const [i, j, k] of tris) b.tri(base + i, base + j, base + k);
}

const SLAB_TILE = 60; // metres covered by one copy of the surface texture
const PLANK_TILE = 4; // metres of boardwalk covered by one copy of the plank texture
const RAIL_TILE = 2.4; // metres of railing per copy of its texture (one post)

/** Weathered timber decking: boards across the walk, with dark gaps and a little grain. */
function plankTexture() {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d');
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const boards = 28; // boards per texture copy (about 14 cm each over PLANK_TILE)
  const bh = N / boards;
  for (let b = 0; b < boards; b++) {
    const t = rnd();
    c.fillStyle = `rgb(${150 + t * 30},${118 + t * 24},${84 + t * 18})`;
    c.fillRect(0, b * bh, N, bh);
    c.fillStyle = 'rgba(60,44,30,0.08)';
    for (let g = 0; g < 4; g++) c.fillRect(0, b * bh + rnd() * bh, N, 0.6);
    c.fillStyle = 'rgba(55,40,28,0.7)';
    c.fillRect(0, b * bh + bh - 1.2, N, 1.2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A dark steel railing: a post, a top rail and a mid rail; the rest see-through. */
function railTexture() {
  const W = 64; const H = 32;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#2f3437';
  c.fillRect(0, 0, W, 3); // top rail
  c.fillRect(0, H * 0.5, W, 2); // mid rail
  c.fillRect(0, 0, 3, H); // post
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Seamless cool grey pavement seen in overcast light (the terminal has no slab joints): an even
 * grey with soft large-scale mottling, fine speckle, and a few darker weathering and oil stains.
 * Drawn once on a canvas; it tiles without seams.
 */
function concreteTexture() {
  const N = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  c.fillStyle = 'rgb(135,138,142)';
  c.fillRect(0, 0, N, N);
  // soft blotches, also drawn shifted by N so they wrap round the edges (no seams when tiled)
  const blot = (x, y, r, rgba) => {
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
      const gr = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gr.addColorStop(0, rgba);
      gr.addColorStop(1, rgba.replace(/[\d.]+\)$/, '0)'));
      c.fillStyle = gr;
      c.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
    }
  };
  for (let k = 0; k < 30; k++) blot(rnd() * N, rnd() * N, 60 + rnd() * 120, rnd() < 0.5 ? `rgba(160,163,166,${0.08 + rnd() * 0.08})` : `rgba(100,104,108,${0.06 + rnd() * 0.08})`);
  for (let k = 0; k < 25; k++) blot(rnd() * N, rnd() * N, 6 + rnd() * 30, `rgba(70,74,78,${0.06 + rnd() * 0.1})`);
  // speckle
  const img = c.getImageData(0, 0, N, N);
  for (let k = 0; k < img.data.length; k += 4) {
    const d = (rnd() - 0.5) * 14;
    img.data[k] += d; img.data[k + 1] += d; img.data[k + 2] += d;
  }
  c.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** map.config.json levelAreas ([lat, lon] polygons) -> ground.addLevelAreas areas, in world x/z. */
export function levelAreas(list = [], origin) {
  return list.map((a) => ({
    name: a.name,
    level: a.level,
    boardwalk: a.boardwalk,
    pts: a.polygon.map(([lat, lon]) => [(lon - origin.lon) * origin.mLon, -(lat - origin.lat) * origin.mLat]),
  }));
}

function chunkKey(x, z) {
  return `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
}

// The map worker is started as the page opens, so its code downloads alongside the map data.
// ?worker=0 makes the map on the page itself, as before (for comparing).
let mapWorker = null;
export function warmMapWorker() {
  if (mapWorker || typeof Worker === 'undefined' || /[?&]worker=0/.test(globalThis.location?.search || '')) return;
  try { mapWorker = new Worker(new URL('./map-worker.js', import.meta.url), { type: 'module' }); } catch (err) { console.warn('No map worker', err); }
}
function takeMapWorker() {
  warmMapWorker();
  const w = mapWorker;
  mapWorker = null;
  return w;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map(); // key -> { cx, cz, meshes: [] }
    this.staticBatches = new Map(); // 1 km, one material/layer per batch
    this.roadGrid = new Map();
    this.bldGrid = new Map();
    this.gridSize = 40;
    this.materials = {};
    this.buildingMeshes = [];
    this.terrainBlocks = [];
  }

  /**
   * The ground mesh, in blocks of 24 x 24 grid cells. Each block has a full-detail version and a
   * half-detail one (every other grid point) for when it is far away, plus a short skirt hanging
   * down from its edges so the two never leave a gap where they meet.
   */
  addTerrain() {
    this.addTerrainMeshes(this.terrainParts());
  }

  /** The ground blocks as plain arrays (no meshes, so the map worker can make them). */
  terrainParts() {
    const { nx, nz, cell, x0, z0 } = ground;
    const B = 24;
    const parts = [];
    // Mud colour: the seabed, and the shore beside it up to above high water (about +5 m), so the
    // band the tide covers and uncovers is one colour instead of green triangles dipping in.
    const mud = new Uint8Array(nx * nz);
    if (ground.seabed) {
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const o = j * nx + i;
          if (ground.seabed[o]) { mud[o] = 1; continue; }
          if (ground.h[o] > 5.5) continue;
          for (let b = -1; b <= 1 && !mud[o]; b++) for (let a = -1; a <= 1; a++) {
            const ii = i + a; const jj = j + b;
            if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && ground.seabed[jj * nx + ii]) { mud[o] = 1; break; }
          }
        }
      }
    }
    // shore: dry ground within two grid points of the mud and below 9 m (rocks, gravel and beach
    // above high water). Grown out from the mud in two cheap passes (along rows, then columns).
    const near = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      const r = j * nx;
      for (let i = 0; i < nx; i++) if (mud[r + i]) for (let a = Math.max(0, i - 2); a <= Math.min(nx - 1, i + 2); a++) near[r + a] = 1;
    }
    const shore = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (!near[j * nx + i]) continue;
        for (let b = Math.max(0, j - 2); b <= Math.min(nz - 1, j + 2); b++) {
          const o = b * nx + i;
          if (!mud[o] && ground.h[o] <= 9) shore[o] = 1;
        }
      }
    }
    // The ground's colour at a grid point (linear RGB in full light): grass, mud or shore stone,
    // greyed outside the city limits. The grass's drift between lusher and drier, and bare rock
    // on steep slopes, are worked out by the graphics chip (look.js groundGrain), not here.
    const PALETTE = [GRASS, MUD_C, SHORE].flatMap((c) => [c, [c[0] * OUTSIDE[0], c[1] * OUTSIDE[1], c[2] * OUTSIDE[2]]]);
    const painted = this.paintGreen(nx, nz, cell, x0, z0);
    const kinds = Object.values(PAINTED);
    const groundColour = (o, y = null) => {
      // (a 10 m point high up a cliff above the shore is not mud or shore stone)
      const low = y == null || y <= (mud[o] ? 5.5 : 9);
      let c = PALETTE[(low && mud[o] ? 2 : low && shore[o] ? 4 : 0) + (ground.outside?.[o] ? 1 : 0)];
      if (painted[o] && !(low && mud[o])) {
        c = kinds[painted[o] - 1];
        if (ground.outside?.[o]) c = [c[0] * OUTSIDE[0], c[1] * OUTSIDE[1], c[2] * OUTSIDE[2]];
      }
      return c;
    };
    // tiered ground (src/terrain-tiers.js): each block is drawn on its own kept points only
    const list = ground.steps ? blocks(nx, nz, ground.block) : blocks(nx, nz, B);
    for (const blk of list) {
      {
        const { bi, bj, i1, j1 } = blk;
        const s = ground.steps ? ground.steps[blk.k] : 1;
        const gi = lattice(bi, i1, s); // grid columns and rows of this block's points
        const gj = lattice(bj, j1, s);
        const w = gi.length;
        const h = gj.length;
        // skirt: a copy of the edge points, hanging down (further where blocks of different
        // detail meet on steep ground)
        const drop = s > 1 ? 30 : 12;
        const edge = [];
        for (let i = 0; i < w; i++) edge.push([i, 0]);
        for (let j = 1; j < h; j++) edge.push([w - 1, j]);
        for (let i = w - 2; i >= 0; i--) edge.push([i, h - 1]);
        for (let j = h - 2; j > 0; j--) edge.push([0, j]);
        // straight into typed arrays of the right size (plain arrays grown point by point were slow)
        const pos = new Float32Array((w * h + edge.length) * 3);
        const col = new Uint8Array(pos.length);
        let n = 0;
        for (const j of gj) {
          for (const i of gi) {
            pos[n] = x0 + i * cell; pos[n + 1] = ground.at(i, j); pos[n + 2] = z0 + j * cell;
            const o = j * nx + i;
            const sh = ground.shadeVertex(i, j, s);
            const v = Math.round(Math.min(255, (255 * sh) / 1.25));
            const c = groundColour(o);
            col[n] = Math.round(v * c[0]); col[n + 1] = Math.round(v * c[1]); col[n + 2] = Math.round(v * c[2]);
            n += 3;
          }
        }
        // 10 m patches on steep land inside this block (src/terrain-fine.js): their own points,
        // drawn instead of the 20 m cells they cover (full detail only; far away the 20 m does)
        const patches = [];
        if (s === 1 && ground.fine) {
          for (let j = bj; j < j1; j += TILE) for (let i = bi; i < i1; i += TILE) {
            const p = ground.patchOf(i, j);
            if (p >= 0) patches.push(p);
          }
        }
        const skirt0 = n / 3;
        const halfCell = cell / 2;
        for (const [i, j] of edge) {
          const o = (j * w + i) * 3;
          let top = pos[o + 1];
          // beside a patch the ground between two 20 m points can dip below their straight line:
          // the skirt starts below the lowest of it, so it never stands up out of the ground
          if (patches.length) {
            const x = pos[o]; const z = pos[o + 2];
            top = Math.min(top, ground.heightAt(x - halfCell, z), ground.heightAt(x + halfCell, z), ground.heightAt(x, z - halfCell), ground.heightAt(x, z + halfCell));
          }
          pos[n] = pos[o]; pos[n + 1] = top - drop; pos[n + 2] = pos[o + 2];
          col[n] = col[o]; col[n + 1] = col[o + 1]; col[n + 2] = col[o + 2];
          n += 3;
        }
        let geoPos = pos; let geoCol = col;
        const patch0 = n / 3;
        if (patches.length) {
          geoPos = new Float32Array(pos.length + patches.length * FINE_PER * 3);
          geoPos.set(pos);
          geoCol = new Uint8Array(geoPos.length);
          geoCol.set(col);
          const half = cell / 2;
          for (const p of patches) {
            const t = ground.fine.tiles[p];
            const ci = (t % ground.fine.tnx) * TILE; const cj = Math.floor(t / ground.fine.tnx) * TILE;
            const vals = ground.fine.vals;
            for (let j = 0; j < FINE_SIDE; j++) {
              for (let i = 0; i < FINE_SIDE; i++) {
                const x = x0 + ci * cell + i * half; const z = z0 + cj * cell + j * half;
                const y = vals[p * FINE_PER + j * FINE_SIDE + i];
                geoPos[n] = x; geoPos[n + 1] = y; geoPos[n + 2] = z;
                // colour of the nearest 20 m point (mud and shore only low down), shade from the 10 m slope
                const o = (cj + Math.round(j / 2)) * nx + ci + Math.round(i / 2);
                const sh = shadeSlope((ground.heightAt(x + half, z) - ground.heightAt(x - half, z)) / cell, (ground.heightAt(x, z + half) - ground.heightAt(x, z - half)) / cell);
                const v = Math.round(Math.min(255, (255 * sh) / 1.25));
                const c = groundColour(o, y);
                geoCol[n] = Math.round(v * c[0]); geoCol[n + 1] = Math.round(v * c[1]); geoCol[n + 2] = Math.round(v * c[2]);
                n += 3;
              }
            }
          }
        }
        const index = (step) => {
          const idx = [];
          const cols = [];
          for (let i = 0; i < w - 1; i += step) cols.push(i);
          cols.push(w - 1);
          const rows = [];
          for (let j = 0; j < h - 1; j += step) rows.push(j);
          rows.push(h - 1);
          // split along the (0,0)-(1,1) diagonal, like ground.heightAt
          for (let r = 0; r < rows.length - 1; r++) {
            for (let c = 0; c < cols.length - 1; c++) {
              if (step === 1 && patches.length && ground.patchOf(gi[cols[c]], gj[rows[r]]) >= 0) continue; // drawn by its patch
              const a = rows[r] * w + cols[c];
              const b = rows[r] * w + cols[c + 1];
              const d = rows[r + 1] * w + cols[c];
              const e = rows[r + 1] * w + cols[c + 1];
              // shore cells split the other way (ground.flip), for the full detail mesh
              if (step === 1 && s === 1 && ground.flip?.[gj[rows[r]] * nx + gi[cols[c]]]) idx.push(a, b, d, b, e, d);
              else idx.push(a, b, e, a, e, d);
            }
          }
          if (step === 1) {
            patches.forEach((p, q) => {
              const v0 = patch0 + q * FINE_PER;
              const C = 2 * TILE;
              for (let j = 0; j < C; j++) {
                for (let i = 0; i < C; i++) {
                  const a = v0 + j * FINE_SIDE + i; const b = a + 1; const d = a + FINE_SIDE; const e = d + 1;
                  if (ground.fine.flips[p * C * C + j * C + i]) idx.push(a, b, d, b, e, d);
                  else idx.push(a, b, e, a, e, d);
                }
              }
            });
          }
          // the skirt all round (on the points this detail level uses)
          const used = edge.map(([i, j], k) => ((cols.includes(i) && rows.includes(j)) ? k : -1)).filter((k) => k >= 0);
          for (let k = 0; k < used.length; k++) {
            const p = used[k];
            const q = used[(k + 1) % used.length];
            const [pi, pj] = edge[p];
            const [qi, qj] = edge[q];
            const top0 = pj * w + pi;
            const top1 = qj * w + qi;
            idx.push(top0, top1, skirt0 + q, top0, skirt0 + q, skirt0 + p);
          }
          // the same index type three.js picks for a plain array
          return n / 3 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx);
        };
        parts.push({ cx: x0 + ((bi + i1) / 2) * cell, cz: z0 + ((bj + j1) / 2) * cell, r: ((i1 - bi) * cell) / 2, pos: geoPos, col: geoCol, near: index(1), far: index(2) });
      }
    }
    return parts;
  }

  /** Ground blocks (from terrainParts) -> meshes: full detail, and half detail for far away. */
  addTerrainMeshes(parts) {
    const mat = this.material('terrain');
    this.terrainBlocks = [];
    for (const { cx, cz, r, pos, col, near, far: farIdx } of parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
      geo.setIndex(new THREE.BufferAttribute(near, 1));
      geo.computeBoundingSphere();
      const far = new THREE.BufferGeometry();
      far.setAttribute('position', geo.attributes.position);
      far.setAttribute('color', geo.attributes.color);
      far.setIndex(new THREE.BufferAttribute(farIdx, 1));
      far.boundingSphere = geo.boundingSphere;
      const block = { cx, cz, r, meshes: [] };
      for (const g of [geo, far]) {
        const m = new THREE.Mesh(gpuOnly(g), mat);
        m.renderOrder = LAYERS.terrain.order;
        m.matrixAutoUpdate = false;
        m.updateMatrixWorld(true);
        this.scene.add(m);
        block.meshes.push(m);
        (this.toUpload ||= []).push(m);
      }
      block.meshes[1].visible = false;
      this.terrainBlocks.push(block);
    }
  }

  /**
   * The level concrete decks (see ground.addLevelAreas): a flat top at the deck's level and a
   * quay wall all round, down to the water. Drawn after the water and parks, which it covers (the
   * map's old slips and grass are under the concrete now), and before the paths, roads and rails,
   * which lie on it.
   */
  addLevelDecks(levels) {
    const pos = [];
    const col = [];
    const uv = [];
    const idx = [], quay = [], quayFeet = [], edges = [];
    const TOP = [0xff, 0xff, 0xff]; // the concrete texture's own colour
    const WALL = [0xb4, 0xb6, 0xb8]; // the quay wall, in shade
    const wallFoot = []; // track the moving tide at the foot of the wall
    const heightAt = (x, z) => ground.heightAt(x, z);
    for (const { name, pts, y } of levels) {
      const ring = areaXZ(pts) < 0 ? pts.slice().reverse() : pts;
      const base = pos.length / 3;
      for (const [x, z] of ring) { pos.push(x, y, z); col.push(...TOP); uv.push(x / SLAB_TILE, z / SLAB_TILE); }
      const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
      for (const [a, b, c] of tris) idx.push(base + a, base + b, base + c);
      // edges on the harbour (wharf.js waterRuns): tidal quay wall (market-materials.js quayMaterial),
      // coping and fenders; the landward sides stay plain concrete
      const wet = new Set();
      for (const run of waterRuns(ring, y, heightAt)) for (let i = 0; i + 1 < run.length; i++) wet.add(run[i]);
      // the wall: down to just above the water (it follows the tide, see setTide)
      const n = ring.length;
      let along = 0;
      for (let i = 0; i < n; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % n];
        const k = pos.length / 3;
        pos.push(ax, y, az, bx, y, bz, bx, 0.2, bz, ax, 0.2, az);
        wallFoot.push(k + 2, k + 3);
        for (let v = 0; v < 4; v++) col.push(...WALL);
        const len = Math.hypot(bx - ax, bz - az);
        const l = len / SLAB_TILE;
        if (wet.has(ring[i])) {
          // panels 12 m to a texture width, carried on round the corners
          const u0 = along / 12; const u1 = (along + len) / 12;
          along += len;
          uv.push(u0, quayV(y), u1, quayV(y), u1, quayV(0.2), u0, quayV(0.2));
          quayFeet.push(k + 2, k + 3);
          quay.push(k, k + 1, k + 2, k, k + 2, k + 3);
          edges.push({ name, a: ring[i], c: ring[(i + 1) % n], y });
        } else {
          uv.push(0, 0, l, 0, l, 0.12, 0, 0.12);
          idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 3, true));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx.concat(quay));
    if (quay.length) {
      geo.addGroup(0, idx.length, 0);
      geo.addGroup(idx.length, quay.length, 1);
    }
    // Extend the local quay below troughs. Other decks retain their
    // original offsets. The wall texture stays pinned to world heights.
    this.slipFeet = new Set(wallFoot.filter(i=>{
      const [u,v]=plazaUV(pos[i*3],pos[i*3+2]);
      return u> -145 && u<0 && v> -15 && v<75;
    }));
    this.quayFeet = quayFeet;
    geo.computeBoundingSphere();
    const mat = onGround(new THREE.MeshBasicMaterial({ vertexColors: true, map: concreteTexture(), side: THREE.DoubleSide }), 0.001);
    const mesh = new THREE.Mesh(geo, quay.length ? [mat, quayMaterial()] : mat);
    mesh.renderOrder = LAYERS.path.order - 0.5;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrixWorld(true);
    this.scene.add(mesh);
    this.levelDecks = mesh;
    mesh.layers.enable(mirrorLayer);
    this.wallFoot = wallFoot;
    // Market Slip's coping and timber piles (market-shore.js)
    const b = new GeoBuilder(true, true);
    coping(b, edges);
    if (b.nv) {
      const fend = new THREE.Mesh(b.toGeometry(), kitMaterial(this.renderer));
      fend.name = 'Market Slip coping and piles';
      fend.matrixAutoUpdate = false;
      fend.updateMatrixWorld(true);
      this.scene.add(fend);
      this.quayFenders = fend;
      fend.layers.enable(mirrorLayer);
    }
    this.addBoardwalks(levels);
  }

  /**
   * Timber boardwalk along the water edge of the decks that have one (levelAreas boardwalk: its
   * width in metres; the uptown Harbour Passage by Market Square), with a railing at the edge.
   * Only edges that face the harbour get it: an edge is on the water when the ground just outside
   * it is down at the seabed (the deck's landward sides stay plain concrete).
   */
  addBoardwalks(levels) {
    const pos = [];
    const uv = [];
    const idx = [];
    const rPos = [];
    const rUv = [];
    const rIdx = [];
    for (const { pts, y, boardwalk } of levels) {
      if (!boardwalk) continue;
      const ring = areaXZ(pts) < 0 ? pts.slice().reverse() : pts; // (-dz, dx) along an edge points inside
      for (const run of waterRuns(ring, y, (x, z) => ground.heightAt(x, z)).map((r) => smoothRun(r))) {
        const k0 = pos.length / 3;
        const r0 = rPos.length / 3;
        let along = 0;
        for (let i = 0; i < run.length; i++) {
          const [px, pz] = run[i];
          // inward normal at the point: average of the two edges' (mitred, capped at 2x)
          const nrm = (a, b) => { const dx = b[0] - a[0]; const dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
          const n0 = i > 0 ? nrm(run[i - 1], run[i]) : null;
          const n1 = i < run.length - 1 ? nrm(run[i], run[i + 1]) : null;
          let [nx, nz] = n0 && n1 ? [n0[0] + n1[0], n0[1] + n1[1]] : (n0 || n1);
          const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
          const cos = n0 && n1 ? Math.max(0.5, nx * n0[0] + nz * n0[1]) : 1;
          const w = boardwalk / cos;
          if (i > 0) along += Math.hypot(px - run[i - 1][0], pz - run[i - 1][1]);
          // planks run across the walk (texture v along the edge)
          pos.push(px, y + 0.03, pz, px + nx * w, y + 0.03, pz + nz * w);
          uv.push(0, along / PLANK_TILE, boardwalk / PLANK_TILE, along / PLANK_TILE);
          // railing just inside the edge, 1.1 m high
          const ex = px + nx * 0.3; const ez = pz + nz * 0.3;
          rPos.push(ex, y, ez, ex, y + 1.1, ez);
          rUv.push(along / RAIL_TILE, 0, along / RAIL_TILE, 1);
          if (i > 0) {
            const a = k0 + (i - 1) * 2; const b = k0 + i * 2;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
            const c = r0 + (i - 1) * 2; const d = r0 + i * 2;
            rIdx.push(c, d, c + 1, d, d + 1, c + 1);
          }
        }
      }
    }
    if (!idx.length) return;
    const mk = (P, U, I, mat, order) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.setIndex(I);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrixWorld(true);
      this.scene.add(mesh);
      return mesh;
    };
    this.boardwalks = mk(pos, uv, idx, onGround(new THREE.MeshBasicMaterial({ map: plankTexture(), side: THREE.DoubleSide }), 0.0012), LAYERS.path.order - 0.4);
    this.railings = mk(rPos, rUv, rIdx, new THREE.MeshBasicMaterial({ map: railTexture(), side: THREE.DoubleSide, alphaTest: 0.5 }), LAYERS.barrier.order);
  }

  /**
   * Raise or lower the tidal water to y (metres from mean water level): the harbour and the
   * water below the Reversing Falls, and the foot of the quay walls with it. The ground (the
   * seabed from the CHS soundings) shows wherever it is higher than the water.
   */
  setTide(y) {
    if (this.tideY === y) return;
    this.tideY = y;
    waterline.value = y;
    for (const m of this.tideMeshes || []) {
      m.matrix.makeTranslation(0, y, 0);
      m.matrixWorldNeedsUpdate = true;
    }
    const d = this.levelDecks;
    if (d && this.wallFoot?.length) {
      const pos = d.geometry.attributes.position;
      const footHeight = v => y + (this.slipFeet?.has(v) ? -0.45 : 0.2);
      if (this.quayFeet?.length) {
        // the quay texture is pinned to world heights: the foot's v follows it down and up
        const uv = d.geometry.attributes.uv;
        for (const v of this.quayFeet) uv.setY(v, quayV(footHeight(v)));
        uv.needsUpdate = true;
      }
      for (const v of this.wallFoot) pos.setY(v, footHeight(v));
      pos.needsUpdate = true;
    }
  }

  /** Bridge decks for the roads, so the car (and the road ribbon) can cross over valleys and water. */
  addBridges(roads, decks) {
    if (decks?.length) { ground.addDecks(decksFromData(decks)); return; } // measured from lidar
    const lines = joinLines(roads.filter((r) => (r.f || 0) & 2).map((r) => ({ pts: toXZ(r.p), hw: r.w / 2 })));
    ground.addDecks(lines.map((l) => ({ ...l, kind: 'road' })));
  }

  material(layer) {
    if (!this.materials[layer]) {
      // vertex colours carry the hill shading (1 = flat ground in full light)
      const tidal = layer === 'tide' || layer === 'slip' || layer === 'slipFlat';
      const solid = layer === 'slip' || layer === 'slipFlat' || layer === 'terrain' || layer === 'ground' || layer === 'bridge' || layer === 'barrier';
      const m = new THREE.MeshBasicMaterial({ color: LAYERS[layer].color, vertexColors: layer !== 'ground', side: THREE.DoubleSide, depthWrite: solid });
      // vertex colours hold shade / 1.25 (room for sunlit slopes), so the colour is 1.25x
      if (layer !== 'ground') m.color.multiplyScalar(1.25);
      // Keep tidal depth bias small so exposed mud flats show at low tide.
      // the ground's own colours (grass, rock, shore) are in its vertex colours (addTerrain)
      if (layer === 'terrain') m.color.set(0xffffff).multiplyScalar(1.25);
      this.materials[layer] = layer === 'terrain' || layer === 'ground' ? m : onGround(m, tidal ? 0.0003 : layer === 'bridge' || layer === 'barrier' || layer === 'deckmark' ? 0.001 : AREA.has(layer) ? 0.008 : 0.0025);
      // the natural look (src/look.js): grain on grass and ground, treetops in the woods, moving water
      if (layer === 'sidewalk' || layer === 'curbwalk') finishPaving(this.materials[layer]);
      if (layer === 'terrain' || layer === 'land' || layer === 'park' || layer === 'scrub' || layer === 'pitch') groundGrain(this.materials[layer], layer === 'pitch' ? 0.5 : 1, layer === 'land' || layer === 'terrain');
      else if (layer === 'wood') canopyGrain(this.materials[layer]);
      else if (layer === 'water' || tidal) waterLook(this.materials[layer], tidal, layer === 'slip');
    }
    return this.materials[layer];
  }

  /** Vertex on the ground at (x, z), lifted by `lift`, shaded for the slope. */
  gv(b, x, z, lift) {
    const s = Math.round(Math.min(255, 255 * ground.shadeAt(x, z) / 1.25));
    SH[0] = SH[1] = SH[2] = s;
    return b.vert(x, ground.heightAt(x, z) + lift, z, SH);
  }

  pavedVertex(b,x,z,lift) {
    const y=grade(ground,x,z);
    return this.gv(b,x,z,lift+y-ground.heightAt(x,z));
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
    const source = this.chunk(x, z, global);
    const key = staticBatchKey(x, z, layer, global);
    const c = key === null ? source : staticBatchFor(this.staticBatches, key, source, layer);
    if (!c.builders[layer]) c.builders[layer] = new GeoBuilder(layer !== 'ground', layer === 'buildings' || layer === 'sidewalk' || layer === 'curbwalk', layer === 'buildings');
    return c.builders[layer];
  }

  /** Build everything. onProgress(fraction, label) lets the UI update between steps. */
  async build(data, onProgress = () => {}) {
    const walks = fetch(sidewalkURL).then(r=>r.ok?r.json():null).catch(()=>null);
    this.data = data;
    this.names = data.names || [];
    const r = data.rect;
    this.rect = { minX: r.minX / 10, maxX: r.maxX / 10, minZ: -r.maxY / 10, maxZ: -r.minY / 10 };
    const tick = () => new Promise((res) => requestAnimationFrame(() => res()));

    // ground: flat beyond the map's edges, real hills inside
    const R = this.rect;
    // With real ground the plane is only a frame round the map (the seabed inside goes far below
    // it, and the water must show over the seabed at low tide).
    const outer = new THREE.Shape([[-2000, -2000], [R.maxX - R.minX + 2000, -2000], [R.maxX - R.minX + 2000, R.maxZ - R.minZ + 2000], [-2000, R.maxZ - R.minZ + 2000]].map(([x, z]) => new THREE.Vector2(x, z)));
    if (ground.ready) outer.holes.push(new THREE.Path([[1, 1], [1, R.maxZ - R.minZ - 1], [R.maxX - R.minX - 1, R.maxZ - R.minZ - 1], [R.maxX - R.minX - 1, 1]].map(([x, z]) => new THREE.Vector2(x, z))));
    const groundGeo = new THREE.ShapeGeometry(outer);
    groundGeo.rotateX(Math.PI / 2); // shape (x, y) -> world (x, z)
    const plane = new THREE.Mesh(groundGeo, this.material('ground'));
    plane.position.set(R.minX, ground.ready ? -3 : 0, R.minZ);
    plane.renderOrder = LAYERS.ground.order;
    this.scene.add(plane);
    // The ground, water and roads are made in a background worker (src/map-worker.js) on its own
    // processor core, while this page raises the buildings (streamBuildings) at the same time;
    // finishBase() then takes them in. The worker gets the ground before it is levelled below,
    // and levels its copy the same way.
    this.junctionBoxes = junctionBoxes(mapConfig.smoothJunctions?.list, data.origin);
    this.baseJob = this.startBase(data);
    // level paved areas (the container terminal deck) flatten the ground before it is drawn
    const levels = ground.ready && data.origin ? ground.addLevelAreas(levelAreas(mapConfig.levelAreas, data.origin)) : [];
    // the ground blocks are made here (on this page) while the worker makes the roads
    if (ground.ready) this.addTerrain();
    if (levels.length) this.addLevelDecks(levels);
    this.addBridges(data.roads || [], data.decks);
    this.uploadPending(); // (the ground to the graphics chip now, so the page can let go of its copy)
    this.roadsData = data.roads || []; // (night.js puts street lights along them)
    // the road index for "nearest road" (the worker draws the roads; this page answers questions)
    for (const road of joinBridgeWays(data.roads || [])) {
      if ((road.f || 0) & 8) continue;
      const all = toXZ(road.p);
      if (all.length >= 2) this.indexRoad(road, all);
    }
    this.bridgeRoads = [];

    const blds = marketBuildings(villageBuildings(data.buildings || []));
    this.blds = blds;
    this.plazaSites=gatheringSpaceOverrides(blds);
    this.look = 'detailed';
    this.buildings = [];
    // older map files have no kit style per building: guess it from size, height and area
    const o = data.origin;
    this.coreAreas = o ? coreAreas((lat, lon) => [(lon - o.lon) * o.mLon, (lat - o.lat) * o.mLat]) : [];
    // The sidewalks now: the buildings' porches and steps keep clear of them (walkClearance). They
    // lie over the roads, which come later from the worker, so they are set aside until then.
    const inventory = await walks;
    this.walksData = inventory; // (for the smooth junctions, if there is no map worker)
    if (inventory) pavement(this, inventory, ground, densify, ribbon, rgb8,
      (x,z)=>coreAt(x,-z,this.coreAreas)==='brick');
    for (const c of [...this.chunks.values(), ...this.staticBatches.values()]) {
      if (!Object.keys(c.builders).length) continue;
      c.early = c.builders;
      c.builders = {};
    }
    this.baseReady = this.baseJob.then((base) => { if (base) this.takeBase(base); });
    this.baseJob = null;
    // the buildings themselves: see streamBuildings()
    this.buildingsLoading = blds.length > 0;
    onProgress(1, 'Ready');
  }

  /** What the map worker needs: the ground as loaded, and the map's water, roads and woods. */
  baseInput(data) {
    return {
      rect: data.rect, origin: data.origin, roads: data.roads, water: data.water, land: data.land, decks: data.decks, names: data.names,
    };
  }

  /**
   * Start making the ground, water and roads in a worker. Resolves with computeBase()'s result,
   * or null if there is no worker (old browser) or it failed: finishBase() then makes them here.
   */
  startBase(data) {
    const input = this.baseInput(data);
    this.baseInputData = input;
    const w = takeMapWorker();
    if (!w) return Promise.resolve(null);
    if (!ground.ready) { w.terminate(); return Promise.resolve(null); }
    const job = new Promise((res, rej) => {
      w.onmessage = (e) => { w.terminate(); if (e.data?.error) rej(new Error(e.data.error)); else res(e.data.base); };
      w.onerror = (e) => { w.terminate(); rej(new Error(e.message || 'map worker failed')); };
    });
    const G = ground;
    // heights, how the cells are split, the 10 m patches on steep land and the seabed (levelling
    // uses it): all the roads need
    w.postMessage({ ground: { x0: G.x0, z0: G.z0, cell: G.cell, nx: G.nx, nz: G.nz, h: G.h, flip: G.flip, seabed: G.seabed, fine: G.fine }, data: input });
    this.baseInWorker = true;
    return job.catch((err) => { console.warn('Map worker failed; building the map here instead', err); this.baseInWorker = false; return null; });
  }

  /**
   * The ground, water and roads as arrays, with no meshes (runs in the map worker, or here if
   * there is none). levelGround: level the terminal deck and lay the bridge decks first (the
   * worker's copy of the ground; the page's own was done in build()). The ground blocks are left
   * to the page (build), which makes them while the worker makes the roads.
   */
  computeBase(data, levelGround = false, walks = null) {
    this.data = data;
    const r = data.rect;
    this.rect = { minX: r.minX / 10, maxX: r.maxX / 10, minZ: -r.maxY / 10, maxZ: -r.minY / 10 };
    if (levelGround) {
      if (ground.ready && data.origin) ground.addLevelAreas(levelAreas(mapConfig.levelAreas, data.origin));
      this.addBridges(data.roads || [], data.decks);
    }
    for (const w of data.water || []) this.addArea(w.t ? 'tide' : 'water', w);
    for (const w of data.land || []) this.addArea('land', w);
    this.bridgeRoads = [];
    const roads = joinBridgeWays(data.roads || []);
    // Harbour Passage joined up where OSM leaves a gap (map.config.json trailLinks)
    const o = data.origin;
    if (o) {
      for (const t of mapConfig.trailLinks?.list || []) {
        roads.push({ k: 'trail', w: t.width || 3.5, f: 8, p: t.line.flatMap(([lat, lon]) => [Math.round((lon - o.lon) * o.mLon * 10), Math.round((lat - o.lat) * o.mLat * 10)]) });
      }
    }
    this.addSmoothJunctions(data, roads, walks);
    for (const road of roads) this.addRoad(road);
    if (ground.ready) this.addBridgeBarriers();
    // lift draped layers clear of the ground here too (the same as flushChunk would)
    const out = (builders) => {
      const o = {};
      for (const [layer, b] of Object.entries(builders)) {
        if (b.empty) continue;
        if (ground.ready && RAISE[layer] != null) b.raiseAbove(ground, RAISE[layer]);
        o[layer] = b.export();
      }
      return o;
    };
    const keyOf = new Map();
    for (const [k, c] of this.chunks) keyOf.set(c, k);
    const chunks = [...this.chunks].map(([key, c]) => ({ key, layers: out(c.builders) }));
    const batches = [...this.staticBatches].map(([key, c]) => ({ key, layer: c.layer, cells: [...c.cells].map((x) => keyOf.get(x)), layers: out(c.builders) }));
    this.roadGrid = new Map(); // (the page has its own)
    return { chunks, batches, bridgeRoads: this.bridgeRoads, barrierLog: this.barrierLog ?? null };
  }

  /** The chunk filed under key (chunkKey or 'global'). */
  chunkByKey(k) {
    if (k === 'global') return this.chunk(0, 0, true);
    const [i, j] = k.split(',').map(Number);
    return this.chunk((i + 0.5) * CHUNK, (j + 0.5) * CHUNK);
  }

  /**
   * After the buildings: wait for the water and roads if the worker hasn't handed them over yet
   * (or make them here if there is no worker).
   */
  async finishBase() {
    await this.baseReady;
    if (!this.baseTaken) this.takeBase(new World(null).computeBase(this.baseInputData, false, this.walksData)); // no worker
    this.baseInputData = null;
  }

  /**
   * The worker's water and roads, as soon as they come (between bursts of buildings): the
   * sidewalks (made in build()) go on after the roads in the same meshes, as before, and they go
   * to the graphics chip straight away, so the page can let go of its copy early.
   */
  takeBase(base) {
    this.baseTaken = true;
    this.baseMs = base.ms ?? null; // worker time, if it was made there
    const mine = new Set(); // the builders that came from the worker or the sidewalks
    for (const { key, layers } of base.chunks) {
      const c = this.chunkByKey(key);
      for (const [layer, b] of Object.entries(layers)) { c.builders[layer] = GeoBuilder.from(b); mine.add(c.builders[layer]); }
    }
    for (const { key, layer, cells, layers } of base.batches) {
      let batch = null;
      for (const k of cells) batch = staticBatchFor(this.staticBatches, key, this.chunkByKey(k), layer);
      if (!batch) continue;
      for (const [l, b] of Object.entries(layers)) { batch.builders[l] = GeoBuilder.from(b); mine.add(batch.builders[l]); }
    }
    this.bridgeRoads = base.bridgeRoads;
    this.barrierLog = base.barrierLog;
    const all = [...this.chunks.values(), ...this.staticBatches.values()];
    for (const c of all) {
      if (!c.early) continue;
      for (const [layer, b] of Object.entries(c.early)) {
        if (c.builders[layer]) c.builders[layer].append(b);
        else { c.builders[layer] = b; mine.add(b); }
      }
      c.early = null;
    }
    // make meshes of those only (a block of buildings may be half made: it stays as it is)
    this.uploading = true;
    for (const c of all) {
      const rest = {};
      for (const [layer, b] of Object.entries(c.builders)) if (!mine.has(b)) rest[layer] = b;
      if (Object.keys(rest).length === Object.keys(c.builders).length) continue;
      for (const layer of Object.keys(rest)) delete c.builders[layer];
      this.flushChunk(c);
      Object.assign(c.builders, rest);
    }
    this.uploading = false;
    this.uploadPending();
    // the tide may have been set before the water existed
    if (this.tideY) { const y = this.tideY; this.tideY = null; this.setTide(y); }
  }

  /**
   * Which ground grid points lie in a wood (1) or scrub (2): each map.json "green" outline of those
   * kinds filled row by row (even-odd, so holes stay open).
   */
  paintGreen(nx, nz, cell, x0, z0) {
    const out = new Uint8Array(nx * nz);
    const keys = Object.keys(PAINTED);
    for (const w of this.data?.green || []) {
      const v = keys.indexOf(w.c) + 1;
      if (!v) continue;
      const rings = [toXZ(w.p), ...(w.h || []).map(toXZ)].filter((r) => r.length >= 3);
      if (!rings.length) continue;
      let minZ = Infinity; let maxZ = -Infinity;
      for (const [, z] of rings[0]) { minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
      const j0 = Math.max(0, Math.ceil((minZ - z0) / cell));
      const j1 = Math.min(nz - 1, Math.floor((maxZ - z0) / cell));
      const xs = [];
      for (let j = j0; j <= j1; j++) {
        const z = z0 + j * cell;
        xs.length = 0;
        for (const r of rings) {
          for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
            const [ax, az] = r[a]; const [bx, bz] = r[b];
            if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
          }
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const i0 = Math.max(0, Math.ceil((xs[k] - x0) / cell));
          const i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / cell));
          for (let i = i0; i <= i1; i++) out[j * nx + i] = v;
        }
      }
    }
    return out;
  }

  /** Turn a chunk's finished geometry into meshes (anything added later gets meshes of its own). */
  flushChunk(c) {
    for (const [layer, b] of Object.entries(c.builders)) {
      if (b.empty) continue;
      if (ground.ready && RAISE[layer] != null) b.raiseAbove(ground, RAISE[layer]);
      const bld = layer === 'buildings';
      // buildings keep their shape in the page (taps ray-cast against it), the rest lives on the GPU
      const mesh = new THREE.Mesh(gpuOnly(b.toGeometry(), bld ? ['position', 'index'] : []), bld ? kitMaterial(this.renderer) : this.material(layer));
      if (!bld) mesh.renderOrder = LAYERS[layer].order;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrixWorld(true);
      if (bld) {
        mesh.userData.look = 'detailed';
        mesh.userData.chunk = c;
        c.detailed = true;
        this.buildingMeshes.push(mesh);
        mesh.layers.enable(mirrorLayer);
      }
      if (layer === 'slip') {
        this.slipMesh=mesh;
        mesh.name='Market Slip waves';
        mesh.visible=false;
        mesh.geometry.boundingSphere.radius+=.4;
      }
      if (layer === 'slipFlat') this.slipFlat=mesh;
      if (layer === 'tide' || layer === 'slip' || layer === 'slipFlat') (this.tideMeshes ||= []).push(mesh);
      this.scene.add(mesh);
      c.meshes.push(mesh);
      if (this.buildingsLoading || this.uploading) (this.toUpload ||= []).push(mesh);
    }
    c.builders = {};
    if (c.detailed) this.showChunkLook(c);
  }

  /** Behind the loading screen: hand what's been made so far to the graphics chip now. */
  uploadPending() {
    const list = this.toUpload || [];
    this.toUpload = [];
    uploadNow(this.renderer, list);
  }

  /** Is this mesh one to show under the current look? (Detailed blocks hide their plain boxes.) */
  shows(m) {
    const look = m.userData.look;
    if (!look) return true;
    if (this.buildingsHidden) return false;
    if (look === 'detailed') return this.look === 'detailed';
    return this.look === 'basic' || !m.userData.chunk?.detailed;
  }

  showChunkLook(c) {
    for (const m of c.meshes) if (m.userData.look) m.visible = this.shows(m) && (c.inView ?? true);
  }

  /**
   * The parks, woods and buildings, once the map is already on screen: block by block (500 m chunks), nearest to
   * focus() first, in short bursts between frames, so the view fills in outward from where you're
   * looking while the map stays usable. Building them all before showing anything used to be the
   * longest part of the wait on a phone.
   */
  /**
   * Have the buildings within r of (x, z) all been made? (They stream in nearest-first from
   * where the view was when streaming started.)
   */
  builtNear(x, z, r) {
    if (!this.buildingsLoading) return true;
    const f = this.streamFocus;
    return !!f && Math.hypot(x - f.x, z - f.z) + r * 0.75 < this.streamedTo;
  }

  /**
   * opts.burst: ms of work between handing back to the page (short while the map is on screen,
   * long behind the loading screen); opts.onProgress(fraction) after each block.
   */
  async streamBuildings(focus = () => ({ x: 0, z: 0 }), onDone = () => {}, opts = {}) {
    const blds = this.blds || [];
    const buckets = new Map(); // chunk key (as builder() files it) -> { areas, blds }
    const put = (k) => { if (!buckets.has(k)) buckets.set(k, { areas: [], blds: [] }); return buckets.get(k); };
    for (const w of this.data?.green || []) {
      if (ground.ready && PAINTED[w.c]) continue; // in the ground's colours (paintGreen)
      const outer = toXZ(w.p);
      if (outer.length < 3) continue;
      let cx = 0; let cz = 0; let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
      for (const [x, z] of outer) {
        cx += x; cz += z;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const big = maxX - minX > CHUNK || maxZ - minZ > CHUNK; // the same test as addArea
      put(big ? 'global' : chunkKey(cx / outer.length, cz / outer.length)).areas.push(w);
    }
    for (let i = 0; i < blds.length; i++) {
      const outer = toXZ(blds[i].p);
      if (!outer.length) continue;
      let cx = 0; let cz = 0;
      for (const [x, z] of outer) { cx += x; cz += z; }
      put(chunkKey(cx / outer.length, cz / outer.length)).blds.push(i);
    }
    this.bldBuckets = new Map();
    for (const [k, v] of buckets) if (v.blds.length && k !== 'global') this.bldBuckets.set(k, v.blds);
    const f = focus();
    this.streamFocus = { x: f.x, z: f.z };
    this.streamedTo = 0;
    const centre = (k) => {
      if (k === 'global') return -1; // the big woods first: they reach across many blocks
      const [i, j] = k.split(',').map(Number);
      return Math.hypot((i + 0.5) * CHUNK - f.x, (j + 0.5) * CHUNK - f.z);
    };
    const order = [...buckets.keys()].sort((a, b) => centre(a) - centre(b));
    // short bursts of work, handing back in between so frames and taps go through
    const yieldNow = () => new Promise((res) => requestAnimationFrame(() => res()));
    let t0 = performance.now();
    const pause = async () => { if (performance.now() - t0 > (opts.burst?.() ?? 40)) { await yieldNow(); t0 = performance.now(); } };
    let done = 0;
    for (const k of order) {
      const { areas, blds: all } = buckets.get(k);
      for (const w of areas) { this.addArea(w.c && LAYERS[w.c] ? w.c : 'park', w); await pause(); }
      // kit detail only near the view (the rest get plain boxes below)
      const list = centre(k) < DETAIL_NEAR ? all : [];
      for (const i of list) {
        const pre = this.prepareBuilding(blds[i]);
        if (pre) this.addBuilding(blds[i], i, pre);
        await pause();
      }
      const c = this.chunks.get(k);
      if (c) { this.flushChunk(c); c.flushed = true; }
      this.uploadPending();
      this.streamedTo = Math.max(this.streamedTo, centre(k));
      opts.onProgress?.(++done / order.length);
    }
    for (const c of this.chunks.values()) this.flushChunk(c); // any that landed in a block already done
    this.uploadPending();
    // Green-area buckets are visited in 500 m order. Finish their 1 km batches once,
    // after every contributing bucket has been visited, during the startup loading screen.
    for (const c of this.staticBatches.values()) {
      if (!Object.keys(c.builders).length) continue;
      this.flushChunk(c);
      this.uploadPending();
      await pause();
    }
    await this.buildBasic(pause);
    this.buildingsLoading = false;
    this.lastVis = null;
    onDone();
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
    const b = this.builder(cx, cz, layer, big);
    // Only split flat tidal polygons overlapping the Market Slip pilot.
    if (layer==='tide' && ground.ready && !item.d && minX< -345 && maxX> -465 && minZ< -215 && maxZ> -300) {
      return addFlatPolygon(b,outer,holes,item.y||0,{
        near:this.builder(0,0,'slip',true),far:this.builder(0,0,'slipFlat',true)
      });
    }
    if (!ground.ready || ((layer === 'water' || layer === 'tide') && !item.d)) addFlatPolygon(b, outer, holes, item.y || 0);
    else this.addDraped(b, outer, holes, LIFT[layer] ?? 0.05);
  }

  /** A polygon laid on the ground: triangulated, then split into small triangles that follow it. */
  addDraped(b, outer, holes, lift) {
    const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const holeV = (holes || []).filter((h) => h.length >= 3).map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holeV); } catch { return; }
    const all = contour.concat(...holeV);
    const stack = [];
    for (const [i, j, k] of tris) {
      stack.push(all[i].x, all[i].y, all[j].x, all[j].y, all[k].x, all[k].y);
      while (stack.length) {
        const cz = stack.pop(); const cx = stack.pop();
        const bz = stack.pop(); const bx = stack.pop();
        const az = stack.pop(); const ax = stack.pop();
        const ab = (bx - ax) ** 2 + (bz - az) ** 2;
        const bc = (cx - bx) ** 2 + (cz - bz) ** 2;
        const ca = (ax - cx) ** 2 + (az - cz) ** 2;
        const m = Math.max(ab, bc, ca);
        if (m <= DRAPE_AREA * DRAPE_AREA) {
          b.tri(this.gv(b, ax, az, lift), this.gv(b, bx, bz, lift), this.gv(b, cx, cz, lift));
          continue;
        }
        // split the longest edge in half (both triangles sharing it split it the same way)
        if (m === ab) { const mx = (ax + bx) / 2; const mz = (az + bz) / 2; stack.push(ax, az, mx, mz, cx, cz, mx, mz, bx, bz, cx, cz); }
        else if (m === bc) { const mx = (bx + cx) / 2; const mz = (bz + cz) / 2; stack.push(ax, az, bx, bz, mx, mz, ax, az, mx, mz, cx, cz); }
        else { const mx = (cx + ax) / 2; const mz = (cz + az) / 2; stack.push(ax, az, bx, bz, mx, mz, mx, mz, bx, bz, cx, cz); }
      }
    }
  }

  /**
   * Where several streets meet in a smoothJunctions box (map.config.json), draw them as one
   * smooth surface with curb returns, with red brick sidewalks along the curbs (src/junction-paving.js).
   * addRoadPiece then draws only the parts of those streets outside the box.
   */
  addSmoothJunctions(data, roads, walks) {
    this.smoothJunctions = [];
    const boxes = junctionBoxes(mapConfig.smoothJunctions?.list, data.origin);
    if (!ground.ready || !boxes.length) return;
    const o = data.origin;
    const same = walks?.origin && ['lat', 'lon', 'mLat', 'mLon'].every((k) => Math.abs(o[k] - walks.origin[k]) < 1e-5);
    // (King and Germain are paved out to their sidewalks by sidewalks.js: CURB_PROFILED)
    const lines = roads.filter((r) => !((r.f || 0) & 10)).map((r) => ({ pts: toXZ(r.p), hw: r.w / 2, k: r.k, wide: CURB_PROFILED.has(data.names?.[r.n]) }));
    const walkLines = same ? walks.rows.map(([, , width, , p]) => {
      const pts = [];
      for (let i = 0; i < p.length; i += 2) pts.push([p[i] / 10, p[i + 1] / 10]);
      return { pts, w: width || 2.5 };
    }) : [];
    const brick = rgb8(0x9c5046);
    for (const box of boxes) {
      const res = smoothBox(box, lines, walkLines);
      this.smoothJunctions.push({ box, quiet: res.quiet });
      const cx = (box.minX + box.maxX) / 2; const cz = (box.minZ + box.maxZ) / 2;
      // the road: one draped surface, corners shared
      const b = this.builder(cx, cz, 'pave');
      const seen = new Map();
      const v = (x, z) => {
        const k = `${Math.round(x * 100)},${Math.round(z * 100)}`;
        let i = seen.get(k);
        if (i == null) { i = this.pavedVertex(b, x, z, LIFT.pave); seen.set(k, i); }
        return i;
      };
      for (const [ax, az, bx, bz, qx, qz] of triangles(res.road, 6)) b.tri(v(ax, az), v(bx, bz), v(qx, qz));
      // the red brick sidewalks along every curb (pavers in metres, as the City's sidewalks), and
      // the curb face down to the road
      const w = this.builder(cx, cz, 'curbwalk');
      const top = (x, z) => grade(ground, x, z) + 0.27;
      const tint = (x, z) => { const s = ground.shadeAt(x, z) / 1.25; return brick.map((c) => Math.min(255, Math.round(c * s))); };
      const bv = (x, z) => w.vert(x, top(x, z), z, tint(x, z), x, z, 2);
      for (const [ax, az, bx, bz, qx, qz] of triangles(res.walk, 4)) {
        const i = bv(ax, az); bv(bx, bz); bv(qx, qz);
        w.tri(i, i + 1, i + 2);
      }
      for (const { outer, holes } of res.walk) {
        for (const ring of [outer, ...holes]) {
          for (let k = 0; k < ring.length; k++) {
            const [ax, az] = ring[k]; const [bx, bz] = ring[(k + 1) % ring.length];
            const l = Math.hypot(bx - ax, bz - az);
            if (l < 1e-3) continue;
            const mx = (ax + bx) / 2; const mz = (az + bz) / 2; const nx = -(bz - az) / l * 0.35; const nz = (bx - ax) / l * 0.35;
            if (res.onRoad(mx + nx, mz + nz) === res.onRoad(mx - nx, mz - nz)) continue;
            const ya = top(ax, az); const yb = top(bx, bz);
            const i = w.vert(ax, ya, az, [135, 129, 117]);
            w.vert(ax, ya - 0.28, az, [38, 36, 34]);
            w.vert(bx, yb, bz, [135, 129, 117]);
            w.vert(bx, yb - 0.28, bz, [38, 36, 34]);
            w.tri(i, i + 1, i + 3); w.tri(i, i + 3, i + 2);
          }
        }
      }
    }
  }

  addRoad(road) {
    const f = road.f || 0;
    // Tunnels are drawn as normal streets on the ground: in the city they are short covered
    // stretches under buildings (which are raised over them).
    const all = toXZ(road.p);
    if (all.length < 2) return;
    if (!(f & 8)) this.indexRoad(road, all);
    const bridge = ground.ready && f & 2;
    // short pieces so the ribbon follows the hills; bridges (ramps) are also rounded through
    // their bends so the deck and its barriers curve smoothly
    const local=ground.ready && Math.abs(all[0][0])<700 && Math.abs(all[0][1]+350)<700;
    const dense = bridge ? densify(smoothLine(all), 10) : densify(all, local ? 7 : ground.ready ? DRAPE : 100);
    const hw = road.w / 2;
    // a bridge joined from pieces of different widths (see joinBridgeWays) widens gradually
    const base = bridge ? taperWidths(all, road.ws, dense, hw) : null;
    const bw = bridge ? this.bridgeWidths(dense, base) : null;
    if (bridge) this.bridgeRoads.push({ pts: dense, hw, wide: bw.wide, median: bw.median, ys: deckYs(dense) });
    // split long roads so each piece lands in the chunk it is in
    let piece = [dense[0]];
    let start = 0;
    let len = 0;
    for (let i = 1; i < dense.length; i++) {
      len += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
      piece.push(dense[i]);
      if (len > 150 && i < dense.length - 1) {
        this.addRoadPiece(road, piece, piece[0] === dense[0], false, bw && bw.wide.slice(start, start + piece.length), base && base.slice(start, start + piece.length));
        // the next piece overlaps this one by a step, so the join needs no cap
        piece = [dense[i - 1], dense[i]];
        start = i - 1;
        len = 0;
      }
    }
    this.addRoadPiece(road, piece, piece[0] === dense[0], true, bw && bw.wide.slice(start, start + piece.length), base && base.slice(start, start + piece.length));
  }

  /**
   * A bridge carrying two one-way carriageways is drawn in OSM as two lines a few metres apart:
   * widen each deck on the inside to meet the other, so it is one deck with no gap down the
   * middle. wide[i] = [left, right] half-widths; median[i][side] = half the distance to the twin on
   * that side, 0 if none (each twin draws its own half of the barrier between them).
   */
  bridgeWidths(pts, hwIn) {
    const hwAt = Array.isArray(hwIn) ? (i) => hwIn[i] : () => hwIn;
    const median = pts.map(() => [0, 0]);
    const twinId = pts.map(() => [null, null]);
    const wide = pts.map((p, i) => {
      const q = pts[Math.min(pts.length - 1, i + 1)];
      const o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0]; const dz = q[1] - o[1];
      const l = Math.hypot(dx, dz) || 1;
      const twin = ground.twinDeck(p[0], p[1], 'road', dx / l, dz / l);
      const hw = hwAt(i);
      const w = [hw, hw]; // [left (+normal), right]
      if (twin) {
        const side = (twin.x - p[0]) * (-dz / l) + (twin.z - p[1]) * (dx / l) > 0 ? 0 : 1;
        w[side] = Math.max(hw, twin.d / 2 + 0.6);
        median[i][side] = twin.d / 2; // where the two decks meet
        twinId[i][side] = twin.s.id;
      }
      return w;
    });
    // where ramps meet, the twin test flickers on and off: keep only joins 40 m long or more
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    for (const k of [0, 1]) {
      for (let i = 0; i < pts.length;) {
        if (!median[i][k]) { i++; continue; }
        let j = i;
        while (j < pts.length && median[j][k]) j++;
        if (cum[j - 1] - cum[i] < 40 && j - i < pts.length) for (let m = i; m < j; m++) { median[m][k] = 0; wide[m][k] = hwAt(m); }
        i = j;
      }
    }
    return { wide, median, twinId };
  }

  /**
   * Barriers along the edges of every road bridge, traced around the outline of the decks as
   * drawn: each deck's two sides and its ends, minus the parts that lie on another deck at the
   * same level (where a ramp joins, or the other carriageway of a twin) or on a road on the ground
   * at the same height (where a deck meets the street). What is left is cut exactly where it
   * meets the other deck's edge, so the barriers of a ramp and of the road it joins meet with no
   * gap. Free ends (where a bridge comes down onto the road) stay open. Twin carriageways get one
   * barrier down the middle.
   */
  addBridgeBarriers() {
    const items = this.bridgeRoads;
    if (!items.length) return;
    this.barrierLog = import.meta.env?.DEV ? [] : null; // for checking barrier ends in development
    const key = (p) => `${Math.round(p[0])},${Math.round(p[1])}`;
    const ends = new Map();
    for (const it of items) for (const p of [it.pts[0], it.pts[it.pts.length - 1]]) ends.set(key(p), (ends.get(key(p)) || 0) + 1);
    // each deck's outline as drawn (see ribbon()), joined ends pushed 1 m on so neighbours overlap
    for (const it of items) {
      const { pts, hw, wide } = it;
      const N = miters(pts);
      it.L = pts.map((p, i) => [p[0] + N[i][0] * wide[i][0] * N[i][2], p[1] + N[i][1] * wide[i][0] * N[i][2]]);
      it.R = pts.map((p, i) => [p[0] - N[i][0] * wide[i][1] * N[i][2], p[1] - N[i][1] * wide[i][1] * N[i][2]]);
      it.free = [pts[0], pts[pts.length - 1]].map((p) => ends.get(key(p)) < 2 && !onOtherLine(items, it, p));
      const n = pts.length;
      for (const [k, j] of [[0, 1], [n - 1, n - 2]]) {
        if (it.free[k === 0 ? 0 : 1]) continue;
        const dx = pts[k][0] - pts[j][0]; const dz = pts[k][1] - pts[j][1];
        const l = Math.hypot(dx, dz) || 1;
        for (const side of [it.L, it.R]) side[k] = [side[k][0] + dx / l, side[k][1] + dz / l];
      }
      it.poly = it.L.concat(it.R.slice().reverse());
      let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
      for (const [x, z] of it.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      it.box = [x0, x1, z0, z1];
    }
    // decks by 100 m grid cell of their box, so a test looks only at the decks near it
    const DG = 100;
    const deckGrid = new Map();
    for (const it of items) {
      const [x0, x1, z0, z1] = it.box;
      for (let i = Math.floor(x0 / DG); i <= Math.floor(x1 / DG); i++) {
        for (let j = Math.floor(z0 / DG); j <= Math.floor(z1 / DG); j++) {
          const k = `${i},${j}`;
          if (!deckGrid.has(k)) deckGrid.set(k, []);
          deckGrid.get(k).push(it);
        }
      }
    }
    // is (x, z) on the road surface of another deck at about height y, or of a street there?
    const covered = (self, x, z, y) => {
      for (const it of deckGrid.get(`${Math.floor(x / DG)},${Math.floor(z / DG)}`) || []) {
        if (it === self) continue;
        const [x0, x1, z0, z1] = it.box;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        if (!inside(it.poly, x, z)) continue;
        if (Math.abs(lineY(it, x, z) - y) < 2.5) return true;
      }
      const g = this.gridSize;
      for (const sgm of this.roadGrid.get(`${Math.floor(x / g)},${Math.floor(z / g)}`) || []) {
        const f = sgm.road.f || 0;
        if (f & 2 || f & 8) continue;
        const dx = sgm.bx - sgm.ax; const dz = sgm.bz - sgm.az;
        const l2 = dx * dx + dz * dz || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - sgm.ax) * dx + (z - sgm.az) * dz) / l2));
        if (Math.hypot(x - sgm.ax - dx * t, z - sgm.az - dz * t) < sgm.road.w / 2 && Math.abs(ground.heightAt(x, z) - y) < 1) return true;
      }
      return false;
    };
    for (const it of items) {
      const n = it.pts.length;
      const b = this.builder(it.pts[0][0], it.pts[0][1], 'barrier');
      // the outline as edges, each with its own heights and inward direction
      const edges = [];
      const side = (P, sign) => {
        for (let i = 0; i < n - 1; i++) edges.push({ a: P[i], b: P[i + 1], ya: it.ys[i], yb: it.ys[i + 1], sign, face: true });
      };
      side(it.L, -1);
      side(it.R, 1);
      if (!it.free[1]) edges.push({ a: it.L[n - 1], b: it.R[n - 1], ya: it.ys[n - 1], yb: it.ys[n - 1], sign: 1, face: true, cap: true });
      if (!it.free[0]) edges.push({ a: it.R[0], b: it.L[0], ya: it.ys[0], yb: it.ys[0], sign: 1, face: true, cap: true });
      // cut each edge into the parts that are not covered: test just outside the edge
      const runs = [];
      for (const e of edges) {
        const ex = e.b[0] - e.a[0]; const ez = e.b[1] - e.a[1];
        const L = Math.hypot(ex, ez);
        if (L < 0.01) continue;
        // inward = towards the deck: for the left side -normal, for the right +normal; caps point back
        let ix = -ez / L; let iz = ex / L;
        if (e.cap) { ix = -ix; iz = -iz; }
        if (e.sign < 0) { ix = -ix; iz = -iz; }
        e.in = [ix, iz];
        const test = (t) => {
          const x = e.a[0] + ex * t - ix * 0.3; const z = e.a[1] + ez * t - iz * 0.3;
          return covered(it, x, z, e.ya + (e.yb - e.ya) * t);
        };
        const k = Math.max(1, Math.ceil(L / 1));
        let prevT = 0; let prevC = test(0);
        let runStart = prevC ? null : 0;
        for (let j = 1; j <= k; j++) {
          const t = j / k;
          const c = test(t);
          if (c !== prevC) {
            // find where it changes, to a few centimetres
            let lo = prevT; let hi = t;
            for (let r = 0; r < 6; r++) { const m = (lo + hi) / 2; if (test(m) === prevC) lo = m; else hi = m; }
            const cut = (lo + hi) / 2;
            // run on 0.6 m past the cut, into the corner, so it meets the other deck's barrier
            const over = 0.6 / L;
            if (c) { runs.push([e, runStart, Math.min(1, cut + over)]); runStart = null; } else runStart = Math.max(0, cut - over);
          }
          prevT = t; prevC = c;
        }
        if (runStart != null) runs.push([e, runStart, 1]);
      }
      for (const [e, t0, t1] of runs) this.barrierAlong(b, e, t0, t1, BARRIER_HW, 0.05 + BARRIER_HW);
      // the barrier between twin carriageways: each draws its half, on the middle line
      const N = miters(it.pts);
      for (const k of [0, 1]) {
        const sign = k === 0 ? 1 : -1;
        let run = [];
        const flush = () => {
          for (let j = 0; j < run.length - 1; j++) {
            const i = run[j]; const i2 = run[j + 1];
            const at = (q, o) => [it.pts[q][0] + N[q][0] * o * N[q][2] * sign, it.pts[q][1] + N[q][1] * o * N[q][2] * sign];
            const e = { a: at(i, it.median[i][k]), b: at(i2, it.median[i2][k]), ya: it.ys[i], yb: it.ys[i2] };
            const ex = e.b[0] - e.a[0]; const ez = e.b[1] - e.a[1]; const L = Math.hypot(ex, ez) || 1;
            // inward = back towards this deck's centre
            let ix = -ez / L; let iz = ex / L;
            if (ix * N[i][0] * sign + iz * N[i][1] * sign > 0) { ix = -ix; iz = -iz; }
            e.in = [ix, iz];
            this.barrierAlong(b, e, 0, 1, BARRIER_HW / 2, BARRIER_HW / 2, false);
          }
          run = [];
        };
        for (let i = 0; i < n; i++) { if (it.median[i][k]) run.push(i); else flush(); }
        flush();
      }
    }
  }

  /**
   * A barrier along part [t0, t1] of edge e, set in from it by `inset` (to its centre), half as
   * thick as bhw; with face, also the deck's dark side face below the edge.
   */
  barrierAlong(b, e, t0, t1, bhw, inset, face = true) {
    if (t1 - t0 < 1e-4) return;
    const P = (t, o) => [e.a[0] + (e.b[0] - e.a[0]) * t + e.in[0] * o, e.a[1] + (e.b[1] - e.a[1]) * t + e.in[1] * o];
    const Y = (t) => e.ya + (e.yb - e.ya) * t;
    const wall = (o, col, low, high) => {
      const [ax, az] = P(t0, o); const [bx, bz] = P(t1, o);
      const v = b.vert(ax, high(t0), az, col);
      b.vert(bx, high(t1), bz, col);
      b.vert(bx, low(t1, bx, bz), bz, col);
      b.vert(ax, low(t0, ax, az), az, col);
      b.tri(v, v + 1, v + 2);
      b.tri(v, v + 2, v + 3);
    };
    const top = (t) => Y(t) + BARRIER_H;
    if (this.barrierLog) this.barrierLog.push([...P(t0, inset), Y(t0), ...P(t1, inset), Y(t1), face ? 1 : 0]);
    wall(inset - bhw, CONCRETE_SIDE, (t) => Y(t), top);
    wall(inset + bhw, CONCRETE_SIDE, (t) => Y(t), top);
    {
      const [a1x, a1z] = P(t0, inset - bhw); const [b1x, b1z] = P(t1, inset - bhw);
      const [a2x, a2z] = P(t0, inset + bhw); const [b2x, b2z] = P(t1, inset + bhw);
      const v = b.vert(a1x, top(t0), a1z, CONCRETE_TOP);
      b.vert(b1x, top(t1), b1z, CONCRETE_TOP);
      b.vert(b2x, top(t1), b2z, CONCRETE_TOP);
      b.vert(a2x, top(t0), a2z, CONCRETE_TOP);
      b.tri(v, v + 1, v + 2);
      b.tri(v, v + 2, v + 3);
    }
    // the deck's side face, from the deck down 1.8 m (never below the ground)
    if (face) wall(0, EDGE, (t, x, z) => Math.min(Y(t) - 0.1, Math.max(Y(t) - 1.8, ground.heightAt(x, z))), (t) => Y(t));
  }

  addRoadPiece(road, pts, first = true, last = true, wideIn = null, baseIn = null) {
    const f = road.f || 0;
    const drivable = !(f & 8);
    // a bridge deck runs straight between its ends (see ground.addDecks), drawn solid
    const bridge = ground.ready && f & 2;
    const layer = bridge ? 'bridge' : road.k === 'trail' ? 'trail' : !drivable ? 'path' : MAJOR.has(road.k) ? 'major' : 'road';
    const hw = road.w / 2;
    const mid = pts[Math.floor(pts.length / 2)];
    const b = this.builder(mid[0], mid[1], layer);
    const lift = LIFT[layer];
    // y at a point: the deck for a bridge, else the ground (each vertex on its own spot)
    const ys = bridge ? deckYs(pts) : null;
    // a deck is lit like a road on the ground climbing as steeply (the same shade where they meet)
    const lit = ys && deckShades(pts, ys);
    const put = (bb, x, z, i, up) => (ys ? bb.vert(x, ys[i] + up, z, lit[i]) : drivable ? this.pavedVertex(bb,x,z,lift+up) : this.gv(bb, x, z, lift + up));
    const wide = ys ? wideIn ?? this.bridgeWidths(pts, hw).wide : null;
    // inside a smooth junction box the street is part of one shape (addSmoothJunctions): only
    // the parts outside it are drawn here, overlapping it by INSET
    const boxes = drivable && !bridge ? (this.smoothJunctions || []).filter((j) => pts.some(([x, z]) => inBox(j.box, x, z, -hw - 1))) : [];
    const hwAt = (i) => (baseIn ? baseIn[i] : hw);
    if (!boxes.length) {
      ribbon(b, pts, hw, put, wide);
      // round-ish caps so joins and intersections look filled
      if (first) disc(b, pts, 0, hwAt(0), put);
      if (last) disc(b, pts, pts.length - 1, hwAt(pts.length - 1), put);
      for (let i = 1; i < pts.length - 1; i++) {
        if (turnAngle(pts[i - 1], pts[i], pts[i + 1]) > 0.5) disc(b, pts, i, hwAt(i), put);
      }
    } else {
      let runs = [pts];
      for (const j of boxes) runs = runs.flatMap((r) => outsideRuns(r, j.box));
      const inner = (p) => boxes.some((j) => inBox(j.box, p[0], p[1], INSET));
      for (const r of runs) {
        // (put's i indexes heights only on bridges, which never come here)
        ribbon(b, r, hw, put);
        if (first && r[0] === pts[0] && !inner(r[0])) disc(b, r, 0, hwAt(0), put);
        if (last && r[r.length - 1] === pts[pts.length - 1] && !inner(r[r.length - 1])) disc(b, r, r.length - 1, hwAt(pts.length - 1), put);
        for (let i = 1; i < r.length - 1; i++) {
          if (turnAngle(r[i - 1], r[i], r[i + 1]) > 0.5) disc(b, r, i, hw, put);
        }
      }
    }
    if (drivable && CENTER_LINE.has(road.k) && !(f & 1) && road.w >= 6) {
      const solid = MAJOR.has(road.k);
      const m = this.builder(mid[0], mid[1], bridge ? 'deckmark' : 'marking');
      const up = LIFT.marking - lift;
      const putM = (bb, x, z, i) => put(bb, x, z, i, up);
      // no centre line across a smoothed junction (as on a real street)
      const quiet = boxes.flatMap((j) => j.quiet);
      const lines = quiet.length ? clearOf(densify(pts, 1), quiet) : [pts];
      for (const l of lines) {
        if (solid) ribbon(m, l, 0.12, putM);
        else dashes(m, l, 0.1, 3, 6, putM);
      }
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

  /** Outline (walls facing out), holes, ground and heights of a map.json building, or null. */
  prepareBuilding(item) {
    const site=this.plazaSites?.get(item);
    if(site===null) return null;
    const outer=site || toXZ(item.p);
    if (outer.length < 3) return null;
    // houses along a row: which lot each wall edge belongs to (painted per house)
    let houses = item.hs && item.hs.length === outer.length ? item.hs : null;
    if (areaXZ(outer) > 0) {
      outer.reverse(); // walls face outward
      // reversed, edge i runs between what were corners n-1-i and n-2-i
      if (houses) { const n = houses.length; const h = houses; houses = h.map((_, i) => h[(2 * n - 2 - i) % n]); }
    }
    // lidar strips under 1.5 m wide (fences, signs, edges of a neighbour) would stand up as lone walls
    const box = orientedBox(outer);
    if (box && box.half * 2 < 1.5) return null;
    const holes = (item.h || []).map(toXZ).filter((h) => h.length >= 3).map((h) => (areaXZ(h) < 0 ? h.reverse() : h));
    let cx = 0;
    let cz = 0;
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    // heights are above the lowest ground the building stands on (lidar heights are measured
    // that way), so on a slope the walls reach down to the low side and the roof stays level
    let base = Infinity;
    for (const [x, z] of outer) {
      cx += x; cz += z;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      base = Math.min(base, ground.heightAt(x, z));
    }
    cx /= outer.length;
    cz /= outer.length;
    base = Math.min(base, ground.heightAt(cx, cz));
    const lift = item.m || 0;
    // a building stepping down a cliff: the build stores the ground its height counts from (gy, so
    // the roof sits where the lidar measured it) and the walls run down to the grid
    // (scripts/terrain.mjs groundUnderBuildings)
    const roofBase = item.gy != null ? Math.max(base, item.gy / 10) : base;
    const pre={ site, outer, holes, houses, cx, cz, minX, maxX, minZ, maxZ, base, roofBase, lift, bottom: base + lift, top: roofBase + Math.max(lift + 2, item.z || 8) };
    if(item.village) Object.assign(pre,villageHeight(item));
    return pre;
  }

  addBuilding(item, index, pre) {
    const { outer, holes, cx, cz, minX, maxX, minZ, maxZ, base, lift, bottom, top } = pre;
    const b = this.builder(cx, cz, 'buildings');
    const hash = (index * 2654435761) >>> 0;
    let style = isRound(outer) ? 'i' : item.k; // tanks and silos: plain metal, no windows
    if (!style) {
      const area = Math.abs(areaXZ(outer));
      style = styleFor({ area, height: item.z || 8, use: null, core: coreAt(cx, -cz, this.coreAreas), roof: item.r });
    }
    b.footDm = Math.round(bottom * 10);
    const plan = (style === 'b' || style === 'c') && coreAt(cx, -cz, this.coreAreas) === 'brick'
      ? elevationPlan({ x: cx, z: cz, height: top - bottom, style, area: Math.abs(areaXZ(outer)),
        roof: item.r, lift, divided: !!pre.houses, core: 'brick' }) : null;
    const facade = plan && { plan, clearance: this.walkClearance, nearest: (x, z) => this.nearestRoad(x, z, 27, 25),
      terrain: (x, z) => ground.heightAt(x, z) };
    const civic=civicSite(pre);
    const sanctuary=germainSite(pre);
    const landmark=civic?.id || sanctuary?.id || landmarkFor(pre);
    const neighbour=nearbySite(pre);
    const kit = item.village ? villageStack(b,item.village)
      : civic ? civicBuilding(b,pre,civic,hash)
      : sanctuary ? church(b,pre,sanctuary)
      : neighbour ? backdrop(b,pre,neighbour,hash)
      : landmark==='bandstand' ? bandstand(b,pre,ground)
      : landmark==='market' ? market(b,pre)
      : landmark==='stage' ? stage(b,pre,ground)
      : addKitBuilding(b, outer, holes, { facade, bottom, top, base, style, hash, roof: item.r, rise: item.q != null ? item.q / 10 : null, roofColour: item.c, houses: pre.houses, houseRoofs: item.hr, lift, roofBase: pre.roofBase });
    if(civic?.id==='cityMarket'){
      marketLane(b,ground);
      marketArch(b,ground);
    }
    if(civic?.id==='bgc'){
      clubGrounds(b,ground);
      (this.chunk(cx,cz).details ||= []).push({club:true});
    }
    if(item.village?.n===0) (this.chunk(cx,cz).details ||= []).push({village:true});
    if(landmark==='stage') {
      shore(b,ground);
      const c=this.chunk(cx,cz);
      (c.details ||= []).push({plaza:true});
    }
    const eave = kit.eave;
    // for its shadow on the ground (shadows.js), made when the camera comes near
    // outlines kept flat (x, z, x, z …): nested [x, z] pairs for every building cost ~45 MB
    const flat = new Float32Array(outer.length * 2);
    outer.forEach(([x, z], i) => { flat[i * 2] = x; flat[i * 2 + 1] = z; });
    (this.chunk(cx, cz).shadowSrc ||= []).push(...(kit.shadows || [{ pts: flat, base, top }]));
    // doors, steps, porches and bay windows: kept as a recipe, built when the camera comes near
    if (!landmark && (style === 'h' || style === 'o' || style === 'w' || style === 'b') && !holes.length && Math.abs(areaXZ(outer)) < 600 && lift < 1) {
      const c = this.chunk(cx, cz);
      (c.details ||= []).push({ pts: flat, style, hash, eave, top, bottom, floorH: kit.floorH, wallHex: kit.wallHex });
    }

    // collision index (outer ring only): made once per building (blocks can be rebuilt)
    this.indexBuilding(index, flat, pre, eave);
  }

  indexBuilding(index, flat, pre, eave) {
    const { minX, maxX, minZ, maxZ, bottom, top, lift } = pre;
    this.bldByIndex ||= [];
    const had = this.bldByIndex[index];
    if (had) { had.eave = eave; return; }
    const bld = { pts: flat, minX, maxX, minZ, maxZ, bottom, top, eave, lift };
    this.bldByIndex[index] = bld;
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
    // a pitched roof's outline goes round the eaves (the tops of the walls)
    return { ring, top: this.look === 'basic' ? best.top : best.eave ?? best.top };
  }

  /**
   * The building whose footprint contains (x, z) (the tallest, if parts overlap), or null.
   * Returns { ring: [[x, z], ...], pts (flat x, z), top }.
   */
  buildingUnder(x, z) {
    const list = this.bldGrid.get(`${Math.floor(x / this.gridSize)},${Math.floor(z / this.gridSize)}`);
    let best = null;
    for (const b of list || []) {
      if (b.lift > 2.5 || !pointInPoly(x, z, b.pts)) continue;
      if (!best || b.top > best.top) best = b;
    }
    if (!best) return null;
    const ring = [];
    for (let i = 0; i < best.pts.length; i += 2) ring.push([best.pts[i], best.pts[i + 1]]);
    return { ring, pts: best.pts, top: best.top };
  }

  /** True if a circle at (x, z) with the given radius overlaps a building footprint. */
  hitsBuilding(x, z, radius) {
    const g = this.gridSize;
    const list = this.bldGrid.get(`${Math.floor(x / g)},${Math.floor(z / g)}`);
    if (!list) return false;
    for (const b of list) {
      if (b.lift > 2.5) continue; // raised parts (overhangs, skywalks) don't block the street
      if (x < b.minX - radius || x > b.maxX + radius || z < b.minZ - radius || z > b.maxZ + radius) continue;
      if (pointInPoly(x, z, b.pts) || distToPoly(x, z, b.pts) < radius) return true;
    }
    return false;
  }

  /**
   * Street-side details (doors, steps, porches, bay windows) for the blocks within reach of
   * (x, z): built when the camera comes near, thrown away when it leaves. show=false hides them
   * (zoomed out too far to see them).
   */
  /** Behind the loading screen: draw the garden art and compile its shader (see warmPlanting). */
  warmDetails(camera) {
    try { warmPlanting(this.renderer, camera, this.scene); } catch (err) { console.warn('No garden warm-up', err); }
  }

  updateDetails(x, z, show) {
    if (this.buildingsLoading) return; // a block's doors and porches once all its houses are in
    show = show && this.look !== 'basic' && !this.buildingsHidden;
    const want = [];
    for (const c of this.chunks.values()) {
      if (!c.details) continue;
      const d = Math.hypot(c.cx - x, c.cz - z);
      if (c.detailMesh && d > 1300) {
        this.scene.remove(c.detailMesh);
        c.detailMesh.traverse(m=>m.geometry?.dispose());
        c.detailMesh = null;
      } else if (!c.detailMesh && show && d < 900) want.push([d, c]);
      if (c.detailMesh) c.detailMesh.visible = show;
    }
    // nearest blocks first, two at a time so a frame never stalls; a square's
    // garden (Market Square, the club grounds) is a frame's work on its own
    want.sort((a, b) => a[0] - b[0]);
    const heavy = (c) => c.details.some((h) => h.plaza || h.club);
    const take = want.length > 1 && (heavy(want[0][1]) || heavy(want[1][1])) ? 1 : 2;
    for (const [, c] of want.slice(0, take)) {
      const b = new GeoBuilder(true, true);
      const near = (px, pz, m) => this.nearestRoad(px, pz, m, 25);
      let plants;
      for (const h of c.details) {
        if(h.village) villageDetails(b,ground);
        else if(h.club) {
          plants ||= new GeoBuilder(true,true,false);
          clubGarden(b,plants,ground);
        }
        else if(h.plaza) {
          plazaDetails(b,ground);
          gardenDetails(b,ground);
          plants ||= new GeoBuilder(true,true,false);
          rockGarden(plants,ground);
          planting(plants,ground);
        }
        else addHouseDetails(b, { ...h, outer: pairsOf(h.pts), clearance: this.walkClearance }, (px, pz) => ground.heightAt(px, pz), near);
      }
      if (b.empty) { c.details = null; continue; }
      const mesh = new THREE.Mesh(b.toGeometry(), kitMaterial(this.renderer, { doubleSided: true }));
      if(plants) mesh.add(plantingMesh(plants));
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrixWorld(true);
      this.scene.add(mesh);
      c.detailMesh = mesh;
      mesh.traverse(o=>o.layers.enable(mirrorLayer));
    }
  }

  /**
   * Every frame, after loading: kit-detail the blocks that come within DETAIL_NEAR of (x, z),
   * nearest first, a few milliseconds at a time; throw away detailed blocks past DETAIL_DROP
   * (their plain boxes show again).
   */
  updateWindow(x, z, budget = 6) {
    if (this.buildingsLoading || !this.bldBuckets) return;
    const now = performance.now();
    if (!this.winJob && now > (this.nextWindow || 0)) {
      this.nextWindow = now + 300;
      let best = null; let bestD = this.look === 'detailed' ? DETAIL_NEAR : -1;
      for (const [k, list] of this.bldBuckets) {
        const c = this.chunks.get(k);
        if (!c) continue;
        const d = Math.hypot(c.cx - x, c.cz - z);
        if (c.detailed && d > DETAIL_DROP) this.dropDetail(c);
        else if (!c.detailed && d < bestD) { bestD = d; best = { c, list, i: 0 }; }
      }
      this.winJob = best;
    }
    const job = this.winJob;
    if (!job) return;
    const t0 = performance.now();
    const blds = this.blds;
    while (job.i < job.list.length && performance.now() - t0 < budget) {
      const index = job.list[job.i++];
      const pre = this.prepareBuilding(blds[index]);
      if (pre) this.addBuilding(blds[index], index, pre);
    }
    if (job.i >= job.list.length) {
      this.flushChunk(job.c);
      job.c.flushed = true;
      this.winJob = null;
      this.lastVis = null;
    }
  }

  /** A detailed block far from the view back to its plain boxes, freeing its kit geometry. */
  dropDetail(c) {
    const keep = [];
    for (const m of c.meshes) {
      if (m.userData.look !== 'detailed') { keep.push(m); continue; }
      this.scene.remove(m);
      m.geometry.dispose();
      const i = this.buildingMeshes.indexOf(m);
      if (i >= 0) this.buildingMeshes.splice(i, 1);
    }
    c.meshes = keep;
    if (c.detailMesh) { this.scene.remove(c.detailMesh); c.detailMesh.traverse(m=>m.geometry?.dispose()); c.detailMesh = null; }
    c.shadowSrc = null;
    c.details = null;
    c.flushed = false;
    c.detailed = false;
    this.showChunkLook(c);
  }

  /**
   * 'detailed' (the building kit: wall textures, pitched roofs, cornices, doors) or 'basic'
   * (plain boxes at their lidar heights, like the first version: lighter on the phone). The
   * basic set is made the first time it's asked for, then both stay and only one is shown.
   */
  setLook(look) {
    if (look === this.look) return;
    this.look = look;
    for (const c of this.chunks.values()) this.showChunkLook(c);
    if (look === 'basic') for (const c of this.chunks.values()) if (c.detailMesh) c.detailMesh.visible = false;
    this.lastVis = null;
  }

  /** Hide every building (e.g. while the tax layer raises the lots, which would clip through them). */
  setBuildingsHidden(hidden) {
    this.buildingsHidden = hidden;
    for (const c of this.chunks.values()) this.showChunkLook(c);
    for (const c of this.chunks.values()) if (c.detailMesh) c.detailMesh.visible = !hidden && this.look !== 'basic';
    this.lastVis = null;
  }

  /** Plain boxes for every building in the city, block by block (each sent to the GPU as it's made). */
  async buildBasic(pause = async () => {}) {
    const mat = buildingLook(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { windows: true });
    this.basicMeshes = [];
    const pending = [];
    const send = () => {
      uploadNow(this.renderer, pending);
      for (const m of pending) m.visible = this.shows(m) && (m.userData.chunk.inView ?? true);
      pending.length = 0;
    };
    for (const list of (this.bldBuckets || new Map()).values()) {
      let b = null; let c = null;
      for (const index of list) {
        const item = this.blds[index];
        const pre = this.prepareBuilding(item);
        if (!pre) continue;
        c ||= this.chunk(pre.cx, pre.cz);
        if (!b) { b = new GeoBuilder(true, false, true); b.wu = new Uint16Array(1024); }
        this.addBasicBox(b, item, index, pre);
      }
      if (b && !b.empty) {
        const mesh = new THREE.Mesh(gpuOnly(b.toGeometry(), ['position', 'index']), mat);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrixWorld(true);
        mesh.userData.look = 'basic';
        mesh.userData.chunk = c;
        this.scene.add(mesh);
        c.meshes.push(mesh);
        this.basicMeshes.push(mesh);
        this.buildingMeshes.push(mesh);
        mesh.layers.enable(mirrorLayer);
        // sent to the graphics chip a few blocks at a time: one hand-over per block cost more
        // than the sending itself
        mesh.visible = false; // until sent
        pending.push(mesh);
        if (pending.length >= 24) send();
      }
      await pause();
    }
    send();
  }

  addBasicBox(b, item, index, pre) {
    const { outer, holes, bottom, top } = pre;
    if (!this.bldByIndex?.[index]) {
      const flat = new Float32Array(outer.length * 2);
      outer.forEach(([x, z], i) => { flat[i * 2] = x; flat[i * 2 + 1] = z; });
      this.indexBuilding(index, flat, pre, item.q ? top - item.q / 10 : top); // eave: under a lidar-pitched roof
    }
    b.footDm = Math.round(bottom * 10);
    const hash = (index * 2654435761) >>> 0;
    const wall = rgb8(BASIC_WALLS[hash % BASIC_WALLS.length]);
    const wallDark = rgb8(BASIC_WALLS[hash % BASIC_WALLS.length], 0.72);
    const roof = rgb8(BASIC_ROOFS[(hash >>> 8) % BASIC_ROOFS.length]);
    // night windows only on buildings people are in: not industrial sheds, not tanks or silos
    const windows = item.k !== 'i' && !isRound(outer);
    for (const ring of [outer, ...holes]) {
      const n = ring.length;
      const s0 = b.nv;
      // corner 0 again at the end, so the distance along the walls runs on round the building
      let along = 0;
      for (let k = 0; k <= n; k++) {
        const [x, z] = ring[k % n];
        if (k) along += Math.hypot(x - ring[k - 1][0], z - ring[(k - 1)][1]);
        b.wuNow = windows ? Math.round(along * 4) % 60000 : NO_WINDOWS;
        b.vert(x, bottom, z, wallDark); b.vert(x, top, z, wall);
      }
      for (let i = 0; i < n; i++) {
        const j = i + 1;
        b.tri(s0 + i * 2, s0 + j * 2, s0 + j * 2 + 1);
        b.tri(s0 + i * 2, s0 + j * 2 + 1, s0 + i * 2 + 1);
      }
    }
    b.wuNow = NO_WINDOWS;
    const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const holeV = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holeV); } catch { return; }
    const all = contour.concat(...holeV);
    const s0 = b.nv;
    for (const v of all) b.vert(v.x, top, v.y, roof);
    for (const [i, j, k] of tris) {
      const A = all[i]; const B = all[j]; const C = all[k];
      const ny = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
      if (ny > 0) b.tri(s0 + i, s0 + j, s0 + k); else b.tri(s0 + i, s0 + k, s0 + j);
    }
  }

  /** Show only chunks near the given point. */
  updateVisibility(x, z, maxDist) {
    const lim = maxDist + CHUNK * 0.75;
    for (const c of this.chunks.values()) {
      if (c.global) continue;
      const vis = Math.hypot(c.cx - x, c.cz - z) < lim;
      c.inView = vis;
      for (const m of c.meshes) m.visible = vis && this.shows(m);
    }
    for (const c of this.staticBatches.values()) {
      const vis = staticBatchVisible(c.cells, x, z, c.layer === 'sidewalk' ? Math.min(lim, 1050) : lim);
      for (const m of c.meshes) m.visible = vis;
    }
    // the ground: full detail nearby, half detail further away
    const fine = Math.max(1800, maxDist * 0.35);
    for (const b of this.terrainBlocks) {
      const d = Math.hypot(b.cx - x, b.cz - z);
      b.meshes[0].visible = d < fine;
      b.meshes[1].visible = d >= fine && d < lim;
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

/** The runs of a (dense) line outside every disc { x, z, r }. */
function clearOf(pts, discs) {
  const runs = [];
  let run = [];
  for (const p of pts) {
    if (discs.some((d) => (p[0] - d.x) ** 2 + (p[1] - d.z) ** 2 < d.r * d.r)) { if (run.length >= 2) runs.push(run); run = []; }
    else run.push(p);
  }
  if (run.length >= 2) runs.push(run);
  return runs;
}

function turnAngle(a, b, c) {
  const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = Math.abs(a2 - a1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/**
 * Join polylines that meet end to end into longer lines (a bridge drawn in OSM as several pieces
 * becomes one, so its deck runs from the real ends). items: [{ pts, hw }].
 */
export function joinLines(items) {
  const key = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const ends = new Map();
  const add = (k, it) => { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(it); };
  for (const it of items) { add(key(it.pts[0]), it); add(key(it.pts[it.pts.length - 1]), it); }
  const used = new Set();
  const out = [];
  const other = (k, it) => {
    const list = ends.get(k);
    return list.length === 2 ? list.find((o) => o !== it && !used.has(o)) : null;
  };
  for (const it of items) {
    if (used.has(it)) continue;
    used.add(it);
    let pts = it.pts.slice();
    let hw = it.hw;
    // grow forwards, then backwards, through ends shared by exactly two pieces
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const k = key(pts[pts.length - 1]);
        const o = other(k, it);
        if (!o) break;
        used.add(o);
        hw = Math.max(hw, o.hw);
        const op = key(o.pts[0]) === k ? o.pts : o.pts.slice().reverse();
        pts = pts.concat(op.slice(1));
      }
      pts.reverse();
    }
    out.push({ pts, hw });
  }
  return out;
}

const SH = [255, 255, 255];
const EDGE = [72, 72, 76]; // bridge sides, in shadow (barrier layer: white x vertex colour)
const CONCRETE_SIDE = [150, 150, 146];
const CONCRETE_TOP = [188, 188, 182];
const BARRIER_H = 0.85; // jersey barrier height (m)
const BARRIER_HW = 0.22;

/**
 * Deck heights along a bridge road: each point keeps to the deck it is on (within 4 m of the
 * previous point), so where a ramp meets another deck it doesn't jump onto that one.
 */
function deckYs(pts) {
  let prev = null;
  return pts.map(([x, z]) => {
    const y = ground.deckAt(x, z, 'road', prev) ?? ground.deckAt(x, z, 'road') ?? prev ?? ground.heightAt(x, z);
    prev = y;
    return y + 0.05;
  });
}

/** Vertex colour per point of a deck line (shade / 1.25, as gv gives the ground's). */
function deckShades(pts, ys) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = Math.max(0, i - 1); const b = Math.min(n - 1, i + 1);
    const dx = pts[b][0] - pts[a][0]; const dz = pts[b][1] - pts[a][1];
    const l2 = dx * dx + dz * dz || 1e-9;
    const g = (ys[b] - ys[a]) / l2; // slope along the line, per metre of (dx, dz)
    const s = Math.round(Math.min(255, (255 * shadeSlope(g * dx, g * dz)) / 1.25));
    return [s, s, s];
  });
}

/** Is (x, z) inside the polygon ring? */
function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]; const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Deck height of a bridge road (from addBridgeBarriers' items) at the point of it nearest (x, z). */
function lineY(it, x, z) {
  let best = Infinity; let y = it.ys[0];
  const P = it.pts;
  for (let i = 0; i < P.length - 1; i++) {
    const dx = P[i + 1][0] - P[i][0]; const dz = P[i + 1][1] - P[i][1];
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - P[i][0]) * dx + (z - P[i][1]) * dz) / l2));
    const d = Math.hypot(x - P[i][0] - dx * t, z - P[i][1] - dz * t);
    if (d < best) { best = d; y = it.ys[i] + (it.ys[i + 1] - it.ys[i]) * t; }
  }
  return y;
}

/**
 * Round off a line's corners (Chaikin, two passes; the ends stay put) so a ramp's deck and
 * barriers curve smoothly instead of bending at each mapped point.
 */
function smoothLine(pts) {
  let p = pts;
  for (let pass = 0; pass < 2; pass++) {
    if (p.length < 3) return p;
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i]; const [bx, bz] = p[i + 1];
      if (i > 0) out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
      if (i < p.length - 2) out.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/** Per point: [mx, mz, scale], the mitred normal of a polyline (as ribbon() uses). */
function miters(pts) {
  const n = pts.length;
  return pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let n1x = 0; let n1z = 0; let n2x = 0; let n2z = 0;
    if (i > 0) { const dx = p[0] - prev[0]; const dz = p[1] - prev[1]; const l = Math.hypot(dx, dz) || 1; n1x = -dz / l; n1z = dx / l; }
    if (i < n - 1) { const dx = next[0] - p[0]; const dz = next[1] - p[1]; const l = Math.hypot(dx, dz) || 1; n2x = -dz / l; n2z = dx / l; }
    if (i === 0) { n1x = n2x; n1z = n2z; }
    if (i === n - 1) { n2x = n1x; n2z = n1z; }
    let mx = n1x + n2x; let mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = mx * n1x + mz * n1z;
    return [mx, mz, Math.min(2.5, 1 / Math.max(cos, 0.4))];
  });
}

/**
 * Half-widths at each point of dense (the drawn line) for a road whose mapped points (orig) carry
 * their own widths ws (metres; null = all hw): each change of width is spread over TAPER metres,
 * like the taper where a real road gains a lane, instead of a step.
 */
const TAPER = 40;
function taperWidths(orig, ws, dense, hw) {
  if (!ws) return dense.map(() => hw);
  const along = (pts) => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; };
  const co = along(orig);
  const cd = along(dense);
  const scale = co[co.length - 1] / (cd[cd.length - 1] || 1); // rounding the bends shortens the line a little
  // width of the mapped way at a distance along the line (each segment takes its end point's width)
  const at = (d) => {
    let i = 1;
    while (i < co.length - 1 && co[i] < d) i++;
    return ws[i] / 2;
  };
  return cd.map((c) => {
    const d = c * scale;
    let sum = 0;
    for (let k = 0; k <= 8; k++) sum += at(d - TAPER / 2 + (TAPER * k) / 8);
    return sum / 9;
  });
}

/** Ribbon along pts, hw each side; wide[i] = [left, right] half-widths per point overrides it. */
function ribbon(b, pts, hw, put, wide = null) {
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
    const wl = wide ? wide[i][0] : hw;
    const wr = wide ? wide[i][1] : hw;
    put(b, p[0] + mx * wl * scale, p[1] + mz * wl * scale, i, 0);
    put(b, p[0] - mx * wr * scale, p[1] - mz * wr * scale, i, 0);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    b.tri(a, a + 1, a + 3);
    b.tri(a, a + 3, a + 2);
  }
}

function disc(b, pts, k, r, put, seg = 8) {
  const p = pts[k];
  const c = put(b, p[0], p[1], k, 0);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    put(b, p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r, k, 0);
  }
  for (let i = 0; i < seg; i++) b.tri(c, c + 1 + i, c + 1 + ((i + 1) % seg));
}

function dashes(b, pts, hw, on, off, put) {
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
        const v = put(b, x0 - uz * hw, z0 + ux * hw, i);
        put(b, x0 + uz * hw, z0 - ux * hw, i);
        put(b, x1 - uz * hw, z1 + ux * hw, i + 1);
        put(b, x1 + uz * hw, z1 - ux * hw, i + 1);
        b.tri(v, v + 1, v + 3);
        b.tri(v, v + 3, v + 2);
      }
      s += step;
      phase = (phase + step) % period;
    }
  }
}

export function pointInPoly(x, z, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]; const zi = pts[i * 2 + 1];
    const xj = pts[j * 2]; const zj = pts[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function distToPoly(x, z, pts) {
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
