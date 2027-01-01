// Which part of a building stands on a lot, for raising the property line to the roof. A building in
// the lidar map can span a whole row of lots; each lot owns only its slice.
import clip from 'polygon-clipping';

const area = (ring) => { let s = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return Math.abs(s / 2); };

/**
 * lot, building: rings of [x, z] in metres. Returns { pieces, whole }: the outlines of the building's
 * parts on the lot, and whether that is (nearly) all of the building.
 */
export function lotOnRoof(lot, building) {
  const pieces = clip.intersection([lot], [building]).map((poly) => poly[0].slice(0, -1)).filter((r) => r.length > 2 && area(r) > 4);
  return { pieces, whole: pieces.reduce((s, r) => s + area(r), 0) > 0.9 * area(building) };
}
