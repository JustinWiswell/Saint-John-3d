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
