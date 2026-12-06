// "Open in Maps" links for a parcel: its centre point turned back into latitude/longitude,
// then a plain maps URL that the phone hands to Apple Maps or Google Maps. No keys, no cost.

/**
 * A point inside the parcel, in the same decimetre units as the parcel outline.
 * Uses the area-weighted centre; for L- or U-shaped lots where that falls outside,
 * uses the tapped point instead (which is always on the lot).
 */
export function parcelCentre(pts, fallback, inside) {
  const n = pts.length / 2;
  let a = 0; let cx = 0; let cy = 0;
  for (let k = 0; k < n; k++) {
    const x0 = pts[k * 2]; const y0 = pts[k * 2 + 1];
    const j = (k + 1) % n;
    const x1 = pts[j * 2]; const y1 = pts[j * 2 + 1];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) return fallback;
  const pt = [cx / (3 * a), cy / (3 * a)];
  return !inside || inside(pt[0], pt[1], pts) ? pt : fallback;
}

/** Map coordinates (decimetres east/north of the map's centre) back to latitude/longitude. */
export function toLatLon([x, y], origin) {
  return { lat: origin.lat + y / 10 / origin.mLat, lon: origin.lon + x / 10 / origin.mLon };
}

const r6 = (v) => v.toFixed(6);

/** Apple Maps: a pin at the exact spot, labelled with the address. Opens the Maps app on iPhone. */
export function appleMapsUrl({ lat, lon }, label) {
  const q = label ? `&q=${encodeURIComponent(label)}` : '';
  return `https://maps.apple.com/?ll=${r6(lat)},${r6(lon)}${q}`;
}

/** Google Maps: a pin at the exact spot. Opens the Google Maps app if installed, else the website. */
export function googleMapsUrl({ lat, lon }) {
  return `https://www.google.com/maps/search/?api=1&query=${r6(lat)}%2C${r6(lon)}`;
}

/** iPhone / iPad (newer iPads report themselves as a Mac with a touch screen). */
export function isApple(nav = globalThis.navigator) {
  if (!nav) return false;
  return /iPhone|iPad|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}
