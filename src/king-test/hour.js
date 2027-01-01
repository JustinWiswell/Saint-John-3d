// The light on King Street through the day. Three moods, day, dusk and night, blended by how high
// the sun is: the colours of the sky, the haze and the open shade, the sun itself, and how much of
// the light comes from lamps and windows.
import * as THREE from 'three';
import { shared } from './shade.js';

const DUSK = { zenith: [.080, .098, .205], west: [.80, .32, .15], east: [.15, .13, .22], floor: [.10, .075, .075], fogA: [.125, .12, .20], fogB: [.56, .255, .165], sun: [0, 0, 0], lamp: 1, room: 1, lit: .5, wall: 1,
  sky: [[.058, .082, .20], [.075, .105, .225], [.12, .125, .235], [.30, .225, .31], [.17, .14, .235], [1.02, .345, .115], [1.1, .36, .09], [.235, .15, .225], [1.12, .385, .20], [.085, .085, .14], [.20, .135, .17]] };
const DAY = { zenith: [.26, .35, .52], west: [.62, .64, .66], east: [.56, .60, .66], floor: [.26, .24, .215], fogA: [.52, .62, .73], fogB: [.60, .67, .74], sun: [2.5, 2.2, 1.75], lamp: 0, room: .42, lit: .12, wall: 4.5,
  sky: [[.11, .25, .56], [.12, .26, .56], [.25, .43, .72], [.27, .44, .71], [.52, .63, .75], [.60, .67, .74], [.12, .10, .06], [.80, .82, .85], [.92, .91, .88], [.46, .50, .56], [.50, .53, .58]] };
const NIGHT = { zenith: [.017, .021, .046], west: [.040, .036, .050], east: [.032, .032, .052], floor: [.034, .027, .024], fogA: [.024, .027, .045], fogB: [.034, .032, .045], sun: [0, 0, 0], lamp: 1.08, room: .9, lit: .42, wall: .4,
  sky: [[.006, .010, .026], [.006, .010, .026], [.011, .015, .034], [.013, .016, .034], [.024, .027, .045], [.034, .032, .045], [0, 0, 0], [.024, .024, .036], [.034, .030, .038], [.010, .011, .018], [.012, .012, .018]] };

export const grade = { vignette: 1, bloom: 1, exposure: 1 };
/** day and night: how far from dusk towards each, 0 to 1 (never both). */
export function setHour(day, night) {
  const k = [1 - day - night, day, night], moods = [DUSK, DAY, NIGHT], mix = (get) => moods.reduce((s, m, i) => s + k[i] * get(m), 0), to = (v, get) => v.set(...[0, 1, 2].map((c) => mix((m) => get(m)[c])));
  to(shared.uZenith.value, (m) => m.zenith); to(shared.uWest.value, (m) => m.west); to(shared.uEast.value, (m) => m.east); to(shared.uFloor.value, (m) => m.floor); to(shared.uFogA.value, (m) => m.fogA); to(shared.uFogB.value, (m) => m.fogB);
  shared.uSky.value.forEach((v, i) => to(v, (m) => m.sky[i]));
  const sun = Math.max(0, day * 1.6 - .6); shared.uSun.value.set(...DAY.sun).multiplyScalar(sun);
  shared.uLamp.value = mix((m) => m.lamp); shared.uRoom.value = mix((m) => m.room); shared.uLit.value = mix((m) => m.lit); shared.uWall.value = mix((m) => m.wall);
  grade.vignette = 1 - .75 * day; grade.bloom = 1 - .85 * day; grade.exposure = 1 - .24 * day; shared.uHaze.value = 1 - .6 * day;
}
/** From the sun's height (degrees above the horizon) to those two shares. */
export function sharesAt(elevation) {
  const s = (a, b) => { const t = Math.max(0, Math.min(1, (elevation - a) / (b - a))); return t * t * (3 - 2 * t); };
  return [s(-1.5, 7), 1 - s(-10, -4.5)];
}
const film = (x) => Math.max(0, Math.min(1, (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)));
/** The haze's colour as the finished picture shows it, for the map's own haze to match. */
export function hazeShown(colour, west) { const w = west ** 2.6, a = shared.uFogA.value, b = shared.uFogB.value; for (const [k, c] of [['r', 'x'], ['g', 'y'], ['b', 'z']]) colour[k] = film(1.18 * grade.exposure * (a[c] + (b[c] - a[c]) * w)) ** (1 / 2.2); return colour; } // (the map adds its haze after everything else, so it takes the colour exactly as shown)
