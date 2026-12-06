import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { World } from './world.js';
import { Car } from './car.js';
import { ParcelLayer } from './parcels.js';
import { TrafficLayer } from './traffic.js';

const $ = (id) => document.getElementById(id);
const SKY = 0xa9c8e8;

// ---------- renderer, scene, camera ----------
const canvas = $('view');
const dpr = window.devicePixelRatio || 1;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 2, powerPreference: 'high-performance' });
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
const car = new Car(world);
scene.add(car.object);
const parcels = new ParcelLayer(scene);
let propertyOn = false;
const traffic = new TrafficLayer(scene);
let trafficOn = false;
let following = false; // camera follows the train
const lastFollow = new THREE.Vector3();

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
function setMode(m) {
  mode = m;
  show('map-ui', m === 'map');
  show('place-ui', m === 'place');
  show('drive-ui', m === 'drive');
  show('prop-hint', m === 'map' && propertyOn);
  show('traffic-bar', m === 'map' && trafficOn);
  if (m !== 'map' && following) setFollowing(false);
  if (m !== 'map') closeCard();
  controls.enabled = m !== 'drive';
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
  await world.build(data, (f, label) => {
    $('loading-bar').style.width = `${30 + f * 70}%`;
    $('loading-label').textContent = label;
  });
  if (data.generated) $('data-date').textContent = `Data from ${data.generated.slice(0, 10)}.`;
  if (data.name) document.title = `${data.name} Property Finder`;

  const [sx, sy] = data.start || [0, 0];
  const start = new THREE.Vector3(sx / 10, 0, -sy / 10);
  controls.target.copy(start);
  camera.position.set(start.x + 350, 520, start.z + 650);
  controls.update();
  show('loading', false);
  setMode('map');
  // The property finder is the main view: switch it on straight away.
  startProperty();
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

// ---------- simulated traffic (off by default; the property finder stays the main view) ----------
async function setTraffic(on) {
  if (on && !traffic.loaded) {
    $('btn-traffic').textContent = '🚆 Loading…';
    try {
      await traffic.load(`${import.meta.env.BASE_URL}data/traffic.json`);
    } catch (err) {
      console.warn('No traffic data', err);
      $('btn-traffic').textContent = '🚆 Traffic';
      toast('Traffic data is not available in this version of the map.');
      return;
    }
    $('btn-traffic').textContent = '🚆 Traffic';
    const what = [traffic.plan && 'a simulated freight train on the real tracks', traffic.ferry && 'the Digby ferry on its timetable'].filter(Boolean);
    toast(what.length ? `Showing ${what.join(' and ')}.` : 'No railway or ferry found in the map area.', 4000);
  }
  trafficOn = on;
  traffic.setVisible(on);
  if (!on) setFollowing(false);
  $('btn-traffic').classList.toggle('on', on);
  show('traffic-bar', mode === 'map' && on);
}
$('btn-traffic').addEventListener('click', () => setTraffic(!trafficOn));
document.querySelectorAll('#traffic-bar [data-speed]').forEach((b) => {
  b.addEventListener('click', () => {
    const x = Number(b.dataset.speed);
    if (x === 1 && traffic.speed === 1) traffic.resetToNow(); // tap 1x again: back to the real time
    traffic.setSpeed(x);
    document.querySelectorAll('#traffic-bar [data-speed]').forEach((o) => o.classList.toggle('on', o === b));
  });
});
// 🔍 follows the train: the camera glides along with it at the train's own pace.
// Pinch to zoom and twist to rotate while following; drag the map to stop.
function setFollowing(on) {
  following = on;
  $('btn-find-train').classList.toggle('on', on);
  // While following, the map can't be panned (so a pinch that starts with one finger, or a
  // zoom towards a finger, can't pull the view off the train). Zoom and rotate still work.
  controls.zoomToCursor = !on;
  controls.enablePan = !on;
  traffic.setHighlight(on);
}
// A clear one-finger (or mouse) drag means "I want the map back": stop following.
const dragPointers = new Map();
canvas.addEventListener('pointerdown', (e) => dragPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, multi: dragPointers.size > 0 }));
canvas.addEventListener('pointermove', (e) => {
  const d = dragPointers.get(e.pointerId);
  if (!d || !following) return;
  if (dragPointers.size > 1) { for (const v of dragPointers.values()) v.multi = true; return; }
  if (!d.multi && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 30) setFollowing(false);
});
const dropPointer = (e) => dragPointers.delete(e.pointerId);
canvas.addEventListener('pointerup', dropPointer);
canvas.addEventListener('pointercancel', dropPointer);
$('btn-find-train').addEventListener('click', () => {
  if (following) { setFollowing(false); return; }
  const p = traffic.trainPosition();
  if (!p) { toast('No train on this map.'); return; }
  const off = camera.position.clone().sub(controls.target).setLength(Math.min(700, camera.position.distanceTo(controls.target)));
  const c = clampToMap(p);
  controls.target.set(c.x, 0, c.z);
  camera.position.copy(controls.target).add(off);
  controls.update();
  lastFollow.copy(controls.target);
  setFollowing(true);
  toast(p.offMap ? 'Following the train. It is off the map right now and will be back here soon (try 60×).'
    : 'Following the train. Pinch to zoom, twist to turn. Drag with one finger to stop.', 3500);
});
function clampToMap(p) {
  const r = traffic.rect;
  if (!r) return p;
  return { x: Math.min(Math.max(p.x, r.minX), r.maxX), z: Math.min(Math.max(p.z, r.minZ), r.maxZ) };
}
const followDelta = new THREE.Vector3();
function followTrain() {
  const p = traffic.trainPosition();
  if (!p) { setFollowing(false); return; }
  const c = clampToMap(p); // when the train runs off the map, wait at the edge where it left
  followDelta.set(c.x - controls.target.x, 0, c.z - controls.target.z);
  controls.target.add(followDelta);
  camera.position.add(followDelta);
  lastFollow.copy(controls.target);
}
let lastClock = '';
function updateTrafficClock() {
  const d = new Date(traffic.now());
  const txt = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  if (txt !== lastClock) { $('traffic-time').textContent = txt; lastClock = txt; }
}

