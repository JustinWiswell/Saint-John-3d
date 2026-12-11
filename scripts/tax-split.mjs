// Who gets each Saint John property's tax: the City or the Province.
//
// A New Brunswick tax bill is the taxable value times a city rate plus provincial rates, and the
// rates depend on the property's class. The open data gives each account's levy and value but not
// its class, so the class is read from the bill itself:
//  - this year's levy / last year's levy (k): 2026 taxable values were frozen at 2025 values, so k
//    is just the ratio of the two years' rates, which is different for each class (see CLASSES).
//    A mix of classes (a house with a rented flat, a shop with flats above) lands in between.
//  - levy / value (r) tells vacant land apart from commercial (almost the same k) and checks
//    accounts whose taxable value changed (sale, new building), when it matches a class exactly.
// Accounts that fit neither are left out (no made-up split).
//
// Rates per $100 of taxable value (2026; 2025 in brackets), from:
//  - City of Saint John: residential $1.535 ($1.55), non-residential 1.7 x = $2.6095 ($2.635)
//    https://saintjohn.ca/en/city-hall/city-corporation/rates-and-finances/property-tax
//  - Real Property Tax Act (https://laws.gnb.ca/en/document/cs/r-2): provincial residential $0.5617
//    (s.5(1.0901)(a); owner-occupied homes get a credit that brings it to $0), "residential other"
//    $1.0345 (vacant building lots, separate garages etc., s.5(1.0901)(b)), non-residential $1.8560
//    (s.5(1.091)), and $0.0194 on all property (s.5(2.02), the provincial cost of assessment).
//  - Residential tenancy administration fee (Residential Tenancies Act s.8.2, provincial, on every
//    non-owner-occupied home): rate set by regulation; read from the bills as $0.0486 ($0.0484).
// Each class's total matches the most common levy/value in Saint John's 2026 and 2025 data to the
// cent (e.g. 965 homes at exactly 1.5545, 383 rentals at 2.1647, 142 commercial at 4.4849).
export const CLASSES = {
  // city, province (2026); total 2025
  O: { label: 'Residential, owner-occupied', city: 1.535, prov: 0.0194, total25: 1.55 + 0.0194 },
  N: { label: 'Residential, not owner-occupied', city: 1.535, prov: 0.5617 + 0.0194 + 0.0486, total25: 1.55 + 0.5617 + 0.0194 + 0.0484 },
  V: { label: 'Residential other (e.g. vacant lot)', city: 1.535, prov: 1.0345 + 0.0194, total25: 1.55 + 1.0345 + 0.0194 },
  C: { label: 'Non-residential', city: 2.6095, prov: 1.856 + 0.0194, total25: 2.635 + 1.856 + 0.0194 },
};
// Uptown business improvement area: non-residential plus a local BIA levy of $0.16 (read from the
// bills: 27 Uptown accounts at exactly 4.6449). The levy is local (collected by the City for the
// BIA), so it counts as city money. Only matched exactly (its 2025 rate isn't known).
export const BIA = { label: 'Non-residential, Uptown business improvement area', city: 2.6095 + 0.16, prov: 1.856 + 0.0194 };
BIA.total = BIA.city + BIA.prov;
BIA.share = BIA.prov / BIA.total;
for (const c of Object.values(CLASSES)) {
  c.total = c.city + c.prov;
  c.k = c.total / c.total25; // this year's levy over last year's, for a frozen value
  c.share = c.prov / c.total; // the province's share of the bill
}

const K_TOL = 0.00012; // how far k may sit outside the class range (levies are rounded to the cent)
const R_TOL = 0.0008; // how close levy/value must be to a class total to count as that class

/**
 * Province's share (0..1) of one account's 2026 tax, or null if it can't be told.
 * a: { l26, v26, l25 } levies and assessed values; vacant: true if described as vacant land.
 */
export function provShare({ l26, v26, l25 }, vacant = false) {
  const { O, N, V, C } = CLASSES;
  if (!(l26 > 0)) return null;
  const r = v26 > 0 ? (l26 / v26) * 100 : NaN;
  const rTol = R_TOL + 0.5 / v26; // the levy is rounded to the cent
  // "other" class: vacant land or commercial (near the same k; r or the description tells them apart)
  const other = Math.abs(r - V.total) < rTol || (r < V.total && vacant) ? V : C;
  const k = l25 > 0 ? l26 / l25 : NaN;
  // small bills: rounding each levy to the cent moves k a little more
  const tol = K_TOL + 0.006 * (1 / l25 + 1 / l26);
  if (k > O.k - tol && k < other.k + tol) {
    // a mix of two classes on either side of k; weights are shares of the 2026 levy
    const pair = k <= N.k ? [O, N] : [N, other];
    const [a, b] = pair;
    // 1/k = wa/ka + wb/kb (levy-weighted)
    let wb = (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
    wb = Math.min(1, Math.max(0, wb));
    return round((1 - wb) * a.share + wb * b.share);
  }
  // taxable value changed since last year (or no bill last year): only an exact class match counts
  for (const c of [O, N, V, C, BIA]) if (Math.abs(r - c.total) < rTol) return round(c.share);
  return null;
}

const round = (v) => Math.round(v * 10000) / 10000;

/**
 * Province's share for every Saint John account, from the GeoNB bulk download's files.
 * files: { 'Tombstone.tsv', 'Assessment.tsv' } buffers; isVacant(desc) -> bool.
 */
export function taxSplitFromEvan(files, parseTsv, isVacant, ta = '450') {
  const desc = new Map();
  for (const r of parseTsv(files['Tombstone.tsv'])) if (r[2]?.trim() === ta) desc.set(r[0], r[3] || '');
  const acc = new Map();
  for (const r of parseTsv(files['Assessment.tsv'])) {
    if (!desc.has(r[0])) continue;
    if (r[1] !== '2026' && r[1] !== '2025') continue;
    if (!acc.has(r[0])) acc.set(r[0], {});
    const a = acc.get(r[0]);
    if (r[1] === '2026') { a.v26 = Number(r[2]); a.l26 = Number(r[3]); } else { a.l25 = Number(r[3]); }
  }
  const pans = {};
  const stats = { accounts: 0, split: 0, unknown: 0, taxTotal: 0, taxSplit: 0, provTotal: 0 };
  for (const [pan, a] of acc) {
    if (!(a.l26 > 0)) continue;
    stats.accounts++;
    stats.taxTotal += a.l26;
    const s = provShare(a, isVacant(desc.get(pan)));
    if (s == null) { stats.unknown++; continue; }
    pans[pan] = s;
    stats.split++;
    stats.taxSplit += a.l26;
    stats.provTotal += a.l26 * s;
  }
  for (const k of ['taxTotal', 'taxSplit', 'provTotal']) stats[k] = Math.round(stats[k]);
  return {
    v: 1,
    year: 2026,
    rates: Object.fromEntries(Object.entries({ ...CLASSES, B: BIA }).map(([k, c]) => [k, { label: c.label, city: c.city, prov: round(c.prov) }])),
    attribution: 'Tax levies: Service New Brunswick (GeoNB Open Data Licence). Split from City of Saint John and Real Property Tax Act rates.',
    stats,
    pans,
  };
}
