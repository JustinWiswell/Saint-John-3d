import { bounds, flowPixels } from './harbour-flow.js';
import { daylight, fundy, sterns, wakes, maxWakes, count } from './fundy.js';
import { cut } from './king-test/cut.js';
import { night, lightsOn, litHome, glowGain, glowSat, glowGLSL } from './night-state.js';
// The natural look: a soft architectural model in real daylight.
//
// - one sun for everything (the lights in main.js, the hill shading baked into the ground in
//   ground.js, the building shadows painted on the ground in shadows.js)
// - a sky that fades from blue overhead to a pale haze at the horizon, and the same haze over
//   distant ground (fog in the haze colour), so far hills sit back like they do outdoors
// - a fine grain on the ground and parks, so large flat areas aren't plastic-smooth
// - water with moving ripples, a little sun glint and a paler sheen at low angles
// - buildings in softer matte colours, darkened near their feet like light does in a corner
//
// Everything is done in the existing materials' shaders or with one small drawn texture: no
// downloads, no extra passes, so it costs a phone almost nothing.
import * as THREE from 'three';

// Afternoon sun from the south-west, about 42 degrees up (light travels from here to the city).
export const SUN = new THREE.Vector3(-0.6, 0.733, 0.55).normalize();
export const HAZE = 0xd3dee6; // the sky at the horizon, and the fog over distant ground
const ZENITH = 0x5f93cf;

