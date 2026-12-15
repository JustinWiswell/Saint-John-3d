# Mobile rendering performance — benchmark findings

Recorded 14 December 2026 Atlantic time (15 December UTC). Evidence: user-supplied Diagnostics V3/V4 JSON from the same iPhone, 402 × 666 viewport, 2× rendering ratio, 10-second warm-up and deterministic 60-second route. Source PRs: #102 diagnostics, #103 idle scheduling, #104 shadow batching, #105 static batching, #106 shadow benchmark, #107 static benchmark. All are separate, unmerged work at the time of this report.

## Measured shadow A/B (PR #106)

Original captured 01:29:17Z; optimized 01:32:21Z, 15 December.

| Metric | Original | Optimized |
|---|---:|---:|
| Mean shadow draw calls | 121.348 | 22.095 |
| Peak shadow calls | 172 | 30 |
| Mean total calls | 443.579 | 346.740 |
| Peak total calls | 640 | 500 |
| Mean rendered triangles | 800,738 | 751,779 |
| Raw callback Hz | 29.995 | 30.003 |
| Rendered FPS | 30.002 | 30.010 |
| p50 / p95 / max rendered interval (ms) | 33 / 38 / 59 | 33 / 39 / 49 |
| End shadow blocks / meshes | 53 / 165 | 53 / 53 |
| Start shadow geometry bytes | 4,122,072 | 4,122,072 |
| End shadow geometry bytes | 5,797,194 | 5,764,296 |

Mean shadow calls fell 81.8%, total calls 21.8%, resident shadow meshes 67.9%. No material increase in estimated geometry memory. Worst interval improved in this pair; p95 worsened by 1 ms. Visual equivalence and long-session stability remain unverified.

## Measured static A/B (PR #107)

1 km captured 03:33:02Z; 500 m captured 03:36:04Z, 15 December. Both used original shadows.

| Metric | 500 m | 1 km |
|---|---:|---:|
| Mean total calls | 439.640 | 358.806 |
| Peak total calls | 636 | 481 |
| Mean road calls | 132.488 | 68.326 |
| Mean water calls | 5.393 | 6.756 |
| Mean parks/land calls | 45.035 | 29.205 |
| Mean terrain calls | 37.303 | 37.307 |
| Mean shadow calls | 121.347 | 121.358 |
| Mean rendered triangles | 797,789 | 837,293 |
| Peak rendered triangles | 1,019,422 | 1,042,277 |
| Raw callback Hz | 29.998 | 29.980 |
| Rendered FPS | 30.003 | 29.986 |
| p50 / p95 / max rendered interval (ms) | 33 / 39 / 55 | 34 / 38 / 90 |
| End resident surface meshes | 3,394 | 1,638 |
| End scene geometries | 6,714 | 4,957 |
| Resident surface triangles | 986,861 | 986,861 |
| Resident surface geometry bytes | 27,789,633 | 27,789,633 |
| End total geometry bytes | 116,344,435 | 116,325,085 |
| Cached first frame (ms) | 3,429 | 2,796 |
| Property ready (ms) | 4,356 | 3,531 |

Total calls fell 18.4%, roads 48.4%, parks/land 35.2%, resident surface meshes 51.7%. Water calls rose 25.3%; rendered triangles rose 5.0%, consistent with coarser culling. Underlying surface triangle count and estimated bytes are identical, not proof of pixel-identical appearance. The 90 ms maximum interval warrants repetition. The populated fine-chunk metric changes with batching; it is not a municipal coverage measurement. Cached startup improved in this pair but causality is unproven.

## Resolution and idle cadence

Earlier PR #102 manual 60-second 2× and 1.5× tests had active FPS approximately 29.98 and 30.00 respectively, idle about 15 FPS, but different routes and workload (mean calls 426 vs 677). No demonstrated FPS benefit from lowering resolution; retain 2× default, defer 1× testing. Raw callback measurements in deterministic benchmarks consistently near 30 Hz; original idle limiter skips alternate callbacks, yielding about 15 FPS. PR #103 time-based idle scheduling is implemented but requires dedicated stationary A/B measurement. The reason for 30 Hz callbacks is not established; battery/thermal benefits are not measured.

## Decisions and next gates

- Keep 2× resolution, full municipal coverage, existing visual detail and same-origin compatibility.
- Shadow and static batching have demonstrated draw-call reductions; do not equate these to measured GPU time, battery savings or FPS gains.
- Combined projection: 439.640 - (439.640 - 358.806) - (443.579 - 346.740) = 261.967 calls/frame, roughly 40.4% below the PR #107 baseline, assuming additive independent savings. Not a measured combined result.
- Visual QA: shadow appearance, intersections, road/park boundaries, bridge approaches, tides, driving and zoomed-out views. Repeat A/B in reverse order, inspect stalls, long-session memory and workplace-phone compatibility.
- Next candidate: separate integration preview combining #103/#104/#105/#107, with combined deterministic route and stationary idle benchmark. Then consider terrain LOD batching, streaming and memory budget manager.
- No merge authorized. Benchmark findings are documentation, not production approval.

## Measurement limitations

Single device and one completed run per mode in these paired reports. Live traffic, tide, streaming, cache and temperature not frozen. Frame intervals are rendered cadence rather than GPU execution duration. Estimated scene geometry memory is not actual VRAM. Surface counters omit separate port/landmark structures. Original and optimized static representations are loaded on separate navigations; no deliberate duplicate residency. The two independent A/B pairs use slightly different builds; use within-pair baselines for measured percentages.
