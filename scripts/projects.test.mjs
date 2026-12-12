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
