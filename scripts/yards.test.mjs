import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRailGraph } from './traffic-process.mjs';
import { storageTracks, findYards } from './yards.mjs';
import { yardPlan, shuntMotion, terminalPlan, liftCycle, berthSchedule } from '../src/traffic-sim.js';

const R = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
const flatProject = (lat, lon) => [lon, lat];
const way = (nodes, coords, tags = { railway: 'rail' }) => ({
  type: 'way', tags, nodes, geometry: coords.map(([x, y]) => ({ lat: y, lon: x })),
});
const yard = { railway: 'rail', service: 'yard' };

// main line along x; a yard lead leaves at x=1000 and fans into two tracks at x=1100
const ways = [
  way([1, 2, 3], [[0, 0], [1000, 0], [3000, 0]]),
  way([2, 10], [[1000, 0], [1100, 20]], yard),
  way([10, 11, 12], [[1100, 20], [1300, 40], [1700, 40]], yard),
  way([10, 13], [[1100, 20], [1600, 80]], yard),
];

test('storage tracks break at switches and skip short pieces', () => {
  const g = buildRailGraph(ways, flatProject, R);
  const { tracks } = storageTracks(ways, g, 80);
  const lens = tracks.map((t) => Math.round(t.len)).sort((a, b) => a - b);
  // the 102 m lead, the 501 m and 601 m tracks; the lead is its own piece (switch at both ends)
  assert.deepEqual(lens, [102, 504, 601]);
});

test('yards: tracks go to the nearest anchor and the switcher comes in from the main line', () => {
  const g = buildRailGraph(ways, flatProject, R);
  const { yards } = findYards(ways, g, flatProject, { anchors: [{ name: 'Test Yard', lat: 40, lon: 1400, radiusKm: 1, kind: 'freight', fill: 0.5 }], carPitch: 19 }, []);
  assert.equal(yards.length, 1);
  const y = yards[0];
  assert.equal(y.name, 'Test Yard');
  for (const t of y.tracks) {
    // the track starts at its switch end, and the way in ends where the track starts
    assert.deepEqual(t.a.slice(-2), t.p.slice(0, 2));
    assert.ok(t.cap >= 1);
  }
  const long = y.tracks.find((t) => t.len === 601);
  assert.ok(long.p[0] === 11000, `long track should start at the switch (x=1100), got ${long.p[0] / 10}`);
  assert.equal(long.a[0], 10000, 'way in starts at the main line');
});

test('yard plan is a pure function of time and stays within each track', () => {
  const tracks = [{ cap: 30 }, { cap: 10 }, { cap: 45 }, { cap: 3 }];
  const a = yardPlan(tracks, { fill: 0.6, everySec: 1200, seed: 5 });
  const b = yardPlan(tracks, { fill: 0.6, everySec: 1200, seed: 5 });
  for (let m = 1000; m < 1100; m++) {
    const ca = a.after(m);
    assert.deepEqual([...ca], [...b.after(m)]);
    ca.forEach((c, i) => assert.ok(c >= 0 && c <= tracks[i].cap));
    const mv = a.move(m);
    // a move starts from what the track had and ends with what the next state shows
    assert.equal(mv.from, a.after(m - 1)[mv.track]);
    assert.equal(mv.to, ca[mv.track]);
  }
});

test('switching moves are smooth, end where they should, and fit in their slot', () => {
  for (const [from, to] of [[3, 10], [10, 3], [0, 25], [25, 0]]) {
    const mv = shuntMotion({ from, to }, 300, 600, { pitch: 19, speed: 3.3, maxT: 1080 });
    assert.ok(mv.T <= 1080, `move takes ${mv.T}s`);
    let prev = mv.at(0);
    assert.equal(prev.parked, from);
    for (let u = 0.5; u <= mv.T + 1; u += 0.5) {
      const st = mv.at(u);
      assert.ok(Math.abs(st.front - prev.front) < 3.3 * 0.5 * 1.5 + 1e-6, `jump at ${u}`);
      prev = st;
    }
    assert.equal(mv.at(mv.T + 1).parked, to);
    assert.equal(mv.at(mv.T + 1).cut, null);
  }
});

test('terminal: boxes rise as a ship is unloaded and fall as it is loaded; cranes only work alongside', () => {
  const sched = berthSchedule(0, { everyHours: 56, dwellHours: 14 }, 3600);
  const plan = terminalPlan(sched, { baseBoxes: 50, movesPerCall: 880, cranes: 3, movesPerCranePerHour: 25 });
  const c = sched.call(500);
  const w = plan.work(c);
  assert.ok(w.a >= c.arrive && w.end <= c.depart);
  assert.ok(plan.boxes(w.mid) > plan.boxes(w.a) + 300);
  assert.ok(plan.boxes(w.end) < plan.boxes(w.mid) - 300);
  assert.equal(plan.cranes(c.arrive - 10), null);
  assert.equal(plan.cranes(w.a + 60).discharging, true);
  assert.equal(plan.cranes(w.mid + 60).discharging, false);
});

test('a crane lift carries the box from ship to quay when discharging, and back when loading', () => {
  const at = (u, d) => liftCycle(u, d);
  assert.equal(at(0.3, true).box, true);
  assert.ok(at(0.25, true).s < 0.1 && at(0.6, true).s > 0.9);
  assert.ok(at(0.25, false).s > 0.9 && at(0.6, false).s < 0.1);
  assert.equal(at(0.9, true).box, false);
});
