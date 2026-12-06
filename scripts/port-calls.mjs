/**
 * Real ship calls from a public schedule (the port's cruise schedule, kept as a CSV in the repo).
 * Lines starting with # are notes; the first other line is the header.
 */
export function parseCallsCsv(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!lines.length) return [];
  const head = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((l) => {
    const cells = l.split(',').map((c) => c.trim());
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  });
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{1,2}:\d{2}$/;
const stamp = (d, t) => `${d}T${t.padStart(5, '0')}`;

/**
 * Rows -> calls at our berths: { b: berth id, ship, line, pax, a: arrive, d: depart, kind }.
 * Times stay as local wall-clock strings ("2026-09-02T07:00"); the app reads them in local time.
 * Returns { calls, problems }.
 */
export function callsFromRows(rows, cfg, berthIds) {
  const calls = [];
  const problems = [];
  for (const r of rows) {
    const b = cfg.berths?.[r.berth];
    if (!b || !berthIds.has(b)) { problems.push(`${r.ship}: unknown berth ${r.berth}`); continue; }
    if (!DATE.test(r.arrive_date) || !DATE.test(r.depart_date) || !TIME.test(r.arrive) || !TIME.test(r.depart)) {
      problems.push(`${r.ship}: bad date or time`);
      continue;
    }
    const a = stamp(r.arrive_date, r.arrive);
    const d = stamp(r.depart_date, r.depart);
    if (d <= a) { problems.push(`${r.ship} ${a}: leaves before it arrives`); continue; }
    calls.push({ b, ship: r.ship, line: r.line || '', pax: Number(r.pax) || 0, a, d, kind: cfg.kind || 'cruise' });
  }
  calls.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : 0));
  return { calls, problems };
}
