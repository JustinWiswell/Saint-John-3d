// Garbage, compost and recycling days for a lot (data/waste.json, see scripts/waste.mjs).
//
// Garbage and compost: the City's own zones. Which weeks are its Week 1 and Week 2 comes from its
// Christmas notices, which name the areas whose pickup fell on December 25: Week 2 areas on
// Monday Dec 25 2023 and Friday Dec 25 2026 (an even number of weeks apart), so the week of
// Monday Dec 28 2026 is a Week 1.
// Recycling: Circular Materials' map says Week 1 or Week 2 but prints no dates. Justin (Dec 30
// 2026): garbage goes out the week after recycling. Most lots have the same week number on both
// maps, so recycling's Week 1 is the City's Week 2.
import { fetchOnce } from './prefetch.js';
import { isVacant } from './vacant.js';
import { useOf } from './building-style.js';

const DAY = 86400000;
export const GARBAGE_WEEK1 = Date.UTC(2026, 11, 28); // a Monday
export const RECYCLING_WEEK1 = Date.UTC(2027, 0, 4); // a Monday

function inRing(x, y, pts) {
  let inside = false;
  for (let n = pts.length, i = 0, j = n - 2; i < n; j = i, i += 2) {
    if ((pts[i + 1] > y) !== (pts[j + 1] > y) && x < ((pts[j] - pts[i]) * (y - pts[i + 1])) / (pts[j + 1] - pts[i + 1]) + pts[i]) inside = !inside;
  }
  return inside;
}

/** The zone holding a point (decimetres east/north), or null. */
export function zoneAt(zones, x, y) {
  return (zones || []).find((z) => z.p.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)))) || null;
}

/** The middle of a lot, or the tapped point when the middle falls outside it (L-shaped lots). */
export function lotPoint(p, tap) {
  let a = 0; let cx = 0; let cy = 0;
  const [ox, oy] = p;
  for (let n = p.length, i = 0, j = n - 2; i < n; j = i, i += 2) {
    const x0 = p[j] - ox; const y0 = p[j + 1] - oy; const x1 = p[i] - ox; const y1 = p[i + 1] - oy;
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (!a) return tap;
  const mid = [ox + cx / (3 * a), oy + cy / (3 * a)];
  return inRing(mid[0], mid[1], p) ? mid : tap;
}

/** Today's date in Saint John, as a UTC midnight (so days can be counted without clock changes). */
export function saintJohnToday(now = new Date()) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Moncton', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Next pickup on or after today for { d: weekday, w: 0 weekly | 1 | 2 }. */
export function nextPickup({ d, w }, week1, today) {
  const step = w ? 14 : 7;
  const first = week1 + (d - 1) * DAY + (w === 2 ? 7 * DAY : 0);
  const days = Math.round((today - first) / DAY);
  return first + Math.ceil(days / step) * step * DAY;
}

/** How far off a pickup is, from the user's today: "Today", "Tomorrow", "In 5 days". */
export function whenLabel(t, today) {
  const n = Math.round((t - today) / DAY);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
}

export function dateLabel(t, long = false) {
  return new Date(t).toLocaleDateString('en-CA', { timeZone: 'UTC', weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' });
}

/** Five or more homes on the lot, as far as the assessment says. */
export function isBig(descript, condos = 0) {
  if (condos >= 5) return true;
  const m = /(\d+)[\s-]*(?:UNIT|APT|SUITE|FAMILY|FMY)/i.exec(descript || '');
  return !!m && Number(m[1]) >= 5 && Number(m[1]) < 1000;
}

const NOT_HOMES = /PARKING|PUBLIC PURPOSES|PLAYGROUND|\bPARK\b(?!.*(HOME|RESID|HOUSE))/i;

export class WasteDays {
  async load(url) {
    try {
      const res = await fetchOnce(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.data = await res.json();
    } catch (err) {
      console.warn('No pickup days', err);
    }
  }

  /** Pickup days of a tapped lot (x, z in map metres), or null when there is nothing to say. */
  forLot(parcel, condos, x, z, now = new Date()) {
    const what = parcel.d || '';
    if (!this.data || isVacant(what) || NOT_HOMES.test(what)) return null;
    const [px, py] = lotPoint(parcel.p, [x * 10, -z * 10]);
    const garbage = zoneAt(this.data.routes, px, py);
    const recycling = zoneAt(this.data.recycling, px, py);
    if (!garbage && !recycling) return null;
    if (isBig(what, condos)) return { big: true };
    const today = saintJohnToday(now);
    const use = useOf(what);
    return {
      today,
      home: use === 'res' || use === 'apt',
      garbage: garbage && { ...garbage, p: undefined, next: nextPickup(garbage, GARBAGE_WEEK1, today) },
      recycling: recycling && { d: recycling.d, w: recycling.w, next: nextPickup(recycling, RECYCLING_WEEK1, today) },
    };
  }
}

const garbageName = (g) => (g.bags ? 'Garbage' : 'Garbage and compost');

/** The two dates shown on the card at every size. */
export function pickupStrip(k) {
  if (!k || k.big) return '';
  const cell = (name, z) => (z ? `<div><span>${name}</span><strong>${whenLabel(z.next, k.today)}</strong><small>${dateLabel(z.next)}</small></div>` : '');
  return `<div class="pickup-strip">${cell(k.garbage && `🗑️ ${garbageName(k.garbage)}`, k.garbage)}${cell('♻️ Recycling', k.recycling)}</div>`;
}

/** The next pickup, when to put it out, and the one after (Justin: always from the user's today, never "every second Monday"). */
export function pickupDetails(k) {
  if (!k) return '';
  if (k.big) return '<div class="pickup"><p>The City doesn\'t pick up from buildings with five or more homes.</p></div>';
  const line = (name, z, out) => `<p><b>${name}: ${whenLabel(z.next, k.today).toLowerCase()}</b>${dateLabel(z.next, true)}. Put it out ${out}.<br>The one after is ${whenLabel(z.next + (z.w ? 14 : 7) * DAY, k.today).toLowerCase()}, ${dateLabel(z.next + (z.w ? 14 : 7) * DAY)}.</p>`;
  let html = '<div class="pickup">';
  if (k.garbage) html += line(garbageName(k.garbage), k.garbage, k.garbage.night ? 'between 6 and 9 PM' : 'by 7:30 AM');
  if (k.recycling) html += line('Recycling', k.recycling, 'by 7 AM');
  html += `<small>${k.home ? '' : 'For homes only: commercial properties aren\'t included. '}Holidays can move a pickup. Check with the <a href="https://saintjohn.ca/en/waste-and-recycling/curbside-pickup" target="_blank" rel="noopener">City</a> or, for recycling, Miller Waste at <a href="tel:18336441163">1-833-644-1163</a>.</small>`;
  return html + '</div>';
}
