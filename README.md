# Saint John 3D

A 3D property finder for Saint John, New Brunswick that runs in a phone browser. It opens on a 3D map with every lot outlined: tap a building or lot to see its assessed value, yearly property tax and last sale. As a side feature, you can drop a car on any street and drive it in first person with on-screen buttons.

**Live site:** https://justinwiswell.github.io/saint-john-3d/ (after the first publish, see below)

## How it works

- **Map data:** [OpenStreetMap](https://www.openstreetmap.org/copyright) roads, building footprints, water, coastline and parks, downloaded at build time from the free Overpass API. No accounts, keys or tokens.
- **Buildings:** outlines and measured heights from [GeoNB's lidar buildings](https://www.gnb.ca/fr/campagne/geonb/catalogue-donnees/batiments.html) (2015–2018), height = roof elevation − ground elevation. Buildings GeoNB doesn't have (mostly newer ones) come from OpenStreetMap, using OSM height or `building:levels`, else a guess by building type. If GeoNB is unreachable at build time, all buildings come from OSM.
- **Ground:** flat for now. Hills from New Brunswick lidar are a planned next step.
- **3D engine:** [three.js](https://threejs.org), bundled with Vite.
- **Hosting:** GitHub Pages from the `gh-pages` branch, written by GitHub Actions. Free for a public repository.
- **Previews:** every pull request gets its own link, posted as a comment on the PR: `https://justinwiswell.github.io/Saint-John-3d/pr-preview/pr-<number>/`. It updates on each push and is removed when the PR closes.

## Controls

| Where | What |
| --- | --- |
| Map | Drag to pan, pinch to zoom, two fingers to rotate and tilt |
| Map | Tap a building or lot for its assessment and tax |
| Map | **🚗 Drive** (bottom right), then tap a street (or use the street under the circle) |
| Driving | ◀ ▶ steer, **GAS** go, hold **BRAKE** to stop then reverse |
| Driving | 👁 driver view or chase view, ✕ back to the map |
| Keyboard | Arrow keys or WASD |

## Changing the area

Edit `map.config.json` (south, west, north, east in degrees). A bigger area means more buildings and a slower load on phones. The next build downloads the new area automatically.

## Map data refresh

The raw OSM download is cached in GitHub Actions and refreshed on the 1st of each month, so the free Overpass servers are only hit about once a month. To force a refresh: **Actions → Build and publish → Run workflow → tick "Download fresh OpenStreetMap data"**.

## One-time setup (from a phone)

Use your phone's browser (the GitHub app has no Pages settings).

1. Open the repo on github.com → **Settings → Pages**.
2. Under **Build and deployment → Source**, pick **Deploy from a branch**, then branch **gh-pages**, folder **/ (root)**, and Save.
3. That's it: merges to `main` update the main site, and pull requests get preview links.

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

Building data from GeoNB. Contains information licensed under the [Open Government Licence – New Brunswick](https://www.gnb.ca/en/campaign/geonb/open-government-license.html).
