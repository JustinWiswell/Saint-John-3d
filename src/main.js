import { daylight, fundy, fundyLayer, updateWakes } from './fundy.js';
import * as THREE from 'three';
import { fetchOnce, fromPhone, prefetch, tidyStore } from './prefetch.js';
import { prefetchParcels } from './parcel-loader.js';
import { compactShapes, unpack } from './packed.js';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { World, warmMapWorker } from './world.js';
import { ground, onGround } from './ground.js';
import { Car } from './car.js';
import { ParcelLayer, pointIn } from './parcels.js';
import { VehicleSparkle } from './vehicle-sparkle.js';
import { parcelCentre, toLatLon, appleMapsUrl, googleMapsUrl, isApple } from './maplink.js';
import { TrafficLayer } from './traffic.js';
import { Tides, currentStrengthAt, advanceCurrentPhase } from './tides.js';
import { createTimeRibbon } from './time-ribbon.js';
import { localSeconds } from './traffic-sim.js';
import { NeighbourhoodLabels } from './labels.js';
import { Gulls } from './gulls.js';
import { Ugwug } from './ugwug.js';
import { buildLandmarkBridges } from './landmark-bridges.js';
import { Search } from './search.js';
import { DetailedBuildingsLayer, LayersMenu, TransitLayer, VacantLayer } from './layers.js';
import { BulkLayer } from './bulk.js';
import { TaxLayer } from './tax.js';
import { isVacant } from './vacant.js';
import { BusStopsPanel } from './bus-card.js';
import { WasteDays, pickupStrip, pickupDetails } from './waste.js';
import { ProjectsLayer } from './projects.js';
import mapConfig from '../map.config.json';
import { HAZE, SUN, createSky, lookTime, currentPhase, currentSpeed } from './look.js';
import { NightLayer, installNightToneMapping } from './night.js';
import { Trees } from './trees.js';
import { Shadows } from './shadows.js';
import { PerformanceDiagnostics } from './perf-diagnostics.js';
import { recordPhase } from './perf-metrics.js';
import {bindPropertySheet} from './property-sheet.js';
import { kindLabel } from './ship-info.js';
import { installStreetCut, keepOnKing } from './king-test/cut.js';
import { toBlock } from './king-test/layout.js';
import { sunElevation } from './night-state.js';

const $ = (id) => document.getElementById(id);
const SKY = HAZE; // the sky's horizon haze (src/look.js)

// ---------- renderer, scene, camera ----------
const canvas = $('view');
// The ground, parks, roads and property lines live only on the graphics chip (gpu-only.js). If the
// phone takes the chip away (memory pressure while in the background) and gives it back, they
// can't be re-sent, so start again.
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
const dpr = window.devicePixelRatio || 1;
// Logarithmic depth: even depth precision near and far. iPhones (Metal) show the ground poking
// through roads with the ordinary depth buffer; this keeps roads cleanly on top of the hills.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance', logarithmicDepthBuffer: true, stencil: true }); // stencil: shadows.js
renderer.setPixelRatio(Math.min(dpr, 2));
installStreetCut(toBlock); // the map can make room for the detailed King Street (king-test/cut.js)
installNightToneMapping(renderer); // night.js: one dimmer for the whole scene after sunset
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 3000, 9000);
const sky = createSky(); scene.add(sky); // blue overhead fading to haze at the horizon, a glow round the sun
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 15000);

// cool skylight from above, warm light bounced off the ground, and a warm afternoon sun
scene.add(new THREE.HemisphereLight(0xdde8f6, 0x9a8f78, 1.85));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
sun.position.copy(SUN);
scene.add(sun);

const controls = new MapControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.maxPolarAngle = Math.PI * 0.45;
controls.minDistance = 40;
controls.maxDistance = 9000;
controls.zoomToCursor = true;

const world = new World(scene);
world.renderer = renderer; // for the building kit's texture sharpness
const car = new Car(world);
scene.add(car.object);
const parcels = new ParcelLayer(scene);
// How high the roof drawn over (x, z) is: { y, own }. The detailed King Street has its own roofs, one a lot.
const roofRay = new THREE.Raycaster(); const DOWN = new THREE.Vector3(0, -1, 0);
parcels.roofAt = (x, z) => {
  const y = king?.roofAt(x, z); if (y != null) return { y, own: true };
  roofRay.set(new THREE.Vector3(x, 400, z), DOWN);
  const hit = roofRay.intersectObjects(world.buildingMeshes.filter((m) => m.visible), false)[0];
  return hit ? { y: hit.point.y, own: false } : null;
};
let propertyOn = false;
const traffic = new TrafficLayer(scene);
// Real tides (CHS predictions): the harbour water and the ships follow them, at the clock's time
const tides = new Tides();
const tidesLoading = tides.load(`${import.meta.env.BASE_URL}data/tides.json`).then((ok) => {
  if (ok) traffic.limitTo(tides.span); // the clock stays inside the predictions too
  return ok;
});
// Long-running map sessions should pick up new gauge observations too.
setInterval(async () => {
  if (document.hidden || !tides.data) return;
  const updated = new Tides();
  if (await updated.load(`${import.meta.env.BASE_URL}data/tides.json`) && updated.data.river) {
    tides.data.river = updated.data.river;
  }
}, 3600000);
const gulls = new Gulls(scene);
const trees = new Trees(scene, world);
const shadows = new Shadows(scene, world);
const ugwug = new Ugwug(scene); // the friendly monster under the Reversing Falls
let following = false; // camera follows the train
const lastFollow = new THREE.Vector3();

let labels = null; // neighbourhood names
let mapOrigin = null; // map.json origin, for things placed by [lat, lon] once the traffic loads
let mode = 'loading'; // loading | map | place | drive
let view = 'driver'; // driver | chase

// ---------- sizing ----------
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  setFov();
  camera.updateProjectionMatrix();
}
function setFov() {
  if (mode === 'drive') {
    // keep a wide enough sideways view on a phone held upright
    const hfov = (view === 'driver' ? 85 : 80) * (Math.PI / 180);
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / camera.aspect) * (180 / Math.PI);
    camera.fov = Math.max(50, Math.min(80, vfov));
  } else if (mode === 'walk') {
    camera.fov = camera.aspect < 1 ? 68 : 50;
  } else {
    camera.fov = camera.aspect < 1 ? 60 : 50;
  }
}
window.addEventListener('resize', resize);
resize();

// ---------- UI helpers ----------
function show(id, on) { $(id).classList.toggle('hidden', !on); }
let toastTimer = 0;
function toast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  show('toast', true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show('toast', false), ms);
}
// The yellow hint pill shows for 4.5 s, then fades away. It says "tap a building or lot" once at
// startup, and carries short messages after that (a ship has left, a street's name...).
let hintTimer = 0;
function showHint(on, stay = false, text = null) {
  const el = $('prop-hint');
  if (text) el.textContent = text;
  clearTimeout(hintTimer);
  el.classList.remove('fading');
  show('prop-hint', on);
  if (!on || stay) return;
  hintTimer = setTimeout(() => {
    el.classList.add('fading'); // CSS fades it out over 0.6 s, then it's removed
    hintTimer = setTimeout(() => { show('prop-hint', false); el.classList.remove('fading'); }, 600);
  }, 4500);
}
function setMode(m) {
  mode = m;
  show('map-ui', m === 'map');
  show('place-ui', m === 'place');
  show('drive-ui', m === 'drive');
  show('walk-ui', m === 'walk');
  document.body.classList.toggle('walking', m === 'walk');
  if (kingWalk) kingWalk.on = m === 'walk';
  showWalkButton();
  if (m !== 'map') showHint(false);
  if (m !== 'map') search.close();
  if (m !== 'map') layers.close();
  show('time-bar', m === 'map' && traffic.loaded);
  if (m !== 'map' && following) setFollowing(false);
  if (m !== 'map') closeCard();
  controls.enabled = m !== 'drive' && m !== 'walk';
  if (labels) labels.setVisible(m !== 'drive' && m !== 'walk');
  if (m === 'drive') {
    scene.fog.near = 250;
    scene.fog.far = 1400;
    camera.near = 0.1;
    camera.far = 2000;
  } else if (m === 'walk') {
    scene.fog.near = 60;
    scene.fog.far = 2600;
    camera.near = 0.12;
    camera.far = 9000;
  } else {
    camera.near = 0.5;
    camera.far = 15000;
  }
  setFov();
  camera.updateProjectionMatrix();
}

// ---------- loading ----------
// One ring that fills as the map is made, with what's happening under it. Everything you'd see
// from the start view is made behind it (buildings, trees, shadows, property lines, gulls), so
// nothing pops in once the map shows. Each step's share of the ring is about its share of the
// time on a phone.
const RING = 2 * Math.PI * 52;
let ringShown = 0;
function progress(f, label) {
  f = Math.max(ringShown, Math.min(1, f)); // never runs backwards
  ringShown = f;
  $('loading-ring').style.strokeDashoffset = `${RING * (1 - f)}`;
  $('loading-pct').textContent = `${Math.floor(f * 100)}%`;
  if (label && label !== $('loading-label').textContent) {
    $('loading-label').textContent = label;
    recordPhase(loadTimes, Math.round(performance.now()), label); // window.__loadTimes: where startup time goes
  }
}
const loadTimes = (window.__loadTimes = []);
const perfStartup = { mapSource: 'unknown', firstFrameMs: null, propertyReadyMs: null };
let diagnostics = null;
/** Let the page draw the ring before the next stretch of work. */
const breathe = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
// world.build's own step names, in the loading screen's words
const BUILD_WORDS = { 'Water and parks': 'Filling the harbour…', Roads: 'Paving the roads…', 'Uploading to graphics': 'Handing it to the graphics chip…' };

