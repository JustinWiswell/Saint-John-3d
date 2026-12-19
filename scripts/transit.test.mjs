import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseCsv, tidyHeadsign, stopDistances, readZip, gtfsSeconds, gtfsToTransit } from './transit.mjs';
import { zoneParts, dayBefore, runsOn, anchors, distanceAt, motion, motionDistance, dwellingAt, legTime, blockAt, nextStopIndex, activeBlocks } from '../src/bus-plan.js';

test('CSV with quotes, CRLF and a byte-order mark', () => {
  const rows = parseCsv('﻿a,b\r\n1,"x, ""y"""\r\n2,\r\n');
  assert.deepEqual(rows, [{ a: '1', b: 'x, "y"' }, { a: '2', b: '' }]);
});

test('headsigns lose the direction code and the capitals', () => {
  assert.equal(tidyHeadsign('1W - LANCASTER CROSSING'), 'Lancaster Crossing');
  assert.equal(tidyHeadsign('1E - McALLISTER PLACE / FIELD HOUSE'), 'McAllister Place / Field House');
  assert.equal(tidyHeadsign("15 - Harbour Bridge"), 'Harbour Bridge');
  assert.equal(tidyHeadsign('3 - REGIONAL UNB VIA MILLIDGE'), 'Regional UNB via Millidge');
});

test('GTFS times past midnight', () => {
  assert.equal(gtfsSeconds('25:10:30'), 25 * 3600 + 630);
});

test('stops on a loop match the first pass, and the last stop the end', () => {
  // a square loop 0,0 -> 100,0 -> 100,100 -> 0,100 -> 0,0
  const xs = [0, 100, 100, 0, 0]; const zs = [0, 0, 100, 100, 0];
  const cum = [0, 100, 200, 300, 400];
  const d = stopDistances(xs, zs, cum, [[0, 0], [100, 50], [0, 0]]);
  assert.deepEqual(d, [0, 150, 400]);
});

function zip(files) {
  const parts = []; const dir = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const n = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, n, data); dir.push(c, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(dir);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}

const FEED = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Saint John Transit,https://saintjohn.ca/en/transit,America/Halifax\n',
  'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\n5,1,1,McAllister Place / East Point,3,1b4a8d\n',
  'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\n1,"King\'s Square",45.27,-66.06\n2,Far End,45.27,-66.05\n',
  'shapes.txt': 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n9,45.27,-66.06,1\n9,45.27,-66.05,2\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign,block_id,shape_id\n5,75,100,1W - FAR END,85,9\n5,75,101,1W - FAR END,85,9\n',
  'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\n100,08:00:00,08:00:00,1,1\n100,08:10:00,08:10:00,2,2\n101,08:30:00,08:30:00,1,1\n101,08:40:00,08:40:00,2,2\n',
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n75,1,1,1,1,1,0,0,20260426,20271231\n',
  'feed_info.txt': 'feed_publisher_name,feed_start_date,feed_end_date\nX,20260426,20271231\n',
};
const proj = { project: (lat, lon) => [(lon + 66.06) * 78000, (lat - 45.27) * 111000] };

test('zip + feed -> transit.json', () => {
  const files = readZip(zip(FEED));
  assert.equal(files['routes.txt'].toString().split('\n')[1].slice(0, 5), '5,1,1');
  const t = gtfsToTransit(files, proj);
  assert.equal(t.routes[0].c, '#1b4a8d');
  assert.equal(t.stops[0][0], "King's Square");
  assert.equal(t.patterns.length, 1);
  assert.equal(t.patterns[0].h, 'Far End');
  assert.equal(t.blocks.length, 1);
  assert.deepEqual(t.blocks[0].trips.map((x) => x.slice(1)), [[8 * 3600, 600], [8.5 * 3600, 600]]);
  assert.ok(Math.abs(t.patterns[0].d[1] - 780) < 1);
});

