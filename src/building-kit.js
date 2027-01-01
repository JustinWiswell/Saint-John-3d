import {brickPatina} from './brick-patina.js';
import {glassHeight,paintTrim} from './heritage-trim.js';
import {paintGlazing} from './heritage-glass.js';
import { sections, upperStoreys, parapet } from './upper-storeys.js';
import { shopfronts, roofPlant, roofSeat } from './shopfront.js';
// The building kit: a handful of wall and roof pieces drawn once (small repeating textures in
// one texture array, one shared material) and stretched over every building outline in the city.
// Like a model-railway kit: brick, clapboard, siding, corrugated metal and office glass for the
// walls; tar-and-gravel, shingles and ribbed metal for the roofs; plus cornices and gable roofs
// shaped to each footprint. Every building in a 500 m block is still one mesh (one draw call).
//
// Texture alpha says what takes the building's own colour: 1 = painted (wall, roof), 0 = fixed
// (window glass, white trim, stone lintels), so one piece serves every colour of house.
import * as THREE from 'three';
import { buildingLook } from './look.js';
import { lightsOn, litHome, litWork, glowGain, glowSat, glowGLSL } from './night-state.js';
import { streetBand, paintElevations } from './uptown.js';
import { splitHouses } from './house-split.js';

// texture layers
export const T = { brick: 0, wood: 1, siding: 2, metal: 3, office: 4, flat: 5, shingle: 6, ribs: 7, plain: 8, door: 9, shake: 10, vinyl: 11, veneer: 12,
  masonry: 13, stone: 14, tower: 15, frontage: 16 };
const N_LAYERS = Object.keys(T).length;
// windowTile packs 15 complete 17-layer groups (0..254). Use the spare
// byte for illuminated trim, sharing the existing paint layer.
export const LAMP_TILE = 255;
// Store a material and a stable lighting pattern in one unsigned byte.
export function windowTile(tile, seed) {
  return tile + N_LAYERS * (seed % Math.floor(256 / N_LAYERS));
}
// Keep both arrays within the existing mobile texture budget across 17 layers.
// The flat roof never samples relief. Its spare channel holds masonry
// for exactly one reserved variant, leaving ordinary roof colours intact.
export const AGED_BRICK = windowTile(T.flat,14);
const S = 112; // texels per side

/**
 * Style pieces. bay/floor: metres covered by one repeat of the wall texture (one window across,
 * one storey up). cornice: [out, height] in metres. walls/roofs/trim: colour choices.
 */
export const STYLES = {
  b: {
    wall: T.brick, roof: T.flat, bay: 4.4, floor: 3.8, cornice: [0.3, 0.7],
    walls: [0xa4563f, 0x934c3a, 0xb2684e, 0x7f4636, 0x9c5d48, 0xc8b28c, 0xa9a397, 0xb98a6a],
    roofs: [0x5d5a57, 0x6a6560, 0x55585c],
    trim: [0xd9cfbb, 0xcfc4ad, 0xb9b0a0],
  },
  w: {
    wall: T.wood, roof: T.flat, bay: 4.0, floor: 3.2, cornice: [0.45, 0.8],
    walls: [0xd9c27a, 0xa9bfcc, 0xe8e4da, 0xaec2a0, 0xc9b38a, 0x8ea3a8, 0xb8b8b0, 0xc98f7a, 0x86997a, 0xddd0b0],
    roofs: [0x55585c, 0x5d5a57, 0x4c4f53],
    trim: [0xf0ece2, 0xf0ece2, 0xd9d2c3, 0xe6dfcf],
  },
  h: {
    wall: T.siding, roof: T.shingle, bay: 5.2, floor: 2.8, pitched: true,
    // houses vary: painted siding, wide vinyl, cedar shakes, and brick-veneer bungalows
    variants: [
      { wall: T.siding, weight: 3 },
      { wall: T.vinyl, weight: 4, walls: [0xe9e6dc, 0xd6d9d6, 0xc9d3d8, 0xe0d6bf, 0xb9c4b0, 0xd8cbb4, 0xa9b7c2, 0xf0ede4] },
      { wall: T.shake, weight: 2, walls: [0xa98a6a, 0x8f7b66, 0xb39a7c, 0x9c9a92, 0x7f8a8c, 0xc2b49a] },
      { wall: T.veneer, weight: 2, low: true, walls: [0xb0705a, 0x9e6a55, 0xc08a6a, 0x8c5a4a, 0xb89a80] },
    ],
    walls: [0xe8e3d8, 0xd8cfc0, 0xbcc6c9, 0xc9b9a3, 0xa9b8a0, 0xdcc9a6, 0x9fb0c0, 0xcfcfc8, 0xb59a82],
    roofs: [0x4f4a46, 0x5c5f63, 0x6b4a3d, 0x3f4448, 0x6a6a66],
  },
  i: {
    wall: T.metal, roof: T.ribs, bay: 3.0, floor: 4.5,
    trim: [0x8f969a, 0xa8adb0, 0x7c8388],
    walls: [0xb4babd, 0x95a0a8, 0xc6c3ba, 0x84928a, 0xa8aeb3, 0xc0b39a],
    roofs: [0xa3a8ab, 0x8f9599, 0xb0b2ae],
  },
  o: {
    wall: T.wood, roof: T.shingle, bay: 4.2, floor: 3.0, pitched: true, steep: true,
    variants: [
      { wall: T.wood, weight: 3 },
      { wall: T.shake, weight: 1, walls: [0xa98a6a, 0x8f7b66, 0xb39a7c, 0x9c9a92, 0x7f8a8c] },
    ],
    walls: [0xe8e4da, 0xd9c27a, 0xa9bfcc, 0xaec2a0, 0xc9b38a, 0x8ea3a8, 0xddd0b0, 0xc98f7a, 0xb8b8b0, 0x9fb0a8],
    roofs: [0x4f4a46, 0x5c5f63, 0x3f4448, 0x5a4a42],
  },
  c: {
    wall: T.office, roof: T.flat, bay: 4.5, floor: 3.5, cornice: [0.3, 0.8],
    trim: [0x9c978e, 0xa8a49c, 0x8f8b85, 0xb3aea4],
    walls: [0xd2d4d4, 0xd8cfc0, 0xa8a49c, 0x9ea8b0, 0xc2b398, 0xbdb6aa],
    roofs: [0x6b6b6b, 0x76716a, 0x5e6266],
  },
};

// ---------- textures (drawn once, in code: nothing to download) ----------

