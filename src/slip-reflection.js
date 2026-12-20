// Cached planar view. Only architecture, shore, lights and sky opt in.
// The water and overlays never render into their own reflection.
import {Matrix4,PerspectiveCamera,Vector3,WebGLRenderTarget} from 'three';
import {slipCentre,slipMotion,waterline} from './slip-water.js';

export const mirrorLayer=18;
export const mirrorUniforms={
  slipMap:{value:null}, slipProject:{value:new Matrix4()}, slipMirror:{value:0}
};
const mirror=new PerspectiveCamera(),direction=new Vector3();
const last=new Vector3(),forward=new Vector3();
let target,stamp=-Infinity,tide,aspect,fov;

export function reflectSlip(renderer,scene,camera,now=performance.now()){
  const eye=camera.position,h=waterline.value;
  const [x,z]=slipCentre;
  const distance=Math.hypot(eye.x-x,eye.z-z,eye.y-h);
  mirrorUniforms.slipMirror.value=0;
  if(!slipMotion.value || distance>155 || eye.y<=h || eye.y-h>58)return;
  camera.getWorldDirection(direction);
  const shift=eye.distanceToSquared(last),alignment=direction.dot(forward);
  const changed=shift>.04 || alignment<.9998 || tide!==h || aspect!==camera.aspect || fov!==camera.fov;
  // Reproject between updates. Discard stale imagery during abrupt transitions.
  if(now-stamp>=180 && (changed || now-stamp>1800)){
    target??=new WebGLRenderTarget(320,192);
    mirror.layers.set(mirrorLayer);
    mirror.position.copy(eye);mirror.position.y=2*h-eye.y;
    mirror.up.copy(camera.up);mirror.up.y*=-1;
    forward.copy(direction);
    direction.y*=-1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.fov=Math.min(125,camera.fov*1.25);
    mirror.aspect=camera.aspect;mirror.near=.1;mirror.far=230;
    mirror.updateProjectionMatrix();
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      renderer.render(scene,mirror);
    } finally {renderer.setRenderTarget(previous);}
    mirrorUniforms.slipProject.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    mirrorUniforms.slipMap.value=target.texture;
    last.copy(eye);tide=h;aspect=camera.aspect;fov=camera.fov;stamp=now;
  }else if(!target || shift>100 || alignment<.9 || Math.abs(tide-h)>.2)return;
  mirrorUniforms.slipMirror.value=Math.min(1,(155-distance)/50,(58-eye.y+h)/24);
}
