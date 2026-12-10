import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropOnVacantLots } from './vacant-buildings.mjs';

// Rectangles in metres -> decimetre flat rings, as in map.json / parcels.json
const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => Math.round(v * 10));

test('a building on a vacant lot goes; one on a built lot stays', () => {
  const parcels = [
    { p: rect(0, 0, 30, 30), d: 'VACANT LOT' },
    { p: rect(30, 0, 60, 30), d: 'RESIDENCE & LOT' },
  ];
  const onVacant = { p: rect(5, 5, 20, 20) };
  const onHouse = { p: rect(35, 5, 50, 20) };
  const shed = { p: rect(22, 22, 25, 25) };
  const { buildings, dropped } = dropOnVacantLots([onVacant, onHouse, shed], parcels);
  assert.deepEqual(buildings, [onHouse]);
  assert.deepEqual(dropped, [onVacant, shed]);
});

test('over a lot line: goes only when most of it is on vacant land', () => {
  const parcels = [
    { p: rect(0, 0, 30, 30), d: 'Vacant Land' },
    { p: rect(30, 0, 60, 30), d: 'STORE & LOT' },
  ];
  const mostlyVacant = { p: rect(10, 5, 35, 15) }; // 20 of 25 m on the vacant lot
  const mostlyBuilt = { p: rect(25, 16, 50, 26) }; // 5 of 25 m
  const { buildings } = dropOnVacantLots([mostlyVacant, mostlyBuilt], parcels);
  assert.deepEqual(buildings, [mostlyBuilt]);
});

test('vacant-with-garage lots, and shared land under mobile homes or condos, keep their buildings', () => {
  const parcels = [
    { p: rect(0, 0, 30, 30), d: 'VACANT LOT W/GARAGE' },
    { p: rect(100, 0, 200, 100), d: 'VACANT TRUSTEE LANDS' },
    { p: rect(110, 10, 125, 20), d: 'MOBILE HOME REG # 6907' },
    { p: rect(300, 0, 400, 100), d: 'LAND' },
  ];
  const garage = { p: rect(5, 5, 12, 12) };
  const home = { p: rect(150, 50, 170, 70) };
  const condos = { p: rect(320, 20, 360, 50) };
  const units = [{ c: [3400, 350] }];
  const { buildings, dropped } = dropOnVacantLots([garage, home, condos], parcels, units);
  assert.equal(dropped.length, 0);
  assert.equal(buildings.length, 3);
});

test('the removed buildings come back as a list, biggest first, with the lot they stood on', () => {
  const parcels = [{ p: rect(0, 0, 100, 100), a: '1 WATER ST', d: 'VACANT LOT' }];
  const { list } = dropOnVacantLots([{ p: rect(5, 5, 10, 10), z: 4 }, { p: rect(20, 20, 60, 60), z: 15.6 }], parcels);
  assert.equal(list.length, 2);
  assert.equal(list[0].m, 1600);
  assert.equal(list[0].z, 15.6);
  assert.equal(list[0].a, '1 WATER ST');
  assert.equal(list[1].m, 25);
});