function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paint one layer. px(u, v) -> [r, g, b, a] (0..1), u across, v down from the top of a storey. */
function paint({ colour, surface }, layer, px) {
  const o = layer * S * S * 4;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const [r, g, b, a, pane = 0, relief = 1] = px((i + 0.5) / S, (j + 0.5) / S, i, j);
      const k = o + (j * S + i) * 4;
      surface[k / 2] = Math.round(255 * pane);
      surface[k / 2 + 1] = Math.round(255 * relief);
      colour[k] = Math.round(Math.max(0, Math.min(1, r)) * 255);
      colour[k + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
      colour[k + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
      colour[k + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
}

const inBox = (u, v, u0, v0, u1, v1) => u >= u0 && u < u1 && v >= v0 && v < v1;
const glass = (u, v, u0, v0, u1, v1) => {
  // dark glass with a faint sky reflection towards the top
  const t = (v - v0) / (v1 - v0);
  const s = 0.2 + 0.14 * (1 - t) + 0.04 * Math.sin((u - u0) * 9);
  // Dark return under the lintel and at each jamb, baked once per tile.
  const edge = Math.min((u - u0) * 34, (u1 - u) * 34, (v - v0) * 16, (v1 - v) * 45);
  return [s * 0.85, s * 0.95, s * 1.1, 0, 1, 0.28 + 0.72 * Math.min(1, edge)];
};

export function makeTextureData() {
  const pixels = S * S * N_LAYERS;
  // RG8 companion array. Red is glass coverage, green is relief / recess visibility.
  const data = { size: S, colour: new Uint8Array(pixels * 4), surface: new Uint8Array(pixels * 2) };
  const r = rand(7);
  const noise = new Float32Array(S * S);
  for (let i = 0; i < noise.length; i++) noise[i] = r();

  // brick: running bond, stone lintel and sill, tall window
  paint(data, T.brick, (u, v, i, j) => {
    const W = [0.37, 0.22, 0.63, 0.76];
    if (inBox(u, v, W[0] - 0.04, W[1] - 0.07, W[2] + 0.04, W[1])) return [0.85, 0.82, 0.76, 0]; // lintel
    if (inBox(u, v, W[0] - 0.03, W[3], W[2] + 0.03, W[3] + 0.04)) return [0.82, 0.79, 0.73, 0]; // sill
    if (inBox(u, v, W[0], W[1], W[2], W[3])) {
      if (Math.abs(u - 0.5) < 0.015 || Math.abs(v - 0.5) < 0.012) return [0.88, 0.86, 0.82, 0]; // sash bars
      return glass(u, v, ...W);
    }
    const course = Math.floor(v * 16);
    const off = course % 2 ? 0.125 : 0;
    const mortar = (v * 16) % 1 < 0.14 || ((u + off) * 4) % 1 < 0.05;
    const n = 0.9 + 0.16 * noise[j * S + i] - (course % 3 === 0 ? 0.04 : 0);
    // 20 stretchers per 4.4 m bay. Filter fine mortar into the mip chain.
    const row = Math.floor(v * 48);
    const col = u * 20 + (row % 2) * 0.5;
    const joint = (v * 48) % 1 < 0.16 || col % 1 < 0.06;
    const face = 0.58 + 0.32 * noise[row * S + Math.floor(col) % 20];
    const reveal = u > 0.33 && u < 0.67 && v > 0.8 && v < 0.84 ? 0.52 : 1;
    const relief = (joint ? 1 : face) * reveal;
    return mortar ? [1.18, 1.15, 1.08, 1, 0, relief] : [n, n, n, 1, 0, relief];
  });

  // clapboard rowhouse: narrow boards, tall two-over-two window with white trim
  paint(data, T.wood, (u, v, i, j) => {
    const W = [0.38, 0.2, 0.62, 0.76];
    if (inBox(u, v, W[0] - 0.04, W[1] - 0.07, W[2] + 0.04, W[3] + 0.05)) {
      if (!inBox(u, v, W[0], W[1], W[2], W[3])) return [0.94, 0.93, 0.9, 0]; // trim and hood
      if (Math.abs(u - 0.5) < 0.012 || Math.abs(v - 0.48) < 0.015) return [0.94, 0.93, 0.9, 0];
      return glass(u, v, ...W);
    }
    const b = (v * 20) % 1;
    const s = b < 0.12 ? 0.74 : 0.97 + 0.06 * b + 0.03 * noise[j * S + i];
    const corner = u < 0.03 || u > 0.97 ? 1.12 : 1;
    return [s * corner, s * corner, s * corner, 1];
  });

  // house siding: wider boards, smaller window with shutters' shade
  paint(data, T.siding, (u, v, i, j) => {
    const W = [0.39, 0.3, 0.61, 0.72];
    if (inBox(u, v, W[0] - 0.025, W[1] - 0.035, W[2] + 0.025, W[3] + 0.035)) {
      if (!inBox(u, v, W[0], W[1], W[2], W[3])) return [0.95, 0.95, 0.93, 0];
      if (Math.abs(u - 0.5) < 0.01) return [0.95, 0.95, 0.93, 0];
      return glass(u, v, ...W);
    }
    if (inBox(u, v, W[0] - 0.09, W[1], W[0] - 0.025, W[3]) || inBox(u, v, W[2] + 0.025, W[1], W[2] + 0.09, W[3])) {
      return [0.55, 0.55, 0.57, 1]; // shutters (painted darker)
    }
    const b = (v * 12) % 1;
    const s = b < 0.1 ? 0.8 : 0.98 + 0.04 * b + 0.02 * noise[j * S + i];
    return [s, s, s, 1];
  });

  // corrugated metal wall: vertical ribs, a darker base band
  paint(data, T.metal, (u, v, i) => {
    const rib = 0.86 + 0.16 * Math.sin(u * Math.PI * 2 * 14);
    const s = rib * (0.97 + 0.03 * noise[i]);
    return [s, s, s, 1];
  });

  // office / apartment: window band between spandrels, mullions
  paint(data, T.office, (u, v) => {
    if (v > 0.28 && v < 0.8 && u > 0.2 && u < 0.8) {
      if (Math.abs(u - 0.5) < 0.012) return [0.55, 0.57, 0.6, 0]; // mullion
      return glass(u, v, 0.2, 0.28, 0.8, 0.8);
    }
    const s = 0.98 + (v < 0.22 ? 0.03 : -0.03);
    return [s, s, s, 1];
  });

  // flat roof: tar and gravel, a few patched squares
  paint(data, T.flat, (u, v, i, j) => {
    const n = noise[j * S + i];
    const patch = ((Math.floor(u * 3) + Math.floor(v * 3)) % 2) * 0.04;
    const s = 0.9 + 0.18 * n * n + patch;
    return [s, s, s, 1, 0, brickPatina(u,v,noise,S)];
  });

  // shingles: rows down the slope, staggered tabs
  paint(data, T.shingle, (u, v, i, j) => {
    const row = Math.floor(v * 10);
    const gap = (v * 10) % 1 < 0.12;
    const tab = ((u * 6 + (row % 2) * 0.5) % 1) < 0.05;
    const s = gap ? 0.62 : tab ? 0.8 : 0.92 + 0.16 * noise[j * S + i] + ((row * 7) % 3) * 0.03;
    return [s, s, s, 1];
  });

  // ribbed metal roof
  paint(data, T.ribs, (u, v, i) => {
    const rib = (u * 10) % 1;
    const s = rib < 0.12 ? 1.15 : rib < 0.2 ? 0.82 : 0.97 + 0.03 * noise[i];
    return [s, s, s, 1];
  });

  // Plain trim and lamps use a neutral swatch at UV zero. The previously
  // unused seeded variants of this layer can address six glass cells.
  paint(data, T.plain, (u,v,i,j) => {
    if ((i<2||i>=S-2)&&(j<2||j>=S-2))return [.985,.985,.985,1];
    return j<glassHeight ? paintGlazing(u,v*S/glassHeight) : paintTrim(i,j);
  });
  // cedar shakes: short staggered shingles in rows, weathered unevenly; window with white trim
  paint(data, T.shake, (u, v, i, j) => {
    const W = [0.39, 0.26, 0.61, 0.74];
    if (inBox(u, v, W[0] - 0.03, W[1] - 0.04, W[2] + 0.03, W[3] + 0.04)) {
      if (!inBox(u, v, W[0], W[1], W[2], W[3])) return [0.94, 0.93, 0.9, 0];
      if (Math.abs(v - 0.5) < 0.012) return [0.94, 0.93, 0.9, 0];
      return glass(u, v, ...W);
    }
    const row = Math.floor(v * 14);
    const col = Math.floor(u * 12 + (row % 2) * 0.5 + noise[(row * 7) % S] * 0.6);
    const edge = (v * 14) % 1 < 0.12 || ((u * 12 + (row % 2) * 0.5) % 1) < 0.04;
    const tone = 0.86 + 0.22 * noise[(row * 31 + col * 17) % (S * S)];
    const s = edge ? 0.7 : tone + 0.04 * noise[j * S + i];
    return [s, s, s, 1];
  });

  // wide vinyl siding: smooth long boards with a sharp shadow line, bigger window with a frame
  paint(data, T.vinyl, (u, v) => {
    const W = [0.36, 0.3, 0.64, 0.72];
    if (inBox(u, v, W[0] - 0.02, W[1] - 0.025, W[2] + 0.02, W[3] + 0.025)) {
      if (!inBox(u, v, W[0], W[1], W[2], W[3])) return [0.97, 0.97, 0.96, 0];
      return glass(u, v, ...W);
    }
    const b = (v * 9) % 1;
    const s = b < 0.06 ? 0.72 : 0.95 + 0.07 * b;
    return [s, s, s, 1];
  });

  // brick veneer (1960s-80s bungalows): smaller, smoother bricks, wide picture window
  paint(data, T.veneer, (u, v, i, j) => {
    const W = [0.28, 0.3, 0.72, 0.72];
    if (inBox(u, v, W[0] - 0.02, W[1] - 0.02, W[2] + 0.02, W[3] + 0.03)) {
      if (!inBox(u, v, W[0], W[1], W[2], W[3])) return [0.9, 0.9, 0.88, 0];
      if (Math.abs(u - 0.5) < 0.008) return [0.9, 0.9, 0.88, 0];
      return glass(u, v, ...W);
    }
    const course = Math.floor(v * 20);
    const off = course % 2 ? 0.0625 : 0;
    const mortar = (v * 20) % 1 < 0.13 || ((u + off) * 8) % 1 < 0.04;
    const n = 0.92 + 0.12 * noise[j * S + i];
    return mortar ? [1.12, 1.1, 1.05, 1] : [n, n, n, 1];
  });

  // front door: two tall panels, a small window at the top, a light frame
  paint(data, T.door, (u, v) => {
    if (u < 0.08 || u > 0.92 || v < 0.05) return [0.93, 0.92, 0.89, 0]; // frame
    if (v < 0.24 && u > 0.18 && u < 0.82) return glass(u, v, 0.18, 0.05, 0.82, 0.24);
    const inPanel = (u > 0.18 && u < 0.46) || (u > 0.54 && u < 0.82);
    if (inPanel && ((v > 0.3 && v < 0.6) || (v > 0.66 && v < 0.94))) return [0.86, 0.86, 0.86, 1];
    return [1, 1, 1, 1];
  });
  paintElevations((name, sample) => paint(data, T[name], sample), glass);
  return data;
}

let shared = null;
let sharedDouble = null;

/** The one material all buildings share (made once). */
export function kitMaterial(renderer, { doubleSided = false } = {}) {
  if (doubleSided) {
    // small pieces (steps, porches, bays) seen from any side
    if (!sharedDouble) {
      sharedDouble = kitMaterial(renderer).clone();
      sharedDouble.side = THREE.DoubleSide;
      sharedDouble.onBeforeCompile = shared.onBeforeCompile;
      sharedDouble.customProgramCacheKey = () => 'building-kit-5-double';
    }
    return sharedDouble;
  }
  if (shared) return shared;
  const { colour, surface } = makeTextureData();
  function arrayTexture(bytes, format) {
    const tex = new THREE.DataArrayTexture(bytes, S, S, N_LAYERS);
    tex.format = format;
    tex.type = THREE.UnsignedByteType;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (renderer) tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  }
  const tex = arrayTexture(colour, THREE.RGBAFormat);
  const detail = arrayTexture(surface, THREE.RGFormat);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.kitSurface = { value: detail };
    shader.uniforms.kitTex = { value: tex };
    Object.assign(shader.uniforms, { lightsOn, litHome, litWork, glowGain, glowSat });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 kitUv;\nattribute float kitTile;\nvarying vec2 vKitUv;\nflat varying float vKitTile;\nflat varying float vKitSeed;')
      // Match windowTile's stride, including storefront glass.
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvKitUv = kitUv;\nvKitTile = mod(kitTile, ${N_LAYERS}.0);\nvKitSeed = floor(kitTile / ${N_LAYERS}.0) * 131.0 + foot * 0.1;\nif (kitTile == ${AGED_BRICK}.0) vKitSeed = -20000.;\nif (kitTile == ${T.plain}.0 || kitTile == ${LAMP_TILE}.0) vKitUv = vec2(0.0);\nif (kitTile == ${LAMP_TILE}.0) { vKitTile = ${T.plain}.0; vKitSeed = -10000.; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray kitTex, kitSurface;\nvarying vec2 vKitUv;\nflat varying float vKitTile;\nflat varying float vKitSeed;\nuniform float lightsOn, litHome, litWork, glowSat;\nuniform vec3 glowGain;\n${glowGLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 uvKit = vec3(vKitUv, vKitTile);
        vec4 kit = texture(kitTex, uvKit);
        vec2 surface = vec2(0., 1.);
        float kitFw = 0.;
        if (lightsOn > 0.001) kitFw = max(fwidth(vKitUv.x), fwidth(vKitUv.y)); // (same for every pixel: derivatives are fine here)
        if (daylight > 0.5 || lightsOn > 0.001) surface = texture(kitSurface, uvKit).rg;
        if (vKitSeed == -20000.) {
          float age = (daylight > 0.5 || lightsOn > 0.001) ? surface.g : 0.55;
          kit.rgb = vec3(0.15 + 1.48 * age);
          diffuseColor.rgb += vec3(0.105,0.092,0.074) * smoothstep(0.72,1.0,age);
        }
        if (daylight > 0.5) {
          if (vKitTile == ${T.brick}.0) kit.rgb = mix(kit.rgb, vec3(surface.g), kit.a);
          // Suppress chalk-white trim while keeping glass distinct from paint.
          kit.rgb *= mix(0.74, 1., kit.a);
        }
        diffuseColor.rgb = mix(kit.rgb, diffuseColor.rgb * kit.rgb, kit.a);`)
      .replace('#include <opaque_fragment>', `
        if (vKitSeed == -10000. && lightsOn > .001) {
          outgoingLight += lightsOn * nightGlow(diffuseColor.rgb * vec3(1.1,.75,.45));
        }
        if (surface.r > 0.001) {
          vec3 eye = normalize(vViewPosition);
          vec3 reflected = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
          float grazing = 1. - abs(dot(normal, eye));
          float sky = smoothstep(-0.1, 0.7, reflected.y);
          vec3 pane = mix(vec3(0.014,0.032,0.048), vec3(0.115,0.245,0.365), sky);
          pane += vec3(0.14,0.20,0.25) * grazing * grazing;
          outgoingLight = mix(outgoingLight, pane * surface.g, surface.r);
          if (lightsOn > 0.001) {
            // night: a share of the windows lit, the same ones every time (a hash of the window's
            // bay, storey and wall). Too small to pick out (far away): the average glow instead.
            bool work = vKitTile == ${T.office}.0 || vKitTile == ${T.tower}.0 || vKitTile == ${T.frontage}.0;
            vec2 cell = floor(vKitUv);
            float h = fract(sin(dot(cell + vec2(vKitSeed * 0.0137, vKitSeed * 0.0071), vec2(12.9898, 78.233))) * 43758.5453);
            float share = work ? litWork : litHome;
            float lit = mix(step(h, share), share, smoothstep(0.15, 0.5, kitFw));
            float tone = fract(h * 13.7);
            vec3 warm = work ? mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.8, 0.52), tone) : mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.66, 0.32), tone);
            outgoingLight = mix(outgoingLight, nightGlow(warm * (0.55 + 0.4 * fract(h * 71.3))), surface.r * lit);
          }
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'building-kit-5';
  buildingLook(mat); // softer colours, shade at the wall foot (src/look.js)
  shared = mat;
  return mat;
}

// ---------- geometry ----------

const pick = (list, h) => list[h % list.length];
const toRGB = (hex, k = 1) => {
  const c = new THREE.Color(hex); // linear
  return [Math.round(Math.min(1, c.r * k) * 255), Math.round(Math.min(1, c.g * k) * 255), Math.round(Math.min(1, c.b * k) * 255)];
};

function signedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]; const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Smallest rectangle around the outline, aligned to one of its edges: { ax, az (long axis), cx, cz (across), mid, half, area }. */
export function orientedBox(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]; const q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.5) continue;
    const ux = (q[0] - p[0]) / len; const uz = (q[1] - p[1]) / len;
    let a0 = Infinity; let a1 = -Infinity; let c0 = Infinity; let c1 = -Infinity;
    for (const [x, z] of ring) {
      const a = x * ux + z * uz; const c = -x * uz + z * ux;
      if (a < a0) a0 = a; if (a > a1) a1 = a;
      if (c < c0) c0 = c; if (c > c1) c1 = c;
    }
    const area = (a1 - a0) * (c1 - c0);
    if (!best || area < best.area - 1e-6) best = { ux, uz, a0, a1, c0, c1, area };
  }
  if (!best) return null;
  const { ux, uz, a0, a1, c0, c1, area } = best;
  // long axis along the ridge
  if (a1 - a0 >= c1 - c0) return { ax: ux, az: uz, cx: -uz, cz: ux, mid: (c0 + c1) / 2, half: (c1 - c0) / 2, length: a1 - a0, area };
  return { ax: -uz, az: ux, cx: -ux, cz: -uz, mid: -(a0 + a1) / 2, half: (a1 - a0) / 2, length: c1 - c0, area };
}

