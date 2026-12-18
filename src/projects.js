// Saint John development projects: the shared "Saint John development pipeline" list that Justin
// and friends keep in a Google Sheet. .github/workflows/projects.yml copies it into the site once a
// day (live/projects.json), so the app never reaches Google. Each project is placed on the map from
// its name ("110 Westmorland Road - 30 units") using the city's own address list (the property
// roll) and street names, all on the phone. A project whose place can't be read from its name
// (a building name, or a town outside the map) isn't drawn; it is still in 🔍 Search.
import * as THREE from 'three';
import { ground } from './ground.js';
import { NEIGHBOURHOODS } from './neighbourhoods.js';
import { liveUrls, fetchFirst } from './live-data.js';
import { pointIn } from './parcels.js';

// Status colours: kept clear of the selection magenta and the vacant-land orange.
export const STATUS = [
  { re: /under construction|u\/c/i, label: 'Under construction', colour: '#f5b301' },
  { re: /mixed/i, label: 'Mixed', colour: '#a3c635' },
  { re: /approved/i, label: 'Approved', colour: '#22b45a' },
  { re: /propos/i, label: 'Proposed', colour: '#3d8bfd' },
  { re: /complete/i, label: 'Completed', colour: '#8d99a6' },
  { re: /limbo|hold/i, label: 'Limbo', colour: '#9b6cf0' },
  { re: /reject/i, label: 'Rejected', colour: '#d64545' },
  { re: /dead|cancel/i, label: 'Dead', colour: '#5c6470' },
];
const OTHER = { label: '', colour: '#c9a227' };
export const statusOf = (s) => STATUS.find((x) => x.re.test(s || '')) || { ...OTHER, label: s || '' };

// Towns beyond the map's edge: their projects are listed but not placed (their street names can
// match a Saint John street of the same name).
const OUTSIDE = /rothesay|quispamsis|hampton|grand bay|westfield|kennebecasis/i;

// Projects whose place the name doesn't give are pinned by hand in map.config.json projectPlaces
// ({ name, at: [lat, lon] }): the project whose name starts with name goes at that point.

// Street-type words: "Loch Lomond" means Loch Lomond Rd; "Main & Albert Street" is two streets.
const TYPES = new Set(['st', 'street', 'ave', 'avenue', 'av', 'rd', 'road', 'dr', 'drive', 'cres', 'crescent', 'cr', 'crt', 'court', 'ct',
  'ln', 'lane', 'terr', 'terrace', 'tr', 'pl', 'place', 'blvd', 'boulevard', 'way', 'row', 'loop', 'hill', 'sq', 'square', 'ext', 'extension', 'pkwy', 'parkway']);
const DIRS = new Set(['e', 'east', 'w', 'west', 'n', 'north', 's', 'south']);
const SAME = [['st', 'street', 'saint'], ['ave', 'avenue', 'av'], ['rd', 'road'], ['dr', 'drive'], ['cres', 'crescent', 'cr'], ['crt', 'court', 'ct'],
  ['ln', 'lane'], ['terr', 'terrace', 'tr'], ['pl', 'place'], ['blvd', 'boulevard'], ['sq', 'square'], ['ext', 'extension'], ['pkwy', 'parkway'],
  ['mt', 'mount'], ['w', 'west'], ['e', 'east'], ['n', 'north'], ['s', 'south']];