/** A sky dome round the camera: blue overhead, pale haze at the horizon, a soft glow round the sun. */
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      daylight, fundy, night, lookT: lookTime, cloudTex: { value: grainTexture() },
      zenith: { value: new THREE.Color(ZENITH) },
      haze: { value: new THREE.Color(HAZE) },
      sunDir: { value: SUN },
      kingOn: cut.kingOn, kingDepth: cut.kingDepth,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999; // always behind everything
      }`,
    fragmentShader: /* glsl */ `
      uniform float fundy, lookT, daylight, night; uniform sampler2D cloudTex; uniform vec3 zenith; uniform vec3 haze; uniform vec3 sunDir;
      uniform vec4 kingOn; uniform sampler2D kingDepth[1];
      varying vec3 vDir;
      void main() {
        if (kingOn.x > 0.0 && texture2D(kingDepth[0], gl_FragCoord.xy * kingOn.yz).r < 1.0) discard; // the detailed King Street stands here
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 c = mix(haze, zenith, pow(up, mix(0.55, 0.38, daylight)));
        float s = max(dot(d, sunDir), 0.0);
        c += vec3(1.0, 0.92, 0.78) * (pow(s, 8.0) * 0.18 + pow(s, 300.0) * 0.6) * (1.0 - night);
        float clear = 1.0;
        if (fundy > 0.5) {
          // Project onto a fixed cloud deck so panning does not move the sky with the camera.
          vec2 uv = (cameraPosition.xz + d.xz * (max(80., 1250. - cameraPosition.y) / max(up, 0.055))
                    - vec2(7., -2.) * lookT) / vec2(4600., 2500.);
          float bank = texture2D(cloudTex, uv).r;
          float detail = texture2D(cloudTex, uv * 2.7).b;
          float edge = bank + 0.24 * (detail - 0.5);
          vec3 cloud = mix(vec3(1.,0.92,0.81), vec3(0.51,0.62,0.73), smoothstep(0.50,0.78,edge));
          cloud *= 1.0 - 0.9 * night; // at night the clouds are dark shapes, lit a little from below by the city
          cloud += vec3(0.06, 0.045, 0.03) * night * (1.0 - smoothstep(0.0, 0.4, up));
          float cover = smoothstep(0.48,0.67,edge + daylight * 0.045) * smoothstep(0.035,0.29,up) * 0.88;
          c = mix(c, cloud, cover);
          clear = 1.0 - cover;
          c += vec3(1.,0.65,0.32) * pow(s,32.) * 0.25 * (1.0 - night);
        }
        if (night > 0.3) {
          // stars: a fixed scatter over the sky, fading in as it gets dark, hidden by cloud and haze
          vec3 cell = floor(d * 260.0);
          float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          if (h > 0.9965) {
            vec3 centre = (cell + 0.5) / 260.0;
            float b = (1.0 - smoothstep(0.0, 0.0028, length(d - centre))) * fract(h * 911.0);
            c += vec3(0.85, 0.9, 1.0) * b * smoothstep(0.3, 0.9, night) * clear * smoothstep(0.06, 0.3, up);
          }
        }
        gl_FragColor = vec4(c, kingOn.x > 0.0 ? kingOn.w : 1.0);
        #include <colorspace_fragment>
      }`,
    blending: THREE.CustomBlending, // over the street's own sky (the usual blending would move it after the map)
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), mat);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;
  dome.onBeforeRender = (r, s, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };
  return dome;
}

let grainTex = null;
/** A small tiling texture of soft blotches and fine speckle (grey around 0.5 = no change). */
export function grainTexture() {
  if (grainTex) return grainTex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  // value noise at a few sizes, wrapped so it tiles
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const layer = (cells) => {
    const g = new Float32Array(cells * cells).map(rnd);
    const at = (i, j) => g[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)];
    return (x, y) => {
      const fx = (x / N) * cells; const fy = (y / N) * cells;
      const i = Math.floor(fx); const j = Math.floor(fy);
      let u = fx - i; let v = fy - j;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    };
  };
  const big = layer(4); const mid = layer(16); const fine = layer(64);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      // R: soft blotches (large shapes), G: grain (small), B: ripples for the water
      data[o] = Math.round(255 * (big(x, y) * 0.6 + mid(x, y) * 0.4));
      data[o + 1] = Math.round(255 * (mid(x, y) * 0.35 + fine(x, y) * 0.45 + rnd() * 0.2));
      data[o + 2] = Math.round(255 * (mid(x, y) * 0.5 + fine(x, y) * 0.5));
      data[o + 3] = 255;
    }
  }
  grainTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  grainTex.wrapS = grainTex.wrapT = THREE.RepeatWrapping;
  grainTex.magFilter = THREE.LinearFilter;
  grainTex.minFilter = THREE.LinearMipmapLinearFilter;
  grainTex.generateMipmaps = true;
  grainTex.needsUpdate = true;
  return grainTex;
}

// shared time for the water ripples (main.js sets it each frame)
export const lookTime = { value: 0, glsl: 'float' };
// Separate the signed, integrated tidal advection from time-driven wind and clouds.
export const currentPhase = { value: 0, glsl: 'float' };

/**
 * Add to a material's onBeforeCompile (after whatever it already does): a world-position
 * varying, then `frag` code at the end of the colour stage (diffuseColor.rgb is the colour).
 */
function patch(material, key, uniforms, frag) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.() || '';
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(material, shader, r);
    Object.assign(shader.uniforms, uniforms);
    const decl = Object.keys(uniforms).map((k) => `uniform ${uniforms[k].glsl} ${k};`).join('\n');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLookPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLookPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLookPos;\n${decl}`)
      .replace('#include <alphamap_fragment>', `${frag}\n#include <alphamap_fragment>`);
  };
  material.customProgramCacheKey = () => `${prevKey}|${key}`;
  return material;
}

export const currentSpeed = { value: 0, glsl: 'float' };
let corridor;
function flowTexture() {
  if (!corridor) {
    const w = 144, h = 192;
    corridor = new THREE.DataTexture(flowPixels(w,h), w, h);
    corridor.minFilter = corridor.magFilter = THREE.LinearFilter;
    corridor.needsUpdate = true;
  }
  return corridor;
}

// Shared cloud field. Keep parcel, tax and selection overlays outside the grade.
const cloudShade = /* glsl */ `
  if (fundy > 0.5) {
    vec2 projected = vLookPos.xz + vec2(-0.6,0.55) * (1250. - vLookPos.y) / 0.733;
    float cover = texture2D(grainMap, (projected - vec2(7.,-2.) * lookT) / vec2(4600.,2500.)).r;
    diffuseColor.rgb *= mix(vec3(1.09,1.015,0.90), vec3(0.62,0.73,0.86), smoothstep(0.42,0.69,cover));
  }`;

