import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameSamples, estimateScene, chunkCounts, ModeSamples, recordPhase, subsystemGeometry } from '../src/perf-metrics.js';

test('frame intervals produce rendered FPS and nearest-rank percentiles', () => {
  const s = new FrameSamples(8);
  assert.equal(s.summary(), null);
  [10, 20, 30, 40, NaN, 0, -1].forEach(x => s.add(x));
  assert.deepEqual(s.summary(), { samples: 4, fps: 40, p50Ms: 20, p95Ms: 40, maxMs: 40 });
});
test('bounded ring overwrites oldest sample and reset discards old timing', () => {
  const s = new FrameSamples(3);
  [10, 20, 30, 40].forEach(x => s.add(x));
  assert.deepEqual(s.summary(), { samples: 3, fps: 100/3, p50Ms: 30, p95Ms: 40, maxMs: 40 });
  s.clear();
  assert.equal(s.summary(), null);
  s.add(25);
  assert.equal(s.summary().fps, 40);
});
test('memory estimates deduplicate shared geometry and include GPU-only attributes', () => {
  const pos = { array: new Float32Array(9), count: 3, itemSize: 3 };
  const released = { array: new Float32Array(0), count: 3, itemSize: 3 };
  const g = { attributes: { position: pos, normal: released } };
  const tex = { isTexture: true, image: { width: 4, height: 4 }, format: 1, type: 2, generateMipmaps: true };
  const unknown = { isTexture: true, isCubeTexture: true };
  const mat = { map: tex, envMap: unknown };
  const scene = { traverse(fn) { fn({ geometry: g, material: mat }); fn({ geometry: g, material: mat }); }, background: tex };
  assert.deepEqual(estimateScene(scene, { RGBAFormat: 1, UnsignedByteType: 2 }), {
    geometryBytes: 72, cpuArrayBytes: 36, textureBytes: 84, unknownTextures: 1, sceneGeometries: 1, sceneTextures: 2,
  });
});
test('interleaved attributes share one buffer and instance matrices count', () => {
  const data = { array: new Float32Array(12), count: 2, stride: 6 };
  const a = { isInterleavedBufferAttribute: true, data };
  const b = { isInterleavedBufferAttribute: true, data };
  const matrix = { array: new Float32Array(16), count: 1, itemSize: 16 };
  const scene = { traverse(fn) { fn({ geometry: { attributes: { a, b } }, instanceMatrix: matrix }); } };
  const m = estimateScene(scene, {});
  assert.equal(m.geometryBytes, 112);
  assert.equal(m.cpuArrayBytes, 112);
});
test('chunk counts separate allocated and populated chunks', () => {
  const world = { chunks: new Map([[1, { meshes: [{}], detailed: true }], [2, { meshes: [] }]]) };
  assert.deepEqual(chunkCounts(world, { cells: new Map([[1, {}]]) }, { live: new Set([1, 2]) }), {
    cityChunks: 2, populatedChunks: 1, detailedChunks: 1, staticBatchSize: 500, staticBatches: 0, treeCells: 1, shadowBlocks: 2,
  });
});

test('active and idle cadence exclude transition intervals', () => {
  const s = new ModeSamples(8);
  s.add(0, false); s.add(20, false); s.add(60, true); s.add(100, true);
  assert.equal(s.summary().active.fps, 50);
  assert.equal(s.summary().idle.fps, 25);
  assert.equal(s.summary().all.samples, 3);
  s.reset(); assert.equal(s.summary().all, null);
});
test('download phase is consolidated without losing endpoints', () => {
  const p = [];
  recordPhase(p, 100, 'Downloading Saint John… 0.1 MB');
  recordPhase(p, 200, 'Downloading Saint John… 7.3 MB');
  recordPhase(p, 250, 'Unfolding the map…');
  assert.deepEqual(p, [[100, 'Downloading Saint John… 7.3 MB', 200], [250, 'Unfolding the map…']]);
});
test('subsystems attribute owned meshes and inherited vehicle children', () => {
  const mesh = () => ({ isObject3D: true, isMesh: true, children: [], geometry: {
    attributes: { position: { array: new Float32Array(9), count: 3, itemSize: 3 } }
  } });
  const building = mesh(); building.userData = { look: 'basic' };
  const vehicle = mesh();
  const group = { isObject3D: true, children: [vehicle] };
  const app = { scene: { children: [building, group] }, THREE: {},
    world: { chunks: new Map([[1, { meshes: [building] }]]) },
    trees: { cells: new Map() }, shadows: { live: new Set() },
    traffic: { group }, parcels: {}, car: {} };
  const result = subsystemGeometry(app);
  assert.equal(result.buildings.geometryBytes, 36);
  assert.equal(result.vehiclesAndPort.residentTriangles, 1);
});

test('chunk counts report optimized static batch size and registry count', () => {
  const world = { chunks: new Map(), staticBatchSize: 1000, staticBatches: new Map([['0,0:road', {}], ['0,0:park', {}]]) };
  const counts = chunkCounts(world, { cells: new Map() }, { live: new Set() });
  assert.equal(counts.staticBatchSize, 1000);
  assert.equal(counts.staticBatches, 2);
});
test('optimized static batches are attributed to surface geometry', () => {
  const mesh = { isObject3D: true, isMesh: true, children: [], geometry: {
    attributes: { position: { array: new Float32Array(9), count: 3, itemSize: 3 } }
  } };
  const app = { scene: { children: [mesh] }, THREE: {},
    world: { chunks: new Map(), staticBatches: new Map([['0,0:road', { meshes: [mesh] }]]) },
    trees: { cells: new Map() }, shadows: { live: new Set() }, traffic: {}, parcels: {}, car: {} };
  const result = subsystemGeometry(app);
  assert.equal(result.roadsWaterParks.geometryBytes, 36);
  assert.equal(result.roadsWaterParks.meshes, 1);
  assert.equal(result.roadsWaterParks.residentTriangles, 1);
});
