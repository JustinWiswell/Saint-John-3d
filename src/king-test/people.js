// People: Microsoft Rocketbox avatars (MIT; public/king/CREDITS.md) with a small walking cycle.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { COMMON, shared } from './shade.js';
import { surface, rng } from './layout.js';

const VERT = `#include <common>
#include <skinning_pars_vertex>
varying vec3 vP,vN; varying vec2 vU; void main(){ vU=uv; vec3 objectNormal=normal;
#include <skinbase_vertex>
#include <skinnormal_vertex>
vec3 transformed=position;
#include <skinning_vertex>
vec4 p=modelMatrix*vec4(transformed,1.); vP=p.xyz; vN=normalize(mat3(modelMatrix)*objectNormal); gl_Position=projectionMatrix*viewMatrix*p; }`;
const FRAG = `${COMMON} varying vec3 vP,vN; varying vec2 vU; uniform sampler2D uMap; uniform float uCut,uFoot;
void main(){ vec4 t=texture2D(uMap,vU); if(t.a<uCut)discard; vec3 n=normalize(vN),v=normalize(cameraPosition-vP); if(dot(n,v)<-.2)n=-n;
 vec3 sum,dir; float sky; lamps(vP+n*.2,sum,dir,sky); float ao=.45+.55*smoothstep(0.,1.1,vP.y-uFoot);
 vec3 c=t.rgb; vec3 col=c*(skyLight(n)*sky*ao*1.15+sum*max(0.,.24+.76*dot(n,dir))+sunOn(vP,n)); float f=pow(clamp(1.-max(dot(n,v),0.),0.,1.),4.); col+=(c*.5+.03)*f*(fogColour(reflect(-v,n))*sky*.6+sum*.25);
 gl_FragColor=vec4(haze(col,vP),1.); }`;

