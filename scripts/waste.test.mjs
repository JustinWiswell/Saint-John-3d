import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wasteZones, thin } from './waste.mjs';
import { nextPickup, GARBAGE_WEEK1, RECYCLING_WEEK1, zoneAt, lotPoint, saintJohnToday, WasteDays, whenLabel, pickupDetails } from '../src/waste.js';

const iso = (t) => new Date(t).toISOString().slice(0, 10);
const D = (s) => Date.parse(`${s}T00:00:00Z`);

test('garbage weeks match the dates in the City\'s Christmas notices', () => {
  assert.equal(iso(nextPickup({ d: 1, w: 2 }, GARBAGE_WEEK1, D('2023-12-20'))), '2023-12-25'); // Millidgeville
  assert.equal(iso(nextPickup({ d: 5, w: 2 }, GARBAGE_WEEK1, D('2026-12-20'))), '2026-12-25'); // Lorneville, Westgate...
});
test('same week number on both maps: garbage goes out the week after recycling', () => {
  for (const w of [1, 2]) {
    const r = nextPickup({ d: 1, w }, RECYCLING_WEEK1, D('2027-02-01'));
    assert.equal(iso(nextPickup({ d: 1, w }, GARBAGE_WEEK1, r)), iso(r + 7 * 864e5));
  }
});
test('today counts, weekly zones, and Saint John\'s date late in the evening', () => {
  assert.equal(iso(nextPickup({ d: 2, w: 0 }, GARBAGE_WEEK1, D('2027-06-01'))), '2027-06-01');
  assert.equal(iso(nextPickup({ d: 2, w: 0 }, GARBAGE_WEEK1, D('2027-06-02'))), '2027-06-08');
  assert.equal(iso(saintJohnToday(new Date('2026-12-31T01:00:00Z'))), '2026-12-30');
});
test('zones: holes, no service, unreadable schedules', () => {
  const sq = (a, b) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
  const f = (o) => ({ properties: { Route_Name: 'A', Pickup_Day: 'Monday', Week_Cycle: 'Biweekly Week 2', Collectio_Time: 'Daytime', Carts: 'Yes', ...o }, geometry: { type: 'Polygon', coordinates: [sq(0, 10), sq(4, 6)] } });
  const p = (lat, lon) => [lon, lat];
  const w = wasteZones({ features: [f({}), f({ Pickup_Day: 'No Service', Week_Cycle: null })] }, p);
  assert.equal(w.routes.length, 1);
  assert.deepEqual([w.routes[0].d, w.routes[0].w], [1, 2]);
  assert.ok(zoneAt(w.routes, 20, 20)); assert.equal(zoneAt(w.routes, 50, 50), null);
  assert.throws(() => wasteZones({ features: [f({ Week_Cycle: 'Monthly' })] }, p));
});
test('traced recycling zones: every published schedule is there', () => {
  const z = JSON.parse(readFileSync(new URL('../recycling-zones.json', import.meta.url))).zones.map((q) => `${q.d}.${q.w}`);
  assert.deepEqual(z.sort(), ['1.1', '1.2', '2.0', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2']);
});
test('homes only, vacant lots, L-shaped lots', () => {
  const w = new WasteDays(); w.data = { routes: [{ d: 1, w: 1, p: [[[0, 0, 100, 0, 100, 100, 0, 100]]] }], recycling: [] };
  const p = [10, 10, 50, 10, 50, 50, 10, 50];
  assert.equal(w.forLot({ d: 'VACANT LOT', p }, 0, 2, -2), null);
  assert.ok(w.forLot({ d: 'RESIDENCE & LOT', p }, 0, 2, -2).garbage);
  for (const d of ['12 UNIT APT & LOT', 'HAZEN WHITE SCHOOL', 'NURSING HOME & LAND', '']) assert.equal(w.forLot({ d, p }, 0, 2, -2), null, d);
  assert.equal(w.forLot({ d: 'RESIDENCE & LOT', p }, 5, 2, -2), null);
  assert.deepEqual(lotPoint([0, 0, 100, 0, 100, 10, 10, 10, 10, 100, 0, 100], [5, 50]), [5, 50]);
});
test('outlines keep their real corners and lose the tiny ones', () => {
  assert.deepEqual(thin([0, 0, 50, 3, 100, 0, 100, 100, 0, 100, 0, 0]), [0, 0, 100, 0, 100, 100, 0, 100, 0, 0]);
});
test('days are counted from today, never "every second Monday"', () => {
  const t = D('2026-12-30');
  assert.deepEqual([0, 1, 5].map((n) => whenLabel(t + n * 864e5, t)), ['Today', 'Tomorrow', 'In 5 days']);
  const html = pickupDetails({ today: t, garbage: { d: 1, w: 2, next: D('2027-01-04') }, recycling: { d: 4, w: 2, next: D('2026-12-31') } });
  assert.match(html, /Garbage and compost: in 5 days/); assert.match(html, /Recycling: tomorrow/); assert.doesNotMatch(html, /every|one after/i);
});
test('recycling weeks match the start dates in the Circular Materials guide', () => {
  assert.equal(iso(nextPickup({ d: 3, w: 1 }, RECYCLING_WEEK1, D('2024-04-29'))), '2024-05-01');
  assert.equal(iso(nextPickup({ d: 1, w: 2 }, RECYCLING_WEEK1, D('2024-04-29'))), '2024-05-06');
});
