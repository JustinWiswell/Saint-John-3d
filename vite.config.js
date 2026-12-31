import { defineConfig } from 'vite';

// Relative base so the site works at https://<user>.github.io/<repo>/
export default defineConfig({
  base: './',
  // two pages: the map, and the King Street dusk test at king/
  build: { chunkSizeWarningLimit: 1000, rolldownOptions: { input: ['index.html', 'king/index.html'] } },
  // the map worker (src/map-worker.js) is a module worker (it imports three.js and world.js)
  worker: { format: 'es' },
});
