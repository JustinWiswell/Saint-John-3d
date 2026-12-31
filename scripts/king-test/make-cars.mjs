// Car bodies for the King Street dusk test, from Slop Toronto's js/actor-models.js (MIT, Mr.doob and
// John Fewell; see public/king/CREDITS.md). Runs its geometry builders in Node and saves the result:
//   node scripts/king-test/make-cars.mjs <slop-toronto checkout>
// cars.bin = per car: positions (int16 mm), normals (int8), part ids (uint8), indices (uint16)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const source = fs.readFileSync(path.join(process.argv[2], 'js/actor-models.js'), 'utf8')
  .replace(/\}\)\(\);?\s*$/, 'globalThis.made={BODY_SPECS,buildCarGeometry,carLayout,polygonPlanes};})();');
const node = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : node), apply: () => node, construct: () => node });
const window = { CITY: { THREE, cityUniforms: node, TSL: new Proxy({}, { get: () => node }), Addons: { mergeGeometries, mergeVertices } } };
const context = vm.createContext({ window, console, Math, Object, Float32Array, document: node });
vm.runInContext(source, context);
const { BODY_SPECS, buildCarGeometry, carLayout, polygonPlanes } = context.made;

const chunks = []; const list = {}; let at = 0;
const put = (a) => {
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const o = at;
  chunks.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; chunks.push(Buffer.alloc(pad)); at += pad;
  return o;
};
for (const name of ['sedan', 'suv', 'minivan', 'pickup']) {
  const spec = BODY_SPECS[name]; const g = buildCarGeometry(spec); const L = carLayout(spec); const cab = spec.cabin;
  const p = g.attributes.position; const n = g.attributes.normal; const id = g.attributes.partId;
  const pos = new Int16Array(p.count * 3); const nor = new Int8Array(p.count * 4); // 4th byte: part id
  for (let i = 0; i < p.count; i++) {
    [p.getX(i), p.getY(i), p.getZ(i)].forEach((v, k) => { pos[i * 3 + k] = Math.round(v * 1000); });
    [n.getX(i), n.getY(i), n.getZ(i)].forEach((v, k) => { nor[i * 4 + k] = Math.round(v * 127); });
    nor[i * 4 + 3] = id.getX(i);
  }
  // glass outlines: side view (z, y), windshield and back window from above (|x|, z)
  const { front: rf, mid: rm, rear: rr } = L.rail; const { cowl: bc, deck: bd } = L.belt;
  const end = cab.glassEnd ?? cab.deck;
  const side = polygonPlanes([[cab.cowl, bc.y], [cab.roofFront, rf.y], [L.rail.roofMid, rm.y], [cab.roofRear, rr.y], [end, L.body(end).yE - .004]],
    [.048, .028, .028, cab.glassEnd !== undefined ? .034 : .065, .02]);
  const front = polygonPlanes([[-1, cab.cowl], [-1, cab.roofFront], [rf.x, cab.roofFront], [bc.x, cab.cowl]], [0, .042, .058, .048]);
  const rear = polygonPlanes([[-1, cab.roofRear], [-1, cab.deck], [bd.x, cab.deck], [rr.x, cab.roofRear]], [0, .045, .062, .048]);
  list[name] = {
    vertices: p.count, indices: g.index.count, pos: put(pos), nor: put(nor), idx: put(new Uint16Array(g.index.array)),
    side, front, rear, pillars: [cab.pillars[0], cab.pillars[1] ?? cab.roofRear - .04],
    wheel: [spec.wheelZ, spec.wheelRadius], ends: [spec.zFront, spec.zRear], doors: [...spec.doors, 9].slice(0, 3), belt: [bc.y, bd.y, cab.cowl, cab.deck],
    head: spec.headlight, tail: spec.taillight, grille: spec.grille, intake: spec.intake, plates: spec.plates, handles: spec.handles, cladding: spec.cladding,
  };
  console.log(name, p.count, g.index.count / 3);
}
const out = new URL('../../public/king/', import.meta.url);
fs.writeFileSync(new URL('cars.bin', out), Buffer.concat(chunks));
fs.writeFileSync(new URL('cars.json', out), JSON.stringify(list, (k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)));