const CANON = new Map();
for (const g of SAME) for (const w of g) CANON.set(w, g[0]);
const canon = (w) => CANON.get(w) || w;
export const words = (t) => String(t || '').toLowerCase().replace(/[.,#'’]/g, ' ').split(/[\s\-/]+/).filter(Boolean);

/** Is one word a one-letter slip of the other ("Lomand" for "Lomond")? Long words only. */
function near(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
const same = (q, w) => canon(q) === canon(w) || near(q, w);

/** A project's name without the status in brackets: "Fundy Quay - 677 units". */
export function cleanName(name) {
  return String(name || '').replace(/\s*\((?:proposed|approved|u\/c|completed?|limbo|dead|rejected|mixed)[^)]*\)\s*$/i, '').replace(/\s*-\s*$/, '').trim();
}

/**
 * What a project's name says about where it is: house numbers and a street, two streets that
 * cross, or a street alone. null for a name with no street in it ("Fundy Quay").
 */
export function readPlace(p) {
  const text = (p.addr || cleanName(p.name).split(/\s+-\s+/)[0]).trim();
  const cross = text.split(/\s*(?:&|@|\band\b|\bat\b)\s*/i);
  if (cross.length === 2 && cross[0] && cross[1]) {
    let [a, b] = cross.map((s) => words(s).filter((w) => !/^\d/.test(w)));
    // "Main & Albert Street": the first borrows the second's type
    if (a.length && !TYPES.has(a[a.length - 1]) && TYPES.has(b[b.length - 1])) a = [...a, b[b.length - 1]];
    return { cross: [a, b] };
  }
  const m = text.match(/^(\d+)[a-z]?(?:\s*-\s*(\d+))?\s+(.+)$/i);
  if (m) {
    const lo = Number(m[1]); const hi = m[2] ? Number(m[2]) : lo;
    return { nums: [lo, hi], street: words(m[3]) };
  }
  const w = words(text);
  // a street alone only if the name ends in a street type ("Berryman Street", not "Sims Building")
  if (w.length >= 2 && TYPES.has(w[w.length - 1])) return { street: w };
  return null;
}

/**
 * How well a street's words fit the words asked for: every word asked must be there (allowing a
 * one-letter slip and short forms); type and direction words left over cost a little, other
 * words a lot. null if it doesn't fit at all.
 */
export function streetFit(ask, have) {
  const askName = ask.filter((w) => !TYPES.has(w));
  const askType = ask.filter((w) => TYPES.has(w));
  if (!askName.length) return null;
  const used = new Set();
  for (const q of ask) {
    const k = have.findIndex((w, i) => !used.has(i) && same(q, w));
    if (k < 0) return null;
    used.add(k);
  }
  let cost = 0;
  have.forEach((w, i) => {
    if (used.has(i)) return;
    cost += TYPES.has(w) ? (askType.length ? 5 : 0.2) : DIRS.has(w) ? 1 : 10;
  });
  return cost;
}

/** Where a neighbourhood is on the map (metres), from its name, or null. */
function nbPlace(nb, origin) {
  if (!nb || !origin) return null;
  const n = words(nb).join(' ');
  const hit = NEIGHBOURHOODS.find((h) => { const w = words(h.name).join(' '); return w.startsWith(n) || n.startsWith(w); });
  if (!hit) return null;
  return { x: (hit.lon - origin.lon) * origin.mLon, z: -(hit.lat - origin.lat) * origin.mLat };
}

/**
 * Place every project: { x, z } in map metres, how (address / street / crossing), and the
 * address or street name it was matched to. addresses and streets are the 🔍 Search lists.
 */
export function placeProjects(projects, { addresses, streets, origin, listed: listedPlaces = [] }) {
  const byStreet = new Map(); // street words joined -> addresses
  for (const a of addresses || []) {
    if (!byStreet.has(a.street)) byStreet.set(a.street, []);
    byStreet.get(a.street).push(a);
  }
  const streetKeys = [...byStreet.keys()].map((k) => ({ k, w: k.split(' ') }));
  const dist = (p, q) => (q ? Math.hypot(p.x - q.x, p.z - q.z) : 0);
  /** The best-fitting candidates, nearest the neighbourhood when it's a tie. */
  const best = (cands, fit, at) => {
    let out = null; let score = Infinity;
    for (const c of cands) {
      const f = fit(c);
      if (f == null) continue;
      const s = f + dist(c, at) / 2000; // 2 km nearer is worth one leftover word like "E"
      if (s < score) { score = s; out = c; }
    }
    return out;
  };
  const streetPoints = (s) => {
    const pts = [];
    for (const r of s.roads) for (let k = 0; k < r.p.length; k += 2) pts.push({ x: r.p[k] / 10, z: -r.p[k + 1] / 10 });
    return pts;
  };
  /** A street by name, with a point on it: its middle, or the part nearest the neighbourhood. */
  const findStreet = (w, at) => {
    const s = best((streets || []).map((st) => {
      const pts = streetPoints(st);
      const c = at ? pts.reduce((b, p) => (dist(p, at) < dist(b, at) ? p : b), pts[0]) : pts[Math.floor(pts.length / 2)];
      return { st, ...c };
    }), (c) => streetFit(w, c.st.w), at);
    return s;
  };

  const LISTED = listedPlaces.map((l) => ({ ...l, w: words(l.name).join(' ') }));
  for (const p of projects) {
    p.place = null;
    if (OUTSIDE.test(p.nb || '')) continue;
    const listed = origin && LISTED.find((l) => words(p.name).join(' ').startsWith(l.w));
    if (listed) {
      const [lat, lon] = listed.at;
      p.place = { x: (lon - origin.lon) * origin.mLon, z: -(lat - origin.lat) * origin.mLat, how: 'listed', match: listed.name, where: listed.where };
      continue;
    }
    const where = readPlace(p);
    if (!where) continue;
    const at = nbPlace(p.nb, origin);
    let place = null;
    if (where.nums) {
      const [lo, hi] = where.nums;
      const keys = streetKeys.filter((s) => streetFit(where.street, s.w) != null);
      const cands = [];
      for (const s of keys) for (const a of byStreet.get(s.k)) if (a.num >= lo && a.num <= hi && !/[a-z]/i.test(String(a.label).split(' ')[0].replace(/^\d+/, ''))) cands.push({ ...a, fit: streetFit(where.street, s.w) + (a.num === lo ? 0 : 0.1) });
      const a = best(cands, (c) => c.fit, at);
      if (a) place = { x: a.x, z: a.z, how: 'address', match: a.label };
      else {
        // that number isn't in the property roll (a new lot, or a number not used yet): the
        // nearest number on the same side of the same street, if it's close (within 60)
        const near = [];
        for (const s of keys) {
          for (const a2 of byStreet.get(s.k)) {
            if (!Number.isFinite(a2.num)) continue;
            const gap = Math.abs(a2.num - lo);
            if (gap > 60) continue;
            near.push({ ...a2, fit: streetFit(where.street, s.w) + gap / 20 + (a2.num % 2 === lo % 2 ? 0 : 3) });
          }
        }
        const b = best(near, (c) => c.fit, at);
        if (b) place = { x: b.x, z: b.z, how: 'near', match: b.label };
      }
    } else if (where.street) {
      const s = findStreet(where.street, at);
      if (s) place = { x: s.x, z: s.z, how: 'street', match: s.st.label };
    } else if (where.cross) {
      const [a, b] = where.cross.map((w) => (streets || []).filter((s) => streetFit(w, s.w) != null));
      let bestD = 80; // metres: the two streets must actually meet
      for (const sa of a) for (const sb of b) {
        const pb = streetPoints(sb);
        for (const pa of streetPoints(sa)) for (const q of pb) {
          const d = dist(pa, q) + dist(pa, at) / 2000;
          if (d < bestD) { bestD = d; place = { x: (pa.x + q.x) / 2, z: (pa.z + q.z) / 2, how: 'crossing', match: `${sa.label} & ${sb.label}` }; }
        }
      }
    }
    // a match far from the neighbourhood the list gives is a different street of the same name
    if (place && at && dist(place, at) > 6000) place = null;
    p.place = place;
  }
  return projects;
}

/** A pin drawn on a canvas: a round head in the status colour, pointing down at the spot. */
function pinTexture(colour) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 96;
  const g = c.getContext('2d');
  g.beginPath();
  g.moveTo(32, 94);
  g.bezierCurveTo(26, 70, 6, 58, 6, 32);
  g.arc(32, 32, 26, Math.PI, 0);
  g.bezierCurveTo(58, 58, 38, 70, 32, 94);
  g.closePath();
  g.fillStyle = colour; g.fill();
  g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
  g.beginPath(); g.arc(32, 32, 10, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const PIN_PX = 30; // pin height on screen

/** The 🗂 Layers entry: a pin on the map for every project that could be placed. */
export class ProjectsLayer {
  constructor(scene, world) {
    this.id = 'projects';
    this.icon = '📍';
    this.label = 'Development projects';
    this.swatch = '#f5b301';
    this.swatchStyle = 'background:linear-gradient(135deg,#3d8bfd 0 34%,#f5b301 34% 67%,#8d99a6 67%);border:2px solid #fff';
    this.scene = scene;
    this.world = world;
    this.data = null;
    this.failed = false;
    this.group = null;
    this.visible = false;
    this.placed = false;
  }

  async load() {
    this.data = await fetchFirst(liveUrls('projects.json').slice(0, 1));
    if (!this.data?.projects) { this.failed = true; this.data = null; return; }
    this.data.projects.forEach((p, i) => { p.i = i; p.title = cleanName(p.name); p.st = statusOf(p.status); });
  }

  get projects() { return this.data?.projects || []; }

  /** Place the projects once the address list and streets are ready. */
  place(search) {
    if (this.placed || !this.data) return;
    search.index();
    if (!search.addresses || !search.streets) return;
    placeProjects(this.projects, { addresses: search.addresses, streets: search.streets, origin: this.world.data?.origin, listed: this.listed });
    this.placed = true;
  }

  note() {
    if (this.failed) return 'Projects list not available';
    if (!this.data) return 'Loading projects…';
    const on = this.projects.filter((p) => p.place).length;
    return `${this.projects.length} projects from the shared list, ${on} on the map · updated daily`;
  }

  build() {
    // pins stand on roofs: wait for the buildings, which fill in just after startup
    if (this.group || !this.placed || this.world.buildingsLoading) return;
    this.group = new THREE.Group();
    const mats = new Map();
    const ray = new THREE.Raycaster(); const down = new THREE.Vector3(0, -1, 0);
    for (const p of this.projects) {
      if (!p.place) continue;
      const col = p.st.colour;
      if (!mats.has(col)) mats.set(col, new THREE.SpriteMaterial({ toneMapped: false, map: pinTexture(col), sizeAttenuation: false, depthTest: false, transparent: true }));
      const s = new THREE.Sprite(mats.get(col));
      s.center.set(0.5, 0);
      // on the roof of the building standing there, else on the ground
      ray.set(new THREE.Vector3(p.place.x, 3000, p.place.z), down);
      const hit = ray.intersectObjects(this.world.buildingMeshes || [], false)[0];
      s.position.set(p.place.x, Math.max(ground.heightAt(p.place.x, p.place.z), hit ? hit.point.y : -Infinity) + 1.5, p.place.z);
      s.renderOrder = 10;
      s.userData.project = p;
      this.group.add(s);
    }
    this.group.visible = this.visible;
    this.scene.add(this.group);
  }

  setVisible(on) {
    this.visible = on;
    if (on) this.build();
    if (this.group) this.group.visible = on;
  }

  /** Keep the pins the same size on screen (call each frame). */
  update(camera, height) {
    if (!this.group?.visible) return;
    const h = (PIN_PX / (camera.projectionMatrix.elements[5] * height / 2));
    for (const s of this.group.children) s.scale.set(h * 2 / 3, h, 1);
  }

  /** The project whose pin is under a tap (screen pixels), or null. */
  pick(camera, x, y, w, h) {
    if (!this.group?.visible) return null;
    const v = new THREE.Vector3();
    let best = null; let bd = 26;
    for (const s of this.group.children) {
      v.copy(s.position).project(camera);
      if (v.z > 1) continue;
      const px = ((v.x + 1) / 2) * w;
      const py = ((1 - v.y) / 2) * h - PIN_PX * 0.6; // the pin's head, above the spot
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = s.userData.project; }
    }
    return best;
  }

  /** Projects pinned inside a lot outline (decimetres, like the property data). */
  onLot(pts) {
    return this.projects.filter((p) => p.place && (p.place.how === 'address' || p.place.how === 'near' || p.place.how === 'listed') && pointIn(p.place.x * 10, -p.place.z * 10, pts));
  }

  /** 🔍 Search items. */
  searchItems() {
    return this.projects.map((p) => ({
      type: 'project', p, label: p.title,
      sub: [p.st.label || p.status, p.nb].filter(Boolean).join(' · '),
      w: words(`${p.name} ${p.nb || ''} ${p.status || ''} project development`),
    }));
  }
}
