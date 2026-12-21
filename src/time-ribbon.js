// The time ribbon: a strip of time you drag under a fixed needle, like the timeline in a weather
// or flight-tracking app. Night is shaded dark, the real tide curve runs along it, ship arrivals
// and sailings are pins (tap one to hop there), a green line marks now, the future is hatched
// orange because what's ahead is partly simulated, and the strip stops hard at the ends of the
// real data. Flick it and it coasts; pinch it to see hours or days. Above it: play/pause, a speed
// chip, a readout of where you are, and LIVE to come back to now.

const LAT = 45.273; // Saint John
const LON = -66.063;
const HOUR = 3600e3;
const MIN_SPAN = 3 * HOUR; // pinch limits: the ribbon's width shows 3 hours to 7 days
const MAX_SPAN = 7 * 24 * HOUR;
export const RATES = [1, 60, 600, 3600]; // play speeds (x real time)
export const rateLabel = (x) => (x >= 3600 ? `${x / 3600} h/s` : x >= 60 && x % 60 === 0 && x > 60 ? `${x / 60} min/s` : `${x}×`);

/** The sun's height above the horizon at Saint John (degrees) at time ms (NOAA's short method). */
export function sunAltitude(ms, lat = LAT, lon = LON) {
  const rad = Math.PI / 180;
  const d = ms / 86400e3 - 10957.5; // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * rad; // mean anomaly
  const q = 280.459 + 0.98564736 * d; // mean longitude
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24; // hours
  const ha = (gmst * 15 + lon) * rad - ra; // hour angle
  const alt = Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha));
  return alt / rad;
}

/** Hour step for the tick marks so labels sit at least ~42 px apart. */
export function tickHours(msPerPx) {
  for (const h of [1, 2, 3, 6, 12, 24]) if ((h * HOUR) / msPerPx >= 42) return h;
  return 24;
}

/** How far the clock may go: the real data's ends, never short of now. */
export function bounds(range, nowMs) {
  if (!range) return null;
  return { lo: Math.min(range.min, nowMs), hi: Math.max(range.max, nowMs) };
}

