// The map worker: makes the water, roads and bridge barriers as plain arrays on a
// processor core of its own, while the page raises the buildings. The page takes the arrays in
// (World.finishBase) and turns them into meshes. Same code as before (World.computeBase), so the
// map comes out the same; only where it is made changed.
import { ground } from './ground.js';
import { World, sidewalkURL } from './world.js';

// the City's sidewalk lines, for the smooth junctions (src/junction-paving.js); the page loads
// the same file, so it usually comes from the browser's cache
const walks = fetch(sidewalkURL).then((r) => (r.ok ? r.json() : null)).catch(() => null);

self.onmessage = async (e) => {
  try {
    const t0 = performance.now();
    const { ground: g, data } = e.data;
    Object.assign(ground, g, { ready: true });
    const base = new World(null).computeBase(data, true, await walks); // (the page draws the ground blocks)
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