export async function loadPeople(base, loader) {
  const names = ['business-female-01', 'female-adult-08', 'female-adult-11', 'business-male-02', 'male-adult-03', 'male-adult-12', 'male-adult-08'];
  const files = await Promise.all(names.map((n) => loader.loadAsync(`${base}people/${n}.glb`)));
  const r = rng(4), people = [], group = new THREE.Group();
  const spots = [ // lane n, start, direction (0 = standing), partner offset
    [-11.9, 12, 1], [-12.05, 13.1, 1], [-11.72, 41, -1], [-12.14, 27, 1], [-11.84, 84, -1], [-12.05, 84.4, -1], [-12.08, 110, 1], [12.5, 20, 1], [13.2, 20.5, 1], [11.6, 52, -1], [13.6, 74, 1], [14.6, 97, -1], [12.2, 112, 1], [12.9, 36, -1],
    [-11.75, 29, 0, 0], [-11.78, 30.3, 0, Math.PI], [12.2, 45, 0, .4], [13.0, 46.1, 0, 3.4], [-11.84, 60, 1],
    // Charlotte to Germain
    [-11.96, -30, 1], [-11.78, -31, 1], [-12.14, -70, -1], [-11.87, -112, 1], [12.6, -48, -1], [11.8, -24, 1], [13.4, -90, 1], [12.8, -91, 1], [-11.72, -84, 0, 2.6], [-11.72, -83.2, 0, -.5],
    // King's Square and the slip
    [2.5, -170, 1], [1.5, -190, -1], [.2, -160, -1], [2.2, -250, 1], [-7.6, -204, 0, .8], [-8.4, -203, 0, 3.6],
    [-20.5, 215, 1], [-19.6, 216, 1], [19.3, 262, -1], [20.2, 236, 1], [.5, 290, -1], [21, 300, 1], [-2, 319.4, 0, Math.PI / 2], [-3.1, 319.6, 0, 1.3],
  ];
  // each stretch people walk along before looping back: [from, to]
  const reach = (u, n) => (u < -145 ? (u < -209.6 ? [-268, -221] : [-198, -150]) : u < -5 ? (n < 0 ? [-131, -23] : [-131, -7]) : u > 195 ? [n > 11 ? 211 : 204, 317] : n > 0 ? [8, 130] : u < 62 ? [5.5, 60] : [73, 131]);
  const mats = new Map();
  spots.forEach(([n, u, dir, face], i) => {
    const file = files[i % files.length], root = clone(file.scene), holder = new THREE.Group(); holder.add(root); const uFoot = { value: 0 };
    const bones = {}; root.traverse((o) => {
      if (/^Bip01/.test(o.name)) bones[o.name.replace(/^Bip01[ _]?/, '').replace(/[\s.]+/g, '_')] = o;
      if (o.isSkinnedMesh) { o.frustumCulled = false; const cut = /opacity/.test(o.material.name); const map = o.material.map; void mats; o.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: cut ? THREE.DoubleSide : THREE.FrontSide, uniforms: { ...shared, uMap: { value: map }, uCut: { value: cut ? .4 : 0 }, uFoot } }); }
    });
    root.updateMatrixWorld(true); const box = new THREE.Box3(), a = new THREE.Vector3(), wp = (b) => b.getWorldPosition(new THREE.Vector3());
    // turn the figure to face +z: left hip on +x
    const L = wp(bones.L_Thigh), R = wp(bones.R_Thigh), toe = wp(bones.L_Toe0).sub(wp(bones.L_Foot)); let fx = -(L.z - R.z), fz = L.x - R.x; if (toe.x * fx + toe.z * fz < 0) { fx = -fx; fz = -fz; } root.rotation.y -= Math.atan2(fx, fz); root.updateMatrixWorld(true);
    for (const b of Object.values(bones)) box.expandByPoint(wp(b)); const foot = Math.min(wp(bones.L_Foot).y, wp(bones.R_Foot).y) - .085; void a; root.position.y -= foot;
    root.updateMatrixWorld(true);
    // hang the arms: rotate each upper arm (world space) from its rest direction to straight down
    const rest = {}; const poseWorld = (b, axis, angle) => { const q = rest[b.name] ??= { l: b.quaternion.clone(), p: b.parent.getWorldQuaternion(new THREE.Quaternion()), w: b.getWorldQuaternion(new THREE.Quaternion()) }; const t = new THREE.Quaternion().setFromAxisAngle(axis, angle); b.quaternion.copy(q.p).invert().multiply(t).multiply(q.w); };
    void poseWorld;
    for (const [s, k] of [['L', 1], ['R', -1]]) { const up = bones[`${s}_UpperArm`], el = bones[`${s}_Forearm`], ha = bones[`${s}_Hand`]; const aim = (b, c, d) => { const now = wp(c).sub(wp(b)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(now, d.normalize()); const w = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(q); b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(w)); b.updateMatrixWorld(true); }; aim(up, el, new THREE.Vector3(k * .16, -1, -.04)); aim(el, ha, new THREE.Vector3(k * .06, -1, .22)); }
    // each driven bone swings about the figure's left-right axis; keep that axis in the bone's parent space
    const drive = {}; for (const k of ['L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot', 'L_UpperArm', 'R_UpperArm', 'L_Forearm', 'R_Forearm', 'Spine1', 'Head']) { const b = bones[k]; if (!b) continue; const p = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert(); drive[k] = { b, q: b.quaternion.clone(), x: new THREE.Vector3(1, 0, 0).applyQuaternion(p), y: new THREE.Vector3(0, 1, 0).applyQuaternion(p) }; }
    const s = .97 + r() * .07; holder.scale.setScalar(s); group.add(holder);
    people.push({ holder, root, drive, n, u, dir, face, v: 1.18 + r() * .28, ph: r() * 6.28, uFoot, y0: root.position.y, s });
  });
  const T = new THREE.Quaternion();
  const swing = (p, k, a, axis = 'x') => { const d = p.drive[k]; if (d) d.b.quaternion.copy(T.setFromAxisAngle(d[axis], a)).multiply(d.q); };
  const pos = new Float32Array(people.length * 3);
  function update(t, eye) {
    people.forEach((p, i) => {
      let u = p.u, n = p.n;
      if (p.dir) { const [lo, hi] = reach(p.u, n), span = hi - lo; u = lo + (((p.u - lo + p.dir * p.v * t) % span) + span) % span; }
      const y = surface(u, n); pos.set([u, y, n], i * 3); p.holder.visible = !eye || (Math.abs(eye.x - u) < 110 && Math.hypot(eye.x - u, eye.y - y - 1.6, eye.z - n) > 1); if (!p.holder.visible) return; // far off: nothing to draw or bend
      if (p.dir) {
        const w = p.v * t / (.76) * Math.PI + p.ph, sn = Math.sin(w), cs = Math.cos(w);
        for (const [L, k] of [['L', 1], ['R', -1]]) { const a = sn * k, lift = Math.max(0, cs * k); swing(p, `${L}_Thigh`, -(a * .42 + .06)); swing(p, `${L}_Calf`, .12 + lift * .95 * (1 - Math.max(0, a) * .35)); swing(p, `${L}_Foot`, -a * .14 + lift * .12); swing(p, `${L}_UpperArm`, a * .34); swing(p, `${L}_Forearm`, -.22 - Math.max(0, -a) * .22); }
        swing(p, 'Spine1', sn * .07, 'y'); swing(p, 'Head', -sn * .05, 'y'); p.root.position.y = p.y0 - .022 + .022 * Math.abs(cs); p.holder.rotation.y = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else { const w = t * .9 + p.ph; swing(p, 'Spine1', Math.sin(w * .6) * .05, 'y'); swing(p, 'Head', Math.sin(w * .43) * .22, 'y'); swing(p, 'R_UpperArm', -.12 - .1 * Math.sin(w * 1.3)); swing(p, 'R_Forearm', -.85 - .22 * Math.sin(w * 1.7)); p.holder.rotation.y = Math.PI / 2 - p.face; }
      p.holder.position.set(u, y, n); p.uFoot.value = y;
    });
  }
  const shadow = new THREE.InstancedMesh(new THREE.PlaneGeometry(.95, .95).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, vertexShader: 'varying vec2 vU; void main(){vU=uv;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vU; void main(){float d=length(vU-.5)*2.;gl_FragColor=vec4(0.,0.,0.,.62*pow(max(0.,1.-d),1.4));}' }), people.length); shadow.frustumCulled = false; shadow.renderOrder = 2;
  const M = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), O = new THREE.Vector3(1, 1, 1);
  const tick = (t, eye) => { update(t, eye); for (let i = 0; i < people.length; i++) { E.set(0, 0, -.083); M.compose(P.set(pos[i * 3], pos[i * 3 + 1] + .03, pos[i * 3 + 2]), Q.setFromEuler(E), O); shadow.setMatrixAt(i, M); } shadow.instanceMatrix.needsUpdate = true; };
  tick(0); return { group: [group, shadow], update: tick };
}
