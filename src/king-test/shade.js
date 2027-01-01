// Light and surface shaders for the King Street dusk test. The street's lamps and shop windows are
// worked out once at load into a small 3D grid (light.js); every surface then reads the grid, so
// eighty lights cost each pixel two texture lookups.
import * as THREE from 'three';

export const shared = {
  uLight: { value: null }, uLightDir: { value: null },
  uGridMin: { value: new THREE.Vector3() }, uGridSize: { value: new THREE.Vector3(1, 1, 1) },
  uEnv: { value: null }, uNoise: { value: null }, uTime: { value: 0 }, uGround: { value: null },
  // the light at this hour (hour.js turns these; as they stand here it is dusk)
  uZenith: { value: new THREE.Vector3() }, uWest: { value: new THREE.Vector3() }, uEast: { value: new THREE.Vector3() }, uFloor: { value: new THREE.Vector3() }, uFogA: { value: new THREE.Vector3() }, uFogB: { value: new THREE.Vector3() },
  uSky: { value: Array.from({ length: 11 }, () => new THREE.Vector3()) }, uSun: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() },
  uLamp: { value: 1 }, uRoom: { value: 1 }, uLit: { value: .5 }, uWall: { value: 1 }, uHaze: { value: 1 }, uUnder: { value: 0 },
  // how far the ground really tilts across the street (only inside the map; see in-map.js)
  uLift: { value: null }, uLiftBox: { value: new THREE.Vector4(0, 0, 0, 0) },
};