/** Clip a ring to the side of a line where side(p) >= 0 (side is linear). */
function clipHalf(ring, side) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]; const q = ring[(i + 1) % ring.length];
    const sp = side(p); const sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

// a strip of every wall texture with no window in it (left of the window, right of any corner board)
const PLAIN_U = [0.05, 0.17];
const CORNER_COS = Math.cos((15 * Math.PI) / 180);

/**
 * A ring's walls in straight stretches: consecutive edges that bend by less than 15 degrees
 * (lidar outlines wobble) are one stretch; anything sharper is a corner. [{ edges, len }]
 */
export function wallRuns(ring, houses = null) {
  const n = ring.length;
  const dir = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i]; const q = ring[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    dir.push(l > 1e-9 ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l, l] : null);
  }
  // corner before edge i: compare with the last edge before it that has a direction
  const corner = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (!dir[i]) continue;
    let j = (i + n - 1) % n;
    while (j !== i && !dir[j]) j = (j + n - 1) % n;
    if (j === i) continue;
    corner[i] = dir[i][0] * dir[j][0] + dir[i][1] * dir[j][1] < CORNER_COS || (houses != null && houses[i] !== houses[j]);
  }
  let start = corner.indexOf(true);
  if (start < 0) start = 0;
  const runs = [];
  let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!cur || corner[i]) runs.push((cur = { edges: [], idx: [], len: 0 }));
    cur.edges.push([ring[i], ring[(i + 1) % n]]);
    cur.idx.push(i);
    cur.len += dir[i] ? dir[i][2] : 0;
  }
  // gentle bends add up: split a stretch wherever it strays more than 30 cm from straight
  return runs.flatMap((r) => straighten(r));
}

