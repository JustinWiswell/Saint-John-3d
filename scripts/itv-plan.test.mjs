import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itvLayout, itvPlan, KINGPIN, REAR_AXLE, LENGTH, BOX_BACK } from '../src/itv-plan.js';

// A quay like Saint John's: six cranes on one rail, the main berth at a = 0 and a second berth
// 325 m along, handover bays beside a stack block.
const Tc = 144;
const N = 6;

/** Jobs: { from, to, mid, centre, cranes: [j...] } in seconds. */
function setup(jobs, { spots = [-400, 74], bays = [-135, -99, -63, -27, 9, 45] } = {}) {
  const layout = itvLayout({ gauge: 26, spots, bays });
  const serviceAt = (j, k) => {
    const B = (k + j / N) * Tc;
    for (const J of jobs) {
      const i = J.cranes.indexOf(j);
      if (i < 0 || B < J.from || B + Tc > J.to) continue;
      const n = J.cranes.length;
      return { a: J.centre + (i - (n - 1) / 2) * (J.spacing || 45), mode: B + Tc / 2 < J.mid ? 'dis' : 'load' };
    }
    return null;
  };
  return { layout, plan: itvPlan(layout, { Tc, N, serviceAt }), serviceAt };
}

/** Points down a tractor's middle, every metre, in quay terms. */
function body(tr) {
  const pts = [];
  for (let d = 0; d <= LENGTH; d += 1) pts.push(tr.drive.at(tr.s - d));
  return pts;
}

function check(plan, t0, t1, step = 0.5) {
  let worst = Infinity;
  let where = null;
  for (let t = t0; t < t1; t += step) {
    const list = plan.at(t);
    const ids = new Set();
    for (const tr of list) {
      assert.ok(!ids.has(tr.id), `tractor ${tr.id} drawn twice at ${t}`);
      ids.add(tr.id);
    }
    const bodies = list.map(body);
    for (let p = 0; p < list.length; p++) {
      for (let q = p + 1; q < list.length; q++) {
        const A = bodies[p];
        const Bq = bodies[q];
        if (Math.hypot(A[0].a - Bq[0].a, A[0].w - Bq[0].w) > 2 * LENGTH + 4) continue;
        for (const x of A) {
          for (const y of Bq) {
            const d = Math.hypot(x.a - y.a, x.w - y.w);
            if (d < worst) { worst = d; where = { t, p: list[p], q: list[q], x, y }; }
          }
        }
      }
    }
  }
  return { worst, where };
}

const fmt = (w) => w && `${w.p.id} ${w.p.phase} vs ${w.q.id} ${w.q.phase} at t=${w.t} (${w.x.a.toFixed(1)}, ${w.x.w.toFixed(1)})`;

test('the plan timing: every move gets a tractor in time, and lanes are free when it pulls in', () => {
  const day = 86400 * 400;
  const job = { from: day + 1000, to: day + 1000 + 8 * 3600, mid: day + 1000 + 4 * 3600, centre: 0, cranes: [2, 3, 4] };
  const { plan } = setup([job]);
  let served = 0;
  for (let j = 0; j < N; j++) {
    for (let k = Math.floor(job.from / Tc) - 2; k < job.to / Tc + 2; k++) {
      const s = plan.svc(j, k);
      if (!s) continue;
      served++;
      const prev = plan.trip(j, k - plan.m);
      const tr = plan.trip(j, k);
      const ready = s.B + (s.mode === 'dis' ? 0.5 : -0.05) * Tc;
      assert.ok(prev.arr <= ready, `crane ${j} move ${k}: tractor arrives ${(prev.arr - ready).toFixed(1)} s late`);
      assert.ok(tr.dep >= s.B + (s.mode === 'dis' ? 0.72 : 0.21) * Tc, `crane ${j} move ${k}: tractor leaves too soon`);
      // the same work lane was last used by move k - 3
      const before = plan.svc(j, k - 3) && plan.trip(j, k - 3);
      if (before) assert.ok(prev.arr >= before.dep + 3, `crane ${j} move ${k}: lane still taken (${(before.dep - prev.arr).toFixed(1)} s)`);
    }
  }
  assert.ok(served > 400);
  assert.ok(plan.stop > 30, `bay stop ${plan.stop}`);
});

test('tractors never touch: one ship, unloading then loading', () => {
  const day = 86400 * 400;
  const job = { from: day + 1000, to: day + 1000 + 5 * 3600, mid: day + 1000 + 2.5 * 3600, centre: 0, cranes: [2, 3, 4] };
  const { plan } = setup([job]);
  const { worst, where } = check(plan, job.from - 1200, job.to + 1200, 1);
  assert.ok(worst > 3.3, `closest ${worst.toFixed(2)} m: ${fmt(where)}`);
});

test('tractors never touch: both berths, one unloading while the other loads, four cranes', () => {
  const day = 86400 * 400;
  const a = { from: day + 1000, to: day + 1000 + 6 * 3600, mid: day + 1000 + 1.3 * 3600, centre: 0, cranes: [2, 3, 4, 5] };
  const b = { from: day + 1800, to: day + 1800 + 5 * 3600, mid: day + 1800 + 3.5 * 3600, centre: -325, cranes: [0, 1] };
  const { plan } = setup([a, b]);
  const { worst, where } = check(plan, a.from - 600, b.to + 1200, 1);
  assert.ok(worst > 3.3, `closest ${worst.toFixed(2)} m: ${fmt(where)}`);
});

test('tractors never touch: a short ship, cranes 40 m apart', () => {
  const day = 86400 * 401;
  const job = { from: day + 500, to: day + 500 + 4 * 3600, mid: day + 500 + 2 * 3600, centre: 10, spacing: 40, cranes: [1, 2, 3] };
  const { plan } = setup([job]);
  const { worst, where } = check(plan, job.from - 1200, job.to + 1200, 1);
  assert.ok(worst > 3.3, `closest ${worst.toFixed(2)} m: ${fmt(where)}`);
});

test('a tractor under a crane has its box where the spreader sets it down', () => {
  const day = 86400 * 400;
  const job = { from: day, to: day + 3 * 3600, mid: day + 1.5 * 3600, centre: 0, cranes: [2, 3, 4] };
  const { plan } = setup([job]);
  const t = day + 3600;
  const under = plan.at(t).filter((tr) => tr.phase === 'crane');
  assert.ok(under.length >= 2);
  for (const tr of under) {
    const s = plan.svc(tr.j, tr.k);
    const front = tr.drive.at(tr.s);
    assert.ok(Math.abs(front.a - BOX_BACK - s.a) < 0.01);
    assert.ok(Math.abs(front.w - plan.layout.wWork[s.lane]) < 0.01);
  }
  assert.ok(KINGPIN < REAR_AXLE);
});
