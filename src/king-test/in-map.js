// The detailed King Street inside the map. Come close and it is fetched, built and faded in at its real
// place; leave and the map's own King Street comes back. Each frame it is drawn first, into its own picture
// with film colours and glow, and the map is drawn round it (cut.js).
import * as THREE from 'three';
import { openSides, remains } from './remains.js';
import { AREA, MASK, cut, depth, keepOnKing, lift, mask } from './cut.js';
import { grade, hazeShown, setHour, sharesAt } from './hour.js';
import { CROSS, height, NORTH, NORTH_UP, SOUTH, toBlock, ease } from './layout.js';
import { Picture } from './picture.js';
import { makeStreet } from './scene.js';
import { followGround, shared } from './shade.js';
import { SUN } from '../look.js';
import { gpuOnly } from '../gpu-only.js';

const FETCH = 620, SHOW = 340, LEAVE = 400; // metres from the street to the camera
const BLEND = .9; // seconds the old and the new street take to melt into each other
const SITE = (u, n) => u > -142 && u < -76.9 && n > 0 && n < 48; // 81-91 King: torn down in 2021, so nothing of the map's old block comes back
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class KingStreet {
  constructor({ renderer, scene, camera, world, ground, sky, base, onState = () => {} }) {
    Object.assign(this, { renderer, map: scene, camera, world, ground, sky, base, onState });
    this.state = 'away'; // away | loading | ready | failed
    this.on = false; this.share = 0; this.clock = 0; this.hour = [NaN, NaN]; this.mirrored = [NaN, NaN];
    this.eye = new THREE.PerspectiveCamera(); this.turn = new THREE.Matrix4();
    const [ou, on] = toBlock(0, 0), [xu, xn] = toBlock(1, 0).map((v, i) => v - [ou, on][i]), [zu, zn] = toBlock(0, 1).map((v, i) => v - [ou, on][i]);
    this.turn.set(xu, 0, zu, ou, 0, 1, 0, 0, xn, 0, zn, on, 0, 0, 0, 1); this.back = this.turn.clone().invert();
    this.picture = new Picture(renderer, { own: false, depth });
    this.frames = 0; this.spent = 0; this.v = new THREE.Vector3(); this.haze = new THREE.Color();
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uOld: { value: null }, uK: { value: 1 } }, vertexShader: 'varying vec2 vU; void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 vU; uniform sampler2D uOld; uniform float uK; void main(){gl_FragColor=vec4(texture2D(uOld,vU).rgb,uK);}' })); this.veil.frustumCulled = false;
  }

  /** Metres from the camera to the detailed stretch of street. */
  distance() {
    const p = this.camera.position, [u, n] = toBlock(p.x, p.z), a = clamp(u, -280, 320), b = clamp(n, -50, 45), [x, z] = toBlock.back(a, b);
    return Math.hypot(u - a, n - b, Math.max(0, p.y - this.ground.heightAt(x, z)));
  }

  /** How much a building of the street is raised or lowered at (u, n) to sit on the map's ground. Side streets follow the ground. */
  liftAt(u, n) {
    if (CROSS.some((q) => q.sides.includes(n < 0 ? -1 : 1) && Math.abs(u - q.u) < q.half + 1.2)) return this.groundLift(u, n);
    const u1 = Math.min(u, 296), open = Math.max(1 - ease(-150, -136, u), ease(134, 150, u)); // the squares follow the ground all the way across; between the fronts it stops at the walls
    const s = SOUTH + (-62 - SOUTH) * open, north = u < 0 ? NORTH_UP : NORTH, t = north + ((u > 0 ? 30 : 62) - north) * open, n1 = clamp(n, s, t);
    return this.around(u1, n1, s, t);
  }
  /** The same for what lies on the ground: it follows it all the way to where the map takes over. */
  groundLift(u, n) { return u > 200 && n < 30 ? this.liftAt(u, n) : this.around(Math.min(u, 296), clamp(n, -88, 88), -88, 88, 4 - 2 * ease(20, 34, Math.abs(n)) * (1 - Math.max(ease(-136, -150, u), ease(150, 160, u)))); }
  around(u1, n1, s, t, far = 4) {
    let sum = 0, k = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const w = (2 - Math.abs(i)) * (2 - Math.abs(j)), a = u1 + i * far, [x, z] = toBlock.back(a, clamp(n1 + j * far, s, t)); sum += w * (this.ground.heightAt(x, z) - height(a)); k += w; }
    return clamp(sum / k, -9, 9);
  }

  async load() {
    this.state = 'loading'; this.onState(this.state); const began = performance.now();
    try {
      const pause = () => new Promise((r) => { setTimeout(r, 30); }); // the map keeps drawing between the steps
      this.street = await makeStreet(this.renderer, { base: this.base, pixels: this.picture.pixels, step: pause, city: false });
      this.keepRoofs(); for (const o of this.street.solid) gpuOnly(o.geometry); // phones close a page that holds too much memory
      const half = THREE.DataUtils.toHalfFloat, { u0, u1, n0, n1 } = AREA, { width: W, height: H, data } = lift.image;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = u0 + (i + .5) / W * (u1 - u0), n = n0 + (j + .5) / H * (n1 - n0), [x, z] = toBlock.back(u, n), k = (j * W + i) * 4; data[k] = half(this.ground.heightAt(x, z)); data[k + 1] = half(this.liftAt(u, n)); data[k + 2] = half(this.groundLift(u, n)); data[k + 3] = half(height(u)); }
      lift.needsUpdate = true; shared.uLift.value = lift; shared.uUnder.value = 1; shared.uLiftBox.value.set(u0, n0, 1 / (u1 - u0), 1 / (n1 - n0));
      await pause(); this.drawMask(); await pause(); this.drawShadows(); followGround(this.street.scene); await pause();
      this.fit(); const was = this.renderer.getRenderTarget(); this.renderer.setRenderTarget(this.picture.main); this.track(); this.setLight();
      const compiled = this.renderer.compileAsync(this.street.scene, this.eye); this.renderer.setRenderTarget(was); await compiled; await this.warmUp(pause);
      this.state = 'ready'; this.took = Math.round(performance.now() - began);
    } catch (err) { console.warn('No detailed King Street', err); this.state = 'failed'; }
    this.onState(this.state);
  }

  /** Hands every picture and shape to the graphics chip now, a few at a time, so the first frame of the street doesn't stutter. */
  async warmUp(pause) {
    const all = new Set(); this.street.scene.traverse((o) => { for (const m of [o.material].flat()) for (const u of Object.values(m?.uniforms || {})) for (const t of [u.value].flat()) if (t?.isTexture && !t.isDepthTexture && !t.isRenderTargetTexture && t.image) all.add(t); });
    for (const t of all) { this.renderer.initTexture(t); await pause(); }
    const r = this.renderer, t = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType }), over = this.eye.clone(), was = r.getRenderTarget(), auto = r.autoClear; over.position.set(0, 900, 0); over.up.set(1, 0, 0); over.lookAt(0, 0, 0); over.updateMatrixWorld(); r.autoClear = true;
    this.street.update(0, over); r.setRenderTarget(t); r.render(this.street.scene, over); r.setRenderTarget(was); r.autoClear = auto; t.dispose(); await pause();
  }

  /** The roofs' triangles, for roofAt: [u, height, n] three times each. */
  keepRoofs() {
    this.roofs = []; for (const { name, geometry: g } of this.street.solid) if (name === 'roof') { const p = g.attributes.position.array, i = g.index.array; for (let k = 0; k < i.length; k += 3) this.roofs.push(Float32Array.from([0, 1, 2].flatMap((c) => [...p.subarray(i[k + c] * 3, i[k + c] * 3 + 3)]))); }
  }
  /** Height of the detailed roof over a point of the map, or null where the street has none or isn't showing. */
  roofAt(x, z) {
    if (!this.on || !this.roofs) return null; const [u, n] = toBlock(x, z); let best = null;
    for (const t of this.roofs) { const s = (i, j) => (t[j] - t[i]) * (n - t[i + 2]) - (t[j + 2] - t[i + 2]) * (u - t[i]), a = s(0, 3), b = s(3, 6), c = s(6, 0); if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) { const k = a + b + c; if (k) best = Math.max(best ?? -1e9, (b * t[1] + c * t[4] + a * t[7]) / k); } }
    return best === null ? null : best + this.liftAt(u, n);
  }

  /** Where the street has its own ground and buildings, and which parts of the map's buildings they replace. */
  drawMask() {
    const r = this.renderer, t = new THREE.WebGLRenderTarget(MASK.w, MASK.h, { depthBuffer: false }), { u0, u1, n0, n1 } = AREA, s = new THREE.Scene();
    // from straight above: red, how high the street stands here; green, that it's here at all
    s.overrideMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, vertexShader: `varying float vY; void main(){vY=position.y;gl_Position=vec4((position.x-(${u0}.))/${u1 - u0}.*2.-1.,(position.z-(${n0}.))/${n1 - n0}.*2.-1.,0.,1.);}`, fragmentShader: 'varying float vY; void main(){gl_FragColor=vec4(clamp(vY,0.,127.)/127.5,1.,0.,1.);}' });
    const homes = this.street.solid.map((o) => [o, o.parent, o.frustumCulled]); homes.forEach(([o]) => { o.frustumCulled = false; o.visible = true; s.add(o); });
    const was = r.getRenderTarget(), px = new Uint8Array(MASK.w * MASK.h * 4); r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(); r.render(s, this.eye); r.readRenderTargetPixels(t, 0, 0, MASK.w, MASK.h, px); r.setRenderTarget(was);
    homes.forEach(([o, p, f]) => { o.frustumCulled = f; p.add(o); }); t.dispose(); s.overrideMaterial.dispose();
    const out = mask.image.data, { w, h } = MASK, cell = (u1 - u0) / w, built = new Uint8Array(w * h);
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) { out[k * 2] = px[k * 4 + 1] > 127 ? 255 : 0; out[k * 2 + 1] = 0; built[k] = px[k * 4] / 2 > height(u0 + (i + .5) * cell) + 3.5 ? 1 : 0; }
    // the map's buildings here: only what stands under a detailed building (or in the street) goes, the rest of each stays standing
    const tall = this.mapHeights(), closing = [], stay = [], over = [], market = Math.round((48.2 - n0) / cell) * w; // South Market Street and the City Market start here, right behind the buildings of upper King: only what sticks out overhead goes (half way), not the paving this.cutBuildings = 0;
    for (const b of this.world.bldByIndex || []) {
      if (!b) continue; const [cu, cn] = toBlock((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2); if (cu < u0 - 60 || cu > u1 + 60 || cn < n0 - 60 || cn > n1 + 60) continue;
      const ring = []; for (let i = 0; i < b.pts.length; i += 2) { const [u, n] = toBlock(b.pts[i], b.pts[i + 1]); ring.push([(u - u0) / cell, (n - n0) / cell]); }
      const tower = b.top - b.bottom > 45; // stands out above the detailed buildings at its foot: all of it stays
      const { cells, keep } = remains(ring, w, h, (i, j) => { const u = u0 + (i + .5) * cell, n = n0 + (j + .5) * cell; const k = j * w + i; return (built[k] && !(tower && tall[k] > px[k * 4] / 2 + 14)) || (n > SOUTH - 1 && n < (u < 0 ? NORTH_UP : NORTH) + 1) || SITE(u, n); });
      if (!cells.length) continue; if (b.lift > 2) { over.push(cells); continue; } // a walkway over the street
      const kept = cells.filter((k) => keep.has(k)); stay.push(kept); if (kept.length === cells.length) continue; this.cutBuildings++;
      for (const i of cells) if (!keep.has(i)) for (let a = -3; a < 4; a++) for (let c = -3; c < 4; c++) { const k = i + a * w + c; if (k >= 0 && k < w * h) out[k * 2 + 1] = Math.max(out[k * 2 + 1], k >= market && k % w < 660 && Math.max(Math.abs(a), Math.abs(c)) > 1 ? 160 : 255); } // and the cornices and steps that stick out
      closing.push(...openSides(cells, keep, w, (k) => Math.min(tall[k], b.top)).map((e) => ({ e, b })));
    }
    for (const c of stay) for (const i of c) out[i * 2] = out[i * 2 + 1] = 0;
    for (const c of over) for (const i of c) for (let a = -3; a < 4; a++) for (let d = -3; d < 4; d++) { const k = (i + a * w + d) * 2; if (k >= 0 && k < w * h * 2) { if (out[k]) out[k] = 160; out[k + 1] = 0; } } // half way: the street below it, the walkway above
    for (let n = 15; n < 52; n += cell / 2) for (let u = 236.5; u < Math.min(357.5, u1); u += cell / 2) { const k = (Math.floor((n - n0) / cell) * w + Math.floor((u - u0) / cell)) * 2; if (n < 29 && out[k]) continue; if (n > 45.6) { out[k + 1] = 0; continue; } out[k] = n < 29 ? 255 : out[k]; out[k + 1] = 255; } // the warehouse fronts of Market Square; the halls behind them stay the map's
    mask.needsUpdate = true; this.closeSides(closing, cell);
  }

  /** How high the map's own buildings stand, cell by cell (metres, 0 where there are none). */
  mapHeights() {
    const r = this.renderer, t = new THREE.WebGLRenderTarget(MASK.w, MASK.h, { depthBuffer: false }), { u0, u1, n0, n1 } = AREA, s = new THREE.Scene(), px = new Uint8Array(MASK.w * MASK.h * 4);
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uTurn: { value: this.turn } }, vertexShader: `uniform mat4 uTurn; varying float vY; void main(){vec4 p=uTurn*modelMatrix*vec4(position,1.);vY=p.y;gl_Position=vec4((p.x-(${u0}.))/${u1 - u0}.*2.-1.,(p.z-(${n0}.))/${n1 - n0}.*2.-1.,0.,1.);}`, fragmentShader: 'varying float vY; void main(){gl_FragColor=vec4(clamp(vec3(vY,vY-60.,vY-120.)/60.,0.,1.),1.);}' });
    (this.world.buildingMeshes || []).filter((o) => o.visible && o.parent).forEach((o) => { const c = new THREE.Mesh(o.geometry, mat); c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.frustumCulled = false; s.add(c); });
    const was = r.getRenderTarget(); r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(); r.render(s, this.eye); r.readRenderTargetPixels(t, 0, 0, MASK.w, MASK.h, px); r.setRenderTarget(was); t.dispose(); mat.dispose();
    const out = new Float32Array(MASK.w * MASK.h); for (let k = 0; k < out.length; k++) out[k] = (px[k * 4] + px[k * 4 + 1] + px[k * 4 + 2]) * 60 / 255; return out;
  }

  /** Plain walls where a map building was cut through, so what stays isn't hollow. They stand inside it, out of sight until then. */
  closeSides(list, cell) {
    const pos = [], col = [], idx = [], c = new THREE.Color(), { u0, n0 } = AREA;
    for (const { e: [i0, j0, i1, j1, di, dj, top], b } of list) {
      const q = ([i, j]) => toBlock.back(u0 + (i + di * .6) * cell, n0 + (j + dj * .6) * cell), A = q([i0, j0]), B = q([i1, j1]), k = pos.length / 3;
      pos.push(A[0], b.bottom - 2, A[1], B[0], b.bottom - 2, B[1], B[0], top, B[1], A[0], top, A[1]); c.set(0x8a7f74); for (let m = 0; m < 4; m++) col.push(c.r, c.g, c.b); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    if (!idx.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    this.sides = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })); this.sides.visible = false; this.map.add(this.sides);
  }

  /** The street's shadows from the map's afternoon sun: it stands still, so once is enough. */
  drawShadows() {
    const r = this.renderer, w = 2048, h = 1024, t = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), dir = SUN.clone().transformDirection(this.turn); shared.uSunDir.value.copy(dir);
    const cam = new THREE.OrthographicCamera(); cam.up.set(0, 1, 0); const up = new THREE.Vector3(1, 0, 0).cross(dir).normalize(); cam.up.copy(up); cam.position.copy(dir).multiplyScalar(400); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const box = new THREE.Box3(), v = new THREE.Vector3(); for (const u of [-282, 326]) for (const n of [-62, 62]) for (const y of [2, 52]) box.expandByPoint(v.set(u, y, n).applyMatrix4(cam.matrixWorldInverse));
    Object.assign(cam, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: -box.max.z - 60, far: -box.min.z + 20 }); cam.updateProjectionMatrix();
    const all = this.street.scene.children.map((o) => [o, o.visible, o.material]), trees = new Set(this.street.trees.group), solid = new Set(this.street.solid);
    const mat = (leafy, map) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uMap: { value: map } }, vertexShader: 'varying vec2 vU; void main(){vU=uv;vec4 p=vec4(position,1.);\n#ifdef USE_INSTANCING\np=instanceMatrix*p;\n#endif\ngl_Position=projectionMatrix*viewMatrix*p;}', fragmentShader: `varying vec2 vU; uniform sampler2D uMap; void main(){${leafy ? 'if(vU.x<.7995&&texture2D(uMap,vU).a<.42)discard;' : ''}gl_FragColor=vec4(1.);}` });
    const plain = mat(false), over = this.eye.clone(); over.position.set(0, 4000, 0); over.lookAt(0, 0, 0); this.street.trees.update(over); // every tree, not just the ones in view
    for (const [o] of all) { o.visible = solid.has(o) || (trees.has(o) && o.count > 0); if (o.visible) o.material = trees.has(o) ? mat(true, o.material.uniforms.uMap.value) : plain; }
    const was = r.getRenderTarget(); r.setRenderTarget(t); r.clear(); r.render(this.street.scene, cam); r.setRenderTarget(was);
    for (const [o, visible, m] of all) { o.visible = visible; o.material = m; }
    shared.uShadow.value = t.depthTexture; shared.uShadowM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }

  fit() { const c = this.renderer.domElement; if (!this.picture.main || this.picture.w !== c.clientWidth || this.picture.h !== c.clientHeight) this.picture.resize(c.clientWidth, c.clientHeight); }

  /** The map's camera, seen from the street's axes. */
  track() {
    const e = this.eye, c = this.camera; c.updateMatrixWorld(); e.matrix.multiplyMatrices(this.turn, c.matrixWorld).decompose(e.position, e.quaternion, e.scale); e.fov = c.fov; e.aspect = c.aspect; e.view = c.view; e.near = Math.max(.12, Math.min(c.near, 1)); e.far = 5200; e.updateProjectionMatrix(); e.updateMatrixWorld();
  }

  setLight() {
    const [d, n] = this.hour; setHour(d, n); this.picture.last.uniforms.uVignette.value = grade.vignette * this.low; const u = this.picture.last.uniforms; u.uBloom.value = grade.bloom; u.uExposure.value = grade.exposure * (1 - .12 * (1 - this.low) * this.hour[0]); u.uColour.value = .72 + .38 * this.low; shared.uHaze.value *= .35 + .65 * this.low; // from above, plainer: closer to the map's own colours
  }

  /** Every frame. elevation: the sun's height in degrees; allowed: false while the map shows something else (tax bars, plain buildings). */
  update(dt, elevation, allowed, idle) {
    const d = this.distance(); if (this.state === 'away' && allowed && d < FETCH) this.load();
    const want = this.state === 'ready' && allowed && d < (this.on ? LEAVE : SHOW); if (want !== this.on) { this.on = want; this.onState(this.state); }
    this.share = clamp(this.share + (want ? 1 : -1) * Math.min(dt, .05) / BLEND, 0, 1); if (!this.share) { if (this.showing) this.hide(); return; }
    this.clock += dt; const p = this.camera.position; this.low = 1 - clamp((p.y - this.ground.heightAt(p.x, p.z) - 12) / 60, 0, 1); // looking down from above, the picture's dark corners would look odd over a map
    this.hour = sharesAt(elevation); this.showing = true; if (this.sides) this.sides.visible = true;
    // sharpness follows the phone's speed, counted only while the map runs at full rate
    if (idle || this.share < 1) this.frames = this.spent = 0; else if (++this.frames && (this.spent += dt) > 1) { this.picture.tune(this.frames / this.spent); this.frames = this.spent = 0; }
  }
  hide() { this.showing = false; if (this.sides) this.sides.visible = false; this.picture.free(); // its memory goes back until you return
    this.before?.dispose(); this.before = null; }

  /** Room for a copy of the map without the street, to melt from one to the other. Given back once that's done. */
  oldView(c) {
    if (this.before && (this.before.image.width !== c.width || this.before.image.height !== c.height)) { this.before.dispose(); this.before = null; }
    return this.before ||= Object.assign(new THREE.FramebufferTexture(c.width, c.height), { format: THREE.RGBAFormat });
  }

  /** Draws the frame, street and map together. False when the street isn't showing (the map draws as usual). */
  render(others = []) {
    if (!this.showing) return false; if (this.share === 1 && this.before) { this.before.dispose(); this.before = null; } const r = this.renderer, { street, picture, map, eye } = this; this.fit(); this.track(); this.setLight();
    if (!(Math.abs(this.hour[0] - this.mirrored[0]) + Math.abs(this.hour[1] - this.mirrored[1]) < .03)) { this.mirrored = this.hour; street.reflectSky(); }
    street.cars.others = others.map((o) => toBlock(o.x, o.z)); street.update(this.clock, eye);
    const auto = r.autoClear, back = map.background, on = cut.kingOn.value, c = r.domElement, fade = this.share * this.share * (3 - 2 * this.share), old = fade < 1 && this.oldView(c); r.setRenderTarget(null);
    if (old) { on.x = 0; if (this.sides) this.sides.visible = false; r.render(map, this.camera); r.copyFramebufferToTexture(old); if (this.sides) this.sides.visible = true; }
    r.autoClear = false; r.clear(); picture.render(street.scene, eye, this.clock); r.clear(false, true, true);
    on.x = 1; on.y = 1 / c.width; on.z = 1 / c.height; on.w = this.hour[0]; const P = this.camera.projectionMatrix.elements; Object.assign(cut.kingLens.value, { x: 1 / P[0], y: 1 / P[5], z: P[8], w: P[9] }); Object.assign(cut.kingRange.value, { x: eye.near, y: eye.far });
    const look = this.camera.getWorldDirection(this.v), west = clamp(toBlock(look.x, look.z)[0] - toBlock(0, 0)[0], -1, 1) * .5 + .5, haze = this.haze.copy(map.fog.color); hazeShown(map.fog.color, west).lerp(haze, this.hour[0]); // by day the map's own sky and haze, later the street's
    map.background = null; this.sky.visible = on.w > .01; r.render(map, this.camera); map.background = back; map.fog.color.copy(haze); this.sky.visible = true; on.x = 0;
    if (old) { this.veil.material.uniforms.uOld.value = old; this.veil.material.uniforms.uK.value = 1 - fade; r.render(this.veil, this.eye); }
    r.autoClear = auto; return true;
  }
}
export { keepOnKing };
