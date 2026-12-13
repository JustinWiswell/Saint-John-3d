// Saint John development projects: a public Google Sheet that Justin and friends keep
// ("Saint John development pipeline"). Run once a day by .github/workflows/projects.yml, which
// puts the result on the site as live/projects.json, so the app never reaches Google itself
// (work networks block other sites). Only what the sheet says is kept: an empty cell stays empty.
//
//   node scripts/projects.mjs out/projects.json [previous.json]
//
// If the download fails or looks wrong (no Project column, no rows), the previous copy is kept.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const SHEET_ID = '1va7Y56RcvlqrSRTtXBipP8T_eGlPyBHfpcI-QaAv0h0';
export const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/htmlview#gid=0`;
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=0`;

/** Rows of a CSV text (quoted cells, "" inside quotes, newlines inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = []; let cell = ''; let q = false;
  text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// The sheet's columns, by header name (any case/spacing). An "Address" column, if a friend adds
// one, is used to place a project on the map instead of reading the address from its name. Other columns a friend adds are kept
// under "more" with their own header, so they still show on the card.
const KNOWN = { neighbourhood: 'nb', neighborhood: 'nb', project: 'name', address: 'addr', status: 'status', units: 'units', 'first listed': 'listed', notes: 'notes' };

/** The sheet's rows as projects. */
export function toProjects(rows) {
  const head = (rows[0] || []).map((h) => h.trim());
  const keys = head.map((h) => KNOWN[h.toLowerCase().replace(/\s+/g, ' ')] || null);
  if (!keys.includes('name')) throw new Error(`no Project column in the sheet (headers: ${head.join(', ')})`);
  const out = [];
  for (const r of rows.slice(1)) {
    const p = {};
    const more = [];
    head.forEach((h, i) => {
      const v = (r[i] ?? '').trim();
      if (!v) return;
      if (keys[i]) p[keys[i]] = v;
      else if (h) more.push([h, v]);
    });
    if (!p.name) continue;
    if (p.units != null) {
      const n = Number(p.units.replace(/[,\s]/g, ''));
      if (Number.isFinite(n)) p.units = n;
    }
    if (more.length) p.more = more;
    out.push(p);
  }
  return out;
}

async function main() {
  const [outPath, prevPath] = process.argv.slice(2);
  let prev = null;
  try { prev = JSON.parse(readFileSync(prevPath, 'utf8')); } catch { /* none yet */ }
  mkdirSync(dirname(outPath), { recursive: true });
  try {
    const res = await fetch(CSV_URL, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (/^\s*</.test(text)) throw new Error('got a web page, not the sheet (is it still shared publicly?)');
    const projects = toProjects(parseCsv(text));
    if (!projects.length) throw new Error('the sheet has no projects');
    const data = { generated: new Date().toISOString(), source: SHEET_URL, projects };
    writeFileSync(outPath, JSON.stringify(data));
    console.log(`${projects.length} projects`);
    const counts = {};
    for (const p of projects) counts[p.status || '(no status)'] = (counts[p.status || '(no status)'] || 0) + 1;
    console.log(counts);
  } catch (err) {
    console.warn(`Couldn't read the projects sheet: ${err.message}`);
    if (prev) { writeFileSync(outPath, JSON.stringify(prev)); console.log('Kept the previous copy'); } else process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