async function load() {
  warmMapWorker(); // its code downloads alongside the map
  tidyStore(); // drop data kept for other preview builds
  const url = `${import.meta.env.BASE_URL}data/map.json`;
  const res = await fetchOnce(url);
  // the ground heights are needed as soon as the map is read: fetch them alongside
  prefetch(`${import.meta.env.BASE_URL}data/terrain.json`);
  if (!res.ok) throw new Error(`Map data not found (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const kept = fromPhone(res);
  perfStartup.mapSource = kept ? 'phone cache' : 'network path (browser cache possible)';
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    progress(total ? (got / total) * 0.22 : 0, kept ? 'Unfolding the map you already have…' : `Downloading Saint John… ${(got / 1e6).toFixed(1)} MB`);
  }
  // The map is in. While the phone spends the next several seconds building it, fetch what comes
  // next (property lines, traffic, buses, layer data) instead of waiting until the map is done.
  prefetchParcels(`${import.meta.env.BASE_URL}data/parcels.json`).catch(()=>{});
  for (const f of ['bulk.json', 'tax.json', 'waste.json']) prefetch(`${import.meta.env.BASE_URL}data/${f}`);
  for (const f of ['traffic.json', 'transit.json']) prefetch(`${import.meta.env.BASE_URL}data/${f}`, { cache: 'no-cache' });
  const text = new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
  progress(0.22, 'Unfolding the map…');
  await breathe();
  const data = compactShapes(unpack(JSON.parse(text)), ['buildings', 'green', 'water', 'land']);
  chunks.length = 0; // the downloaded bytes aren't needed once read
  if (data.terrain) {
    // real ground heights; without them the ground is simply flat
    progress(0.26, 'Shaping the hills…');
    await breathe();
    try { await ground.load(`${import.meta.env.BASE_URL}data/${data.terrain.file}`, data.terrain); } catch (err) { console.warn('No terrain, flat ground', err); }
  }
  // (the ground, water and roads are made in a background worker from here on: see world.build)
  await world.build(data, (f, label) => progress(0.3 + f * 0.02, BUILD_WORDS[label] || (label === 'Ready' ? null : `${label}…`)));
  if (data.origin) labels = new NeighbourhoodLabels(canvas, data.origin);
  // the steel arch under the Reversing Falls road bridge (the rail truss comes with the railway decks)
  mapOrigin = data.origin;
  try { scene.add(buildLandmarkBridges(mapConfig.landmarkBridges?.list, data.origin, 'road')); } catch (err) { console.warn('No bridge steelwork', err); }
  setLook(localStorage.getItem('look') === 'basic' ? 'basic' : 'detailed');
  if (data.generated) $('data-date').textContent = `Data from ${data.generated.slice(0, 10)}.`;

  const [sx, sy] = data.start || [0, 0];
  const start = new THREE.Vector3(sx / 10, 0, -sy / 10);
  start.y = ground.heightAt(start.x, start.z);
  controls.target.copy(start);
  camera.position.set(start.x + 350, start.y + 520, start.z + 650);
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'king' || view === 'square') {
    // Map metres from the King Street centreline. Height relative to terrain on the hill.
    const street = view === 'king';
    const x = street ? -38 : 85, z = street ? -352 : -383;
    const y = ground.heightAt(x, z);
    controls.target.set(x, y + (street ? 9 : 4), z);
    camera.position.set(x + (street ? -63 : 115), y + (street ? 19 : 115), z + (street ? 16 : 64));
  } else if (view === 'harbour') {
    controls.target.set(-345, 12, -280);
    camera.position.set(-780, 120, 245);
  }
  controls.update();
  camera.updateMatrixWorld();

  // every building, nearest the start view first, in long stretches (nothing is drawn meanwhile)
  // (while the worker paves the roads on another core)
  progress(0.32, 'Raising buildings…');
  await world.streamBuildings(() => controls.target, () => {}, { burst: () => 150, onProgress: (f) => progress(0.32 + f * 0.44) });
  progress(0.76, 'Paving the roads…');
  await breathe();
  await world.finishBase();
  progress(0.84, 'Planting trees…');
  await breathe();
  trees.setAreas(data.green);
  trees.prebuild(controls.target.x, controls.target.z, camera.position);
  // Market Square's garden art and the street details nearest the first view, so the square
  // doesn't stall a frame as it first comes into view
  world.warmDetails(camera);
  for (let i = 0; i < 2; i++) world.updateDetails(controls.target.x, controls.target.z, true);
  progress(0.9, 'Casting shadows…');
  await breathe();
  shadows.prebuild(controls.target.x, controls.target.z, camera.position);
  progress(0.94, 'Spawning seagulls…');
  await breathe();
  try { gulls.build(mapConfig.gulls, world, data.origin); } catch (err) { console.warn('No gulls', err); }
  progress(0.97, 'Waking the Ugwug…');
  await breathe();
  try { ugwug.build(mapConfig.ugwug, data.origin); } catch (err) { console.warn('No Ugwug', err); }
  progress(1, 'Here we go!');
  await breathe();

  show('loading', false);
  setMode('map');
  startTraffic();
  // Property lines and the layers' data come just after the map is on screen (Dec 13: building
  // them behind the loader too was more memory at once than an iPhone allows, and it closed the
  // page at "Drawing property lines"). The first frames hand the map to the graphics chip, which
  // lets the page drop its own copy (gpu-only.js) before the lot outlines are read.
  await breathe();
  await breathe();
  await startProperty();
}

load().catch((err) => {
  console.error(err);
  // Usually a strict work or school network turning the page's data away (nothing is saved to the
  // phone, but some filters still refuse it), or no signal.
  $('loading-label').textContent = 'The map couldn\u2019t load on this connection. Try again on another network (for example mobile data instead of work Wi\u2011Fi).';
  progress(0);
});

// ---------- map mode buttons ----------
$('btn-drive').addEventListener('click', () => setMode('place'));

// Basic / Detailed buildings (remembered on this phone; switched from 🗂 Layers)
function setLook(look) {
  world.setLook(look);
  try { localStorage.setItem('look', look); } catch { /* private mode */ }
}
$('btn-place-cancel').addEventListener('click', () => setMode('map'));
$('btn-place-centre').addEventListener('click', () => {
  // ray from the middle of the screen to the ground
  const p = groundPoint(0, 0);
  if (p) tryPlace(p.x, p.z);
});

// ---------- simulated traffic ----------
// Ships, trains, trucks, buses and cranes always run on the main view, alongside the lots. A tap
// squarely on one follows it; anywhere else picks the lot. 🔍 finds them by name too.
let trafficLoading = null;
function startTraffic() {
  if (!trafficLoading) {
    trafficLoading = Promise.all([traffic.load(`${import.meta.env.BASE_URL}data/traffic.json`), tidesLoading])
      .then(() => {
        try { scene.add(buildLandmarkBridges(mapConfig.landmarkBridges?.list, mapOrigin, 'rail')); } catch (err) { console.warn('No rail bridge steelwork', err); }
        traffic.startAis(mapOrigin)?.then(() => updateTrafficClock()); traffic.ais?.onChange(() => buildShipEvents()); traffic.setVisible(true); show('time-bar', mode === 'map'); show('traffic-time', true); buildShipEvents(); updateTrafficClock(); ribbon.draw(); show('btn-cruise', (traffic.realCalls || []).some((c) => traffic.range && c.arrive >= localSeconds(traffic.range.min) && c.arrive <= localSeconds(traffic.range.max))); return true; })
      .catch((err) => { console.warn('No traffic data', err); trafficLoading = null; return false; });
  }
  return trafficLoading;
}
// Time: the ribbon (see time-ribbon.js). Drag the strip under the needle to move through time,
// flick it to coast, pinch for hours or days; play/pause, a speed chip and LIVE above it. Ship
// arrivals and sailings are pins on it: tap one to hop there and follow the ship.
let scrub = false; // the ribbon is being dragged, coasting, or playing fast
let shipEvents = [];
const ribbon = createTimeRibbon($('time-ribbon'), {
  now: () => traffic.now(),
  setTime: (ms) => traffic.setTime(ms),
  setSpeed: (x) => { if (x !== traffic.speed) traffic.setSpeed(x); },
  range: () => traffic.range,
  tideAt: (ms) => (tides.info(ms) ? tides.levelAt(ms) : null),
  events: () => shipEvents.map((e) => ({ ms: traffic.localToMs(e.t), name: shortShip(e.c.ship), arrive: e.verb === 'docks', tap: () => hopTo(e) })),
  onActive: (on) => { scrub = on; lastClock = ''; },
});
// Ship hops, like chapter skips on a video: jump to a real ship arrival or departure, from the
// port's schedules and live AIS, and follow that ship.
const HOP_LEAD = { docks: 20 * 60, sails: 5 * 60 }; // land a little before, to watch it happen
const hopAt = (e) => e.t - HOP_LEAD[e.verb];
function buildShipEvents() {
  shipEvents = [];
  for (const c of [...(traffic.realCalls || []), ...(traffic.liveCalls || [])]) {
    if (!c.ship || c.notShip) continue;
    // ships the harbour receiver hasn't heard yet aren't drawn, so there's nothing to hop to
    if (traffic.wouldShow(c, c.arrive + 1800)) shipEvents.push({ t: c.arrive, verb: 'docks', c });
    if (!c.open && traffic.wouldShow(c, c.depart)) shipEvents.push({ t: c.depart, verb: 'sails', c });
  }
  // only events the clock can reach: inside the span of the real ship data
  const rg = traffic.range;
  shipEvents = rg ? shipEvents.filter((e) => hopAt(e) >= localSeconds(rg.min) && e.t <= localSeconds(rg.max)) : [];
  shipEvents.sort((p, q) => hopAt(p) - hopAt(q));
}
// "CMA CGM SURABAYA" -> "CMA CGM Surabaya": short words stay as initials, the rest title case
const shipName = (n) => (n === n.toUpperCase() ? n.split(' ').map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())).join(' ') : n);
// for the ribbon's pins: "MSC Zonda III" -> "Zonda III", "Livorno Express" -> "Livorno Expr…"
const shortShip = (n) => {
  const s = shipName(n).replace(/^(MSC|CMA CGM|MV|MT|MS|M\/V)\s+/i, '');
  return s.length > 13 ? `${s.slice(0, 12).trim()}…` : s;
};
function hopTo(e) {
  if (!e) return;
  traffic.setSpeed(1);
  traffic.jumpTo(hopAt(e));
  traffic.update();
  ribbon.playOn();
  const ship = traffic.vehicles.find((v) => v.state?.c === e.c);
  if (ship) follow(ship, true);
  lastClock = '';
  updateTrafficClock();
}
$('traffic-time').addEventListener('click', () => {
  ribbon.goLive();
  lastClock = '';
  updateTrafficClock();
});
// Following: tap a train or ship (or find it with 🔍) and the view paces it, with a magenta glow
// and a small card saying what it is. Drag, pinch or twist to look around: it stays selected and
// the view keeps pace from wherever you put it. ✕ stops.
let followed = null;
let vehicleSparkle = null; // magenta sparkles around the followed ship or crane
function setFollowing(on, vehicle = null) {
  const wasOn = following && !!followed;
  if (!on) followReturn = null;
  if (followed && followed !== vehicle) followed.setHighlight(false);
  following = on;
  followed = on ? vehicle : null;
  if (followed) followed.setHighlight(true);
  vehicleSparkle?.set(followed);
  controls.zoomToCursor = !on; // zoom towards the middle while following, not towards a finger
  // the card is the same bottom sheet as the property card; it opens short each time
  if (on && !wasOn) vehicleSheet.set('standard', false);
  show('veh-card', on);
  if (on) updateCard(true);
  else frameFollowed();
  if (on) showHint(false);
}
function follow(v, quiet = false) {
  if (v.isShip && v.position().offMap) {
    showHint(true, false, `${v.name} isn't in Saint John right now`);
    return;
  }
  // remember the view from before, so closing the card glides back there (like the property card)
  if (!followed) followReturn = propertyReturn || { target: controls.target.clone(), position: camera.position.clone() };
  fly = null; // following a vehicle takes over from any camera glide to a lot
  const p = v.position();
  const c = clampToMap(p);
  const off = camera.position.clone().sub(controls.target).setLength(Math.min(700, camera.position.distanceTo(controls.target)));
  // aim at the ground under it (Uptown sits ~25 m up: aiming at sea level put a followed bus up
  // under the card at the top of the screen)
  controls.target.set(c.x, v.isShip || p.offMap ? 0 : Math.max(0, ground.heightAt(c.x, c.z)), c.z);
  camera.position.copy(controls.target).add(off);
  controls.update();
  lastFollow.set(c.x, 0, c.z); // where it was last frame
  setFollowing(true, v);
  if (!quiet && p.offMap) toast(`The ${v.name.toLowerCase()} is off the map right now; the view will wait here for it.`, 3500);
}
function centred() {
  const p = clampToMap(followed.position());
  return Math.hypot(controls.target.x - p.x, controls.target.z - p.z) < 20;
}
let followReturn = null; // the view from before following began
/** ✕ or a swipe down: stop following and glide back to where the view was before (like a property). */
function closeVehicle() {
  const back = followReturn;
  setFollowing(false);
  if (back) startFly(back.target, back.position);
}
$('veh-close').addEventListener('click', closeVehicle);
const vehicleSheet = bindPropertySheet($('veh-card'), $('veh-handle'), [], () => frameFollowed(), closeVehicle, { label: 'Sheet', initial: 'standard' });
$('veh-expand').addEventListener('click', () => vehicleSheet.set('expanded'));
/** The small line above a card's title: what kind of thing it is. */
function kindOf(v, rows = []) {
  // the card's own Type / Machine row, when it has one, so the two always agree
  const own = rows.find(([k, x]) => (k === 'Type' || k === 'Machine') && typeof x === 'string');
  if (own) return own[1].split(/ · | \(|,/)[0];
  if (v.isShip) return v.k?.label || kindLabel(v.kind);
  if (v.isBus) return 'Saint John Transit bus';
  if (v.isStop) return 'Bus stop';
  if (v.isCrane) return 'Ship-to-shore crane';
  if (v.isGull) return 'Seagull';
  if (v.isUgwug) return 'Local legend';
  if (v === traffic.terminal) return 'Container terminal';
  if (/train/i.test(v.name)) return 'Train';
  if (/reach stacker/i.test(v.name)) return 'Reach stacker';
  if (/tractor/i.test(v.name)) return 'Terminal tractor';
  if (v.isTruck) return 'Port truck';
  return 'Following';
}
let cardText = '';
const busPanel = new BusStopsPanel($('veh-stops'));
function updateCard(force = false) {
  if (!followed) return;
  const txt = traffic.statusOf(followed);
  // a detail we don't have is left off the card (no "Not available" rows)
  const rows = traffic.detailsOf(followed).filter(([, v]) => v != null && v !== 'Not available' && !(Array.isArray(v) && !v.length));
  const key = txt + JSON.stringify(rows);
  if (force || key !== cardText) {
    $('veh-kind').textContent = kindOf(followed, rows);
    $('veh-name').textContent = followed.name;
    $('veh-status').textContent = txt;
    $('veh-status').parentElement.classList.toggle('hidden', !txt);
    const box = $('veh-facts');
    box.replaceChildren(...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd');
      if (Array.isArray(v)) {
        // a list of sources, each a link to its page
        v.forEach((l, i) => {
          if (i) dd.append(' + ');
          const a = document.createElement('a');
          a.href = l.href; a.textContent = l.text; a.target = '_blank'; a.rel = 'noopener';
          dd.append(a);
        });
      } else dd.textContent = v;
      return [dt, dd];
    }));
    // one or two rows show straight away; more sit behind "View details" like the property card
    $('veh-card').classList.toggle('has-details', rows.length > 2);
    $('veh-card').classList.toggle('few-details', rows.length > 0 && rows.length <= 2);
    cardText = key;
  }
  busPanel.show(followed.stopLine ? followed.stopLine() : null);
  frameFollowed();
}
/**
 * While following, shift the picture down so what's followed sits in the middle of the open map
 * between the card and the time controls, not under the card (the view still turns around it).
 */