function straighten(run, tol = 0.3) {
  const pts = [run.edges[0][0], ...run.edges.map((e) => e[1])];
  const a = pts[0]; const b = pts[pts.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let worst = 0; let at = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = L > 1e-9
      ? Math.abs((pts[i][0] - a[0]) * (b[1] - a[1]) - (pts[i][1] - a[1]) * (b[0] - a[0])) / L
      : Math.hypot(pts[i][0] - a[0], pts[i][1] - a[1]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol || at < 0) return [run];
  const part = (from, to) => {
    const edges = run.edges.slice(from, to); const idx = run.idx.slice(from, to);
    return { edges, idx, len: edges.reduce((t, [p, q]) => t + Math.hypot(q[0] - p[0], q[1] - p[1]), 0) };
  };
  return [...straighten(part(0, at), tol), ...straighten(part(at, run.edges.length), tol)];
}

function triangulate(outer, holes = []) {
  const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
  const holeV = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
  try {
    return { all: contour.concat(...holeV), tris: THREE.ShapeUtils.triangulateShape(contour, holeV) };
  } catch {
    return { all: [], tris: [] };
  }
}

/**
 * Add one building to a kit builder b (b.vert(x, y, z, rgb, u, v, tile), b.tri(a, b, c)).
 * outer: [[x, z], …] with walls facing out (as World.addBuilding orders it); holes likewise.
 * base: lowest ground under it; bottom/top: wall foot and roof height (metres).
 * Returns the height of the eaves (the top of the walls).
 */
export function addKitBuilding(b, outer, holes, { facade, bottom, top, base, style, hash, roof: shape, rise, roofColour, wallColour, wallTexture, replaceWall, flushRoof=false, houses, houseRoofs, lift = 0, roofBase = base }) {
  let st = STYLES[style] || STYLES.c;
  if (st.variants) {
    // pick a wall covering (brick veneer only on one-storey houses)
    const vs = st.variants.filter((v) => !v.low || top - bottom < 6.5);
    const total = vs.reduce((t, v) => t + v.weight, 0);
    let r = ((hash >>> 12) % 97) / 97 * total;
    const v = vs.find((x) => (r -= x.weight) < 0) || vs[0];
    st = { ...st, wall: v.wall, walls: v.walls || st.walls };
  }
  const plan = facade?.plan;
  if (plan) st = { ...st, wall: T[plan.family], bay: plan.bay, floor: plan.floor,
    cornice: [0.28 + (plan.seed % 4) * 0.09, 1.05 + ((plan.seed >>> 4) % 4) * 0.25] };
  const wallHex = wallColour ?? plan?.colour ?? pick(st.walls, hash);
  const wall = toRGB(wallHex);
  const wall0 = wall; const wallDark0 = toRGB(wallHex, 0.72);
  // houses along one row (lot by lot): the first in the building's colour, the rest their own
  const houseColours = [];
  if (houses) {
    for (const h of houses) {
      if (houseColours[h]) continue;
      const hex = h === 0 ? wallHex : pick(st.walls, (hash + h * 40503) >>> 0);
      houseColours[h] = [toRGB(hex), toRGB(hex, 0.72)];
    }
  }
  const roof = roofRGB(st, hash, roofColour);

  // pitched roof: measured by the lidar ('g' gable along the long side, 'x' gable across,
  // 'p' hip, with the ridge's measured rise), or guessed for houses when it wasn't measured
  const measured = shape === 'g' || shape === 'x' || shape === 'p';
  let ridge = null;
  if (!holes.length && (measured || (st.pitched && shape == null))) ridge = pitchedRoof(outer, shape || 'g', { top, bottom, st, measured, riseM: rise });

  // a row of houses whose own roofs the lidar read (houseRoofs[house] = [shape, rise dm, height
  // dm]): the outline is cut along the party walls and each house gets its own roof
  let cornice = null;
  let pieces = null;
  let parts = null;
  if (houses && houseRoofs && !holes.length) pieces = splitHouses(outer, houses);
  if (pieces) {
    parts = new Map();
    for (const pc of pieces) {
      const hr = houseRoofs[pc.house];
      if (!hr) { parts = null; break; }
      const hTop = roofBase + Math.max(lift + 2, hr[2] / 10);
      const r = hr[0] !== 'f' ? pitchedRoof(pc.ring, hr[0], { top: hTop, bottom, st, measured: true, riseM: hr[1] / 10 }) : null;
      parts.set(pc.house, part(r, hTop, pc));
    }
    if (parts && ![...parts.values()].some((pt) => pt.ridge)) parts = null;
  }
  const edgeHouse = parts ? pieces.hs : houses;

  // whole storeys between the lowest ground and the top of the plain wall (under a cornice
  // or parapet the wall carries no windows, so no window is ever cut by the roof's edge)
  if (st.cornice && !ridge && !parts && top - bottom > 4) cornice = st.cornice;
  function part(r, pTop, pc = null) {
    const eave = r ? r.eave : pTop;
    const wallTop = cornice ? eave - cornice[1] : eave;
    const storeys = Math.max(1, Math.round((wallTop - base) / st.floor));
    const floorH = Math.max(2.4, (wallTop - base) / storeys);
    return { ridge: r, top: pTop, eave, floorH, pc, creases: r ? r.creases : [], y: r ? r.y : () => pTop, v: (y) => (wallTop - y) / floorH };
  }
  const whole = part(ridge, top);
  const eave = parts ? Math.min(...[...parts.values()].map((pt) => pt.eave)) : whole.eave;
  const floorH = parts ? [...parts.values()][0].floorH : whole.floorH;
  const partOf = (i) => (parts ? parts.get(edgeHouse[i]) : whole);

  // walls (gable ends: put a corner where the ridge line crosses the wall)
  for (const ring0 of [outer, ...holes]) {
    let ring = ring0;
    let eh = ring0 === outer ? edgeHouse : null;
    let ep = null;
    if ((ridge || parts) && ring0 === outer) {
      // a corner wherever a ridge or hip line crosses the wall, so the wall top follows the roof
      ring = []; eh = edgeHouse ? [] : null; ep = [];
      for (let i = 0; i < ring0.length; i++) {
        const p = ring0[i]; const q = ring0[(i + 1) % ring0.length];
        const pt = partOf(i);
        ring.push(p);
        const cuts = [];
        for (const f of pt.creases) {
          const sp = f(p); const sq = f(q);
          if ((sp > 1e-6 && sq < -1e-6) || (sp < -1e-6 && sq > 1e-6)) cuts.push(sp / (sp - sq));
        }
        cuts.sort((x, y) => x - y);
        for (const t of cuts) ring.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        for (let k = 0; k <= cuts.length; k++) { if (eh) eh.push(edgeHouse[i]); ep.push(pt); }
      }
    }
    let runNo = 0;
    for (const run of wallRuns(ring, eh)) {
      // which windows are lit at night: a seed per stretch of wall, kept in the tile's high bits
      const wallSeed = (hash >>> 5) + runNo++ * 7;
      const wallTile = windowTile(wallTexture ?? st.wall, wallSeed);
      // whole windows along each straight stretch of wall, never across a corner; a stretch too
      // short for a whole window shows one squeezed in the middle, or plain wall
      const wallTop = top - (cornice?.[1] || 0);
      if (replaceWall && ring0 === outer && replaceWall(run,wallTop)) continue;
      const band = plan && ring0 === outer && !ridge && !parts
        ? streetBand(run, plan, bottom, wallTop, facade.nearest, facade.terrain) : null;
      const fronts = band && sections(plan,band.bays);
      if (band) shopfronts(b, T, toRGB, run, band, plan, facade.terrain, wallTop, facade.clearance);
      const k = run.len / st.bay;
      let u0 = 0; let du;
      if (band) du = band.bays / run.len;
      else if (k >= 1) du = Math.round(k) / run.len;
      else if (k >= 0.55) { u0 = 0.5 - k / 2; du = 1 / st.bay; }
      else { u0 = PLAIN_U[0]; du = Math.min(k, PLAIN_U[1] - PLAIN_U[0]) / run.len; }
      let s0 = 0;
      for (let k = 0; k < run.edges.length; k++) {
        const [p, q] = run.edges[k];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const ua = u0 + s0 * du; const ub = u0 + (s0 + len) * du;
        s0 += len;
        if (len < 0.05) continue;
        const wa = ua; const wb = ub;
        // each house along a row in its own paint
        const [wall, wallDark] = eh ? houseColours[eh[run.idx[k]]] : [wall0, wallDark0];
        const pt = ep ? ep[run.idx[k]] : whole;
        // Align all panes to a continuous run. Stop the base at local street grade
        // so deep foundations on King Street never repeat the ground-floor glass.
        if (band) {
          const strip = (lo, hi, v0, v1, tile, lower, upper) => {
            const n = b.nv;
            b.vert(p[0], lo, p[1], lower, wa, v0, tile);
            b.vert(q[0], lo, q[1], lower, wb, v0, tile);
            b.vert(q[0], hi, q[1], upper, wb, v1, tile);
            b.vert(p[0], hi, p[1], upper, wa, v1, tile);
            b.tri(n, n + 1, n + 2);
            b.tri(n, n + 2, n + 3);
          };
          if (band.grade > bottom) strip(bottom, band.grade, 0, 1, T.plain, wallDark, wallDark);
          strip(band.grade, band.split, 1, 0, windowTile(T.frontage,wallSeed), wallDark, wall);
          upperStoreys(b,T,toRGB,fronts,p,q,wa,wb,band,wallTop,facade.clearance, tile=>windowTile(tile,wallSeed));
          continue;
        }
        const v = pt.v;
        const yp = pt.y(p); const yq = pt.y(q);
        const yTop = plan && cornice ? wallTop : Math.min(pt.eave, yp, yq);
        let s = b.nv;
        b.vert(p[0], bottom, p[1], wallDark, wa, v(bottom), wallTile);
        b.vert(q[0], bottom, q[1], wallDark, wb, v(bottom), wallTile);
        b.vert(q[0], yTop, q[1], wall, wb, v(yTop), wallTile);
        b.vert(p[0], yTop, p[1], wall, wa, v(yTop), wallTile);
        b.tri(s, s + 1, s + 2);
        b.tri(s, s + 2, s + 3);
        if (!plan && (yp > yTop + 0.01 || yq > yTop + 0.01)) {
          // gable: the wall above the eaves, in a plain strip of the texture (no window there
          // to be cut by the slope)
          const ga = PLAIN_U[0] + (PLAIN_U[1] - PLAIN_U[0]) * ((s0 - len) / run.len);
          const gb = PLAIN_U[0] + (PLAIN_U[1] - PLAIN_U[0]) * (s0 / run.len);
          s = b.nv;
          b.vert(p[0], yTop, p[1], wall, ga, v(yTop), st.wall);
          b.vert(q[0], yTop, q[1], wall, gb, v(yTop), st.wall);
          b.vert(q[0], yq, q[1], wall, gb, v(yq), st.wall);
          b.vert(p[0], yp, p[1], wall, ga, v(yp), st.wall);
          b.tri(s, s + 1, s + 2);
          b.tri(s, s + 2, s + 3);
        }
      }
    }
  }

  const roofTile = style === 'i' ? T.ribs : T.shingle;
  if (parts) {
    // each house: its own roof, and where it stands above the house next door, the party wall
    // between them shows (a gable end or a step in the roofline)
    for (const pt of parts.values()) {
      const { ring, wall: nb } = pt.pc;
      if (pt.ridge) addPitchedRoof(b, ring, pt.ridge, roof, roofTile);
      else addFlatRoof(b, ring, [], { top: pt.top, roof, st, style });
      const [wall] = houseColours[pt.pc.house] || [wall0];
      for (let k = 0; k < ring.length; k++) {
        if (nb[k] == null) continue;
        const other = parts.get(nb[k]);
        if (other) addPartyWall(b, ring[k], ring[(k + 1) % ring.length], pt, other, wall, st.wall);
      }
    }
  } else if (ridge) addPitchedRoof(b, outer, ridge, roof, roofTile);
  else if (cornice) addRoofBlock(b, outer, holes, { top, cornice, st, th: hash, roof, style, plan, flushRoof, recessed: !!replaceWall });
  else addFlatRoof(b, outer, holes, { top, roof, st, style });

  return { eave, floorH, wall, wallHex };
}

/** One flat piece per roof face: the outline cut by the face's limits. */
export function addPitchedRoof(b, outer, ridge, roof, tile) {
  for (const face of ridge.faces) {
    let part = outer;
    for (const f of face.limits) { part = clipHalf(part, f); if (part.length < 3) break; }
    if (part.length < 3) continue;
    const { all, tris } = triangulate(part);
    const s = b.nv;
    for (const pt of all) {
      const p = [pt.x, pt.y];
      const [u, v] = face.uv(p);
      b.vert(pt.x, ridge.y(p), pt.y, roof, u, v, tile);
    }
    addRoofTris(b, s, all, tris);
  }
}

/**
 * The party wall p→q (in the house's own winding, so it faces the neighbour) wherever house
 * `own`'s roof stands above the neighbour's: from the neighbour's roof up to its own, plain.
 */
export function addPartyWall(b, p, q, own, other, rgb, tile) {
  const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const ts = [0, 1];
  for (const f of [...own.creases, ...other.creases]) {
    const sp = f(p); const sq = f(q);
    if ((sp > 1e-6 && sq < -1e-6) || (sp < -1e-6 && sq > 1e-6)) ts.push(sp / (sp - sq));
  }
  ts.sort((x, y) => x - y);
  const d = (t) => { const m = at(t); return own.y(m) - other.y(m); };
  // between creases both roofs are straight along the wall: split where they cross
  const all = [];
  for (let i = 0; i < ts.length - 1; i++) {
    all.push(ts[i]);
    const da = d(ts[i]); const db = d(ts[i + 1]);
    if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) all.push(ts[i] + (ts[i + 1] - ts[i]) * (da / (da - db)));
  }
  all.push(1);
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  for (let i = 0; i < all.length - 1; i++) {
    const t0 = all[i]; const t1 = all[i + 1];
    if ((t1 - t0) * L < 0.02) continue;
    if (d(t0) < 0.02 && d(t1) < 0.02) continue;
    const a = at(t0); const c = at(t1);
    const ya0 = other.y(a); const ya1 = Math.max(ya0, own.y(a));
    const yc0 = other.y(c); const yc1 = Math.max(yc0, own.y(c));
    const ua = PLAIN_U[0] + (PLAIN_U[1] - PLAIN_U[0]) * t0; const uc = PLAIN_U[0] + (PLAIN_U[1] - PLAIN_U[0]) * t1;
    const s = b.nv;
    b.vert(a[0], ya0, a[1], rgb, ua, 0, tile);
    b.vert(c[0], yc0, c[1], rgb, uc, 0, tile);
    b.vert(c[0], yc1, c[1], rgb, uc, 0.5, tile);
    b.vert(a[0], ya1, a[1], rgb, ua, 0.5, tile);
    b.tri(s, s + 1, s + 2);
    b.tri(s, s + 2, s + 3);
  }
}

