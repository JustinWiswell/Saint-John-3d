// The night's shared shader values (set by night.js each time the light changes; read by the
// sky, water and building shaders). Kept apart so those modules don't import night.js itself.
import { Vector3 } from 'three';

export const night = { value: 0, glsl: 'float' }; // 0 = day .. 1 = full night (sky, water)
export const lightsOn = { value: 0, glsl: 'float' }; // 0 = lights off .. 1 = city lights on
export const litHome = { value: 0, glsl: 'float' }; // share of home windows lit now
export const litWork = { value: 0, glsl: 'float' }; // share of office windows lit now
// what the dimmer takes away, given back to things that glow (so a lit window stays lit)
export const glowGain = { value: new Vector3(1, 1, 1), glsl: 'vec3' };
// how much the night tone curve greys colours (0..0.55), undone for glowing colours
export const glowSat = { value: 0, glsl: 'float' };
/** GLSL: a glowing colour that comes out as itself after the night tone curve. */
export const glowGLSL = `vec3 nightGlow(vec3 c) {
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  return max((c - glowSat * l) / (1.0 - glowSat), 0.0) * glowGain;
}`;

// ---------- the sun and the clock (plain functions, tested in scripts/night.test.mjs) ----------

const LAT = 45.273; const LON = -66.063; // Saint John

/** The sun's height above the horizon in degrees at time ms (good to a fraction of a degree). */
export function sunElevation(ms, lat = LAT, lon = LON) {
  const rad = Math.PI / 180;
  const d = ms / 86400000 - 10957.5; // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
}

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How dark it is: 0 with the sun 4 degrees up, 1 at the end of nautical twilight (-10). */
export const darkness = (elev) => smooth(4, -10, elev);

// Saint John's clock (Atlantic time), for when people are home and awake
const tzFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Moncton', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
let tzKey = null; let tzOff = -4;
export function localHour(ms) {
  const key = Math.floor(ms / 3.6e6);
  if (key !== tzKey) {
    tzKey = key;
    const parts = tzFmt.formatToParts(new Date(key * 3.6e6));
    const h = +parts.find((p) => p.type === 'hour').value;
    tzOff = h - new Date(key * 3.6e6).getUTCHours();
    if (tzOff > 12) tzOff -= 24; if (tzOff < -12) tzOff += 24;
  }
  return (((ms / 3.6e6) + tzOff) % 24 + 24) % 24;
}

// share of windows lit by hour of the day (simulated: a typical weekday)
export const HOME = [[0, 0.3], [2, 0.12], [5, 0.1], [6.5, 0.32], [8, 0.2], [16, 0.3], [18, 0.62], [22, 0.58], [24, 0.3]];
export const WORK = [[0, 0.06], [6, 0.06], [7.5, 0.7], [16.5, 0.7], [18.5, 0.3], [21, 0.12], [23, 0.06], [24, 0.06]];
export function curve(table, h) {
  for (let i = 1; i < table.length; i++) {
    const [h1, v1] = table[i];
    if (h <= h1) { const [h0, v0] = table[i - 1]; return v0 + (v1 - v0) * (h - h0) / (h1 - h0); }
  }
  return table[table.length - 1][1];
}

