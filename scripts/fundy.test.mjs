import test from 'node:test';
import assert from 'node:assert/strict';
import { updateWakes, count, sterns, wakes, fundy } from '../src/fundy.js';

const focus = { x: 0, z: 0 };
function boat(x) {
  return { mesh: { visible: true }, hull: { x, z: 0, ang: 0, length: 100 },
    state: { sog: 6 }, beam: 18 };
}
function layer(...ships) {
  return { group: { visible: true }, aisShips: new Map(ships.map((s,i) => [i,s])) };
}
test('wakes follow the stern and never bridge a scrub', () => {
  const ship = boat(100);
  const t = layer(ship);
  updateWakes(t, focus);
  assert.equal(sterns[0].x, 54);
  ship.hull.ang = Math.PI / 2;
  ship.hull.x = -500;
  updateWakes(t, focus);
  assert.equal(sterns[0].y, 46);
  assert.equal(sterns[0].x, -500);
  assert.equal(count.value, 1);
});
test('no foam on hidden, stale, future, moored or invalid reports', () => {
  const ship = boat(0);
  const t = layer(ship);
  for (const state of [{quiet:true}, {future:true}, {sog:0}, {sog:NaN}, {sog:102.3}]) {
    ship.state = { sog: 8, ...state };
    updateWakes(t, focus);
    assert.equal(count.value, 0);
  }
  ship.state = { sog: 10 };
  ship.mesh.visible = false;
  updateWakes(t, focus);
  assert.equal(count.value, 0);
  ship.mesh.visible = true;
  t.group.visible = false;
  updateWakes(t, focus);
  assert.equal(count.value, 0);
});
test('prioritize four nearest hulls and clear on disable', () => {
  const t = layer(...[100,50,4000,30,80,70,10].map(boat));
  updateWakes(t, focus);
  assert.equal(count.value, 4);
  assert.deepEqual(wakes.map(w => w.w), [100,900,2500,4900]);
  fundy.value = 0;
  updateWakes(t, focus);
  assert.equal(count.value, 0);
  fundy.value = 1;
});