// a flat roof with a cornice (or a commercial parapet) is one block: the roof slab sits on the
// walls, a little wider than them, its sides painted as the fascia. Nothing to line up between a
// border and the roof, so no seams.
function addRoofBlock(b, outer, holes, { top, cornice, st, th, roof, style, plan, flushRoof, recessed }) {
  const [projection, h] = cornice;
  const out = flushRoof ? 0 : projection;
  const trim = toRGB(pick(st.trim, th >>> 4));
  const trimDark = toRGB(pick(st.trim, th >>> 4), 0.55);
  const sgn = signedArea(outer) > 0 ? 1 : -1;
  const n = outer.length;
  const off = [];
  for (let i = 0; i < n; i++) {
    const a = outer[(i + n - 1) % n]; const p = outer[i]; const c = outer[(i + 1) % n];
    const n1 = normal(a, p, sgn); const n2 = normal(p, c, sgn);
    let mx = n1[0] + n2[0]; let mz = n1[1] + n2[1];
    const d = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    if (d < 0.2) { mx = n1[0]; mz = n1[1]; } else { mx /= d; mz /= d; }
    const m = Math.hypot(mx, mz);
    if (m > 2.5) { mx *= 2.5 / m; mz *= 2.5 / m; }
    off.push([p[0] + mx * out, p[1] + mz * out]);
  }
  // Keep the surveyed high point. Set the roof membrane below the parapet.
  const seat = plan && !flushRoof && !holes.length && roofSeat(outer);
  const deck = seat ? top - h - (plan.family === 'tower' ? 0.85 : 0.2) : top;
  const lip = seat ? top - (plan.family==='tower'?0.35:0.69) * h : top;
  const y0 = top - h;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p = outer[i]; const q = outer[j]; const P = off[i]; const Q = off[j];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.05) continue;
    const u = Math.hypot(Q[0] - P[0], Q[1] - P[1]) / 0.6;
    if (seat) {
      const k = b.nv;
      b.vert(p[0], deck, p[1], trimDark, 0, 0, T.plain);
      b.vert(q[0], deck, q[1], trimDark, 1, 0, T.plain);
      b.vert(q[0], lip, q[1], trim, 1, 1, T.plain);
      b.vert(p[0], lip, p[1], trim, 0, 1, T.plain);
      b.vert(P[0], lip, P[1], trim, 0, 0, T.plain);
      b.vert(Q[0], lip, Q[1], trim, 1, 0, T.plain);
      b.tri(k,k+2,k+1); b.tri(k,k+3,k+2);
      b.tri(k+4,k+5,k+2); b.tri(k+4,k+2,k+3);
      if (plan.family!=='tower') parapet(b,T,P,Q,p,q,lip,top,trim,trimDark,plan.seed+i);
    }
    let s = b.nv; // fascia
    b.vert(P[0], y0, P[1], trim, 0, 0, T.plain); b.vert(Q[0], y0, Q[1], trim, u, 0, T.plain);
    b.vert(Q[0], lip, Q[1], trim, u, 1, T.plain); b.vert(P[0], lip, P[1], trim, 0, 1, T.plain);
    b.tri(s, s + 1, s + 2); b.tri(s, s + 2, s + 3);
    if (flushRoof) continue;
    s = b.nv; // underside of the overhang
    b.vert(p[0], y0, p[1], trimDark, 0, 0, T.plain); b.vert(q[0], y0, q[1], trimDark, u, 0, T.plain);
    b.vert(Q[0], y0, Q[1], trimDark, u, 1, T.plain); b.vert(P[0], y0, P[1], trimDark, 0, 1, T.plain);
    // The recessed street elevations expose the underside from below.
    if (recessed) {
      b.tri(s, s + 1, s + 2); b.tri(s, s + 2, s + 3);
    } else {
      b.tri(s, s + 2, s + 1); b.tri(s, s + 3, s + 2);
    }
  }
  if (seat) {
    addFlatRoof(b, outer, holes, { top: deck, roof, st, style });
    roofPlant(b, T, toRGB, seat, deck, top, plan.seed);
    return;
  }
  // the slab's top is the roof (over the wider outline, unless offsetting tangled it)
  const ok = Math.sign(signedArea(off)) === Math.sign(signedArea(outer)) && Math.abs(signedArea(off)) >= Math.abs(signedArea(outer));
  const before = b.nv;
  if (ok) addFlatRoof(b, off, holes, { top, roof, st, style });
  if (!ok || b.nv === before) addFlatRoof(b, outer, holes, { top, roof, st, style });
}


