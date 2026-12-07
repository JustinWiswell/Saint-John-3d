// Plain-language facts for the ship card: what kind of ship it is, where it came from and where
// it is going. Live AIS ships use what they broadcast (destination, MMSI) plus where the free feed
// last heard them; AIS has no "last port" field, so "from" is where it was heard. Simulated ships
// get typical routes for their trade, clearly marked as examples.

/** Flag state from the first three digits of the MMSI (the maritime identification digits). */
const MID = {
  316: 'Canada', 303: 'USA (Alaska)', 338: 'USA', 366: 'USA', 367: 'USA', 368: 'USA', 369: 'USA',
  209: 'Cyprus', 210: 'Cyprus', 212: 'Cyprus', 215: 'Malta', 229: 'Malta', 248: 'Malta', 249: 'Malta', 256: 'Malta',
  218: 'Germany', 211: 'Germany', 219: 'Denmark', 220: 'Denmark', 230: 'Finland', 231: 'Faroe Islands',
  232: 'United Kingdom', 233: 'United Kingdom', 234: 'United Kingdom', 235: 'United Kingdom',
  236: 'Gibraltar', 244: 'Netherlands', 245: 'Netherlands', 246: 'Netherlands', 247: 'Italy',
  257: 'Norway', 258: 'Norway', 259: 'Norway', 265: 'Sweden', 266: 'Sweden', 255: 'Portugal (Madeira)',
  305: 'Antigua and Barbuda', 304: 'Antigua and Barbuda', 308: 'Bahamas', 309: 'Bahamas', 311: 'Bahamas',
  310: 'Bermuda', 319: 'Cayman Islands', 351: 'Panama', 352: 'Panama', 353: 'Panama', 354: 'Panama',
  355: 'Panama', 356: 'Panama', 357: 'Panama', 370: 'Panama', 371: 'Panama', 372: 'Panama', 373: 'Panama',
  374: 'Panama', 375: 'Saint Vincent', 376: 'Saint Vincent', 377: 'Saint Vincent',
  412: 'China', 413: 'China', 414: 'China', 431: 'Japan', 432: 'Japan', 440: 'South Korea', 441: 'South Korea',
  477: 'Hong Kong', 563: 'Singapore', 564: 'Singapore', 565: 'Singapore', 566: 'Singapore',
  538: 'Marshall Islands', 636: 'Liberia', 637: 'Liberia', 548: 'Philippines', 525: 'Indonesia',
};
export function flagOf(mmsi) {
  const s = String(mmsi || '');
  return s.length === 9 ? MID[s.slice(0, 3)] || '' : '';
}

/** Common UN/LOCODEs seen around the Bay of Fundy and Gulf of Maine. */
const LOCODE = {
  CASJB: 'Saint John, NB', CAHAL: 'Halifax, NS', CADIG: 'Digby, NS', CABEC: 'Bécancour, QC', CAMTR: 'Montréal, QC',
  CAQUE: 'Québec City, QC', CASYD: 'Sydney, NS', CAPHW: 'Port Hawkesbury, NS', CABAY: 'Bayside, NB',
  USEPM: 'Eastport, ME', USPWM: 'Portland, ME', USBOS: 'Boston, MA', USSEP: 'Searsport, ME',
  USBHB: 'Bar Harbor, ME', USNYC: 'New York', USPHL: 'Philadelphia, PA', USBAL: 'Baltimore, MD',
  USPSM: 'Portsmouth, NH', USNHV: 'New Haven, CT', USPVD: 'Providence, RI',
  NLRTM: 'Rotterdam', BEANR: 'Antwerp', DEHAM: 'Hamburg', GBLIV: 'Liverpool', IEDUB: 'Dublin', ISREY: 'Reykjavík',
  BRSSZ: 'Santos, Brazil', MXVER: 'Veracruz', DOCAU: 'Caucedo, Dominican Republic',
};
const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** An AIS destination as people would say it: 'CASJB' -> 'Saint John, NB'. Free text is tidied. */
export function portName(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const t = raw.toUpperCase();
  const code = t.replace(/[^A-Z]/g, '');
  if (LOCODE[code]) return LOCODE[code];
  // "CA SJB > US BOS" style: show the last leg
  const legs = t.split(/>|=>|->/).map((x) => x.trim()).filter(Boolean);
  if (legs.length > 1) return portName(legs[legs.length - 1]);
  if (/SAINT ?JOHN|\bST ?JOHN\b|\bSJB\b|\bSJNB\b/.test(t) && !/JOHNS|NEWFOUNDLAND/.test(t)) return 'Saint John, NB';
  return titleCase(raw);
}

