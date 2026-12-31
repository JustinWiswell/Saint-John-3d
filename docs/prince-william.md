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
