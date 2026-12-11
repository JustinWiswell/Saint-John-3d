import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, provShare } from './tax-split.mjs';

const { O, N, V, C } = CLASSES;
const bill = (cls, taxable, value = taxable) => ({ l26: (cls.total * taxable) / 100, v26: value, l25: (cls.total25 * taxable) / 100 });

test('class totals match the levies seen on Saint John bills', () => {
  assert.equal(O.total.toFixed(4), '1.5544');
  assert.equal(N.total.toFixed(4), '2.1647');
  assert.equal(V.total.toFixed(4), '2.5889');
  assert.equal(C.total.toFixed(4), '4.4849');
});

test('pure classes, also when the taxable value is below the market value', () => {
  assert.equal(provShare(bill(O, 200000)), Math.round(O.share * 1e4) / 1e4);
  assert.equal(provShare(bill(N, 150000, 240000)), Math.round(N.share * 1e4) / 1e4);
  assert.equal(provShare(bill(C, 1e6)), Math.round(C.share * 1e4) / 1e4);
  assert.equal(provShare(bill(V, 40000), true), Math.round(V.share * 1e4) / 1e4);
});

test('a house with a rented flat lands between owner and rental', () => {
  const a = bill(O, 100000); const b = bill(N, 100000);
  const s = provShare({ l26: a.l26 + b.l26, v26: 200000, l25: a.l25 + b.l25 });
  const expect = (a.l26 * O.share + b.l26 * N.share) / (a.l26 + b.l26);
  assert.ok(Math.abs(s - expect) < 0.003, `${s} vs ${expect}`);
});

test('no tax, or a changed value that matches no class: no split', () => {
  assert.equal(provShare({ l26: 0, v26: 1000, l25: 0 }), null);
  assert.equal(provShare({ l26: 3000, v26: 100000, l25: 2000 }), null);
});

test('a changed value that matches a class exactly still counts', () => {
  assert.equal(provShare({ l26: (C.total * 5e5) / 100, v26: 5e5, l25: 100 }), Math.round(C.share * 1e4) / 1e4);
});

test('a tiny vacant lot bill, rounded to the cent, still reads as its class', () => {
  assert.equal(provShare({ l26: 7.77, v26: 300, l25: 7.81 }, true), Math.round(V.share * 1e4) / 1e4);
});

test('an Uptown office paying the business improvement levy', async () => {
  const { BIA } = await import('./tax-split.mjs');
  assert.equal(BIA.total.toFixed(4), '4.6449');
  assert.equal(provShare({ l26: 2680771.52, v26: 57714000, l25: 2680771.52 * 1.3 }), Math.round(BIA.share * 1e4) / 1e4);
});