test('Halifax local time, either side of the clocks going back', () => {
  // Nov 1 2026, 05:30 UTC = 02:30 ADT -> clocks go back at 06:00 UTC to 02:00 AST
  assert.deepEqual(zoneParts(Date.UTC(2026, 11, 7, 18, 0, 0), 'America/Halifax'), { ymd: 20261207, dow: 0, sec: 14 * 3600 });
  assert.equal(zoneParts(Date.UTC(2026, 6, 1, 12, 0, 0), 'America/Halifax').sec, 9 * 3600);
  assert.deepEqual(dayBefore(20270301, 0), { ymd: 20270228, dow: 6 });
});

test('which days a timetable runs', () => {
  const sv = { days: [1, 1, 1, 1, 1, 0, 0], start: '20260426', end: '20271231', add: ['20261212'], rem: ['20261225'] };
  assert.equal(runsOn(sv, 20261207, 0), true);
  assert.equal(runsOn(sv, 20261225, 4), false);
  assert.equal(runsOn(sv, 20261212, 5), true);
  assert.equal(runsOn(sv, 20280103, 0), false);
});

test('a bus runs its trips, waits at the end of the line, then goes home', () => {
  const b = { sv: 0, trips: [[0, 8 * 3600, 300, 600], [0, 8 * 3600 + 1200, 300, 600], [0, 12 * 3600, 600]] };
  assert.equal(blockAt(b, 7 * 3600), null);
  assert.equal(blockAt(b, 8 * 3600 + 100).k, 0);
  const w = blockAt(b, 8 * 3600 + 900);
  assert.equal(w.wait, true);
  assert.equal(w.next, b.trips[1]);
  assert.equal(blockAt(b, 10 * 3600), null); // long gap: back at the garage
  assert.equal(blockAt(b, 12 * 3600 + 300).k, 2);
  assert.equal(blockAt(b, 13 * 3600), null);
});

test('timetable minutes are eased, never backwards, and hit the ends', () => {
  const pat = { d: [0, 100, 200, 900, 1000, 3000] };
  const trip = [0, 0, 0, 0, 60, 60, 600]; // several stops in the same minute
  const an = anchors(pat, trip);
  assert.deepEqual(an[0], [0, 0]);
  assert.deepEqual(an[an.length - 1], [3000, 600]);
  let last = -1;
  for (let s = 0; s <= 600; s += 10) { const d = distanceAt(an, s); assert.ok(d >= last); last = d; }
  assert.equal(nextStopIndex(trip, 30), 3);
  assert.equal(nextStopIndex(trip, 700), -1);
});

test('buses pull in and stand at stops, and stay on the timetable', () => {
  // 12 stops 250 m apart, 8 minutes: like a city route (about 22 km/h on average)
  const pat = { d: Array.from({ length: 12 }, (_, i) => i * 250) };
  const trip = [0, 7 * 3600, ...Array.from({ length: 11 }, (_, i) => Math.round(((i + 1) * 480) / 11 / 60) * 60)];
  const m = motion(pat, trip);
  const T = trip[trip.length - 1];
  const dwells = m.filter((p) => p.dwell);
  assert.ok(dwells.length >= 6, `stands at most stops (${dwells.length})`);
  assert.ok(dwells.every((p) => pat.d.includes(p.d)), 'stands only at stops');
  for (const p of m) if (p.L) assert.ok(p.v <= 80 / 3.6 + 1e-6, 'drives no faster than 80 km/h');
  let last = -1; let still = 0;
  for (let s = 0; s <= T; s += 1) {
    const d = motionDistance(m, s);
    assert.ok(d >= last - 1e-6, 'never backwards');
    if (dwellingAt(m, s)) still++;
    last = d;
  }
  assert.ok(still > 30, 'spends time standing');
  assert.ok(Math.abs(motionDistance(m, T) - 2750) < 0.5, 'arrives at the end on time');
  // every anchor kept: the bus leaves each timing point at its timetabled time
  for (const [d, t] of anchors(pat, trip)) assert.ok(Math.abs(motionDistance(m, t) - d) < 0.5);
  assert.ok(Math.abs(legTime(250, 50 / 3.6) - 31.5) < 2);
});

