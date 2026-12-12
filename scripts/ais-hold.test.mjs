// Tugs and small boats stay where they were last heard when they go quiet (Justin, Dec 12);
// ships (no hold) disappear so their schedules can take over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HarbourAis } from '../src/ais.js';

const MIN = 60e3;
const T0 = Date.UTC(2026, 11, 12, 0, 0);
const moving = { mmsi: 1, fixes: [{ t: T0, x: 0, z: 0, sog: 8, cog: 90, hdg: 90 }, { t: T0 + MIN, x: 240, z: 0, sog: 8, cog: 90, hdg: 90 }] };
const still = { mmsi: 2, fixes: [{ t: T0, x: 50, z: 60, sog: 0, hdg: 10 }] };
const at = (v, t, o) => HarbourAis.prototype.stateAt.call({}, v, t, o);

test('a ship that goes quiet disappears', () => {
  assert.equal(at(moving, T0 + 30 * MIN), null);
  assert.equal(at(still, T0 + 180 * MIN), null);
});
test('a tug that goes quiet stays where it was last heard, stopped', () => {
  const s = at(moving, T0 + 30 * MIN, { hold: true });
  assert.equal(s.quiet, true);
  assert.equal(s.x, 240);
  assert.equal(s.sog, 0);
  const t = at(still, T0 + 600 * MIN, { hold: true });
  assert.deepEqual([t.x, t.z, t.quiet], [50, 60, true]);
});
test('a boat heard recently is not marked quiet', () => {
  assert.equal(at(moving, T0 + MIN + 30e3, { hold: true }).quiet, false);
});
