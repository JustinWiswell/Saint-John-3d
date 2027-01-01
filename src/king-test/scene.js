// Builds the whole detailed King Street as one three.js scene, in the street's own axes (layout.js).
// Used by the dusk test page (main.js) and inside the map (in-map.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { opaque, glassMaterial, skyMaterial, farMaterial, shared, COMMON } from './shade.js';
import { bakeLight, bakeGround } from './light.js';
import { Split } from './mesher.js';
import { buildBlock } from './buildings.js';
import { buildStreet, leaves, backdrop } from './street.js';
import { loadCars } from './cars.js';
import { loadPeople } from './people.js';
import { rng } from './layout.js';
import { setHour } from './hour.js';
import { gardenMesh } from './plaza.js';

function texture(base, renderer, name) {
  return new Promise((ok, no) => new THREE.TextureLoader().load(`${base}${name}.webp`, (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.colorSpace = THREE.NoColorSpace; ok(t); }, undefined, no));
}

function treeMaterial(map) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...shared, uMap: { value: map } }, alphaToCoverage: true,
    vertexShader: `attribute vec4 leaf; varying vec3 vP,vN; varying vec2 vU; varying vec4 vL; varying float vIn;
      uniform float uTime; void main(){ vU=uv; vL=leaf; vec3 q=position; float k=step(uv.x,.7995)*smoothstep(1.5,7.,q.y);
      vec4 p=instanceMatrix*vec4(q,1.); p.xyz+=k*.035*vec3(sin(uTime*1.3+p.x*1.7+p.y),sin(uTime*1.9+p.z*2.1),cos(uTime*1.1+p.z*1.3));
      vIn=length(q.xz)/3.2; vP=p.xyz; vN=normalize(mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${COMMON} varying vec3 vP,vN; varying vec2 vU; varying vec4 vL; varying float vIn; uniform sampler2D uMap;
      void main(){ vec4 t=texture2D(uMap,vU); bool spray=vU.x<.7995; vec3 c=t.rgb*t.rgb; vec3 n=normalize(vN), v=normalize(cameraPosition-vP); float a=1.;
        if(spray){ a=clamp((t.a-.42)/max(fwidth(t.a),.0001)+.5,0.,1.); if(a<.05)discard;
          float g=smoothstep(.0,.10,t.g-max(t.r,t.b)*.98); float l=dot(t.rgb,vec3(.3,.6,.1)); float h=texture2D(uNoise,vP.xy*.21+vP.z*.13).r; float h2=hash2(floor(vU*vec2(26.,21.))+floor(vP.xz*2.));
          vec3 turn=mix(vL.rgb,vL.rgb*vec3(1.25,1.7,1.5),smoothstep(.45,.8,h+.35*h2-.1)); c=mix(c,turn*(.30+1.5*l*l),max(g,.35)); }
        if(dot(n,v)<0.)n=-n;
        vec3 sum,dir; float sky; lamps(vP,sum,dir,sky); float depth=mix(.38,1.,clamp(vIn,0.,1.));
        vec3 col;
        if(spray){ float s=dot(n,dir); vec3 wrap=sum*(.30+.55*max(s,0.)+.40*max(-s,0.)); vec3 west=uWest*.394*pow(max(dot(-v,vec3(1.,.05,0.)),0.),3.); vec3 sun=sunOn(vP,uSunDir)*(.38+.5*max(dot(n,uSunDir),0.)+.35*pow(max(dot(-v,uSunDir),0.),3.)); col=c*((skyLight(vec3(n.x,.6,n.z))*.85*sky+west+sun)*depth+wrap*mix(.6,1.,depth)); }
        else col=c*(skyLight(n)*sky*.8+sum*max(0.,.2+.8*dot(n,dir))+sunOn(vP,n));
        gl_FragColor=vec4(haze(col,vP),a); }`,
  });
}

