// Map layers: extra things drawn over the map that can be switched on and off from the
// 🗂 Layers menu. Each layer is an object with { id, icon, label, swatch, note(), setVisible(on) }
// and is added with menu.add(layer). The menu remembers which layers were on.
import * as THREE from 'three';
import { onGround } from './ground.js';
import { lotShape, lotFill, onLot } from './parcels.js';
import { isVacant } from './vacant.js';

const VACANT_COLOUR = 0xff8a1f; // orange: clear of the magenta selection, the blue water and the green parks

/**
 * Detailed buildings: a setting rather than an overlay. On = the building kit (walls, windows,
 * roofs); off = plain lidar blocks, lighter on the phone. It keeps its own memory ('look') and
 * isn't counted on the Layers button.
 */
export class DetailedBuildingsLayer {
  constructor(getLook, setLook) {
    this.id = 'detailed';
    this.icon = '🏠';
    this.label = 'Detailed buildings';
    this.swatch = '#8a5a44';
    this.setting = true;
    this.getLook = getLook;
    this.setLook = setLook;
  }

  isOn() { return this.getLook() !== 'basic'; }

  note() { return this.isOn() ? 'Walls, windows and roofs. Off: plain blocks, lighter' : 'Plain blocks. On: walls, windows and roofs'; }

  setVisible(on) { this.setLook(on ? 'detailed' : 'basic'); }
}

/** Vacant land: every lot whose property description says it's vacant (see vacant.js). */
export class VacantLayer {
  constructor(scene, parcels) {
    this.id = 'vacant';
    this.icon = '🟧';
    this.label = 'Vacant land';
    this.swatch = '#ff8a1f';
    this.scene = scene;
    this.parcels = parcels;
    this.group = null;
    this.lots = null;
  }

  /** The vacant lots, found once from the property data. */
  find() {
    if (!this.lots && this.parcels.loaded) this.lots = this.parcels.data.parcels.filter((p) => isVacant(p.d));
    return this.lots;
  }

  note() {
    const lots = this.find();
    if (!lots) return 'Loading property data…';
    return `${lots.length.toLocaleString('en-CA')} lots described as vacant`;
  }

  build() {
    const lots = this.find();
    if (!lots || this.group) return;
    const fill = [];
    const line = [];
    for (const p of lots) {
      const shape = lotShape(p);
      lotFill(shape, fill, -0.05);
      // outline: follow the ground like the lot lines do
      const n = shape.length;
      for (let i = 0; i < n; i++) {
        const a = shape[i];
        const b = shape[(i + 1) % n];
        const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 12));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps; const t1 = (s + 1) / steps;
          const x0 = a.x + (b.x - a.x) * t0; const z0 = a.y + (b.y - a.y) * t0;
          const x1 = a.x + (b.x - a.x) * t1; const z1 = a.y + (b.y - a.y) * t1;
          line.push(x0, 0, z0, x1, 0, z1);
        }
      }
    }
    // outline heights: on the ground, just above the fill
    for (let i = 0; i < line.length; i += 3) line[i + 1] = onLot(line[i], line[i + 2]) + 0.05;
    this.group = new THREE.Group();
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fill, 3));
    this.group.add(new THREE.Mesh(fg, onGround(new THREE.MeshBasicMaterial({ toneMapped: false,
      color: VACANT_COLOUR, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false,
    }))));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    this.group.add(new THREE.LineSegments(lg, onGround(new THREE.LineBasicMaterial({ toneMapped: false, color: 0xffa040 }))));
    this.group.visible = false;
    this.scene.add(this.group);
  }

  setVisible(on) {
    if (on) this.build();
    if (this.group) this.group.visible = on;
  }
}

/** Transit map: every Saint John Transit route on its streets, and every stop painted on the ground. */
export class TransitLayer {
  constructor(traffic) {
    this.id = 'transit';
    this.icon = '🚌';
    this.label = 'Transit map';
    this.swatch = '#1b4a8d';
    this.swatchStyle = 'background:linear-gradient(135deg,#1b4a8d 0 20%,#ec6631 20% 40%,#fac938 40% 60%,#8d0074 60% 80%,#71b64b 80%);border:2px solid #fff';
    this.traffic = traffic;
  }

  note() {
    const d = this.traffic.buses?.data;
    if (!d) return this.traffic.loaded ? 'No bus timetable available' : 'Loading bus routes…';
    const stops = new Set(d.patterns.flatMap((p) => p.st)).size;
    return `${d.routes.length} bus routes and ${stops} stops, from the city's transit data`;
  }

  setVisible(on) { this.traffic.showBusRoutes(on); }
}

/** The 🗂 Layers button and its drop-down list of switches. */
export class LayersMenu {
  constructor({ button, panel, list }) {
    this.button = button;
    this.panel = panel;
    this.list = list;
    this.layers = [];
    this.on = new Set(JSON.parse(localStorage.getItem('layers-on') || '[]'));
    this.ready = false;
    button.addEventListener('click', () => (this.open ? this.close() : this.show()));
  }

  get open() { return !this.panel.classList.contains('hidden'); }

  add(layer) {
    this.layers.push(layer);
    this.render();
  }

  /** Call once the data the layers draw from has loaded: puts back the layers that were on. */
  start() {
    this.ready = true;
    for (const l of this.layers) if (!l.isOn) l.setVisible(this.on.has(l.id));
    this.render();
  }

  show() {
    this.render();
    this.panel.classList.remove('hidden');
    this.button.classList.add('on');
  }

  close() {
    this.panel.classList.add('hidden');
    this.button.classList.remove('on');
  }

  isOn(layer) { return layer.isOn ? layer.isOn() : this.on.has(layer.id); }

  /** Switch a layer on (from search: a project found while its layer is off). */
  turnOn(layer) {
    if (this.isOn(layer)) return;
    this.toggle(layer);
  }

  toggle(layer) {
    if (!this.ready) return;
    if (layer.isOn) { layer.setVisible(!layer.isOn()); this.render(); return; }
    const on = !this.on.has(layer.id);
    if (on) this.on.add(layer.id); else this.on.delete(layer.id);
    localStorage.setItem('layers-on', JSON.stringify([...this.on]));
    layer.setVisible(on);
    this.render();
  }

  render() {
    this.list.replaceChildren(...this.layers.flatMap((l) => {
      const li = document.createElement('li');
      const on = this.isOn(l);
      li.className = on ? 'on' : '';
      li.setAttribute('role', 'switch');
      li.setAttribute('aria-checked', String(on));
      li.innerHTML = `<span class="sw" style="${l.swatchStyle || `--c:${l.swatch}`}"></span><span class="tx"><b></b><small></small></span><span class="tg"></span>`;
      li.querySelector('b').textContent = l.label;
      li.querySelector('small').textContent = l.note();
      li.addEventListener('click', () => this.toggle(l));
      if (!on || !l.choices) return li;
      const row = document.createElement('li');
      row.className = 'layer-choices';
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', l.label);
      for (const label of Object.keys(l.choices)) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = label;
        option.setAttribute('aria-pressed', String(l.selected() === label));
        option.addEventListener('click', () => {
          l.choose(label);
          for (const b of row.children) b.setAttribute('aria-pressed', String(b === option));
        });
        row.append(option);
      }
      return [li, row];
    }));
    const count = this.layers.filter((l) => !l.setting && this.on.has(l.id)).length;
    this.button.dataset.count = count ? String(count) : '';
  }
}
