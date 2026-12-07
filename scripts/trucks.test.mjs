import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRoadGraph, truckRoutes, yardSlots } from './trucks.mjs';
import { truckPlan, berthSchedule, gateOpen, TimedPath } from '../src/traffic-sim.js';

const settings = JSON.parse(readFileSync(new URL('../traffic.config.json', import.meta.url)));
const road = (k, pts, f) => ({ k, w: 7, p: pts.flatMap(([x, y]) => [x * 10, y * 10]), ...(f ? { f } : {}) });

test('trucks keep to one-way streets and prefer main roads', () => {
  const rect = { minX: 0, minY: -500, maxX: 1000, maxY: 500 };
  const roads = [
    road('service', [[100, 0], [200, 0]]), // gate road
    road('primary', [[200, 0], [600, 0], [1000, 0]]), // two-way main road to the east edge
    road('residential', [[200, 0], [200, 100], [1000, 100]]), // shorter-ish side street, two-way
    road('primary', [[1000, -50], [600, -50], [200, -50], [200, 0]], 1), // one-way, westbound only
  ];
  const g = buildRoadGraph(roads);
  assert.ok(g.adj.get('2000,0').some((e) => e.to === '6000,0'));
  assert.ok(!g.adj.get('2000,-500')?.some((e) => e.to === '6000,-500')); // can't go east on the one-way
  const r = truckRoutes(roads, { gate: [100, 0], exits: [{ name: 'East', x: 1000, y: 0, share: 1 }], rect }, { exitRadius: 200 });
  assert.deepEqual(r.problems, []);
  const ex = r.exits[0];
  // out along the main road, not the residential street
  assert.ok(ex.out.p.every((v, i) => i % 2 === 0 || v === 0), `out ${ex.out.p}`);
  assert.ok(ex.out.v.includes(50));
  assert.equal(ex.out.p[0], 1000);
});

test('yard spots sit in the lanes between stack blocks', () => {
  const area = { x: 0, y: 0, headingDeg: 0, blocks: 3, rows: 6, bays: 10 };
  const slots = yardSlots([0, -300], [area]);
  assert.equal(slots.length, 2 * 5); // 2 lanes, every other bay
  for (const s of slots) {
    assert.deepEqual(s.in.p.slice(0, 2), [0, -3000]); // from the gate
    assert.deepEqual(s.out.p.slice(-2), [0, -3000]); // back to the gate
    assert.deepEqual(s.in.p.slice(-2), s.out.p.slice(0, 2)); // out starts where in parked
  }
});

test('timed path: slower on slow stretches', () => {
  const p = new TimedPath([0, 0, 1000, 0, 2000, 0], [36, 72]); // 100 m at 10 m/s, 100 m at 20 m/s
  assert.ok(Math.abs(p.T - 15) < 1e-9);
  assert.ok(Math.abs(p.sAt(10) - 100) < 1e-9);
  assert.ok(Math.abs(p.sAt(12.5) - 150) < 1e-9);
});

test('gate hours: weekdays open, Sunday shut', () => {
  const mon = Date.UTC(2026, 11, 7) / 1000; // Monday, local seconds
  assert.equal(gateOpen(mon + 3 * 3600, settings.trucks.hours), 0);
  assert.equal(gateOpen(mon + 12 * 3600, settings.trucks.hours), 1);
  assert.equal(gateOpen(mon - 12 * 3600, settings.trucks.hours), 0); // Sunday noon
});

test('truck volume matches about 150-350 a weekday and 40k-90k a year', () => {
  const h = settings.harbour;
  const sched = berthSchedule(0, h.ships.container, 3600);
  const exits = settings.trucks.exits.map((e) => ({ share: e.share, inT: 600, outT: 600 }));
  const slots = [{ inT: 90, outT: 150 }];
  const plan = truckPlan(sched, settings.trucks, h.terminal, exits, slots);
  const y0 = Date.UTC(2026, 0, 1) / 1000;
  const year = plan.count(y0, y0 + 365 * 86400);
  assert.ok(year > 40000 && year < 90000, `year ${Math.round(year)}`);
  // average weekday, and the busiest and quietest weekdays
  const days = [];
  for (let d = 0; d < 365; d++) {
    const t = y0 + d * 86400;
    const wd = new Date(t * 1000).getUTCDay();
    if (wd > 0 && wd < 6) days.push(plan.count(t, t + 86400));
  }
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  assert.ok(avg > 150 && avg < 350, `weekday average ${Math.round(avg)}`);
  // the same moment gives the same trucks every time (scrubbing back and forth)
  const t = y0 + 40 * 86400 + 11 * 3600;
  const a = plan.trips(t).map((x) => x.id).join();
  assert.equal(a, plan.trips(t).map((x) => x.id).join());
  assert.ok(plan.trips(t).length > 0);
  console.log(`year ${Math.round(year)}, weekday avg ${Math.round(avg)} (min ${Math.round(Math.min(...days))}, max ${Math.round(Math.max(...days))}), on the map at 11:00 on a weekday: ${plan.trips(t).length}`);
});
