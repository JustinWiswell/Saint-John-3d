// Opt-in diagnostics helpers. No DOM, WebGL calls or dependencies here.
export class FrameSamples {
  constructor(capacity = 16384) {
    this.values = new Float64Array(capacity);
    this.count = 0;
    this.next = 0;
    this.total = 0;
  }
  clear() { this.count = this.next = this.total = 0; }
  add(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    if (this.count === this.values.length) this.total -= this.values[this.next];
    else this.count++;
    this.values[this.next] = ms;
    this.total += ms;
    this.next = (this.next + 1) % this.values.length;
  }
  summary() {
    if (!this.count) return null;
    const sorted = this.values.slice(0, this.count).sort();
    const percentile = (p) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
    return { samples: this.count, fps: this.count * 1000 / this.total,
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: sorted[sorted.length - 1] };
  }
}

// Count scene-referenced resources, including hidden meshes and assets not yet uploaded.
// Not a GPU allocation query. Disposed/unattached renderer caches, targets, shaders,
// driver padding and compressed/unsupported textures are outside this estimate.
export function estimateScene(scene, THREE) {
  const geometries = new Set(), attributes = new Set(), buffers = new Set(), textures = new Set(), materials = new Set();
  let geometryBytes = 0, cpuArrayBytes = 0, textureBytes = 0, unknownTextures = 0;
  function attribute(a) {
    if (!a) return;
    const data = a.isInterleavedBufferAttribute ? a.data : a;
    if (attributes.has(data)) return;
    attributes.add(data);
    const array = data.array;
    const elementSize = array?.BYTES_PER_ELEMENT;
    if (elementSize) {
      // gpuOnly empties the typed array after upload but leaves count/itemSize intact.
      geometryBytes += (data.count || 0) * (data.stride || data.itemSize || 0) * elementSize;
      if (array.buffer && !buffers.has(array.buffer)) {
        buffers.add(array.buffer);
        cpuArrayBytes += array.buffer.byteLength;
      }
    }
  }
  function texture(t) {
    if (!t?.isTexture || textures.has(t)) return;
    textures.add(t);
    const image = t.image, w = image?.width, h = image?.height;
    if (t.isCompressedTexture || t.isCubeTexture || t.isData3DTexture || t.isDataArrayTexture ||
        t.isRenderTargetTexture || t.isVideoTexture || t.mipmaps?.length ||
        t.format !== THREE.RGBAFormat || t.type !== THREE.UnsignedByteType ||
        !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) {
      unknownTextures++;
      return;
    }
    // Approximate full mip chain where automatic mipmaps are requested.
    let width = Math.floor(w), height = Math.floor(h);
    textureBytes += width * height * 4;
    if (t.generateMipmaps) {
      while (width > 1 || height > 1) {
        width = Math.max(1, Math.floor(width / 2));
        height = Math.max(1, Math.floor(height / 2));
        textureBytes += width * height * 4;
      }
    }
  }
  function material(m) {
    if (!m || materials.has(m)) return;
    materials.add(m);
    for (const value of Object.values(m)) texture(value);
    if (m.uniforms) for (const u of Object.values(m.uniforms)) {
      if (Array.isArray(u?.value)) for (const t of u.value) texture(t);
      else texture(u?.value);
    }
  }
  scene.traverse((object) => {
    const g = object.geometry;
    if (g && !geometries.has(g)) {
      geometries.add(g);
      attribute(g.index);
      for (const a of Object.values(g.attributes || {})) attribute(a);
      for (const list of Object.values(g.morphAttributes || {})) for (const a of list) attribute(a);
    }
    attribute(object.instanceMatrix);
    attribute(object.instanceColor);
    texture(object.morphTexture);
    if (Array.isArray(object.material)) for (const m of object.material) material(m);
    else material(object.material);
  });
  texture(scene.background);
  texture(scene.environment);
  return { geometryBytes, cpuArrayBytes, textureBytes, unknownTextures,
    sceneGeometries: geometries.size, sceneTextures: textures.size };
}

export function chunkCounts(world, trees, shadows) {
  let detailed = 0, populated = 0;
  for (const c of world.chunks.values()) {
    if (c.meshes?.length) populated++;
    if (c.detailed) detailed++;
  }
  return { cityChunks: world.chunks.size, populatedChunks: populated, detailedChunks: detailed,
    treeCells: trees.cells.size, shadowBlocks: shadows.live.size };
}
