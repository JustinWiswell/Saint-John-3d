# Saint John 3D

A 3D model of Saint John, New Brunswick that runs in a phone browser. Look around the city, then drop a car on any street and drive it in first person with on-screen buttons.

**Live site:** https://justinwiswell.github.io/saint-john-3d/ (after the first publish, see below)

## How it works

- **Map data:** [OpenStreetMap](https://www.openstreetmap.org/copyright) roads, building footprints, water, coastline and parks, downloaded at build time from the free Overpass API. No accounts, keys or tokens.
- **Buildings:** footprints pushed up to their OSM height or `building:levels`. Where OSM has neither, the height is a guess by building type (house ≈ 7 m, apartments ≈ 13 m, and so on).
- **Ground:** flat for now. Hills from New Brunswick lidar are a planned next step.
- **3D engine:** [three.js](https://threejs.org), bundled with Vite.
- **Hosting:** GitHub Pages, published by GitHub Actions on every change to `main`. Free for a public repository.

## Controls

| Where | What |
| --- | --- |
| Map | Drag to pan, pinch to zoom, two fingers to rotate and tilt |
| Map | **Drive**, then tap a street (or use the street under the circle) |
| Driving | ◀ ▶ steer, **GAS** go, hold **BRAKE** to stop then reverse |
| Driving | 👁 driver view or chase view, ✕ back to the map |
| Keyboard | Arrow keys or WASD |

## Changing the area

Edit `map.config.json` (south, west, north, east in degrees). A bigger area means more buildings and a slower load on phones. The next build downloads the new area automatically.

## Map data refresh

The raw OSM download is cached in GitHub Actions and refreshed on the 1st of each month, so the free Overpass servers are only hit about once a month. To force a refresh: **Actions → Build and publish → Run workflow → tick "Download fresh OpenStreetMap data"**.

## One-time setup (from a phone)

1. Open the repo on github.com → **Settings → Pages**.
2. Under **Build and deployment → Source**, pick **GitHub Actions**.
3. Merge a change to `main` (or run the workflow from the **Actions** tab). The site URL appears in the workflow run.

## Developing on a computer (optional)

```sh
npm install
npm run data:sample   # made-up streets, no network needed
# or: npm run data    # real Saint John from OpenStreetMap
npm run dev
npm test
```

## Credits

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).
