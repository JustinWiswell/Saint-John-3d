// The harbour floor: the Canadian Hydrographic Service's NONNA bathymetry (survey soundings
// gridded at 10 m, "CHS NONNA 10", with the 100 m grid as a fallback), read from CHS's public
// map server (WCS, no key, no account). Licence: Open Government Licence - Canada; CHS says the
// grid is NOT for navigation.
//
// Depths are in metres below chart datum (lowest normal tide), positive down; drying banks are
// negative. The map is drawn with mean water level at 0, so a sounding becomes the height
// -(depth) - mwl, where mwl is the mean water level above chart datum at Saint John.
//
// Lidar can't see under water (HRDEM is flattened at the water surface), so this is the only
// source for the ground under the harbour.

export const BATHY_ATTRIBUTION = 'Harbour depths: CHS NONNA bathymetry (Fisheries and Oceans Canada), Open Government Licence – Canada, not for navigation';
export const NONNA_WCS = 'https://nonna-geoserver.data.chs-shc.ca/geoserver/wcs';

async function get(url, as = 'text') {
  const res = await fetch(url, { headers: { 'User-Agent': 'saint-john-3d-build/0.1 (static site build, cached monthly)' } });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  return as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : res.text();
}

/** Coverage ids in a WCS 2.0 capabilities document. */
export function coverageIds(xml) {
  return [...xml.matchAll(/<wcs:CoverageId>([^<]+)<\/wcs:CoverageId>/g)].map((m) => m[1].trim());
}

/** The NONNA grids to try, finest first: ids that mention NONNA and 10, then 100. */
export function pickNonna(ids) {
  const nonna = ids.filter((id) => /nonna/i.test(id));
  const has = (n) => nonna.filter((id) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(id));
  return [...has(10), ...has(100)];
}

/** Axis labels from DescribeCoverage ("Lat Long", "x y" ...), latitude first or not. */
export function axisLabels(xml) {
  const m = xml.match(/axisLabels="([^"]+)"/);
  const labels = m ? m[1].trim().split(/\s+/) : ['Lat', 'Long'];
  const isLat = (l) => /^(lat|y|n|north)/i.test(l);
  const lat = labels.find(isLat) || labels[0];
  const lon = labels.find((l) => l !== lat) || labels[1];
  return { lat, lon };
}

/**
 * Download the NONNA grid over bbox (degrees). Returns { west, north, dx, dy, W, H, z: Float32Array
 * of depths (NaN = no sounding), id } or throws.
 */
