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
      zenith: { value: new THREE.Color(ZENITH) },
      haze: { value: new THREE.Color(HAZE) },
      sunDir: { value: SUN },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999; // always behind everything
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith; uniform vec3 haze; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 c = mix(haze, zenith, pow(up, 0.55));
        float s = max(dot(d, sunDir), 0.0);
        c += vec3(1.0, 0.92, 0.78) * (pow(s, 8.0) * 0.18 + pow(s, 300.0) * 0.6);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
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
      .replace('#include <color_fragment>', `#include <color_fragment>\n${frag}`);
  };
  material.customProgramCacheKey = () => `${prevKey}|${key}`;
  return material;
}

/** Ground and grass: soft blotches over hundreds of metres and a fine grain up close. */
export function groundGrain(material, strength = 1, rock = false) {
  const grain = grainTexture();
  return patch(material, `grain${strength}${rock}`, { grainMap: { value: grain, glsl: 'sampler2D' } }, `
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
  return patch(material, 'canopy', { grainMap: { value: grain, glsl: 'sampler2D' } }, `
    {
      float a = texture2D(grainMap, vLookPos.xz / 60.0).g;
      float b = texture2D(grainMap, vLookPos.xz / 23.0).b;
      float k = 0.82 + 0.38 * smoothstep(0.3, 0.75, a * 0.6 + b * 0.4);
      diffuseColor.rgb *= k;
    }`);
}

/** Water: moving ripples, a pale sheen where you look across it, a glint toward the sun. */
export function waterLook(material) {
  const grain = grainTexture();
  return patch(material, 'water', {
    grainMap: { value: grain, glsl: 'sampler2D' },
    lookT: lookTime,
    sunDir: { value: SUN, glsl: 'vec3' },
  }, `
    {
      vec2 p = vLookPos.xz;
      float r1 = texture2D(grainMap, p / 70.0 + vec2(lookT * 0.006, lookT * 0.004)).b;
      float r2 = texture2D(grainMap, p / 31.0 - vec2(lookT * 0.009, -lookT * 0.005)).b;
      float rip = r1 + r2 - 1.0; // about -0.5 .. 0.5
      vec3 view = normalize(cameraPosition - vLookPos);
      float graze = 1.0 - clamp(view.y, 0.0, 1.0); // 0 looking straight down, 1 across the water
      vec3 sheen = vec3(0.78, 0.86, 0.92);
      diffuseColor.rgb = mix(diffuseColor.rgb, sheen, 0.45 * pow(graze, 3.0));
      diffuseColor.rgb *= 1.0 + 0.16 * rip;
      // glint: the sun's reflection, broken up by the ripples
      vec3 n = normalize(vec3(rip * 0.35, 1.0, rip * 0.25));
      float spec = pow(max(dot(reflect(-sunDir, n), view), 0.0), 60.0);
      diffuseColor.rgb += vec3(1.0, 0.95, 0.85) * spec * 0.5;
    }`);
}

/**
 * Buildings: softer, slightly paler matte colours, and shade near the foot of each wall (the
 * corner between wall and ground gets less sky). `vFoot` is the wall's foot height (attribute
 * `foot`, decimetres; very low = no shading, for porches and steps).
 */
export function buildingLook(material) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.() || '';
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(material, shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float foot;\nvarying float vAbove;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAbove = (modelMatrix * vec4(transformed, 1.0)).y - foot * 0.1;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAbove;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.04, 1.0, 0.95), 0.16) * 1.06;
          diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 4.0, vAbove));
        }`);
  };
  material.customProgramCacheKey = () => `${prevKey}|bldlook`;
  return material;
}
