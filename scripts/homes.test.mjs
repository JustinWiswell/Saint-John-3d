import test from 'node:test';
import assert from 'node:assert/strict';
import { isSmallHome, unitCount } from '../src/homes.js';

// real descriptions from the Saint John tax roll
test('homes with fewer than five units', () => {
  for (const d of ['RESIDENCE & LOT', 'HOUSE, GARAGE & LOT', 'RESIDENCE GARAGE & LOT', 'MINI-HOME', 'GARDENHOUSE & LOT', 'TOWNHOUSE UNIT 10 BLK H', '2 STY CONDO TYPE & LOT', '1/2 DUPLEX & LOT',
    '4 UNIT APT & LOT', '2 STY APT DWG  4 UNITS', 'TWO ST,TWO FAM RES & LOT', 'ONE & HALF ST & LOT', 'RESICENCE & LOT', 'BUGALOW & LOT 06-04', '1 STY 1 FMY', '2 STY 4 FMLY', 'HOME,GARAGE,LOT']) assert.ok(isSmallHome(d), d);
});
test('care homes, schools, businesses, big or uncounted apartments, empty lots', () => {
  for (const d of ['NURSING HOME & LAND', 'NURSING HOME-70 BEDS', 'SPECIAL CARE HOME & LOT', 'SPECIAL CARE RESID & ADD', 'GROUP HOME & LOT', 'RESIDENCE(GROUPHOME)+LOT', 'FUNERAL HOME', 'HAZEN WHITE SCHOOL', 'CHURCH & LOT',
    'HOUSE,DAYCARE & LOT', 'WAREHOUSE & LOT', '2 STY OFFICE BLDG & LOT', 'STORE, APT & LOT', 'RES/ NON-RES & LOT', 'PUMP HOUSE & LOT', 'ROOMING HOUSE & LOT', 'BUILDING & LOT', '5 UNIT APT & LOT', '3 STY APT DWG  6 UNITS',
    'TWO STOREY 5 UNIT BLD\'G', '2 - 12 UNIT APTS & LOT', '24 TOWNHOUSES & LAND', '2 STY TOWNHOUSES & LOTS', 'MOBILE HOME PARK', 'APT BLDG & LOT', 'RES BUILDING LOT', 'VACANT LOT', '', null]) assert.ok(!isSmallHome(d), String(d));
  assert.ok(!isSmallHome('RESIDENCE & LOT', 6));
  assert.equal(unitCount('5 APT BLDGS  (47 UNITS)'), 47);
});
