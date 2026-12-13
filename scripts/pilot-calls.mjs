// Real Saint John ship movements from the Atlantic Pilotage Authority's public
// "Current Assignments" page (https://www.atlanticpilotage.com/operations/current-assignments/).
// Every large ship needs a pilot to come in, leave or shift berth, so each one shows up there
// with its berth and time a few hours ahead. A job disappears once it's done, so the live ships
// job remembers them (in ships.json) and pairs each arrival with the later departure.
//
// Read once every 15 minutes by .github/workflows/live-ships.yml: a public page, read
// politely, for a free personal map. If the page can't be read, the last known jobs are kept.

export const PAGE = 'https://www.atlanticpilotage.com/operations/current-assignments/';
const HOUR = 3600e3;
const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

const text = (html) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").trim();

/** "07-Dec-26 06:00" in Atlantic time (with daylight saving) -> ms since 1970. */
export function atlanticTime(s) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})\s+(\d{1,2}):(\d{2})$/.exec(String(s).trim());
  if (!m) return NaN;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const mo = MONTHS[m[2].toUpperCase()];
  if (mo == null) return NaN;
  return atlanticWall(y, mo, +m[1], +m[4], +m[5]);
}

/** A wall-clock time in Saint John (Atlantic, with daylight saving) -> ms since 1970. */
export function atlanticWall(y, mo, d, h, mi) {
  const wall = Date.UTC(y, mo, d, h, mi);
  // find the UTC moment whose Moncton wall-clock time is `wall` (offset is -4 h or -3 h)
  for (const off of [4, 3]) {
    const t = wall + off * HOUR;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Moncton', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    if (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) === wall) return t;
  }
  return wall + 4 * HOUR;
}

/** The Saint John table -> [{ move: 'arrival'|'departure'|'move', name, where, grt, time, status }]. */
export function parseAssignments(html, region = 'Saint John') {
  const start = html.indexOf(`<h2>${region}</h2>`);
  if (start < 0) return null; // page layout changed: caller keeps what it had
  const end = html.indexOf('<h2>', start + 10);
  const section = html.slice(start, end < 0 ? undefined : end);
  const jobs = [];
  for (const row of section.match(/<tr>[\s\S]*?<\/tr>/g) || []) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    if (cells.length < 5) continue;
    const icon = cells[0];
    const move = /in_port/.test(icon) ? 'arrival' : /out_port/.test(icon) ? 'departure' : /move_port/.test(icon) ? 'move' : null;
    const [name, ...rest] = text(cells[1]).split('\n').map((x) => x.trim()).filter(Boolean);
    const time = atlanticTime(text(cells[3]));
    const st = /\/f\.gif/.test(cells[4]) ? 'firmed' : /\/t\.gif/.test(cells[4]) ? 'tentative' : /\/e\.gif/.test(cells[4]) ? 'estimate' : /\/w\.gif/.test(cells[4]) ? 'weather' : '';
    if (!move || !name || !Number.isFinite(time)) continue;
    const job = { move, name: name.toUpperCase(), where: rest.join(' '), grt: +text(cells[2]) || null, time, status: st };
    jobs.push({ ...job, move: moveOf(job) });
  }
  return jobs;
}

/**
 * Which way a job really goes. The route text wins over the row's icon: the board listed
 * LIVORNO EXPRESS "Berth 8 to Sea" with the arrival icon (Dec 12), which made a second stay
 * out of its sailing and put the ship at the other container berth for its last hours.
 */
export function moveOf(j) {
  const w = String(j.where || '').trim();
  if (/\bto\s+sea$/i.test(w)) return 'departure';
  if (/^sea\s+to\b/i.test(w)) return 'arrival';
  return j.move;
}

/** Remember jobs: same ship + same kind of move within 12 h = the same job (times get updated). */
export function rememberJobs(prev = [], seen = [], now = Date.now()) {
  const out = prev.map((j) => ({ ...j, move: moveOf(j) }));
  for (const j of seen) {
    const same = out.find((o) => o.name === j.name && o.move === j.move && Math.abs(o.time - j.time) < 12 * HOUR);
    if (same) Object.assign(same, j, { lastSeen: now });
    else out.push({ ...j, firstSeen: now, lastSeen: now });
  }
  return out.filter((j) => j.time > now - 8 * 24 * HOUR);
}

