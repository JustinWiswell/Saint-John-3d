import { signs, glassHeight } from '../src/heritage-trim.js';
import { paneUV } from '../src/heritage-glass.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib, RGFormat } from 'three';
import { T, AGED_BRICK, windowTile, makeTextureData, kitMaterial } from '../src/building-kit.js';
import { daylight } from '../src/fundy.js';

test('surface maps are deterministic, aligned and distinguish glazing from trim', () => {
  const maps = makeTextureData();
  assert.deepEqual(makeTextureData(), maps);
  const { surface, colour, size } = maps;
  assert.equal(surface.length, Object.keys(T).length * size * size * 2);
  assert.equal(surface.length * 2, colour.length);
  assert.ok(surface.byteLength * 4 / 3 < 0.55 * 1024 ** 2);
  // Probe the same normalized points regardless of texture resolution.
  const texel = n => Math.floor((n+0.5)*size/128);
  const at = (tile, x, y) => (tile * size * size + texel(y) * size + texel(x)) * 2;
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

test('night seeds round-trip every wall layer and storefront in one byte', () => {
  const count = Object.keys(T).length;
  for (const tile of Object.values(T)) {
    const patterns = new Set();
    for (let i = 0; i < 128; i++) {
      const packed = windowTile(tile,i);
      assert.ok(packed>=0 && packed<=255);
      assert.equal(packed % count,tile);
      patterns.add(Math.floor(packed/count));
    }
    assert.equal(patterns.size,Math.floor(256/count));
  }
  const {vertexShader,fragmentShader}=ShaderLib.lambert;
  const shader={vertexShader,fragmentShader,uniforms:{}};
  kitMaterial(null).onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes(`mod(kitTile, ${count}.0)`));
  assert.ok(shader.vertexShader.includes(`floor(kitTile / ${count}.0)`));
});

test('heritage glass shares the trim layer without reflecting on lamps or cornices',()=>{
  const {surface,colour,size}=makeTextureData();
  for(const x of [0,size-1])for(const y of [0,size-1]){
    const i=(T.plain*size+y)*size+x;
    assert.deepEqual([...surface.slice(i*2,i*2+2)],[0,255]);
    assert.deepEqual([...colour.slice(i*4,i*4+4)],[251,251,251,255]);
  }
  const {vertexShader,fragmentShader}=ShaderLib.lambert;
  const shader={vertexShader,fragmentShader,uniforms:{}};
  kitMaterial(null).onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes(`if (kitTile == ${T.plain}.0 || kitTile == 255.0) vKitUv = vec2(0.0)`));
  const cells=new Set();
  for(let n=0;n<6;n++){
    const samples=[];
    let reflective=false;
    for(let y=1;y<10;y++)for(let x=1;x<10;x++){
      const [u,v]=paneUV(n,x/10,y/10);
      const i=(T.plain*size+Math.floor(v*size))*size+Math.floor(u*size);
      samples.push(colour[i*4]);
      reflective ||= surface[i*2]>0;
    }
    assert.ok(reflective);
    cells.add(samples.join(','));
  }
  assert.equal(cells.size,6);
});

test('lettering has both pigment and backing, with no glass reflection or overlapping labels',()=>{
  const {surface,colour,size}=makeTextureData();
  const used=new Set();
  for(const [label,[l,t,r,b]] of signs){
    assert.ok(l>=0&&r<=size&&t>glassHeight&&b<=size,label);
    const alpha=new Set();
    for(let x=l;x<r;x++)for(let y=t;y<b;y++){
      const i=(T.plain*size+y)*size+x;
      assert.ok(!used.has(i),label);
      used.add(i);
      assert.equal(surface[i*2],0,label);
      alpha.add(colour[i*4+3]);
    }
    assert.deepEqual(alpha,new Set([0,255]),label);
  }
});

test('weathered masonry has a sheltered dark edge and patchy deposits with no roof glazing',()=>{
  const {size,surface}=makeTextureData();
  assert.notEqual(AGED_BRICK,T.flat);
  assert.equal(AGED_BRICK%Object.keys(T).length,T.flat);
  const edge=[],middle=[],base=[];
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const at=((T.flat*size+j)*size+i)*2;
    assert.equal(surface[at],0);
    const value=surface[at+1];
    if(j<size*.05)edge.push(value);
    if(j>size*.35&&j<size*.65)middle.push(value);
    if(j>size*.75)base.push(value);
  }
  const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
  assert.ok(mean(edge)<.75*mean(middle));
  assert.ok(mean(base)>mean(middle));
  assert.ok(Math.max(...base)-Math.min(...base)>130);
});