/** The same tree for far away: every third spray of leaves, each grown to cover for the two that went. Twigs go too. */
function fewerLeaves(g, every = 3) {
  const P = g.attributes.position.array, U = g.attributes.uv, N = g.attributes.normal, I = g.index.array, root = Int32Array.from({ length: P.length / 3 }, (_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let k = 0; k < I.length; k += 3) { const a = find(I[k]); root[find(I[k + 1])] = a; root[find(I[k + 2])] = a; }
  const parts = new Map(); for (let k = 0; k < I.length; k += 3) { const r = find(I[k]); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(I[k], I[k + 1], I[k + 2]); }
  const pos = [], uv = [], nor = [], idx = []; let n = 0;
  for (const [r, tris] of parts) {
    const leaf = U.getX(r) < .7995, seen = new Map(), mid = [0, 0, 0]; if (leaf && n++ % every) continue;
    const own = [...new Set(tris)]; for (const i of own) for (let c = 0; c < 3; c++) mid[c] += P[i * 3 + c] / own.length;
    if (!leaf) { let size = 0; for (const i of own) size = Math.max(size, Math.hypot(P[i * 3] - mid[0], P[i * 3 + 1] - mid[1], P[i * 3 + 2] - mid[2])); if (size < 1.2) continue; }
    for (const i of own) { const k = leaf ? Math.sqrt(every) * .94 : 1; seen.set(i, pos.length / 3); for (let c = 0; c < 3; c++) pos.push(mid[c] + (P[i * 3 + c] - mid[c]) * k); uv.push(U.getX(i), U.getY(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); }
    for (const i of tris) idx.push(seen.get(i));
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); o.setIndex(idx); return o;
}

async function plantTrees(gltfs, spots, near, green) {
  const list = []; const r = rng(31); const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  const colours = green ? [[.085, .115, .035], [.065, .10, .035], [.10, .12, .035], [.075, .11, .045], [.11, .12, .035]] : [[.62, .34, .05], [.60, .20, .035], [.50, .085, .03], [.66, .44, .07], [.56, .27, .04]]; // the map's trees are green
  const groups = [[], []]; spots.forEach((s, i) => groups[i % 3 === 2 ? 1 : 0].push([...s, i]));
  const tall = [];
  gltfs.forEach((file, k) => {
    const mine = groups[k]; const levels = ['small_near', 'small_mid'].map((name) => {
      const o = file.scene.getObjectByName(name); o.updateWorldMatrix(true, false); const src = o.geometry, g = new THREE.BufferGeometry(); const p = src.attributes.position, P = new Float32Array(p.count * 3), v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); P.set([v.x, v.y, v.z], i * 3); }
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', src.attributes.normal); g.setAttribute('uv', src.attributes.uv); g.setIndex(src.index);
      g.computeBoundingBox(); tall[k] = Math.max(tall[k] || 0, g.boundingBox.max.y * 1.08);
      const map = o.material.map; map.colorSpace = THREE.NoColorSpace; map.anisotropy = 4; map.needsUpdate = true;
      return { g, map };
    }); levels.push({ g: fewerLeaves(levels[1].g), map: levels[1].map });
    for (const [l, { g, map }] of levels.entries()) { const mesh = levels[l] = new THREE.InstancedMesh(g, treeMaterial(map), mine.length); mesh.frustumCulled = false; g.setAttribute('leaf', new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 4), 4)); }
    const items = mine.map(([u, y, n, h]) => { const s = h ? h / tall[k] : 1.0 + r() * .28; E.set(0, r() * 6.28, 0); return { u, n, m: M.compose(new THREE.Vector3(u, y - .05, n), Q.setFromEuler(E), new THREE.Vector3(s, s * 1.08, s)).clone(), c: [...colours[Math.floor(r() * 5)], r()] }; });
    list.push({ levels, items });
  });
  const look = new THREE.Vector3();
  const update = (camera) => { const eye = camera.position; camera.getWorldDirection(look); const edge = Math.cos(Math.min(1.5, Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)) + .3)), flat = Math.hypot(look.x, look.z) || 1; // leaves out trees behind you
    for (const { levels, items } of list) { const n = [0, 0, 0]; for (const t of items) { const x = t.u - eye.x, z = t.n - eye.z, d = Math.hypot(x, z), far = Math.hypot(d, eye.y - 20); if (d > 14 && Math.abs(look.y) < .5 && (x * look.x + z * look.z) / flat < edge * d) continue; const k = far > 75 ? 2 : far < near ? 0 : 1; levels[k].setMatrixAt(n[k], t.m); levels[k].geometry.attributes.leaf.setXYZW(n[k]++, ...t.c); } levels.forEach((l, k) => { l.count = n[k]; l.visible = n[k] > 0; l.instanceMatrix.needsUpdate = true; l.geometry.attributes.leaf.needsUpdate = true; }); } };
  return { group: list.flatMap((l) => l.levels), update };
}

