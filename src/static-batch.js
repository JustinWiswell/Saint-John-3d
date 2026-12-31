// Phase one: larger same-layer spatial batches, without duplicate fine meshes.
// Keep bridges, tidal water, global polygons and buildings on their original paths.
export const STATIC_BATCH_SIZE = 1000;
const COMPATIBLE = new Set(['road','major','pave','trail','curbwalk','sidewalk','path','marking','water','land','park','pitch','wood','scrub']);
export function staticBatchKey(x,z,layer,global = false) {
  if (global || !COMPATIBLE.has(layer)) return null;
  return `${Math.floor(x / STATIC_BATCH_SIZE)},${Math.floor(z / STATIC_BATCH_SIZE)}:${layer}`;
}
// Visible whenever any original 500 m cell in this batch would have been visible.
// Deliberately conservative at the edge: never hide a formerly visible source cell.
export function staticBatchVisible(cells,x,z,limit) {
  for (const c of cells.values()) if (Math.hypot(c.cx-x,c.cz-z)<limit) return true;
  return false;
}
export function staticBatchFor(batches, key, source, layer) {
  let batch = batches.get(key);
  if (!batch) {
    batch = { layer, cells: new Set(), builders: {}, meshes: [] };
    batches.set(key,batch);
  }
  batch.cells.add(source);
  return batch;
}