function frameFollowed() {
  const w = window.innerWidth; const h = window.innerHeight;
  let dy = 0; // how far down the screen's middle the followed thing should sit (px; up if < 0)
  if (followed && mode === 'map') {
    const card = $('veh-card');
    if (card.offsetWidth > w * 0.6) {
      // the sheet along the bottom (phone): in the open map between the top buttons and the sheet
      const top = $('btn-search').getBoundingClientRect().bottom;
      const sheetTop = card.offsetTop; // where it ends up, not where its slide-in is now
      dy = Math.round(Math.min(0, (top + sheetTop) / 2 - h / 2));
    }
  }
  const v = camera.view;
  if (!dy) { if (v?.enabled) camera.clearViewOffset(); return; }
  if (v?.enabled && v.offsetY === -dy && v.fullWidth === w && v.fullHeight === h) return;
  camera.setViewOffset(w, h, 0, -dy, w, h);
}
function clampToMap(p) {
  const r = traffic.rect;
  if (!r) return p;
  return { x: Math.min(Math.max(p.x, r.minX), r.maxX), z: Math.min(Math.max(p.z, r.minZ), r.maxZ) };
}
const followDelta = new THREE.Vector3();
// When a followed ship leaves Saint John, the view goes back to the last place it lay still while
// selected (usually its berth); if it never stopped while selected, to King's Square, uptown.
const CITY_CENTRE = new THREE.Vector3(-30, 0, -345);
let lastStill = null; // { vehicle, at: Vector3 }
function rememberStill(v) {
  const p = v.position();
  if (p.offMap) return;
  if (lastFollow && Math.hypot(p.x - lastFollow.x, p.z - lastFollow.z) < 0.02) {
    if (!lastStill || lastStill.vehicle !== v) lastStill = { vehicle: v, at: new THREE.Vector3() };
    lastStill.at.set(p.x, 0, p.z);
  }
}
function backTo(where, msg) {
  setFollowing(false);
  const off = camera.position.clone().sub(controls.target);
  if (off.length() > 900) off.setLength(900);
  startFly(where.clone(), where.clone().add(off));
  if (msg) showHint(true, false, msg); // same yellow pill as the other hints, fades after 4.5 s
}
function followVehicle() {
  if (!followed) { setFollowing(false); return; }
  // a ship that sails out of the map has left Saint John: nothing real to show about it at sea
  // a truck that drives off the edge of the map: stop following and leave the view where it is
  if (followed.isTruck && followed.position().offMap) {
    setFollowing(false);
    showHint(true, false, 'The truck has driven off the map');
    return;
  }
  if (followed.isShip && followed.position().offMap) {
    const still = lastStill?.vehicle === followed ? lastStill.at : null;
    backTo(still || CITY_CENTRE, `${followed.name} has left Saint John`);
    return;
  }
  if (followed.isShip) rememberStill(followed);
  const c = clampToMap(followed.position()); // off the map: wait at the edge where it left
  // Move the view by however far the vehicle moved since last frame. If the person dragged the
  // map to look around, that offset is kept: the view still paces it, and it stays selected.
  followDelta.set(c.x - lastFollow.x, 0, c.z - lastFollow.z);
  controls.target.add(followDelta);
  camera.position.add(followDelta);
  lastFollow.set(c.x, 0, c.z);
}
// Cruise ships only call May to November: 🛳 jumps the clock to the next real call on the
// port's schedule and follows that ship. 1× brings the clock back to now.
const offToday = () => new Date(traffic.now()).toDateString() !== new Date().toDateString();
$('btn-cruise').addEventListener('click', () => {
  const c = traffic.nextRealCall();
  if (!c) return;
  traffic.jumpTo(c.arrive - 20 * 60);
  traffic.update();
  ribbon.playOn();
  const ship = traffic.vehicles.find((v) => v.state?.c === c);
  if (ship) follow(ship, true);
  const day = new Date(c.arrive * 1000).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  toast(`${day}: ${c.ship} (${c.line}) on the port's cruise schedule. Tap 🛳 for the next one, or LIVE to come back to now.`, 5000);
});
let lastClock = '';
function updateTrafficClock() {
  const d = new Date(traffic.now());
  let txt = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  if (offToday()) txt = `${d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} ${txt}`;
  const live = !scrub && traffic.speed === 1 && Math.abs(traffic.now() - Date.now()) < 90000;
  if (!live) txt = `${txt} ↺`; // not now: tap to come back
  // the tide height (above chart datum, like the tide tables), rising or falling
  const tide = tides.info(traffic.now());
  if (tide) txt = `${txt} · tide ${tide.m.toFixed(1)} m${tide.rising == null ? '' : tide.rising ? ' ↑' : ' ↓'}`;
  $('traffic-time').classList.toggle('live', live);
  if (txt !== lastClock) { $('traffic-time').textContent = txt; lastClock = txt; }
}

