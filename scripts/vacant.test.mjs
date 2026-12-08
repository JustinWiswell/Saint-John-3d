import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isVacant } from '../src/vacant.js';

test('vacant land in all the ways the property descriptions write it', () => {
  for (const d of ['VACANT LOT', 'Vacant land', 'vacant  LOT', 'VAC LAND', 'VAC LOT 24', 'VACANT PARCEL A', 'VACANT LOT 79-34',
    'RES VAC LOT', 'RESIDENTIAL VACANT LOT', 'UNDEV. LOT - PARCEL B-2', 'Res Undeveloped', 'LAND', 'Lot', 'LAND ONLY',
    'Vancant Land', '1ACANT LOT', 'V ACANT LOT', 'VACAN T FUTURE SUBD &DEV', 'VACANT L0T-HILL SIDE', 'VACANT-PUBLIC LAND',
    'REMNANT LOT', 'REMN LAND', 'PARCEL A-REMNANT', 'COMMERCIAL LOT-VACANT', 'LOT - Vacant Land', 'VAC-FORMER ABERDEEN CT']) {
    assert.equal(isVacant(d), true, d);
  }
});

test('not vacant: buildings, parks and things that only look vacant', () => {
  for (const d of ['RESIDENCE & LOT', 'LOT & BUILDING', 'LAND & BLDGS', 'THEATRE, VAC BLDG & LOT', 'VACANT LOT W/GARAGE',
    'VACANT LOT  & GARAGE', 'VACANT LAND-PLAYGROUND', 'Vacant Green Space', 'VACANT PARCEL B-Park', 'Vacant Park Area',
    'BALL PARK & VACANT LAND', 'VACANT LOT-WALKWAY', 'VACANT WATER LOT', 'PARKING LOT', 'LOT 79-25', 'SD 45079572 LOT 60',
    'LAND FOR PUBLIC PURPOSES', '', undefined]) {
    assert.equal(isVacant(d), false, String(d));
  }
});
