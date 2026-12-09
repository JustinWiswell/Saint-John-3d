// Bulk transactions: several properties that sold on the same day for the same price.
// Service New Brunswick records a deal that covers several properties as one sale per
// property account (PAN), each carrying the deal's full price, so matching date + price
// across PANs finds the deal. Data: the GeoNB property assessment bulk download
// (Sales.tsv = PAN, date, price, back to 2009; Tombstone.tsv = PAN, address, taxing authority).
// Licence: Open Government Licence - New Brunswick. No owner names are included.
import { readZip } from './transit.mjs';

export const EVAN_URL = 'https://geonb.snb.ca/downloads/evan/geonb_evan_tsv.zip';
export const SAINT_JOHN_TA = '450';
// $1 (and other token amounts up to $100) are paperwork transfers, not prices.
export const NOMINAL = 100;
// Two properties at a round price far apart are most likely two separate sales that happened
// to match (two $250,000 houses on the same day), so those pairs need to be near each other.
export const PAIR_NEAR = 500; // metres
const ROUND = 5000;

export async function downloadEvan(url = EVAN_URL) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'saint-john-3d-build/0.1 (static site build, cached monthly)' },
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

/** Rows of a tab-separated file (header dropped). The files are Latin-1. */
export function parseTsv(buf) {
  const text = typeof buf === 'string' ? buf : buf.toString('latin1');
  return text.split(/\r?\n/).slice(1).filter((l) => l).map((l) => l.split('\t'));
}

/**
 * Find bulk deals.
 * sales: [{ n: PAN, t: 'YYYY-MM-DD', v: price }]
 * where(pan): [x, z] in metres for PANs on the map, else undefined
 * Returns { deals: [{ t, v, n: [pans] }], stats }.
 */
export function findBulkDeals(sales, where = () => undefined) {
  const stats = { sales: sales.length, nominal: 0, nominalWithRealSameDay: 0, nominalGroups: 0, pairsDropped: 0 };
  // $1 sales are left out. When a PAN has a $1 sale AND a real sale on the same day, the $1 row
  // is part of that same deal (the real row carries the price), so the deal is still found.
  const realDay = new Set();
  for (const s of sales) if (s.v > NOMINAL) realDay.add(`${s.n}|${s.t}`);
  const nominalByDay = new Map();
  const groups = new Map();
  for (const s of sales) {
    if (!(s.v > NOMINAL)) {
      stats.nominal++;
      if (realDay.has(`${s.n}|${s.t}`)) stats.nominalWithRealSameDay++;
      else {
        if (!nominalByDay.has(s.t)) nominalByDay.set(s.t, new Set());
        nominalByDay.get(s.t).add(s.n);
      }
      continue;
    }
    const k = `${s.t}|${s.v}`;
    if (!groups.has(k)) groups.set(k, new Set());
    groups.get(k).add(s.n);
  }
  for (const pans of nominalByDay.values()) if (pans.size > 1) stats.nominalGroups++;
  const deals = [];
  for (const [k, set] of groups) {
    if (set.size < 2) continue;
    const [t, v] = [k.slice(0, 10), Number(k.slice(11))];
    const n = [...set].sort();
    if (n.length === 2 && v % ROUND === 0) {
      const a = where(n[0]);
      const b = where(n[1]);
      if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) > PAIR_NEAR) { stats.pairsDropped++; continue; }
    }
    deals.push({ t, v, n });
  }
  deals.sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : b.n.length - a.n.length));
  stats.deals = deals.length;
  stats.pans = new Set(deals.flatMap((d) => d.n)).size;
  return { deals, stats };
}

/** Centre of each PAN on the map (lots by their outline, condo units by their point), metres. */
export function panPlaces(parcels) {
  const at = new Map();
  for (const p of parcels.parcels) {
    if (at.has(p.n)) continue;
    let x = 0; let y = 0; const k = p.p.length / 2;
    for (let i = 0; i < p.p.length; i += 2) { x += p.p[i]; y += p.p[i + 1]; }
    at.set(p.n, [x / k / 10, y / k / 10]);
  }
  for (const u of parcels.units) if (!at.has(u.n)) at.set(u.n, [u.c[0] / 10, u.c[1] / 10]);
  return at;
}

/** Build the app's bulk.json from the bulk download and the app's parcels. */
export function bulkFromEvan(files, parcels, ta = SAINT_JOHN_TA) {
  const addr = new Map();
  for (const r of parseTsv(files['Tombstone.tsv'])) if (r[2]?.trim() === ta) addr.set(r[0], (r[1] || '').trim());
  const sales = [];
  for (const r of parseTsv(files['Sales.tsv'])) {
    if (!addr.has(r[0])) continue;
    const v = Number(r[2]);
    if (r[1] && Number.isFinite(v)) sales.push({ n: r[0], t: r[1].slice(0, 10), v });
  }
  const at = panPlaces(parcels);
  const { deals, stats } = findBulkDeals(sales, (n) => at.get(n));
  const shown = deals.filter((d) => d.n.some((n) => at.has(n)));
  // addresses of the deal's properties that aren't on the map, so the card can still name them
  const off = {};
  for (const d of shown) for (const n of d.n) if (!at.has(n)) off[n] = addr.get(n) || '';
  stats.shown = shown.length;
  stats.lotsOnMap = new Set(shown.flatMap((d) => d.n.filter((n) => at.has(n)))).size;
  return {
    v: 1,
    generated: new Date().toISOString(),
    attribution: 'Property sales: Service New Brunswick. Contains information licensed under the Open Government Licence – New Brunswick',
    stats,
    deals: shown,
    off,
  };
}

export { readZip };
