// DP World Saint John's public vessel & berth schedule (the container terminal's own plan,
// about two weeks ahead): https://www.dpworld.com/en/ports-terminals/canada/saint-john/tools-resources/vessel-berth-schedule
// The table is drawn by the page's own script, so the live ships job opens the page in a
// headless browser every few hours and reads the table as a visitor would (never their back end).
// Personal, non-commercial use, credited to DP World (their terms, section 10).
//
//   node scripts/dpworld-schedule.mjs out.json     (needs Playwright: only in the Action)

import { writeFileSync } from 'node:fs';
import { atlanticWall } from './pilot-calls.mjs';

export const SCHEDULE_URL = 'https://www.dpworld.com/en/ports-terminals/canada/saint-john/tools-resources/vessel-berth-schedule';
const HOUR = 3600e3;
const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/** "Mon | 2026 Dec 7 | 0800" (Atlantic time) -> ms, every such date in a cell, in order. */
export function scheduleTimes(cell) {
  const out = [];
  for (const m of String(cell).matchAll(/(\d{4})\s+([A-Za-z]{3})\s+(\d{1,2})\s*\|\s*(\d{2}):?(\d{2})/g)) {
    const mo = MONTHS[m[2].toUpperCase()];
    if (mo != null) out.push(atlanticWall(+m[1], mo, +m[3], +m[4], +m[5]));
  }
  return out;
}

/**
 * Table rows (arrays of cell texts, header first) -> container calls at the DP World terminal.
 * The times cell holds the arrival (ETA, or ATA once in) then the departure (ETD, or ATD).
 */
export function callsFromTable(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const head = rows[0].map((h) => String(h).toUpperCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const iName = Math.max(0, col(/VESSEL/));
  const iTime = col(/ETA|ATA/);
  const iStatus = col(/STATUS/);
  const iVoy = col(/NUMBER|VOY/);
  const calls = [];
  for (const r of rows.slice(1)) {
    const name = String(r[iName] || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const times = scheduleTimes(iTime >= 0 ? r[iTime] : r.join(' '));
    if (!name || times.length < 2 || !(times[1] > times[0])) continue;
    // placeholder rows for a slot with no ship named yet ("CMA DUMMY", Dec 18): not a ship
    if (/\b(DUMMY|TBN|TBA|TBC|BLANK|OMIT|VOID)\b/.test(name)) continue;
    calls.push({
      name, arrive: times[0], depart: times[1],
      status: iStatus >= 0 ? String(r[iStatus] || '').trim() : '',
      voyage: iVoy >= 0 ? String(r[iVoy] || '').trim() : '',
      kind: 'container', berth: 'rodney', dpworld: true, how: 'DP World berth schedule',
    });
  }
  return calls;
}

/** Same ship? DP World shortens names ("CGM SURABAYA" for "CMA CGM SURABAYA"). */
export function sameShip(a, b) {
  const A = String(a).toUpperCase().trim();
  const B = String(b).toUpperCase().trim();
  if (!A || !B) return false;
  if (A === B || A.endsWith(` ${B}`) || B.endsWith(` ${A}`)) return true;
  const wa = A.split(/\s+/);
  const wb = B.split(/\s+/);
  const last = (w) => w.slice(-2).join(' ');
  return wa.length > 1 && wb.length > 1 && last(wa) === last(wb);
}

/**
 * DP World calls first for container ships. Where the pilot board has the same ship, its pilot
 * times are nearer and firmer: a booked pilot arrival or departure replaces the planned time.
 * Returns { calls: merged DP World calls, rest: pilot calls not matched }.
 */
export function mergeWithPilot(dpCalls, pilotCalls, now) {
  const rest = [...pilotCalls];
  const calls = dpCalls.filter((c) => c.depart > now - 6 * HOUR && c.arrive < now + 15 * 24 * HOUR).map((c) => {
    const i = rest.findIndex((p) => sameShip(p.name, c.name) && p.arrive < c.depart + 12 * HOUR && p.depart > c.arrive - 12 * HOUR);
    if (i < 0) return c;
    const p = rest.splice(i, 1)[0];
    return {
      ...c,
      name: p.name.length > c.name.length ? p.name : c.name, // the fuller name
      arrive: p.pilotArrival ? p.arrive : c.arrive,
      depart: p.open ? Math.max(c.depart, p.arrive + HOUR) : p.depart,
      pilot: true,
      how: `${c.how} + pilot board`,
    };
  });
  return { calls, rest };
}

async function main([out]) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(); // Playwright's own HeadlessChrome user agent: an honest automated visit
    await page.goto(SCHEDULE_URL, { waitUntil: 'networkidle', timeout: 60000 });
    // the table is filled in by the page's script; it may sit in a tab that isn't on screen
    const isIt = (x) => /VESSEL/i.test(x.textContent) && /ETA/i.test(x.textContent) && x.rows.length > 1;
    await page.waitForFunction(`[...document.querySelectorAll('table')].some(${isIt.toString()})`, null, { timeout: 45000 });
    const rows = await page.evaluate(`(() => {
      const t = [...document.querySelectorAll('table')].find(${isIt.toString()});
      return t ? [...t.rows].map((r) => [...r.cells].map((c) => (c.innerText || c.textContent).trim())) : null;
    })()`);
    if (!rows) throw new Error('schedule table not found');
    writeFileSync(out, JSON.stringify({ fetched: new Date().toISOString(), rows }));
    console.log(`DP World schedule: ${rows.length - 1} row(s).`);
  } finally {
    await browser.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.log(`DP World schedule not read: ${e.message}`); process.exit(0); });
}