/** Ground and grass: soft blotches over hundreds of metres and a fine grain up close. */
export function groundGrain(material, strength = 1, rock = false) {
  const grain = grainTexture();
  return patch(material, `grain${strength}${rock}`, { fundy, lookT: lookTime, grainMap: { value: grain, glsl: 'sampler2D' } }, `
    ${cloudShade}
    {
      float blot = texture2D(grainMap, vLookPos.xz / 1400.0).r;
      float fine = texture2D(grainMap, vLookPos.xz / 90.0).g;
      float k = 1.0 + ${(0.22 * strength).toFixed(3)} * (blot - 0.5) + ${(0.16 * strength).toFixed(3)} * (fine - 0.5);
      diffuseColor.rgb *= k;
      ${rock ? `// grass drifts between lusher and drier over hundreds of metres; bare rock where steep
      float drift = texture2D(grainMap, vLookPos.xz / 3100.0 + 0.37).r;
      diffuseColor.rgb *= mix(vec3(0.9, 1.03, 0.92), vec3(1.08, 1.0, 0.88), smoothstep(0.3, 0.7, drift));
      vec3 nrm = normalize(cross(dFdx(vLookPos), dFdy(vLookPos)));
      float steep = smoothstep(0.32, 0.6, 1.0 - abs(nrm.y));
      float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.05, 1.0, 0.92), steep * 0.8);` : ''}
    }`);
}

/** Woods: darker clumps like treetops seen from above. */
export function canopyGrain(material) {
  const grain = grainTexture();
  return patch(material, 'canopy', { fundy, lookT: lookTime, grainMap: { value: grain, glsl: 'sampler2D' } }, `
    ${cloudShade}
    {
      float a = texture2D(grainMap, vLookPos.xz / 60.0).g;
      float b = texture2D(grainMap, vLookPos.xz / 23.0).b;
      float k = 0.82 + 0.38 * smoothstep(0.3, 0.75, a * 0.6 + b * 0.4);
      diffuseColor.rgb *= k;
    }`);
}

// Foam lives in the water shader, clipped by the existing tidal surface and shore.
const wakeFragment = /* glsl */ `
  for (int i = 0; i < ${maxWakes}; i++) {
    if (i >= wakeCount) break;
    vec2 rel = p - sterns[i].xy;
    vec2 fwd = sterns[i].zw;
    float aft = -dot(rel, fwd);
    float u = aft / wakes[i].y;
    if (u < 0. || u > 1.) continue;
    float across = abs(dot(rel, vec2(-fwd.y, fwd.x)));
    float width = wakes[i].x;
    float edge = abs(across - width - aft * 0.28 + rip * 3.);
    float foam = 1. - smoothstep(0., 1.8 + width * 0.35 + u * 5., edge);
    foam += 0.8 * (1. - smoothstep(0., width + aft * 0.14, across)) * (1.-u);
    float strength = wakes[i].z * (1. - smoothstep(0.,1.,u));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.74,0.91,0.88),clamp(foam*strength*(0.72+rip),0.,0.94));
  }`;

