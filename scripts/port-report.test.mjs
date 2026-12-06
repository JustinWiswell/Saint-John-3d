import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kindFromCargo, callsFromReport, mergeReport } from './port-report.mjs';
import { callsFromTable } from './dpworld-schedule.mjs';
import { buildState } from './live-ships.mjs';

const H = 3600e3;
const mapping = JSON.parse(readFileSync(new URL('../traffic.config.json', import.meta.url), 'utf8')).harbour.pilotBerths;
const berths = JSON.parse(readFileSync(new URL('../traffic.config.json', import.meta.url), 'utf8')).harbour.berths;
// as read from the page on Dec 6 (part)
const report = {
  fetched: '2026-12-06T23:00:00Z',
  current: [
    ['Vessel Name', 'Ship Line', 'Berth', 'Agent', 'Date of Arrival', 'Cargo Activity'],
    ['Advantage Angel', 'CHARTER', 'CANA', 'TORMAR INC.', '2026-11-29', 'Crude Oil from Foreign Ports'],
    ['Areti', 'CHARTER', 'ANCH', 'LOLA', '2026-11-30', 'Potash for Foreign Ports'],
    ['Jakarta Express', 'HAPAG-LLOYD-MCA', 'B8', 'F K WARREN LTD', '2026-12-04', 'Containers to and from Foreign Ports'],
    ['New England', 'CHARTER', 'CB02', 'KENT LINE LTD.', '2026-12-03', 'Petroleum for Foreign Ports'],
  ],
  expected: [
    ['Vessel Name', 'Ship Line', 'Berth', 'Agent', 'ETA', 'Cargo Activity'],
    ['CMA CGM Surabaya', 'CMA CGM SA', 'Berth 8', 'F K WARREN LTD', '2026-12-07', 'Containers to and from Foreign Ports'],
    ['Paleisgracht', 'CHARTER', 'Berth 7', 'F K WARREN LTD', '2026-12-06', 'Equipment from Foreign Ports'],
    ['Federal Kibune', 'CHARTER', 'Berth 3', 'LOLA', '2026-12-09', 'Potash for Foreign Ports'],
  ],
};
const now = Date.parse('2026-12-06T23:00:00Z');

test('cargo text -> ship type', () => {
  assert.equal(kindFromCargo('Containers to and from Foreign Ports'), 'container');
  assert.equal(kindFromCargo('Petroleum for Foreign Ports'), 'tanker');
  assert.equal(kindFromCargo('LNG from Foreign Ports'), 'tanker');
  assert.equal(kindFromCargo('Potash for Foreign Ports'), 'bulk');
  assert.equal(kindFromCargo('Equipment from Foreign Ports'), 'cargo');
});

test('report -> calls: anchorage and Canaport left off; in-port ships stay past now', () => {
  const calls = callsFromReport(report, now, mapping);
  const by = Object.fromEntries(calls.map((c) => [c.name, c]));
  assert.deepEqual(Object.keys(by).sort(), ['CMA CGM SURABAYA', 'FEDERAL KIBUNE', 'JAKARTA EXPRESS', 'NEW ENGLAND', 'PALEISGRACHT']);
  assert.equal(by['JAKARTA EXPRESS'].berth, 'rodney');
  assert.ok(by['JAKARTA EXPRESS'].arrive < now && by['JAKARTA EXPRESS'].depart > now);
  assert.equal(by['NEW ENGLAND'].berth, 'refinery2');
  assert.equal(by['FEDERAL KIBUNE'].kind, 'bulk');
  assert.ok(by.PALEISGRACHT.arrive > now, 'expected (late): not in yet');
});

test('DP World times win for container ships on the report; berth from the report', () => {
  const dp = callsFromTable([
    ['VESSEL', 'SHIP#', 'Number', 'ETA | ATA | ETD | ATD', 'EARLY RETURN DATE', 'STATUS'],
    ['CGM SURABAYA', 'DP26229', 'X', 'Mon | 2026 Dec 7 | 0800\nMon | 2026 Dec 7 | 2300', '', 'Pre-arrival'],
    ['SFL HAWAII', 'DP26236', 'X', 'Tue | 2026 Dec 8 | 0800\nTue | 2026 Dec 8 | 2300', '', 'Pre-arrival'],
  ]);
  const merged = mergeReport(callsFromReport(report, now, mapping), dp);
  const s = merged.find((c) => c.name === 'CMA CGM SURABAYA');
  assert.equal(s.depart, Date.parse('2026-12-08T03:00:00Z'));
  assert.ok(s.dpworld && s.report);
  assert.ok(merged.some((c) => c.name === 'SFL HAWAII')); // DP World only
});

test('live ships job: the report puts the real in-port ships at berths; kept 12 h if a read fails', () => {
  const s1 = buildState({}, [], berths, now, true, { jobs: [], mapping }, null, report);
  const at = Object.fromEntries(s1.calls.map((c) => [c.name, c.berth]));
  assert.equal(at['JAKARTA EXPRESS'], 'rodney');
  assert.equal(at['NEW ENGLAND'], 'refinery2');
  assert.ok(!('AREТI' in at) && !('ADVANTAGE ANGEL' in at));
  const s2 = buildState(s1, [], berths, now + 3 * H, true, { jobs: [], mapping }, null, null);
  assert.ok(s2.calls.some((c) => c.name === 'JAKARTA EXPRESS'));
  const s3 = buildState(s1, [], berths, now + 13 * H, true, { jobs: [], mapping }, null, null);
  assert.ok(!s3.calls.some((c) => c.report));
});
