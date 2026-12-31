// Is a lot a home with fewer than five units, going by its tax-roll description? The City's curbside
// pickup leaves out businesses and buildings with five or more units. Descriptions are typed by hand
// ("RESICENCE & LOT", "2 STY APT DWG  4 UNITS"), so this looks for words, and says no when it can't tell:
// an apartment building without a unit count, or "BUILDING & LOT", is not shown as a home.
import { isVacant } from './vacant.js';

const WORD_NUMBERS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, TEN: 10, TWELVE: 12 };

// Care homes, schools, businesses and the like, even when a home is listed beside them.
const NOT_HOME = new RegExp([
  'NURSING', '\\bCARE\\b', 'GROUP ?HOME', 'HOME PARK', 'FUNERAL', 'REST HOME', 'SENIOR', 'MANOR', 'ROOMING', 'LODG', '\\bROOMS\\b', 'HOSPITAL', 'REHAB', 'SHELTER', 'BUNK',
  'SCHOOL', 'UNIVERSITY', 'COLLEGE', 'ACADEMIC', 'EDUCATION', 'DAY ?CARE', 'CHURCH', 'GOSPEL', 'RECTORY', 'CONVENT', 'CHAPEL', '\\bHALL\\b', 'CLUB', 'LIBRARY', 'MUSEUM', 'COMMUNITY',
  'HOTEL', 'MOTEL', '\\bINN\\b', 'RESTAURANT', 'RESTRNT', 'OFFICE', '\\bOFF\\b', '\\bSTORES?\\b', 'RETAIL', '\\bMALL\\b', 'SALON', 'BARBER', 'CLINIC', '\\bVET\\b', 'BANK', 'BUSI', 'BUIS',
  '\\bCOMM\\b', 'COMMERC', 'NON ?-? ?RES', 'MIXED', 'SALES', 'SERVICE', 'REPAIR', 'WAREHOUSE', 'WHSE', "W'HOUSE", 'INDUST', 'STORAGE', 'GREENHOUSE', 'GUARD', 'PARKING', 'PARKNG', 'PUBLIC', 'CONVERTED', 'BURNED',
  '^(POOL|BOAT|WELL) ?HOUSE', '(PUMP|FIELD|LIGHT|CUSTOMS|LOYALIST|HESTIA|HALFWAY|TRANSITION|COURT) ?HOUSE', 'YOUTH', 'LOUNGE', 'GALLERY', '\\bB & B\\b', '/COM\\b', 'ISLAND RES', 'ADJACENT',
  '\\bRES(ID|IDENTIAL)? GAR', '\\bRES\\w* (BU?I?LDI?N?G? +|BLDNG )?LOTS?\\b(?! ?&)',
].join('|'));
// "HOUSE, SHOP & LOT" is a home with a workshop; "BRICK SHOP" is not.
const SHOP = /\bSHOP\b/;

const HOME = new RegExp([
  '\\bRES\\b', '\\bRES[A-Z]*D[A-Z]*N[A-Z]*', '\\bRESI?D\\b', '\\bRESID', '\\bRESI[A-Z]*ENCE', '\\bHOUSES?\\b', '\\bHOSUE\\b', '\\bDWG?EL', '\\bDWL?GS?\\b', '\\bBUN?GA?LOW', '\\bBUNG\\b', 'GARDEN ?(HOME|HOUSE)', 'TOWND? ?(HOME|HOUSE)',
  '\\bMINI ?-? *HOME', 'MOBILE ?-? *HOME', '(CEDAR|MODULAR|LOG|SHOW|TINY) HOME', '^HOME AND LOT', '\\bMOBILE$', 'STY HOME', '\\bHOME ?,? ?(GARAGE|GAR|& LOT)', '\\bSPLIT', 'COTTAGE', 'DUPLEX', 'TRIPLEX', 'FOUR-?PLEX', '\\bSEMI', 'FAMILY', '\\bFAM(DWG)?\\b', '\\bFM?L?Y\\b',
  'CHALET', 'HALF ST\\b', '\\d ST\\b', 'CONDO',
].join('|'));
const FLATS = /\bAPA[RP]?T|\bAPT|SUITES/; // apartments: only with a unit count under five
const UNITS = /(\d+) *-? *(?:UNITS?|APTS?|APARTMENTS?|APARTS?|SUITES?|FAMILY|FAM|FMLY|FMY|FAMDWG|TOWNHOUSES|HOUSES|RESIDENCES|RES UNITS|APART UNITS|DWELLINGS|DWGS)\b(?!\.? *(?:BLD|BUILD|BDL))/g;
const BUILDINGS = /(\d+) *-? *(?:\d+ *UNIT *)?(?:APT\.? *|APARTMENT *|APART *)?(?:BLD'?GS|BLDGS|BUILDINGS)/;

/** Homes on the lot when the description gives a number, else 0. "2 STY APT DWG 6 UNITS" is 6. */
export function unitCount(descript) {
  const d = plain(descript);
  let most = 0;
  for (const m of d.matchAll(UNITS)) most = Math.max(most, Number(m[1]));
  // "6 UNIT APT BLDG" is six homes; "2 APT BLDGS" is two buildings
  const one = /(\d+) *-? *UNIT/.exec(d);
  return Math.max(most, one ? Number(one[1]) : 0);
}

function plain(descript) {
  return String(descript || '').toUpperCase().replace(/\b(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|TWELVE)\b/g, (w) => WORD_NUMBERS[w]).replace(/\s+/g, ' ').trim();
}

/** A home with fewer than five units? condos = condo units on the lot. */
export function isSmallHome(descript, condos = 0) {
  const d = plain(descript);
  if (!d || condos >= 5 || isVacant(d) || NOT_HOME.test(d)) return false;
  const n = unitCount(d);
  if (n >= 5) return false;
  if (BUILDINGS.test(d) && !n) return false;
  if (/TOWN ?HOUSES\b/.test(d) && !n) return false; // a whole row, uncounted
  const home = HOME.test(d);
  if (SHOP.test(d) && !home) return false;
  if (n) return true;
  if (FLATS.test(d)) return /\b(RESID\w*|HOUSE|DWELLING|DWG|SPLIT ENTRY) ?[,/&]? ?((LOT|GARAGE) ?[&/] ?)?(APT|APART|APARTMENT)\b/.test(d);
  return home;
}

// "BUILDING & LOT" says nothing about use. Joined words only: "BLDG LOT" may be an empty building lot.
const BUILDING_AND_LOT = /^(?:(?:BUILDINGS?|BLDGS?) ?(?:&|AND|\+) ?(?:LOTS?|LAND)|(?:LOTS?|LAND) ?(?:&|AND|\+) ?(?:BUILDINGS?|BLDGS?))$/;
const HOME_SHARE = 0.2935; // province's share of the bill: ~0.0125 owner-occupied, ~0.291 other homes; more = vacant or business
const HOME_VALUE = 500000;

/**
 * A "BUILDING & LOT" that looks like a home (Justin, Dec 31): taxed only at home rates and assessed under $500,000.
 * provShare = the province's share of its tax bill; unknown means no.
 */
export function isLikelyHome(descript, provShare, value, condos = 0) {
  return BUILDING_AND_LOT.test(plain(descript)) && condos < 5 && provShare != null && provShare < HOME_SHARE && value < HOME_VALUE;
}