function glowPoints(pixels, pos, col, size, dynamic) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos instanceof Float32Array ? pos : new Float32Array(pos), 3).setUsage(dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...shared, uPx: pixels },
    vertexShader: 'attribute vec3 color; attribute float size; uniform float uPx,uLamp; varying vec3 vC; void main(){vec4 p=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_Position.z-=.0006*gl_Position.w;float d=-p.z;float s=size*uPx/d;gl_PointSize=clamp(s,2.,260.);vC=color*min(1.,s/2.)*exp(-d*.0007)*smoothstep(.6,3.,d)*uLamp;if(uLamp<.01)gl_Position=vec4(2.,2.,2.,1.);}',
    fragmentShader: 'varying vec3 vC; void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),2.6)*.55+smoothstep(.22,.0,d);gl_FragColor=vec4(vC*a,1.);}' }));
  p.frustumCulled = false; p.renderOrder = 6; return p;
}

function signBoards(list, street) { // one canvas for every sign
  const c = document.createElement('canvas'); c.width = 1024; c.height = 2048; const x = c.getContext('2d'); const pos = [], uv = [], glow = [], idx = [], nor = []; let row = 0;
  const add = (draw, w, h, corners, n, lit) => { const y = row * 64; row++; x.save(); x.translate(0, y); x.beginPath(); x.rect(0, 0, 1024, 64); x.clip(); draw(x); x.restore(); const k = pos.length / 3; corners.forEach((p) => { pos.push(...p); nor.push(...n); glow.push(lit); }); uv.push(0, 1 - (y + 63) / 2048, w / 1024, 1 - (y + 63) / 2048, w / 1024, 1 - (y + 1) / 2048, 0, 1 - (y + 1) / 2048); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); void h; };
  for (const s of list) {
    x.font = s.lit ? '700 48px Helvetica, Arial, sans-serif' : '700 44px "Times New Roman", Georgia, serif'; const track = s.lit ? 6 : 5, w = [...s.text].reduce((a, ch) => a + x.measureText(ch).width + track, 0) + 16, W = s.h * w / 64;
    const flip = s.wall.out[1] < 0 ? -1 : 1, a = s.wall.at(s.x - flip * W / 2, s.y - s.h / 2, s.out), b = s.wall.at(s.x + flip * W / 2, s.y - s.h / 2, s.out), up = (p) => [p[0], p[1] + s.h, p[2]];
    add((q) => { q.fillStyle = s.lit ? '#fff1d6' : s.ink; q.textBaseline = 'middle'; let at = 8; for (const ch of s.text) { q.fillText(ch, at, 34); at += q.measureText(ch).width + track; } }, w, 64, [a, b, up(b), up(a)], s.wall.O, s.lit ? 3.2 : 0);
  }
  const names = [...new Set(street.map((s) => s.name))], rows = {};
  names.forEach((name) => { rows[name] = row; const y = row++ * 64; x.fillStyle = '#17324f'; x.fillRect(0, y, 330, 64); x.strokeStyle = '#e8e6df'; x.lineWidth = 3; x.strokeRect(4, y + 4, 322, 56); x.fillStyle = '#f2f0e8'; x.font = '600 30px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, 165, y + 34, 300); x.textAlign = 'left'; });
  for (const s of street) for (const e of [1, -1]) {
    const X = s.turn ? [0, 0, e] : [e, 0, 0], n = s.turn ? [-e, 0, 0] : [0, 0, e], W = .5, H = .1, o = n.map((v) => v * .012), y = rows[s.name] * 64, k = pos.length / 3;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(s.x + X[0] * W * i + o[0], s.y + H * j, s.z + X[2] * W * i + o[2]); nor.push(...n); glow.push(0); } uv.push(0, 1 - (y + 63) / 2048, 330 / 1024, 1 - (y + 63) / 2048, 330 / 1024, 1 - (y + 1) / 2048, 0, 1 - (y + 1) / 2048); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1)); g.setIndex(idx);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace;
  return new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...shared, uMap: { value: t } }, vertexShader: 'attribute float glow; varying vec3 vP,vN; varying vec2 vU; varying float vG; void main(){vP=position;vN=normal;vU=uv;vG=glow;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
    fragmentShader: `${COMMON} varying vec3 vP,vN; varying vec2 vU; varying float vG; uniform sampler2D uMap; void main(){vec4 t=texture2D(uMap,vU); if(t.a<.3)discard; vec3 n=normalize(vN),s,d; float k; lamps(vP+n*.3,s,d,k); vec3 c=t.rgb*t.rgb; gl_FragColor=vec4(haze(c*(skyLight(n)*k+s*max(0.,.3+.7*dot(n,d))+sunOn(vP,n))+c*vG*max(uLamp,.25),vP),1.);}` }));
}

