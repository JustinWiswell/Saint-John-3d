// What is left of a map building once the detailed street takes its part of it. Works on a grid of cells.

/** ring: the building's outline in cells. taken(i, j): the street needs this cell.
 *  Returns the building's cells and the ones that stay: pieces at least `thin` cells across. */
export function remains(ring, w, h, taken, thin = 9) {
  const cells = [], free = new Set(), lo = Math.max(0, Math.floor(Math.min(...ring.map((q) => q[1])))), hi = Math.min(h - 1, Math.ceil(Math.max(...ring.map((q) => q[1]))));
  let used = 0;
  for (let j = lo; j <= hi; j++) {
    const xs = []; for (let a = 0, c = ring.length - 1; a < ring.length; c = a++) { const [x1, y1] = ring[a], [x2, y2] = ring[c], y = j + .5; if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1)); }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.round(xs[k])); i < Math.min(w, Math.round(xs[k + 1])); i++) { cells.push(j * w + i); if (taken(i, j)) used++; else free.add(j * w + i); }
  }
  if (used < cells.length * .04) return { cells, keep: new Set(cells) }; // barely touched: it stays whole
  // drop slivers: only squares of free cells that fit inside what is left count, and what they cover
  const r = thin >> 1, keep = new Set(), inside = (i, j) => i < 0 || i >= w || j < 0 || j >= h || free.has(j * w + i);
  for (const k of free) {
    const i = k % w, j = (k - i) / w; let fits = true;
    for (let a = -r; a <= r && fits; a += 1) if (!inside(i + a, j - r) || !inside(i + a, j + r) || !inside(i - r, j + a) || !inside(i + r, j + a) || !inside(i + a, j)) fits = false;
    if (fits) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const q = (j + a) * w + i + b; if (free.has(q)) keep.add(q); }
  }
  return { cells, keep };
}

/** The sides where a kept piece met a part that went: [i0, j0, i1, j1, di, dj, top], with (di, dj) pointing into the piece
 *  and top its height there (heightOf its first few cells, the lowest; a new side starts where that changes). */
export function openSides(cells, keep, w, heightOf) {
  const own = new Set(cells), gone = (k) => own.has(k) && !keep.has(k), sides = [];
  for (const [step, along] of [[1, w], [-1, w], [w, 1], [-w, 1]]) {
    const at = (k) => keep.has(k) && gone(k + step), top = (k) => Math.min(...[0, 1, 2].map((n) => k - n * step).filter((q) => keep.has(q)).map(heightOf));
    for (const k of keep) {
      if (!at(k) || (at(k - along) && Math.abs(top(k - along) - top(k)) < .5)) continue; const y0 = top(k); let n = 1; while (at(k + along * n) && Math.abs(top(k + along * n) - top(k + along * (n - 1))) < .5) n++;
      const i = k % w, j = (k - i) / w;
      if (along === w) { const x = step > 0 ? i + 1 : i; sides.push([x, j, x, j + n, -step, 0, y0]); } else { const y = step > 0 ? j + 1 : j; sides.push([i, y, i + n, y, 0, step > 0 ? -1 : 1, y0]); }
    }
  }
  return sides;
}
