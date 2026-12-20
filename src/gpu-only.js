import * as THREE from 'three';
// Keep big, never-changing geometry only on the graphics chip. Three.js keeps a copy of every
// vertex array in the page after handing it to the GPU; for the ground, parks, roads and property
// lines (about 150 MB) nothing ever reads it again. iPhones close a page that holds too much
// memory ("A problem repeatedly occurred"), so these copies are dropped once uploaded.

function release() {
  this.array = new this.array.constructor(0); // same type, no data (count, item size kept)
}

/**
 * Drop geometry's arrays from the page once the GPU has them, except the attributes named in
 * keep (e.g. 'position' and 'index' for meshes the app still ray-casts against).
 */
export function gpuOnly(geometry, keep = []) {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere(); // culling needs it later
  for (const [name, a] of Object.entries(geometry.attributes)) if (!keep.includes(name)) a.onUpload(release);
  if (geometry.index && !keep.includes('index')) geometry.index.onUpload(release);
  return geometry;
}

// Nothing is drawn while the loading screen is up, so geometry made behind it would sit in the
// page's memory (twice, with the GPU's copy) until the first frame. uploadNow sends a batch of new
// meshes to the graphics chip at once, by drawing them into a 1x1 target, so gpuOnly can let go.
let upScene = null; let upCam = null; let upTarget = null;
export function uploadNow(renderer, meshes) {
  if (!renderer || !meshes.length) return;
  upScene ||= new THREE.Scene();
  upCam ||= new THREE.OrthographicCamera();
  upTarget ||= new THREE.WebGLRenderTarget(1, 1, { stencilBuffer: true });
  const was = meshes.map((m) => [m.parent, m.frustumCulled, m.visible]);
  for (const m of meshes) { upScene.add(m); m.frustumCulled = false; m.visible = true; }
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(upTarget);
  renderer.render(upScene, upCam);
  renderer.setRenderTarget(prev);
  meshes.forEach((m, i) => {
    upScene.remove(m);
    const [parent, culled, visible] = was[i];
    if (parent && parent !== upScene) parent.add(m);
    m.frustumCulled = culled;
    m.visible = visible;
  });
}
