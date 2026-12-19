// The map worker: makes the water, roads and bridge barriers as plain arrays on a
// processor core of its own, while the page raises the buildings. The page takes the arrays in
// (World.finishBase) and turns them into meshes. Same code as before (World.computeBase), so the
// map comes out the same; only where it is made changed.
import { ground } from './ground.js';
import { World, usePeopleCityColours } from './world.js';

self.onmessage = (e) => {
  try {
    const t0 = performance.now();
    const { ground: g, data, pc } = e.data;
    if (pc) usePeopleCityColours();
    Object.assign(ground, g, { ready: true });
    const base = new World(null).computeBase(data, true, false); // (the page draws the ground blocks)
    // hand the arrays over instead of copying them
    const moved = new Set();
    const take = (o) => { for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) moved.add(v.buffer); };
    for (const list of [base.chunks, base.batches]) for (const c of list) for (const b of Object.values(c.layers)) take(b);
    base.ms = Math.round(performance.now() - t0); // how long the worker took (window.__loadTimes)
    self.postMessage({ base }, [...moved]);
  } catch (err) {
    self.postMessage({ error: String(err?.stack || err) });
  }
};
