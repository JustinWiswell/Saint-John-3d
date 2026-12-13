import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAssignments, atlanticTime, rememberJobs, callsFromJobs, berthEnd } from './pilot-calls.mjs';
import { buildState } from './live-ships.mjs';

const H = 3600e3;
const ICON = 'https://www.atlanticpilotage.com/wp-content/uploads/2018/02/';
const row = (icon, name, where, grt, when, st = 'f') => `<tr><td style='width:46px;'><img src='${ICON}${icon}_port_icon.gif'/></td><td>${name}<br/>${where}</td><td>${grt}</td><td>${when}</td><td style='width:46px;'><img src='${ICON}${st}.gif'/></td></tr>`;
const page = (rows) => `<h2>Halifax</h2><div class="assignment-listings"><table>${row('out', 'MSC CORNELIA V', 'FVC East to sea', 54182, '06-Dec-26 16:00')}</table></div>
<h2>Saint John</h2><div class="assignment-listings">
<table style='width:100%;'>
<tr><th>&nbsp;</th><th>Vessel Name</th><th>GRT</th><th>Ordered For</th><th>&nbsp;</th></tr>
${rows.join('')}</table></div><br/><h2>Cape Breton</h2><table>${row('in', 'OTHER', 'X', 1, '06-Dec-26 10:00')}</table>`;

test('the real page layout (Dec 6) parses to Saint John jobs only', () => {
  const jobs = parseAssignments(page([row('in', 'CMA CGM SURABAYA', 'Berth 8', 17294, '07-Dec-26 06:00')]));
  assert.equal(jobs.length, 1);
  assert.deepEqual({ ...jobs[0], time: new Date(jobs[0].time).toISOString() },
    { move: 'arrival', name: 'CMA CGM SURABAYA', where: 'Berth 8', grt: 17294, time: '2026-12-07T10:00:00.000Z', status: 'firmed' });
});

test('missing Saint John table = null (keep what we had), empty table = no jobs', () => {
  assert.equal(parseAssignments('<h2>Halifax</h2>'), null);
  assert.deepEqual(parseAssignments(page([])), []);
});

test('Atlantic time: standard and daylight time', () => {
  assert.equal(new Date(atlanticTime('07-Dec-26 06:00')).toISOString(), '2026-12-07T10:00:00.000Z');
  assert.equal(new Date(atlanticTime('15-Jul-26 06:00')).toISOString(), '2026-07-15T09:00:00.000Z');
});

test('berth end of the route text', () => {
  assert.equal(berthEnd({ move: 'departure', where: 'Berth 8 to sea' }), 'Berth 8');
  assert.equal(berthEnd({ move: 'arrival', where: 'Sea to Long Wharf' }), 'Long Wharf');
  assert.equal(berthEnd({ move: 'arrival', where: 'Berth 8' }), 'Berth 8');
});

const now = Date.parse('2026-12-07T12:00:00Z');
const mapping = { 'LONG WHARF': 'longwharf', 'CANAPORT': 'skip' };

test('arrival then departure = one stay between them', () => {
  const jobs = [
    { move: 'arrival', name: 'A', where: 'Long Wharf', time: now - 10 * H },
    { move: 'departure', name: 'A', where: 'Long Wharf to sea', time: now + 5 * H },
  ];
  const [c] = callsFromJobs(jobs, now, { mapping });
  assert.equal(c.berth, 'longwharf');
  assert.equal(c.arrive, now - 8.5 * H);
  assert.equal(c.depart, now + 5 * H);
});

test('arrived, no departure booked yet: stays in port past now', () => {
  const [c] = callsFromJobs([{ move: 'arrival', name: 'B', where: 'Berth 8', time: now - 20 * H }], now, { mapping });
  assert.ok(c.arrive < now && c.depart >= now + 3 * H && c.open);
  assert.equal(c.berth, null); // unknown berth number: placed by type later
});

test('departure with no arrival seen: in port until it leaves', () => {
  const [c] = callsFromJobs([{ move: 'departure', name: 'C', where: 'Berth 8 to sea', time: now + 4 * H }], now, { mapping });
  assert.ok(c.arrive < now && c.depart === now + 4 * H);
});

test('container lines recognised by name; AIS type wins when known', () => {
  const jobs = [{ move: 'arrival', name: 'CMA CGM SURABAYA', where: 'Berth 8', time: now }, { move: 'arrival', name: 'T', where: 'Berth 3', time: now }];
  const calls = callsFromJobs(jobs, now, { kinds: { T: 'tanker' } });
  assert.equal(calls.find((c) => c.name === 'CMA CGM SURABAYA').kind, 'container');
  assert.equal(calls.find((c) => c.name === 'T').kind, 'tanker');
});

test('jobs are remembered across runs and updated, not duplicated', () => {
  const a = rememberJobs([], [{ move: 'arrival', name: 'A', where: 'B8', time: now }], now);
  const b = rememberJobs(a, [{ move: 'arrival', name: 'A', where: 'B8', time: now + H }], now + 900e3);
  assert.equal(b.length, 1);
  assert.equal(b[0].time, now + H);
});