$('btn-info').addEventListener('click', () => { show('info', true); $('info').querySelector('.sheet-body').scrollTop = 0; });
// tapping the dimmed map around the sheet closes it too
$('info').addEventListener('click', (e) => { if (e.target === e.currentTarget) show('info', false); });
$('btn-info-close').addEventListener('click', () => show('info', false));

// ---------- property info ----------
const money = (v) => (v == null ? '—' : v.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }));
const money2 = (v) => (v == null ? '—' : v.toLocaleString('en-CA', { style: 'currency', currency: 'CAD' }));
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const niceDate = (t) => new Date(`${t}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
const titleCase = (t) => String(t || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
const bulk = new BulkLayer(scene, parcels, world); // 🗂 Bulk transactions layer + the deals on the property card
const waste = new WasteDays(); // garbage, compost and recycling days on the property card
const tax = new TaxLayer(scene, parcels, world); // 🗂 Tax revenue per m² (city / province) + the split on the property card
const projects = new ProjectsLayer(scene, world); // 🗂 Development projects: the shared list, copied in daily
projects.listed = mapConfig.projectPlaces || []; // projects pinned by hand (map.config.json)
const projectsLoading = projects.load();

async function startProperty() {
  const hint = $('prop-hint');
  hint.textContent = 'Loading property lines…';
  showHint(mode === 'map', true); // stays up while loading
  try {
    await parcels.load(`${import.meta.env.BASE_URL}data/parcels.json`);
    perfStartup.parcelDownload=parcels.downloadReport;
  } catch (err) {
    console.warn('No property data', err);
    showHint(false);
    return;
  }
  await Promise.all([bulk.load(`${import.meta.env.BASE_URL}data/bulk.json`), tax.load(`${import.meta.env.BASE_URL}data/tax.json`), waste.load(`${import.meta.env.BASE_URL}data/waste.json`), projectsLoading]);
  projects.place(search);
  propertyOn = true;
  parcels.setVisible(true);
  layers.start();
  perfStartup.propertyReadyMs = Math.round(performance.now());
  hint.textContent = 'Tap a building or lot for its tax info, or a ship, train or bus to follow it';
  // still reading the welcome notice: the tip waits behind it, and starts its few seconds once it's closed
  const reading = !$('welcome').classList.contains('hidden');
  showHint(mode === 'map', reading);
  if (reading) $('btn-welcome').addEventListener('click', () => showHint(mode === 'map'), { once: true });
}
let propertyFrame=null;
let propertyFocusDistance=85;
let propertyReturn=null;
function refocusProperty(){
 if(propertyFrame&&!$('prop-card').classList.contains('hidden')&&propertySheet.state==='standard') frameSelection(propertyFrame,{dist:propertyFocusDistance,tilt:Math.PI*48/180,fit:true});
}
const propertySheet=bindPropertySheet($('prop-card'),$('prop-handle'),[...$('prop-card').querySelectorAll('[data-sheet-state]')],()=>{
 refocusProperty();
},()=>closeCard(true));
$('prop-close').addEventListener('click',()=>closeCard(true));
$('prop-body').addEventListener('toggle',e=>{
 // Expanding content must not zoom the map away from the property.
},true);
function propertySection(title,body,open=false){
 return body?`<details class="property-section"${open?' open':''}><summary>${title}</summary><div class="property-section-content">${body}</div></details>`:'';
}
function propertyMetrics(p){
 // Published levy only. Inferred municipal/provincial allocations are withheld pending authoritative account-level data.
 return `<div class="property-metrics"><div><span>Assessed value${p.y?' · '+esc(p.y):''}</span><strong>${money(p.v)}</strong></div><div><span>Annual property tax</span><strong>${money2(p.x)}</strong></div></div>`;
}
function closeCard(restore=false) {
  const previous=propertyReturn; propertyReturn=null;
  if(restore && previous) startFly(previous.target,previous.position);
  propertyFrame=null;
  $('prop-card').classList.remove('property-focus');
  show('prop-card', false);
  parcels.clearHighlight();
  bulk.showDeal(null);
}

function showProperty(x, z, building = null, closer = Infinity, project = null) {
  clearStreet();
  const hit = parcels.pick(x, z);
  if (!hit) {
    closeCard();
    toast('No property record here (streets and water have none).');
    return;
  }
  if(!propertyReturn) propertyReturn={target:controls.target.clone(),position:camera.position.clone()};
  const p = hit.parcel;
  // with the tax layer on, the lot stands raised (and buildings are hidden): sparkle its top instead
  const bar = tax.barOf(p.n);
  if (bar) building = bar;
  const rows = [...taxSplitRows(p).filter(([k])=>k==='Tax per m² of land'),['Account (PAN)',esc(p.n)]];
  // development projects on this lot (the one tapped or searched for first)
  const onLot = projects.onLot(p.p);
  if (project && !onLot.includes(project)) onLot.unshift(project);
  if (project) onLot.sort((a, b) => (b === project) - (a === project));
  let html = `<div class="property-kicker">Property assessment</div><h3>${esc(titleCase(p.a) || 'No street address')}</h3>`;
  if (p.d) html += `<div class="desc">${esc(titleCase(p.d))}${isVacant(p.d) ? ' <span class="tag-vacant">Vacant land</span>' : ''}</div>`;
  html += propertyMetrics(p);
  const pickup = waste.forLot(p, hit.units.length, x, z, tax.provShare(p.n));
  html += pickupStrip(pickup);
  html += '<button type="button" class="property-expand">View property details ↑</button>';
  html += `<div class="property-overview property-last-sale"><span>Last recorded sale</span><strong>${p.s?money(p.s):'—'}</strong>${p.s&&p.t?`<small>${niceDate(p.t)}</small>`:''}</div>`;
  html += '<div class="property-extra">';
  html += propertySection('Property details',`<dl>${rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`+mapButtons(p,x,z),true);
  html += propertySection('Garbage and recycling', pickupDetails(pickup), true);
  html += propertySection('Bulk transactions',bulkDealsHtml(p,hit.units),false);
  html += propertySection('Development projects',onLot.map(pr=>projectHtml(pr,true)).join(''),!!project);

  if (hit.units.length) {
    const u = hit.units.slice().sort((a, b) => String(a.a).localeCompare(String(b.a), 'en', { numeric: true }));
    const totV = u.reduce((t, x) => t + (x.v || 0), 0);
    const totX = u.reduce((t, x) => t + (x.x || 0), 0);
    let unitHtml = `<div class="units"><b>${u.length} condo unit${u.length > 1 ? 's' : ''}</b> · assessed ${money(totV)} · tax ${money2(totX)} / year<table>`;
    unitHtml += u.slice(0, 60).map((x) => `<tr><td>${esc(titleCase(x.a))}</td><td class="n">${money(x.v)}</td><td class="n">${money2(x.x)}</td></tr>`).join('');
    if (u.length > 60) unitHtml += `<tr><td colspan="3">…and ${u.length - 60} more</td></tr>`;
    unitHtml += '</table></div>';
    html += propertySection(`Condo units (${u.length})`,unitHtml,false);
  }
  const date = parcels.data.generated ? ` Data downloaded ${parcels.data.generated.slice(0, 10)}.` : '';
  html += `<div class="src">Source: Service New Brunswick property assessment, Open Government Licence – New Brunswick.${date}</div>`;
  $('prop-body').innerHTML = html+'</div>';
  $('prop-card').classList.add('property-focus');
  propertySheet.set('standard',false);
  $('prop-body').querySelector('.property-expand').addEventListener('click',()=>propertySheet.set('expanded'));
  for (const a of $('prop-body').querySelectorAll('a.bulk-go')) a.addEventListener('click', (e) => { e.preventDefault(); goToPan(a.dataset.pan); });
  // outline the rest of this lot's newest bulk deal
  bulk.showDeal(bulkDealsOf(p, hit.units)[0]?.i ?? null);
  show('prop-card', true);
  $('prop-card').scrollTop = 0;

  // outline the tapped building too, then bring the lot (and building) into the open part of the screen
  parcels.showBuilding(building?.ring, building?.top, !!bar, building?.peak);
  let pts = [];
  for (let k = 0; k < p.p.length; k += 2) { const lx = p.p[k] / 10; const lz = -p.p[k + 1] / 10; pts.push(new THREE.Vector3(lx, ground.heightAt(lx, lz), lz)); }
  // Very large lots (the harbour, Courtenay Bay: several km across) would zoom right out to fit.
  // For those, frame just the tapped spot (and building), keeping the zoom; the outline still
  // shows the whole lot.
  const lotBox = new THREE.Box3().setFromPoints(pts);
  // Preserve the close residential view; allow more site context for exceptionally large lots.
  const lotSpan=Math.max(lotBox.max.x-lotBox.min.x,lotBox.max.z-lotBox.min.z);
  propertyFocusDistance=Number.isFinite(lotSpan)?85+Math.min(155,Math.max(0,lotSpan-200)*0.25):85;
  if (Math.max(lotBox.max.x - lotBox.min.x, lotBox.max.z - lotBox.min.z) > LARGE_LOT) pts = [new THREE.Vector3(x, ground.heightAt(x, z), z)];
  // the building's (or raised tax lot's) top too, unless it's very tall: then just its footprint
  if (building?.ring?.length && !bar) {
    pts=[];
    for (const [bx,bz] of building.ring) {
      pts.push(new THREE.Vector3(bx,ground.heightAt(bx,bz),bz));
      if(Number.isFinite(building.top)) pts.push(new THREE.Vector3(bx,building.top,bz));
    }
  }
  if (following) setFollowing(false);
  propertyFrame=pts;
  refocusProperty();
}

// ---------- development projects (🗂 Layers > Development projects, and 🔍 Search) ----------
/** A project's box: name, status, what the list says, and where it was placed from. */
function projectHtml(pr, onLotCard = false) {
  const rows = [];
  if (pr.nb) rows.push(['Area', esc(pr.nb)]);
  if (pr.units != null) rows.push(['Units', esc(typeof pr.units === 'number' ? pr.units.toLocaleString('en-CA') : pr.units)]);
  if (pr.listed) rows.push(['First listed', /^\d{4}-\d\d-\d\d$/.test(pr.listed) ? niceDate(pr.listed) : esc(pr.listed)]);
  if (pr.notes) rows.push(['Notes', esc(pr.notes).replace(/\n/g, '<br>')]);
  for (const [k, v] of pr.more || []) rows.push([esc(k), esc(v)]);
  const pl = pr.place;
  let where = '';
  if (pl?.how === 'near') where = `Pinned at ${esc(pl.match)}, the nearest address in the property roll`;
  else if (pl?.how === 'street') where = `Pinned on ${esc(pl.match)} (the list gives the street, not a number)`;
  else if (pl?.how === 'crossing') where = `Pinned where ${esc(pl.match)} meet`;
  else if (pl?.how === 'listed') where = esc(pl.where || 'Pinned by hand (the list gives no address)');
  else if (!pl) where = 'Not on the map: the list gives no street address in the map area';
  const status = pr.status ? `<span class="tag-status" style="background:${pr.st.colour}">${esc(pr.status)}</span>` : '';
  let html = `<div class="project${onLotCard ? ' on-lot' : ''}"><div class="kicker">📍 Development project</div><h3>${esc(pr.title)}${status}</h3>`;
  if (rows.length) html += `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  if (where) html += `<div class="where">${where}</div>`;
  const date = projects.data?.generated ? `, copied ${niceDate(projects.data.generated.slice(0, 10))}` : '';
  html += `<div class="src">From the shared <a href="${esc(projects.data?.source || '#')}" target="_blank" rel="noopener">Saint John projects list</a>${date}.</div></div>`;
  return html;
}

/** Open a project: its lot's card when it has an address, else its own card at its pin. */
function showProject(pr, fromSearch = false) {
  clearStreet();
  const pl = pr.place;
  const view = fromSearch ? ADDRESS_VIEW : Infinity;
  if (pl && (pl.how === 'address' || pl.how === 'near' || pl.how === 'listed') && parcels.loaded && parcels.pick(pl.x, pl.z)) {
    showProperty(pl.x, pl.z, buildingOnLot(pl.x, pl.z), view, pr);
    return;
  }
  closeCard();
  $('prop-body').innerHTML = projectHtml(pr);
  propertySheet.set('expanded',false);
  show('prop-card', true);
  $('prop-card').scrollTop = 0;
  if (pl) {
    if (following) setFollowing(false);
    propertyFrame=[new THREE.Vector3(pl.x, ground.heightAt(pl.x, pl.z), pl.z)];
    frameSelection(propertyFrame, fromSearch ? { dist: 260, tilt: ADDRESS_VIEW.tilt } : Infinity);
  }
}

// ---------- tax split (city / province) and tax per m² on the property card ----------
// Rows only when the split is known (never estimated with made-up values).
function taxSplitRows(p) {
  if (!p.x) return [];
  const f = tax.provShare(p.n);
  const rows = [];
  if (f != null) {
    rows.push(['To the city', `<span class="tax-city">${money2(p.x * (1 - f))}</span>`]);
    rows.push(['To the province', `<span class="tax-prov">${money2(p.x * f)}</span>`]);
  }
  const g = tax.placeOf(p.n);
  if (g && g.area > 0) {
    const note = g.units ? ` (lot + ${g.units} condo unit${g.units > 1 ? 's' : ''})` : '';
    rows.push(['Tax per m² of land', `${money2(g.tax / g.area)} / year${note}`]);
  }
  return rows;
}

// ---------- bulk transactions on the property card ----------
const BULK_LIST = 25; // other properties listed per deal before "and N more"

/** Bulk deals of a lot's account, and of the condo units in it, newest first. */
function bulkDealsOf(p, units = []) {
  if (!bulk.data) return [];
  const seen = new Map();
  for (const pan of [p.n, ...units.map((u) => u.n)]) for (const d of bulk.dealsFor(pan)) if (!seen.has(d.i)) seen.set(d.i, d);
  return [...seen.values()].sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : 0));
}

