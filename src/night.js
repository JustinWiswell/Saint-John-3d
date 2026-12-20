import { curbDistance } from './sidewalks.js';
import { VehicleLights, YardMasts, HarbourReflections } from './night-extras.js';
import { plazaLampHeads } from './waterfront.js';
import { Carriageways } from './carriageways.js';
// Night: the sun sets on the app's clock (real time, or wherever the telegraph lever has taken it).
//
// Think of it like a theatre's lighting desk rather than new scenery: nothing in the city is
// rebuilt. One dimmer (the renderer's exposure, read by every material through a tiny custom tone
// curve) takes the whole stage down and slightly blue; the sky and water get a night palette in
// their existing shaders; and a few "practical" lights are switched on:
//
// - windows: the building kit's glass already knows where every pane is (its glass-coverage
//   texture), so a lit window is a few lines in the same shader: no geometry, no textures, no
//   real lights. Which windows are lit is a fixed hash per window, so the same ones stay on as you
//   pan, and more go dark as the evening gets late. The plain far-away boxes get a soft average of
//   the same thing (individual windows would shimmer at that size).
// - street lights, the Harbour Bridge, ships' navigation lights and the cranes' floodlights: soft
//   glow sprites (THREE.Points), one draw call per kind, made the first time it gets dark.
//
// All of it is simulated (when people switch lights on), never data: the Layers note says so.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lightState } from './fundy.js';
import { shadowMaterial } from './shadows.js';
import { night, lightsOn, litHome, litWork, glowGain, sunElevation, darkness, localHour, smooth, curve, HOME, WORK } from './night-state.js';

export { night, lightsOn, litHome, litWork, glowGain, sunElevation };


const DIM = 0.12; // the dimmer at full night
const SAT = 0.55; // ... and how much colour it takes out
const TINT = new THREE.Vector3(0.72, 0.86, 1.22); // ... and its moonlit blue

/**
 * The tone curve every material ends with: the exposure dims, and the dimmer it is the bluer
 * (moonlight). At exposure 1 it is exactly the colour it was before.
 */
export function installNightToneMapping(renderer) {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const k = `clamp((1.0 - toneMappingExposure) / ${(1 - DIM).toFixed(3)}, 0.0, 1.0)`;
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
    `vec3 CustomToneMapping( vec3 color ) {
      float k = ${k};
      // at night colours fade towards grey (eyes see little colour in the dark), then the dimmer
      // (only the dim parts: lights, which arrive several times brighter, keep their colour)
      float l = dot(color, vec3(0.3, 0.59, 0.11));
      color = mix(color, vec3(l), ${SAT} * k * (1.0 - smoothstep(0.9, 2.2, l)));
      return color * toneMappingExposure * mix(vec3(1.0), vec3(${TINT.x}, ${TINT.y}, ${TINT.z}), k);
    }`);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1;
}

// ---------- glow sprites ----------

