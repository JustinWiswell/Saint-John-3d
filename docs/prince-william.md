# Prince William Street photograph pilot

The west side of Prince William between the north end of the merchant block and Princess Street shares a lidar outline with Water Street. Five consecutive elevations have photo profiles. The ends of the block retain procedural defaults. Party walls interpolate between the assessment breaks on both streets. The renderer uses a common recessed wall plane inside the survey by up to 40 cm, so a short jog in a footprint cannot turn a single shop into several shops.

## Evidence

These are 2005 City of Saint John photographs from the Canadian Register of Historic Places. The images are reference material and are not bundled with the app. No recent street-level imagery was verified for this pass. The addresses are cross-references for the block, not claims about present tenants.

| Prince William | Register photo | Upper window groups from bottom to top |
| --- | --- | --- |
| 91 | [Smalley's Jewellery](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9303) | 3 / 3 / 3 with a wider lower centre opening |
| 93–95 | [Dearborn](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9305) | 5 / 5 / 5 |
| 97 | [Intercolonial Railway Ticket Office](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9548) | 3 / 3 / 5 |
| 99–103 | [Major](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=12093) | 3 / 3 / 5 |
| 105–107 | [Hall and Fairweather](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9299) | 3 / 3 / 3 with paired outer windows. The lowest row borrows the row above because of tree cover. |

## Adding a block

1. Match a front-facing photograph to a street-facing wall using the address and parcel edges. Use one JPEG per elevation named with the reference ID followed by `-0.jpg`. Keep originals outside the repository.
2. Copy the manifest pattern in `scripts/prince-william.json`. The normalized crop is left and right at the top of the image followed by left and right at the bottom. For each upper storey, from the bottom up, mark the vertical band across the glass, expected group count and arch type. Mark storefront divisions left to right with D for door and W for window. Trim, parapet, awnings and paint are visual annotations.
3. Run the batch extractor offline. Verify output before replacing the corresponding profile file.

```sh
node scripts/extract-facades.mjs scripts/prince-william.json /path/to/photos > /tmp/prince-william.json
diff -u src/prince-william.json /tmp/prince-william.json
```

The image pass finds low-chroma openings against red masonry, estimates widths and positions in 200 horizontal units and samples the median red brick colour. It rejects mismatched counts or clipped openings. A reviewed borrow uses zero-based row indices and is recorded in the generated data. This method requires manual review for occlusions, strongly oblique views, non-brick walls and colour casts. It does not identify tenants or infer absolute heights from photos.

4. Associate the generated profiles with the wall runs in the block. Render from both directions and compare grade, storeys and party walls. Run npm test with the full map and npm run build. The browser loads the compact profiles only. Geometry uses the existing shared material, texture array and building detail distance.

### Shop windows and upper floors

The optional `displays` list cycles through the W bays only, skipping doors. Choose `gallery`, `shelves` or `lights`. These are illustrative interiors. The upper sash, blind and curtain choices are deterministic variations by address, floor and opening. Reflected shapes are painted into the glass and the shared shader adds a view-dependent sky highlight.

Six cells share the existing plain paint layer. Reserve nonzero seeds of that layer for glazing. Unseeded trim and the lamp sentinel use its neutral corner swatch, replacing the slight noise on plain paint. No street photographs or additional material passes are needed at runtime.

### Ornament and lettering

The Dearborn plaque position, stone window heads at 91, panelled cornice at 97 and brick bands follow the reference photographs. The gold lettering uses historic identities and an abbreviated Railway label as interpretive signage. It does not reproduce a particular year of business signage. Salt staining and runoff are procedural, with the street number providing a stable seed.

The optional `sign` field must match a label in `src/heritage-trim.js`. The pilot packs glyphs, corbels and glass into the existing 112 × 112 paint layer. The lettering area is already nearly full. For larger batches, reuse address numerals or a shared glyph layout instead of adding a texture per property. Check the atlas bounds and the full merchant block triangle count after changes.

### Weathered brick

The wall mesh splits behind the sill bands. Each floor offsets a shared brick pattern horizontally, keeping the runoff vertical. Bright salt patches, mortar joints and dark streaks are procedural. The upper and lower bounds of each strip follow the existing elevation, with a final strip reaching the roof.

The material reserves seed 14 of the flat roof tile for aged masonry. Its unused green surface channel stores the weathering pattern. Ordinary roofs use the original colour texture and ignore that channel. Keep the flat roof free of glass coverage and use the unseeded tile for roof geometry.

## Prince William and Water Street extension

The expansion uses the same opening coordinates, weathering, glass and geometry batch as the five-building pilot. These profiles are hand readings of archive photographs and parcel boundaries. They are separate from the five auto-extracted profiles, so rerunning the pilot extractor leaves them intact.

### Reference register

The links below are to Canadian Register of Historic Places image sets. The image files are not shipped with the app.

| Side | Address or building | Details taken from the reference |
| --- | --- | --- |
| Prince William | [76–78](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=12201) | Tall light storefront and paired outer openings |
| Prince William | [80–82](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=6160) | Wide lower bays, larger central window and smaller attic openings |
| Prince William | [86–88](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=7245) | Two shops and grouped arched windows |
| Prince William | [92–96](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9304) | Central arch, five bays, seven attic openings |
| Prince William | [102–108](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=12203) | Five entrances and a bracketed upper band |
| Prince William | [115](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9300) | Stone palette and upper arch treatment, simplified roof |
| Prince William | [122–124](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=8387) | Paired entrances, light stone and three dormers |
| Prince William | [126–140](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=7377) | Postal Station A, sandstone piers, arched lower lights and continuous cornice |
| Prince William | [154–158](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=7563) | Five arched bays, alternating doors |
| Prince William | [160](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=7520) | Contrasting panels and decorative brick bands |
| Water | [Smalley's](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9303) | Solid brick service level with side door, three windows under a hood |
| Water | [Dearborn](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9305) | Five columns of openings over the centre door |
| Water | [Hall and Fairweather](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=9299) | Paired outside lights, short upper windows and green coping |
| Water | [E. Leonard](https://www.historicplaces.ca/en/rep-reg/image-image.aspx?id=11897) | Three segmental arches, southern entrance and high sills |

### Limits and checks

The designs at 85, 111, 120, 127, 162 and 177 Prince William are estimates. The gap between 96 and 102 uses an unnumbered infill design keyed internally as 98. The split within the combined 80–88 parcel and the depths of the roof sections are visual estimates. Shop displays, paint, doors and weathering are illustrative. The work does not establish current occupants or survey-grade dimensions.

### East-side roof elevations

Open `?view=prince-william` for an oblique view looking north. The default camera and driving controls stay unchanged.

Two joined outlines are matched by bounds and vertex count. Their 18 street sections use median surface elevations from Natural Resources Canada's 2 m HRDEM surface model, sampled 3–10 m behind the facade and capped at the original building top. Heights are in metres above the elevation datum. The rear wings keep the existing building renderer, with an estimated 29 m cap south of the post office. The original picking and driving outlines remain intact.

After a map refresh, check the edge indices and parcel widths in `src/prince-roofs.js`. With the published map in `public/data`, run `node scripts/prince-roofs.mjs > /tmp/prince-roofs.json` and compare it with `src/prince-roofs.json` before updating. Run `npm test` with the published map and terrain present to check roof coverage, elevations, footprint containment and the triangle budget.
