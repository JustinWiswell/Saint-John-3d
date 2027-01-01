// Cars: bodies from Slop Toronto (MIT; public/king/CREDITS.md), paint, glass and lamps drawn here.
import * as THREE from 'three';
import { COMMON, shared } from './shade.js';
import { stalls, STALL, NOSE, height, crown, rng } from './layout.js';

// Driving lines, as [u, n]: down King from Charlotte's north side and off up St. Patrick Street, and up
// King from Water Street's south side and off along Charlotte. Both turns are right turns.
const DOWN = [[-137.4, 120], [-137.4, 9], [-136.4, 5.2], [-133.6, 3], [-129, 2.35], [138, 2.35], [148, 4.2], [160, 9], [172, 9.6], [182, 9.8], [188, 12], [193, 17.5], [201, 28], [215, 48], [231, 72], [262, 114]];
const UP = [[192.2, -120], [192.2, -13], [190.5, -9.4], [186, -8], [172, -8], [160, -7.4], [148, -3.8], [138, -2.35], [-131, -2.35], [-135.6, -3.2], [-137.8, -6], [-138.4, -10], [-138.4, -120]];
function track(points) { // rounded and measured, one point every metre
  let p = points; for (let k = 0; k < 3; k++) p = p.flatMap((a, i) => { const b = p[i + 1]; return b ? [[a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]] : []; });
  const out = [p[0]]; let need = 1; for (let i = 0; i < p.length - 1; i++) { let [x, z] = p[i]; const [X, Z] = p[i + 1]; let l = Math.hypot(X - x, Z - z); while (l >= need) { x += (X - x) * need / l; z += (Z - z) * need / l; l -= need; need = 1; out.push([x, z]); } need -= l; }
  return { length: out.length - 1, at(s) { const i = Math.max(0, Math.min(out.length - 2, Math.floor(s))), f = s - i, a = out[i], b = out[i + 1], q = out[Math.max(0, i - 2)], r = out[Math.min(out.length - 1, i + 3)]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(r[1] - q[1], r[0] - q[0])]; } };
}

const VERT = /* glsl */`
attribute vec4 skin4; attribute vec3 paint; attribute vec4 state; // state: lamps, brakes, wheel turn, seed
varying vec3 vP,vN,vO,vM; varying vec3 vPaint; flat varying float vPart; varying vec4 vS;
void main(){ vO=position; vM=skin4.xyz; vPart=floor(skin4.w*127.+.5); vPaint=paint; vS=state;
  vec4 p=instanceMatrix*vec4(position,1.); vP=p.xyz; vN=mat3(instanceMatrix)*skin4.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`;
