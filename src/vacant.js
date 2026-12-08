// Which lots are vacant land, from the Service New Brunswick property description ("descript").
// The descriptions are free text typed over decades, so vacant land shows up many ways:
// "VACANT LOT", "Vacant land", "vacant  LOT", "VAC LAND", "VAC LOT 24", "VACANT PARCEL A",
// "VACANT LOT 79-34", "RES VAC LOT", "UNDEV. LOT", "Res Undeveloped", a bare "LAND" or "LOT",
// and typos like "Vancant Land", "1ACANT LOT", "V ACANT LOT", "VACAN T FUTURE SUBD", "VACANT L0T".
// A description that also names a building ("THEATRE, VAC BLDG & LOT", "VACANT LOT W/GARAGE")
// is not vacant, and nor is land described as a park, playground, green space or walkway, or a
// water lot (under the harbour). Bare subdivision numbers ("LOT 79-25", "SD 45079572 LOT 60")
// are left out: some of them have since had houses built (assessed at $300k+), so the text alone
// can't tell.

/** Fix the typos seen in the data and tidy spacing, so the patterns below stay simple. */
export function normalizeDescript(d) {
  return String(d || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b1ACANT\b/g, 'VACANT')
    .replace(/\bV ACANT\b/g, 'VACANT')
    .replace(/\bVACAN T\b/g, 'VACANT')
    .replace(/\bVANCANT\b/g, 'VACANT')
    .replace(/\bL0T\b/g, 'LOT')
    .replace(/\bREMN\./g, 'REMN');
}

const SAYS_VACANT = [
  /\bVAC(ANT)?\b/, // VACANT, VAC, VACANT-PUBLIC LAND, VAC-FORMER ABERDEEN CT
  /\bUNDEV(ELOPED)?\b/, // UNDEV. LOT, Res Undeveloped
  /^(LAND|LANDS|LOT|LOTS)( ONLY)?$/, // a bare "LAND" or "LOT", "LAND ONLY"
  /\bREMN(ANT)?\b/, // REMNANT LOT, REMN LAND, PARCEL A-REMNANT: leftover slivers with nothing on them
  /^EXCESS LAND\b/,
  /^PARCEL FOR FUTURE DEV/,
];

// Named a building or structure: not vacant even if it also says "vacant".
const HAS_BUILDING = /\b(BLDGS?|BDLGS?|BUILDINGS?|GARAGES?|HOUSES?|DWELLINGS?|DWG|RESIDENCES?|SHED|BARN|THEATRE)\b/;
// Land that's in use as public open space (or under water), even when the record says vacant.
const IN_USE = /PLAYGROUND|BALL ?PARK|\bPARK AREA\b|-PARK\b|GREEN (AREA|SPACE)|WALKWAY|^VACANT WATER ?LOT\b/;

export function isVacant(descript) {
  const d = normalizeDescript(descript);
  if (!d) return false;
  if (!SAYS_VACANT.some((re) => re.test(d))) return false;
  if (HAS_BUILDING.test(d)) return false;
  if (IN_USE.test(d)) return false;
  return true;
}
