import {wetStone} from './slip-water.js';
import {lookTime} from './look.js';
// Local materials for Market Slip. Seeded art, generated once per session.
import * as THREE from 'three';
import {onGround} from './ground.js';

export function sequence(seed) {
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function texture(ctx){
  const map=new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  return map;
}
function canvas(w,h){
  const el=document.createElement('canvas');
  el.width=w; el.height=h;
  return el.getContext('2d');
}

// Four 256px cells. The rim keeps mip filtering away from neighbouring cells.
let planting;
function gardenMap(){
  const c=canvas(512,512),rand=sequence(97);
  const grey=n=>'rgb('+n+','+n+','+n+')';
  function leaf(x,y,r,col){
    c.fillStyle=grey(col);
    c.beginPath(); c.ellipse(x,y,r,r*.52,rand()*3.14,0,6.29); c.fill();
  }
  // Overlapping branch tips. Leave irregular sky holes between clusters.
  for(let tile=0;tile<2;tile++){
    c.save(); c.translate(tile*256,0);
    for(let i=0;i<104;i++){
      const t=rand()*6.28,d=Math.sqrt(rand());
      const x=128+Math.cos(t)*d*92,y=128+Math.sin(t)*d*91;
      const size=11+rand()*13;
      leaf(x,y,size,144+rand()*40);
      for(let j=0;j<26;j++){
        const a=rand()*6.28,r=rand()*size;
        leaf(x+r*Math.sin(a),y+r*Math.cos(a),3+rand()*4,185+rand()*70);
      }
    }
    c.restore();
  }
  c.save(); c.translate(0,256);
  for(let i=0;i<245;i++){
    const x=70+rand()*116,dx=(rand()-.5)*106,tip=24+rand()*114+Math.abs(dx)*.6;
    c.fillStyle=grey(164+rand()*91);
    c.beginPath(); c.moveTo(x-4,245); c.quadraticCurveTo(x-5,tip+8,x+dx,tip);
    c.quadraticCurveTo(x+5,tip+24,x+4,245); c.fill();
    if(i%7===0) leaf(x+dx,tip,6,252);
  }
  c.restore();
  // Mineral speckles, broad colour seams, hairline fractures.
  c.fillStyle='#dedcd8'; c.fillRect(256,256,256,256);
  const data=c.getImageData(256,256,256,256);
  for(let y=0;y<256;y++) for(let x=0;x<256;x++){
    const t=x*.13+y*.21+2*Math.sin(x*.04)+.8*Math.cos(y*.13);
    const l=206+14*Math.sin(t)+10*Math.cos(x*.08-y*.14)+80*(rand()-.5)-(rand()<.045?72:0);
    const i=(y*256+x)*4;
    data.data[i]=l; data.data[i+1]=l; data.data[i+2]=l-3;
  }
  c.putImageData(data,256,256);
  return texture(c);
}

// The leaf and stone art is drawn once (~50 ms on a desktop) and its shader
// compiled. warmPlanting does both behind the loading screen, so Market Square
// coming into view does not stall a frame.
function plantingMaterial(){
  if(!planting){
    planting=new THREE.MeshLambertMaterial({
      map:gardenMap(),alphaTest:.40,vertexColors:true,side:THREE.DoubleSide
    });
    // Back faces of translucent foliage receive the same light as the front.
    planting.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        if(vMapUv.x<.5 || vMapUv.y>.5) normal*=faceDirection;`);
    };
    wetStone(planting,lookTime);
  }
  return planting;
}

export function warmPlanting(renderer,camera,scene){
  const material=plantingMaterial();
  renderer.initTexture(material.map);
  const probe=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  try { renderer.compile(probe,camera,scene); } finally { probe.geometry.dispose(); }
}

export function plantingMesh(builder){
  plantingMaterial();
  const g=builder.toGeometry();
  g.setAttribute('uv',g.getAttribute('kitUv'));
  g.deleteAttribute('kitUv'); g.deleteAttribute('kitTile');
  g.computeVertexNormals();
  // Leaf normals point up across crossed cards so the sun lights a whole crown.
  const uv=g.attributes.uv,n=g.attributes.normal;
  for(let i=0;i<uv.count;i++) if(uv.getX(i)<.5 || uv.getY(i)>.5) n.setXYZ(i,0,1,0);
  const mesh=new THREE.Mesh(g,planting);
  mesh.name='Market Slip planting and stone';
  return mesh;
}

// A course of concrete panels for every quay wall on the harbour. The texture is pinned to WORLD
// heights, not to each deck, so the tide marks sit at the same level on every wharf, as they do in
// the real harbour: v = (y - QUAY_FOOT) / QUAY_SPAN, from 6 m below mean water to 10 m above it
// (32 px a metre). Above the high-water line (QUAY_HW) the concrete is dry and pale; below it,
// a splash zone, a band of weed and wet, darker concrete down to the water. The tide only changes
// how much of the wall shows (world.setTide moves the wall's foot and its v together).
export const QUAY_FOOT=-6, QUAY_SPAN=16, QUAY_HW=3.4;
export const quayV=y=>(y-QUAY_FOOT)/QUAY_SPAN;
let quay;
export function quayMaterial(){
  if(quay) return quay;
  const c=canvas(512,512),random=sequence(1923);
  const data=c.createImageData(512,512);
  const px=512/QUAY_SPAN, top=QUAY_FOOT+QUAY_SPAN;
  const hw=(top-QUAY_HW)*px; // canvas row of the high-water line
  let streak=0;
  for(let x=0;x<512;x++){
    streak=.88*streak+random()-.5;
    const seam=x%128,run=seam<9?1-seam/9:0;
    const damp=hw+5*Math.sin(.08*x)+2*Math.sin(.49*x)+random()*6;
    for(let y=0;y<512;y++){
      const splash=Math.min(1,Math.max(0,(y-damp)/64));
      const algae=Math.exp(-Math.abs(y-damp-36)*.041);
      // rust and drip streaks running down from the dry wall into the splash zone
      let lum=150+streak*(5+13*Math.exp(-Math.max(0,y-damp+90)/60))+(random()-.5)*27+4*Math.sin(x*.69+y*.02);
      lum+=Math.floor(x/128)%2?5:-4;
      lum-=splash*65+algae*18+run*20*(1-splash);
      if(seam<2||y%64===0) lum*=.59;
      if(seam===2||y%64===1) lum+=12;
      const i=4*(512*y+x);
      data.data[i]=lum+7-14*splash;
      data.data[i+1]=lum+algae*13;
      data.data[i+2]=lum-8-algae*13;
      data.data[i+3]=255;
    }
  }
  c.putImageData(data,0,0);
  // tie-rod plates in the dry wall
  for(let x=15;x<512;x+=32) for(let y=Math.round(hw)-32*5;y<hw-16;y+=32){
    if(y<0) continue;
    c.fillStyle='#453e37'; c.beginPath(); c.arc(x,y,1.65,0,6.29); c.fill();
  }
  const map=texture(c);
  map.wrapS=THREE.RepeatWrapping;
  quay=onGround(new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide}),.001);
  return wetStone(quay,lookTime);
}
