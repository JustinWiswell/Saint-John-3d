// Saint John Transit buses: the city's open GTFS feed (routes, stops, timetable, route shapes),
// turned into a small transit.json for the app. Pure functions apart from downloadGtfs(), so the
// conversion can be tested in Node.
//
// Feed: Saint John Transit GTFS, published by the City of Saint John on its ArcGIS open data hub
// (Open Government Licence - City of Saint John). The Mobility Database keeps a mirror of the same
// feed, used when the city's link is down.

import { inflateRawSync } from 'node:zlib';

export const GTFS_URLS = [
  'https://www.arcgis.com/sharing/rest/content/items/d6f4783521364429a2e51a64c60ae234/data',
  'https://storage.googleapis.com/storage/v1/b/mdb-latest/o/ca-new-brunswick-saint-john-transit-gtfs-2131.zip?alt=media',
];
export const TRANSIT_SOURCE = 'https://www.arcgis.com/home/item.html?id=d6f4783521364429a2e51a64c60ae234';
export const TRANSIT_ATTRIBUTION = 'Bus routes and timetable: Saint John Transit GTFS, Open Government Licence - City of Saint John';

/** The feed's zip file, from the first link that works. */
export async function downloadGtfs(urls = GTFS_URLS) {
  let last;
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip file');
      return buf;
    } catch (err) {
      last = new Error(`${new URL(url).host}: ${err.message}`);
      console.warn(`GTFS download failed from ${last.message}`);
    }
  }
  throw last || new Error('no GTFS link');
}

/** { name: Buffer } for every file in a zip (stored or deflated, as GTFS zips are). */
export function readZip(buf) {
  // the end-of-central-directory record is in the last 64 kB
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: no central directory');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad directory entry');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (method === 0) out[name.split('/').pop()] = raw;
    else if (method === 8) out[name.split('/').pop()] = inflateRawSync(raw);
    else throw new Error(`zip: unsupported compression ${method} for ${name}`);
  }
  return out;
}

/** Rows of a CSV file as objects (quotes, "" escapes, CRLF and a byte-order mark handled). */
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  const head = (rows.shift() || []).map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** "25:10:30" -> seconds after the service day's midnight (GTFS times can pass 24:00). */
export const gtfsSeconds = (s) => {
  const [h, m, sec] = String(s).split(':').map(Number);
  return h * 3600 + m * 60 + (sec || 0);
};

/**
 * Headsigns in the feed are capitals with the route's direction code in front
 * ("1W - LANCASTER CROSSING"): "Lancaster Crossing".
 */
export function tidyHeadsign(h) {
  const s = String(h || '').replace(/^\s*\w{1,4}\s*-\s*/, '').trim();
  if (!s || s.replace(/Mc/g, 'MC') !== s.toUpperCase()) return s;
  const small = new Set(['and', 'of', 'the', 'via', 'to', 'at', 'de']);
  return s.toLowerCase().replace(/[a-z][a-z']*/g, (w, i) => {
    if (i && small.has(w)) return w;
    if (/^mc[a-z]/.test(w)) return `Mc${w[2].toUpperCase()}${w.slice(3)}`;
    if (/^(unb|nbcc|kv|uhc|ymca)$/.test(w)) return w.toUpperCase();
    return w[0].toUpperCase() + w.slice(1);
  });
}

/**
 * Distance along a shape (metres, from its cumulative lengths) of each stop, in stop order.
 * Stops are matched going forward along the shape, taking the first close pass, so a loop that
 * starts and ends at the same stop gets 0 for the first and the full length for the last.
 */
export function stopDistances(xs, zs, cum, stops) {
  const n = xs.length;
  const out = [];
  let seg = 0;
  let along = 0;
  for (const [sx, sz] of stops) {
    let best = Infinity; let bestS = along; let bestSeg = seg;
    for (let i = seg; i < n - 1; i++) {
      const ax = xs[i]; const az = zs[i];
      const dx = xs[i + 1] - ax; const dz = zs[i + 1] - az;
      const L2 = dx * dx + dz * dz || 1;
      let u = ((sx - ax) * dx + (sz - az) * dz) / L2;
      u = Math.max(0, Math.min(1, u));
      const s = cum[i] + u * (cum[i + 1] - cum[i]);
      if (s < along - 0.01) continue;
      const d = Math.hypot(ax + u * dx - sx, az + u * dz - sz);
      if (d < best) { best = d; bestS = s; bestSeg = i; }
      // found a close pass and moved well past it: that's this stop (not a later pass)
      if (best < 60 && cum[i] - bestS > 400) break;
    }
    out.push(Math.round(bestS * 10) / 10);
    along = bestS;
    seg = bestSeg;
  }
  return out;
}

