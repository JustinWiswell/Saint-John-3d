import {BufferGeometry,Float32BufferAttribute,Mesh,MeshBasicMaterial,Uint8BufferAttribute} from 'three';
import {grainTexture} from './look.js';

// Reuse the existing noise texture. The only fragments running this shader
// are the exposed stone between the raised joints, arches and window trim.
function stoneWash(){
  const mat=new MeshBasicMaterial({color:0x392f21,transparent:true,depthWrite:false});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.stoneGrain={value:grainTexture()};
    shader.vertexShader='varying vec2 stoneUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nstoneUV=uv;');
    shader.fragmentShader='varying vec2 stoneUV; uniform sampler2D stoneGrain;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
      #include <color_fragment>
      // Coordinates are in bays horizontally and metres above grade vertically.
      float u=stoneUV.x*15.;
      float y=stoneUV.y*17.7-.7;
      vec2 p=vec2(u*3.35,y);
      float cloud=texture2D(stoneGrain,p/13.).b;
      float grit=texture2D(stoneGrain,p/3.7).g;
      float streak=texture2D(stoneGrain,p/vec2(4.7,32.)+cloud*.012).b;
      float course=floor((y-.74)/.49);
      vec2 block=vec2(floor((p.x+.66*mod(course,2.))/1.4),course);
      float shade=fract(sin(dot(block,vec2(35.17,28.52)))*1256.);
      float sill=1.-smoothstep(.01,.11,abs(abs(fract(u)-.5)-.28));
      vec4 below=vec4(16.,6.22,12.2,6.82)-y;
      vec4 stain=step(vec4(0.),below)*(1.-smoothstep(vec4(0.),vec4(2.1,1.65,1.2,1.1),below));
      float runoff=dot(stain,vec4(1.,1.,sill,sill));
      float damp=(1.-smoothstep(.15,1.7,y))*(.12+.18*cloud);
      diffuseColor.a=clamp(.065+.24*(cloud-.5)+.22*(grit-.5)
        +.11*(shade-.5)*(1.-step(5.5,y))+damp
        +runoff*(.045+.37*streak*streak),0.,.55);
      `);
  };
  mat.customProgramCacheKey=()=> 'king-sandstone';
  return mat;
}

let weather,glazing;
export function finishPanel(b,type,corners,values){
  const group=(b.finishes??={})[type]??={positions:[],values:[],indices:[]};
  const k=group.positions.length/3;
  group.positions.push(...corners.flat());
  group.values.push(...values);
  group.indices.push(k,k+1,k+2,k,k+2,k+3);
}

export function attachFinishes(parent,finishes){
  for(const [type,{positions,values,indices}] of Object.entries(finishes)){
    const g=new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(positions,3));
    g.setIndex(indices);
    let mat;
    if(type==='stone'){
      g.setAttribute('uv',new Float32BufferAttribute(values,2));
      mat=weather??=stoneWash();
    }else{
      // One outward face per side. From the road a single pane tints the
      // view, while the far truss and the metal deck remain fully opaque.
      g.setAttribute('color',new Uint8BufferAttribute(values,3,true));
      mat=glazing??=new MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.39,depthWrite:false});
    }
    const mesh=new Mesh(g,mat);
    mesh.name='King corner '+type;
    mesh.renderOrder=type==='stone'?1:2;
    parent.add(mesh);
  }
}