/** "+2 h 05" / "−40 min" from an offset in ms. */
export function offsetText(ms) {
  const m = Math.round(Math.abs(ms) / 60000);
  const sign = ms >= 0 ? '+' : '−';
  if (m < 60) return `${sign}${m} min`;
  const h = Math.floor(m / 60);
  if (h >= 48) return `${sign}${Math.round(m / 1440)} days`;
  return `${sign}${h} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;
}

const mix = (a, b, f) => a.map((v, i) => Math.round(v + (b[i] - v) * f));
const DAY = [63, 108, 146];
const NIGHT = [22, 35, 58];

/**
 * Builds the ribbon in `host`.
 * opts: now() sim ms, setTime(ms), setSpeed(x), range() {min,max,tideEnd?,tideStart?} | null,
 *   tideAt(ms) water level in m (or null), events() [{ ms, name, arrive, anchor, tap() }],
 *   onActive(on) while it's moving fast (dragging, coasting, or playing above 1x).
 */
export function createTimeRibbon(host, opts) {
  host.innerHTML = `
    <div class="tr-row">
      <button class="tr-play" aria-label="Pause"></button>
      <button class="tr-speed" aria-label="Play speed">1×</button>
      <div class="tr-read" aria-live="off"><span class="tr-time">--:--</span><span class="tr-sub"></span></div>
      <button class="tr-live" aria-label="Back to now">LIVE</button>
    </div>
    <canvas class="tr-strip" tabindex="0" role="slider" aria-label="Time ribbon: drag left to go ahead in time, right to go back. Pinch for hours or days."></canvas>`;
  const $ = (s) => host.querySelector(s);
  const canvas = $('.tr-strip');
  const ctx = canvas.getContext('2d');
  const btnPlay = $('.tr-play');
  const btnSpeed = $('.tr-speed');
  const btnLive = $('.tr-live');
  const elTime = $('.tr-time');
  const elSub = $('.tr-sub');

  let span = 24 * HOUR; // width of the strip in time
  let playing = true;
  let rate = 0; // index into RATES
  let drag = null; // { id, x, t0, moved, samples }
  const pointers = new Map();
  let pinch = null; // { d0, span0 }
  let coast = null; // { v (ms of time per ms), last }
  let glide = null; // { from, to, start, dur }
  let active = false;
  let w = 0; let h = 0; let dpr = 1;

  const setActive = (on) => { if (on !== active) { active = on; opts.onActive?.(on); } };
  const isMoving = () => !!(drag || pinch || coast || glide);
  const applySpeed = () => {
    opts.setSpeed(isMoving() || !playing ? 0 : RATES[rate]);
    setActive(isMoving() || (playing && RATES[rate] > 1));
  };
  const clampT = (t) => {
    const b = bounds(opts.range(), Date.now());
    return b ? Math.min(Math.max(t, b.lo), b.hi) : Date.now();
  };
  const setTime = (t) => opts.setTime(clampT(t));
  const msPerPx = () => span / Math.max(1, w);

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (Math.round(r.width) === w && Math.round(r.height) === h && canvas.width === Math.round(r.width * dpr)) return;
    w = Math.round(r.width); h = Math.round(r.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }

  // ---- drawing ----
  let hatch = null;
  function hatchPattern() {
    if (hatch) return hatch;
    const c = document.createElement('canvas');
    c.width = c.height = 10;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(255,159,67,.13)'; g.fillRect(0, 0, 10, 10);
    g.strokeStyle = 'rgba(255,159,67,.5)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-2, 12); g.lineTo(12, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(8, 12); g.lineTo(12, 8); g.stroke();
    hatch = ctx.createPattern(c, 'repeat');
    return hatch;
  }
  const weekday = (d) => d.toLocaleDateString('en-CA', { weekday: 'short' });
  const hhmm = (d) => d.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', hour12: false });

  function draw() {
    resize();
    if (!w || !h) return;
    const tc = opts.now();
    const mpp = msPerPx();
    const t0 = tc - (w / 2) * mpp; // time at the left edge
    const X = (t) => (t - t0) / mpp;
    const nowMs = Date.now();
    const range = opts.range();
    const b = bounds(range, nowMs);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // day and night, with twilight between (sun 6 degrees below the horizon to 2 above)
    for (let x = 0; x < w; x += 4) {
      const alt = sunAltitude(t0 + (x + 2) * mpp);
      const f = Math.min(1, Math.max(0, (alt + 6) / 8));
      ctx.fillStyle = `rgb(${mix(NIGHT, DAY, f).join(',')})`;
      ctx.fillRect(x, 0, 4.5, h);
    }
    // ahead of now: hatched, because what's ahead is partly simulated
    if (b) {
      const a = Math.max(0, X(nowMs)); const z = Math.min(w, X(b.hi));
      if (z > a) { ctx.fillStyle = hatchPattern(); ctx.fillRect(a, 0, z - a, h); }
    }
    // the real tide (CHS predictions)
    ctx.beginPath();
    let pen = false;
    for (let x = 0; x <= w; x += 3) {
      const lv = opts.tideAt?.(t0 + x * mpp);
      if (lv == null) { pen = false; continue; }
      const y = h * 0.6 - lv * 3.4;
      if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
    }
    ctx.strokeStyle = 'rgba(127,224,255,.85)'; ctx.lineWidth = 2; ctx.stroke();

    // hour ticks and day names
    ctx.font = '600 10px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const step = tickHours(mpp);
    const start = new Date(t0); start.setMinutes(0, 0, 0);
    for (let d = new Date(start); d.getTime() <= t0 + w * mpp; d.setHours(d.getHours() + 1)) {
      const x = X(d.getTime());
      const hr = d.getHours();
      if (hr === 0) {
        ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = '700 10px -apple-system, system-ui, sans-serif';
        ctx.fillText(`${weekday(d)} ${d.getDate()}`, x + 4, 11);
        ctx.textAlign = 'center'; ctx.font = '600 10px -apple-system, system-ui, sans-serif';
      }
      if (hr % step || (step === 24 && hr)) continue;
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(x - 0.5, h - 7, 1, 7);
      if (hr || step < 24) { ctx.fillStyle = 'rgba(230,238,246,.9)'; ctx.fillText(String(hr).padStart(2, '0'), x, h - 10); }
    }
    // the day at the left edge, if its midnight is off to the left
    ctx.textAlign = 'left'; ctx.font = '700 10px -apple-system, system-ui, sans-serif'; ctx.fillStyle = '#fff';
    const first = new Date(t0); const mid = new Date(first); mid.setHours(24, 0, 0, 0);
    if (X(mid.getTime()) > 60) ctx.fillText(`${weekday(first)} ${first.getDate()}`, 4, 11);

    // ship arrivals and sailings: yellow pins, named when there's room
    pins = [];
    let lastRight = -1e9;
    for (const e of opts.events?.() || []) {
      const x = X(e.ms);
      if (x < -80 || x > w + 4) continue;
      if (b && (e.ms > b.hi || e.ms < b.lo)) continue; // past the ends of the data
      // a ship at a berth: yellow; one that lay at anchor (from the radio log): pale blue
      const col = e.anchor ? '#9fd3ff' : '#ffd166';
      ctx.fillStyle = col;
      ctx.fillRect(x - 1, 16, 2, h - 16);
      ctx.beginPath(); // arrival: points down onto the berth; sailing: points up and away
      if (e.arrive) { ctx.moveTo(x - 5, h - 9); ctx.lineTo(x + 5, h - 9); ctx.lineTo(x, h - 2); } else { ctx.moveTo(x - 5, h - 2); ctx.lineTo(x + 5, h - 2); ctx.lineTo(x, h - 9); }
      ctx.fill();
      const label = e.name;
      ctx.font = '800 10px -apple-system, system-ui, sans-serif';
      const lw = ctx.measureText(label).width + 10;
      if (x + 3 > lastRight + 4 && x + 3 + lw < w) {
        ctx.fillStyle = col;
        roundRect(x + 2, 15, lw, 14, 7); ctx.fill();
        ctx.fillStyle = e.anchor ? '#0b2236' : '#2a1d00'; ctx.fillText(label, x + 7, 25.5);
        lastRight = x + 2 + lw;
      }
      pins.push({ x, e });
    }

    // the ends of the real data: dark beyond, with an orange wall
    if (b) {
      const lx = X(b.lo); const rx = X(b.hi);
      ctx.fillStyle = 'rgba(11,17,27,.88)';
      if (lx > 0) ctx.fillRect(0, 0, lx, h);
      if (rx < w) ctx.fillRect(rx, 0, w - rx, h);
      ctx.fillStyle = '#ff9f43';
      if (lx > 0 && lx < w) ctx.fillRect(lx - 1.5, 0, 3, h);
      if (rx > 0 && rx < w) ctx.fillRect(rx - 1.5, 0, 3, h);
    }
    // the needle: where the clock is (drawn under NOW, so NOW stays readable when live)
    ctx.fillStyle = '#fff';
    ctx.fillRect(w / 2 - 1.5, 0, 3, h);
    ctx.beginPath(); ctx.moveTo(w / 2 - 7, 0); ctx.lineTo(w / 2 + 7, 0); ctx.lineTo(w / 2, 8); ctx.fill();

    // now
    const nx = X(nowMs);
    if (nx > -20 && nx < w + 20) {
      ctx.fillStyle = '#2ee59d'; ctx.fillRect(nx - 1, 0, 2, h);
      ctx.font = '800 9px -apple-system, system-ui, sans-serif';
      roundRect(nx - 16, 2, 32, 12, 6); ctx.fill();
      ctx.fillStyle = '#06281a'; ctx.textAlign = 'center'; ctx.fillText('NOW', nx, 11);
    }
    readout(tc, nowMs, range, b);
  }
  let pins = [];
  function roundRect(x, y, rw, rh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + rw, y, x + rw, y + rh, r); ctx.arcTo(x + rw, y + rh, x, y + rh, r);
    ctx.arcTo(x, y + rh, x, y, r); ctx.arcTo(x, y, x + rw, y, r); ctx.closePath();
  }

  // ---- the row above the strip ----
  let lastRead = '';
  function readout(tc, nowMs, range, b) {
    const d = new Date(tc);
    const today = d.toDateString() === new Date(nowMs).toDateString();
    const time = `${today ? '' : `${weekday(d)} `}${hhmm(d)}`;
    const off = tc - nowMs;
    const live = playing && rate === 0 && !isMoving() && Math.abs(off) < 90000;
    let sub; let cls;
    if (!range) { sub = 'No ship data to move through'; cls = 'past'; }
    else if (b && tc >= b.hi - 1000 && off > 90000) { sub = `End of ${range.tideEnd ? 'tide predictions' : 'ship data'}`; cls = 'wall'; }
    else if (b && tc <= b.lo + 1000 && off < -90000) { sub = `Start of ${range.tideStart ? 'tide predictions' : 'radio data'}`; cls = 'wall'; }
    else if (live) { sub = 'Live'; cls = 'live'; }
    else if (Math.abs(off) < 90000) { sub = playing ? 'Now' : 'Paused at now'; cls = 'live'; }
    else if (off > 0) { sub = `${offsetText(off)} · simulated`; cls = 'ahead'; }
    else { sub = `${offsetText(off)} · recorded`; cls = 'past'; }
    const key = `${time}|${sub}|${playing}|${rate}|${live}`;
    if (key === lastRead) return;
    lastRead = key;
    elTime.textContent = time;
    elSub.textContent = sub;
    elSub.className = `tr-sub ${cls}`;
    btnLive.classList.toggle('on', live);
    btnLive.disabled = live;
    canvas.setAttribute('aria-valuetext', `${d.toLocaleString('en-CA', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}, ${sub}`);
    btnPlay.innerHTML = playing
      ? '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="#fff"/><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="#fff"/></svg>'
      : '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4 2 L14 8 L4 14 Z" fill="#fff"/></svg>';
    btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    btnSpeed.textContent = rateLabel(RATES[rate]);
  }

  // ---- moving ----
  function tick() {
    const nowR = performance.now();
    if (glide) {
      const k = Math.min(1, (nowR - glide.start) / glide.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      setTime(glide.from + (glide.to - glide.from) * e);
      if (k >= 1) { glide = null; applySpeed(); }
    } else if (coast) {
      const dt = Math.min(50, nowR - coast.last);
      coast.last = nowR;
      const before = opts.now();
      setTime(before + coast.v * dt);
      coast.v *= Math.exp(-dt / 325); // like a flicked list on a phone
      const pxPerS = (Math.abs(coast.v) / msPerPx()) * 1000;
      if (pxPerS < 30 || opts.now() === before) { coast = null; applySpeed(); }
    } else if (playing && RATES[rate] > 1) {
      // played into the end of the data: stop there (or carry on live, if the end is now)
      const b = bounds(opts.range(), Date.now());
      if (b && opts.now() >= b.hi - 1000) {
        if (b.hi - Date.now() < 2000) rate = 0; else playing = false;
        applySpeed();
      }
    }
  }

  function startGlide(to) {
    coast = null;
    glide = { from: opts.now(), to: clampT(to), start: performance.now(), dur: 450 };
    applySpeed();
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e.clientX);
    coast = null; glide = null;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d0: Math.max(20, Math.abs(a - b)), span0: span };
      drag = null;
    } else if (pointers.size === 1) {
      drag = { id: e.pointerId, x: e.clientX, t0: opts.now(), moved: 0, samples: [[performance.now(), e.clientX]] };
    }
    applySpeed();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, e.clientX);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, (pinch.span0 * pinch.d0) / Math.max(20, Math.abs(a - b))));
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    setTime(drag.t0 - dx * msPerPx());
    drag.samples.push([performance.now(), e.clientX]);
    if (drag.samples.length > 6) drag.samples.shift();
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; drag = null; applySpeed(); return; }
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag; drag = null;
    if (d.moved < 6) {
      // a tap: on a ship pin hops to it, anywhere else glides there
      const x = e.clientX - canvas.getBoundingClientRect().left;
      const pin = pins.reduce((best, p) => (Math.abs(p.x - x) < 16 && (!best || Math.abs(p.x - x) < Math.abs(best.x - x)) ? p : best), null);
      if (pin) { applySpeed(); pin.e.tap?.(); return; }
      startGlide(opts.now() + (x - w / 2) * msPerPx());
      return;
    }
    const s = d.samples; const [ta, xa] = s[0]; const [tb, xb] = s[s.length - 1];
    const vpx = tb - ta > 0 && performance.now() - tb < 80 ? (xb - xa) / (tb - ta) : 0; // px per ms
    if (Math.abs(vpx) > 0.25) coast = { v: -vpx * msPerPx(), last: performance.now() };
    applySpeed();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey) span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, span * Math.exp(e.deltaY * 0.01)));
    else setTime(opts.now() + (e.deltaX || e.deltaY) * msPerPx());
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!k) return;
    e.preventDefault();
    startGlide(opts.now() + k * (e.shiftKey ? HOUR : 15 * 60e3));
  });

  btnPlay.addEventListener('click', () => {
    playing = !playing;
    if (playing && rate > 0) {
      // playing fast from the end of the data has nowhere to go
      const b = bounds(opts.range(), Date.now());
      if (b && opts.now() >= b.hi - 1000) rate = 0;
    }
    applySpeed(); lastRead = ''; draw();
  });
  btnSpeed.addEventListener('click', () => { rate = (rate + 1) % RATES.length; playing = true; applySpeed(); lastRead = ''; draw(); });
  btnLive.addEventListener('click', () => api.goLive());

  const api = {
    draw() { tick(); draw(); },
    get moving() { return active; },
    /** Back to now, playing in real time. */
    goLive() { coast = null; glide = null; playing = true; rate = 0; opts.setTime(Date.now()); applySpeed(); lastRead = ''; draw(); },
    /** Carry on in real time from wherever the clock is (after a hop). */
    playOn() { coast = null; glide = null; playing = true; rate = 0; applySpeed(); lastRead = ''; draw(); },
  };
  return api;
}