export const COMMON = /* glsl */`
uniform sampler3D uLight, uLightDir; uniform vec3 uGridMin, uGridSize;
uniform samplerCube uEnv; uniform sampler2D uNoise,uGround,uShadow; uniform float uTime,uLamp,uRoom,uLit,uWall,uHaze,uUnder;
uniform vec3 uZenith,uWest,uEast,uFloor,uFogA,uFogB,uSun,uSunDir; uniform mat4 uShadowM;
float ground(float x){return texture2D(uGround,vec2(((x+320.)/660.*255.+.5)/256.,.5)).r;}
float hash(float n){return fract(sin(n*91.345)*47453.5453);}
float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
// light of the open sky on a surface facing n
vec3 skyLight(vec3 n){
  float up=n.y*.5+.5, w=n.x*.5+.5;
  vec3 rim=mix(uEast,uWest,w*w);
  return mix(uFloor,mix(rim*.62,uZenith*1.75+rim*.20,up*up),smoothstep(.0,.75,up));
}
void lamps(vec3 p,out vec3 sum,out vec3 dir,out float sky){
  float z=p.z-1., m=abs(z); // same spacing as light.js
  vec3 q=clamp(vec3((p.x-uGridMin.x)/uGridSize.x,(p.y-ground(p.x)-uGridMin.y)/uGridSize.y,.5+.5*sign(z)*m/(m+40.)*(106./66.)),.0,1.);
  vec4 a=texture(uLight,q); vec4 b=texture(uLightDir,q);
  vec3 edge=smoothstep(vec3(0.),vec3(.03),q)*smoothstep(vec3(0.),vec3(.03),1.-q);
  sum=a.rgb*edge.x*edge.z*smoothstep(1.,.9,q.y)*uLamp; dir=b.xyz/max(dot(a.rgb,vec3(.3333)),1e-4); sky=a.a;
}
// direct sun, with the shadows of the buildings and trees (drawn once: the sun stands still)
vec3 sunOn(vec3 p,vec3 n){
  if(uSun.r<.002)return vec3(0.); float k=dot(n,uSunDir); if(k<=0.)return vec3(0.);
  vec3 q=(uShadowM*vec4(p+n*.22,1.)).xyz*.5+.5; vec2 o=.75/vec2(textureSize(uShadow,0)); float z=q.z-.0009;
  float s=step(z,texture2D(uShadow,q.xy+o*vec2(-.5,-1.)).r)+step(z,texture2D(uShadow,q.xy+o*vec2(1.,-.5)).r)+step(z,texture2D(uShadow,q.xy+o*vec2(.5,1.)).r)+step(z,texture2D(uShadow,q.xy+o*vec2(-1.,.5)).r);
  return uSun*k*s*.25;
}
vec3 fogColour(vec3 v){
  float w=max(v.x*.5+.5,0.);
  vec3 c=mix(uFogA,uFogB,pow(w,2.6));
  return c*mix(1.,.55,smoothstep(.0,.5,v.y));
}
vec3 haze(vec3 c,vec3 p){
  vec3 v=p-cameraPosition; float d=length(v);
  float f=1.-exp(-max(d-12.,0.)*.00125*uHaze);
  return mix(c,fogColour(v/d),f);
}
// what a shiny surface sees: the facades either side of the street, or the sky above them
vec3 streetMirror(vec3 p,vec3 r,float blur){
  vec3 sky=textureLod(uEnv,r,blur*7.).rgb;
  float side=r.z<0.?-13.1:(p.x<0.?16.2:18.9), t=(side-p.z)/(abs(r.z)<1e-3?1e-3:r.z);
  float y=p.y+r.y*t, x=p.x+r.x*t;
  float street=ground(x);
  float top=street+(r.z<0.?19.5:16.5);
  float wall=(1.-smoothstep(top-1.-blur*6.,top+blur*6.,y))*(1.-smoothstep(110.,420.,x))*smoothstep(-230.,-120.,x)*smoothstep(-152.,-124.,p.x)*(1.-smoothstep(122.,160.,p.x)); // no facing fronts at the squares
  vec2 cell=vec2(floor(x/2.6),floor((y-street)/3.8));
  vec2 f=vec2(fract(x/2.6),fract((y-street)/3.8));
  float pane=smoothstep(.22,.3,f.x)*smoothstep(.78,.7,f.x)*smoothstep(.2,.28,f.y)*smoothstep(.82,.75,f.y);
  float lit=step(.62,hash2(cell+floor(side)));
  vec3 brick=(vec3(.085,.055,.05)+vec3(.05,.04,.055)*clamp((y-street)/20.,0.,1.))*uWall;
  vec3 c=mix(brick,mix(vec3(.05,.06,.09)*uWall,vec3(.95,.62,.30)*uRoom,mix(lit,.38,smoothstep(.08,.35,blur))*uLamp),mix(pane,.30,smoothstep(.08,.35,blur)));
  float shopX=smoothstep(.10,.16,f.x)*smoothstep(.98,.92,f.x);
  c=mix(c,vec3(.95,.62,.33)*uRoom,uLamp*(1.-smoothstep(3.2,4.4,y-street))*smoothstep(0.,.6,y-street)*mix(shopX,.75,smoothstep(.05,.3,blur)));
  c=mix(vec3(.07,.065,.07)*uWall,c,smoothstep(-.4,.2,y-street));
  return mix(sky,c,wall*.94);
}
`;

