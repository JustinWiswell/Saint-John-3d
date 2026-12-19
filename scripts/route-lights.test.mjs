import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitRouteToDecks, heightAlong } from '../src/route-fit.js';
import { Carriageways } from '../src/carriageways.js';

// a ramp deck along z = 0 from x = 0 to 200, 3 m half width, climbing from 0 to 10 m; ground 0
const deckY = (x) => Math.max(0, Math.min(10, x / 20));
const onDeck = (x, z) => x >= 0 && x <= 200 && Math.abs(z) <= 4;
const ground = {
  roadY(x, z, near) {
    if (onDeck(x, z) && (near == null || Math.abs(deckY(x) - near) <= 2)) return Math.max(0, deckY(x));
    return 0;
  },
  heightAt: () => 0,
  deckNear(x, z, near, reach, tol) {
    const px = Math.max(0, Math.min(200, x)); const d = Math.abs(z);
    if (d > reach || Math.abs(deckY(px) - near) > tol) return null;
    return { x: px, z: 0, y: deckY(px), hw: 3, d, dx: 1, dz: 0, ox: 0, oz: Math.sign(z) };
  },
};
const pack = (pts) => pts.flatMap(([x, z]) => [Math.round(x * 10), Math.round(-z * 10)]);

test('a route that slips off the side of a ramp stays on the deck', () => {
  // up the ramp, but the shape wanders 9 m off the deck between x = 120 and 150
  const fit = fitRouteToDecks(pack([[0, 0], [100, 0], [120, 9], [150, 9], [170, 0], [200, 0]]), ground);
  for (let i = 1; i < fit.ys.length; i++) assert.ok(Math.abs(fit.ys[i] - fit.ys[i - 1]) < 1.5, `step ${i}: ${fit.ys[i - 1]} -> ${fit.ys[i]}`);
  assert.ok(fit.held.some((h) => h === 1));
  for (let i = 0; i < fit.p.length; i += 2) assert.ok(Math.abs(-fit.p[i + 1] / 10) <= 4, 'moved back onto the deck');
});

test('a route passing under an overpass stays on the ground', () => {
  const fit = fitRouteToDecks(pack([[150, -60], [150, 60]]), ground);
  assert.ok(Math.max(...fit.ys) < 0.01);
});

test('stop distances follow the fitted shape', () => {
  const fit = fitRouteToDecks(pack([[0, 0], [100, 0]]), ground);
  assert.ok(Math.abs(fit.map(50) - 50) < 0.1);
  const s = Float64Array.from({ length: fit.ys.length }, (_, i) => i * 5);
  assert.ok(Math.abs(heightAlong(s, fit.ys, 50) - deckY(50)) < 0.01);
});

test('street lights: never on a carriageway or under a deck, fine on the verge', () => {
  const cw = new Carriageways();
  cw.add([[0, 0], [100, 0]], () => [4, 4], null, 'street');
  cw.add([[50, -50], [50, 50]], () => [3, 3], [8, 8], 'overpass');
  const groundAt = () => 0;
  assert.equal(cw.hit(20, 3.5), true); // in the street
  assert.equal(cw.hit(20, 5), false); // on the verge
  assert.equal(cw.hit(20, 3.5, { skip: 'street' }), false);
  assert.equal(cw.hit(51, 20), true); // under the overpass (ground light)
  // a light on the overpass's edge, 8 m up: the street below doesn't count, the deck does
  assert.equal(cw.hit(53.5, 2, { y: 8, groundAt, skip: 'overpass' }), false);
  assert.equal(cw.hit(52, 20, { y: 8, groundAt }), true);
});
