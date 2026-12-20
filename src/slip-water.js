// Local wave pilot. The CHS series remains the mean water level.
// Clip the existing tidal triangles, not a second sheet over the harbour.
import {plazaUV,plazaXZ} from './market-plaza.js';

const bounds=[[-118,-14],[8,54]];
export const slipCentre=plazaXZ(-66,31);
const step=.625;
const grey=[204,204,204];

// Split a convex polygon at a grid line. Intersections belong to both halves.
function cut(poly,k,t){
  const low=[],high=[];
  let a=poly[poly.length-1];
  for(const p of poly){
    if((a[k]-t)*(p[k]-t)<0){
      const q=[t,t],j=1-k;
      q[j]=a[j]+(p[j]-a[j])*(t-a[k])/(p[k]-a[k]);
      low.push(q);high.push(q);
    }
    if(p[k]<=t)low.push(p);
    if(p[k]>=t)high.push(p);
    a=p;
  }
  return [low,high];
}
function strips(poly,k,emit){
  const values=poly.map(p=>p[k]),max=Math.max(...values);
  for(let i=Math.floor(Math.min(...values)/step)+1;i*step<max;i++){
    const [part,rest]=cut(poly,k,i*step);
    if(part.length>=3)emit(part);
    poly=rest;
  }
  if(poly.length>=3)emit(poly);
}
function distanceToWalls(levels){
  const edges=[];
  for(const {name,pts} of levels||[]){
    if(name!=='Market Square east'&&name!=='Pugsley wharf')continue;
    pts.forEach(([x,z],i)=>{
      const [a,b]=pts[(i+1)%pts.length],dx=a-x,dz=b-z;
      if(dx||dz)edges.push([x,z,dx,dz,1/(dx*dx+dz*dz)]);
    });
  }
  return (x,z)=>{
    let d=64;
    for(const [a,b,dx,dz,inv] of edges){
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)*inv));
      d=Math.min(d,(x-a-t*dx)**2+(z-b-t*dz)**2);
    }
    return Math.sqrt(d);
  };
}

// During static mesh construction, normally in the map worker. Store bed height and quay distance in existing colour bytes.
export function splitSlip(outer,tris,sea,near,far,ground,y){
  const local=outer.map(p=>plazaUV(p.x,p.y));
  const distance=distanceToWalls(ground.levels);
  // Share grid intersections, including those generated independently
  // along the boundaries of adjacent source triangles.
  const shared=new Map();
  function add(builder,poly){
    if(poly.length<3)return;
    const ids=poly.map(([u,v])=>{
      const [x,z]=plazaXZ(u,v);
      if(builder!==near)return builder.vert(x,y,z,grey);
      const key=Math.round(u*1e5)*1e7+Math.round(v*1e5);
      if(shared.has(key))return shared.get(key);
      // signed centimetres offset by 100 m, then a distance in 1/30 metres
      const bed=Math.max(0,Math.min(65535,Math.round(10000+100*ground.heightAt(x,z))));
      const id=builder.vert(x,y,z,[bed>>8,bed&255,Math.round(distance(x,z)*30)]);
      shared.set(key,id);
      return id;
    });
    for(let j=2;j<ids.length;j++){
      if(ids[0]!==ids[j-1]&&ids[0]!==ids[j]&&ids[j-1]!==ids[j])builder.tri(ids[0],ids[j-1],ids[j]);
    }
  }
  const base=sea.nv;
  for(const p of outer)sea.vert(p.x,y,p.y,grey);
  for(const [i,j,k] of tris){
    let poly=[local[i],local[j],local[k]];
    if(bounds.some(([l,h],axis)=>poly.every(p=>p[axis]<=l)||poly.every(p=>p[axis]>=h))){
      sea.tri(base+i,base+j,base+k);continue;
    }
    for(const [axis,[l,h]] of bounds.entries()){
      const [left,inside]=cut(poly,axis,l);
      const [middle,right]=cut(inside,axis,h);
      add(sea,left);add(sea,right);poly=middle;
      if(poly.length<3)break;
    }
    if(poly.length<3)continue;
    add(far,poly);
    strips(poly,0,row=>strips(row,1,cell=>add(near,cell)));
  }
}

