// Real roof colours from the Province's aerial photos (GeoNB orthoimagery, 10-30 cm, served by
// the NB Department of Natural Resources' public ImageServer). Each 500 m block is fetched once
// as a small JPEG at about 1 m per pixel, and every roof gets the typical colour of the pixels
// inside its outline (shadows and glare left out).
import jpeg from 'jpeg-js';
import { makeProjection } from './osm-process.mjs';
import { unproject } from './terrain.mjs';
import { boxOf } from './roof-shapes.mjs';

export const ORTHO = 'https://gis-erd-der.gnb.ca/server/rest/services/OrthoImagery/NBORTHOS/ImageServer';
export const ORTHO_ATTRIBUTION = 'Aerial photos: GeoNB orthoimagery, Open Government Licence – New Brunswick';
const BLOCK = 500; // metres
const MPP = 1; // metres per pixel

async function get(url, as) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'saint-john-3d-build/0.1 (static site build)' }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** One block of aerial photo: { data (RGBA), width, height, extent { xmin, ymin, xmax, ymax } } in degrees. */
async function fetchBlock(w, s, e, n, width, height) {
  const q = new URLSearchParams({
    bbox: `${w},${s},${e},${n}`, bboxSR: '4326', imageSR: '4326', size: `${width},${height}`,
    format: 'jpg', compressionQuality: '85', bandIds: '0,1,2', f: 'json',
  });
  const meta = await get(`${ORTHO}/exportImage?${q}`, 'json');
  if (!meta.href) throw new Error(meta.error?.message || 'no image');
  const img = jpeg.decode(await get(meta.href), { useTArray: true, formatAsRGBA: true });
  return { data: img.data, width: img.width, height: img.height, extent: meta.extent };
}

/**
 * Typical colour of roof pixels [[r, g, b], …] (0-255): drop the darkest third (shadows,
 * dormers' shade) and the brightest tenth (glare, skylights), then the median of each channel.
 */