/** Soft round glows: a bright core and a wide faint halo, added onto the scene (never dimmed). */
function glowMaterial({ near = 0, far = 6000, maxPx = 90 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { on: { value: 0 }, scale: { value: 500 }, near: { value: near }, far: { value: far }, maxPx: { value: maxPx } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 color; attribute float size;
      uniform float scale, near, far, maxPx, on;
      varying vec3 vColor; varying float vK;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(1.0, -mv.z);
        float px = size * scale / d;
        // tiny far ones fade instead of shrinking under a pixel (no sparkle as the view moves)
        float a = on * clamp(px / 2.0, 0.0, 1.0) * (1.0 - smoothstep(far * 0.6, far, d)) * smoothstep(near * 0.5, near, d);
        gl_PointSize = clamp(px, 2.0, maxPx);
        vK = mix(2.0, 14.0, smoothstep(2.0, 14.0, px)); // small ones: a flat dot, not a faint centre
        vColor = color * a;
        if (a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen: costs nothing to fill
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor; varying float vK;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float r = dot(c, c);
        if (r > 1.0) discard;
        float g = exp(-r * vK) + 0.07 * (1.0 - r) * (1.0 - r);
        gl_FragColor = vec4(vColor * g, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
}

/** A Points cloud of glows; add(x, y, z, rgb, size) then finish(), or setDynamic(n) and write. */
class Glows {
  constructor(scene, opts, n = 0) {
    this.mat = glowMaterial(opts);
    this.geo = new THREE.BufferGeometry();
    this.pos = []; this.col = []; this.size = [];
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 50;
    this.points.visible = false;
    scene.add(this.points);
    if (n) this.dynamic(n);
  }
  add(x, y, z, [r, g, b], size) { this.pos.push(x, y, z); this.col.push(r, g, b); this.size.push(size); }
  finish() {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    this.geo.setAttribute('size', new THREE.Float32BufferAttribute(this.size, 1));
    this.count = this.size.length;
    this.pos = this.col = this.size = null;
  }
  dynamic(n) {
    this.max = n;
    this.P = new Float32Array(n * 3); this.C = new Float32Array(n * 3); this.S = new Float32Array(n);
    for (const [k, a, w] of [['position', this.P, 3], ['color', this.C, 3], ['size', this.S, 1]]) {
      const attr = new THREE.BufferAttribute(a, w); attr.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(k, attr);
    }
    this.n = 0;
  }
  put(x, y, z, c, size) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.P[i * 3] = x; this.P[i * 3 + 1] = y; this.P[i * 3 + 2] = z;
    this.C[i * 3] = c[0]; this.C[i * 3 + 1] = c[1]; this.C[i * 3 + 2] = c[2];
    this.S[i] = size;
  }
  flush() {
    this.geo.setDrawRange(0, this.n);
    for (const k of ['position', 'color', 'size']) this.geo.attributes[k].needsUpdate = true;
  }
}

// colours (linear, already "bright": these are added on top of the dimmed scene)
const LAMP = [1.0, 0.78, 0.52]; // street light head (LED, a little warm)
const BRIDGE = [0.95, 0.88, 0.75];
const RED = [1.0, 0.08, 0.05]; const GREEN = [0.1, 1.0, 0.35]; const WHITE = [1.0, 0.95, 0.85];
const DECK = [0.9, 0.78, 0.55];
const FLOOD = [1.0, 0.93, 0.8];
const MAST_FLOOD_R = [1.0, 0.9, 0.72];

// roads that get street lights, and how far apart the lights stand (m)
const NUDGE = [0, 3, -3, 6, -6, 9, -9]; // m along the road to find a spot clear of other roads
const LIT = { primary: 34, secondary: 34, tertiary: 38, trunk: 36, primary_link: 34, secondary_link: 34, tertiary_link: 38, trunk_link: 36, residential: 42, unclassified: 46, living_street: 30, pedestrian: 26 };

/**
 * Light on the ground: a soft pool painted onto the ground under each light (flat shapes lying
 * on the ground, added onto the dimmed scene: brightest under the lamp, fading out by the edge).
 * Buildings in front hide them like anything else. No real lights and no per-pixel light loops.
 */
const STREET_ON_GROUND = [0.3, 0.21, 0.11];
const FLOOD_ON_GROUND = [0.34, 0.32, 0.27];
function poolMaterial(rgb, strength = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { on: { value: 0 }, colour: { value: new THREE.Vector3(...rgb).multiplyScalar(strength) }, far: { value: 2600 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 disc; // -1..1 across the pool (instanced plates use their own uv)
      uniform float far;
      varying vec2 vDisc; varying float vFade;
      void main() {
        #ifdef USE_INSTANCING
          vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vDisc = uv * 2.0 - 1.0;
        #else
          vec4 world = modelMatrix * vec4(position, 1.0);
          vDisc = disc;
        #endif
        vec4 mv = viewMatrix * world;
        vFade = 1.0 - smoothstep(far * 0.6, far, -mv.z);
        mv.xyz *= 0.996; // pulled a little towards the eye: stays on top of the road and ground
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform float on; uniform vec3 colour;
      varying vec2 vDisc; varying float vFade;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vDisc);
        if (r > 1.0) discard;
        float k = 1.0 - r * r; // bright under the lamp, soft to the edge
        gl_FragColor = vec4(colour * k * k * on * vFade, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
}

/** The street and bridge lights' pools, one mesh per 500 m block (each pool follows the ground). */
class LightPools {
  constructor(scene, flat, ground) {
    this.cells = [];
    this.mat = poolMaterial(STREET_ON_GROUND);
    const byCell = new Map();
    for (let i = 0; i < flat.length; i += 4) {
      const k = `${Math.floor(flat[i] / POLE_CELL)},${Math.floor(flat[i + 1] / POLE_CELL)}`;
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(i);
    }
    // a square with a middle point, each corner set on the ground (on a bridge: on the deck)
    const CORNERS = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [k, list] of byCell) {
      const pos = new Float32Array(list.length * 15); const disc = new Float32Array(list.length * 10);
      const idx = new Uint32Array(list.length * 12);
      list.forEach((i, n) => {
        const [x, z, r, deck] = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]];
        CORNERS.forEach(([u, v], c) => {
          const px = x + u * r; const pz = z + v * r;
          pos.set([px, (Number.isNaN(deck) ? ground.heightAt(px, pz) : deck) + 0.35, pz], (n * 5 + c) * 3);
          disc.set([u, v], (n * 5 + c) * 2);
        });
        const b = n * 5;
        idx.set([b, b + 2, b + 1, b, b + 3, b + 2, b, b + 4, b + 3, b, b + 1, b + 4], n * 12);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('disc', new THREE.BufferAttribute(disc, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.renderOrder = 49;
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      const [ci, cj] = k.split(',').map(Number);
      this.cells.push({ mesh, cx: (ci + 0.5) * POLE_CELL, cz: (cj + 0.5) * POLE_CELL });
      scene.add(mesh);
    }
  }
  update(eye, on) {
    this.mat.uniforms.on.value = on;
    for (const c of this.cells) {
      const dx = Math.max(0, Math.abs(eye.x - c.cx) - POLE_CELL / 2);
      const dz = Math.max(0, Math.abs(eye.z - c.cz) - POLE_CELL / 2);
      c.mesh.visible = on > 0.001 && Math.hypot(dx, dz, eye.y * 0.5) < 2600;
    }
  }
}

/**
 * The street lights' poles: a thin mast with an arm over the road and the lamp housing, one
 * instanced mesh per 500 m block, drawn only near the camera (like the trees: too thin to see
 * further out). By day and by night.
 */
const POLE_CELL = 500; const POLE_SHOW = 1100;
function poleGeometry() {
  const parts = [
    [0.18, 8, 0.18, 0, 4, 0], // mast
    [1.2, 0.14, 0.12, -0.6, 7.92, 0], // arm over the road (local -x)
    [0.6, 0.2, 0.32, -1.25, 7.85, 0], // lamp housing
  ].map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  return mergeGeometries(parts);
}
class LampPoles {
  constructor(scene, flat) {
    this.cells = [];
    const geo = poleGeometry();
    const mat = new THREE.MeshLambertMaterial({ color: 0x5d636a, flatShading: true });
    const byCell = new Map();
    for (let i = 0; i < flat.length; i += 6) {
      const k = `${Math.floor(flat[i] / POLE_CELL)},${Math.floor(flat[i + 2] / POLE_CELL)}`;
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(i);
    }
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3(); const sc = new THREE.Vector3();
    for (const [k, list] of byCell) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((i, n) => {
        const [x, y, z, ox, oz, h] = flat.slice(i, i + 6);
        q.setFromAxisAngle(up, Math.atan2(-oz, ox)); // local +x points away from the road
        mesh.setMatrixAt(n, m.compose(p.set(x, y, z), q, sc.set(1, h, 1)));
      });
      mesh.computeBoundingSphere();
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      const [ci, cj] = k.split(',').map(Number);
      this.cells.push({ mesh, cx: (ci + 0.5) * POLE_CELL, cz: (cj + 0.5) * POLE_CELL });
      scene.add(mesh);
    }
  }
  update(eye, hidden) {
    for (const c of this.cells) {
      const dx = Math.max(0, Math.abs(eye.x - c.cx) - POLE_CELL / 2);
      const dz = Math.max(0, Math.abs(eye.z - c.cz) - POLE_CELL / 2);
      c.mesh.visible = !hidden && Math.hypot(dx, dz, eye.y * 0.8) < POLE_SHOW;
    }
  }
}

export class NightLayer {
  constructor({ scene, renderer, sun, sky, world, traffic, ground, camera }) {
    Object.assign(this, { scene, renderer, sun, sky, world, traffic, ground, camera });
    this.ambient = scene.children.find((o) => o.isHemisphereLight);
    this.enabled = true;
    this.lastKey = '';
    this.c = new THREE.Color();
    this.ships = null;
    this.cranes = null;
    this.streets = null;
    this.vehicles = null; // headlights and tail lights (night-extras.js)
    this.yard = null; // the container yard's high masts
    this.reflections = null; // lights on the harbour
    this.clock = new THREE.Clock();
  }

  /** Everything for the time ms. Cheap when nothing changed (the usual case). */
  update(ms, focus, followed = null) {
    const elev = sunElevation(ms);
    const n = this.enabled ? darkness(elev) : 0;
    const lights = this.enabled ? smooth(-1, -6, elev) : 0; // on at sunset, all on by civil dusk
    const hour = localHour(ms);
    const key = `${n.toFixed(3)}|${lights.toFixed(3)}|${Math.round(hour * 12)}|${lightState.version}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.apply(n, lights, hour, elev);
    }
    const ready = this.world.blds && !this.world.buildingsLoading;
    if (ready && !this.streets) this.buildStreets(); // (once: the poles stand by day too)
    this.poles?.update(this.camera.position, !!this.world.buildingsHidden);
    if (lights > 0 && ready) {
      this.updateShips(focus);
      this.updateCranes();
    }
    if (ready && !this.yard && this.traffic?.terminal?.yardAreas) {
      try { this.yard = new YardMasts(this.scene, Glows, poolMaterial, this.traffic.terminal, this.ground, this.world); } catch (err) { console.warn('No yard masts', err); this.yard = false; }
      if (this.yard && this.reflections) this.reflections.addStatic(this.yard.heads.map(([x, y, z]) => [x, y, z, ...MAST_FLOOD_R, 2.6]), this.ground, this.traffic.seaY || 0);
    }
    if (this.yard) this.yard.update(lights);
    if (ready && this.streets) {
      this.vehicles ||= new VehicleLights(this.scene, Glows, poolMaterial);
      this.vehicles.update(this.traffic, this.camera.position, lights);
    }
    if (this.reflections) {
      const ok = lights > 0.001 && !this.world.buildingsHidden;
      this.reflections.update(this.camera.position, this.traffic?.seaY || 0, ok ? lights : 0, this.clock.getElapsedTime(), this.ground, [this.ships, this.cranes], Math.max(litHome.value, litWork.value) / Math.max(0.05, lights));
    }
    for (const g of [this.streets, this.ships, this.cranes]) if (g) { g.mat.uniforms.on.value = lights; g.points.visible = lights > 0.001; }
    this.pools?.update(this.camera.position, lights);
    if (this.craneFloods) { this.craneFloods.material.uniforms.on.value = lights; this.craneFloods.visible = lights > 0.001; }
    this.setScale();
  }

  setScale() {
    const h = this.renderer.domElement.height;
    const s = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const g of [this.streets, this.ships, this.cranes, this.vehicles?.glows, this.yard?.glows]) if (g) g.mat.uniforms.scale.value = s;
  }

  apply(n, lights, hour, elev) {
    const day = lightState.day;
    if (!day) return;
    night.value = n;
    lightsOn.value = lights;
    litHome.value = curve(HOME, hour) * lights;
    litWork.value = curve(WORK, hour) * lights;
    // dusk: the low sun goes orange before it goes; then only the sky's light is left
    const dusk = smooth(10, 0, elev) * (1 - smooth(0, -4, elev));
    const c = this.c;
    this.sun.color.copy(day.sun).lerp(c.set(0xff8a4a), dusk * 0.6);
    const sunUp = 1 - smooth(1, -3, elev);
    this.sun.intensity = day.direct * sunUp * (1 - dusk * 0.35);
    // the shadows painted on the ground go with the sun (and cost nothing once it's down)
    const sh = shadowMaterial();
    sh.opacity = 0.36 * sunUp;
    sh.visible = sunUp > 0.01;
    this.ambient.color.copy(day.sky).lerp(c.set(0x8fa6d6), n);
    this.ambient.intensity = day.fill + (2.8 - day.fill) * n;
    const exposure = 1 - (1 - DIM) * n;
    this.renderer.toneMappingExposure = exposure;
    const k = Math.min(1, Math.max(0, (1 - exposure) / (1 - DIM)));
    glowGain.value.set(1 / (exposure * (1 + (TINT.x - 1) * k)), 1 / (exposure * (1 + (TINT.y - 1) * k)), 1 / (exposure * (1 + (TINT.z - 1) * k)));
    // the sky: deep blue overhead, an orange band low in the west at dusk, then stars
    const u = this.sky.material.uniforms;
    u.zenith.value.copy(day.zenith).lerp(c.set(0x060d1e), n);
    u.haze.value.copy(day.horizon).lerp(c.set(0x152238), n);
    u.haze.value.lerp(c.set(0xd9844e), dusk * 0.55 * (1 - n));
    // (the fog is drawn after the dimmer, so it takes the night colour as it is)
    this.scene.fog.color.copy(day.horizon).lerp(c.set(0x0f1828), n).lerp(c.set(0xc98a62), dusk * 0.3 * (1 - n));
    this.scene.background.copy(this.scene.fog.color);
  }

  /** Street lights along lit roads near buildings, plus the Harbour Bridge: made once. */
  buildStreets() {
    const t0 = performance.now();
    const g = new Glows(this.scene, { far: 7000, maxPx: 70 });
    const world = this.world; const ground = this.ground;
    const grid = world.bldGrid; const gs = world.gridSize;
    const nearBuilding = (x, z) => {
      const cx = Math.floor(x / gs); const cz = Math.floor(z / gs);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (grid.get(`${cx + i},${cz + j}`)?.length) return true;
      return false;
    };
    const roads = world.roadsData || [];
    const cw = new Carriageways(world.roadGrid, world.gridSize); // streets as World indexed them; decks:
    for (const br of world.bridgeRoads || []) cw.add(br.pts, (i) => br.wide?.[i] || [br.hw, br.hw], br.ys, br);
    let lamps = 0;
    const poles = []; // x, y, z, out x, out z, height scale (per lamp)
    const pools = []; // x, z, radius, deck height (NaN: on the ground)
    const groundAt = (a, b) => ground.heightAt(a, b);
    // Divided roads (two one-way carriageways side by side): a light on the inner edge of one
    // would stand in the middle facing in. The middle gets one pole on the median's centre line
    // instead, with an arm out over each carriageway (one per median spot: the twin finds it too).
    const medians = new Map();
    const MEDIAN_SPACING = 14;
    const median = (px, pz, ox, oz, y, own, edge, deckY) => {
      let k = 0;
      for (let t = 1; t <= 30; t += 1) if (cw.hit(px + ox * t, pz + oz * t, { skip: own, y, tol: 4, margin: 0, groundAt })) { k = t; break; }
      if (!k) return false; // nothing across: an ordinary edge light
      const gap = k + edge; // between the two carriageway edges
      if (gap < 2.5) return true; // decks joined: no room, the outer lights do
      // only a twin: a one-way road running alongside (not a side street, not the next block)
      const twin = world.nearestRoad(px + ox * (k + 2), pz + oz * (k + 2), 6);
      if (!twin || !((twin.road.f || 0) & 1) || Math.abs(twin.dirX * oz - twin.dirZ * ox) < 0.9 || gap > 20) return false;
      const mx = px + (ox * (k - edge)) / 2; const mz = pz + (oz * (k - edge)) / 2;
      if (cw.hit(mx, mz, { y, tol: 4, margin: 0.3, groundAt })) return true;
      const ci = Math.floor(mx / MEDIAN_SPACING); const cj = Math.floor(mz / MEDIAN_SPACING);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        for (const [qx, qz] of medians.get(`${ci + a},${cj + b}`) || []) if (Math.hypot(qx - mx, qz - mz) < MEDIAN_SPACING) return true;
      }
      const key = `${ci},${cj}`;
      if (!medians.has(key)) medians.set(key, []);
      medians.get(key).push([mx, mz]);
      const base = ground.heightAt(mx, mz);
      const top = deckY == null ? base + 7.75 : y + 5.8; // lamp heads as high as the edge lights
      const h = Math.max(0.5, (top - base + 0.05) / 7.8);
      for (const sd of [1, -1]) {
        // pole "out" direction away from the carriageway its arm reaches over
        poles.push(mx, base, mz, ox * sd, oz * sd, h);
        g.add(mx - ox * sd * 1.25, top, mz - oz * sd * 1.25, LAMP, deckY == null ? 1.5 : 1.4);
        pools.push(mx - ox * sd * (gap / 2 + 3), mz - oz * sd * (gap / 2 + 3), 12, deckY == null ? NaN : deckY);
      }
      lamps++;
      return true;
    };
    for (const r of roads) {
      if ((r.f || 0) & 2) continue; // bridges: below
      const gap = LIT[r.k];
      if (!gap) continue;
      const p = r.p; const pts = [];
      for (let i = 0; i < p.length; i += 2) pts.push([p[i] / 10, -p[i + 1] / 10]);
      let carry = gap * 0.5; let side = (pts.length & 1) ? 1 : -1;
      const profile = world.curbProfiles?.get(r);
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const nx = -(bz - az) / len; const nz = (bx - ax) / len;
        for (let s0 = carry; s0 < len; s0 += gap) {
          const sd = side;
          if (r.k === 'primary' || r.k === 'secondary' || r.k === 'trunk') side = -side; // both sides on main roads
          // a light is never on a carriageway (this road's crossing streets, driveways, the
          // other half of a divided road, ramps, under bridges): nudged along the road, else left out
          for (const nudge of NUDGE) {
            const s = s0 + nudge;
            if (s < 0 || s > len) continue;
            const cx = ax + (bx - ax) * (s / len), cz = az + (bz - az) * (s / len);
            const curb = profile ? curbDistance(profile, cx, cz, sd) : null;
            // The lamp head is 1.1 m inboard of the pole. Keep its foot on the curb.
            const off = curb == null ? r.w / 2 + 0.6 : curb - 0.72;
            const x = cx + nx * off * sd;
            const z = cz + nz * off * sd;
            if (!nearBuilding(x, z)) break;
            const ox = nx * sd; const oz = nz * sd; // away from the road
            const px = x + ox * 1.1, pz = z + oz * 1.1;
            if (cw.hit(px, pz, { skip: r, margin: 0.6, deckMargin: 1.5 }) || cw.hit(px, pz, { margin: 0 })) continue; // (its own road too, at bends)
            if (curb != null && world.hitsBuilding(px, pz, 0.35)) continue;
            const y = ground.heightAt(px, pz);
            if ((r.f || 0) & 1 && median(px, pz, ox, oz, y, r, 1.7, null)) break;
            g.add(x, y + 7.75, z, LAMP, 1.5);
            pools.push(x - ox * off * 0.35, z - oz * off * 0.35, 12, NaN);
            poles.push(px, y, pz, ox, oz, 1);
            lamps++;
            break;
          }
        }
        carry = ((carry - len) % gap + gap) % gap;
      }
    }
    // bridges: lights along both edges of the deck, closer together; the long Throughway bridge
    // over the harbour (the Harbour Bridge) gets a bright row
    for (const br of world.bridgeRoads || []) {
      const pts = br.pts; const ys = br.ys;
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const harbour = total > 500;
      const gap = harbour ? 22 : 34;
      let carry = gap / 2;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const nx = -(bz - az) / len; const nz = (bx - ax) / len;
        for (let s = carry; s < len; s += gap) {
          const f = s / len;
          const x = ax + (bx - ax) * f; const z = az + (bz - az) * f;
          const y = ys ? ys[i - 1] + (ys[i] - ys[i - 1]) * f : ground.heightAt(x, z);
          const [wl, wr] = br.wide?.[i] || [br.hw, br.hw];
          for (const [sd, w] of [[1, wl], [-1, wr]]) {
            const hx = x + nx * (w - 1.0) * sd; const hz = z + nz * (w - 1.0) * sd;
            const px = hx + nx * sd * 1.25; const pz = hz + nz * sd * 1.25; // on the deck edge
            // not where this edge meets another deck or road at its level (the twin carriageway,
            // a ramp joining, the street at a bridge's end)
            if (median(px, pz, nx * sd, nz * sd, y, br, 0.25, y)) continue;
            if (cw.hit(px, pz, { skip: br, y, tol: 4, margin: 0.6, groundAt }) || cw.hit(px, pz, { y, tol: 4, margin: 0, groundAt })) continue;
            g.add(hx, y + 5.8, hz, harbour ? BRIDGE : LAMP, harbour ? 1.6 : 1.4);
            poles.push(px, y, pz, nx * sd, nz * sd, 0.75);
          }
          pools.push(x, z, harbour ? 13 : 12, y);
          lamps++;
        }
        carry = ((carry - len) % gap + gap) % gap;
      }
    }
    // Market Square's own lamp posts by Market Slip (waterfront.js): lit like the street lights
    try {
      for (const [x, y, z] of plazaLampHeads(ground)) {
        g.add(x, y - 0.1, z, LAMP, 1.0);
        pools.push(x, z, 9, NaN);
        lamps++;
      }
    } catch (err) { console.warn('No plaza lamps', err); }
    // the lamps near open water also shine in the harbour (night-extras.js)
    const fixed = [];
    for (let i = 0; i < g.size.length; i++) fixed.push([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], g.col[i * 3], g.col[i * 3 + 1], g.col[i * 3 + 2], g.size[i]]);
    g.finish();
    try {
      this.reflections = new HarbourReflections(this.scene);
      this.reflections.addStatic(fixed, ground, this.traffic?.seaY || 0);
      this.reflections.addWindows(world.blds, ground, this.traffic?.seaY || 0);
    } catch (err) { console.warn('No harbour reflections', err); this.reflections = null; }
    this.medianCount = [...medians.values()].reduce((n, l) => n + l.length, 0);
    this.streets = g;
    this.poles = new LampPoles(this.scene, poles);
    this.pools = new LightPools(this.scene, pools, ground);
    this.buildMs = Math.round(performance.now() - t0);
    this.lampCount = lamps;
  }

  /**
   * Ships: under way, the real navigation lights (white masthead forward, red to port, green to
   * starboard, white at the stern); alongside, deck and accommodation lights instead.
   */
  updateShips(focus) {
    const tr = this.traffic;
    if (!tr?.loaded) return;
    if (!this.ships) { this.ships = new Glows(this.scene, { far: 9000, maxPx: 48 }, 600); this.prevHull = new Map(); }
    const g = this.ships; g.n = 0;
    const sea = tr.seaY || 0;
    const ships = [...(tr.vehicles || []).filter((v) => v.isShip), ...(tr.aisShips?.values() || [])];
    for (const v of ships) {
      const h = v.hull;
      if (!v.mesh?.visible || !h) continue;
      const prev = this.prevHull.get(v);
      const moving = v.state?.sog != null ? v.state.sog > 0.8 : prev ? Math.hypot(h.x - prev.x, h.z - prev.z) > 0.02 : false;
      this.prevHull.set(v, { x: h.x, z: h.z });
      const L = h.length || v.length || 100; const B = v.beam || L / 7;
      const fx = Math.cos(h.ang); const fz = -Math.sin(h.ang); // forward
      const sx = Math.sin(h.ang); const sz = Math.cos(h.ang); // starboard
      const at = (a, s, y, c, size) => g.put(h.x + fx * a + sx * s, sea + y, h.z + fz * a + sz * s, c, size);
      const H = Math.min(42, 5 + L * 0.14); // mast height
      const big = L > 50;
      if (moving) {
        at(L * 0.3, 0, H, WHITE, 1.6);
        if (big) at(-L * 0.25, 0, H * 1.1, WHITE, 1.6);
        at(-L * 0.28, -B / 2, H * 0.55, RED, 1.4);
        at(-L * 0.28, B / 2, H * 0.55, GREEN, 1.4);
        at(-L * 0.5, 0, Math.max(3, H * 0.25), WHITE, 1.2);
      } else {
        // moored: a string of deck lights and the lit bridge
        const n = Math.max(2, Math.min(6, Math.round(L / 40)));
        for (let i = 0; i < n; i++) at(-L * 0.45 + (L * 0.9 * (i + 0.5)) / n, (i & 1 ? 1 : -1) * B * 0.3, Math.max(4, H * 0.4), DECK, 1.6);
        at(-L * 0.32, 0, H * 0.8, DECK, 2.2);
        if (big) at(L * 0.48, 0, H * 0.5, WHITE, 1.2);
      }
    }
    g.flush();
  }

  /** Floodlights under each crane's boom and back-reach, and the pools they throw on the quay. */
  updateCranes() {
    const term = this.traffic?.terminal;
    if (!term?.cranes?.length || !term.quay) return;
    if (!this.cranes) {
      this.cranes = new Glows(this.scene, { far: 9000, maxPx: 60 }, term.cranes.length * 3);
      // the light they throw on the quay: two pools per crane, moving with it
      this.craneFloods = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMaterial(FLOOD_ON_GROUND, 0.75), term.cranes.length * 2);
      this.craneFloods.frustumCulled = false;
      this.craneFloods.renderOrder = 49;
      this.scene.add(this.craneFloods);
    }
    const g = this.cranes; g.n = 0;
    const M = new THREE.Matrix4(); const v = new THREE.Vector3(); const S = new THREE.Matrix4();
    const gauge = term.gauge || 30;
    term.cranes.forEach((c, j) => {
      const out = (term.fleet?.[c.fleet]?.outreach || 40) - 4;
      for (const w of [out * 0.6, out * 0.2, -gauge / 2 - 2]) {
        term.local(c.x, c.top - 0.5, w, 1, 1, 1, M);
        v.setFromMatrixPosition(M);
        g.put(v.x, v.y, v.z, FLOOD, 1.8);
      }
      // between the legs (the truck lanes) and on the back-reach side
      [[-gauge / 2 - 2, 26], [-gauge - 14, 18]].forEach(([w, r], k) => {
        term.local(c.x, 0.4, w, r, 1, r, M);
        this.craneFloods.setMatrixAt(j * 2 + k, M);
      });
    });
    this.craneFloods.instanceMatrix.needsUpdate = true;
    g.flush();
  }
}