function bulkDealsHtml(p, units) {
  const deals = bulkDealsOf(p, units);
  if (!deals.length) return '';
  const addrOf = new Map();
  const descOf = new Map();
  for (const x of [...parcels.data.parcels, ...parcels.data.units]) if (!addrOf.has(x.n)) { addrOf.set(x.n, x.a); descOf.set(x.n, x.d); }
  let html = '<div class="bulk">';
  for (const d of deals) {
    const mine = new Set([p.n, ...units.map((u) => u.n)]);
    const others = d.n.filter((n) => !mine.has(n));
    const here = d.n.length - others.length;
    html += `<div class="deal"><b><span class="dot" style="background:${d.colour}"></span>Bulk sale · ${d.n.length} properties</b>`;
    html += `<div class="sub">${money(d.v)} on ${niceDate(d.t)}, the same price recorded for each property${here > 1 ? ` (${here} of them here)` : ''}</div>`;
    if (others.length) {
      html += '<ul>';
      for (const n of others.slice(0, BULK_LIST)) {
        const a = addrOf.get(n) ?? bulk.data.off?.[n];
        const name = esc(titleCase(a) || 'No street address');
        const desc = descOf.get(n) ? ` <small>${esc(titleCase(descOf.get(n)))}</small>` : '';
        html += addrOf.has(n)
          ? `<li><a href="#" class="bulk-go" data-pan="${esc(n)}">${name}</a>${desc}</li>`
          : `<li>${name} <small>(off the map)</small></li>`;
      }
      if (others.length > BULK_LIST) html += `<li>…and ${others.length - BULK_LIST} more</li>`;
      html += '</ul>';
    }
    html += '</div>';
  }
  return html + '</div>';
}

/** Fly to another property in a bulk deal and open its card. */
function goToPan(pan) {
  const at = bulk.placeOf(pan);
  if (!at) return;
  showProperty(at[0], at[1], buildingOnLot(at[0], at[1]), ADDRESS_VIEW);
}

/**
 * A tap squarely on a vehicle (within about a fingertip of it on screen) follows it; a tap anywhere
 * else goes to the lot under it. Ships get a little more room (they sit over big harbour lots), and
 * cranes and the terminal a little less (they stand on the yard's lots), see traffic.pick.
 */
const VEHICLE_TAP_PX = 24;
function tapVehicle(x, y, r) {
  if (!traffic.loaded) return false;
  let v = traffic.pick(camera, x, y, r.width, r.height, VEHICLE_TAP_PX);
  // the Ugwug is big: a tap anywhere along its back counts
  if (!v && ugwug.item && ugwug.tapDistance(camera, x, y, r.width, r.height) < VEHICLE_TAP_PX + 16) v = ugwug.item;
  if (!v) return false;
  closeCard();
  follow(v, true);
  return true;
}

// ---------- 🔍 search: addresses, streets and vehicles ----------
const search = new Search({
  parcels,
  world,
  vehicles: () => {
    if (!traffic.loaded) return [];
    const extra = [...(traffic.trucks?.visibleTrucks() || []), ...(traffic.terminal?.tractors?.visibleTrucks() || []), ...(traffic.buses?.visibleBuses() || [])];
    return [...traffic.vehicles, ...extra, ...(gulls.gary ? [gulls.gary] : []), ...(gulls.teethItem ? [gulls.teethItem] : []), ...(ugwug.item ? [ugwug.item] : [])].filter((v) => v.visible && v.name && !v.position().offMap);
  },
  statusOf: (v) => traffic.statusOf(v),
  projects: () => projects.searchItems(),
  onPick: (it) => {
    if (it.type === 'project') { if (!projects.visible) layers.turnOn(projects); closeCard(); showProject(it.p, true); return; }
    if (it.type === 'vehicle') {
      clearStreet(); closeCard(); follow(it.v, true);
      // Gary is small: come in close, in front of him (so his tie shows) and high enough that he sits below the card
      // the Ugwug: from beside and a little ahead, so its face and red eyes show
      if (it.v.isUgwug) { const h = it.v.heading() + 0.9; camera.position.copy(controls.target).add(new THREE.Vector3(Math.sin(h) * 75, 45, Math.cos(h) * 75)); controls.update(); }
      if (it.v.isGull) { const h = it.v.heading?.() ?? 0; camera.position.copy(controls.target).add(new THREE.Vector3(Math.sin(h) * 40, 57, Math.cos(h) * 40)); controls.update(); }
      return;
    }
    if (it.type === 'address') { clearStreet(); showProperty(it.x, it.z, buildingOnLot(it.x, it.z), ADDRESS_VIEW); return; }
    showStreet(it);
  },
});
const SEARCH_DIST = 320; // metres from the camera to a searched street (it zooms out to fit a long one)
// A searched address lands at the view Justin picked (69 Dufferin Ave): about 85 m from the lot,
// looking down at 48 degrees from straight overhead, the house and its neighbours filling the screen.
const ADDRESS_VIEW = { dist: 85, tilt: 48 * (Math.PI / 180) };
$('btn-search').addEventListener('click', () => { layers.close(); if (search.open) search.close(); else search.show(); });

