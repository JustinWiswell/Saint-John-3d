// Real tides: the harbour water follows the Canadian Hydrographic Service's predictions for its
// Saint John station, at whatever time the clock shows. The predictions are refreshed every day
// on the map's own site, live/tides.json (scripts/tides.mjs in .github/workflows/live-ships.yml); a copy made when
// the site was built is the fallback. Nothing is made up: outside the predictions the water stays
// at its mean level and the clock can't go there (see TrafficLayer.limitTo).
//
// Heights in a tides file are centimetres above chart datum (the lowest normal tide, what tide
// tables and charts use); the map draws mean water level (mwl above chart datum) at 0 m.

import { liveUrls, fetchFirst } from './live-data.js';

export const TIDES_LIVE_URL = liveUrls('tides.json');

const ok = (t) => t && Array.isArray(t.cm) && t.cm.length > 1 && t.step > 0 && Number.isFinite(t.t0) && Number.isFinite(t.mwl);

/** Span of a tides file in ms: { min, max }. */
export function tideSpan(t) {
  return { min: t.t0 * 1000, max: (t.t0 + (t.cm.length - 1) * t.step) * 1000 };
}

/** Height above chart datum (metres) at time ms, smooth between the 15 minute points; null outside. */
export function heightAt(t, ms) {
  const f = (ms / 1000 - t.t0) / t.step;
  if (!(f >= 0) || f > t.cm.length - 1) return null;
  const i = Math.min(t.cm.length - 2, Math.floor(f));
  const u = f - i;
  // Catmull-Rom through the neighbouring points (the tide curve is smooth)
  const p0 = t.cm[Math.max(0, i - 1)]; const p1 = t.cm[i]; const p2 = t.cm[i + 1]; const p3 = t.cm[Math.min(t.cm.length - 1, i + 2)];
  const v = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
  return v / 100;
}

/** The next predicted high or low water after time ms: { ms, m, high } or null. */
export function nextTurn(t, ms) {
  const s = ms / 1000;
  const e = (t.hilo || []).find((x) => x[0] > s);
  return e ? { ms: e[0] * 1000, m: e[1] / 100, high: e[2] === 'H' } : null;
}

/** Pick the better of the live and the bundled tides: the one that covers now and reaches further. */
export function pickTides(live, bundled, nowMs = Date.now()) {
  const covers = (t) => ok(t) && tideSpan(t).min <= nowMs && tideSpan(t).max >= nowMs;
  const c = [live, bundled].filter(covers);
  if (!c.length) return null;
  return c.sort((a, b) => tideSpan(b).max - tideSpan(a).max)[0];
}

/** Visual flood (+) / ebb (-) strength, estimated from the predicted height trend.
 * This is not a measured current or a navigational prediction (especially at the falls).
 * The map clock drives the sign; missing predictions leave the tidal pattern stationary.
 */
export function currentStrengthAt(t, ms) {
  if (!t || !Number.isFinite(ms) || heightAt(t, ms) == null) return 0;
  const { min, max } = tideSpan(t);
  const a = Math.max(min, ms - 300000);
  const b = Math.min(max, ms + 300000);
  if (b <= a) return 0;
  const metresPerHour = (heightAt(t, b) - heightAt(t, a)) * 3600000 / (b - a);
  return Math.max(-1, Math.min(1, metresPerHour / 2));
}

/** Continuous, bounded visual advection phase; independent of clock scrubbing and frame rate. */
export function advanceCurrentPhase(phase, strength, dt) {
  const next = phase + strength * 0.08 * dt;
  return next - Math.floor(next);
}

export class Tides {
  constructor() {
    this.data = null;
    this.level = 0; // water height on the map now (m, mean water level = 0)
  }

  async load(bundledUrl, liveUrl = TIDES_LIVE_URL) {
    const get = (u) => fetch(u, { cache: 'no-cache', signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [live, bundled] = await Promise.all([fetchFirst([].concat(liveUrl)), get(bundledUrl)]);
    this.data = pickTides(live, bundled);
    return !!this.data;
  }

  get span() { return this.data ? tideSpan(this.data) : null; }

  /** Water level on the map (m from mean water) at time ms; mean level when there's no prediction. */
  levelAt(ms) {
    if (!this.data) return 0;
    const h = heightAt(this.data, ms);
    return h == null ? 0 : h - this.data.mwl;
  }

  /** For the clock: the tide height (m above chart datum), rising or falling, and the next high/low. */
  info(ms) {
    if (!this.data) return null;
    const h = heightAt(this.data, ms);
    if (h == null) return null;
    const later = heightAt(this.data, ms + 600000);
    return { m: h, rising: later != null ? later > h : null, next: nextTurn(this.data, ms) };
  }
}