/** Named sea areas to say roughly where a ship was heard. [name, lat, lon] */
const AREAS = [
  ['off Grand Manan', 44.7, -66.8], ['off Point Lepreau', 45.05, -66.45], ['in the Bay of Fundy off Digby', 44.75, -65.9],
  ['in the middle of the Bay of Fundy', 44.9, -66.1], ['in Passamaquoddy Bay', 45.05, -67.0],
  ['off Brier Island', 44.25, -66.4], ['off Yarmouth', 43.8, -66.4], ['in the Gulf of Maine', 43.9, -67.6],
  ['off Machias, Maine', 44.5, -67.3], ['in the Minas Basin approach', 45.25, -64.9], ['off Saint John', 45.18, -66.07],
];
export function areaName(lat, lon) {
  let best = null;
  let bd = Infinity;
  for (const [name, a, o] of AREAS) {
    const d = Math.hypot(lat - a, (lon - o) * Math.cos((a * Math.PI) / 180));
    if (d < bd) { bd = d; best = name; }
  }
  return best || 'in the Bay of Fundy';
}

/** Plain names for the ship kinds the map uses. */
const KIND = {
  container: 'Container ship', bulk: 'Bulk carrier (potash)', tanker: 'Tanker', cargo: 'General cargo ship',
  cruise: 'Cruise ship', tug: 'Harbour tug', ferry: 'Passenger and car ferry',
};
export const kindLabel = (kind) => KIND[kind] || 'Ship';

/** Typical routes per trade at Saint John, used as examples for simulated ships. */
const ROUTES = {
  container: [['Halifax, NS', 'Rotterdam'], ['Rotterdam', 'Halifax, NS'], ['Caucedo, Dominican Republic', 'Antwerp'], ['Antwerp', 'Caucedo, Dominican Republic']],
  bulk: [['Bayside, NB', 'Santos, Brazil'], ['at anchor in the Bay of Fundy', 'Santos, Brazil'], ['Antwerp', 'Santos, Brazil']],
  tanker: [['Rotterdam', 'Boston, MA'], ['West Africa', 'New York'], ['the North Sea', 'Boston, MA'], ['Saudi Arabia', 'New York']],
  cargo: [['Portland, ME', 'Halifax, NS'], ['Antwerp', 'Bécancour, QC'], ['Boston, MA', 'Reykjavík']],
  cruise: [['Bar Harbor, ME', 'Halifax, NS'], ['Boston, MA', 'Halifax, NS'], ['Halifax, NS', 'Portland, ME']],
};
export function exampleRoute(kind, k = 0) {
  const list = ROUTES[kind];
  if (!list) return null;
  return list[((k % list.length) + list.length) % list.length];
}

/**
 * Rows for the card: [label, value] pairs.
 * call: the schedule call (live AIS, published cruise call, or simulated); fmtWhen(ms) -> '5:04 p.m.'.
 */
// Where the live and published calls come from: the Source row links to each page.
export const SOURCES = {
  report: { text: 'Port Saint John daily report', href: 'https://www.sjport.com/daily-vessel-report' },
  dpworld: { text: 'DP World schedule', href: 'https://www.dpworld.com/en/ports-terminals/canada/saint-john/tools-resources/vessel-berth-schedule' },
  pilot: { text: 'Pilot board', href: 'https://www.atlanticpilotage.com/operations/current-assignments' },
  ais: { text: 'Open Waters AIS', href: 'https://openwaters.io/ais' },
  cruise: { text: 'Port cruise schedule', href: 'https://www.sjport.com/cruise-schedule' },
};