// Relative wind forcing, for visual scenarios only.
export const slipStrength={value:.38};
export const waveLayer={
  choices:{Calm:.38,Windy:.84,Rough:1.42},
  choose(label){
    if(Object.hasOwn(this.choices,label))slipStrength.value=this.choices[label];
  },
  selected(){return Object.keys(this.choices).find(k=>this.choices[k]===slipStrength.value);},
  id:'slipWaves',label:'Market Slip waves',icon:'🌊',swatch:'#338993',setting:true,
  enabled:true,isOn(){return this.enabled;},
  setVisible(on){this.enabled=on;},
  note(){return this.enabled?'Simulated waves over the predicted tide':'Flat surface at the predicted tide';}
};

// Separate the independent animation clock from the scrubbed tide clock.
export const waterline={value:0};
export const slipMotion={value:0};
export function updateSlip(world,camera,enabled){
  const [x,z]=slipCentre;
  const d=Math.hypot(camera.x-x,camera.z-z,camera.y);
  const near=!!enabled&&waveLayer.enabled&&d<340;
  if(world.slipMesh)world.slipMesh.visible=near;
  if(world.slipFlat)world.slipFlat.visible=!near;
  slipMotion.value=near?1:0;
}

// Metres, seconds. Three short wind waves and a weaker returning component.
// k=2*pi/wavelength, angular speed approximated by sqrt(g*k).
export const waveFunctions=/* glsl */`
  uniform float slipStrength;
  vec2 slipUV(vec2 p){
    vec2 q=p+vec2(347.4,305.8);
    return vec2(4.*q.x-q.y,q.x+4.*q.y)*.242535625;
  }
  float slipFade(vec2 uv,vec3 eye){
    vec2 edge=min(uv-vec2(-118.,8.),vec2(-14.,54.)-uv);
    return smoothstep(0.,10.,edge.x)*smoothstep(0.,5.,edge.y)
      *(1.-smoothstep(145.,275.,length(eye)));
  }
  vec4 slipPhase(vec2 p,float t){
    return vec4(dot(p,vec2(.68,.17)),dot(p,vec2(1.08,-.53)),
      dot(p,vec2(.53,1.69)),dot(p,vec2(-.68,.17)))
      -vec4(2.62,3.44,4.17,2.62)*t+vec4(0.,2.,4.,1.4);
  }
  vec4 slipAmplitude(vec2 p){
    float inlet=smoothstep(-88.,-32.,p.x);
    // Sheltered head of slip. A reflected train weakens toward the mouth.
    float rebound=smoothstep(-60.,-29.,p.x);
    return slipStrength*vec4(.109-.045*inlet,.044,.024*slipStrength,.041*rebound);
  }
`;
export const slipVertex=/* glsl */`
  vec2 local=slipUV(vLookPos.xz);
  float fade=slipFade(local,cameraPosition-vLookPos);
  float bed=dot(color.rg,vec2(652.8,2.55))-100.;
  float wall=color.b*8.5;
  vec4 phase=slipPhase(local,lookT);
  vec4 amp=slipAmplitude(local)*fade;
  vec4 slope=cos(phase)*amp;
  vec2 gradient=vec2(dot(slope,vec4(.68,1.08,.53,-.68)),dot(slope,vec4(.17,-.53,1.69,.17)));
  float rise=dot(sin(phase),amp);
  // A little horizontal orbital motion offshore. Pin the surveyed edges.
  float freeWater=smoothstep(.35,2.,vLookPos.y-bed)*smoothstep(.2,1.8,wall);
  vec2 drift=.42*freeWater*vec2(dot(slope,vec4(.998,.76,.52,-.88)),dot(slope,vec4(0.,-.65,.86,.47)));
  transformed+=vec3(drift.x,rise,drift.y);
  vLookPos=(modelMatrix*vec4(transformed,1.)).xyz;
  vSlip=vec4(vLookPos.y-bed,wall,fade,rise);
  vGradient=vec2(4.*gradient.x+gradient.y,4.*gradient.y-gradient.x)*.242535625;
`;
export const slipNormal=/* glsl */`
  // Short ripples move across the longer crests. Fade with
  // distance before their wavelengths become smaller than a pixel.
  vec2 micro=texture2D(grainMap,p*vec2(.054,.23)+vec2(.063,-.076)*lookT).gb
            +texture2D(grainMap,p*vec2(.12,.48)-vec2(.03,.054)*lookT).bg-1.;
  float detail=1.-smoothstep(22.,92.,length(cameraPosition-vLookPos));
  vec3 surface=normalize(vec3(-vGradient.x,1.,-vGradient.y)
    +vec3(micro.x,0.,micro.y)*vec3(.17,0.,.30)*detail*slipStrength
    +vec3(rip,0.,chop-.5)*.09*slipStrength);
  n=normalize(mix(n,surface,vSlip.z));
`;
export const slipFoam=/* glsl */`
  float depth=vSlip.x;
  float wall=vSlip.y;
  float grain=texture2D(grainMap,p*.26+vec2(.022,-.017)*lookT+rip*.026).g;
  float crest=smoothstep(-.018,.112,vSlip.w/slipStrength);
  float impact=smoothstep(.23,.88,crest)*slipStrength;
  float contact=min(depth,wall*.72)+(.5-grain)*.22;
  float wash=1.-smoothstep(.01,.09+.38*impact,contact);
  float froth=smoothstep(.38,.78,grain+.23*crest+.09*rip);
  // Siltier shallows, broken reflections on grazing faces.
  float shallow=1.-smoothstep(.12,2.5,depth);
  vec3 body=mix(vec3(.013,.062,.061),vec3(.094,.128,.085),shallow*.72+.24*bank);
  body*=(.81+.22*crest+.15*rip)*(1.-.89*night);
  vec3 env=mix(vec3(.33,.43,.48),vec3(.11,.23,.34),clamp(ray.y,0.,1.))*(1.-.91*night);
  if(slipMirror>0.){
    vec4 proj=slipProject*vec4(vLookPos.x,waterline,vLookPos.z,1.);
    vec2 st=.5+.5*proj.xy/max(.001,proj.w);
    st+=vec2(dot(n.xz,vec2(view.z,-view.x))*.095,dot(n.xz,view.xz)*.24)
      *smoothstep(.05,1.2,wall);
    vec2 border=min(st,1.-st);
    float valid=smoothstep(.0,.065,min(border.x,border.y))*step(.001,proj.w);
    env=mix(env,texture2D(slipMap,st).rgb,valid*slipMirror*.94);
  }
  float fresnel=.072+.71*pow(1.-clamp(dot(view,n),0.,1.),4.);
  vec3 slipColor=mix(body,env,fresnel);
  slipColor+=vec3(1.,.89,.7)*pow(max(0.,dot(ray,sunDir)),145.)*.83*(1.-night);
  slipColor=mix(slipColor,vec3(.64,.71,.65)*(1.-.85*night),wash*froth*min(.88,.12+.58*impact));
  diffuseColor.rgb=mix(diffuseColor.rgb,slipColor,vSlip.z);
`;

