// Port Saint John's public Daily Vessel Report (https://www.sjport.com/daily-vessel-report):
// every ship in port now (berth, agent, arrival date, cargo) and every ship expected (berth,
// ETA date, cargo). It has dates but no times and no departures, so it says who is here and
// where; the pilot board and DP World's schedule supply the times. The tables are drawn by the
// page's script, so the live ships job opens it in a headless browser every few hours.
//
//   node scripts/port-report.mjs out.json     (needs Playwright: only in the Action)

import { writeFileSync } from 'node:fs';
import { atlanticWall, berthFromText } from './pilot-calls.mjs';
import { sameShip } from './dpworld-schedule.mjs';

export const REPORT_URL = 'https://www.sjport.com/daily-vessel-report';
const HOUR = 3600e3;
const DWELL_H = { container: 16, tanker: 30, bulk: 40, cargo: 40 };

/** Cargo activity text -> our ship type. */
export function kindFromCargo(text) {
  const t = String(text || '').toUpperCase();
  if (/CONTAINER/.test(t)) return 'container';
  if (/CRUDE|PETROLEUM|OIL|LNG|GAS|ASPHALT|CHEMICAL|FUEL/.test(t)) return 'tanker';
  if (/POTASH|SALT|BULK|COAL|GRAIN|AGGREGATE|SCRAP|GYPSUM/.test(t)) return 'bulk';
  return 'cargo';
}

/** "2026-12-07" at 8 a.m. Atlantic (the report gives dates only). */
function dayAt(date, hour = 8) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date).trim());
  return m ? atlanticWall(+m[1], +m[2] - 1, +m[3], hour, 0) : NaN;
}

/** Table (header row first) -> objects keyed by the header names. */
function records(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const head = rows[0].map((h) => String(h).toUpperCase().trim());
  const at = (re) => head.findIndex((h) => re.test(h));
  const ix = { name: at(/VESSEL/), line: at(/LINE/), berth: at(/BERTH/), agent: at(/AGENT/), date: at(/ARRIVAL|ETA/), cargo: at(/CARGO/) };
  return rows.slice(1).map((r) => Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? String(r[i] ?? '').trim() : ''])))
    .filter((r) => r.name);
}

/**
 * The report -> calls. In-port ships stay until they drop off the report (checked every few
 * hours; the pilot board gives the real sailing time when there is one). Anchorage and Canaport
 * ships are left off the map. mapping: berth text -> our berth id (traffic.config.json).
 */
export function callsFromReport(report, now, mapping = {}) {
  if (!report) return [];
  const out = [];
  const add = (r, inPort) => {
    const kind = kindFromCargo(r.cargo);
    const berth = berthFromText(r.berth, mapping);
    if (berth === 'skip' || berth === 'anchor') return;
    let arrive = dayAt(r.date);
    if (!Number.isFinite(arrive)) return;
    const eta = arrive;
    let depart;
    if (inPort) {
      arrive = Math.min(arrive, now - HOUR);
      depart = Math.max(now + 3 * HOUR, arrive + 6 * HOUR); // still here: keep it until the next check
    } else {
      if (arrive < now + HOUR) arrive = now + HOUR; // due today (or late): not in yet
      depart = arrive + DWELL_H[kind] * HOUR;
    }
    out.push({
      name: r.name.toUpperCase(), kind, berth, where: r.berth, line: r.line, agent: r.agent, cargo: r.cargo,
      arrive, depart, eta, open: inPort, report: true, how: inPort ? 'Port Saint John daily report: in port' : 'Port Saint John daily report: expected',
    });
  };
  for (const r of records(report.current)) add(r, true);
  for (const r of records(report.expected)) if (!out.some((c) => sameShip(c.name, r.name))) add(r, false);
  return out;
}

/**
 * Report calls give who and where; DP World's schedule gives container times. A DP World call
 * for a ship on the report keeps the report's berth and cargo, with DP World's times.
 */
export function mergeReport(reportCalls, dpCalls) {
  const rest = [...dpCalls];
  const calls = reportCalls.map((c) => {
    const i = rest.findIndex((d) => sameShip(d.name, c.name) && Math.abs(d.arrive - c.arrive) < 3 * 24 * HOUR);
    if (i < 0) return c;
    const d = rest.splice(i, 1)[0];
    return { ...c, arrive: c.open ? Math.min(c.arrive, d.arrive) : d.arrive, depart: d.depart, dpworld: true, status: d.status, voyage: d.voyage, open: false };
  });
  return [...calls, ...rest];
}

async function main([out]) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(REPORT_URL, { waitUntil: 'networkidle', timeout: 60000 });
    const isIt = (x) => /VESSEL NAME/i.test(x.textContent) && x.rows.length > 1;
    await page.waitForFunction(`[...document.querySelectorAll('table')].some(${isIt.toString()})`, null, { timeout: 45000 });
    const tables = await page.evaluate(`[...document.querySelectorAll('table')].filter(${isIt.toString()}).map((t) => {
      let el = t; let title = '';
      for (let k = 0; k < 6 && el && !title; k++, el = el.parentElement) {
        const m = /(CURRENT|EXPECTED)[A-Z ]*IN PORT/i.exec(el.textContent || '');
        if (m) title = m[1].toUpperCase();
      }
      const rows = [...t.rows].map((r) => [...r.cells].map((c) => (c.innerText || c.textContent).trim()))
        .filter((r) => r.length > 2);
      return { title, rows };
    })`);
    const pick = (word, i) => (tables.find((t) => t.title === word) || tables[i])?.rows || null;
    const report = { fetched: new Date().toISOString(), current: pick('CURRENT', 0), expected: pick('EXPECTED', 1) };
    if (!report.current) throw new Error('report tables not found');
    writeFileSync(out, JSON.stringify(report));
    console.log(`Port daily report: ${report.current.length - 1} in port, ${(report.expected?.length || 1) - 1} expected.`);
  } finally {
    await browser.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.log(`Port daily report not read: ${e.message}`); process.exit(0); });
}
