import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toProjects } from './projects.mjs';

const CSV = 'Neighbourhood,Project,Status,Units,First listed,Notes\r\n'
  + 'East Side,110 Westmorland Road - 30 units (Proposed),Proposed,30,2025-08-16,\r\n'
  + 'Uptown,"Fundy Quay, phase 1",Under construction,"1,277",2024-01-02,"Says ""hi""\nsecond line"\r\n'
  + ',,,,,\r\n';

test('reads the sheet, keeping empty cells empty', () => {
  const p = toProjects(parseCsv(CSV));
  assert.equal(p.length, 2);
  assert.deepEqual(p[0], { nb: 'East Side', name: '110 Westmorland Road - 30 units (Proposed)', status: 'Proposed', units: 30, listed: '2025-08-16' });
  assert.equal(p[1].name, 'Fundy Quay, phase 1');
  assert.equal(p[1].units, 1277);
  assert.equal(p[1].notes, 'Says "hi"\nsecond line');
});

test('columns a friend adds are kept by name', () => {
  const p = toProjects(parseCsv('Project,Developer,Status\nA,Acme,Approved\n'));
  assert.deepEqual(p[0], { name: 'A', status: 'Approved', more: [['Developer', 'Acme']] });
});

test('a sheet without a Project column is refused', () => {
  assert.throws(() => toProjects(parseCsv('a,b\n1,2\n')), /no Project column/);
});

import { readPlace, streetFit, cleanName, placeProjects } from '../src/projects.js';

test('reads where a project is from its name', () => {
  assert.equal(cleanName('Fundy Quay - 677 units (U/C)'), 'Fundy Quay - 677 units');
  assert.deepEqual(readPlace({ name: '665-669 Loch Lomond - U-Haul (Proposed)' }), { nums: [665, 669], street: ['loch', 'lomond'] });
  assert.deepEqual(readPlace({ name: 'Main & Albert Street - 54 units (Proposed)' }), { cross: [['main', 'street'], ['albert', 'street']] });
  assert.deepEqual(readPlace({ name: 'Nason Road - 140 units (Proposed)' }), { street: ['nason', 'road'] });
  assert.equal(readPlace({ name: 'Sims Building - 46 units (Proposed)' }), null);
  assert.deepEqual(readPlace({ name: 'Sims Building', addr: '12 Paradise Row' }), { nums: [12, 12], street: ['paradise', 'row'] });
});

test('street names match with short forms and a one-letter slip, not other streets', () => {
  assert.ok(streetFit(['loch', 'lomand', 'road'], ['loch', 'lomond', 'rd']) != null);
  assert.equal(streetFit(['mountain', 'view', 'drive'], ['mountain', 'rd']), null);
  assert.ok(streetFit(['main', 'street'], ['main', 'st']) < streetFit(['main', 'street'], ['main', 'st', 'w']));
});

test('a project lands on its address, the nearest number, or not at all outside the map', () => {
  const addr = (a, x) => { const w = a.toLowerCase().split(' '); return { label: a, x, z: 0, w, num: parseInt(a, 10), street: w.filter((s) => !/^\d/.test(s)).join(' ') }; };
  const addresses = [addr('110 WESTMORLAND RD', 10), addr('91 KING ST', 20), addr('95 KING ST E', 300)];
  const ps = placeProjects([
    { name: '110 Westmorland Road - 30 units (Proposed)' },
    { name: '99 King - 146 units (U/C)' },
    { name: '15 Chapel Road (Proposed)', nb: 'Rothesay' },
    { name: '5000 Westmorland Road (Proposed)' },
  ], { addresses, streets: [], origin: null });
  assert.equal(ps[0].place.how, 'address');
  assert.equal(ps[1].place.how, 'near');
  assert.equal(ps[1].place.match, '91 KING ST');
  assert.equal(ps[2].place, null);
  assert.equal(ps[3].place, null);
});

test('a project pinned by hand goes at its listed point', async () => {
  const { placeProjects } = await import('../src/projects.js');
  const origin = { lat: 45.27, lon: -66.06, mLat: 111000, mLon: 78500 };
  const ps = [{ nb: 'Spruce Lake Industrial Park', name: 'Spruce Lake AI Data Hub - (Proposed)' }];
  placeProjects(ps, { addresses: [], streets: [], origin, listed: [{ name: 'Spruce Lake AI Data Hub', at: [45.17, -66.16] }] });
  assert.equal(ps[0].place.how, 'listed');
  assert.ok(Math.abs(ps[0].place.x - (-0.1 * 78500)) < 1);
});