/** city: also the buildings, water and lights beyond the street (the map has its own). */
export async function makeStreet(renderer, { base, pixels, step = async () => {}, city = true, nearTrees = 26, dayShare = 0, nightShare = 0 }) {
  const scene = new THREE.Scene();
  const names = ['brick', 'stone', 'asphalt', 'walk', 'paver'];
  const ktx = new KTX2Loader().detectSupport(renderer); const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx);
  const treesReady = Promise.all(['ez-ash', 'ez-oak'].map((n) => gltf.loadAsync(`${base}${n}.glb`))), peopleReady = loadPeople(base, gltf), carsReady = loadCars(base), farReady = city && fetch(`${base}backdrop.json`).then((r) => r.json());
  for (const p of [treesReady, peopleReady, carsReady, farReady]) if (p) p.catch(() => {}); // reported where they are awaited
  const [noise, ...tex] = await Promise.all(['noise', ...names.flatMap((n) => [n, `${n}_n`])].map((n) => texture(base, renderer, n))); shared.uNoise.value = noise;
  const T = (n) => ({ map: tex[names.indexOf(n) * 2], bump: tex[names.indexOf(n) * 2 + 1] });

  await step(.3, 'Laying King Street…');
  const lights = [], cuts = [-142, -72, 2, 70, 136, 236]; const mesher = new Split(cuts), fine = new Split([-170, -142, -106, -72, -36, 2, 36, 70, 104, 136, 180, 236, 280]); bakeGround();
  const { signs, beacons } = buildBlock(mesher, lights), street = buildStreet(mesher, fine, lights, city);
  await step(.45, 'Lighting the lamps…'); bakeLight(lights);
  // the sky once into a small cube, for reflections
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), skyMaterial()); dome.frustumCulled = false; dome.renderOrder = 1;
  const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); const skyScene = new THREE.Scene(); skyScene.add(dome); const eye = new THREE.CubeCamera(.1, 100, cube), reflectSky = () => { scene.remove(dome); skyScene.add(dome); eye.update(renderer, skyScene); scene.add(dome); }; setHour(dayShare, nightShare); eye.update(renderer, skyScene); shared.uEnv.value = cube.texture;

  const materials = {
    brick: opaque({ ...T('brick'), tile: 1.76, rough: .85, shine: .03, bumpiness: 1.1, defines: { FACADE: 1 } }), stone: opaque({ ...T('stone'), tile: 2.4, rough: .75, shine: .035, defines: { FACADE: 1 } }),
    ashlar: opaque({ ...T('stone'), tile: 2.4, rough: .75, shine: .035, defines: { FACADE: 1, ASHLAR: 1 } }), cast: opaque({ ...T('walk'), tile: 3, rough: .8, shine: .03, bumpiness: .7, defines: { FACADE: 1 } }),
    asphalt: opaque({ ...T('asphalt'), tile: 4, rough: .62, shine: .05, bumpiness: .55, defines: { ROAD: 1 } }), grass: opaque({ ...T('asphalt'), tile: 1.7, rough: .95, shine: .01, bumpiness: 1.6, defines: { GRASS: 1 } }), sand: opaque({ ...T('asphalt'), tile: 2.2, rough: .95, shine: .01, bumpiness: .8 }), walk: opaque({ ...T('walk'), tile: 3, rough: .62, shine: .04 }), paver: opaque({ ...T('paver'), tile: 1.6, rough: .55, shine: .045, bumpiness: 1.2 }),
    paint: opaque({ rough: .35, shine: .05, side: THREE.DoubleSide }), metal: opaque({ rough: .3, shine: .10 }), plain: opaque({ rough: .7 }), roof: opaque({ rough: .8 }), slope: opaque({ rough: .06, shine: .10 }), cloth: opaque({ rough: .9, shine: .02, side: THREE.DoubleSide }), leafy: opaque({ rough: .8, side: THREE.DoubleSide }),
    mark: opaque({ rough: .6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), glow: opaque({ glow: 1 }), glass: glassMaterial(),
  };
  const big = mesher.meshes(materials); for (const mesh of big) scene.add(mesh); await step(.5); const small = fine.meshes(materials); small.forEach((o) => scene.add(o)); scene.add(signBoards(signs, street.signs)); scene.add(gardenMesh(street.garden)); scene.add(dome);
  const leafMat = opaque({ rough: .6, side: THREE.DoubleSide }); leafMat.vertexShader = leafMat.vertexShader.replace('attribute vec4 color;', 'attribute vec4 color; attribute vec3 tint;').replace('vC=color;', 'vC=vec4(tint,1.);'); scene.add(leaves(street.trees, leafMat));
  if (city) {
    await step(.6, 'Raising the rest of Uptown…');
    const waterMat = new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: 'varying vec3 vP; void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `${COMMON} varying vec3 vP; void main(){vec3 v=normalize(vP-cameraPosition);vec4 a=texture2D(uNoise,vP.xz/61.+uTime*.004),b=texture2D(uNoise,vP.zx/17.-uTime*.009);vec3 n=normalize(vec3((a.r+b.g-1.)*.10,1.,(a.b+b.r-1.)*.10));vec3 r=reflect(v,n);r.y=abs(r.y);float f=.03+.97*pow(clamp(1.-max(dot(-v,n),0.),0.,1.),5.);gl_FragColor=vec4(haze(mix(vec3(.02,.03,.045),textureLod(uEnv,r,1.5).rgb,f),vP),1.);}` });
    const far = backdrop(await farReady, farMaterial(), opaque({ rough: .95 }), waterMat); far.group.forEach((o) => { o.frustumCulled = false; scene.add(o); }); scene.add(glowPoints(pixels, far.pts, far.cl.map((v) => v * 1.3), new Array(far.pts.length / 3).fill(1.6)));
  }
  scene.add(glowPoints(pixels, beacons.flat(), beacons.flatMap(() => [1.6, .10, .05]), beacons.map(() => 1.5))); scene.add(glowPoints(pixels, street.lampAt.flat(), street.lampAt.flatMap(() => [1.1, .68, .33]), street.lampAt.map(() => 2.3)));

  await step(.72, 'Planting trees and parking cars…');
  const trees = await plantTrees(await treesReady, street.trees, nearTrees, !city); trees.group.forEach((o) => scene.add(o));
  const cars = await carsReady; if (!city) cars.edge = 82; cars.beam.material.uniforms.uMap.value = T('asphalt').map; cars.group.forEach((o) => scene.add(o));
  const head = [1.9, 1.75, 1.4], tail = [.75, .05, .03]; const carGlow = glowPoints(pixels, cars.lampPos, cars.moving.flatMap(() => [...head, ...head, ...tail, ...tail]), cars.moving.flatMap(() => [1.1, 1.1, .6, .6]), true); scene.add(carGlow);
  await step(.86, 'Inviting a few people…');
  const people = await peopleReady; people.group.forEach((o) => scene.add(o));
  ktx.dispose();
  scene.traverse((o) => { if (!o.isInstancedMesh && !o.isBone) o.updateMatrixWorld(); });


  const treeAt = new THREE.Vector3(1e9, 0, 0), treeTurn = new THREE.Quaternion();
  /** Move everything that moves; camera is in the street's axes. */
  function update(clock, camera) {
    shared.uTime.value = clock;
    if (treeAt.distanceTo(camera.position) > 2.5 || treeTurn.angleTo(camera.quaternion) > .12) { treeAt.copy(camera.position); treeTurn.copy(camera.quaternion); trees.update(camera); }
    cars.update(clock, camera); carGlow.geometry.attributes.position.needsUpdate = true; people.update(clock, camera.position); for (const o of small) o.visible = o.geometry.boundingSphere.center.distanceTo(camera.position) < o.geometry.boundingSphere.radius + 48;
  }
  return { scene, update, reflectSky, solid: [...big, ...small], trees, cars, people, dome };
}
