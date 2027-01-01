// The detailed King Street inside the map. Come close and it is fetched, built and faded in at its real
// place; leave and the map's own King Street comes back. Each frame it is drawn first, into its own picture
// with film colours and glow, and the map is drawn round it (cut.js).
import * as THREE from 'three';
import { AREA, MASK, cut, depth, keepOnKing, lift, mask } from './cut.js';
import { grade, hazeShown, setHour, sharesAt } from './hour.js';
import { height, NORTH, NORTH_UP, SOUTH, toBlock, ease } from './layout.js';
import { Picture } from './picture.js';
import { makeStreet } from './scene.js';
import { followGround, shared } from './shade.js';
import { SUN } from '../look.js';
import { gpuOnly } from '../gpu-only.js';

const FETCH = 620, SHOW = 340, LEAVE = 400; // metres from the street to the camera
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
    this.frames = 0; this.spent = 0; this.v = new THREE.Vector3();
  }

  /** Metres from the camera to the detailed stretch of street. */
  distance() {
    const p = this.camera.position, [u, n] = toBlock(p.x, p.z), a = clamp(u, -280, 320), b = clamp(n, -50, 45), [x, z] = toBlock.back(a, b);
    return Math.hypot(u - a, n - b, Math.max(0, p.y - this.ground.heightAt(x, z)));
  }

  /** How much the street is raised or lowered at (u, n) to sit on the map's ground. */
  liftAt(u, n) {
    const u1 = Math.min(u, 296), open = Math.max(1 - ease(-150, -136, u), ease(134, 150, u)); // the squares follow the ground all the way across; between the fronts it stops at the walls
    const s = SOUTH + (-62 - SOUTH) * open, north = u < 0 ? NORTH_UP : NORTH, t = north + ((u > 0 ? 30 : 62) - north) * open, n1 = clamp(n, s, t);
    let sum = 0, k = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const w = (2 - Math.abs(i)) * (2 - Math.abs(j)), a = u1 + i * 4, [x, z] = toBlock.back(a, clamp(n1 + j * 4, s, t)); sum += w * (this.ground.heightAt(x, z) - height(a)); k += w; }
    return clamp(sum / k, -5, 5);
  }

  async load() {
    this.state = 'loading'; this.onState(this.state); const began = performance.now();
    try {
      const pause = () => new Promise((r) => { setTimeout(r, 30); }); // the map keeps drawing between the steps
      this.street = await makeStreet(this.renderer, { base: this.base, pixels: this.picture.pixels, step: pause, city: false });
      this.keepRoofs(); for (const o of this.street.solid) gpuOnly(o.geometry); // phones close a page that holds too much memory
      const half = THREE.DataUtils.toHalfFloat, { u0, u1, n0, n1 } = AREA, { width: W, height: H, data } = lift.image;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = u0 + (i + .5) / W * (u1 - u0), n = n0 + (j + .5) / H * (n1 - n0), [x, z] = toBlock.back(u, n), k = (j * W + i) * 4; data[k] = half(this.ground.heightAt(x, z)); data[k + 1] = half(this.liftAt(u, n)); data[k + 3] = half(1); }
      lift.needsUpdate = true; shared.uLift.value = lift; shared.uLiftBox.value.set(u0, n0, 1 / (u1 - u0), 1 / (n1 - n0));
      await pause(); this.drawMask(); await pause(); this.drawShadows(); followGround(this.street.scene); await pause();
      this.fit(); const was = this.renderer.getRenderTarget(); this.renderer.setRenderTarget(this.picture.main); this.track(); this.setLight();
      const compiled = this.renderer.compileAsync(this.street.scene, this.eye); this.renderer.setRenderTarget(was); await compiled;
      this.state = 'ready'; this.took = Math.round(performance.now() - began);
    } catch (err) { console.warn('No detailed King Street', err); this.state = 'failed'; }
    this.onState(this.state);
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

  /** Where the street has its own ground and buildings, and which of the map's buildings it replaces. */
  drawMask() {
    const r = this.renderer, t = new THREE.WebGLRenderTarget(MASK.w, MASK.h, { depthBuffer: false }), { u0, u1, n0, n1 } = AREA, s = new THREE.Scene();
    s.overrideMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, vertexShader: `void main(){gl_Position=vec4((position.x-(${u0}.))/${u1 - u0}.*2.-1.,(position.z-(${n0}.))/${n1 - n0}.*2.-1.,0.,1.);}`, fragmentShader: 'void main(){gl_FragColor=vec4(1.);}' });
    const homes = this.street.solid.map((o) => [o, o.parent, o.frustumCulled]); homes.forEach(([o]) => { o.frustumCulled = false; o.visible = true; s.add(o); });
    const was = r.getRenderTarget(), px = new Uint8Array(MASK.w * MASK.h * 4); r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(); r.render(s, this.eye); r.readRenderTargetPixels(t, 0, 0, MASK.w, MASK.h, px); r.setRenderTarget(was);
    homes.forEach(([o, p, f]) => { o.frustumCulled = f; p.add(o); }); t.dispose(); s.overrideMaterial.dispose();
    const out = mask.image.data, { w, h } = MASK, cell = (u1 - u0) / w; for (let i = 0; i < w * h; i++) { out[i * 2] = px[i * 4] > 127 ? 255 : 0; out[i * 2 + 1] = 0; }
    // the map's buildings here: mostly under the detailed ones, they go; mostly clear of them, they stay whole
    const replaced = [], kept = [];
    for (const b of this.world.bldByIndex || []) {
      if (!b) continue; const [cu, cn] = toBlock((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2); if (cu < u0 - 60 || cu > u1 + 60 || cn < n0 - 60 || cn > n1 + 60) continue;
      const ring = []; for (let i = 0; i < b.pts.length; i += 2) { const [u, n] = toBlock(b.pts[i], b.pts[i + 1]); ring.push([(u - u0) / cell, (n - n0) / cell]); }
      const cells = []; const lo = Math.max(0, Math.floor(Math.min(...ring.map((q) => q[1])))), hi = Math.min(h - 1, Math.ceil(Math.max(...ring.map((q) => q[1]))));
      for (let j = lo; j <= hi; j++) { const xs = []; for (let a = 0, c = ring.length - 1; a < ring.length; c = a++) { const [x1, y1] = ring[a], [x2, y2] = ring[c], y = j + .5; if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1)); } xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.round(xs[k])); i < Math.min(w, Math.round(xs[k + 1])); i++) cells.push(j * w + i); }
      if (!cells.length) continue; const share = cells.reduce((q, i) => q + (px[i * 4] > 127 ? 1 : 0), 0) / cells.length; (share > .4 ? replaced : kept).push(cells);
    }
    for (const c of replaced) for (const i of c) for (let a = -3; a < 4; a++) for (let b = -3; b < 4; b++) { const k = i + a * w + b; if (k >= 0 && k < w * h) out[k * 2 + 1] = 255; } // and the cornices and steps that stick out
    for (const c of kept) for (const i of c) out[i * 2] = out[i * 2 + 1] = 0;
    for (let n = 15; n < 52; n += cell / 2) for (let u = 236.5; u < Math.min(357.5, u1); u += cell / 2) { const k = (Math.floor((n - n0) / cell) * w + Math.floor((u - u0) / cell)) * 2; if (n < 29 && out[k]) continue; if (n > 45.6) { out[k + 1] = 0; continue; } out[k] = n < 29 ? 255 : out[k]; out[k + 1] = 255; } // the warehouse fronts of Market Square; the halls behind them stay the map's
    mask.needsUpdate = true; this.replaced = replaced.length;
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
    const [d, n] = this.hour; setHour(d, n); this.picture.last.uniforms.uVignette.value = grade.vignette * this.low; const u = this.picture.last.uniforms; u.uBloom.value = grade.bloom; u.uExposure.value = grade.exposure; u.uColour.value = .72 + .38 * this.low; shared.uHaze.value *= .35 + .65 * this.low; // from above, plainer: closer to the map's own colours
  }

  /** Every frame. elevation: the sun's height in degrees; allowed: false while the map shows something else (tax bars, plain buildings). */
  update(dt, elevation, allowed, idle) {
    const d = this.distance(); if (this.state === 'away' && allowed && d < FETCH) this.load();
    const want = this.state === 'ready' && allowed && d < (this.on ? LEAVE : SHOW); if (want !== this.on) { this.on = want; this.onState(this.state); }
    this.share = clamp(this.share + (want ? dt : -dt) / .5, 0, 1); if (!this.share) { if (this.showing) this.hide(); return; }
    this.clock += dt; const p = this.camera.position; this.low = 1 - clamp((p.y - this.ground.heightAt(p.x, p.z) - 12) / 60, 0, 1); // looking down from above, the picture's dark corners would look odd over a map
    this.hour = sharesAt(elevation); this.showing = true;
    // sharpness follows the phone's speed, counted only while the map runs at full rate
    if (idle) this.frames = this.spent = 0; else if (++this.frames && (this.spent += dt) > 1) { this.picture.tune(this.frames / this.spent); this.frames = this.spent = 0; }
  }
  hide() { this.showing = false; this.picture.free(); // its memory goes back until you return
    cut.kingOn.value.x = 0; this.sky.visible = true; this.restore?.(); }

  /** Draws the frame, street and map together. False when the street isn't showing (the map draws as usual). */
  render(others = []) {
    if (!this.showing) return false; const r = this.renderer, { street, picture, map, eye } = this; this.fit(); this.track(); this.setLight();
    if (!(Math.abs(this.hour[0] - this.mirrored[0]) + Math.abs(this.hour[1] - this.mirrored[1]) < .03)) { this.mirrored = this.hour; street.reflectSky(); }
    street.cars.others = others.map((o) => toBlock(o.x, o.z)); street.update(this.clock, eye);
    const auto = r.autoClear, back = map.background, on = cut.kingOn.value, c = r.domElement; r.autoClear = false; r.setRenderTarget(null); r.clear(); picture.render(street.scene, eye, this.clock); r.clear(false, true, true);
    on.x = this.share; on.y = 1 / c.width; on.z = 1 / c.height; const P = this.camera.projectionMatrix.elements; Object.assign(cut.kingLens.value, { x: 1 / P[0], y: 1 / P[5], z: P[8], w: P[9] }); Object.assign(cut.kingRange.value, { x: eye.near, y: eye.far });
    const look = this.camera.getWorldDirection(this.v), west = clamp(toBlock(look.x, look.z)[0] - toBlock(0, 0)[0], -1, 1) * .5 + .5; if (this.share > .5) hazeShown(map.fog.color, west);
    map.background = null; this.sky.visible = this.share < .5; r.render(map, this.camera); map.background = back; r.autoClear = auto; return true;
  }
}
export { keepOnKing };