export async function downloadNonna(bbox, { log = console.log, cache } = {}) {
  const { fromArrayBuffer } = await import('geotiff');
  let tif = cache ? await cache.get() : null;
  let id = tif?.id;
  if (!tif) {
    const caps = await get(`${NONNA_WCS}?service=WCS&version=2.0.1&request=GetCapabilities`);
    const ids = pickNonna(coverageIds(caps));
    log(`NONNA coverages offered: ${ids.join(', ') || 'none'}`);
    if (!ids.length) throw new Error('no NONNA coverage in the capabilities');
    const m = 0.01; // margin, degrees
    let lastErr;
    for (const cid of ids) {
      try {
        const desc = await get(`${NONNA_WCS}?service=WCS&version=2.0.1&request=DescribeCoverage&coverageId=${encodeURIComponent(cid)}`);
        // a grid stored in degrees is cut by its own axes; a projected one is asked in degrees
        const geographic = /EPSG\D+4326/.test(desc.match(/srsName="([^"]+)"/)?.[1] || 'EPSG/0/4326');
        const ax = geographic ? axisLabels(desc) : { lat: 'Lat', lon: 'Long' };
        const crs = geographic ? '' : `&subsettingCrs=${encodeURIComponent('http://www.opengis.net/def/crs/EPSG/0/4326')}&outputCrs=${encodeURIComponent('http://www.opengis.net/def/crs/EPSG/0/4326')}`;
        const url = `${NONNA_WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${encodeURIComponent(cid)}`
          + `&subset=${ax.lat}(${bbox.south - m},${bbox.north + m})&subset=${ax.lon}(${bbox.west - m},${bbox.east + m})${crs}&format=image/tiff`;
        log(`Reading harbour depths: ${cid} (axes ${ax.lat}, ${ax.lon})`);
        const buf = await get(url, 'buffer');
        if (buf.subarray(0, 2).toString() !== 'II' && buf.subarray(0, 2).toString() !== 'MM') throw new Error(`not a GeoTIFF: ${buf.subarray(0, 200).toString()}`);
        tif = { id: cid, buf };
        id = cid;
        if (cache) await cache.put(tif);
        break;
      } catch (err) {
        lastErr = err;
        log(`  ${cid} failed: ${err.message}`);
      }
    }
    if (!tif) throw lastErr;
  }
  const t = await fromArrayBuffer(tif.buf.buffer.slice(tif.buf.byteOffset, tif.buf.byteOffset + tif.buf.byteLength));
  const img = await t.getImage();
  const [west, south, east, north] = img.getBoundingBox();
  const W = img.getWidth();
  const H = img.getHeight();
  const [band] = await img.readRasters();
  const nodata = img.getGDALNoData();
  const z = new Float32Array(W * H);
  let n = 0;
  for (let k = 0; k < z.length; k++) {
    const v = band[k];
    const bad = !Number.isFinite(v) || (nodata != null && Math.abs(v - nodata) < 1e-3) || Math.abs(v) > 1000;
    z[k] = bad ? NaN : v;
    if (!bad) n++;
  }
  log(`Harbour depths: ${id}, ${W} x ${H} cells (${(((east - west) / W) * 78476).toFixed(0)} m), ${n} with soundings`);
  return { id, west, north, dx: (east - west) / W, dy: (north - south) / H, W, H, z };
}

/**
 * Mean of the soundings within `r` metres of (lat, lon), or NaN. deg: metres per degree { mLat, mLon }.
 */
export function depthAt(g, lat, lon, r, deg) {
  const ci = (lon - g.west) / g.dx;
  const cj = (g.north - lat) / g.dy;
  const ri = Math.max(0.5, r / (g.dx * deg.mLon));
  const rj = Math.max(0.5, r / (g.dy * deg.mLat));
  let sum = 0; let n = 0;
  for (let j = Math.floor(cj - rj); j <= Math.floor(cj + rj); j++) {
    if (j < 0 || j >= g.H) continue;
    for (let i = Math.floor(ci - ri); i <= Math.floor(ci + ri); i++) {
      if (i < 0 || i >= g.W) continue;
      const v = g.z[j * g.W + i];
      if (!Number.isNaN(v)) { sum += v; n++; }
    }
  }
  return n ? sum / n : NaN;
}

/**
 * Seabed heights on the map's ground grid (metres, mean water level = 0), NaN where there are no
 * soundings. sign: +1 when the grid holds depths (positive down, the CHS convention), -1 when it
 * holds heights; worked out from the data when not given (most of a harbour is under water).
 */
export function bedOnGrid(g, terrain, proj, mwl, { sign } = {}) {
  const { nx, nz, x0, z0, cell } = terrain;
  const raw = new Float32Array(nx * nz);
  const vals = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const north = -(z0 + j * cell);
      const x = x0 + i * cell;
      const v = depthAt(g, proj.lat0 + north / proj.mLat, proj.lon0 + x / proj.mLon, cell / 2, proj);
      raw[j * nx + i] = v;
      if (!Number.isNaN(v)) vals.push(v);
    }
  }
  if (sign == null) {
    vals.sort((a, b) => a - b);
    sign = vals.length && vals[vals.length >> 1] < 0 ? -1 : 1;
  }
  const bed = new Float32Array(nx * nz);
  for (let k = 0; k < bed.length; k++) bed[k] = Number.isNaN(raw[k]) ? NaN : -sign * raw[k] - mwl;
  return { bed, sign, count: vals.length };
}
