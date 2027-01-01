// Lets the map make room for the detailed King Street. While the street is showing, every material
// of the map leaves out the pixels where the street stands, and the pixels hidden behind it.
//
// The street is drawn first, into its own picture (picture.js), which also remembers how far away each
// pixel is. The map is then drawn over that. A few lines added to three.js's own depth code, which
// every map material already runs, work out where each pixel is on the ground and compare.
import * as THREE from 'three';

export const AREA = { u0: -330, u1: 350, n0: -90, n1: 90 }; // the street's surroundings, in its own axes (layout.js)
export const MASK = { w: 1360, h: 360 }; // two cells a metre
const same = (t) => { t.clone = () => t; return t; }; // three.js copies uniforms for each material; these stay shared
export const depth = same(new THREE.DepthTexture(4, 4, THREE.UnsignedIntType));
export const mask = same(new THREE.DataTexture(new Uint8Array(MASK.w * MASK.h * 2), MASK.w, MASK.h, THREE.RGFormat)); // r: the street has this ground, g: a building it replaces
mask.minFilter = mask.magFilter = THREE.LinearFilter; mask.unpackAlignment = 1;
export const lift = same(new THREE.DataTexture(new Uint16Array(340 * 90 * 4), 340, 90, THREE.RGBAFormat, THREE.HalfFloatType)); // r: the ground's height, g: how far the street's buildings are raised to it, b: how far everything on the ground is, a: the height it was modelled at

lift.minFilter = lift.magFilter = THREE.LinearFilter;

const plain = () => ({ x: 0, y: 0, z: 0, w: 0 });
export const cut = {
  kingOn: { value: plain() }, // x: 1 while the map is drawn round the street, w: how much of the map's own sky shows over the street's, y, z: 1 / canvas size
  kingLens: { value: plain() }, // the camera's projection
  kingRange: { value: plain() }, // near and far of the street's camera
  kingDepth: { value: [depth] }, kingMask: { value: [mask, lift] },
};

export function installStreetCut(toBlock) {
  const [ou, on] = toBlock(0, 0), [xu, xn] = toBlock(1, 0).map((v, i) => v - [ou, on][i]), [zu, zn] = toBlock(0, 1).map((v, i) => v - [ou, on][i]), f = (v) => v.toFixed(7), { u0, u1, n0, n1 } = AREA;
  for (const shader of Object.values(THREE.ShaderLib)) if (shader.fragmentShader?.includes('logdepthbuf_fragment')) Object.assign(shader.uniforms, cut);
  const C = THREE.ShaderChunk;
  C.logdepthbuf_pars_fragment += `
#if defined( USE_LOGARITHMIC_DEPTH_BUFFER ) && defined( TONE_MAPPING )
  uniform vec4 kingOn, kingLens, kingRange; uniform sampler2D kingDepth[ 1 ], kingMask[ 2 ];
  bool kingHides() {
    float w = vFragDepth - 1.0; vec2 s = gl_FragCoord.xy * kingOn.yz;
    float z = texture2D( kingDepth[ 0 ], s ).r; // (where the street shows only sky, the map's ground stays)
    z = kingRange.x * kingRange.y / ( kingRange.y - z * ( kingRange.y - kingRange.x ) );
    if ( z < w - 0.03 - w * 0.003 ) return true;
    #ifndef KING_KEEP
      vec3 p = cameraPosition + vec3( ( s * 2.0 - 1.0 + kingLens.zw ) * w * kingLens.xy, - w ) * mat3( viewMatrix );
      vec2 b = ( vec2( ${f(ou)}, ${f(on)} ) + p.x * vec2( ${f(xu)}, ${f(xn)} ) + p.z * vec2( ${f(zu)}, ${f(zn)} ) - vec2( ${f(u0)}, ${f(n0)} ) ) / vec2( ${f(u1 - u0)}, ${f(n1 - n0)} );
      if ( b.x > 0.0 && b.x < 1.0 && b.y > 0.0 && b.y < 1.0 ) {
        #ifdef LAMBERT
          const float above = 0.1; // buildings: down to their feet
        #else
          const float above = 1.0; // the ground's own layers are drawn a little towards the eye
        #endif
        vec2 m = texture2D( kingMask[ 0 ], b ).rg;
        if ( ( m.r > 0.5 && ( m.r > 0.8 || p.y < texture2D( kingMask[ 1 ], b ).r + 3.0 ) && ( z < kingRange.y * 0.98 || p.y > texture2D( kingMask[ 1 ], b ).r + above ) ) || ( m.g > 0.5 && p.y > texture2D( kingMask[ 1 ], b ).r + ( m.g < 0.8 ? 1.2 : above ) ) ) return true;
      }
    #endif
    return false;
  }
#endif
`;
  C.logdepthbuf_fragment += `
#if defined( USE_LOGARITHMIC_DEPTH_BUFFER ) && defined( TONE_MAPPING )
  if ( kingOn.x > 0.0 && kingHides() ) discard;
#endif
`;
}
/** Things that move along King Street stay (they still go behind the street's buildings). */
export function keepOnKing(root) {
  root?.traverse?.((o) => { for (const m of [o.material].flat()) if (m && !m.defines?.KING_KEEP) { m.defines = { ...m.defines, KING_KEEP: 1 }; m.needsUpdate = true; } });
}
