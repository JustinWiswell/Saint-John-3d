// A visual model only. No changes to the AIS, schedule, tide or property datasets.
import { Vector4 } from 'three';
import { PC } from './pc-look.js';

export const fundy = { value: 1, glsl: 'float' };
// Shared by the sky, water, building kit and camera. The comparison never changes geometry.
export const daylight = { value: 1, glsl: 'float' };
export const maxWakes = 4;
export const sterns = Array.from({ length: maxWakes }, () => new Vector4());
export const wakes = Array.from({ length: maxWakes }, () => new Vector4());
export const count = { value: 0, glsl: 'int' };

// Keep the nearest visible, moving AIS hulls. Use the rendered hull after
// clearance adjustments. Never draw a trail from a previous scrub position.
export function updateWakes(traffic, focus) {
  count.value = 0;
  if (!fundy.value || !traffic.group.visible || !traffic.aisShips) return;
  for (const ship of traffic.aisShips.values()) {
    const h = ship.hull;
    const s = ship.state;
    if (!ship.mesh.visible || !h || !s || s.future || s.quiet ||
        !Number.isFinite(s.sog) || s.sog < 1 || s.sog > 70 ||
        !Number.isFinite(h.ang) || !(ship.beam > 0 && h.length > 0)) continue;
    const d = (focus.x - h.x) ** 2 + (focus.z - h.z) ** 2;
    if (!(d < 2200 ** 2)) continue;
    let i = 0;
    while (i < count.value && wakes[i].w <= d) i++;
    if (i === maxWakes) continue;
    count.value = Math.min(maxWakes, count.value + 1);
    for (let j = count.value - 1; j > i; j--) {
      sterns[j].copy(sterns[j - 1]);
      wakes[j].copy(wakes[j - 1]);
    }
    const x = Math.cos(h.ang), z = -Math.sin(h.ang);
    sterns[i].set(h.x - x * h.length * 0.46, h.z - z * h.length * 0.46, x, z);
    wakes[i].set(Math.min(22, ship.beam * 0.42), Math.min(320, 22 * s.sog),
      Math.min(1, (s.sog - 1) / 7), d);
  }
}

const classic = { sun: 0xfff1dc, direct: 2.1, sky: 0xdde8f6, fill: 1.85, horizon: 0xd3dee6, zenith: 0x5f93cf };
const afternoon = { sun: 0xffdbac, direct: 2.65, sky: 0xc9e1ff, fill: 1.54, horizon: 0xe6e0d8, zenith: 0x417fb6 };
const clear = { sun: 0xfff0db, direct: 2.48, sky: 0xbcd9ff, fill: 1.13, horizon: 0x9fbfd7, zenith: 0x2361a1 };
// PeopleCity look: white light, stone paper at the horizon, map-water blue overhead, no clouds
const paper = { sun: 0xffffff, direct: 1.25, sky: 0xffffff, fill: 1.75, horizon: 0xf4f3f1, zenith: 0xd9e3e9 };

// The daytime light the last apply() chose, for night.js to dim from (version bumps on change).
export const lightState = { day: null, version: 0 };

export function fundyLayer(scene, sun, sky) {
  const ambient = scene.children.find(o => o.isHemisphereLight);
  let enhanced = true;
  function apply() {
    daylight.value = fundy.value && enhanced ? 1 : 0;
    const p = PC.on ? paper : !fundy.value ? classic : enhanced ? clear : afternoon;
    sun.color.set(p.sun);
    sun.intensity = p.direct;
    ambient.color.set(p.sky);
    ambient.intensity = p.fill;
    scene.fog.color.set(p.horizon);
    scene.background.copy(scene.fog.color);
    sky.material.uniforms.haze.value.copy(scene.fog.color);
    sky.material.uniforms.zenith.value.set(p.zenith);
    lightState.day = { sun: sun.color.clone(), direct: p.direct, sky: ambient.color.clone(), fill: p.fill,
      horizon: scene.fog.color.clone(), zenith: sky.material.uniforms.zenith.value.clone() };
    lightState.version++;
  }
  function setVisible(on) {
    fundy.value = +on;
    apply();
    try { localStorage.setItem('fundy', on ? 'on' : 'off'); } catch { /* private browsing */ }
  }
  const compare = new URLSearchParams(location.search).get('compare') === '1';
  fundy.value = PC.on ? 0 : 1; // always on (an old stored 'off' is ignored); off in the PeopleCity look
  apply();
  return { id: 'fundy', setting: true, label: 'Fundy light', swatch: '#247d85',
    note: () => 'Simulated sky and AIS wakes · tilt up to hide lot lines',
    isOn: () => !!fundy.value, setVisible,
    comparison: compare && { id: 'daylight', setting: true, label: 'Clear daylight', swatch: '#366aa0',
      note: () => 'Compare lighting and materials with the first Fundy preview',
      isOn: () => !!daylight.value,
      setVisible(on) { fundy.value = 1; enhanced = on; apply(); } } };
}
