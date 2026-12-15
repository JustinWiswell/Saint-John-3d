import { decodeDataset } from './packed-v2.js';
// Smaller map files: shape coordinates stored as steps from the previous point instead of whole
// numbers. Saint John's corners sit a few metres apart, so "+34, -12" is much shorter than
// "-21854, -12110", and it compresses better too (map.json about 37% smaller over the wire).
// Nothing is lost: the client adds the steps back up to the same whole decimetres.
// The site's build packs the published copies (scripts/pack-data.mjs); files without a `packed`
// list (local test data, older copies) are read as they are.

/** Turn each item's flat [x, y, x, y, ...] `p` into steps, in the listed sections. */
export function pack(data, sections) {
  const done = [];
  for (const s of sections) {
    const items = data[s];
    if (!Array.isArray(items) || !items.length) continue;
    // whole numbers only, so adding the steps back up is exact
    if (!items.every((it) => Array.isArray(it?.p) && it.p.every(Number.isInteger))) continue;
    for (const it of items) {
      const p = it.p;
      for (let i = p.length - 1; i >= 2; i--) p[i] -= p[i - 2];
    }
    done.push(s);
  }
  if (done.length) data.packed = done;
  return data;
}

/** Undo pack() in place (does nothing to a file that isn't packed). */
export function unpack(data) {
  decodeDataset(data);
  for (const s of data?.packed || []) {
    for (const it of data[s] || []) {
      const p = it.p;
      for (let i = 2; i < p.length; i++) p[i] += p[i - 2];
    }
  }
  if (data) delete data.packed;
  return data;
}

/**
 * Store each item's flat `p` coordinates in the listed sections as an Int32Array instead of a
 * plain array: a quarter of the memory on a phone (plain arrays of numbers cost 8 bytes each,
 * plus slack). Only for sections whose shapes are read, never grown (not roads: road-join
 * extends them).
 */
export function compactShapes(data, sections) {
  for (const s of sections) {
    for (const it of data?.[s] || []) {
      if (Array.isArray(it?.p) && it.p.every(Number.isInteger)) it.p = Int32Array.from(it.p);
    }
  }
  return data;
}

/** Flat [x, z, x, z, …] outline back to [[x, z], …] pairs, for code that walks rings. */
export function pairsOf(flat) {
  const out = new Array(flat.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = [flat[i * 2], flat[i * 2 + 1]];
  return out;
}
