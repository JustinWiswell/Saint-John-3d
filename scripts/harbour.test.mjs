import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processOverpass } from './osm-process.mjs';
import { sampleOverpass, sampleTrafficOverpass, sampleHarbour } from './make-sample-data.mjs';
import { processTraffic } from './traffic-process.mjs';
import { waterGrid, harbourLanes, smooth, simplify } from './harbour.mjs';
import { readFileSync } from 'node:fs';

const config = { bbox: { south: 45.225, west: -66.135, north: 45.315, east: -65.985 } };
const settings = JSON.parse(readFileSync(new URL('../traffic.config.json', import.meta.url)));

test('ship lanes reach every berth and stay on water', () => {
  const map = processOverpass(sampleOverpass(config.bbox), config);
  const t = processTraffic(sampleTrafficOverpass(config.bbox), config, { ...settings, harbour: sampleHarbour(settings.harbour, config.bbox) }, map);
  assert.equal(t.harbour.problems.length, 0, t.harbour.problems.join('; '));
  assert.equal(t.harbour.berths.length, settings.harbour.berths.length);
  const G = waterGrid(map);
  for (const b of t.harbour.berths) {
    assert.ok(b.tug, `${b.id} has a tug lane`);
    assert.ok(Number.isFinite(b.bh));
    let dry = 0;
    for (let i = 0; i < b.lane.length; i += 2) {
      const c = Math.floor((b.lane[i] / 10 - G.r.minX) / G.cell);
      const r = Math.floor((b.lane[i + 1] / 10 - G.r.minY) / G.cell);
      if (!G.g[r * G.w + c]) dry++;
    }
    assert.equal(dry, 0, `${b.id}: ${dry} lane points on land`);
  }
  // container train route from the terminal to the edge of the map
  const ct = t.routes.find((r) => r.name === 'container');
  assert.ok(ct && ct.len > 1000);
});

test('simplify and smooth keep the ends', () => {
  const pts = [[0, 0], [10, 0.1], [20, 0], [20, 20]];
  const s = smooth(simplify(pts, 1), 2);
  assert.deepEqual(s[0], [0, 0]);
  assert.deepEqual(s[s.length - 1], [20, 20]);
});
