import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib, RGFormat } from 'three';
import { T, makeTextureData, kitMaterial } from '../src/building-kit.js';
import { daylight } from '../src/fundy.js';

test('surface maps are deterministic, aligned and distinguish glazing from trim', () => {
  const maps = makeTextureData();
  assert.deepEqual(makeTextureData(), maps);
  const { surface, colour } = maps;
  assert.equal(surface.length * 2, colour.length);
  const layerBytes = 128 * 128 * 2;
  assert.equal(surface.byteLength, 17 * layerBytes);
  assert.ok((surface.byteLength - 4 * layerBytes) * 4 / 3 < 0.55 * 1024 ** 2);
  assert.ok(surface.byteLength * 4 / 3 < 0.72 * 1024 ** 2);
  const at = (tile, x, y) => (tile * 128 * 128 + y * 128 + x) * 2;
  const pane = at(T.brick, 55, 45);
  assert.equal(surface[pane], 255);
  assert.equal(surface[at(T.brick, 64, 45)], 0);
  assert.equal(surface[at(T.brick, 55, 23)], 0);
  assert.ok(surface[at(T.brick, 55, 29) + 1] < surface[pane + 1]);
  for (const tile of [T.flat, T.ribs, T.shingle, T.metal]) {
    for (let i = at(tile, 0, 0); i < at(tile + 1, 0, 0); i += 2) assert.equal(surface[i], 0);
  }
});

test('close details and buildings share both arrays and the daylight switch', () => {
  const shaders = [false, true].map(doubleSided => {
    const { vertexShader, fragmentShader } = ShaderLib.lambert;
    const shader = { vertexShader, fragmentShader, uniforms: {} };
    kitMaterial(null, { doubleSided }).onBeforeCompile(shader);
    assert.equal(shader.uniforms.daylight, daylight);
    assert.equal(shader.uniforms.kitSurface.value.format, RGFormat);
    assert.match(shader.fragmentShader, /texture\(kitSurface/);
    assert.match(shader.fragmentShader, /pane \* surface.g/);
    return shader;
  });
  for (const key of ['kitTex','kitSurface']) assert.equal(shaders[0].uniforms[key].value, shaders[1].uniforms[key].value);
});