test('live ships job: pilot calls placed at berths, Canaport skipped, AIS guess for the same ship dropped', () => {
  const berths = [{ id: 'rodney', ships: 'container' }, { id: 'potash', ships: 'bulk' }, { id: 'refinery', ships: 'tanker' }, { id: 'longwharf', ships: 'cargo' }, { id: 'cruise', ships: 'cruise' }];
  const jobs = [
    { move: 'arrival', name: 'CMA CGM SURABAYA', where: 'Berth 8', grt: 1, time: now - 2 * H, status: 'firmed' },
    { move: 'arrival', name: 'BIG TANKER', where: 'Canaport', grt: 1, time: now - 2 * H, status: 'firmed' },
  ];
  // an AIS vessel with the same name as a pilot job
  const vessels = { 1: { mmsi: 1, name: 'CMA CGM SURABAYA', type: 70, fixes: [[now - H, 45.26, -66.06, 0, 0]] } };
  const s = buildState({ vessels }, [], berths, now, true, { jobs, mapping: { CANAPORT: 'skip' } });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].name, 'CMA CGM SURABAYA');
  // AIS type 70 only says "cargo"; a container line's ship goes to the container terminal (was
  // sent to Long Wharf as general cargo before, like LIVORNO EXPRESS on Dec 11)
  assert.equal(s.calls[0].berth, 'rodney');
  assert.equal(s.calls[0].kind, 'container');
  assert.equal(s.pilotOk, true);
  assert.equal(s.pilotJobs.length, 2);
});

test('pilot page down: remembered jobs still give calls, and data counts as fresh if AIS worked', () => {
  const prev = { pilotJobs: [{ move: 'arrival', name: 'A', where: 'Long Wharf', time: now - 3 * H }] };
  const s = buildState(prev, [], [{ id: 'longwharf', ships: 'cargo' }], now, true, { jobs: null, mapping });
  assert.equal(s.pilotOk, false);
  assert.equal(s.calls.length, 1);
});

test('a ship on DP World\'s list is a container ship, and a ship heard in the harbour gets the berth first', () => {
  const berths = [{ id: 'rodney', ships: 'container' }, { id: 'longwharf', ships: 'cargo' }];
  const jobs = [
    { move: 'arrival', name: 'EARLY BIRD', where: 'Berth 8', grt: 1, time: now - 4 * H, status: 'firmed' },
    { move: 'arrival', name: 'LIVORNO EXPRESS', where: 'Sea to Berth 8', grt: 41286, time: now - 3 * H, status: 'firmed' },
  ];
  const dp = { fetched: new Date(now).toISOString(), rows: [['VESSEL', 'ETA | ETD'], ['LIVORNO EXPRESS', 'Thu | 2026 Dec 10 | 0800\nThu | 2026 Dec 10 | 2300']] };
  // LIVORNO EXPRESS heard alongside in the harbour (AIS type 70 = "cargo"); EARLY BIRD never heard
  const vessels = { 2: { mmsi: 2, name: 'LIVORNO EXPRESS', type: 70, fixes: [[now - H, 45.26, -66.07, 0, 0]] } };
  const s = buildState({ vessels }, [], berths, now, true, { jobs, mapping: { 'BERTH 8': 'rodney' } }, dp);
  const liv = s.calls.find((c) => c.name === 'LIVORNO EXPRESS');
  assert.equal(liv.kind, 'container');
  assert.equal(liv.berth, 'rodney');
  assert.ok(!s.calls.some((c) => c.berth === 'longwharf'), 'no container ship sent to Long Wharf');
});

test('LIVORNO EXPRESS (Dec 12): "Berth 8 to Sea" listed as an arrival is its sailing; a later sailing replaces it; one stay', () => {
  const t0 = Date.parse('2026-12-11T18:00:00Z');
  const jobs = [
    { move: 'arrival', name: 'LIVORNO EXPRESS', where: 'Sea to Berth 8', time: t0, status: 'firmed' },
    { move: 'arrival', name: 'LIVORNO EXPRESS', where: 'Berth 8 to Sea', time: Date.parse('2026-12-12T16:30:00Z'), status: 'firmed' },
    { move: 'departure', name: 'LIVORNO EXPRESS', where: 'Berth 8 to Sea', time: Date.parse('2026-12-13T04:09:00Z'), status: 'firmed' },
  ];
  const calls = callsFromJobs(jobs, Date.parse('2026-12-12T16:00:00Z'), { mapping: { '\\bBERTH 8\\b': 'rodney' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].berth, 'rodney');
  assert.equal(new Date(calls[0].arrive).toISOString(), '2026-12-11T19:30:00.000Z');
  assert.equal(new Date(calls[0].depart).toISOString(), '2026-12-13T04:09:00.000Z');
});

test('route text decides the direction over the icon', () => {
  const jobs = parseAssignments(page([row('in', 'LIVORNO EXPRESS', 'Berth 8 to Sea', 41286, '12-Dec-26 12:30')]));
  assert.equal(jobs[0].move, 'departure');
});