const FRAG = /* glsl */`
${COMMON}
varying vec3 vP,vN,vO,vM; varying vec3 vPaint; flat varying float vPart; varying vec4 vS;
uniform vec3 uSide[5],uFront[4],uRear[4]; uniform vec2 uPillar,uWheel,uEnds,uPlates,uHandles; uniform vec3 uDoors; uniform vec4 uBelt,uHead,uTail; uniform vec3 uGrille,uIntake; uniform float uClad;
float box(vec2 p,vec2 h,float r){vec2 q=abs(p)-h+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float cov(float d,float w){return clamp(.5-d/w,0.,1.);}
void main(){
  vec3 n=normalize(vN),v=normalize(cameraPosition-vP),m=normalize(vM),p=vO; float ax=abs(p.x);
  vec3 w=max(fwidth(p),vec3(.0006)); float wy=w.y+w.z*.3, wz=w.z, wx=w.x;
  vec3 c=vec3(.02),glow=vec3(0.); float shine=.05,rough=.25,coat=0.;
  float side=smoothstep(.45,.7,abs(m.x)); bool front=p.z>0.;
  vec2 wheel=vec2(abs(p.z)-uWheel.x,p.y-uWheel.y); float wd=length(wheel);
  if(vPart<.5||vPart>4.5&&vPart<5.5){
    c=vPaint*(.72+.28*smoothstep(.25,.6,p.y)); coat=1.; rough=.10;
    if(uClad>0.)c=mix(c,vec3(.016),max(smoothstep(uClad+.01,uClad-.01,p.y),smoothstep(uWheel.y+.115,uWheel.y+.1,wd)));
    if(vPart<.5){
      float seam=0.; for(int i=0;i<3;i++)seam=max(seam,cov(abs(p.z-uDoors[i])-.003,wz));
      float belt=mix(uBelt.y,uBelt.x,clamp((p.z-uBelt.w)/(uBelt.z-uBelt.w),0.,1.));
      seam*=side*step(p.y,belt-.01)*step(.36,p.y); c*=1.-.65*seam;
      float hd=min(abs(p.z-uHandles.x),abs(p.z-uHandles.y)); c=mix(c,vPaint*1.5+.03,side*cov(box(vec2(hd,p.y-belt+.095),vec2(.066,.009),.005),wy));
      if(front&&p.z>uEnds.x-.58){
        float f=smoothstep(.12,.35,m.z);
        float g=cov(box(vec2(p.x,p.y-uGrille.x),uGrille.yz,.015),wy)*f, gi=cov(box(vec2(p.x,p.y-uIntake.x),uIntake.yz,.03),wy)*f;
        c=mix(c,vec3(.012)+.02*step(.5,fract(p.y*34.)),max(g,gi)); if(max(g,gi)>.5)coat=.2;
        c=mix(c,vec3(.42),cov(abs(box(vec2(p.x,p.y-uGrille.x),uGrille.yz,.015)-.006)-.005,wy)*f);
        c=mix(c,vec3(.62,.63,.60),cov(box(vec2(p.x,p.y-uPlates.x),vec2(.155,.055),.008),wy)*f);
        vec2 q=vec2(ax-uHead.x,p.y-uHead.y-(ax-uHead.x)*.03); float h=cov(box(q,uHead.zw,.015),wy)*smoothstep(.02,.25,m.z);
        c=mix(c,vec3(.05,.055,.06),h); float lens=h*max(cov(box(q,uHead.zw*vec2(.62,.5),.02),wy),cov(abs(q.y+uHead.w*.62)-.006,wy));
        c=mix(c,vec3(.6),lens); glow+=vS.x*lens*vec3(15.,14.,11.5);
      }else if(!front&&p.z<uEnds.y+.58){
        float f=smoothstep(.12,.35,-m.z); c*=1.-.5*cov(abs(p.y-uPlates.y+.12)-.003,wy)*f;
        c=mix(c,vec3(.62,.63,.60),cov(box(vec2(p.x,p.y-uPlates.y),vec2(.155,.06),.008),wy)*f);
        vec2 q=vec2(ax-uTail.x,p.y-uTail.y); float t=cov(box(q,uTail.zw*vec2(1.04,1.2),.018),wy)*smoothstep(.02,.25,-m.z);
        c=mix(c,vec3(.16,.008,.010),t); float bar=t*max(cov(abs(q.y-uTail.w*.4)-.011,wy),.18);
        glow+=vec3(5.5,.22,.12)*(bar*vS.x*(.8+vS.y*2.4)); c=mix(c,vec3(.02),f*smoothstep(.40,.34,p.y));
      }
      if(m.y<-.4){c=vec3(.008);coat=0.;}
    }
  }else if(vPart<1.5){ // glasshouse
    float ds=-9.,df=-9.,dr=-9.; for(int i=0;i<5;i++)ds=max(ds,dot(uSide[i].xy,p.zy)-uSide[i].z);
    for(int i=0;i<4;i++){df=max(df,dot(uFront[i].xy,vec2(ax,p.z))-uFront[i].z);dr=max(dr,dot(uRear[i].xy,vec2(ax,p.z))-uRear[i].z);}
    ds=max(ds,.038-abs(p.z-uPillar.x)); ds=max(ds,.03-abs(p.z-uPillar.y)); if(side<.4)ds=9.; else {df=9.;dr=9.;}
    float d=min(ds,min(df,dr)), g=cov(d,wy); float seal=cov(d-.018,wy);
    c=mix(vPaint*.95,vec3(.012),seal); coat=mix(1.,.35,seal);
    if(g>.01){ // dark cabin with seat backs, dash glow when the lamps are on
      vec3 cabin=vec3(.012,.013,.016); float seat=smoothstep(.02,-.02,box(vec2(abs(p.z+.1-.35)-.45,p.y-.98),vec2(.12,.2),.08))*side; cabin+=.018*seat; cabin+=vS.x*vec3(.035,.045,.06)*step(.4,p.z);
      c=mix(c,cabin,g); shine=mix(shine,.09,g); coat=mix(coat,1.,g); rough=mix(rough,.03,g);
    }
  }else if(vPart<3.5){ // wheels
    bool rim=vPart>2.5; float r=wd/uWheel.y, a=atan(wheel.y,wheel.x)+vS.z*sign(p.x);
    if(rim){ float sp=smoothstep(.5,.66,abs(cos(a*2.5))); float metal=max(sp*step(r,.63),max(smoothstep(.57,.6,r),smoothstep(.2,.17,r))); c=mix(vec3(.012),vec3(.30,.31,.33),metal); coat=metal*.6; rough=.3; }
    else c=vec3(.013+.006*smoothstep(.02,.0,abs(r-.82))); }
  else c=vec3(.018);
  vec3 sum,dir; float sky; lamps(vP+n*.3,sum,dir,sky);
  float ao=smoothstep(-.1,.5,p.y)*.75+.25;
  vec3 e=skyLight(n)*sky*ao+sum*max(0.,.2+.8*dot(n,dir))*ao+sunOn(vP,n); vec3 col=c*e;
  float f=pow(clamp(1.-max(dot(n,v),0.),0.,1.),5.); vec3 r=reflect(-v,n);
  col+=streetMirror(vP,r,rough)*mix(shine,.055+.95*f,coat)*(.25+.75*coat)*mix(.35,1.,ao);
  vec3 h=normalize(v+normalize(dir+1e-4)); col+=sum*pow(max(dot(n,h),0.),220.)*2.2*coat*length(dir);
  gl_FragColor=vec4(haze(col,vP)+glow*(.25+.75*uLamp),1.);
}`;