test('late-night runs belong to the day before', () => {
  const data = {
    tz: 'America/Halifax', feed: { start: '20260426', end: '20271231' },
    services: [{ days: [1, 1, 1, 1, 1, 0, 0], start: '20260426', end: '20271231' }],
    blocks: [{ sv: 0, trips: [[0, 23 * 3600 + 1800, 3600]] }],
  };
  // Tuesday Dec 8 2026, 00:10 AST = 04:10 UTC: Monday's 23:30 trip is still running
  const a = activeBlocks(data, Date.UTC(2026, 11, 8, 4, 10));
  assert.equal(a.length, 1);
  assert.equal(a[0].day, -1);
  // Sunday: no weekday buses
  assert.equal(activeBlocks(data, Date.UTC(2026, 11, 6, 16, 0)).length, 0);
});

test('a rough shape that cuts a corner is redrawn along the streets', async () => {
  const { streetGraph, snapShape } = await import('./bus-snap.mjs');
  // an L of streets: (0,0) -> (400,0) -> (400,400), in decimetres
  const roads = [{ k: 'residential', p: [0, 0, 2000, 0, 4000, 0] }, { k: 'residential', p: [4000, 0, 4000, 2000, 4000, 4000] }];
  const g = streetGraph(roads);
  // the shape wanders 10 m off the street and cuts the corner
  const r = snapShape(g, [[0, 10], [300, 10], [390, 100], [400, 400]]);
  assert.ok(r.snapped > 0.95);
  assert.ok(r.pts.some(([x, y]) => Math.hypot(x - 400, y) < 0.5), 'goes round the corner');
  for (const [x, y] of r.pts) assert.ok(Math.min(Math.abs(y), Math.abs(x - 400)) < 0.5, `on a street: ${x},${y}`);
});

test('a bus between two stops, and at the ends', async () => {
  const { stopProgress } = await import('../src/bus-plan.js');
  const d = [0, 100, 100, 300];
  assert.deepEqual(stopProgress(d, -5), { i: 0, f: 0 });
  assert.deepEqual(stopProgress(d, 50), { i: 0, f: 0.5 });
  assert.deepEqual(stopProgress(d, 150), { i: 2, f: 0.25 });
  assert.deepEqual(stopProgress(d, 300), { i: 3, f: 0 });
});

test('route timetable for a day: trips on the route from its first stop', async () => {
  const { routeDepartures } = await import('../src/bus-plan.js');
  const data = {
    feed: { start: '20260426', end: '20271231' },
    services: [{ days: [1, 1, 1, 1, 1, 0, 0] }, { days: [0, 0, 0, 0, 0, 1, 0] }],
    patterns: [{ r: 0, st: [5, 6] }, { r: 0, st: [6, 5] }, { r: 1, st: [5, 6] }],
    blocks: [
      { sv: 0, trips: [[0, 28800, 600], [1, 30000, 600], [0, 32400, 600]] },
      { sv: 0, trips: [[2, 29000, 600], [0, 30600, 600]] },
      { sv: 1, trips: [[0, 36000, 600]] },
    ],
  };
  assert.deepEqual(routeDepartures(data, 20261209, 0, 5), [28800, 30600, 32400]); // a Wednesday
  assert.deepEqual(routeDepartures(data, 20261212, 0, 5), [36000]); // Saturday
  assert.deepEqual(routeDepartures(data, 20281212, 0, 5), []); // past the feed
});

test('next buses at a stop, including tomorrow morning late at night', async () => {
  const { arrivalsAt } = await import('../src/bus-plan.js');
  const data = {
    tz: 'UTC',
    feed: { start: '20260101', end: '20271231' },
    services: [{ days: [1, 1, 1, 1, 1, 1, 1] }],
    patterns: [{ r: 0, st: [5, 6, 7] }],
    blocks: [{ sv: 0, trips: [[0, 8 * 3600, 300, 600], [0, 9 * 3600, 300, 600]] }],
  };
  const at = (h) => Date.UTC(2026, 11, 9, 0, 0) + h * 3600e3;
  const a = arrivalsAt(data, at(8), 6, 2);
  assert.deepEqual(a.map((x) => [x.trip[1], x.k, x.wait]), [[28800, 1, 300], [32400, 1, 3900]]);
  const late = arrivalsAt(data, at(23), 7, 1);
  assert.equal(late[0].wait, 9 * 3600 + 600); // tomorrow 8:10, from 11 PM
});
