import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagOf, portName, areaName, shipFacts, exampleRoute, shipSize } from '../src/ship-info.js';

test('flag from MMSI and port names from AIS destinations', () => {
  assert.equal(flagOf(538010349), 'Marshall Islands');
  assert.equal(flagOf(316001532), 'Canada');
  assert.equal(flagOf(12), '');
  assert.equal(portName('CASJB'), 'Saint John, NB');
  assert.equal(portName('CA SJB'), 'Saint John, NB');
  assert.equal(portName('US PWM'), 'Portland, ME');
  assert.equal(portName('CASJB>USBOS'), 'Boston, MA');
  assert.equal(portName('st john nb'), 'Saint John, NB');
  assert.equal(portName('LIMA PERU'), 'Lima Peru');
  assert.equal(portName(''), '');
});

test('where a ship was heard, in words', () => {
  assert.equal(areaName(44.75, -66.8), 'off Grand Manan');
});

test('live ship card: type with flag, from where heard, to its AIS destination', () => {
  const rows = Object.fromEntries(shipFacts({
    live: true, mmsi: 538010349, kind: 'cargo', dest: 'CASJB', heardAt: [44.66, -66.75], heard: '2026-12-06T21:04:34Z',
  }, 'cargo', 'Long Wharf Terminal', () => '5:04 p.m.'));
  assert.equal(rows.Type, 'General cargo ship · Marshall Islands flag');
  assert.match(rows.From, /off Grand Manan at 5:04 p\.m\./);
  assert.match(rows.From, /doesn't say its last port/);
  assert.match(rows.To, /^Saint John, NB \(its AIS says "CASJB"\) · Long Wharf Terminal/);
});

test('simulated ships are labelled, and say Not available instead of made-up ports', () => {
  const rows = Object.fromEntries(shipFacts({ k: 3 }, 'container', 'Rodney Container Terminal'));
  assert.equal(rows.Type, 'Container ship (simulated)');
  assert.equal(rows.From, 'Not available');
  assert.equal(rows.Next, 'Not available');
  assert.deepEqual(exampleRoute('container', 3), exampleRoute('container', 7));
});

test('ship size: known by name (lists spell names differently), else from tonnage, else default', () => {
  const known = { comment: 'x', 'CMA CGM ARISTOTE': { length: 170, beam: 27 }, 'MSC ZONDA': { length: 231, beam: 32 } };
  assert.deepEqual(shipSize({ ship: 'CGM ARISTOTE' }, 'container', known), { length: 170, beam: 27, from: 'known' });
  assert.deepEqual(shipSize({ ship: 'MSC ZONDA 111' }, 'container', known), { length: 231, beam: 32, from: 'known' });
  const t = shipSize({ ship: 'SOMEONE', grt: 48799 }, 'container', known);
  assert.equal(t.from, 'tonnage');
  assert.ok(t.length > 250 && t.length < 280 && t.beam === 32, JSON.stringify(t));
  const tk = shipSize({ ship: 'SMALL TANKER', grt: 8000, kind: 'tanker' }, 'tanker', known);
  assert.ok(tk.length > 115 && tk.length < 135, JSON.stringify(tk));
  assert.deepEqual(shipSize({ ship: 'NOBODY' }, 'cargo', known, { length: 180, beam: 28 }), { length: 180, beam: 28, from: 'default' });
});
