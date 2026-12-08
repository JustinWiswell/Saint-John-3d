import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { World } from './world.js';
import { ground } from './ground.js';
import { Car } from './car.js';
import { ParcelLayer, pointIn } from './parcels.js';
import { VehicleSparkle } from './vehicle-sparkle.js';
import { parcelCentre, toLatLon, appleMapsUrl, googleMapsUrl, isApple } from './maplink.js';
import { TrafficLayer } from './traffic.js';
import { createTelegraph } from './telegraph.js';
import { localSeconds } from './traffic-sim.js';
import { NeighbourhoodLabels } from './labels.js';

const $ = (id) => document.getElementById(id);
const SKY = 0xa9c8e8;

// ---------- renderer, scene, camera ----------
const canvas = $('view');
const dpr = window.devicePixelRatio || 1;
// Logarithmic depth: even depth precision near and far. iPhones (Metal) show the ground poking
// through roads with the ordinary depth buffer; this keeps roads cleanly on top of the hills.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(dpr, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 3000, 9000);
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 15000);

scene.add(new THREE.HemisphereLight(0xdfeaff, 0x8a8f7a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-0.6, 1, 0.35);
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
let propertyOn = false;
const traffic = new TrafficLayer(scene);
let trafficOn = false; // the Traffic controls are open (vehicles themselves always run)
let following = false; // camera follows the train
const lastFollow = new THREE.Vector3();

let labels = null; // neighbourhood names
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
// startup, and explains the time controls each time 🚆 Traffic opens.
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
  if (m !== 'map') showHint(false);
  show('traffic-bar', m === 'map' && trafficOn);
  show('time-bar', m === 'map' && traffic.loaded);
  if (m !== 'map' && following) setFollowing(false);
  if (m !== 'map') closeCard();
  controls.enabled = m !== 'drive';
  if (labels) labels.setVisible(m !== 'drive');
  if (m === 'drive') {
    scene.fog.near = 250;
    scene.fog.far = 1400;
    camera.near = 0.1;
    camera.far = 2000;
  } else {
    camera.near = 0.5;
    camera.far = 15000;
  }
  setFov();
  camera.updateProjectionMatrix();
}