export function roofColour(px) {
  if (px.length < 4) return null;
  const lum = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;
  const sorted = px.slice().sort((a, b) => lum(a) - lum(b));
  const keep = sorted.slice(Math.floor(sorted.length / 3), Math.ceil(sorted.length * 0.9));
  if (!keep.length) return null;
  const med = (i) => { const v = keep.map((p) => p[i]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const [r, g, b] = [med(0), med(1), med(2)];
  // green roofs are almost always trees hanging over them: leave those to the style's colour
  if (g > r * 1.12 && g > b * 1.12) return null;
  return (r << 16) | (g << 8) | b;
}

/** Adds `c` (roof colour, 0xRRGGBB) to buildings. Returns counts. */
export async function sampleRoofColours(buildings, bbox, { roads = [], log = console.log } = {}) {
  const proj = makeProjection(bbox);
  const blocks = new Map();
  for (const b of buildings) {
    if (!b.p || b.p.length < 6) continue;
    const ring = [];
    for (let i = 0; i < b.p.length; i += 2) ring.push([b.p[i] / 10, b.p[i + 1] / 10]);
    const k = `${Math.floor(ring[0][0] / BLOCK)},${Math.floor(ring[0][1] / BLOCK)}`;
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push({ b, ring });
  }
  // points along the streets (not bridges): asphalt is grey, so it tells us each photo's colour cast
  const asphalt = new Map();
  for (const r of roads) {
    if (((r.f || 0) & 2) || !['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk'].includes(r.k)) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i] / 10; const ay = r.p[i + 1] / 10; const bx = r.p[i + 2] / 10; const by = r.p[i + 3] / 10;
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4);
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n; const y = ay + ((by - ay) * k) / n;
        const key = `${Math.floor(x / BLOCK)},${Math.floor(y / BLOCK)}`;
        if (!asphalt.has(key)) asphalt.set(key, []);
        asphalt.get(key).push([x, y]);
      }
    }
  }
  let coloured = 0; let failed = 0; let done = 0;
  const shifts = [];
  const gains = [];
  const work = [...blocks.entries()];
  const one = async ([key, list]) => {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const { ring } of list) for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 10; y0 -= 10; x1 += 10; y1 += 10;
    const [s, w] = unproject(proj, x0, y0);
    const [n, e] = unproject(proj, x1, y1);
    let img;
    try {
      img = await fetchBlock(w, s, e, n, Math.ceil((x1 - x0) / MPP), Math.ceil((y1 - y0) / MPP));
    } catch (err) {
      failed++;
      if (failed <= 3) log(`  Roof colours: a block failed (${err.message})`);
      return;
    }
    const { xmin, ymin, xmax, ymax } = img.extent;
    let at = (x, y) => {
      const [lat, lon] = unproject(proj, x, y);
      const c = Math.floor(((lon - xmin) / (xmax - xmin)) * img.width);
      const r = Math.floor(((ymax - lat) / (ymax - ymin)) * img.height);
      if (c < 0 || r < 0 || c >= img.width || r >= img.height) return null;
      const k = (r * img.width + c) * 4;
      return [img.data[k], img.data[k + 1], img.data[k + 2]];
    };
    // white balance: the photo's street pixels averaged to grey
    let gain = [1, 1, 1];
    const road = (asphalt.get(key) || []).map(([x, y]) => at(x, y)).filter((p) => p && exg(p) < 15 && p[0] + p[1] + p[2] > 60);
    if (road.length >= 20) {
      const m = [0, 1, 2].map((i) => road.reduce((t, p) => t + p[i], 0) / road.length);
      const g = (m[0] + m[1] + m[2]) / 3;
      gain = m.map((v) => Math.min(1.5, Math.max(0.7, g / Math.max(1, v))));
    }
    const atRaw = at;
    at = (x, y) => { const p = atRaw(x, y); return p && [Math.min(255, p[0] * gain[0]), Math.min(255, p[1] * gain[1]), Math.min(255, p[2] * gain[2])]; };
    gains.push(gain);
    // points 1 m apart inside each roof
    const roofs = [];
    for (const { b, ring } of list) {
      const box = boxOf(ring);
      if (!box) continue;
      const pts = [];
      const inset = Math.min(1.5, box.Sh * 0.3);
      for (let a = -box.Lh + inset; a <= box.Lh - inset + 1e-6; a += MPP) {
        for (let c = -box.Sh + inset; c <= box.Sh - inset + 1e-6; c += MPP) {
          const x = (box.Lm + a) * box.Lx + (box.Sm + c) * box.Sx;
          const y = (box.Lm + a) * box.Ly + (box.Sm + c) * box.Sy;
          if (inside(x, y, ring)) pts.push([x, y]);
        }
      }
      roofs.push({ b, pts });
    }
    // Photos and outlines can sit a few metres apart (tall buildings lean away from the camera).
    // Line them up: the shift where the roofs hold the least lawn and tree (green) pixels.
    const probe = roofs.filter((r) => r.pts.length >= 6).slice(0, 150);
    let best = [0, 0]; let bestScore = Infinity;
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = -4; dy <= 4; dy++) {
        let score = 0; let n = 0;
        for (const r of probe) for (const [x, y] of r.pts) { const p = at(x + dx, y + dy); if (p) { score += Math.max(0, exg(p)); n++; } }
        if (n && score / n < bestScore) { bestScore = score / n; best = [dx, dy]; }
      }
    }
    shifts.push(best);
    for (const { b, pts } of roofs) {
      const px = [];
      for (const [x, y] of pts) {
        const p = at(x + best[0], y + best[1]);
        if (p && exg(p) < 30) px.push(p); // leave out leaves and grass
      }
      const col = roofColour(px);
      if (col != null) { b.c = col; coloured++; }
    }
    done += list.length;
  };
  // a few blocks at a time: polite to the Province's server, still quick
  for (let i = 0; i < work.length; i += 4) {
    await Promise.all(work.slice(i, i + 4).map(one));
    if (failed > 20 && coloured === 0) throw new Error('aerial photos unreachable');
    if (i % 80 === 0) log(`  Roof colours: ${done} buildings`);
  }
  const mean = (i) => (shifts.reduce((t, v) => t + v[i], 0) / Math.max(1, shifts.length)).toFixed(1);
  const g = [0, 1, 2].map((i) => (gains.reduce((t, v) => t + v[i], 0) / Math.max(1, gains.length)).toFixed(2));
  log(`  Roof colours: street-grey colour balance, average gains R ${g[0]} G ${g[1]} B ${g[2]}`);
  log(`  Roof colours: photos lined up with the outlines by ${mean(0)} m east, ${mean(1)} m north on average`);
  return { coloured, failed, blocks: work.length };
}

/** Excess green (2G - R - B): high on grass and leaves, low on roofs. */
const exg = (p) => 2 * p[1] - p[0] - p[2];

function inside(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
