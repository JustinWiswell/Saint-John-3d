// A ship's engine-order telegraph for moving through time: a brass lever on a half-dial,
// ASTERN on the left, STOP in the middle, AHEAD on the right. Push the lever forward and time runs
// ahead, pull it back and it runs backwards; the further you push, the faster (30x up to 2 hours a
// second). Let go and it springs back to STOP, so time plays on at normal speed from wherever it got to.

const MAX_DEG = 78; // lever travel either side of STOP
const DEAD = 0.1; // the first tenth of travel either way is still STOP
const MIN_X = 30; // just past STOP: 30x
const MAX_X = 7200; // full ahead: 2 hours a second

/** Speed for a lever position f in [-1, 1]: 1 (real time) near STOP, growing exponentially to MAX_X. */
export function leverSpeed(f) {
  const a = Math.abs(f);
  if (a < DEAD) return 1;
  const k = Math.min(1, (a - DEAD) / (1 - DEAD));
  return Math.sign(f) * MIN_X * (MAX_X / MIN_X) ** k;
}

const NS = 'http://www.w3.org/2000/svg';
const W = 200; // viewBox width
const PX = 100; // pivot
const PY = 86;
const R = 78; // dial radius

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
const pt = (deg, r) => {
  const a = ((deg - 90) * Math.PI) / 180; // 0 deg = straight up
  return [PX + r * Math.cos(a), PY + r * Math.sin(a)];
};
function arc(r0, r1, d0, d1) {
  const [a, b] = pt(d0, r1);
  const [c, d] = pt(d1, r1);
  const [e, f] = pt(d1, r0);
  const [g, h] = pt(d0, r0);
  const big = d1 - d0 > 180 ? 1 : 0;
  return `M${a} ${b}A${r1} ${r1} 0 ${big} 1 ${c} ${d}L${e} ${f}A${r0} ${r0} 0 ${big} 0 ${g} ${h}Z`;
}

/**
 * Builds the telegraph inside `host`. onSpeed(x) is called whenever the speed changes (x = 1 when
 * the lever is back at STOP); onHold(true/false) when a drag starts and ends.
 */
