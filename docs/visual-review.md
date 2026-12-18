# Reviewing the Saint John renderer

Use the same device, orientation and pixel ratio for both runs. Leave Detailed buildings and Fundy light on. Open a camera bookmark, let the initial loading finish and use **Layers → Clear daylight** to change only the lighting and surface treatment. Off shows the first Fundy look. The comparison switch appears only with `compare=1` and resets on reload.

| Bookmark | Look for |
| --- | --- |
| `?view=king&compare=1` | Street-facing glass, trim and shadow detail along King Street |
| `?view=square&compare=1` | Roof contrast and repeating patterns above Uptown |
| `?view=harbour&compare=1` | Skyline separation, water glare and distant haze |

For measurements add `&perf=1`. Record 60 seconds per look after warmup. Repeat the same pan and zoom, then let the camera rest. Compare active and idle FPS separately, p95 frame time, calls, triangles and geometry memory. Check a selected property and the plain block fallback. For startup and total memory compare separate builds too. Both sides of this switch share the same texture allocation. Simulation and live data can change between frames.

## Order of work

1. Establish the cameras and daylight response. Keep measured geometry, colour inputs and overlays intact.
2. Prove each material on these views before expanding the library. The first companion texture array stores glass coverage and a surface value (glass recess visibility or masonry brightness). It uses RG8 with mipmaps, about 0.54 MiB for all thirteen layers. Use the shared kit for close details too.
3. Define wall runs, storeys, openings and roof edges once from the existing building data. Use the same dimensions and seeds at every distance. Keep measured footprints, LiDAR roof types and heights authoritative.
4. Add geometry only where it affects the silhouette or produces visible depth. Test the transition from the street to the overview before adding rooftop equipment and landmark exceptions.
5. Reconcile the fixed sun used by terrain and projected shadows before changing the time of day. Keep simulated occupancy and weather distinct from observations.