// ---------- 🗂 Layers: extra things drawn on the map, switched on and off ----------
const layers = new LayersMenu({ button: $('btn-layers'), panel: $('layers'), list: $('layers-list') });
layers.add(new DetailedBuildingsLayer(() => world.look, setLook));
// Fundy light and night are always on (the time ribbon drives them): not in Layers (Justin, Dec 18)
const coastalLight = fundyLayer(scene, sun, sky);
const nightLayer = new NightLayer({ scene, renderer, sun, sky, world, traffic, ground, camera });
if (coastalLight.comparison) layers.add(coastalLight.comparison);
layers.add(projects);
layers.add(new VacantLayer(scene, parcels));
layers.add(bulk);
layers.add(tax);
layers.add(new TransitLayer(traffic));
$('btn-layers').addEventListener('click', () => { search.close(); showHint(false); });
$('layers-close').addEventListener('click', () => layers.close());
// tapping or dragging the map closes the search panel (the keyboard goes away with it)
let dismissTap = null; // the tap that closed the search panel only closes it
canvas.addEventListener('pointerdown', (e) => {
  if (search.open) { search.close(); dismissTap = e.pointerId; }
  if (layers.open) { layers.close(); dismissTap = e.pointerId; }
});

/** The building standing on a point, for outlining it with the lot (or null). */
function buildingOnLot(x, z) {
  raycaster.set(new THREE.Vector3(x, 2000, z), new THREE.Vector3(0, -1, 0));
  const hits = raycaster.intersectObjects(world.buildingMeshes.filter((m) => m.visible), false);
  return hits.length ? world.buildingAt(hits[0].point.x, hits[0].point.y, hits[0].point.z) : null;
}