// Tint only the intertidal strip on existing stone and concrete. Use the
// same phases as the surface. A broader dark band lingers above the wash.
export function wetStone(material,clock){
  const previous=material.onBeforeCompile;
  const key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'|slip-stone';
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer);
    Object.assign(shader.uniforms,{slipClock:clock,waterline,slipMotion,slipStrength});
    shader.vertexShader='varying vec3 slipStone;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',
      'slipStone=(modelMatrix*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
    shader.fragmentShader='varying vec3 slipStone; uniform float slipClock,waterline,slipMotion;\n'
      +waveFunctions+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 slipP=slipUV(slipStone.xz);
        float wetFade=slipMotion*slipFade(slipP,cameraPosition-slipStone);
        float above=slipStone.y-waterline;
        if(wetFade>0. && above<.85){
          vec4 phase=slipPhase(slipP,slipClock);
          vec4 amp=slipAmplitude(slipP)*wetFade;
          float surge=dot(sin(phase),amp);
          // Estimate recent high water at this point as the crest recedes.
          vec4 lag=vec4(2.62,3.44,4.17,2.62)*.38;
          float recent=max(surge,max(dot(sin(phase+lag),amp)-.014,
                                      dot(sin(phase+2.*lag),amp)-.035));
          float wet=1.-smoothstep(.0,.10+.09*slipStrength,above-recent);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.38,.50,.56),wet*wetFade);
          diffuseColor.rgb+=vec3(.08,.105,.105)*wetFade*(1.-smoothstep(.0,.085,abs(above-surge)));
        }
      `);
  };
  return material;
}