function roofRGB(st, hash, roofColour) {
  let roof = toRGB(pick(st.roofs, hash >>> 8));
  if (roofColour != null) {
    // the real colour from the aerial photo, toned down a little (the photos run warm and
    // bright) and mixed with some of the kit's tone so roofs stay calm
    const real = toRGB(roofColour, 0.85);
    const grey = (real[0] + real[1] + real[2]) / 3;
    roof = roof.map((v, i) => Math.round((real[i] * 0.7 + grey * 0.3) * 0.7 + v * 0.3));
  }
  return roof;
}

function addFlatRoof(b, outer, holes, { top, roof, st, style }) {
  const box = style === 'i' ? orientedBox(outer) : null;
  const { all, tris } = triangulate(outer, holes);
  const s = b.nv;
  for (const pt of all) {
    // metal roof ribs run down the short way; tar roofs just tile
    const u = box ? (pt.x * box.ax + pt.y * box.az) / 4 : pt.x / 9;
    const v = box ? (pt.x * box.cx + pt.y * box.cz) / 4 : pt.y / 9;
    b.vert(pt.x, top, pt.y, roof, u, v, st.roof);
  }
  addRoofTris(b, s, all, tris);
}



/**
 * A pitched roof over an outline: { eave, y(p), creases, faces } where y gives the roof height
 * at a point, creases are the ridge and hip lines (linear functions, zero on the line) and each
 * face is a flat piece { limits: [f, …] (the face is where every f >= 0), uv(p) }.
 */
