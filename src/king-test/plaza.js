// Ihtoli-maqahamok, the gathering space at the head of Market Slip: the same stage, glass-roofed patios,
// planting beds, red path and tidal steps as the map's (waterfront.js, market-shore.js), rebuilt here with
// the street's own materials and light.
import * as THREE from 'three';
import { PLAZA_LAMPS, gardenDetails, planting, plazaDetails, stage, trees as young } from '../waterfront.js';
import { shore } from '../market-shore.js';
import { plazaXZ } from '../market-plaza.js';
import { gardenMap } from '../market-materials.js';
import { rgb } from '../landmark-mesh.js';
import { LAMP_TILE } from '../building-kit.js';
import { COMMON, shared } from './shade.js';
import { height, toBlock, WALK } from './layout.js';

export const PATIO = { n: 19.75, sign: WALK + 4.0 }; // the front edge of the patios, and where their names stand
const spot = (u, v) => toBlock(...plazaXZ(u, v));
const ground = { heightAt: (x, z) => height(toBlock(x, z)[0]) + WALK - .25 }; // the map's pieces sit .28 above the ground they are given

// each colour of the map's model, and what it is made of here: [material, colour or how much to brighten it]
const LOOK = new Map();
const made = (mat, col, ...hexes) => hexes.forEach((h) => LOOK.set(rgb(h), [mat, col]));
made('grass', [.50, .98, .30], 0x648637, 0x769147); made('paver', [1.15, .92, .9], 0xc54e4b); made('walk', [1.22, 1.14, .98], 0xe8dac2);
made('metal', [.02, .028, .036], 0x203344, 0x52606c, 0x465765); made('slope', [.035, .06, .07], 0x4e7885, 0x395e6d);
made('plain', [.035, .045, .06], 0x435164, 0x21384d, 0x314b64);
made('cast', 1.7, 0xdcd4bf, 0x938773, 0x918777, 0x938b80, 0xc3b8a7, 0x83796e, 0xd4c7ac, 0xcfae8a, 0xdcbf9d, 0x907961, 0xa5a199);
made('cloth', 1, 0x254f51, 0xe5c687, 0x96352a, 0xf4e4be, 0xe1cfab, 0x514134, 0x253d54, 0xe9dcb9, 0x45603f, 0xe0bf80, 0xbc7038, 0xf2ddb0);

/** Takes the map's corners and triangles and passes them to the street's mesher. */
class Carry {
  constructor(m) { this.m = m; this.v = []; this.t = []; this.footDm = 0; }
  get nv() { return this.v.length; }
  vert(x, y, z, c, u, v, tile) { const [a, n] = toBlock(x, z); return this.v.push([[a, y, n], c, tile]) - 1; }
  tri(...t) { this.t.push(t); } // some name corners that come later: made at the end
  done() { for (const t of this.t) this.make(...t); }
  make(a, b, c) {
    const [p, q, r] = [a, b, c].map((i) => this.v[i][0]), [, tone, tile] = this.v[a], look = LOOK.get(tone), lit = tone.map((k) => k / 255);
    const mat = tile === LAMP_TILE ? 'glow' : look ? look[0] : 'plain', col = mat === 'glow' ? [7, 4.8, 2.6] : !look ? lit : look[1].length ? look[1] : lit.map((k) => k * look[1]);
    this.put(mat, p, q, r, col, mat === 'grass' || mat === 'walk' || mat === 'paver');
  }
  put(mat, p, q, r, col, follows) { // ground pieces are cut small, to follow the ground they lie on
    const len = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]), l = [len(p, q), len(q, r), len(r, p)], k = l.indexOf(Math.max(...l));
    if (follows && l[k] > 4.5) { const t = [p, q, r], a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], h = a.map((v, i) => (v + b[i]) / 2); this.put(mat, a, h, c, col, true); this.put(mat, h, b, c, col, true); return; }
    const e = q.map((v, i) => v - p[i]), f = r.map((v, i) => v - p[i]), out = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    this.m.quad(mat, p, q, r, r, col, follows ? [0, 1, 0] : out);
  }
}

/** Just the corners: the planting is drawn as one mesh of its own. */
class Leaves { constructor() { this.p = []; this.c = []; this.uv = []; this.i = []; } get nv() { return this.p.length / 3; } vert(x, y, z, c, u, v) { const [a, n] = toBlock(x, z); this.p.push(a, y, n); this.c.push(...c.map((k) => k / 255)); this.uv.push(u, v); return this.nv - 1; } tri(a, b, c) { this.i.push(a, b, c); } }

export function buildPlaza({ m, lights, lamp, trees }) {
  const b = new Carry(m), floor = height(265) + WALK, leaves = new Leaves();
  stage(b, { base: floor, top: floor + 6.4, apron: false }, ground); shore(b, ground, { deep: 7 }); plazaDetails(b, ground, { own: false }); gardenDetails(b, ground); b.done(); planting(leaves, ground, { crowns: false });
  for (const [u, v] of PLAZA_LAMPS) lamp(...spot(u, v), false);
  young.forEach(([u, v], i) => { const [a, n] = spot(u, v); trees.push([a, height(a) + WALK + .3, n, 5 + (i * 7 % 5) * .35]); });
  for (const u of [29.5, 34, 38.5]) { const [a, n] = spot(u, 36); lights.push({ x: a, y: floor + 5, z: n, power: 13, c: [1, .76, .5], soft: 2 }); } // on the stage
  for (const [a, c] of [[.3, 10], [10.3, 20], [20.3, 31], [31.3, 41.5], [42, 52], [52.3, 61.6]]) for (const t of [.25, .75]) { const [u, n] = spot(a + (c - a) * t, 8.4); lights.push({ x: u, y: height(u) + WALK + 3, z: n, power: 5, c: [1, .7, .4], soft: 1.2 }); } // in each patio
  return leaves;
}

export function gardenMesh(leaves) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(leaves.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(leaves.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(leaves.uv, 2)); g.setIndex(leaves.i);
  const map = gardenMap(); map.colorSpace = THREE.NoColorSpace; map.anisotropy = 4;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, uniforms: { ...shared, uMap: { value: map } },
    vertexShader: 'attribute vec3 color; uniform float uTime; varying vec3 vP,vC; varying vec2 vU; void main(){vU=uv;vC=color;vec4 p=vec4(position,1.);p.xz+=.02*fract(uv.y*2.)*vec2(sin(uTime*1.3+p.x*1.7),cos(uTime*1.1+p.z*1.9));vP=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader: `${COMMON} varying vec3 vP,vC; varying vec2 vU; uniform sampler2D uMap; void main(){ vec4 t=texture2D(uMap,vU); float a=clamp((t.a-.4)/max(fwidth(t.a),.0001)+.5,0.,1.); if(a<.05)discard; vec3 n=vec3(0.,1.,0.),s,d; float k; lamps(vP+n*.3,s,d,k); vec3 c=vC*t.rgb*t.rgb*(.3+.3*fract(vU.y*2.)); c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.8); gl_FragColor=vec4(haze(c*(skyLight(n)*k*.9+s*.6+sunOn(vP,uSunDir)*.75),vP),a); }` }));
  mesh.name = 'Market Slip planting'; return mesh;
}
