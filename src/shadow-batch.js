// Consolidation is bounded so one compaction step cannot grow with an entire city block.
export const MAX_SHADOW_VERTICES = 65535;
export const MAX_SHADOW_INDICES = 196608;

// Geometry is indexed, position-only, in world coordinates. Keep the original triangle order.
export function shadowBatchEnd(pieces, start) {
  let vertices = 0, indices = 0, end = start;
  while (end < pieces.length) {
    const g = pieces[end].geometry;
    const v = g.attributes.position.count, i = g.index.count;
    if (end > start && (vertices + v > MAX_SHADOW_VERTICES || indices + i > MAX_SHADOW_INDICES)) break;
    vertices += v; indices += i; end++;
  }
  return end;
}

export function joinShadowGeometry(pieces, THREE) {
  if (pieces.length < 2) return null;
  let vertices = 0, indices = 0;
  for (const mesh of pieces) {
    vertices += mesh.geometry.attributes.position.count;
    indices += mesh.geometry.index.count;
  }
  if (vertices > MAX_SHADOW_VERTICES || indices > MAX_SHADOW_INDICES) return null;
  const pos = new Float32Array(vertices * 3);
  const idx = new Uint16Array(indices);
  let v = 0, i = 0;
  for (const mesh of pieces) {
    const g = mesh.geometry;
    pos.set(g.attributes.position.array, v * 3);
    for (const index of g.index.array) idx[i++] = index + v;
    v += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// The shader fades interpolated vertex distances to zero at fadeEnd. A sphere
// containing every vertex is conservative even for long shadows crossing a chunk edge.
export function shadowFullyFaded(sphere, eye, fadeEnd) {
  if (!sphere || !eye || !Number.isFinite(sphere.radius)) return false;
  const { center, radius } = sphere;
  return Math.hypot(center.x - eye.x, center.y - eye.y, center.z - eye.z) - radius > fadeEnd + 1;
}