const PAINT = [0x0f1216, 0xb9bcbf, 0x3b4046, 0xd6d4cd, 0x5c1216, 0x14294a, 0x20302a, 0x6f7276, 0x7a3a14, 0x101214].map((h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; });

/** An index that joins points of one cell (size metres) that face and belong alike, dropping what collapses. */
function merged(P, skin, index, size) {
  const first = new Map(), to = (i) => { const k = [0, 1, 2].map((c) => Math.round(P[i * 3 + c] / size)).join() + ',' + skin[i * 4 + 3] + ',' + [0, 1, 2].map((c) => Math.round(skin[i * 4 + c] / 100)).join(); if (!first.has(k)) first.set(k, i); return first.get(k); };
  const at = (i) => [0, 1, 2].map((c) => Math.round(P[i * 3 + c] / size)).join(), out = [];
  for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t], index[t + 1], index[t + 2]], A = at(a), B = at(b), C = at(c); if (A !== B && B !== C && A !== C) out.push(to(a), to(b), to(c)); }
  return out;
}

export async function loadCars(base) {
  const [list, bin] = await Promise.all([fetch(base + 'cars.json').then((r) => r.json()), fetch(base + 'cars.bin').then((r) => r.arrayBuffer())]);
  const r = rng(21), kinds = Object.keys(list), cars = [];
  const add = (o) => { const c = { seed: r(), paint: PAINT[Math.floor(r() * PAINT.length)], brake: 0, turn: 0, ...o }; c.kind ??= kinds[Math.floor(r() * 3.4)]; cars.push(c); return c; };
  // parked at 45 degrees, nose to the curb: people pull straight in from their own lane
  for (const { u, s, end } of stalls()) if (!end && r() < .7) { const kind = kinds[Math.floor(r() * 3.4)], [nose] = list[kind].ends, n = NOSE - .15 - r() * .35 - (nose + .95) * Math.SQRT1_2; add({ kind, u: u + STALL / 2 - s * (NOSE - n), n: s * n, dir: s, way: (s > 0 ? 0 : Math.PI) + Math.PI / 4 + (r() - .5) * .07, lamps: 0 }); }
  // moving, right-hand traffic: downhill on the north side of the line
  const down = track(DOWN), up = track(UP), each = (t, v, first, gap) => { const n = Math.floor(t.length / gap); for (let i = 0; i < n; i++) add({ at: first + i * t.length / n + r() * 14, track: t, lamps: 1, v }); };
  each(down, 7.2, 14, 74); each(up, 6.4, 40, 74); cars.at(-3).kind = 'suv'; cars.at(-3).paint = PAINT[5];
  const meshes = [], fleets = [], FAR = 80;
  for (const k of kinds) {
    const s = list[k], mine = cars.filter((c) => c.kind === k); if (!mine.length) continue;
    const g = new THREE.BufferGeometry(); const pos = new Int16Array(bin, s.pos, s.vertices * 3), P = new Float32Array(pos.length); for (let i = 0; i < pos.length; i++) P[i] = pos[i] / 1000;
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('skin4', new THREE.BufferAttribute(new Int8Array(bin, s.nor, s.vertices * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, s.idx, s.indices), 1));
    const coat = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('paint', coat); const st = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('state', st);
    const v3 = (a) => a.map((q) => new THREE.Vector3(...q)), v2 = (a) => new THREE.Vector2(...a), v4 = (a) => new THREE.Vector4(...a), V = (a) => new THREE.Vector3(...a);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...shared, uSide: { value: v3(s.side) }, uFront: { value: v3(s.front) }, uRear: { value: v3(s.rear) }, uPillar: { value: v2(s.pillars) }, uWheel: { value: v2(s.wheel) }, uEnds: { value: v2(s.ends) }, uPlates: { value: v2(s.plates) }, uHandles: { value: v2(s.handles) }, uDoors: { value: V(s.doors) }, uBelt: { value: v4(s.belt) }, uHead: { value: v4(s.head) }, uTail: { value: v4(s.tail) }, uGrille: { value: V(s.grille) }, uIntake: { value: V(s.intake) }, uClad: { value: s.cladding } } });
    const mesh = new THREE.InstancedMesh(g, mat, mine.length); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mine.forEach((c) => { c.spec = s; }); meshes.push(mesh); fleets.push({ mesh, st, coat, mine });
    { // the same car for far away: points close together become one. It shares everything else with the near one
      const f = new THREE.BufferGeometry(); f.setAttribute('position', g.attributes.position); f.setAttribute('skin4', g.attributes.skin4); f.setIndex(merged(P, g.attributes.skin4.array, g.index.array, .2));
      const c2 = coat.clone(), s2 = st.clone(); f.setAttribute('paint', c2); f.setAttribute('state', s2); const low = new THREE.InstancedMesh(f, mat, mine.length); low.instanceMatrix.setUsage(THREE.DynamicDrawUsage); low.frustumCulled = false; meshes.push(low); fleets.at(-1).low = { mesh: low, st: s2, coat: c2 };
    }
  }
  // soft shadow under every car, headlight pools ahead of the moving ones
  const quad = new THREE.PlaneGeometry(1, 1, 1, 8).rotateX(-Math.PI / 2);
  const decal = (n, frag, extra) => { const x = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 vU; varying vec3 vP; void main(){vU=uv;vec4 p=instanceMatrix*vec4(position,1.);vP=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}', fragmentShader: frag, ...extra }), n); x.frustumCulled = false; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return x; };
  const shadow = decal(cars.length, 'varying vec2 vU; varying vec3 vP; void main(){vec2 p=abs(vU-.5)*2.;float a=(1.-smoothstep(.62,1.,p.x))*(1.-smoothstep(.80,1.,p.y));gl_FragColor=vec4(0.,0.,0.,a*.86);}', {}); shadow.renderOrder = 2;
  const moving = cars.filter((c) => c.v);
  const beam = decal(moving.length, `varying vec2 vU; varying vec3 vP; uniform sampler2D uMap; uniform float uLamp; void main(){ if(uLamp<.01)discard; float y=vU.y, x=(vU.x-.5)*7.; float d=y*15.+.6;
    float a=0.; for(int i=-1;i<2;i+=2){float o=x-float(i)*.62; float w=.42+d*.115; a+=exp(-o*o/(w*w))*smoothstep(.0,.10,y)*exp(-y*3.1)*smoothstep(1.,.8,y);} a+=.5*exp(-x*x/2.56-(y-.22)*(y-.22)*49.);
    a*=smoothstep(3.5,2.3,abs(x)); vec3 t=texture2D(uMap,vec2(vP.x,-vP.z)/4.).rgb; gl_FragColor=vec4(vec3(1.,.93,.78)*a*t*2.9*uLamp,1.);}`, { blending: THREE.AdditiveBlending, uniforms: { uMap: { value: null }, uGround: shared.uGround, uLamp: shared.uLamp }, vertexShader: 'uniform sampler2D uGround; varying vec2 vU; varying vec3 vP; void main(){vU=uv;vec4 p=instanceMatrix*vec4(position,1.);p.y=(p.y<-200.?-500.:0.)+texture2D(uGround,vec2(((p.x+320.)/660.*255.+.5)/256.,.5)).r+.13;vP=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}' }); // lies on the hill, bends and all
  beam.renderOrder = 3;
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YZX'), P = new THREE.Vector3(), S = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), F = new THREE.Vector3(), U = new THREE.Vector3(), R = new THREE.Vector3();
  const glows = moving.length * 4; const lampPos = new Float32Array(glows * 3);
  function place(c) {
    const h = height(c.u) + (c.sink || 0), a = c.way, g = (height(c.u + 1.5) - height(c.u - 1.5)) / 3, lift = crown(c.u, c.n); // stands square on the hill whichever way it points
    F.set(Math.cos(a), g * Math.cos(a), Math.sin(a)).normalize(); U.set(-g, 1, 0).normalize(); R.crossVectors(U, F); q.setFromRotationMatrix(M.makeBasis(R, U, F)); P.set(c.u, h + lift, c.n); M.compose(P, q, one); (c.m4 ??= new THREE.Matrix4()).copy(M);
    P.y += .025; S.set(2.35, 1, c.spec.ends[0] - c.spec.ends[1] + .5); shadow.setMatrixAt(cars.indexOf(c), M.compose(P, q, S)); shadow.instanceMatrix.needsUpdate = true;
  }
  const v = new THREE.Vector3();
  const look = new THREE.Vector3();
  function show(camera) { // only the cars in front of the camera are drawn
    if (camera) camera.getWorldDirection(look); const flat = Math.hypot(look.x, look.z) || 1, edge = camera ? Math.cos(Math.min(1.5, Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)) + .15)) : -2;
    for (const { mesh, st, coat, mine, low } of fleets) { const sets = [{ mesh, st, coat }, low], k = [0, 0]; for (const c of mine) { const far = camera && Math.hypot(c.u - camera.position.x, c.n - camera.position.z, camera.position.y - c.m4.elements[13]) > FAR ? 1 : 0; if (camera && Math.abs(look.y) < .5) { const x = c.u - camera.position.x, z = c.n - camera.position.z, d = Math.hypot(x, z); if (d > 9 && (x * look.x + z * look.z) / flat < edge * d) continue; } const q = sets[far], i = k[far]++; q.mesh.setMatrixAt(i, c.m4); q.st.setXYZW(i, c.lamps, c.brake, c.turn, c.seed); q.coat.setXYZ(i, ...c.paint); } sets.forEach((q, j) => { q.mesh.count = k[j]; q.mesh.visible = k[j] > 0; q.mesh.instanceMatrix.needsUpdate = q.st.needsUpdate = q.coat.needsUpdate = true; }); }
  }
  function update(t, camera) {
    moving.forEach((c, i) => {
      const T = c.track.length, s = ((c.at + c.v * t) % T + T) % T; [c.u, c.n, c.way] = c.track.at(s); c.turn = -s / .35; c.sink = api.others.some(([u, n]) => Math.hypot(u - c.u, n - c.n) < 13) || Math.abs(c.n) > api.edge ? -500 : 0; c.brake = c.track === down && ((c.u > 100 && c.u < 138) || (c.u > 170 && c.u < 186)) ? 1 : 0; place(c);
      const d = 15, cs = Math.cos(c.way), sn = Math.sin(c.way), f = c.spec.ends[0] - .1 + d / 2, mid = c.u + cs * f, h0 = height(mid - cs * d / 2), h1 = height(mid + cs * d / 2); e.set(Math.atan((h1 - h0) / d), -Math.PI / 2 - c.way, 0); q.setFromEuler(e); P.set(mid, (h0 + h1) / 2 + .13 + c.sink, c.n + sn * f); S.set(7, 1, d); beam.setMatrixAt(i, M.compose(P, q, S));
      const L = c.spec; [[L.head[0], L.head[1], L.ends[0]], [-L.head[0], L.head[1], L.ends[0]], [L.tail[0], L.tail[1], L.ends[1]], [-L.tail[0], L.tail[1], L.ends[1]]].forEach((a, j) => { v.set(...a).applyMatrix4(c.m4); lampPos.set([v.x, v.y, v.z], (i * 4 + j) * 3); });
    }); beam.instanceMatrix.needsUpdate = true; show(camera);
  }
  const api = { others: [], edge: 1e9 }; // edge: how far up the side streets they drive
  cars.forEach((c) => { if (!c.v) place(c); }); update(0);
  return Object.assign(api, { group: [...meshes, shadow, beam], meshes, update, beam, lampPos, moving, cars });
}