// ---------- loading ----------
async function load() {
  const url = `${import.meta.env.BASE_URL}data/map.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Map data not found (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    $('loading-label').textContent = `Downloading map… ${(got / 1e6).toFixed(1)} MB`;
    if (total) $('loading-bar').style.width = `${Math.min(30, (got / total) * 30)}%`;
  }
  const text = new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
  $('loading-label').textContent = 'Reading map…';
  await new Promise((r) => setTimeout(r, 0));
  const data = JSON.parse(text);
  if (data.terrain) {
    // real ground heights (a small binary file); without them the ground is simply flat
    $('loading-label').textContent = 'Shaping the hills…';
    try { await ground.load(`${import.meta.env.BASE_URL}data/${data.terrain.file}`, data.terrain); } catch (err) { console.warn('No terrain, flat ground', err); }
  }
  await world.build(data, (f, label) => {
    $('loading-bar').style.width = `${30 + f * 70}%`;
    $('loading-label').textContent = label;
  });
  if (data.origin) labels = new NeighbourhoodLabels(canvas, data.origin);
  if (data.generated) $('data-date').textContent = `Data from ${data.generated.slice(0, 10)}.`;
  if (data.name) document.title = `${data.name} Digital Twin`;

  const [sx, sy] = data.start || [0, 0];
  const start = new THREE.Vector3(sx / 10, 0, -sy / 10);
  start.y = ground.heightAt(start.x, start.z);
  controls.target.copy(start);
  camera.position.set(start.x + 350, start.y + 520, start.z + 650);
  controls.update();
  show('loading', false);
  setMode('map');
  // The property finder is the main view: switch it on straight away.
  startProperty();
  startTraffic();
}

load().catch((err) => {
  console.error(err);
  $('loading-label').textContent = `Could not load the map: ${err.message}`;
});

// ---------- map mode buttons ----------
$('btn-drive').addEventListener('click', () => setMode('place'));
$('btn-place-cancel').addEventListener('click', () => setMode('map'));
$('btn-place-centre').addEventListener('click', () => {
  // ray from the middle of the screen to the ground
  const p = groundPoint(0, 0);
  if (p) tryPlace(p.x, p.z);
});

// ---------- simulated traffic ----------
// Trains, ships, tugs and the ferry always run quietly in the background at real-time pace, with
// no controls showing, so the property finder stays clean but the city feels alive. Taps go to
// lots and buildings. Tapping 🚆 Traffic opens the controls (scrub, follow, 🛳) and lets a tap on a
// vehicle follow it; closing them brings the clock back to now.
let trafficLoading = null;
function startTraffic() {
  if (!trafficLoading) {
    trafficLoading = traffic.load(`${import.meta.env.BASE_URL}data/traffic.json`)
      .then(() => { traffic.setVisible(true); show('time-bar', mode === 'map'); show('traffic-time', true); buildShipEvents(); updateTrafficClock(); updateHops(); show('btn-cruise', (traffic.realCalls || []).some((c) => traffic.range && c.arrive >= localSeconds(traffic.range.min) && c.arrive <= localSeconds(traffic.range.max))); return true; })
      .catch((err) => { console.warn('No traffic data', err); trafficLoading = null; return false; });
  }
  return trafficLoading;
}
async function setTraffic(on) {
  if (on && !traffic.loaded) {
    $('btn-traffic').textContent = '🚆 Loading…';
    const ok = await startTraffic();
    $('btn-traffic').textContent = '🚆 Traffic';
    if (!ok) { toast('Traffic data is not available in this version of the map.'); return; }
  }
  if (on) {
    if (traffic.vehicles.length) showHint(mode === 'map', false, 'Tap a train, ship or truck to follow it');
    else toast('No railway, port or ferry found in the map area.');
  } else {
    showHint(false);
    setFollowing(false); // the clock is separate now: it stays wherever it was set
  }
  trafficOn = on;
  $('btn-traffic').classList.toggle('on', on);
  show('traffic-bar', mode === 'map' && on);
}
$('btn-traffic').addEventListener('click', () => setTraffic(!trafficOn));
// Time: a ship's engine-order telegraph (see telegraph.js). Push the lever towards AHEAD and time
// runs forward, towards ASTERN and it runs back; let go and it springs back to STOP (real time) from
// wherever time got to. Tap the clock to come back to now.
let scrub = false; // the lever is held
createTelegraph($('telegraph'), {
  onSpeed: (x) => { traffic.setSpeed(x); lastClock = ''; updateTrafficClock(); },
  onHold: (on) => { scrub = on; lastClock = ''; updateTrafficClock(); },
});
const scrubLabel = (x) => (x >= 3600 ? `${(x / 3600).toFixed(x >= 36000 ? 0 : 1)} h/s` : x >= 60 ? `${Math.round(x / 60)} min/s` : `${Math.round(x)}×`);
// Ship hops, like chapter skips on a video: jump to the next (or previous) real ship arrival or
// departure, from the port's schedules and live AIS, and follow that ship.
let shipEvents = [];
const HOP_LEAD = { docks: 20 * 60, sails: 5 * 60 }; // land a little before, to watch it happen
const hopAt = (e) => e.t - HOP_LEAD[e.verb];
function buildShipEvents() {
  shipEvents = [];
  for (const c of [...(traffic.realCalls || []), ...(traffic.liveCalls || [])]) {
    if (!c.ship) continue;
    shipEvents.push({ t: c.arrive, verb: 'docks', c });
    if (!c.open) shipEvents.push({ t: c.depart, verb: 'sails', c });
  }
  // only events the clock can reach: inside the span of the real ship data
  const rg = traffic.range;
  shipEvents = rg ? shipEvents.filter((e) => hopAt(e) >= localSeconds(rg.min) && e.t <= localSeconds(rg.max)) : [];
  shipEvents.sort((p, q) => hopAt(p) - hopAt(q));
  show('hop-row', shipEvents.length > 0);
}
const nextHop = (t) => shipEvents.find((e) => hopAt(e) > t + 30);
const prevHop = (t) => { for (let k = shipEvents.length - 1; k >= 0; k--) if (hopAt(shipEvents[k]) < t - 30) return shipEvents[k]; return null; };
// "CMA CGM SURABAYA" -> "CMA CGM Surabaya": short words stay as initials, the rest title case
const shipName = (n) => (n === n.toUpperCase() ? n.split(' ').map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())).join(' ') : n);
function inWords(sec) {
  const s = Math.abs(sec);
  const w = s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 48 * 3600 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`;
  return sec >= 0 ? `in ${w}` : `${w} ago`;
}
let hopText = '';
function updateHops() {
  if (!shipEvents.length) return;
  const t = localSeconds(traffic.now());
  const e = nextHop(t);
  const txt = e ? `${shipName(e.c.ship)} ${e.verb} ${inWords(e.t - t)} ›` : 'No more ships on the schedule';
  if (txt !== hopText) { $('hop-next').textContent = txt; hopText = txt; }
  $('hop-next').disabled = !e;
  $('hop-prev').disabled = !prevHop(t);
}
function hopTo(e) {
  if (!e) return;
  traffic.setSpeed(1);
  traffic.jumpTo(hopAt(e));
  traffic.update();
  const ship = traffic.vehicles.find((v) => v.state?.c === e.c);
  if (ship) { if (!trafficOn) setTraffic(true); follow(ship, true); }
  lastClock = '';
  updateTrafficClock();
  updateHops();
}
$('hop-next').addEventListener('click', () => hopTo(nextHop(localSeconds(traffic.now()))));
$('hop-prev').addEventListener('click', () => hopTo(prevHop(localSeconds(traffic.now()))));
$('traffic-time').addEventListener('click', () => {
  traffic.setSpeed(1);
  traffic.resetToNow();
  lastClock = '';
  updateTrafficClock();
});
// Following: tap a train or ship (or 🔍) and the view paces it, with a magenta glow and a small
// card saying what it is. Drag, pinch or twist to look around: it stays selected and the view
// keeps pace from wherever you put it. 🔍 re-centres, then moves on to the next one; ✕ stops.
let followed = null;
let vehicleSparkle = null; // magenta sparkles around the followed ship or crane
function setFollowing(on, vehicle = null) {
  if (followed && followed !== vehicle) followed.setHighlight(false);
  following = on;
  followed = on ? vehicle : null;
  if (followed) followed.setHighlight(true);
  vehicleSparkle?.set(followed);
  $('btn-find-train').classList.toggle('on', on);
  controls.zoomToCursor = !on; // zoom towards the middle while following, not towards a finger
  show('veh-card', on);
  if (on) updateCard(true);
  if (on) showHint(false);
}
function follow(v, quiet = false) {
  if (v.isShip && v.position().offMap) {
    showHint(true, false, `${v.name} isn't in Saint John right now`);
    return;
  }
  fly = null; // following a vehicle takes over from any camera glide to a lot
  const p = v.position();
  const c = clampToMap(p);
  const off = camera.position.clone().sub(controls.target).setLength(Math.min(700, camera.position.distanceTo(controls.target)));
  controls.target.set(c.x, 0, c.z);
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
$('btn-find-train').addEventListener('click', () => {
  const list = traffic.vehicles;
  if (!list.length) { toast('Nothing moving on this map.'); return; }
  if (following && !centred()) { follow(followed, true); return; } // looked around: re-centre
  // next vehicle that is on the map right now (trains first, then ships), or the first one
  const start = following ? list.indexOf(followed) + 1 : 0;
  for (let k = 0; k < list.length; k++) {
    const v = list[(start + k) % list.length];
    if (v.visible) { follow(v); return; }
  }
  follow(list[0]);
});
$('veh-close').addEventListener('click', () => setFollowing(false));
let cardText = '';
function updateCard(force = false) {
  if (!followed) return;
  const txt = traffic.statusOf(followed);
  // a detail we don't have is left off the card (no "Not available" rows)
  const rows = traffic.detailsOf(followed).filter(([, v]) => v != null && v !== 'Not available' && !(Array.isArray(v) && !v.length));
  const key = txt + JSON.stringify(rows);
  if (force || key !== cardText) {
    $('veh-name').textContent = followed.name;
    $('veh-status').textContent = txt;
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
    box.classList.toggle('hidden', !rows.length);
    cardText = key;
  }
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
  fly = { t: 0, fromTarget: controls.target.clone(), fromPos: camera.position.clone(), toTarget: where.clone(), toPos: where.clone().add(off) };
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
  const ship = traffic.vehicles.find((v) => v.state?.c === c);
  if (ship) follow(ship, true);
  const day = new Date(c.arrive * 1000).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  toast(`${day}: ${c.ship} (${c.line}) on the port's cruise schedule. Tap 🛳 for the next one, or the clock to come back to now.`, 5000);
});
let lastClock = '';
function updateTrafficClock() {
  const d = new Date(traffic.now());
  let txt = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  if (offToday()) txt = `${d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} ${txt}`;
  const live = !scrub && Math.abs(traffic.now() - Date.now()) < 90000;
  const edge = scrub ? traffic.atLimit() : 0;
  if (scrub && !traffic.range) txt = 'No ship data to move through';
  else if (edge) txt = `${edge > 0 ? 'End' : 'Start'} of ship data · ${d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', hour12: false })}`;
  else if (scrub) txt = `${scrubLabel(Math.abs(traffic.speed))} · ${offToday() ? `${d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} ` : ''}${d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', hour12: false })}`;
  else if (!live) txt = `${txt} ↺`; // not now: tap to come back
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

async function startProperty() {
  const hint = $('prop-hint');
  hint.textContent = 'Loading property lines…';
  showHint(mode === 'map', true); // stays up while loading
  try {
    await parcels.load(`${import.meta.env.BASE_URL}data/parcels.json`);
  } catch (err) {
    console.warn('No property data', err);
    showHint(false);
    return;
  }
  propertyOn = true;
  parcels.setVisible(true);
  hint.textContent = 'Tap a building or lot for its tax info';
  showHint(mode === 'map');
}
$('prop-close').addEventListener('click', closeCard);
function closeCard() {
  show('prop-card', false);
  parcels.clearHighlight();
}

function showProperty(x, z, building = null) {
  const hit = parcels.pick(x, z);
  if (!hit) {
    closeCard();
    toast('No property record here (streets and water have none).');
    return;
  }
  const p = hit.parcel;
  const rows = [
    [`Assessed value${p.y ? ` (${p.y})` : ''}`, money(p.v)],
    ['Property tax', p.x != null ? `${money2(p.x)} / year` : '—'],
    ['Last sale', p.s ? `${money(p.s)}${p.t ? ` on ${niceDate(p.t)}` : ''}` : '—'],
    ['Account (PAN)', esc(p.n)],
  ];
  let html = `<h3>${esc(titleCase(p.a) || 'No street address')}</h3>`;
  if (p.d) html += `<div class="desc">${esc(titleCase(p.d))}</div>`;
  html += mapButtons(p, x, z);
  html += `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  if (hit.units.length) {
    const u = hit.units.slice().sort((a, b) => String(a.a).localeCompare(String(b.a), 'en', { numeric: true }));
    const totV = u.reduce((t, x) => t + (x.v || 0), 0);
    const totX = u.reduce((t, x) => t + (x.x || 0), 0);
    html += `<div class="units"><b>${u.length} condo unit${u.length > 1 ? 's' : ''}</b> · assessed ${money(totV)} · tax ${money2(totX)} / year<table>`;
    html += u.slice(0, 60).map((x) => `<tr><td>${esc(titleCase(x.a))}</td><td class="n">${money(x.v)}</td><td class="n">${money2(x.x)}</td></tr>`).join('');
    if (u.length > 60) html += `<tr><td colspan="3">…and ${u.length - 60} more</td></tr>`;
    html += '</table></div>';
  }
  const date = parcels.data.generated ? ` Data downloaded ${parcels.data.generated.slice(0, 10)}.` : '';
  html += `<div class="src">Source: Service New Brunswick property assessment, Open Government Licence – New Brunswick.${date}</div>`;
  $('prop-body').innerHTML = html;
  show('prop-card', true);
  $('prop-card').scrollTop = 0;

  // outline the tapped building too, then bring the lot (and building) into the open part of the screen
  parcels.showBuilding(building?.ring, building?.top);
  let pts = [];
  for (let k = 0; k < p.p.length; k += 2) { const lx = p.p[k] / 10; const lz = -p.p[k + 1] / 10; pts.push(new THREE.Vector3(lx, ground.heightAt(lx, lz), lz)); }
  // Very large lots (the harbour, Courtenay Bay: several km across) would zoom right out to fit.
  // For those, frame just the tapped spot (and building), keeping the zoom; the outline still
  // shows the whole lot.
  const lotBox = new THREE.Box3().setFromPoints(pts);
  if (Math.max(lotBox.max.x - lotBox.min.x, lotBox.max.z - lotBox.min.z) > LARGE_LOT) pts = [new THREE.Vector3(x, ground.heightAt(x, z), z)];
  if (building) for (const [bx, bz] of building.ring) pts.push(new THREE.Vector3(bx, building.top, bz));
  if (following) setFollowing(false);
  frameSelection(pts);
}

/** With the Traffic controls closed, a tap squarely on a ship (not near it) still picks the ship. */
function tapShip(x, y, r) {
  const v = traffic.pick(camera, x, y, r.width, r.height, 22, { shipsOnly: true });
  if (!v) return false;
  setTraffic(true);
  closeCard();
  follow(v, true);
  return true;
}
function tapVehicle(x, y, r) {
  const v = traffic.pick(camera, x, y, r.width, r.height, 36);
  if (!v) return false;
  closeCard();
  follow(v, true);
  return true;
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
  for (const el of [document.querySelector('#map-ui .topbar'), document.querySelector('#map-ui .toprow'), $('prop-hint'), $('veh-card')]) {
    if (!el || el.offsetParent === null || el.classList.contains('fading')) continue;
    a.top = Math.max(a.top, el.getBoundingClientRect().bottom);
  }
  const card = $('prop-card').getBoundingClientRect();
  if (card.width > W * 0.6) a.bottom = Math.min(a.bottom, card.top); // phone: card along the bottom
  else a.right = Math.min(a.right, card.left); // wide screen: card on the right
  const m = 18; // breathing room around the selection
  return { left: a.left + m, top: a.top + m, right: a.right - m, bottom: a.bottom - m, W, H };
}
const flyCam = new THREE.PerspectiveCamera();
const flyRay = new THREE.Raycaster();
const LARGE_LOT = 600; // metres across: bigger lots are framed at the tap, not as a whole
function frameSelection(pts) {
  if (!pts.length) return;
  const area = openArea();
  if (area.right - area.left < 40 || area.bottom - area.top < 40) return;
  const sx = ((area.left + area.right) / 2 / area.W) * 2 - 1;
  const sy = -((area.top + area.bottom) / 2 / area.H) * 2 + 1;
  const box = new THREE.Box3().setFromPoints(pts);
  const centre = box.getCenter(new THREE.Vector3());
  const dir = camera.position.clone().sub(controls.target);
  let dist = dir.length();
  dir.normalize();
  const target = controls.target.clone();
  flyCam.copy(camera);
  const hit = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < 4; i++) {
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
    for (const p of pts) {
      v.copy(p).project(flyCam);
      const px = ((v.x + 1) / 2) * area.W;
      const py = ((1 - v.y) / 2) * area.H;
      if (v.z > 1) { minX = -Infinity; break; } // behind the camera: definitely doesn't fit
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    const scale = minX === -Infinity ? 2
      : Math.max((maxX - minX) / (area.right - area.left), (maxY - minY) / (area.bottom - area.top));
    if (scale <= 1 || dist >= controls.maxDistance) break;
    dist = Math.min(controls.maxDistance, dist * scale * 1.08);
  }
  fly = {
    t: 0,
    fromTarget: controls.target.clone(),
    fromPos: camera.position.clone(),
    toTarget: target,
    toPos: target.clone().addScaledVector(dir, dist),
  };
}
function updateFly(dt) {
  fly.t = Math.min(1, fly.t + dt / 0.7);
  const e = 1 - (1 - fly.t) ** 3; // ease out
  controls.target.lerpVectors(fly.fromTarget, fly.toTarget, e);
  camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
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
  const want = ground.heightAt(t.x, t.z);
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
  const tapMode = mode === 'place' || (mode === 'map' && ((propertyOn && parcels.loaded) || trafficOn));
  if (!tapMode || !down || down.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 10 && performance.now() - down.t < 600) {
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    if (mode === 'place') {
      const p = groundPoint(nx, ny);
      if (p) tryPlace(p.x, p.z);
    } else if (trafficOn && tapVehicle(e.clientX - r.left, e.clientY - r.top, r)) {
      // tapped a train or ship: follow it
    } else if (!trafficOn && traffic.loaded && tapShip(e.clientX - r.left, e.clientY - r.top, r)) {
      // controls closed, but the tap landed right on a ship: open them and follow it
    } else if (propertyOn && parcels.loaded) {
      // a tap on a roof means the lot under that roof
      raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = raycaster.intersectObjects(world.buildingMeshes.filter((m) => m.visible), false);
      const p = hits.length ? hits[0].point : groundPoint(nx, ny);
      if (p) showProperty(p.x, p.z, hits.length ? world.buildingAt(p.x, p.y, p.z) : null);
    }
  }
  down = null;
});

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
window.addEventListener('keydown', (e) => { if (KEYMAP[e.code]) { keys.add(KEYMAP[e.code]); e.preventDefault(); } });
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
  const idle = (mode === 'map' || mode === 'place') && !fly && !scrub && performance.now() > activeUntil;
  if (idle && (tick++ & 1)) return;
  clock.update();
  const dt = Math.min(0.05, clock.getDelta());
  frame++;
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
  } else if (mode !== 'loading') {
    if (fly) updateFly(dt);
    controls.update();
    if (!fly) followGround(dt);
    const dist = camera.position.distanceTo(controls.target);
    // nearer clipping plane when zoomed out: sharper depth, so hills hide what is behind them cleanly
    const near = Math.min(20, Math.max(0.5, dist * 0.005));
    if (Math.abs(near - camera.near) > camera.near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    scene.fog.near = dist * 2 + 1500;
    scene.fog.far = dist * 4 + 4000;
    chasePos.set(0, 0, 0);
    parcels.update(clock.getElapsed(), dist);
    if (!vehicleSparkle) vehicleSparkle = new VehicleSparkle(scene);
    vehicleSparkle.update(clock.getElapsed(), dist);
    if (frame % 15 === 0) world.updateVisibility(controls.target.x, controls.target.z, scene.fog.far);
    if (frame % 15 === 7) world.updateDetails(controls.target.x, controls.target.z, dist < 1100);
    if (labels) labels.update(camera, canvas.clientWidth, canvas.clientHeight);
  }
  traffic.update(); // always running (does nothing until loaded)
  if (traffic.loaded) {
    if (frame % (scrub ? 3 : 10) === 0) { updateTrafficClock(); updateHops(); }
  }
  if (trafficOn) {
    if (following && mode === 'map') followVehicle();
    if (frame % 10 === 0) updateCard();
  }
  renderer.render(scene, camera);
});
// Handy for debugging from the browser console.
window.__app = { world, ground, car, camera, controls, scene, renderer, parcels, traffic, THREE };