const OPAQUE_VERTEX = /* glsl */`
attribute vec4 color;
varying vec3 vP,vN; varying vec4 vC;
#ifdef USE_INSTANCING_COLOR
#endif
void main(){
  vec4 p=vec4(position,1.); vec3 n=normal;
  #ifdef USE_INSTANCING
    p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
  #endif
  p=modelMatrix*p; vP=p.xyz; vN=normalize(mat3(modelMatrix)*n+vec3(0.,1e-6,0.)); vC=color;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;

const OPAQUE_FRAGMENT = /* glsl */`
${COMMON}
varying vec3 vP,vN; varying vec4 vC;
uniform sampler2D uMap,uBumpMap; uniform float uTile,uRough,uBump,uShine,uGlow;
void main(){
  vec3 n=normalize(vN+vec3(0.,1e-6,0.)), v=normalize(cameraPosition-vP);
  float ao=vC.a, rough=uRough; vec3 c=vC.rgb;
  bool flatOn=abs(n.y)>.7;
  vec3 t=flatOn?vec3(1.,0.,0.):normalize(vec3(n.z,0.,-n.x)+1e-5);
  vec2 uv=flatOn?vec2(vP.x,-vP.z):vec2(dot(vP,t),vP.y);
  vec4 broad=texture2D(uNoise,uv/23.);
  #ifdef TEXTURED
    vec2 q=uv/uTile;
    vec3 tex=texture2D(uMap,q).rgb; tex*=tex; // stored about gamma 2
    #ifdef ASHLAR
      tex=mix(vec3(dot(tex,vec3(.3,.6,.1))),tex,.18)*1.12; // the same stone, weathered grey
    #endif
    vec3 b=texture2D(uBumpMap,q).rgb;
    c*=tex*(.72+.56*broad.r);
    vec3 up=flatOn?vec3(0.,0.,-1.):vec3(0.,1.,0.);
    vec2 s=(b.xy-.5)*2.*uBump;
    n=normalize(n+t*s.x+up*s.y);
    ao*=mix(1.,.55+.45*b.z,.6);
    rough=clamp(rough+(.5-b.z)*.25,.08,1.);
  #else
    c*=.86+.28*broad.g;
  #endif
  #ifdef ROAD
    // worn wheel tracks, oil down the middle of each lane, damp patches that pick up the sky
    float lane=vP.x>-134.&&vP.x<146.?abs(abs(vP.z)-2.35):1.;
    c*=1.-.22*smoothstep(.5,.0,lane)*(.5+broad.g);
    c*=1.+.20*smoothstep(.35,.0,abs(lane-.85));
    float damp=smoothstep(.50,.72,broad.b+.25*texture2D(uNoise,uv/5.3).r-.10);
    rough=mix(rough,.30,damp*.8); c*=1.-.38*damp;
    c*=mix(vec3(1.),vec3(.50,.53,.62),uUnder*smoothstep(26.,62.,abs(vP.z))); // inside the map: the side streets darken to the map's own asphalt where they meet it
  #endif
  #ifdef GRASS
    vec4 blades=texture2D(uNoise,uv*vec2(1.9,2.3)), patchy=texture2D(uNoise,uv/3.1);
    c*=(.35+1.3*blades.r)*(.6+.8*patchy.g); c=mix(c,c*vec3(1.9,1.25,.8),smoothstep(.5,.75,patchy.b)*.5);
  #endif
  #ifdef FACADE
    // soot and rain streaks
    float drip=texture2D(uNoise,vec2(uv.x/2.3,uv.y/31.)).g;
    c*=1.-.30*smoothstep(.5,.80,drip)*(.35+.65*broad.r); c*=.80+.40*texture2D(uNoise,uv/9.7+.31).b;
  #endif
  vec3 sum,dir; float sky; lamps(vP+n*.35,sum,dir,sky);
  sky=mix(sky,1.,smoothstep(4.,26.,vP.y-ground(vP.x))*.4);
  float face=max(0.,.22+.78*dot(n,dir));
  vec3 e=skyLight(n)*sky*ao+sum*face*mix(1.,ao,.65)+sunOn(vP,n)*mix(1.,ao,.5);
  vec3 col=c*e;
  float f=pow(clamp(1.-max(dot(n,v),0.),0.,1.),5.);
  vec3 r=reflect(-v,n);
  float k=(uShine+(1.-uShine)*f)*(1.-rough*.78)*(1.-rough*.6);
  col+=streetMirror(vP,r,rough)*k*ao*(.35+.65*sky);
  vec3 h=normalize(v+normalize(dir+1e-4)); float g=mix(180.,8.,sqrt(rough));
  col+=sum/(1.+.55*sum)*pow(max(dot(n,h),0.),g)*(g+2.)*.022*(uShine*2.+f)*length(dir)*(1.-rough*.7);
  col+=vC.rgb*uGlow*max(uLamp,.10);
  gl_FragColor=vec4(haze(col,vP),1.);
}`;

// The street is modelled level from side to side; the real ground tilts, and off King Street it climbs and falls. Inside the map every vertex
// goes up or down with it, after the light has been worked out on the level.
// Buildings move as one piece (g); what lies or stands on the ground, and the feet of their walls, follow it everywhere (b).
const LIFT = (feet) => `uniform sampler2D uLift; uniform vec4 uLiftBox; vec4 lifted(vec4 p){vec4 t=texture2D(uLift,(p.xz-uLiftBox.xy)*uLiftBox.zw);p.y+=${feet ? 'p.y-t.a<1.2?t.b:t.g' : 't.b'};return p;}\n`;
export function followGround(scene) {
  scene.traverse((o) => { const m = o.material; if (!m?.isShaderMaterial || /mat3\(viewMatrix\)/.test(m.vertexShader) || m.vertexShader.includes('lifted(')) return;
    const v = m.vertexShader.replace(/viewMatrix\*(instanceMatrix\*vec4\(position,1\.\)|vec4\(position,1\.\)|p)(?![\w*])/g, 'viewMatrix*lifted($1)'); if (v === m.vertexShader) console.warn('King Street: a part does not follow the ground');
    m.vertexShader = LIFT(m.vertexShader === OPAQUE_VERTEX || /attribute vec4 room/.test(m.vertexShader)) + v; Object.assign(m.uniforms, { uLift: shared.uLift, uLiftBox: shared.uLiftBox }); });
}

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;

export function opaque({ map = null, bump = null, tile = 1, rough = 0.85, shine = 0.04, bumpiness = 1, glow = 0, defines = {}, ...rest } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: OPAQUE_VERTEX, fragmentShader: OPAQUE_FRAGMENT,
    uniforms: {
      ...shared, uMap: { value: map || white }, uBumpMap: { value: bump || white }, uTile: { value: tile },
      uRough: { value: rough }, uShine: { value: shine }, uBump: { value: bumpiness }, uGlow: { value: glow },
    },
    defines: { ...(map ? { TEXTURED: 1 } : {}), ...defines }, ...rest,
  });
}

// ---- windows with rooms behind them -------------------------------------------------------------
// Every pane is one flat rectangle. The shader follows the eye's ray through the glass into an
// imaginary room (box), so shops and flats have depth without any geometry.
export function glassMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */`
      attribute vec4 room; attribute vec3 kind; // room: x, y inside the room's front, its width and height; kind: type, seed, depth
      varying vec3 vP,vN; varying vec4 vR; flat varying vec3 vK;
      void main(){vP=position;vN=normal;vR=room;vK=kind;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vP,vN; varying vec4 vR; flat varying vec3 vK;
      vec3 earthy(float h){ // stock and clothing colours: mostly quiet, now and then a bright one
        vec3 c=h<.2?vec3(.36,.24,.14):h<.36?vec3(.60,.52,.40):h<.50?vec3(.12,.15,.22):h<.62?vec3(.40,.10,.08):h<.74?vec3(.13,.22,.16):h<.86?vec3(.70,.66,.60):h<.94?vec3(.62,.36,.10):vec3(.14,.30,.38);
        return c*(.7+.6*fract(h*37.));
      }
      vec3 goods(vec2 p,float s){ // shelves of small things, each shelf lit from the one above
        float bay=1.15, by=fract(p.x/bay), up=step(.035,by);
        vec2 g=vec2(mix(.10,.24,hash2(floor(vec2(p.x/bay,p.y/.40))+s*3.)),.40), c=floor(p/g), f=fract(p/g);
        float h=hash2(c+s*13.), w=.55+.4*hash2(c+s*7.+3.), tall=.40+.42*hash2(c+s*5.+9.);
        vec3 back=mix(vec3(.23,.145,.085),vec3(.44,.38,.31),step(.6,hash(s*3.1)));
        float on=step(abs(f.x-.5),w*.5)*step(f.y,tall)*step(.10,h);
        vec3 col=mix(back*(.55+.35*f.y),earthy(fract(h*7.3))*(1.12-.5*abs(f.x-.5)),on)*(.62+.75*f.y);
        return mix(back*1.25,col,up*step(.055,f.y));
      }
      void main(){
        vec3 n=normalize(vN), v=normalize(vP-cameraPosition), t=normalize(vec3(n.z,0.,-n.x)+1e-5);
        vec3 d=vec3(dot(v,t),v.y,-dot(v,n)); d.z=max(d.z,.02); if(abs(d.x)<1e-4)d.x=d.x>0.?1e-4:-1e-4; if(abs(d.y)<1e-4)d.y=d.y>0.?1e-4:-1e-4;
        float s=vK.y, W=vR.z, H=vR.w, D=vK.z; bool shop=vK.x>.5;
        vec3 o=vec3(vR.xy,0.);
        vec3 far3=vec3(d.x>0.?W:0.,d.y>0.?H:0.,D);
        vec3 k=(far3-o)/d;
        float m=min(k.x,min(k.y,k.z)); vec3 h=o+d*m;
        float px=fwidth(vR.x)+fwidth(vR.y);
        float r1=hash(s+1.7), r2=hash(s+4.1), r3=hash(s+8.3), r4=hash(s*2.7+.3);
        vec3 col, light; float on;
        if(vK.x>1.5){ // a bar: tables by the window, people at a long counter, bottles lit from behind
          on=1.; light=mix(vec3(.74,.40,.18),vec3(.70,.46,.26),r2);
          vec3 wood=mix(vec3(.20,.105,.055),vec3(.14,.085,.06),r3)*(.8+.4*hash(floor(h.x/.21)+floor(h.z/.21)*3.));
          if(m==k.z){
            col=wood*(.5+.3*smoothstep(0.,3.,h.y));
            float sh=(h.y-1.22)/.46, row=floor(sh), fy=fract(sh);
            if(row>=0.&&row<3.&&fract(h.x/2.6)>.05){ // three shelves of bottles
              float c=floor(h.x/.105), b=hash2(vec2(c,row+s)), fx=abs(fract(h.x/.105)-.5), tall=.55+.3*b;
              vec3 glow=vec3(1.5,.80,.30)*(1.15-.55*fy);
              vec3 glass=b<.3?vec3(.62,.27,.06):b<.5?vec3(.10,.26,.10):b<.68?vec3(.75,.62,.42):b<.84?vec3(.36,.07,.05):vec3(.12,.20,.34);
              col=mix(glow*.55,glass*.75,step(fx,fy<tall*.62?.36:.14)*step(fy,tall)); col=mix(col,wood*.5,step(fy,.06));
            }
            vec2 tv=vec2(fract(h.x/4.3+r1)-.5,h.y-3.12); if(abs(tv.x)<.13&&abs(tv.y)<.32)col=mix(vec3(.02),mix(vec3(.12,.42,.20),vec3(.55,.75,1.),step(.62,hash2(floor(vec2(h.x,h.y)*5.))))*1.1,step(abs(tv.x),.122)*step(abs(tv.y),.285));
          }else if(m==k.y)col=d.y>0.?vec3(.10,.07,.05):wood*1.3;
          else col=h.y<1.2?wood*1.2:mix(vec3(.30,.12,.075),vec3(.24,.10,.065),step(.5,hash2(floor(vec2(h.z/.24+.5*mod(floor(h.y/.08),2.),h.y/.08)))));
          col*=light*(.72+.30*h.z/D);
          for(int i=0;i<3;i++){ // far to near: the counter, a row of hanging lamps, the window tables
            float z=i==0?D-1.6:(i==1?D*.45:.95), tz=z/d.z; vec3 q=o+d*tz; if(tz>=m||q.x<0.||q.x>W||q.y<0.||q.y>H)continue;
            if(i==1){ float x=(fract(q.x/1.45)-.5)*1.45, y=q.y-2.55; if(y>.12&&abs(x)<.012)col=vec3(.02); float r=length(vec2(x,y)); col=mix(col,vec3(6.,3.3,1.2),smoothstep(.12,.09,r)); col+=vec3(.55,.28,.09)*exp(-r*5.); continue; }
            float bay=i==0?.74:1.12, c=floor(q.x/bay), x=(fract(q.x/bay)-.5)*bay, p=hash(c*3.1+s*5.+float(i)*9.), base=i==0?.62:.40;
            x+=(hash(p*41.)-.5)*.14; float y=q.y-base-.12*hash(p*17.);
            float body=y<.62?.20-.05*y:(y<.70?.17-(y-.62)*1.3:0.), head=length(vec2(x,y-.84)/vec2(.092,.125)); vec3 lit=light*(.40+.45*smoothstep(.22,.0,abs(x)));
            if(p>(i==0?.42:.52)){ if(abs(x)<body&&y>0.)col=earthy(fract(p*23.))*lit*.75; if(head<1.)col=mix(vec3(.40,.25,.17),vec3(.09,.055,.04),step(.15,y-.84+.05*sin(p*60.)))*lit; }
            if(i==0){ if(q.y<1.10)col=mix(wood*(.6+.4*step(.08,abs(x))),vec3(.55,.34,.17),step(1.03,q.y))*light; }
            else if(abs(q.y-.76)<.025&&fract(q.x/2.24)<.62)col=vec3(.42,.25,.12)*light; else if(q.y<.76&&abs(fract(q.x/2.24)-.31)<.012)col=vec3(.02);
          }
        }else if(shop){
          on=1.;
          light=mix(vec3(1.15,.70,.36),vec3(1.05,.86,.66),r2)*1.05;
          vec3 paint=r3<.3?vec3(.50,.42,.32):r3<.55?vec3(.20,.24,.20):r3<.75?vec3(.36,.15,.11):vec3(.56,.51,.44);
          if(m==k.z){
            col=h.y<2.40?goods(h.xy+s,s):paint*(.45+.55*smoothstep(H,2.4,h.y))*(1.+1.1*exp(-abs(h.y-2.5)*5.));
            vec2 pic=vec2(fract(h.x/1.9)-.5,h.y-3.05); if(abs(pic.x)<.22&&abs(pic.y)<.26&&H>3.5)col=mix(vec3(.05),earthy(hash(floor(h.x/1.9)+s)),step(abs(pic.x),.19)*step(abs(pic.y),.22));
            // a doorway or a dark picture to break up the wall
            float x=abs(h.x-W*(.25+.5*r1)); if(x<.55&&h.y<2.2)col=vec3(.10,.08,.07);
          }else if(m==k.y){
            if(d.y>0.){ col=vec3(.34,.30,.25);
              vec2 g=vec2(fract(h.x/1.5)-.5,fract(h.z/1.25)-.5); col+=9.*smoothstep(.16,.10,length(g*vec2(1.5,1.25))); }
            else { col=mix(vec3(.34,.22,.13),vec3(.42,.40,.37),step(.5,r4)); col*=.85+.3*hash(floor(h.x/.14)+floor(h.z/1.3)*7.); }
          }else col=(h.y<2.1&&r1>.4)?goods(vec2(h.z,h.y)+s*3.,s+2.):paint*.8;
          col*=light*(1.05-.55*h.z/D)*(.62+.38*h.y/H);
          // window display: a low plinth with figures and boxes, about a metre in
          float z1=.75+.5*r2; float tz=(z1-0.)/d.z; vec3 q=o+d*tz;
          if(tz<m&&q.x>.0&&q.x<W){
            float c=floor(q.x/.9), fx=fract(q.x/.9)-.5, hh=hash(c+s*17.);
            float top=.28;
            if(q.y<top)col=mix(vec3(.55,.42,.30),vec3(.75,.72,.68),r4)*light*(.5+.35*q.y/top);
            else if(hh>.62){ // tailor's dummy
              float y=q.y-top; float body=y<.75?.10+.05*sin(y*4.):(y<1.22?.15+.05*sin((y-.75)*6.2):(y<1.28?.05:0.));
              float head=length(vec2(fx*.9,y-1.42)/vec2(.095,.13));
              if(abs(fx*.9)<body||head<1.)col=mix(earthy(fract(hh*9.)),vec3(.60,.50,.42),step(1.26,y))*light*(1.05-2.4*abs(fx*.9)*step(y,1.26));
            }else if(hh>.30){ float hgt=.25+.6*hash(c+s*5.); if(abs(fx)<.30&&q.y<top+hgt)col=earthy(fract(hh*5.+.1))*light*(.75+.35*smoothstep(.3,.0,abs(fx))); }
          }
        }else{
          on=step(1.-uLit,r1); float cool=step(.86,r2);
          light=mix(vec3(1.12,.66,.30),vec3(.80,.86,.95),cool)*mix(.55,1.25,r3);
          vec3 paint=mix(vec3(.62,.50,.36),mix(vec3(.50,.36,.27),vec3(.42,.45,.42),step(.6,r4)),.6);
          if(m==k.z){ col=paint; vec2 q=h.xy-vec2(W*(.3+.4*r3),1.75);
            if(abs(q.x)<.42&&abs(q.y)<.32)col=vec3(.16,.13,.12)+.25*r2; // picture
            if(h.y<.95&&abs(h.x-W*.5)<.9)col=vec3(.17,.10,.07); }
          else if(m==k.y)col=d.y>0.?vec3(.80,.74,.66)+7.*smoothstep(.22,.14,length(h.xz-vec2(W*.5,D*.42))):vec3(.24,.15,.09);
          else col=paint*.82;
          col*=light*(1.-.35*h.z/D);
          col=mix(vec3(.020,.020,.028),col,on);
          // blind part way down, or drapes at the sides
          float drop=H-.15-(r4>.55?(.25+1.3*r2):.0), wv=.5+.5*sin(vR.x*52.);
          vec3 cloth=mix(vec3(.62,.52,.40),vec3(.75,.72,.68),r3);
          vec3 back=mix(vec3(.05,.05,.065),light*cloth*.62,on);
          if(vR.y>drop)col=back*(.86+.14*mix(.5,wv,smoothstep(.06,.02,px)));
          else if(r4<.42){ float e=min(vR.x,W-vR.x)-.30; if(e<.42)col=back*(.55+.55*mix(.5,.5+.5*sin(vR.x*34.),smoothstep(.09,.03,px))); }
        }
        float cs=clamp(dot(-v,n),0.,1.), F=.055+.9*pow(clamp(1.-cs,0.,1.),5.);
        vec3 wob=n+.006*vec3(sin(vP.y*2.3+s*9.),sin(vP.x*1.7+s*5.),0.);
        vec3 rf=streetMirror(vP,reflect(v,normalize(wob)),.12);
        col=col*(shop?1.12:.86)*uRoom*(1.-F)+rf*F*1.15;
        gl_FragColor=vec4(haze(col,vP),1.);
      }`,
  });
}

// ---- the sky ------------------------------------------------------------------------------------
export const SKY = /* glsl */`
uniform vec3 uSky[11];
vec3 skyDome(vec3 d){
  float y=max(d.y,0.), w=clamp(dot(normalize(vec2(d.x,d.z)+1e-5),vec2(1.,.06))*.5+.5,0.,1.); // below 0, pow() gives NaN on iPhones: black sky, and black in everything that reflects it
  vec3 top=mix(uSky[0],uSky[1],w);
  vec3 mid=mix(uSky[2],uSky[3],w*w);
  vec3 low=mix(uSky[4],uSky[5],pow(w,2.8));
  vec3 c=mix(low,mid,smoothstep(.0,.26,y)); c=mix(c,top,smoothstep(.16,.75,y));
  c+=uSky[6]*pow(w,26.)*exp(-y*13.);
  if(d.y>.004){
    // mackerel cloud: a high rippled sheet, lit from below by the sun that has just set
    vec2 p=d.xz/(d.y+.10)*.95; p.x-=uTime*.0016;
    vec4 a=texture2D(uNoise,p*.055), b=texture2D(uNoise,p*vec2(.30,.115)+a.xy*.16), e=texture2D(uNoise,p*vec2(.92,.36)+a.yz*.2);
    float sheet=smoothstep(.36,.60,a.g*.62+a.b*.42);
    float rip=smoothstep(.36,.64,b.b*.55+e.b*.45);
    float cover=sheet*(.22+.78*rip)*smoothstep(.02,.12,d.y);
    vec3 lit=mix(uSky[7],uSky[8],pow(w,1.35)*(1.-.45*smoothstep(.35,.95,y)));
    lit=mix(lit*.30,lit,rip*.75+.25*e.g);
    c=mix(c,lit,cover*.88);
    // a few low grey clouds in shadow
    vec2 q=d.xz/(d.y+.22)*.8; q.x-=uTime*.003;
    vec4 g=texture2D(uNoise,q*.12+.37), f=texture2D(uNoise,q*.55);
    float lump=smoothstep(.60,.70,g.g*.8+f.r*.26)*smoothstep(.03,.10,d.y);
    vec3 grey=mix(uSky[9],uSky[10],w)*(.8+.5*f.g);
    c=mix(c,grey,lump*.86);
  }
  return c;
}`;
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared }, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
    fragmentShader: `${COMMON}${SKY} varying vec3 vD; void main(){vec3 d=normalize(vD);vec3 c=skyDome(d);
      c=mix(fogColour(normalize(vec3(d.x,0.,d.z))),c,smoothstep(-.01,.05,d.y));
      c=mix(c,uFloor*vec3(.34,.42,.22),uUnder*(1.-smoothstep(-.02,.0,d.y))); // inside the map: ground, so the edges of leaves seen from above don't shine
      gl_FragColor=vec4(c,1.);}`,
  });
}

// ---- the city beyond the block ------------------------------------------------------------------
export function farMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: `attribute vec4 wall; varying vec3 vP,vN; varying vec4 vW; void main(){vP=position;vN=normal;vW=wall;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vP,vN; varying vec4 vW; // metres along the wall, metres up, building seed, wall length
      void main(){
        vec3 n=normalize(vN); float s=floor(vW.z+.5);
        vec3 brick=mix(vec3(.21,.095,.065),mix(vec3(.30,.26,.21),vec3(.20,.18,.18),step(.75,hash(s+2.))),step(.45,hash(s)));
        vec3 sum,dir; float sky; lamps(vP,sum,dir,sky);
        float inside=step(-288.,vP.x)*step(vP.x,330.)*step(abs(vP.z),62.);
        sky=mix(.55+.45*smoothstep(0.,22.,vW.y),sky,inside);
        vec3 c=brick*(skyLight(n)*sky+sum*inside*max(0.,.3+.7*dot(n,dir)));
        if(abs(n.y)<.5){
          c+=brick*vec3(1.,.62,.3)*.30*exp(-vW.y*.32); // light from the street
          float bay=2.7+hash(s+5.)*.9, fl=3.5; float cnt=max(1.,floor(vW.w/bay)); bay=vW.w/cnt;
          vec2 g=vec2(vW.x/bay,(vW.y-.4)/fl), id=floor(g), f=fract(g);
          vec2 e=fwidth(g)*.75+.012; float wide=.24+.12*hash(s+7.);
          float pane=smoothstep(wide+e.x,wide-e.x,abs(f.x-.5))*smoothstep(.29+e.y,.29-e.y,abs(f.y-.52))*step(.5,g.y);
          float h=hash2(id+s*3.7), lit=step(.63,h);
          vec3 warm=mix(vec3(1.05,.60,.26),vec3(.85,.80,.72),step(.88,h))*(.35+.85*hash(h*77.));
          vec3 v=normalize(vP-cameraPosition), r=reflect(v,n);
          vec3 glass=textureLod(uEnv,vec3(r.x,abs(r.y),r.z),2.).rgb*(.10+.5*pow(clamp(1.-abs(dot(v,n)),0.,1.),4.))+.012;
          c=mix(c,mix(glass,warm,lit),pane);
        }
        gl_FragColor=vec4(haze(c,vP),1.);
      }`,
  });
}