/** Water: moving ripples, a pale sheen where you look across it, a glint toward the sun. */
export function waterLook(material, tidal = false) {
  const grain = grainTexture();
  patch(material, tidal ? 'fundy' : 'water', {
    fundy, daylight, night,
    grainMap: { value: grain, glsl: 'sampler2D' },
    lookT: lookTime,
    currentPhase, currentSpeed,
    channelMap: {value:flowTexture(), glsl:'sampler2D'},
    channelBounds: {value:new THREE.Vector4(...bounds), glsl:'vec4'},
    sunDir: { value: SUN, glsl: 'vec3' },
  }, `
    {
      vec2 p = vLookPos.xz;
      // Cross two trains of wind ripples over broader moving swells.
      // Fixed world coordinates keep the surface anchored during a zoom.
      vec2 wind = vec2(.8*p.x+.6*p.y, .8*p.y-.6*p.x);
      float r1 = texture2D(grainMap, wind / vec2(104.,17.) + vec2(.004,.052)*lookT).b;
      float r2 = texture2D(grainMap, p / vec2(51.,18.) + vec2(-.012,.036)*lookT).b;
      vec4 flow = texture2D(channelMap, (p-channelBounds.xy)/channelBounds.zw);
      float mask = ${tidal ? 'flow.b' : 'flow.a'};
      float rip = (r1+r2-1.) * (1.-.54*mask);
      float swell = texture2D(grainMap, wind / vec2(960.,106.) + vec2(.001,.032)*lookT).b;
      float chop = texture2D(grainMap, (wind + .32*p.yx) / vec2(330.,48.) + vec2(-.005,.038)*lookT).b;
      float broad = texture2D(grainMap, wind / vec2(3100.,430.) + vec2(-.002,.014)*lookT).b;
      float froth = 0.;
      if (mask > 0.) {
        // Two overlapping samples hide the wrap at both ends of each cycle.
        vec2 velocity = (flow.rg*255.-128.)/127.;
        vec2 delta = velocity * 86.;
        vec2 a = p - delta*(currentPhase-.5);
        vec2 b = p - delta*(fract(currentPhase+.5)-.5);
        float f = 1.-abs(2.*currentPhase-1.);
        float crest = mix(texture2D(grainMap,b/145.).b, texture2D(grainMap,a/145.).b,f);
        float roll = mix(texture2D(grainMap,b/520.).b, texture2D(grainMap,a/520.).b,f);
        swell = mix(swell,roll,mask*.95);
        chop = mix(chop,crest,mask*.94);
        broad = mix(broad,roll,mask*.91);
        froth = mask * abs(currentSpeed) * smoothstep(.62,1.,length(velocity))
          * smoothstep(.58,.81,crest*.77+roll*.23);
      }
      // Keep broad highlights readable when the finer ripples mip away.
      float d = length(cameraPosition - vLookPos);
      float relief = mix(rip*.48 + chop-.5, swell-.5 + .32*(broad-.5), smoothstep(40.,480.,d));
      relief = mix(relief, broad-.5, smoothstep(750.,3400.,d));
      relief *= ${tidal ? '1.0' : '0.64'};
      vec3 view = normalize(cameraPosition - vLookPos);
      float graze = 1.0 - clamp(view.y, 0.0, 1.0); // 0 looking straight down, 1 across the water
      if (fundy > 0.5) {
        vec2 uv = (p - vec2(7.,-2.) * lookT) / vec2(4600.,2500.);
        float bank = texture2D(grainMap, uv).r;
        vec3 n = normalize(vec3((r1-r2)*.24-.36*relief, 1., (chop-.5)*.23+.52*relief));
        vec3 ray = reflect(-view, n);
        float sky = 1. - smoothstep(-0.08, 0.85, ray.y);
        vec3 water = mix(vec3(0.012,0.073,0.108),vec3(0.043,0.26,0.265),clamp(.5 + (swell-.5)*.48 + rip*.22,0.,1.));
        water *= 1.16 - 0.43 * smoothstep(0.36,0.65,bank);
        vec3 reflection = mix(vec3(0.19,0.43,0.66),vec3(1.,0.81,0.63),sky);
        if (daylight > 0.5) {
          water *= vec3(0.53, 0.46, 0.62);
          reflection = mix(vec3(0.045,0.14,0.30), vec3(0.38,0.56,0.68), sky);
        }
        float glint = max(0.,dot(ray,sunDir)) * (1. - night);
        reflection = mix(reflection, vec3(0.035, 0.06, 0.11), night); // the night sky in the water
        diffuseColor.rgb = mix(water,reflection,0.085 + mix(0.53,0.32,daylight) * sky * sky);
        diffuseColor.rgb += vec3(1.,0.76,0.43) * (0.29*pow(glint,12.) + 1.5*pow(glint,180.));
        // Muted harbour colour with narrow glints along the wind-driven crests.
        float grey = dot(diffuseColor.rgb, vec3(.2126,.7152,.0722));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey), .23) * (.87 + .52*relief);
        diffuseColor.rgb += vec3(.033,.054,.066)*smoothstep(.17,.46,relief)*(1.-night);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.67,.82,.8),froth*.82*(1.-night));
        ${tidal ? wakeFragment : ''}
      } else {
      vec3 sheen = vec3(0.78, 0.86, 0.92);
      diffuseColor.rgb = mix(diffuseColor.rgb, sheen, 0.45 * pow(graze, 3.0));
      diffuseColor.rgb *= 1.0 + 0.68 * relief;
      // glint: the sun's reflection, broken up by the ripples
      vec3 n = normalize(vec3(rip * 0.35, 1.0, rip * 0.25));
      float spec = pow(max(dot(reflect(-sunDir, n), view), 0.0), 60.0) * (1.0 - night);
      diffuseColor.rgb += vec3(1.0, 0.95, 0.85) * spec * 0.5;
      }
    }`);
  if (tidal) {
    const original = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      original.call(material, shader, renderer);
      Object.assign(shader.uniforms, { wakeCount: count, sterns: { value: sterns }, wakes: { value: wakes } });
      shader.fragmentShader = `uniform int wakeCount;
        uniform vec4 sterns[${maxWakes}], wakes[${maxWakes}];
        ` + shader.fragmentShader;
    };
  }
  return material;
}

