import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBulkDeals, bulkFromEvan } from './bulk-sales.mjs';

const s = (n, t, v) => ({ n, t, v });

test('same day, same price across accounts is one bulk deal', () => {
  const { deals } = findBulkDeals([
    s('A', '2026-03-16', 22000000), s('B', '2026-03-16', 22000000), s('C', '2026-03-16', 22000000),
    s('D', '2026-03-16', 310000), // same day, different price: not in it
    s('E', '2026-03-17', 22000000), // same price, next day: not in it
  ]);
  assert.deepEqual(deals, [{ t: '2026-03-16', v: 22000000, n: ['A', 'B', 'C'] }]);
});

test('$1 sales never make a deal on their own; a $1 row beside a real sale of the same account that day is part of it', () => {
  const { deals, stats } = findBulkDeals([
    s('A', '2024-03-21', 1), s('B', '2024-03-21', 1), s('C', '2024-03-21', 1),
    s('D', '2020-01-02', 1), s('D', '2020-01-02', 450000), s('E', '2020-01-02', 450000),
  ], () => [0, 0]);
  assert.deepEqual(deals, [{ t: '2020-01-02', v: 450000, n: ['D', 'E'] }]);
  assert.equal(stats.nominal, 4);
  assert.equal(stats.nominalWithRealSameDay, 1);
  assert.equal(stats.nominalGroups, 1);
});

test('two properties at a round price need to be near each other; odd prices or 3+ properties do not', () => {
  const at = { A: [0, 0], B: [5000, 0], C: [0, 0], D: [100, 0] };
  const { deals } = findBulkDeals([
    s('A', '2024-06-21', 230000), s('B', '2024-06-21', 230000), // far apart, round: two separate sales
    s('C', '2026-06-23', 217500), s('D', '2026-06-23', 217500), // neighbours: kept
    s('A', '2022-02-08', 110004386), s('B', '2022-02-08', 110004386), // odd price: kept even far apart
  ], (n) => at[n]);
  assert.deepEqual(deals.map((d) => d.t), ['2026-06-23', '2022-02-08']);
});

test('reads the GeoNB files: Saint John accounts only, off-map addresses kept', () => {
  const files = {
    'Tombstone.tsv': Buffer.from('PAN\tLoc\tTACD\tDesc\n01\t1 KING ST\t450\tx\n02\t3 KING ST\t450\tx\n03\tRTE 1\t141\tx\n', 'latin1'),
    'Sales.tsv': Buffer.from('PAN\tDate\tValue\n01\t2025-01-02\t1852005\n02\t2025-01-02\t1852005\n03\t2025-01-02\t1852005\n', 'latin1'),
  };
  const parcels = { parcels: [{ n: '01', p: [0, 0, 100, 0, 100, 100] }], units: [] };
  const out = bulkFromEvan(files, parcels);
  assert.deepEqual(out.deals, [{ t: '2025-01-02', v: 1852005, n: ['01', '02'] }]);
  assert.deepEqual(out.off, { '02': '3 KING ST' });
});
