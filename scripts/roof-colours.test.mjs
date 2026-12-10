import test from 'node:test';
import assert from 'node:assert/strict';
import { roofColour } from './roof-colours.mjs';

test('roof colour ignores shadows and glare', () => {
  const px = [];
  for (let i = 0; i < 30; i++) px.push([120, 60, 50]); // red-brown shingles
  for (let i = 0; i < 12; i++) px.push([10, 10, 12]); // shadow
  for (let i = 0; i < 3; i++) px.push([255, 255, 255]); // glare
  assert.equal(roofColour(px), (120 << 16) | (60 << 8) | 50);
});

test('green (a tree over the roof) and too few pixels give no colour', () => {
  assert.equal(roofColour(Array(20).fill([60, 110, 50])), null);
  assert.equal(roofColour([[1, 2, 3]]), null);
});