/**
 * Buildings: softer, slightly paler matte colours, and shade near the foot of each wall (the
 * corner between wall and ground gets less sky). `vFoot` is the wall's foot height (attribute
 * `foot`, decimetres; very low = no shading, for porches and steps).
 */
export function buildingLook(material, { windows = false } = {}) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.() || '';
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(material, shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float foot;\nvarying float vAbove;\nflat varying float vFootSeed;${windows ? '\nattribute float wallU;\nvarying float vWallU;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAbove = (modelMatrix * vec4(transformed, 1.0)).y - foot * 0.1;\nvFootSeed = foot;${windows ? '\nvWallU = wallU;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAbove;\nflat varying float vFootSeed;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          if (daylight < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.04, 1.0, 0.95), 0.16) * 1.06;
          diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 4.0, vAbove));
        }`);
    if (windows) {
      // Plain boxes have no window texture: at night, a grid of storeys and bays on each wall, a
      // share of them lit (the same share as the detailed buildings). Small and far: the average.
      Object.assign(shader.uniforms, { lightsOn, litHome, glowGain, glowSat });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float lightsOn, litHome, glowSat;\nuniform vec3 glowGain;\nvarying float vWallU;\n${glowGLSL}`)
        .replace('#include <opaque_fragment>', `
        if (lightsOn > 0.001) {
          // across: metres along the building's walls (a steady per-corner value, not worked out
          // from screen derivatives, which jitter on phones); up: height above the wall's foot
          vec2 q = vec2(vWallU / (4.0 * 4.2), vAbove / 3.3);
          float fw = max(fwidth(q.x), fwidth(q.y));
          if (vWallU < 60000.0 && vAbove > 1.2) {
            vec2 cell = floor(q); vec2 f = fract(q);
            float pane = step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.78);
            float h = fract(sin(dot(cell + vec2(vFootSeed * 0.0137, vFootSeed * 0.0071), vec2(12.9898, 78.233))) * 43758.5453);
            float lit = mix(step(h, litHome) * pane, litHome * 0.3, smoothstep(0.18, 0.6, fw));
            vec3 warm = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.66, 0.32), fract(h * 13.7));
            outgoingLight = mix(outgoingLight, nightGlow(warm * 0.9), lit);
          }
        }
        #include <opaque_fragment>`);
    }
  };
  material.customProgramCacheKey = () => `${prevKey}|bldlook${windows ? 'w' : ''}`;
  return patch(material, 'cloud-shade', { daylight, fundy, lookT: lookTime, grainMap: { value: grainTexture(), glsl: 'sampler2D' } }, cloudShade);
}
