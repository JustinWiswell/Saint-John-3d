// A visual model only. No changes to the AIS, schedule, tide or property datasets.
import { Vector4 } from 'three';

export const fundy = { value: 1, glsl: 'float' };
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

export function fundyLayer(scene, sun, sky) {
  const ambient = scene.children.find(o => o.isHemisphereLight);
  function setVisible(on) {
    fundy.value = +on;
    sun.color.set(on ? 0xffdbac : 0xfff1dc);
    sun.intensity = on ? 2.65 : 2.1;
    ambient.color.set(on ? 0xc9e1ff : 0xdde8f6);
    ambient.intensity = on ? 1.54 : 1.85;
    scene.fog.color.set(on ? 0xe6e0d8 : 0xd3dee6);
    scene.background.copy(scene.fog.color);
    sky.material.uniforms.haze.value.copy(scene.fog.color);
    sky.material.uniforms.zenith.value.set(on ? 0x417fb6 : 0x5f93cf);
    try { localStorage.setItem('fundy', on ? 'on' : 'off'); } catch { /* private browsing */ }
  }
  setVisible(localStorage.getItem('fundy') !== 'off');
  return { id: 'fundy', setting: true, label: 'Fundy light', swatch: '#247d85',
    note: () => 'Simulated sky and AIS wakes · tilt up to hide lot lines',
    isOn: () => !!fundy.value, setVisible };
}