/** The berth end of a job's route text: "Berth 8 to sea" -> "Berth 8" (departure), "Sea to Berth 8" -> "Berth 8". */
export function berthEnd(j) {
  const parts = String(j.where || '').split(/\s+to\s+/i);
  return (j.move === 'departure' ? parts[0] : parts[parts.length - 1]).trim();
}

const CONTAINER_LINES = /^(CMA CGM|MSC |MAERSK|HAPAG|ZIM |ONE |EVER |COSCO|OOCL|HMM |YM |WAN HAI|SEALAND|NILEDUTCH|TROPIC|EIMSKIP|NEXOE|ICELANDIC)/;

/** Which of our berths a pilot job's "where" text points at (null if we can't tell). */
export function berthFromText(where, mapping = {}) {
  const w = String(where || '').toUpperCase();
  for (const [pattern, id] of Object.entries(mapping)) if (pattern !== 'comment' && new RegExp(pattern, 'i').test(w)) return id;
  return null;
}

/**
 * Remembered jobs -> calls. Each arrival pairs with the next departure of the same ship.
 * A ship with no departure booked yet stays in port (at least 3 h past now, at most `maxDays`).
 * A departure with no arrival seen (it came in before we started watching) = in port until then.
 * kinds: name -> 'cargo'|'tanker'|... from the AIS memory, when the same ship was heard there.
 */
export function callsFromJobs(jobs, now, { mapping = {}, kinds = {}, maxDays = 5, isContainer = () => false } = {}) {
  const byShip = new Map();
  for (const j of [...jobs].sort((a, b) => a.time - b.time)) {
    if (!byShip.has(j.name)) byShip.set(j.name, []);
    byShip.get(j.name).push({ ...j, move: moveOf(j) });
  }
  const calls = [];
  for (const [name, list] of byShip) {
    let open = null; // the stay we're in: { arrive, where, status }
    let last = null; // the stay that ended at the last departure, if nothing came in since
    const close = (depart, how) => {
      if (open) { last = { ...open, depart, how }; calls.push(last); }
      open = null;
    };
    for (const j of list) {
      if (j.move === 'arrival') {
        close(j.time, 'pilot board'); // (shouldn't happen: an arrival while already in)
        last = null;
        open = { name, arrive: j.time + 1.5 * HOUR, where: berthEnd(j), status: j.status, pilotArrival: j.time };
      } else if (j.move === 'departure') {
        // a second sailing with no arrival in between = the sailing was put back: one stay, the
        // later time (not a new stay, which could land at another berth)
        if (!open && last && j.time - last.depart < 36 * HOUR) { last.depart = j.time; continue; }
        if (!open) open = { name, arrive: Math.min(now - HOUR, j.time - 12 * HOUR), where: berthEnd(j), status: j.status, before: true };
        close(j.time, 'pilot board');
      } else if (j.move === 'move') {
        const from = open || { name, arrive: Math.min(now - HOUR, j.time - 12 * HOUR), where: String(j.where).split(/\s+to\s+/i)[0], before: true };
        open = from;
        close(j.time, 'pilot board');
        last = null;
        open = { name, arrive: j.time + HOUR, where: berthEnd(j), status: j.status, shifted: true };
      }
    }
    if (open) {
      // no departure booked yet: still alongside
      const depart = Math.min(open.arrive + maxDays * 24 * HOUR, Math.max(now + 3 * HOUR, open.arrive + 12 * HOUR));
      calls.push({ ...open, depart, how: 'pilot board', open: true });
    }
  }
  return calls
    .filter((c) => c.depart > now - 6 * HOUR && c.arrive < now + 36 * HOUR && c.depart > c.arrive)
    .map((c) => {
      const berth = berthFromText(c.where, mapping);
      // AIS types say only "cargo" for a box ship, so the container terminal's own list (or a
      // pilot job to its berth) wins over the AIS type (LIVORNO EXPRESS, Dec 11)
      const box = /^rodney/.test(berth || '') || isContainer(c.name) || CONTAINER_LINES.test(c.name);
      const kind = box ? 'container' : kinds[c.name] || null;
      return { ...c, berth, kind: kind || 'cargo', pilot: true };
    });
}
