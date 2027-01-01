// Draws the scene into a high-range image, adds glow around bright things, then grades it like film.
import * as THREE from 'three';

const quadVertex = 'varying vec2 vU; void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}';
/** How each pixel of the picture is kept. The packed kind takes half the memory and half the traffic of the usual
 *  one, which is what a phone's graphics chip spends most of its time on. Only where the phone can draw into it. */
function packed(r) {
  const g = r.getContext(), t = g.createRenderbuffer(), f = g.createFramebuffer(), was = g.getParameter(g.FRAMEBUFFER_BINDING), held = g.getParameter(g.RENDERBUFFER_BINDING); if (!g.getExtension('EXT_color_buffer_float')) return {};
  g.bindRenderbuffer(g.RENDERBUFFER, t); g.renderbufferStorageMultisample(g.RENDERBUFFER, 4, g.R11F_G11F_B10F, 8, 8); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.RENDERBUFFER, t);
  const ok = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE && !g.getError(); g.bindFramebuffer(g.FRAMEBUFFER, was); g.bindRenderbuffer(g.RENDERBUFFER, held); g.deleteFramebuffer(f); g.deleteRenderbuffer(t); return ok ? { format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F' } : {};
}
export class Picture {
  /** own: this picture sizes the canvas itself (the test page). Inside the map the map does, and `depth` keeps
   *  how far each pixel is, so the map can be drawn round the street. */
  constructor(renderer, { own = true, depth = null } = {}) {
    this.r = renderer; this.own = own; this.depth = depth; this.pixels = { value: 1000 }; const q = new URLSearchParams(location.search);
    this.max = Number(q.get('res')) || Math.min(devicePixelRatio || 1, 2); this.ratio = this.max; this.min = Math.min(1, this.max); this.samples = 4; this.slow = this.fast = this.trial = 0; this.capped = false; this.kind = { type: THREE.HalfFloatType, ...packed(renderer) };
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.mesh.frustumCulled = false; this.s = new THREE.Scene(); this.s.add(this.mesh);
    const mat = (frag, uniforms, extra) => new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.down = mat(`varying vec2 vU; uniform sampler2D uT; uniform vec2 uP; uniform float uFirst; vec3 s(vec2 o){vec3 c=texture2D(uT,vU+o*uP).rgb; if(uFirst>.5){c=clamp(c,0.,12.);float l=max(c.r,max(c.g,c.b));c*=smoothstep(.55,1.7,l);c/=1.+.12*l;} return c;}
      void main(){vec3 c=s(vec2(0.))*4.+s(vec2(-1.))+s(vec2(1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.));gl_FragColor=vec4(c/8.,1.);}`, { uT: { value: null }, uP: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = mat('varying vec2 vU; uniform sampler2D uT; uniform vec2 uP; uniform float uK; void main(){vec3 c=vec3(0.);for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)c+=texture2D(uT,vU+vec2(float(i),float(j))*uP).rgb*float((2-abs(i))*(2-abs(j)));gl_FragColor=vec4(c/16.*uK,1.);}', { uT: { value: null }, uP: { value: new THREE.Vector2() }, uK: { value: 1 } }, { transparent: true, blending: THREE.AdditiveBlending });
    this.last = mat(`varying vec2 vU; uniform sampler2D uT,uB; uniform float uTime,uAspect,uVignette,uBloom,uExposure,uColour;
      vec3 film(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      void main(){vec3 c=max(texture2D(uT,vU).rgb,0.)+texture2D(uB,vU).rgb*.13*uBloom; vec2 d=(vU-.5)*vec2(min(uAspect,1.6),1.); c*=1.-.36*uVignette*smoothstep(.25,.95,length(d));
      c*=1.18*uExposure; c=film(c); float l=dot(c,vec3(.25,.65,.10)); c=mix(vec3(l),c,uColour); c=mix(c*vec3(.93,.97,1.10),c*vec3(1.05,1.0,.93),smoothstep(.05,.6,l)); c=pow(max(c,0.),vec3(1./2.2));
      float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453); gl_FragColor=vec4(c+(n-.5)*.020,1.);}`, { uT: { value: null }, uB: { value: null }, uTime: { value: 0 }, uAspect: { value: 1 }, uVignette: { value: 1 }, uBloom: { value: 1 }, uExposure: { value: 1 }, uColour: { value: 1.1 } });
  }
  none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  resize(w, h) {
    if (!this.none.version) this.none.needsUpdate = true;
    this.w = w; this.h = h; const r = this.r; if (this.own) { r.setPixelRatio(this.max); r.setSize(w, h, false); } const W = Math.round(w * this.ratio), H = Math.round(h * this.ratio); this.W = W; this.H = H; this.pixels.value = H;
    this.free(); const opt = { ...this.kind, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(W, H, { ...this.kind, samples: this.samples, ...(this.depth ? { depthTexture: this.depth } : {}) }); this.chain = []; let a = W, b = H; for (let i = 0; i < 6; i++) { a = Math.max(4, a >> 1); b = Math.max(4, b >> 1); this.chain.push(new THREE.WebGLRenderTarget(a, b, opt)); }
    r.initRenderTarget(this.main); // now, before the map's materials can touch the depth image and fix it at the wrong size
  }
  /** Hands the picture's memory back (resize makes it again). The depth image starts from scratch each time: three.js
   *  otherwise skips making room for its new size, and everything the street or the map draws comes out black. */
  free() {
    this.main?.dispose(); this.chain?.forEach((t) => t.dispose()); this.main = this.chain = null;
    if (this.depth) { this.depth.dispose(); this.depth.source = new THREE.TextureSource({ width: 4, height: 4, depth: 1 }); }
  }
  sharper(d) { const n = Math.max(this.min, Math.min(this.max, this.ratio + d * .25)); if (d > 0 && n >= (this.ceiling ?? 9)) return; if (d < 0 && n !== this.ratio) this.ceiling = this.ratio; if (n !== this.ratio) { this.ratio = n; this.resize(this.w, this.h); } }
  /** Called about once a second. A steady 30 is often the phone's own limit (Low Power Mode), where a blurrier
   *  picture gains nothing: try the lowest sharpness once, and if it's still 30, go back to full and stay there. */
  tune(fps) {
    const thirty = fps > 27 && fps < 32; if (this.capped) { if (thirty) return; this.capped = false; }
    if (this.trial) { if (++this.trial < 4) return; this.trial = 0; if (thirty) { this.capped = true; this.ceiling = undefined; this.set(this.max); } return; }
    if (fps < 42) { this.fast = 0; if (++this.slow > 1) { this.slow = 0; if (thirty && this.ratio > this.min) { this.trial = 1; this.ceiling = this.ratio; this.set(this.min); } else this.sharper(-1); } }
    else { this.slow = 0; if (fps > 57 && ++this.fast > 6) { this.fast = 0; this.sharper(1); } }
  }
  set(n) { if (n !== this.ratio) { this.ratio = n; this.resize(this.w, this.h); } }
  label() { return `${this.W}×${this.H}`; }
  pass(mat, target) { this.mesh.material = mat; this.r.setRenderTarget(target); this.r.render(this.s, this.cam); }
  render(scene, camera, time) {
    const { r, chain, down, up, last } = this; r.setRenderTarget(this.main); r.clear(); r.render(scene, camera); let src = this.main; const glow = last.uniforms.uBloom.value > .2; // by day the glow is too faint to see: leave it out
    if (glow) chain.forEach((t, i) => { down.uniforms.uT.value = src.texture; down.uniforms.uP.value.set(1 / src.width, 1 / src.height); down.uniforms.uFirst.value = i ? 0 : 1; this.pass(down, t); src = t; });
    if (glow) for (let i = chain.length - 1; i > 0; i--) { up.uniforms.uT.value = chain[i].texture; up.uniforms.uP.value.set(1 / chain[i].width, 1 / chain[i].height); up.uniforms.uK.value = .9; this.pass(up, chain[i - 1]); }
    last.uniforms.uT.value = this.main.texture; last.uniforms.uB.value = glow ? chain[0].texture : this.none; last.uniforms.uTime.value = time; last.uniforms.uAspect.value = this.w / this.h; this.pass(last, null);
  }
}
