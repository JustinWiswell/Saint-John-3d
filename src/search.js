// 🔍 Search: type an address, a street, or a ship, train, bus or crane, and the map goes there.
// Addresses come from the property assessment data that is already loaded (every lot and condo
// unit), streets from the map's road names, and vehicles from whatever is on the map right now.
// It all runs on the phone as you type: no server, nothing sent anywhere.
import { pointIn } from './parcels.js';

// Long and short forms of the same word ("Street" in the map, "ST" in the assessment roll), so
// either spelling finds both.
const SAME = [
  ['st', 'street', 'saint'], ['ave', 'avenue', 'av'], ['rd', 'road'], ['dr', 'drive'],
  ['cres', 'crescent', 'cr'], ['crt', 'court', 'ct'], ['ln', 'lane'], ['terr', 'terrace', 'tr'],
  ['pl', 'place'], ['blvd', 'boulevard'], ['gdns', 'gardens'], ['sq', 'square'], ['ext', 'extension'],
  ['pkwy', 'parkway', 'pk'], ['mt', 'mount'], ['w', 'west'], ['e', 'east'], ['n', 'north'], ['s', 'south'],
];
const CANON = new Map();
for (const group of SAME) for (const w of group) CANON.set(w, group[0]);
const canon = (w) => CANON.get(w) || w;
const LONG = [...CANON.keys()].filter((w) => w.length >= 4);

const words = (t) => String(t || '').toLowerCase().replace(/[.,#'’]/g, ' ').split(/[\s\-/]+/).filter(Boolean);
const titleCase = (t) => String(t || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

/** Does query word q match item word w? Start of the word, or the other spelling of it. */
function wordMatch(q, w, digits) {
  if (digits) return w === q || w.startsWith(q); // house numbers: "10" finds 10 and 100-109
  if (w.startsWith(q)) return true;
  const cw = canon(w);
  if (canon(q) === cw) return true;
  // "stre" is on its way to "street", which is "st"
  if (q.length >= 3) for (const l of LONG) if (l.startsWith(q) && canon(l) === cw) return true;
  return false;
}
function matches(qw, iw) {
  for (const q of qw) {
    const digits = /^\d/.test(q);
    let ok = false;
    for (const w of iw) if (wordMatch(q, w, digits)) { ok = true; break; }
    if (!ok) return false;
  }
  return true;
}

export class Search {
  /**
   * @param {object} o
   * @param {() => object[]} o.vehicles  the vehicles that can be followed right now
   * @param {(v) => string} o.statusOf    a vehicle's one-line status
   * @param {(item) => void} o.onPick      go to a result
   */
  constructor({ parcels, world, vehicles, statusOf, onPick, projects = () => [] }) {
    this.parcels = parcels;
    this.world = world;
    this.vehicles = vehicles;
    this.statusOf = statusOf;
    this.onPick = onPick;
    this.projects = projects;
    this.addresses = null;
    this.streets = null;
    this.el = document.getElementById('search');
    this.input = document.getElementById('search-input');
    this.list = document.getElementById('search-results');
    this.results = [];
    this.input.addEventListener('input', () => this.schedule());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (this.results[0]) this.pick(this.results[0]); }
      if (e.key === 'Escape') this.close();
    });
    this.list.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-i]');
      if (li) this.pick(this.results[Number(li.dataset.i)]);
    });
    document.getElementById('search-close').addEventListener('click', () => this.close());
  }

  get open() { return !this.el.classList.contains('hidden'); }

  show() {
    this.el.classList.remove('hidden');
    this.input.value = '';
    this.run();
    this.input.focus();
  }

  close() {
    this.el.classList.add('hidden');
    this.input.blur();
  }

  schedule() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; this.run(); });
  }

  /** Addresses and streets are indexed the first time the search opens (a few ms). */
  index() {
    if (!this.addresses && this.parcels.loaded) this.addresses = addressList(this.parcels.data);
    if (!this.streets && this.world.data) this.streets = streetList(this.world.data.roads, this.world.names);
  }

  run() {
    this.index();
    const q = this.input.value;
    const qw = words(q);
    const out = [];
    if (!qw.length) {
      // nothing typed yet: what's moving on the map, ships and trains first
      for (const v of this.liveVehicles(true)) out.push(v);
    } else {
      const hasNum = qw.some((w) => /^\d/.test(w));
      const vehicles = this.liveVehicles(false).filter((v) => matches(qw, v.w));
      const streets = hasNum ? [] : (this.streets || []).filter((s) => matches(qw, s.w)).sort((a, b) => b.len - a.len);
      let addrs = (this.addresses || []).filter((a) => matches(qw, a.w));
      const num = qw.find((w) => /^\d/.test(w));
      addrs.sort((a, b) => (num ? (a.w.includes(num) ? 0 : 1) - (b.w.includes(num) ? 0 : 1) : 0)
        || a.street.localeCompare(b.street) || (a.num || 1e9) - (b.num || 1e9) || a.label.localeCompare(b.label));
      addrs = addrs.slice(0, 40);
      const projects = this.projects().filter((p) => matches(qw, p.w)).slice(0, 12);
      out.push(...vehicles.slice(0, 12), ...projects, ...streets.slice(0, 6), ...addrs);
    }
    this.results = out;
    this.render(q, qw);
  }

  /** The vehicles on the map now, as search items. Short list: the trucks and tractors are left out. */
  liveVehicles(short) {
    const items = [];
    const rank = (v) => (v.isShip ? (v.kind === 'tug' ? 1 : 0) : v.isGull ? 1.5 : v.isUgwug ? 1.6 : /train/i.test(v.name) ? 2 : v.isBus ? 4 : v.isCrane ? 5 : 3);
    for (const v of this.vehicles()) {
      // the list before typing skips trucks, tractors, cranes, reach stackers and the rail yards,
      // spurs and sidings (v.tracks); typing still finds them all
      if (short && ((v.isTruck && !v.isBus) || v.isCrane || Array.isArray(v.tracks) || /reach stacker|tractor/i.test(v.name))) continue;
      const kind = v.isShip ? `ship boat vessel ${v.kind || ''}` : v.isGull ? 'seagull gull bird' : v.isUgwug ? 'ug wug ugwug monster creature legend reversing falls seal salmon' : '';
      items.push({ type: 'vehicle', v, label: v.name, w: words(`${v.name} ${kind}`), r: rank(v) });
    }
    items.sort((a, b) => a.r - b.r);
    // many identical "Container truck" rows say nothing: keep a few of each name
    const count = new Map();
    return items.filter((it) => {
      const n = (count.get(it.label) || 0) + 1;
      count.set(it.label, n);
      return n <= (short ? 3 : 6);
    });
  }

  render(q, qw) {
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const icon = (it) => (it.type === 'project' ? '📍' : it.type === 'address' ? '🏠' : it.type === 'street' ? '🛣' : it.v.isShip ? (it.v.kind === 'tug' ? '⚓' : '🚢') : it.v.isGull ? '🐦' : it.v.isUgwug ? '🦭' : it.v.isBus ? '🚌' : it.v.isCrane ? '🏗' : /train/i.test(it.v.name) ? '🚆' : it.v.isTruck ? '🚚' : '🏗');
    let html = '';
    if (!qw.length) html += `<li class="note">Type an address, street or project, or a ship, train or bus${this.results.length ? '. Moving now:' : '.'}</li>`;
    this.results.forEach((it, i) => {
      let sub = it.sub || '';
      if (it.type === 'vehicle') { try { sub = this.statusOf(it.v); } catch { sub = ''; } }
      html += `<li data-i="${i}"><span class="ic">${icon(it)}</span><span class="tx"><b>${esc(it.label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></li>`;
    });
    if (qw.length && !this.results.length) html += `<li class="note">Nothing found for “${esc(q.trim())}”.</li>`;
    if (!this.parcels.loaded && qw.length) html += '<li class="note">Addresses are still loading…</li>';
    this.list.innerHTML = html;
    this.list.scrollTop = 0;
  }

  pick(item) {
    if (!item) return;
    this.close();
    this.onPick(item);
  }
}

