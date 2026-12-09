// Saint John Transit buses on their real routes, by the real timetable (the city's open GTFS feed,
// see scripts/transit.mjs and bus-plan.js). One instanced mesh for all the buses, one merged mesh
// per route line, so a phone draws them in a few draw calls. Each bus is one GTFS "block" (one
// vehicle's trips for the day), so a followed bus carries on through its next trips.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { box } from './traffic-geom.js';
import { Path } from './traffic-sim.js';
import { ground } from './ground.js';
import { activeBlocks, anchors, distanceAt, nextStopIndex, routeDepartures, stopProgress, stopTime } from './bus-plan.js';

const MAX = 120; // buses drawn at once (a weekday has about 25 out)
const LENGTH = 12.2;
const LANE = 1.7; // metres right of the route line (drive on the right)
const ROUTE_ORDER = -1.5; // over roads, markings and bridge decks
const LINE_PX = 3; // route line width on screen (CSS pixels)
const LINE_PX_SELECTED = 6;
const LIFT = 1.2; // route lines sit this far over the street, clear of the road surface
const STOP_PX = 16; // a bus stop on the followed bus's route: a fixed-size node on screen (CSS px)
const NEXT_STOP_PX = 26; // the stop the followed bus comes to next (pulses)
const STOP_ORDER = ROUTE_ORDER + 0.3; // over the route line

/**
 * Bus stop nodes: round markers a fixed number of pixels across, white with a ring in the
 * route's colour and a dark rim, so they read on streets, grass and roofs alike. Drawn without a
 * depth test like the route line, so the road surface never cuts them.
 */
function stopMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { ring: { value: new THREE.Color(color) }, scale: { value: 1 }, pulse: { value: 0 } },
    vertexShader: `
      attribute float size;
      uniform float scale;
      uniform float pulse;
      varying float vPx;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vPx = size * scale * (1.0 + pulse);
        gl_PointSize = vPx;
      }`,
    fragmentShader: `
      uniform vec3 ring;
      varying float vPx;
      void main() {
        float r = length(gl_PointCoord * 2.0 - 1.0);
        float aa = 2.5 / vPx;
        if (r > 1.0) discard;
        vec3 c = mix(vec3(1.0), ring, smoothstep(0.42 - aa, 0.42 + aa, r));
        c = mix(c, vec3(0.1, 0.12, 0.16), smoothstep(0.8 - aa, 0.8 + aa, r));
        gl_FragColor = vec4(c, 1.0 - smoothstep(1.0 - aa, 1.0, r));
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/** A transit bus, front at +x, centre at 0: white body, dark windows, route-colour band (instanced). */
function busGeometry() {
  const L = LENGTH; const W = 2.55;
  return mergeGeometries([
    box(L, 2.55, W, 0, 0.35, 0xf2f2ee), // body
    box(L - 1.6, 1.05, W + 0.04, -0.5, 1.6, 0x1d232b), // side windows
    box(0.08, 1.35, W - 0.3, L / 2, 1.35, 0x1d232b), // windscreen
    box(L * 0.55, 0.35, 1.9, -0.8, 2.9, 0xd9d9d4), // roof pods
    box(1.0, 0.7, W + 0.06, L / 2 - 2.2, 0, 0x26282b), box(1.0, 0.7, W + 0.06, -L / 2 + 3.0, 0, 0x26282b), // wheels
  ]);
}
function bandGeometry() {
  const g = box(LENGTH + 0.04, 0.42, 2.6, 0, 0.95, 0xffffff); // white: the instance colour shows
  return g;
}

const P1 = { x: 0, z: 0 };
const P2 = { x: 0, z: 0 };
const M = new THREE.Matrix4();
const TILT = new THREE.Matrix4();
const C = new THREE.Color();

export class BusFleet {
  constructor(layer, data) {
    this.layer = layer;
    this.data = data;
    this.name = 'City bus';
    this.paths = data.shapes.map((s) => new Path(s.p));
    this.anchorCache = new Map();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.bodies = new THREE.InstancedMesh(busGeometry(), mat, MAX);
    this.bands = new THREE.InstancedMesh(bandGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX);
    for (const im of [this.bodies, this.bands]) {
      im.frustumCulled = false; // they move; bounds would go stale
      im.count = 0;
      layer.group.add(im);
    }
    this.state = new Map(); // bus id -> { x, z, y, ang, on, ... }
    this.handles = new Map();
    this.lines = new Map(); // route index -> { mesh, hw }
    this.linesShown = false;
    this.selectedRoute = -1;
    this.lineMats = new Set();
    this.stopNodes = null; // { r, pts, next } the followed bus's route's stops
    this.followedId = null;
  }

  /** Smoothed timing for a trip (cached; see anchors() in bus-plan.js). */
  anchorsOf(trip) {
    let a = this.anchorCache.get(trip);
    if (!a) { a = anchors(this.data.patterns[trip[0]], trip); this.anchorCache.set(trip, a); }
    return a;
  }

  update() {
    for (const m of this.lineMats) m.resolution.set(window.innerWidth, window.innerHeight);
    this.updateStops();
    const list = activeBlocks(this.data, this.layer.now());
    const seen = new Set();
    let n = 0;
    for (const b of list) {
      const id = `${b.ymd}:${b.bi}`;
      seen.add(id);
      let st = this.state.get(id);
      if (!st) { st = { id }; this.state.set(id, st); }
      const { trip, s, wait, next, k } = b.at;
      const pat = this.data.patterns[trip[0]];
      const path = this.paths[pat.sh];
      const an = this.anchorsOf(trip);
      const dist = wait ? an[an.length - 1][0] : distanceAt(an, s);
      Object.assign(st, { trip, k, pat, wait: !!wait, next, sec: b.sec, dist, bi: b.bi, ymd: b.ymd });
      // the bus between two points on its route, a little to the right of the line
      path.at(dist - LENGTH * 0.45, P1);
      path.at(dist + LENGTH * 0.45, P2);
      let dx = P2.x - P1.x; let dz = P2.z - P1.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.5) { dx /= l; dz /= l; st.ang = Math.atan2(-dz, dx); st.dx = dx; st.dz = dz; }
      const ux = st.dx ?? 1; const uz = st.dz ?? 0;
      const cx = (P1.x + P2.x) / 2 - uz * LANE;
      const cz = (P1.z + P2.z) / 2 + ux * LANE;
      st.x = cx; st.z = cz;
      st.on = this.layer.onMap(cx, cz);
      if (!st.on || n >= MAX) continue;
      const y1 = this.surface(P1.x - uz * LANE, P1.z + ux * LANE, st.y);
      const y2 = this.surface(P2.x - uz * LANE, P2.z + ux * LANE, st.y);
      st.y = (y1 + y2) / 2;
      M.makeRotationY(st.ang ?? 0);
      M.multiply(TILT.makeRotationZ(Math.atan2(y2 - y1, LENGTH * 0.9)));
      M.setPosition(cx, st.y, cz);
      this.bodies.setMatrixAt(n, M);
      this.bands.setMatrixAt(n, M);
      this.bands.setColorAt(n, C.set(this.data.routes[pat.r]?.c || '#1b4a8d'));
      n++;
    }
    for (const id of [...this.state.keys()]) if (!seen.has(id)) this.state.delete(id);
    for (const [id, h] of this.handles) {
      if (!seen.has(id) && !h.keep) this.handles.delete(id);
      // a followed bus that goes on to a trip on another route: show that route's line
      else if (h.keep && this.state.get(id) && this.state.get(id).pat.r !== this.selectedRoute) this.selectRoute(this.state.get(id).pat.r);
    }
    this.bodies.count = this.bands.count = n;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.bands.instanceMatrix.needsUpdate = true;
    if (this.bands.instanceColor) this.bands.instanceColor.needsUpdate = true;
  }

  surface(x, z, near) {
    const d = ground.deckAt(x, z, 'road', near);
    return d ?? ground.heightAt(x, z);
  }

  /** Route lines: all of them (with the Traffic controls open), and the followed bus's route. */
  showLines(all) { this.linesShown = all; this.refreshLines(); }
  selectRoute(r) { this.selectedRoute = r; this.refreshLines(); }
  refreshLines() {
    const want = new Set();
    if (this.linesShown) this.data.routes.forEach((_, i) => want.add(i));
    if (this.selectedRoute >= 0) want.add(this.selectedRoute);
    for (const r of want) {
      const hw = r === this.selectedRoute ? LINE_PX_SELECTED : LINE_PX;
      let ln = this.lines.get(r);
      if (ln && ln.hw !== hw) { if (ln.mesh) { ln.mesh.geometry.dispose(); ln.mesh.material.dispose(); this.lineMats.delete(ln.mesh.material); this.layer.group.remove(ln.mesh); } this.lines.delete(r); ln = null; }
      if (!ln) { ln = { mesh: this.lineMesh(r, hw), hw }; this.lines.set(r, ln); if (ln.mesh) this.layer.group.add(ln.mesh); }
      if (ln.mesh) ln.mesh.visible = true;
    }
    for (const [r, ln] of this.lines) if (!want.has(r) && ln.mesh) ln.mesh.visible = false;
    this.showStops(this.selectedRoute);
  }

  /** Stop nodes for one route (every stop any of its trips calls at), or none for -1. */
  showStops(r) {
    if (this.stopNodes?.r === r) return;
    if (this.stopNodes) {
      for (const o of [this.stopNodes.pts, this.stopNodes.next]) { this.layer.group.remove(o); o.geometry.dispose(); o.material.dispose(); }
      this.stopNodes = null;
    }
    if (r < 0) return;
    const ids = new Set();
    for (const p of this.data.patterns) if (p.r === r) for (const s of p.st) ids.add(s);
    const pos = [];
    for (const s of ids) {
      const [, sx, sy] = this.data.stops[s];
      const x = sx / 10; const z = -sy / 10;
      if (!this.layer.onMap(x, z)) continue;
      pos.push(x, this.surface(x, z) + LIFT + 0.3, z);
    }
    const color = this.data.routes[r]?.c || '#1b4a8d';
    const make = (n, px) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(n ? pos : [0, 0, 0], 3));
      g.setAttribute('size', new THREE.Float32BufferAttribute(new Array(n || 1).fill(px), 1));
      const pts = new THREE.Points(g, stopMaterial(color));
      pts.renderOrder = STOP_ORDER;
      pts.frustumCulled = false;
      pts.matrixAutoUpdate = false;
      this.layer.group.add(pts);
      return pts;
    };
    const pts = make(pos.length / 3, STOP_PX);
    const next = make(0, NEXT_STOP_PX); // moved to the next stop each frame
    next.renderOrder = STOP_ORDER + 0.1;
    next.visible = false;
    this.stopNodes = { r, pts, next };
  }

  /** Keep the stop nodes pixel-sized, and the big pulsing one on the followed bus's next stop. */
  updateStops() {
    const sn = this.stopNodes;
    if (!sn) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    sn.pts.material.uniforms.scale.value = scale;
    sn.next.material.uniforms.scale.value = scale;
    sn.next.material.uniforms.pulse.value = 0.18 * (0.5 + 0.5 * Math.sin(performance.now() / 260));
    const st = this.followedId && this.state.get(this.followedId);
    const s = st ? (st.wait ? this.data.patterns[st.next[0]].st[0] : st.pat.st[stopProgress(st.pat.d, st.dist).i + 1]) : null;
    if (s == null) { sn.next.visible = false; return; }
    if (sn.nextStop !== s) {
      const [, sx, sy] = this.data.stops[s];
      const x = sx / 10; const z = -sy / 10;
      sn.next.geometry.attributes.position.setXYZ(0, x, this.surface(x, z) + LIFT + 0.3, z);
      sn.next.geometry.attributes.position.needsUpdate = true;
      sn.nextStop = s;
    }
    sn.next.visible = true;
  }

  /**
   * One route's line: every shape its trips use, along the streets in the route's colour. Drawn a
   * fixed number of pixels wide (fat lines), so it reads both from across the city and up close.
   */
  lineMesh(r, px) {
    const shapes = new Set(this.data.patterns.filter((p) => p.r === r).map((p) => p.sh));
    const seg = [];
    const STEP = 15; // m between points, so the line follows the ground's shape
    for (const sh of shapes) {
      const p = this.data.shapes[sh].p;
      let prev = null;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i] / 10; const z = -p[i + 1] / 10;
        if (prev) {
          const k = Math.max(1, Math.ceil(Math.hypot(x - prev[0], z - prev[1]) / STEP));
          for (let j = 1; j <= k; j++) {
            const ax = prev[0] + ((x - prev[0]) * (j - 1)) / k; const az = prev[1] + ((z - prev[1]) * (j - 1)) / k;
            const bx = prev[0] + ((x - prev[0]) * j) / k; const bz = prev[1] + ((z - prev[1]) * j) / k;
            if (!this.layer.onMap(ax, az) && !this.layer.onMap(bx, bz)) continue; // only the parts on the map
            seg.push(ax, this.surface(ax, az) + LIFT, az, bx, this.surface(bx, bz) + LIFT, bz);
          }
        }
        prev = [x, z];
      }
    }
    if (!seg.length) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(seg);
    // Drawn without a depth test, straight after the streets and before buildings and vehicles
    // (opaque, by render order): buildings still cover the line, but the street surface and the
    // ground under it never can, so it doesn't break up into dashes on phones.
    const m = new LineMaterial({ color: this.data.routes[r]?.c || '#1b4a8d', linewidth: px, depthTest: false, depthWrite: false });
    m.resolution.set(window.innerWidth, window.innerHeight);
    this.lineMats.add(m);
    const mesh = new LineSegments2(g, m);
    mesh.renderOrder = ROUTE_ORDER + (r === this.selectedRoute ? 0.1 : 0);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** A handle for one bus, to tap and follow it like the other vehicles. */
  handle(id) {
    let h = this.handles.get(id);
    if (!h) { h = new Bus(this, id); this.handles.set(id, h); }
    return h;
  }

  /** Handles for the buses drawn on the map now. */
  visibleBuses() {
    const out = [];
    for (const [id, st] of this.state) if (st.on) out.push(this.handle(id));
    return out;
  }

  // the fleet itself isn't tapped or cycled through (its buses are, through handles)
  get visible() { return false; }
  points() { return []; }
  position() { return { x: 0, z: 0, offMap: true }; }
  setHighlight() {}
  status() { return ''; }
}

const FP = new THREE.Matrix4();

/** One bus (one GTFS block), as a vehicle the app can tap, follow and show a card for. */
class Bus {
  constructor(fleet, id) {
    this.fleet = fleet;
    this.id = id;
    this.isTruck = true; // leaves the map or goes back to the garage: the app stops following then
    this.isBus = true;
  }
  get st() { return this.fleet.state.get(this.id); }
  get visible() { return !!this.st?.on; }
  get route() { const st = this.st; return st ? this.fleet.data.routes[st.pat.r] : null; }
  get name() {
    const r = this.route;
    return r?.n ? `Route ${r.n} bus` : 'City bus';
  }
  points() {
    const st = this.st;
    if (!st?.on) return [];
    const ux = st.dx ?? 1; const uz = st.dz ?? 0;
    return [-4, 0, 4].map((u) => ({ x: st.x + ux * u, y: (st.y ?? 0) + 2, z: st.z + uz * u }));
  }
  position() {
    const st = this.st;
    return st ? { x: st.x, z: st.z, offMap: !st.on } : { x: 0, z: 0, offMap: true };
  }
  setHighlight(on) {
    this.keep = on; // keep the handle while it's followed
    if (on) this.fleet.followedId = this.id;
    else if (this.fleet.followedId === this.id) this.fleet.followedId = null;
    this.fleet.selectRoute(on && this.st ? this.st.pat.r : -1);
  }
  footprint() {
    const st = this.st;
    if (!st?.on) return { rings: this.rings || [] };
    if (!this.rings) this.rings = [{ y: 0.5, ring: [[-7, -2.2], [7, -2.2], [7, 2.2], [-7, 2.2]] }];
    FP.makeRotationY(st.ang ?? 0).setPosition(st.x, st.y ?? 0, st.z);
    return { rings: this.rings, matrix: FP };
  }

  /** The stop the bus comes to next and its timetabled time (seconds after the day's midnight). */
  nextStop() {
    const st = this.st;
    if (!st) return null;
    const data = this.fleet.data;
    if (st.wait) {
      const p = data.patterns[st.next[0]];
      return { name: data.stops[p.st[0]][0], sec: stopTime(st.next, 0), leaving: true, pat: p };
    }
    const i = nextStopIndex(st.trip, st.sec - st.trip[1]);
    if (i < 0) return null;
    return { name: data.stops[st.pat.st[i]][0], sec: stopTime(st.trip, i), last: i === st.pat.st.length - 1 };
  }

  /** Clock time of a moment given in seconds after the bus's service-day midnight. */
  clock(sec) {
    const st = this.st;
    const ms = this.fleet.layer.now() + (sec - st.sec) * 1000;
    return new Date(ms).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  }

  status() {
    const st = this.st;
    if (!st?.on) return 'Off the map';
    const nx = this.nextStop();
    const head = st.pat.h ? `to ${st.pat.h}` : '';
    if (st.wait) {
      const nh = nx?.pat?.h;
      return `Waiting at the end of the line · leaves ${nx ? this.clock(nx.sec) : ''}${nh ? ` for ${nh}` : ''}`.trim();
    }
    return head ? `On its way ${head}` : 'On its way';
  }

  /**
   * The bus's trip as a line of stops for the card: every stop with its timetabled time, where
   * the bus is between them, and the route's departures that day. All from the timetable.
   */
  stopLine() {
    const st = this.st;
    if (!st) return null;
    const data = this.fleet.data;
    const trip = st.wait ? st.next : st.trip;
    const pat = data.patterns[trip[0]];
    const at = st.wait ? { i: 0, f: 0 } : stopProgress(pat.d, st.dist);
    const r = data.routes[pat.r];
    const deps = routeDepartures(data, st.ymd, pat.r, pat.st[0]);
    return {
      key: `${st.id}|${st.k}|${st.wait ? 'w' : ''}`,
      color: r?.c || '#1b4a8d',
      stops: pat.st.map((s, i) => ({ name: data.stops[s][0], time: this.clock(stopTime(trip, i)) })),
      at: at.i + at.f,
      waiting: st.wait,
      from: data.stops[pat.st[0]][0],
      route: r?.n || '',
      departures: deps.map((sec) => ({ time: this.clock(sec), sec, mine: sec === trip[1] })),
      now: st.sec,
    };
  }

  /** Card rows, all from the timetable. Rows the feed has nothing for are left off. */
  details() {
    const st = this.st;
    if (!st) return [];
    const data = this.fleet.data;
    const r = data.routes[st.pat.r];
    const rows = [];
    if (r?.name) rows.push(['Route', r.name]);
    const pat = st.wait ? data.patterns[st.next[0]] : st.pat;
    if (pat.h) rows.push(['Heading to', pat.h]);
    const nx = this.nextStop();
    if (nx) rows.push([nx.leaving ? 'Leaves from' : nx.last ? 'Last stop' : 'Next stop', `${nx.name} · ${this.clock(nx.sec)}`]);
    rows.push(['Position', 'Timetable (no live tracking)']);
    rows.push(['Source', [{ text: `${data.agency || 'Saint John Transit'} open data`, href: data.url || 'https://saintjohn.ca/en/transit' }]]);
    return rows;
  }
}