$('btn-info').addEventListener('click', () => show('info', true));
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
  show('prop-hint', mode === 'map');
  try {
    await parcels.load(`${import.meta.env.BASE_URL}data/parcels.json`);
  } catch (err) {
    console.warn('No property data', err);
    show('prop-hint', false);
    return;
  }
  propertyOn = true;
  parcels.setVisible(true);
  hint.textContent = 'Tap a building or lot for its tax info';
  show('prop-hint', mode === 'map');
}
$('prop-close').addEventListener('click', closeCard);
function closeCard() {
  show('prop-card', false);
  parcels.clearHighlight();
}

function showProperty(x, z) {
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
}

const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundPoint(ndcX, ndcY) {
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
  const p = new THREE.Vector3();
  return raycaster.ray.intersectPlane(groundPlane, p) ? p : null;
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
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
});
canvas.addEventListener('pointerup', (e) => {
  const tapMode = mode === 'place' || (mode === 'map' && propertyOn && parcels.loaded);
  if (!tapMode || !down || down.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 10 && performance.now() - down.t < 600) {
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    if (mode === 'place') {
      const p = groundPoint(nx, ny);
      if (p) tryPlace(p.x, p.z);
    } else {
      // a tap on a roof means the lot under that roof
      raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = raycaster.intersectObjects(world.buildingMeshes.filter((m) => m.visible), false);
      const p = hits.length ? hits[0].point : groundPoint(nx, ny);
      if (p) showProperty(p.x, p.z);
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
  controls.target.set(car.x, 0, car.z);
  camera.position.set(car.x - car.fx * 220, 260, car.z - car.fz * 220);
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
      1.3 + (Math.random() - 0.5) * shake,
      car.z - seatX * sin + seatZ * cos,
    );
    camera.rotation.set(-0.035, car.heading - car.steer * 0.04, 0, 'YXZ');
    setCarParts(false);
  } else {
    setCarParts(true);
    tmp.set(car.x - car.fx * 9, 3.8, car.z - car.fz * 9);
    if (chasePos.lengthSq() === 0) chasePos.copy(tmp);
    chasePos.lerp(tmp, 1 - Math.exp(-dt * 5));
    // keep the camera out of buildings by pulling it in when blocked
    camera.position.copy(chasePos);
    camera.lookAt(car.x + car.fx * 6, 1.2, car.z + car.fz * 6);
  }
  camera.updateProjectionMatrix();
}

// ---------- main loop ----------
const clock = new THREE.Timer();
let frame = 0;
let lastStreet = '';
renderer.setAnimationLoop(() => {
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
  } else if (mode !== 'loading') {
    controls.update();
    const dist = camera.position.distanceTo(controls.target);
    scene.fog.near = dist * 2 + 1500;
    scene.fog.far = dist * 4 + 4000;
    chasePos.set(0, 0, 0);
    parcels.update(clock.getElapsed(), dist);
    if (frame % 15 === 0) world.updateVisibility(controls.target.x, controls.target.z, scene.fog.far);
  }
  if (trafficOn) {
    traffic.update();
    if (following && mode === 'map') followTrain();
    if (frame % 10 === 0) updateTrafficClock();
  }
  renderer.render(scene, camera);
});
// Handy for debugging from the browser console.
window.__app = { world, car, camera, controls, scene, renderer, parcels, traffic, THREE };
