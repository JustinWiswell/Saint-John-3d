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
        float g = exp(-r * vK) + 0.22 * (1.0 - r) * (1.0 - r);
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
const POOL = [0.36, 0.27, 0.17]; // the light it puts on the road
const BRIDGE = [0.95, 0.88, 0.75];
const RED = [1.0, 0.08, 0.05]; const GREEN = [0.1, 1.0, 0.35]; const WHITE = [1.0, 0.95, 0.85];
const DECK = [0.9, 0.78, 0.55];
const FLOOD = [1.0, 0.93, 0.8]; const FLOOD_POOL = [0.42, 0.38, 0.3];

// roads that get street lights, and how far apart the lights stand (m)
const LIT = { primary: 34, secondary: 34, tertiary: 38, trunk: 36, primary_link: 34, secondary_link: 34, tertiary_link: 38, trunk_link: 36, residential: 42, unclassified: 46, living_street: 30, pedestrian: 26 };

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
    if (lights > 0 && this.world.blds && !this.world.buildingsLoading) {
      if (!this.streets) this.buildStreets();
      this.updateShips(focus);
      this.updateCranes();
    }
    for (const g of [this.streets, this.ships, this.cranes]) if (g) { g.mat.uniforms.on.value = lights; g.points.visible = lights > 0.001; }
    this.setScale();
  }

  setScale() {
    const h = this.renderer.domElement.height;
    const s = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const g of [this.streets, this.ships, this.cranes]) if (g) g.mat.uniforms.scale.value = s;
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
    let lamps = 0;
    for (const r of roads) {
      if ((r.f || 0) & 2) continue; // bridges: below
      const gap = LIT[r.k];
      if (!gap) continue;
      const p = r.p; const pts = [];
      for (let i = 0; i < p.length; i += 2) pts.push([p[i] / 10, -p[i + 1] / 10]);
      let carry = gap * 0.5; let side = (pts.length & 1) ? 1 : -1;
      const off = r.w / 2 + 0.6;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const nx = -(bz - az) / len; const nz = (bx - ax) / len;
        for (let s = carry; s < len; s += gap) {
          const x = ax + (bx - ax) * (s / len) + nx * off * side;
          const z = az + (bz - az) * (s / len) + nz * off * side;
          if (r.k === 'primary' || r.k === 'secondary' || r.k === 'trunk') side = -side; // both sides on main roads
          if (!nearBuilding(x, z)) continue;
          const y = ground.heightAt(x, z);
          g.add(x, y + 8, z, LAMP, 2.6);
          g.add(x - nx * off * side * 0.4, y + 0.6, z - nz * off * side * 0.4, POOL, 26);
          lamps++;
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
            g.add(x + nx * (w + 0.3) * sd, y + 6, z + nz * (w + 0.3) * sd, harbour ? BRIDGE : LAMP, harbour ? 2.6 : 2.2);
          }
          g.add(x, y + 0.5, z, POOL, harbour ? 30 : 26);
          lamps++;
        }
        carry = ((carry - len) % gap + gap) % gap;
      }
    }
    g.finish();
    this.streets = g;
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
    if (!this.cranes) this.cranes = new Glows(this.scene, { far: 9000, maxPx: 110 }, term.cranes.length * 6);
    const g = this.cranes; g.n = 0;
    const M = new THREE.Matrix4(); const v = new THREE.Vector3();
    for (const c of term.cranes) {
      const out = (term.fleet?.[c.fleet]?.outreach || 40) - 4;
      for (const [w, y, col, size] of [[out * 0.6, c.top - 0.5, FLOOD, 3.2], [-(term.gauge || 30) / 2 - 2, c.top - 0.5, FLOOD, 3.2], [out * 0.2, c.top - 0.5, FLOOD, 3.2],
        [-(term.gauge || 30) / 2 - 2, 1.2, FLOOD_POOL, 46], [out * 0.45, 16 + (this.traffic.seaY || 0) - (term.base || 0), FLOOD_POOL, 40]]) {
        term.local(c.x, y, w, 1, 1, 1, M);
        v.setFromMatrixPosition(M);
        g.put(v.x, v.y, v.z, col, size);
      }
    }
    g.flush();
  }
}

/** Layers setting: night falls on the app clock (on by default). */
export function nightSetting(layer) {
  let on = true;
  try { on = localStorage.getItem('night') !== 'off'; } catch { /* private browsing */ }
  layer.enabled = on;
  return {
    id: 'night', setting: true, label: 'Night falls', swatch: '#1b2a4a',
    note: () => 'Dark after sunset on the app clock · lights simulated',
    isOn: () => layer.enabled,
    setVisible(v) {
      layer.enabled = v; layer.lastKey = '';
      try { localStorage.setItem('night', v ? 'on' : 'off'); } catch { /* private browsing */ }
    },
  };
}
