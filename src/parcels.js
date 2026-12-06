// Property lines on the ground, and lookup of the property under a tap.
import * as THREE from 'three';

const CELL = 500; // decimetres (50 m) per index cell

export class ParcelLayer {
  constructor(scene) {
    this.scene = scene;
    this.loaded = false;
    this.visible = false;
    this.grid = new Map();
    this.unitGrid = new Map();
  }

  async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Property data not found (${res.status})`);
    const data = await res.json();
    this.data = data;
    const pos = [];
    data.parcels.forEach((p, i) => {
      const pts = p.p;
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      const n = pts.length / 2;
      for (let k = 0; k < n; k++) {
        const x = pts[k * 2]; const y = pts[k * 2 + 1];
        const j = (k + 1) % n;
        pos.push(x / 10, 0.05, -y / 10, pts[j * 2] / 10, 0.05, -pts[j * 2 + 1] / 10);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      p.bb = [minX, maxX, minY, maxY];
      for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
        for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
          const k = `${gx},${gy}`;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(i);
        }
      }
    });
    for (const u of data.units) {
      const k = `${Math.floor(u.c[0] / CELL)},${Math.floor(u.c[1] / CELL)}`;
      if (!this.unitGrid.has(k)) this.unitGrid.set(k, []);
      this.unitGrid.get(k).push(u);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xfff3c4 }));
    this.lines.visible = this.visible;
    this.scene.add(this.lines);

    this.highlight = new THREE.Group();
    this.highlight.visible = false;
    this.scene.add(this.highlight);
    this.loaded = true;
  }

  setVisible(on) {
    this.visible = on;
    if (this.lines) this.lines.visible = on;
    if (!on && this.highlight) this.highlight.visible = false;
  }

  /** Property at world point (x, z), with any condo units inside it. */
  pick(x, z) {
    const px = x * 10;
    const py = -z * 10;
    const list = this.grid.get(`${Math.floor(px / CELL)},${Math.floor(py / CELL)}`) || [];
    let best = null;
    for (const i of list) {
      const p = this.data.parcels[i];
      const [minX, maxX, minY, maxY] = p.bb;
      if (px < minX || px > maxX || py < minY || py > maxY) continue;
      if (!pointIn(px, py, p.p)) continue;
      // nested lots: prefer the smallest one containing the point
      const area = (maxX - minX) * (maxY - minY);
      if (!best || area < best.area) best = { parcel: p, area };
    }
    if (!best) return null;
    const p = best.parcel;
    const [minX, maxX, minY, maxY] = p.bb;
    const units = [];
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
        for (const u of this.unitGrid.get(`${gx},${gy}`) || []) {
          if (pointIn(u.c[0], u.c[1], p.p)) units.push(u);
        }
      }
    }
    this.show(p);
    return { parcel: p, units };
  }

  show(p) {
    this.highlight.clear();
    const shape = [];
    for (let k = 0; k < p.p.length; k += 2) shape.push(new THREE.Vector2(p.p[k] / 10, -p.p[k + 1] / 10));
    const tris = THREE.ShapeUtils.triangulateShape(shape, []);
    const pos = [];
    for (const t of tris) for (const i of t) pos.push(shape[i].x, 0.06, shape[i].y);
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.highlight.add(new THREE.Mesh(fill, new THREE.MeshBasicMaterial({
      color: 0xffc400, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false,
    })));
    const outline = new THREE.BufferGeometry().setFromPoints(shape.map((v) => new THREE.Vector3(v.x, 0.1, v.y)));
    this.highlight.add(new THREE.LineLoop(outline, new THREE.LineBasicMaterial({ color: 0xffa000 })));
    this.highlight.visible = true;
  }

  clearHighlight() {
    if (this.highlight) this.highlight.visible = false;
  }
}

function pointIn(x, y, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]; const yi = pts[i * 2 + 1];
    const xj = pts[j * 2]; const yj = pts[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