export function shipFacts(call, kind, berthName, fmtWhen) {
  const rows = [];
  if (call?.live && !call.mmsi) {
    // from the port's report, DP World's schedule or the pilot board (no AIS)
    rows.push(['Type', kindLabel(call.kind || kind)]);
    rows.push(['Size', call.size ? sizeText(call.size, call.grt) : NA]);
    rows.push(['From', NA]);
    rows.push(['Next', NA]);
    if (call.cargo) rows.push(['Cargo', call.cargo.replace(/ (from|for|to and from) Foreign Ports/i, '')]);
    rows.push(['Source', [call.report && SOURCES.report, call.dpworld && SOURCES.dpworld, call.pilot && SOURCES.pilot].filter(Boolean)]);
    if (berthName) rows.push(['Berth', call.pilot && call.where && !call.report ? `${berthName} (pilot board: ${call.where})` : berthName]);
    return rows;
  }
  if (call?.live) {
    const flag = flagOf(call.mmsi);
    rows.push(['Type', `${kindLabel(call.kind || kind)}${flag ? ` · ${flag} flag` : ''}`]);
    const heard = call.heardAt ? `heard ${areaName(call.heardAt[0], call.heardAt[1])}` : 'heard in the Bay of Fundy';
    rows.push(['From', `Open sea: ${heard}${call.heard && fmtWhen ? ` at ${fmtWhen(Date.parse(call.heard))}` : ''} (AIS doesn't say its last port)`]);
    const to = portName(call.dest);
    rows.push(['To', `${to || 'Saint John, NB'}${call.dest ? ` (its AIS says "${call.dest}")` : ''} · ${berthName} (berth is a guess)`]);
    rows.push(['Next', NA]);
    rows.push(['Size', call.size ? sizeText(call.size, call.grt) : NA]);
    rows.push(['Source', [SOURCES.ais]]);
    return rows;
  }
  if (call?.real) {
    rows.push(['Type', `${kindLabel(kind)}${call.line ? ` · ${call.line}` : ''}`]);
    if (call.pax) rows.push(['Passengers', call.pax.toLocaleString('en-CA')]);
    rows.push(['From', NA]);
    rows.push(['Next', NA]);
    rows.push(['Source', [SOURCES.cruise]]);
    rows.push(['Berth', berthName]);
    return rows;
  }
  rows.push(['Type', `${kindLabel(kind)} (simulated)`]);
  rows.push(['From', NA]);
  rows.push(['Next', NA]);
  if (berthName) rows.push(['Berth', berthName]);
  return rows;
}

// Typical length and beam for a gross tonnage (log-interpolated), from common ship classes:
// e.g. a 4,600 TEU Panamax box ship is about 49,000 GT, 260-290 m long, 32 m wide.
const BY_GT = {
  container: [[5000, 110, 18], [10000, 140, 22], [20000, 175, 27], [30000, 210, 30], [50000, 270, 32], [75000, 300, 40], [100000, 335, 46], [150000, 366, 51]],
  tanker: [[2000, 85, 14], [5000, 110, 17], [10000, 135, 22], [30000, 185, 32], [60000, 245, 42], [80000, 274, 48]],
  cargo: [[2000, 85, 13], [5000, 115, 18], [10000, 140, 22], [20000, 180, 28], [35000, 200, 32], [45000, 230, 32], [80000, 290, 45]],
};

function fromTonnage(gt, kind) {
  const t = BY_GT[kind === 'bulk' ? 'cargo' : kind] || BY_GT.cargo;
  const x = Math.log(gt);
  if (gt <= t[0][0]) return { length: t[0][1], beam: t[0][2] };
  for (let i = 1; i < t.length; i++) {
    if (gt <= t[i][0]) {
      const u = (x - Math.log(t[i - 1][0])) / (Math.log(t[i][0]) - Math.log(t[i - 1][0]));
      return { length: Math.round(t[i - 1][1] + (t[i][1] - t[i - 1][1]) * u), beam: Math.round(t[i - 1][2] + (t[i][2] - t[i - 1][2]) * u) };
    }
  }
  const z = t[t.length - 1];
  return { length: z[1], beam: z[2] };
}

/**
 * How big to draw a ship: its real length and beam where we know them (the table in
 * traffic.config.json, matched by name), else estimated from the gross tonnage on the pilot
 * board, else the model's default for its type.
 * -> { length, beam, from: 'known' | 'tonnage' | 'default' }
 */
export function shipSize(call, kind, known = {}, fallback = {}) {
  const name = String(call?.ship || call?.name || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (name) {
    for (const [k, v] of Object.entries(known)) {
      if (k === 'comment') continue;
      // "CGM SURABAYA" on one list is "CMA CGM SURABAYA" on another; voyage numbers trail some names
      if (name === k || name.includes(k) || k.includes(name.replace(/ \d+[A-Z]?$/, ''))) {
        if (v.length && v.beam) return { length: v.length, beam: v.beam, from: 'known' };
      }
    }
  }
  if (call?.grt > 500) return { ...fromTonnage(call.grt, call.kind || kind), from: 'tonnage' };
  return { length: fallback.length || 200, beam: fallback.beam || 30, from: 'default' };
}

const NA = 'Not available'; // cards say so rather than make something up

function sizeText(z, grt) {
  if (z.from === 'default') return NA;
  const how = z.from === 'known' ? '' : z.from === 'tonnage' ? ` (estimated from ${Math.round(grt).toLocaleString('en-CA')} gross tons)` : ' (model default)';
  return `${z.length} m long, ${z.beam} m wide${how}`;
}