/**
 * A point inside a lot outline (decimetres): its area-weighted centre, or for L- and U-shaped
 * lots where that falls outside, the nearest inside point on a fine grid over the lot.
 */
function insidePoint(pts) {
  const c = centreOf(pts);
  if (pointIn(c[0], c[1], pts)) return c;
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (let k = 0; k < pts.length; k += 2) {
    x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
  }
  let best = null; let bd = Infinity;
  for (let i = 0.5; i < 12; i++) {
    for (let j = 0.5; j < 12; j++) {
      const x = x0 + ((x1 - x0) * i) / 12; const y = y0 + ((y1 - y0) * j) / 12;
      const d = Math.hypot(x - c[0], y - c[1]);
      if (d < bd && pointIn(x, y, pts)) { bd = d; best = [x, y]; }
    }
  }
  return best || c;
}
function centreOf(pts) {
  const n = pts.length / 2;
  let a = 0; let cx = 0; let cy = 0; let mx = 0; let my = 0;
  for (let k = 0; k < n; k++) {
    const x0 = pts[k * 2]; const y0 = pts[k * 2 + 1];
    const j = (k + 1) % n;
    const x1 = pts[j * 2]; const y1 = pts[j * 2 + 1];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
    mx += x0; my += y0;
  }
  if (Math.abs(a) < 1e-9) return [mx / n, my / n];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Every lot's and condo unit's address, as search items (x, z in map metres). */
export function addressList(data) {
  const seen = new Set();
  const out = [];
  const add = (a, d, x, z, num) => {
    const key = `${a}|${Math.round(x / 5)}|${Math.round(z / 5)}`;
    if (!a || seen.has(key)) return;
    seen.add(key);
    const w = words(a);
    out.push({ type: 'address', label: titleCase(a), sub: titleCase(d), x, z, w, num, street: w.filter((s) => !/^\d/.test(s)).join(' ') });
  };
  const lots = new Set(data.parcels.map((p) => p.a));
  for (const p of data.parcels) {
    const c = insidePoint(p.p);
    add(p.a, p.d, c[0] / 10, -c[1] / 10, parseInt(p.a, 10));
  }
  for (const u of data.units) if (!lots.has(u.a)) add(u.a, u.d, u.c[0] / 10, -u.c[1] / 10, parseInt(u.a, 10));
  return out;
}

/** Every named street (all its pieces of road together), as search items. */
export function streetList(roads, names) {
  const by = new Map();
  for (const r of roads) {
    if (r.n == null) continue;
    const name = names[r.n];
    if (!name || /^\d+$/.test(name)) continue;
    let s = by.get(name);
    if (!s) { s = { type: 'street', label: name, w: words(name), roads: [], len: 0 }; by.set(name, s); }
    s.roads.push(r);
    for (let k = 2; k < r.p.length; k += 2) s.len += Math.hypot(r.p[k] - r.p[k - 2], r.p[k + 1] - r.p[k - 1]) / 10;
  }
  const out = [...by.values()];
  for (const s of out) s.sub = s.len >= 1000 ? `Street · ${(s.len / 1000).toFixed(1)} km` : 'Street';
  return out;
}