// A street found by search: a magenta band along it, and the view framed on the whole street.
let streetMark = null;
const streetMat = onGround(new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xff1fcf, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }), 0.004);
function clearStreet() {
  if (!streetMark) return;
  scene.remove(streetMark);
  streetMark.geometry.dispose();
  streetMark = null;
}
function showStreet(st) {
  clearStreet();
  closeCard();
  if (following) setFollowing(false);
  const pos = [];
  const pts = [];
  const STEP = 10; // metres: the band follows the hills this finely
  for (const r of st.roads) {
    const hw = Math.max(3, (r.w || 6) / 2 + 1);
    const p = r.p;
    for (let k = 2; k < p.length; k += 2) {
      const ax = p[k - 2] / 10; const az = -p[k - 1] / 10; const bx = p[k] / 10; const bz = -p[k + 1] / 10;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const nx = -(bz - az) / len * hw; const nz = (bx - ax) / len * hw;
      const n = Math.max(1, Math.ceil(len / STEP));
      for (let i = 0; i < n; i++) {
        const x0 = ax + ((bx - ax) * i) / n; const z0 = az + ((bz - az) * i) / n;
        const x1 = ax + ((bx - ax) * (i + 1)) / n; const z1 = az + ((bz - az) * (i + 1)) / n;
        const y0 = (ground.deckAt(x0, z0, 'road') ?? ground.heightAt(x0, z0)) + 0.6;
        const y1 = (ground.deckAt(x1, z1, 'road') ?? ground.heightAt(x1, z1)) + 0.6;
        pos.push(x0 + nx, y0, z0 + nz, x0 - nx, y0, z0 - nz, x1 + nx, y1, z1 + nz,
          x0 - nx, y0, z0 - nz, x1 - nx, y1, z1 - nz, x1 + nx, y1, z1 + nz);
        if (i === 0) pts.push(new THREE.Vector3(x0, y0, z0));
      }
      pts.push(new THREE.Vector3(bx, ground.heightAt(bx, bz), bz));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  streetMark = new THREE.Mesh(geo, streetMat);
  streetMark.renderOrder = 2;
  scene.add(streetMark);
  showHint(true, false, st.label);
  frameSelection(pts, SEARCH_DIST);
}

/** "Open in Maps" buttons: Apple Maps first on iPhone/iPad, Google Maps everywhere. */
function mapButtons(p, x, z) {
  const origin = world.data?.origin;
  if (!origin) return '';
  const ll = toLatLon(parcelCentre(p.p, [x * 10, -z * 10], pointIn), origin);
  const where = titleCase(p.a);
  const label = where ? `${where}, Saint John, NB` : '';
  const apple = `<a class="maps" href="${esc(appleMapsUrl(ll, label))}" target="_blank" rel="noopener">Apple Maps</a>`;
  const google = `<a class="maps" href="${esc(googleMapsUrl(ll))}" target="_blank" rel="noopener">Google Maps</a>`;
  return `<div class="maps-row"><span>📍 Open in</span>${isApple() ? apple + google : google}</div>`;
}

// ---------- glide the camera so the selection is clear of the info card ----------
let fly = null;
/** The part of the screen (in pixels) not covered by the top bar, hint or the info card. */
function openArea() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const a = { left: 0, top: 0, right: W, bottom: H };
  for (const el of [document.querySelector('#map-ui .topbar'), document.querySelector('#map-ui .toprow'), $('prop-hint')]) {
    if (!el || el.offsetParent === null || el.classList.contains('fading')) continue;
    a.top = Math.max(a.top, el.getBoundingClientRect().bottom);
  }
  const card = $('prop-card').getBoundingClientRect();
  // (from its height, not its on-screen top: the card may still be sliding up)
  if (!card.width) { /* no card open (a street from search): the whole screen below the top bar */ } else if (card.width > W * 0.6) a.bottom = Math.min(a.bottom, $('prop-card').offsetTop); // phone: card along the bottom
  else a.right = Math.min(a.right, card.left); // wide screen: card on the right
  const m = 18; // breathing room around the selection
  return { left: a.left + m, top: a.top + m, right: a.right - m, bottom: a.bottom - m, W, H };
}
const flyCam = new THREE.PerspectiveCamera();
const flyRay = new THREE.Raycaster();
const LARGE_LOT = 600; // metres across: bigger lots are framed at the tap, not as a whole
/**
 * Glide so pts sit in the open area. Never zooms in, unless closer is given (search results).
 * closer may be a distance in metres, or a view { dist, tilt } to land at that height and angle.
 */
function frameSelection(pts, closer = Infinity) {
  if (!pts.length) return;
  const area = openArea();
  if (area.right - area.left < 40 || area.bottom - area.top < 40) return;
  const sx = ((area.left + area.right) / 2 / area.W) * 2 - 1;
  const sy = -((area.top + area.bottom) / 2 / area.H) * 2 + 1;
  const box = new THREE.Box3().setFromPoints(pts);
  const centre = box.getCenter(new THREE.Vector3());
  const dir = camera.position.clone().sub(controls.target);
  let dist;
  if (typeof closer === 'object') {
    // a set view: keep the compass heading, set the tilt and the distance
    const sph = new THREE.Spherical().setFromVector3(dir);
    sph.phi = closer.tilt;
    sph.radius = 1;
    dir.setFromSpherical(sph);
    dist = closer.dist;
  } else {
    dist = Math.min(dir.length(), closer);
    dir.normalize();
  }
  const target = controls.target.clone();
  flyCam.copy(camera);
  const hit = new THREE.Vector3();
  const v = new THREE.Vector3();
  // zooming out is only to fit the selection, and gently: never more than 1.5 times further than
  // now, and not at all with the tax layer on (its raised lots are tall; you'd have to zoom back in)
  const maxDist = typeof closer === 'object' ? (closer.fit?Math.min(controls.maxDistance,Math.max(dist,1200)):dist) : tax.visible ? dist : Math.min(controls.maxDistance, Math.max(dist * 1.5, 120));
  for (let i = 0; i < 6; i++) {
    // pan so the middle of the selection lands in the middle of the open area
    flyCam.position.copy(target).addScaledVector(dir, dist);
    flyCam.lookAt(target);
    flyCam.updateMatrixWorld();
    flyRay.setFromCamera(new THREE.Vector2(sx, sy), flyCam);
    if (!ground.intersectRay(flyRay.ray, hit)) return;
    target.x += centre.x - hit.x;
    target.z += centre.z - hit.z;
    flyCam.position.copy(target).addScaledVector(dir, dist);
    flyCam.updateMatrixWorld();
    // zoom out if the selection doesn't fit in the open area (never zoom in: keep the person's zoom)
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    let behind = false;
    for (const p of pts) {
      v.copy(p).project(flyCam);
      if (v.z > 1) { behind = true; continue; } // behind the camera: doesn't fit
      const px = ((v.x + 1) / 2) * area.W;
      const py = ((1 - v.y) / 2) * area.H;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    let scale = minX === Infinity ? 1.5
      : Math.max((maxX - minX) / (area.right - area.left), (maxY - minY) / (area.bottom - area.top));
    if (behind) scale = Math.max(scale, 1.3);
    if (scale <= 1 || dist >= maxDist || i===5) break;
    dist = Math.min(maxDist, dist * scale * 1.05);
  }
  startFly(target, target.clone().addScaledVector(dir, dist));
}
/**
 * A smooth camera glide. The view swings round (tilt, heading) and zooms evenly rather than
 * sliding in a straight line, and a long hop across the city rises up and comes back down, like a
 * plane, so you can see where you're going. Longer hops take a little longer (0.7 to 1.6 s).
 */
const sphA = new THREE.Spherical();
const sphB = new THREE.Spherical();
function startFly(toTarget, toPos) {
  const fromTarget = controls.target.clone();
  sphA.setFromVector3(camera.position.clone().sub(fromTarget));
  sphB.setFromVector3(toPos.clone().sub(toTarget));
  let dTheta = sphB.theta - sphA.theta; // turn the short way round
  if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
  if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
  const travel = Math.hypot(toTarget.x - fromTarget.x, toTarget.z - fromTarget.z);
  const high = Math.max(sphA.radius, sphB.radius);
  fly = {
    t: 0,
    dur: 0.7 + 0.9 * Math.min(1, travel / 2500),
    fromTarget, toTarget,
    r0: sphA.radius, r1: sphB.radius, p0: sphA.phi, p1: sphB.phi, th0: sphA.theta, dth: dTheta,
    rise: Math.max(0, Math.min(travel * 0.45, controls.maxDistance) - high), // extra height mid-hop
  };
}
const flySph = new THREE.Spherical();
function updateFly(dt) {
  fly.t = Math.min(1, fly.t + dt / fly.dur);
  const t = fly.t;
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; // ease in and out
  controls.target.lerpVectors(fly.fromTarget, fly.toTarget, e);
  // zoom evenly (a step in, or out, looks the same at any height), plus the rise for a long hop
  flySph.radius = fly.r0 * (fly.r1 / fly.r0) ** e + fly.rise * Math.sin(Math.PI * e);
  flySph.phi = fly.p0 + (fly.p1 - fly.p0) * e;
  flySph.theta = fly.th0 + fly.dth * e;
  camera.position.setFromSpherical(flySph).add(controls.target);
  if (fly.t >= 1) fly = null;
}
canvas.addEventListener('wheel', () => { fly = null; }, { passive: true });

const raycaster = new THREE.Raycaster();
function groundPoint(ndcX, ndcY) {
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
  return ground.intersectRay(raycaster.ray);
}

/**
 * Keep the point the camera orbits on the ground as it pans over hills and valleys, moving the
 * camera up and down with it, and never let the camera dip into a hill.
 */
function followGround(dt) {
  const t = controls.target;
  // following Gary: keep the view on him up in the air, not on the ground under him
  const want = following && followed?.height ? followed.height() : ground.heightAt(t.x, t.z);
  const dy = (want - t.y) * (1 - Math.exp(-dt * 6));
  t.y += dy;
  camera.position.y += dy;
  const floor = ground.heightAt(camera.position.x, camera.position.z) + 8;
  if (camera.position.y < floor) camera.position.y = floor;
}

function tryPlace(x, z) {
  // search radius grows with zoom so it stays easy to hit a street with a finger
  const radius = Math.max(25, camera.position.distanceTo(controls.target) * 0.06);
  // prefer proper streets over parking-lot and driveway service roads
  const hit = world.nearestRoad(x, z, radius, radius * 0.5);
  if (!hit) {
    toast('No street there. Tap closer to a road.');
    return;
  }
  let dx = hit.dirX;
  let dz = hit.dirZ;
  const oneway = (hit.road.f || 0) & 1;
  if (!oneway) {
    // face away from the camera, which is usually what you expect
    const cx = hit.x - camera.position.x;
    const cz = hit.z - camera.position.z;
    if (dx * cx + dz * cz < 0) { dx = -dx; dz = -dz; }
  }
  // drive on the right: shift a little to the right-hand lane on two-way roads
  const off = oneway ? 0 : Math.min(2, hit.road.w / 4);
  car.place(hit.x - dz * off, hit.z + dx * off, dx, dz);
  view = 'driver';
  setMode('drive');
  const name = world.roadName(hit.road);
  toast(name ? `On ${name}` : 'Ready to drive');
}

let down = null;
canvas.addEventListener('pointerdown', (e) => {
  fly = null; // touching the map takes over from the camera glide
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
});
canvas.addEventListener('pointerup', (e) => {
  const tapMode = mode === 'place' || (mode === 'map' && ((propertyOn && parcels.loaded) || traffic.loaded));
  if (dismissTap === e.pointerId) { dismissTap = null; down = null; return; }
  if (!tapMode || !down || down.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 10 && performance.now() - down.t < 600) {
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    if (mode === 'place') {
      const p = groundPoint(nx, ny);
      if (p) tryPlace(p.x, p.z);
    } else if (propertyOn && parcels.loaded && tax.visible && tapTaxBar(nx, ny)) {
      // tapped a lot raised by the tax layer (they stand in front of vehicles and buildings)
    } else if (projects.visible && tapProject(e.clientX - r.left, e.clientY - r.top, r)) {
      // tapped a project's pin
    } else if (tapVehicle(e.clientX - r.left, e.clientY - r.top, r)) {
      // tapped a ship, train, truck, bus or crane: follow it
      clearStreet();
    } else if (propertyOn && parcels.loaded) {
      // a tap on a roof means the lot under that roof
      raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = raycaster.intersectObjects(world.buildingMeshes.filter((m) => m.visible), false);
      // a tax bar (lot raised by the tax layer) in front of any building opens that lot's card
      const p = hits.length ? hits[0].point : groundPoint(nx, ny);
      if (p) showProperty(p.x, p.z, hits.length ? world.buildingAt(p.x, p.y, p.z) : null);
    }
  }
  down = null;
});

/** Open the project whose pin is under a tap, if there is one. */
function tapProject(x, y, r) {
  const pr = projects.pick(camera, x, y, r.width, r.height);
  if (!pr) return false;
  showProject(pr);
  return true;
}

/** Open the card of the tax layer's raised lot under a tap, if there is one. */
function tapTaxBar(nx, ny) {
  raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const bar = tax.pick(raycaster);
  if (!bar) return false;
  showProperty(bar.x, bar.z, buildingOnLot(bar.x, bar.z));
  return true;
}

// ---------- drive controls (touch + keyboard) ----------
const held = new Set();
document.querySelectorAll('.ctl').forEach((btn) => {
  const name = btn.dataset.ctl;
  const on = (e) => {
    e.preventDefault();
    btn.setPointerCapture?.(e.pointerId);
    held.add(name);
    btn.classList.add('active');
  };
  const off = () => {
    held.delete(name);
    btn.classList.remove('active');
  };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('lostpointercapture', off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});
const keys = new Set();
const KEYMAP = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
// Only while driving, and never while typing in a box (the search field): there, W A S D and the
// arrows are letters and cursor keys, not the car's controls.
const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
window.addEventListener('keydown', (e) => { if (mode === 'drive' && !typing(e) && KEYMAP[e.code]) { keys.add(KEYMAP[e.code]); e.preventDefault(); } });
window.addEventListener('keyup', (e) => keys.delete(KEYMAP[e.code]));
window.addEventListener('blur', () => { keys.clear(); held.clear(); });
const isDown = (n) => held.has(n) || keys.has(n);

$('btn-camera').addEventListener('click', () => {
  view = view === 'driver' ? 'chase' : 'driver';
  setFov();
  camera.updateProjectionMatrix();
});
$('btn-exit').addEventListener('click', () => {
  controls.target.set(car.x, car.y, car.z);
  camera.position.set(car.x - car.fx * 220, car.y + 260, car.z - car.fz * 220);
  camera.up.set(0, 1, 0);
  controls.update();
  setMode('map');
});

// ---------- camera following the car ----------
const chasePos = new THREE.Vector3();
function setCarParts(outside) {
  const u = car.object.userData;
  u.cabin.visible = outside;
  u.roof.visible = outside;
  u.body.visible = outside;
  u.hood.visible = !outside;
}
const tmp = new THREE.Vector3();
function updateDriveCamera(dt) {
  const shake = car.bump * 0.15;
  if (view === 'driver') {
    camera.near = 0.1;
    // driver's seat (left side), just behind the windscreen
    const seatX = -0.38;
    const seatZ = -0.1;
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    camera.position.set(
      car.x + seatX * cos + seatZ * sin,
      car.y + 1.3 + (Math.random() - 0.5) * shake,
      car.z - seatX * sin + seatZ * cos,
    );
    camera.rotation.set(-0.035 + car.pitch, car.heading - car.steer * 0.04, 0, 'YXZ');
    setCarParts(false);
  } else {
    setCarParts(true);
    tmp.set(car.x - car.fx * 9, 0, car.z - car.fz * 9);
    tmp.y = Math.max(car.y, ground.heightAt(tmp.x, tmp.z)) + 3.8;
    if (chasePos.lengthSq() === 0) chasePos.copy(tmp);
    chasePos.lerp(tmp, 1 - Math.exp(-dt * 5));
    // keep the camera out of buildings by pulling it in when blocked
    camera.position.copy(chasePos);
    camera.lookAt(car.x + car.fx * 6, car.y + 1.2, car.z + car.fz * 6);
  }
  camera.updateProjectionMatrix();
}

// ---------- the detailed King Street ----------
// Fetched only once the camera comes near it (king-test/in-map.js); up close you can also walk it.
let king = null; let kingWalk = null; let kingAsked = false; let kingLift = null;
const nowMs = () => (traffic.loaded ? traffic.now() : Date.now());
const walkFrom = { target: new THREE.Vector3(), position: new THREE.Vector3() };
function showWalkButton() {
  const loading = king?.state === 'loading';
  show('btn-walk', mode === 'map' && (loading || !!king?.on));
  $('btn-walk').disabled = loading;
  $('btn-walk').textContent = loading ? 'Bringing in King Street…' : '🚶 Walk King Street';
}
async function startKing() {
  kingAsked = true;
  try {
    const [{ KingStreet }, { Walk }] = await Promise.all([import('./king-test/in-map.js'), import('./king-test/walk.js')]);
    king = new KingStreet({ renderer, scene, camera, world, ground, sky, base: `${import.meta.env.BASE_URL}king/`, onState: showWalkButton });
    king.restore = () => { nightLayer.lastKey = ''; }; // the haze goes back to the map's own colour
    kingLift = (u, n) => king.liftAt(u, n);
    kingWalk = Object.assign(new Walk(new THREE.PerspectiveCamera(), canvas, $('walk-pad')), { on: false, lift: kingLift });
  } catch (err) { console.warn('No detailed King Street', err); }
}
const kingNear = () => { const [u, n] = toBlock(camera.position.x, camera.position.z); return Math.hypot(Math.max(0, Math.abs(u - 20) - 300), n, camera.position.y) < 760; };
function updateKing(dt, idle) {
  if (!king) { if (!kingAsked && propertyOn && kingNear()) startKing(); return; }
  if (frame % 30 === 0 && king.showing) for (const o of [traffic.group, car.object, gulls.mesh, gulls.teeth, gulls.tie, nightLayer.vehicles?.glows?.points]) keepOnKing(o);
  king.update(dt, sunElevation(nowMs()), world.look !== 'basic' && !world.buildingsHidden, idle);
}
/** Vehicles of the map that are on King Street: the street's own cars make way for them. */
function onKing() {
  const list = mode === 'drive' ? [car] : [];
  for (const v of traffic.buses?.visibleBuses() || []) { const p = v.position(); if (p && !p.offMap && Math.abs(toBlock(p.x, p.z)[1]) < 12) list.push(p); }
  return list;
}
$('btn-walk').addEventListener('click', () => {
  if (!king?.on) return;
  walkFrom.target.copy(controls.target); walkFrom.position.copy(camera.position);
  const u = THREE.MathUtils.clamp(toBlock(controls.target.x, controls.target.z)[0], -190, 250);
  kingWalk.set(u, 1.68, u < -145 ? 5.8 : u > 195 ? 2 : -11.9, 0, 0.05);
  setMode('walk');
});
$('btn-walk-exit').addEventListener('click', () => {
  setMode('map');
  camera.up.set(0, 1, 0);
  controls.target.copy(walkFrom.target); camera.position.copy(walkFrom.position);
  controls.update();
});
/** The latest time the clock can reach at which the sun is at this height (on its way down), or the hour given. */
for (const b of document.querySelectorAll('[data-light]')) b.addEventListener('click', () => {
  if (b.dataset.light === 'now') { ribbon.goLive(); return; }
  const range = traffic.range; const day = Math.floor((Date.now() - 4 * 3.6e6) / 8.64e7) * 8.64e7 + 4 * 3.6e6; // today's midnight, Atlantic time
  const of = (start) => { if (b.dataset.light === 'day') return start + 13.5 * 3.6e6; for (let t = start + 13 * 3.6e6; t < start + 24 * 3.6e6; t += 6e4) if (sunElevation(t) < (b.dataset.light === 'dusk' ? -3 : -14)) return t; return start + 23 * 3.6e6; };
  let t = of(day); if (range && t > range.max) t = of(day - 8.64e7);
  ribbon.playOn(); traffic.setTime(t); lastClock = '';
});
const walkTurn = new THREE.Quaternion();
function updateWalkCamera(dt) {
  kingWalk.update(dt);
  const eye = kingWalk.c; const [x, z] = toBlock.back(eye.position.x, eye.position.z);
  camera.position.set(x, eye.position.y, z);
  camera.quaternion.copy(eye.quaternion).premultiply(walkTurn.setFromRotationMatrix(king.back));
  controls.target.set(x, eye.position.y, z);
}

// ---------- main loop ----------
// While nobody is touching the map, it is drawn 30 times a second instead of 60: ships and trains
// still move smoothly, and the phone's GPU (and battery) does half the work. Touching, the camera
// glide, the time lever and driving all get the full 60.
let activeUntil = 0;
const wake = () => { activeUntil = performance.now() + 1200; }; // covers the camera's glide to a stop
for (const ev of ['pointerdown', 'pointermove', 'wheel']) canvas.addEventListener(ev, wake, { passive: true });
window.addEventListener('keydown', wake);
let tick = 0;
const clock = new THREE.Timer();
let frame = 0;
let lastStreet = '';
renderer.setAnimationLoop(() => {
  if (mode === 'loading') return; // nothing to see behind the loading screen: all the time goes to building
  const idle = (mode === 'map' || mode === 'place') && !fly && !scrub && performance.now() > activeUntil;
  if (idle && (tick++ & 1)) return;
  clock.update();
  const dt = Math.min(0.05, clock.getDelta());
  frame++;
  lookTime.value = clock.getElapsed(); // the water's ripples
  if (mode === 'drive') {
    car.update(dt, {
      gas: isDown('gas') ? 1 : 0,
      brake: isDown('brake') ? 1 : 0,
      steer: (isDown('left') ? 1 : 0) - (isDown('right') ? 1 : 0),
    });
    updateDriveCamera(dt);
    if (frame % 6 === 0) {
      $('speed').textContent = Math.round(Math.abs(car.speed) * 3.6);
      const street = car.onRoad ? world.roadName(car.onRoad.road) || 'Unnamed road' : 'Off road';
      if (street !== lastStreet) { $('street').textContent = street; lastStreet = street; }
    }
    if (frame % 15 === 0) world.updateVisibility(car.x, car.z, 1500);
    if (frame % 15 === 7) world.updateDetails(car.x, car.z, true);
    world.updateWindow(car.x, car.z);
    shadows.update(car.x, car.z, camera.position);
    trees.update(car.x, car.z, camera.position);
  } else if (mode === 'walk') {
    updateWalkCamera(dt);
    const p = camera.position;
    if (frame % 15 === 0) world.updateVisibility(p.x, p.z, 1500);
    if (frame % 15 === 7) world.updateDetails(p.x, p.z, true);
    world.updateWindow(p.x, p.z);
    shadows.update(p.x, p.z, p);
    trees.update(p.x, p.z, p);
    if (!king.on) $('btn-walk-exit').click();
  } else if (mode !== 'loading') {
    if (fly) updateFly(dt);
    controls.update();
    if (!fly) followGround(dt);
    const dist = camera.position.distanceTo(controls.target);
    // nearer clipping plane when zoomed out: sharper depth, so hills hide what is behind them cleanly
    const near = Math.min(20, Math.max(0.5, dist * 0.005));
    if (Math.abs(near - camera.near) > camera.near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    // haze over distant ground, like the air outdoors (keeps the city's own lots clear)
    const lowView = fundy.value * THREE.MathUtils.smoothstep(controls.getPolarAngle(), 1.04, 1.38);
    scene.fog.near = THREE.MathUtils.lerp(dist * 1.6 + 1100, dist * (daylight.value ? 1.3 : 0.75), lowView);
    scene.fog.far = THREE.MathUtils.lerp(dist * 4 + 4500, dist * 1.5 + 2150, lowView);
    // Keep the selected lot and all picking. Suppress the all-lots wireframe at the horizon.
    if (parcels.lines) parcels.lines.visible = parcels.visible && (lowView < 0.78 || dist < 240);
    chasePos.set(0, 0, 0);
    parcels.update(clock.getElapsed(), dist);
    projects.update(camera, canvas.clientHeight);
    if (!vehicleSparkle) vehicleSparkle = new VehicleSparkle(scene);
    vehicleSparkle.update(clock.getElapsed(), dist);
    if (frame % 15 === 0) world.updateVisibility(controls.target.x, controls.target.z, scene.fog.far);
    if (frame % 15 === 7) world.updateDetails(controls.target.x, controls.target.z, dist < 1100);
    world.updateWindow(controls.target.x, controls.target.z);
    // shadows and trees near the view: built a little each frame, faded in, thinned with distance
    shadows.update(controls.target.x, controls.target.z, camera.position);
    trees.update(controls.target.x, controls.target.z, camera.position);
    if (labels) labels.update(camera, canvas.clientWidth, canvas.clientHeight);
  }
  gulls.update(dt, camera, mode === 'drive' ? 40 : camera.position.distanceTo(controls.target));
  // the tide at the clock's time (to the centimetre): harbour water, quay walls and ships
  const tideMs = traffic.loaded ? traffic.now() : Date.now();
  currentSpeed.value = currentStrengthAt(tides.data, tideMs, tides.riverAt(tideMs).head + mapConfig.tide.extraRiverHeadMetres);
  // Use elapsed time even at 15 FPS, but skip long pauses after backgrounding.
  const waterDt = clock.getDelta();
  currentPhase.value = advanceCurrentPhase(currentPhase.value, currentSpeed.value, waterDt > .5 ? 0 : waterDt);
  const sea = Math.round(tides.levelAt(tideMs) * 100) / 100;
  if (sea !== traffic.seaY) { traffic.seaY = sea; world.setTide(sea); }
  traffic.update(); // always running (does nothing until loaded)
  updateWakes(traffic, mode === 'drive' ? camera.position : controls.target);
  nightLayer.update(traffic.loaded ? traffic.now() : Date.now(), mode === 'drive' ? camera.position : controls.target);
  ugwug.update(dt, camera, mode === 'drive' ? 40 : camera.position.distanceTo(controls.target), traffic.loaded ? traffic.now() : Date.now(), traffic.seaY || 0, tides);
  if (traffic.loaded) {
    if (scrub || frame % 10 === 0) ribbon.draw();
    if (frame % (scrub ? 3 : 10) === 0) updateTrafficClock();
  }
  if (following && mode === 'map') followVehicle();
  if (following && frame % 10 === 0) updateCard();
  updateKing(dt, idle);
  if (!king?.render(king.showing ? onKing() : [])) renderer.render(scene, camera);
  if (perfStartup.firstFrameMs === null) perfStartup.firstFrameMs = Math.round(performance.now());
  if (diagnostics?.collecting) diagnostics.frame(performance.now(), idle);
});
// Handy for debugging from the browser console.
window.__app = { get king() { return king; }, get kingWalk() { return kingWalk; }, setMode, nightLayer, trees, shadows, tax, world, ground, car, camera, controls, scene, renderer, parcels, traffic, gulls, ugwug, tides, THREE, follow, projects, layers };
function openDiagnostics() {
  show('info', false);
  diagnostics ||= new PerformanceDiagnostics(window.__app, perfStartup, loadTimes);
  diagnostics.open();
}
$('btn-perf').addEventListener('click', openDiagnostics);
// Optional URL flag for repeatable preview runs; ordinary visits remain off by default.
if (new URLSearchParams(location.search).get('perf') === '1') {
  // Wait for the first map frame; avoid scanning the scene during initial construction.
  const wait = () => perfStartup.firstFrameMs === null ? requestAnimationFrame(wait) : openDiagnostics();
  requestAnimationFrame(wait);
}