export function createTelegraph(host, { onSpeed, onHold }) {
  const svg = el('svg', { viewBox: `0 0 ${W} 92`, class: 'telegraph', role: 'slider', 'aria-label': 'Time lever: drag right to go ahead in time, left to go back', 'aria-valuemin': -1, 'aria-valuemax': 1, 'aria-valuenow': 0 });
  const defs = el('defs', {}, svg);
  const brass = el('linearGradient', { id: 'tg-brass', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  el('stop', { offset: '0', 'stop-color': '#f6dc8a' }, brass);
  el('stop', { offset: '.55', 'stop-color': '#c9973a' }, brass);
  el('stop', { offset: '1', 'stop-color': '#8a5f1c' }, brass);
  const face = el('radialGradient', { id: 'tg-face', cx: '.5', cy: '1', r: '1' }, defs);
  el('stop', { offset: '0', 'stop-color': '#fffaf0' }, face);
  el('stop', { offset: '1', 'stop-color': '#efe3c8' }, face);

  // brass rim and cream face
  el('path', { d: arc(0, R + 6, -90, 90), fill: 'url(#tg-brass)' }, svg);
  el('path', { d: arc(0, R, -90, 90), fill: 'url(#tg-face)' }, svg);
  // ASTERN (red) and AHEAD (green) bands, STOP band in the middle
  const d0 = (DEAD * MAX_DEG);
  el('path', { d: arc(R - 16, R - 2, -MAX_DEG - 4, -d0), fill: '#c8443a' }, svg);
  el('path', { d: arc(R - 16, R - 2, d0, MAX_DEG + 4), fill: '#2f8a4c' }, svg);
  el('path', { d: arc(R - 16, R - 2, -d0, d0), fill: '#1c2430' }, svg);
  // ticks: speed steps
  for (const s of [-1, 1]) for (let k = 1; k <= 4; k++) {
    const deg = s * (d0 + ((MAX_DEG - d0) * k) / 4);
    const [x1, y1] = pt(deg, R - 16);
    const [x2, y2] = pt(deg, R - 2);
    el('line', { x1, y1, x2, y2, stroke: '#fff', 'stroke-width': 1.2, opacity: 0.8 }, svg);
  }
  const label = (txt, deg, r, size, colour) => {
    const [x, y] = pt(deg, r);
    const t = el('text', { x, y, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': size, 'font-weight': 800, fill: colour, transform: `rotate(${deg} ${x} ${y})` }, svg);
    t.textContent = txt;
  };
  label('ASTERN', -50, R - 9, 8, '#fff');
  label('AHEAD', 50, R - 9, 8, '#fff');
  label('STOP', 0, R - 9, 7, '#ffc400');
  label('◀ PAST', -50, R - 28, 7.5, '#8a6a3a');
  label('FUTURE ▶', 50, R - 28, 7.5, '#8a6a3a');

  // the lever
  const lever = el('g', { class: 'lever' }, svg);
  el('line', { x1: PX, y1: PY, x2: PX, y2: PY - R + 10, stroke: '#5c3d10', 'stroke-width': 7, 'stroke-linecap': 'round' }, lever);
  el('line', { x1: PX, y1: PY, x2: PX, y2: PY - R + 10, stroke: 'url(#tg-brass)', 'stroke-width': 5, 'stroke-linecap': 'round' }, lever);
  el('circle', { cx: PX, cy: PY - R + 6, r: 9, fill: 'url(#tg-brass)', stroke: '#5c3d10', 'stroke-width': 1.5 }, lever);
  el('circle', { cx: PX, cy: PY, r: 9, fill: 'url(#tg-brass)', stroke: '#5c3d10', 'stroke-width': 1.5 }, svg);
  host.appendChild(svg);

  let f = 0; // lever position, -1..1
  let drag = null;
  let spring = 0;
  const draw = () => {
    lever.setAttribute('transform', `rotate(${f * MAX_DEG} ${PX} ${PY})`);
    svg.setAttribute('aria-valuenow', f.toFixed(2));
  };
  const fromPointer = (e) => {
    const r = svg.getBoundingClientRect();
    const sx = r.width / W;
    const x = (e.clientX - r.left) / sx - PX;
    const y = (e.clientY - r.top) / sx - PY;
    // angle from straight up; below the pivot, go by left/right alone
    const deg = y < -4 ? (Math.atan2(x, -y) * 180) / Math.PI : Math.sign(x) * 90;
    return Math.max(-1, Math.min(1, deg / MAX_DEG));
  };
  const set = (nf) => {
    const before = leverSpeed(f);
    f = nf;
    draw();
    const x = leverSpeed(f);
    if (x !== before) onSpeed(x);
  };
  svg.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    cancelAnimationFrame(spring);
    svg.setPointerCapture?.(e.pointerId);
    drag = e.pointerId;
    svg.classList.add('held');
    onHold?.(true);
    set(fromPointer(e));
  });
  svg.addEventListener('pointermove', (e) => { if (drag === e.pointerId) set(fromPointer(e)); });
  const release = (e) => {
    if (drag !== e.pointerId) return;
    drag = null;
    svg.classList.remove('held');
    if (leverSpeed(f) !== 1) onSpeed(1);
    onHold?.(false);
    // spring back to STOP
    const from = f;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 260);
      f = from * (1 - k) ** 3 * Math.cos(k * 2.2); // quick swing back with a tiny overshoot
      if (k >= 1) f = 0;
      draw();
      if (k < 1) spring = requestAnimationFrame(step);
    };
    spring = requestAnimationFrame(step);
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(ev, release);
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  draw();
  return { get held() { return drag !== null; } };
}