export function pitchedRoof(outer, shape, { top, bottom, st, measured, riseM }) {
  const box = orientedBox(outer);
  if (!box) return null;
  const { ax, az, cx, cz } = box;
  let lo = Infinity; let hi = -Infinity;
  for (const [x, z] of outer) { const a = x * ax + z * az; lo = Math.min(lo, a); hi = Math.max(hi, a); }
  const amid = (lo + hi) / 2; const Lh = (hi - lo) / 2; const Sh = box.half;
  const fill = Math.abs(signedArea(outer)) / box.area;
  // measured roofs are trusted on odd outlines too; guessed ones only on near-rectangles
  if (fill < (measured ? 0.4 : 0.6)) return null;
  const A = (p) => p[0] * ax + p[1] * az - amid;
  const C = (p) => p[0] * cx + p[1] * cz - box.mid;
  const half = shape === 'x' ? Lh : Sh;
  if (!measured && half > 12) return null;
  let rise = riseM != null && measured ? riseM : Math.min(half * (st.steep ? 1 : 0.75), st.steep ? 6.5 : 5.5);
  rise = Math.min(rise, top - bottom - 2.6, half * 1.3);
  if (rise < 0.8) return null;
  const slope = rise / half;
  const eave = top - rise;
  const side = (p) => [(p[0] * ax + p[1] * az) / 3, Math.abs(C(p)) / 2.2];
  const end = (p) => [(p[0] * cx + p[1] * cz) / 3, Math.abs(A(p)) / 2.2];
  let dist; let creases; let faces;
  if (shape === 'x') {
    dist = (p) => Lh - Math.abs(A(p));
    creases = [A];
    faces = [{ limits: [A], uv: end }, { limits: [(p) => -A(p)], uv: end }];
  } else if (shape === 'p') {
    const dS = (p) => Sh - Math.abs(C(p));
    const dL = (p) => Lh - Math.abs(A(p));
    dist = (p) => Math.min(dS(p), dL(p));
    // hip lines run in from the corners at 45 degrees; the ridge joins them
    const d1 = (p) => (Lh - A(p)) - (Sh - C(p)); const d2 = (p) => (Lh + A(p)) - (Sh - C(p));
    const d3 = (p) => (Lh - A(p)) - (Sh + C(p)); const d4 = (p) => (Lh + A(p)) - (Sh + C(p));
    creases = [C, d1, d2, d3, d4];
    const neg = (f) => (p) => -f(p);
    faces = [
      { limits: [C, d1, d2], uv: side },
      { limits: [neg(C), d3, d4], uv: side },
      { limits: [A, neg(d1), neg(d3)], uv: end },
      { limits: [neg(A), neg(d2), neg(d4)], uv: end },
    ];
  } else {
    dist = (p) => Sh - Math.abs(C(p));
    creases = [C];
    faces = [{ limits: [C], uv: side }, { limits: [(p) => -C(p)], uv: side }];
  }
  return { eave, rise, creases, faces, y: (p) => eave + slope * Math.max(0, dist(p)) };
}

function normal(p, q, sgn) {
  const dx = q[0] - p[0]; const dz = q[1] - p[1];
  const l = Math.hypot(dx, dz) || 1;
  return sgn > 0 ? [dz / l, -dx / l] : [-dz / l, dx / l];
}

/** Roof triangles, wound to face up. */
function addRoofTris(b, s, all, tris) {
  for (const [i, j, k] of tris) {
    const A = all[i]; const B = all[j]; const C = all[k];
    // y of the normal of (B-A) x (C-A) (x-z plane; the slope never tips a roof past upright)
    const ny = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
    if (ny > 0) b.tri(s + i, s + j, s + k);
    else b.tri(s + i, s + k, s + j);
  }
}

