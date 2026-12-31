# Saint John landmark coverage

The published map used for this pass has 38 school profiles, 67 church, chapel or community hall profiles and three existing Germain Street churches. Counts refer to buildings or wings. They include former uses on assessment records. They are not counts of operating institutions.

## How to check a site

1. Look up the SNB assessment PID, OpenStreetMap element ID or name in src/site-profiles.js. The key is the minimum world X and Z in decimetres plus vertex count. Maximum X and Z guard against unrelated replacements. Explicit profiles win over assessment and OSM defaults.
2. Run npm test with the full published map in public/data/map.json. The integration test checks every registered footprint resolves once and all generated vertices stay inside it. A sample build runs the synthetic tests only. Review changes to the registry against the current parcels whenever an outline moves.
3. Inspect the entrance and roof from the adjacent roads. The renderer estimates entrances from road proximity, with specific overrides for Saint John High and the Cathedral. Colour, trim, wings, heights within connected outlines and most roof forms are interpretations. Existing distant box geometry remains simplified.

## Sources and exceptions

The initial inventory used GeoNB footprints, Service New Brunswick assessment descriptions and OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright). Compare parcel overlap and OSM building or amenity geometry, preferring the main surveyed footprint. OpenStreetMap points can mark tenants. Eastern College is in a shared retail complex and the McGill Road assessment 04904549 had no matched structure. Neither was assigned a standalone building. The former church used by the Muslim Association has a neutral hall profile.

Five OSM shells overlap surveyed buildings. Their render overrides depend on the surveyed counterparts being present. St Peter's and Divine Mercy divide the surveyed polygon at the connecting wing. New builds carry through OSM building uses and assign the largest qualifying building on each school or church assessment a fallback. Recheck campus boundaries and multi-use lots manually. Point-only listings require an explicit match.

## Uptown

Seven outlines cover Irving Oil HQ with a lower Imperial Theatre mass, the Water Street merchant row, the bank and its neighbours, and four more street blocks. The New Brunswick Register of Historic Places entry for the Bank of Nova Scotia (119–125 Prince William, 58–60 Water) informed the six-column portico and lower brick side. The neighbouring E. Leonard frontage at 62 Water steps down to two storeys. Merchant divisions and colours are approximate. The Imperial Theatre and the rest of Water Street still need individual reference passes.

The Cathedral of the Immaculate Conception uses a 230-foot (70.1 metre) spire above entrance grade. The mapped roof height remains separate. The landmark mesh uses the existing building batch, texture array and detail streaming. Preview views use daylight with directional light adjusted for each facade. No device performance benchmark was taken.
