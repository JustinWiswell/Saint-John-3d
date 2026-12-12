// Neighbourhood names for the floating map labels, and the old-city areas whose buildings get
// the flat-roofed rowhouse look. Positions were read off the map's own street data (the middle of
// each area's main streets), so they are good to a block or two: fine for a label.
//
// rank: 1 shows first when labels would overlap; 2 and 3 give way to it.
// core: buildings within r km get the historic rowhouse style ('brick' = Uptown's brick and
// stone, rebuilt after the 1877 fire; 'wood' = the clapboard flat-roofed rowhouses of the
// South End, North End, Waterloo Village and Lower West Side).
export const NEIGHBOURHOODS = [
  { name: 'Uptown', lat: 45.2727, lon: -66.0612, rank: 1, core: 'brick', r: 0.55 },
  { name: 'South End', lat: 45.2656, lon: -66.0566, rank: 1, core: 'wood', r: 0.6 },
  { name: 'Waterloo Village', lat: 45.2786, lon: -66.0556, rank: 3, core: 'wood', r: 0.4 },
  { name: 'North End', lat: 45.2805, lon: -66.0725, rank: 1, core: 'wood', r: 0.75 },
  { name: 'Lower West Side', lat: 45.2585, lon: -66.0742, rank: 2, core: 'wood', r: 0.6 },
  { name: 'West Side', lat: 45.2530, lon: -66.0905, rank: 1 },
  { name: 'Millidgeville', lat: 45.3005, lon: -66.0800, rank: 1 },
  { name: 'East Side', lat: 45.2985, lon: -66.0160, rank: 1 },
  { name: 'Champlain Heights', lat: 45.2905, lon: -66.0020, rank: 3 },
  { name: 'Milford', lat: 45.2700, lon: -66.1010, rank: 2 },
  { name: 'Manawagonish', lat: 45.2420, lon: -66.1180, rank: 2 },
  { name: 'Red Head', lat: 45.2520, lon: -66.0090, rank: 2 },
  { name: 'Rockwood Park', lat: 45.2960, lon: -66.0560, rank: 2, park: true },
  { name: 'Partridge Island', lat: 45.2393, lon: -66.0563, rank: 3, park: true },
  // Dec 12: the map grew to the whole city (places from OpenStreetMap inside the city limits)
  { name: 'Lorneville', lat: 45.1829, lon: -66.1556, rank: 1 },
  { name: 'Spruce Lake Industrial Park', lat: 45.2150, lon: -66.1700, rank: 2 },
  { name: 'Ketepec', lat: 45.2790, lon: -66.1560, rank: 2 },
  { name: 'South Bay', lat: 45.2551, lon: -66.1448, rank: 3 },
  { name: 'Morna Heights', lat: 45.2880, lon: -66.1643, rank: 3 },
  { name: 'Seaview', lat: 45.1608, lon: -66.1917, rank: 3 },
  { name: 'Black Beach', lat: 45.1527, lon: -66.2253, rank: 3 },
  { name: 'Drury Cove', lat: 45.3336, lon: -66.0341, rank: 3 },
  { name: 'Glen Falls', lat: 45.3245, lon: -66.0127, rank: 3 },
  { name: 'Lakewood', lat: 45.3120, lon: -65.9690, rank: 2 },
  { name: 'Latimer Lake', lat: 45.3057, lon: -65.9269, rank: 3 },
  { name: 'Golden Grove', lat: 45.3528, lon: -65.9646, rank: 3 },
  { name: 'Ben Lomond', lat: 45.3354, lon: -65.8816, rank: 3 },
];
