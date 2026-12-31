// King Street at dusk: a test of street-level realism on a phone. Separate from the main map.
import * as THREE from 'three';
import { makeStreet } from './scene.js';
import { height, surface } from './layout.js';
import { Picture } from './picture.js';
import { Walk } from './walk.js';

const base = './'; // public/king is published next to this page
const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const canvas = $('view');
const step = (f, text) => { $('bar').style.width = `${Math.round(f * 100)}%`; if (text) $('word').textContent = text; return new Promise((r) => { setTimeout(r, 0); }); };

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false;
const camera = new THREE.PerspectiveCamera(55, 1, .12, 5200);
const picture = new Picture(renderer);
const walk = new Walk(camera, canvas, $('pad'));

async function start() {
  const began = performance.now();
  const [day, dark] = (query.get('light') || '0,0').split(',').map(Number); // ?light=1,0 noon, 0,1 night (for checks)
  const street = await makeStreet(renderer, { base, pixels: picture.pixels, step, nearTrees: query.get('trees') === 'mid' ? 0 : 26, dayShare: day, nightShare: dark }), { scene } = street;
  const still = query.has('still'); let last = performance.now(), clock = Number(query.get('t') || 0), frames = 0, since = last;
  const shot = query.get('at'); if (shot) { const [x, y, z, yaw, pitch, fov] = shot.split(',').map(Number); walk.set(x, y, z, yaw, pitch); if (fov) camera.fov = fov; }
  const size = () => { picture.resize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; if (!shot) camera.fov = innerWidth > innerHeight ? 50 : 68; camera.updateProjectionMatrix(); }; addEventListener('resize', size); size();
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000); last = now; if (!still) clock += dt;
    walk.update(dt, clock); street.update(clock, camera); picture.render(scene, camera, clock);
    frames++; if (now - since > 1000) { const fps = frames * 1000 / (now - since); $('fps').textContent = `${Math.round(fps)} fps · ${picture.label()}`; since = now; frames = 0; if (!query.has('res')) picture.tune(fps); }
    window.__frames = (window.__frames || 0) + 1; if (!window.__stop) requestAnimationFrame(frame);
  }
  await step(1, 'Here we go!');
  window.__king = { street, renderer, scene, camera, walk, picture, ms: Math.round(performance.now() - began), frame, height, surface };
  frame(performance.now()); $('loading').classList.add('gone');
}
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('loading').classList.remove('gone'); $('word').textContent = 'Your phone ran out of graphics memory. Close other tabs and reload to try again.'; });
start().catch((err) => { console.error(err); $('word').textContent = 'The street could not load. Check your connection and reload the page.'; });