const hex = (c) => (/^[0-9a-f]{6}$/i.test(c || '') ? `#${c.toLowerCase()}` : null);

/**
 * transit.json from the feed's files ({ 'routes.txt': text, ... }) and the map projection.
 * Coordinates are decimetres like map.json (x east, y north); world z = -y. snap, if given,
 * redraws each shape ([[x, y], ...] metres) along the streets: (pts) => { pts, snapped }.
 */
export function gtfsToTransit(files, proj, snap = null) {
  const snapped = [];
  const get = (n) => (files[n] != null ? parseCsv(files[n].toString('utf8')) : []);
  const agency = get('agency.txt')[0] || {};
  const info = get('feed_info.txt')[0] || {};
  const routesIn = get('routes.txt').filter((r) => !r.route_type || ['3', '700', '702', '704'].includes(r.route_type));
  const stopsIn = get('stops.txt');
  const tripsIn = get('trips.txt');
  const shapesIn = get('shapes.txt');
  const timesIn = get('stop_times.txt');
  const cal = get('calendar.txt');
  const calDates = get('calendar_dates.txt');

  // routes, in their number order
  const num = (s) => parseFloat(s) || 0;
  routesIn.sort((a, b) => num(a.route_short_name) - num(b.route_short_name) || String(a.route_short_name).localeCompare(b.route_short_name));
  const routeIx = new Map();
  const routes = routesIn.map((r, i) => {
    routeIx.set(r.route_id, i);
    const o = { n: r.route_short_name || '', name: r.route_long_name || '' };
    const c = hex(r.route_color);
    if (c) o.c = c;
    return o;
  });

  // stops: name and position
  const stopIx = new Map();
  const stops = [];
  const stopXY = [];
  for (const s of stopsIn) {
    if (s.location_type && s.location_type !== '0') continue;
    const lat = Number(s.stop_lat); const lon = Number(s.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const [x, y] = proj.project(lat, lon);
    stopIx.set(s.stop_id, stops.length);
    stops.push({ name: s.stop_name, x: Math.round(x * 10), y: Math.round(y * 10) });
    stopXY.push([x, -y]);
  }

  // route shapes
  const shapePts = new Map();
  for (const p of shapesIn) {
    if (!shapePts.has(p.shape_id)) shapePts.set(p.shape_id, []);
    shapePts.get(p.shape_id).push([Number(p.shape_pt_sequence), Number(p.shape_pt_lat), Number(p.shape_pt_lon)]);
  }
  const shapeIx = new Map();
  const shapes = [];
  const shapeGeom = [];
  const shapeOf = (id) => {
    if (shapeIx.has(id)) return shapeIx.get(id);
    const pts = shapePts.get(id);
    if (!pts || pts.length < 2) return -1;
    pts.sort((a, b) => a[0] - b[0]);
    let xy = pts.map(([, lat, lon]) => proj.project(lat, lon));
    if (snap) {
      const r = snap(xy);
      xy = r.pts;
      snapped.push(r.snapped);
    }
    const p = []; const xs = []; const zs = []; const cum = [];
    for (const [x, y] of xy) {
      const X = Math.round(x * 10); const Y = Math.round(y * 10);
      if (p.length && p[p.length - 2] === X && p[p.length - 1] === Y) continue; // repeated point
      p.push(X, Y);
      xs.push(X / 10); zs.push(-Y / 10);
      cum.push(cum.length ? cum[cum.length - 1] + Math.hypot(xs[xs.length - 1] - xs[xs.length - 2], zs[zs.length - 1] - zs[zs.length - 2]) : 0);
    }
    const i = shapes.length;
    shapes.push({ p, len: Math.round(cum[cum.length - 1]) });
    shapeGeom.push({ xs, zs, cum });
    shapeIx.set(id, i);
    return i;
  };

  // timetable rows by trip
  const times = new Map();
  for (const t of timesIn) {
    if (!times.has(t.trip_id)) times.set(t.trip_id, []);
    times.get(t.trip_id).push(t);
  }

  // services (which days each timetable runs)
  const svIx = new Map();
  const services = [];
  const service = (id) => {
    if (!svIx.has(id)) { svIx.set(id, services.length); services.push({ id, days: [0, 0, 0, 0, 0, 0, 0], add: [], rem: [] }); }
    return services[svIx.get(id)];
  };
  for (const c of cal) {
    const s = service(c.service_id);
    s.days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => (c[d] === '1' ? 1 : 0));
    s.start = c.start_date; s.end = c.end_date;
  }
  for (const d of calDates) {
    const s = service(d.service_id);
    (d.exception_type === '1' ? s.add : s.rem).push(d.date);
  }

  // trip patterns (same route, shape, headsign and stops) and the buses' runs (GTFS blocks)
  const patIx = new Map();
  const patterns = [];
  const blocks = new Map();
  const problems = [];
  for (const tr of tripsIn) {
    const r = routeIx.get(tr.route_id);
    const rows = times.get(tr.trip_id);
    if (r == null || !rows || rows.length < 2) continue;
    rows.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const st = rows.map((x) => stopIx.get(x.stop_id));
    if (st.some((x) => x == null)) { problems.push(`trip ${tr.trip_id}: unknown stop`); continue; }
    const sh = tr.shape_id ? shapeOf(tr.shape_id) : -1;
    if (sh < 0) { problems.push(`trip ${tr.trip_id}: no shape`); continue; }
    const h = tidyHeadsign(tr.trip_headsign || rows[0].stop_headsign || '');
    const key = `${r}|${sh}|${h}|${st.join(',')}`;
    let pi = patIx.get(key);
    if (pi == null) {
      const g = shapeGeom[sh];
      const d = stopDistances(g.xs, g.zs, g.cum, st.map((i) => stopXY[i]));
      pi = patterns.length;
      patIx.set(key, pi);
      const pat = { r, sh, st, d };
      if (h) pat.h = h;
      patterns.push(pat);
    }
    // times: departure from each stop (arrival at the last), seconds from the trip's start
    const secs = rows.map((x, i) => gtfsSeconds(i === rows.length - 1 ? (x.arrival_time || x.departure_time) : (x.departure_time || x.arrival_time)));
    if (secs.some((s) => !Number.isFinite(s))) { problems.push(`trip ${tr.trip_id}: stop without a time`); continue; }
    const t0 = secs[0];
    const trip = [pi, t0, ...secs.slice(1).map((s) => s - t0)];
    const sv = svIx.has(tr.service_id) ? svIx.get(tr.service_id) : (service(tr.service_id), svIx.get(tr.service_id));
    const bk = `${tr.service_id}|${tr.block_id || `trip ${tr.trip_id}`}`;
    if (!blocks.has(bk)) blocks.set(bk, { sv, trips: [] });
    blocks.get(bk).trips.push(trip);
  }
  const blockList = [...blocks.values()].map((b) => ({ sv: b.sv, trips: b.trips.sort((a, c) => a[1] - c[1]) }));
  // fewer bytes: stop rows as [name, x, y], service ids aren't needed by the app
  return {
    agency: agency.agency_name || 'Saint John Transit',
    tz: agency.agency_timezone || 'America/Halifax',
    url: TRANSIT_SOURCE, // the open data page (the agency's own site is agency_url)
    feed: { start: info.feed_start_date || null, end: info.feed_end_date || null, version: info.feed_version || null },
    attribution: TRANSIT_ATTRIBUTION,
    routes,
    stops: stops.map((s) => [s.name, s.x, s.y]),
    shapes,
    patterns,
    services: services.map(({ days, start, end, add, rem }) => ({ days, start: start || null, end: end || null, add, rem })),
    blocks: blockList,
    problems,
    // share of each route shape's length that now follows OSM streets (for the build log)
    snapped: snapped.map((v) => Math.round(v * 100) / 100),
  };
}
