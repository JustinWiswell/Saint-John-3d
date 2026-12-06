import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagOf, portName, areaName, shipFacts, exampleRoute } from '../src/ship-info.js';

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

test('simulated ships are labelled as examples', () => {
  const rows = Object.fromEntries(shipFacts({ k: 3 }, 'container', 'Rodney Container Terminal'));
  assert.equal(rows.Type, 'Container ship (simulated)');
  assert.match(rows.From, /\(example\)$/);
  assert.deepEqual(exampleRoute('container', 3), exampleRoute('container', 7));
});
