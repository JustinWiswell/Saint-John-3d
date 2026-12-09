// The followed bus on its card, kept small so the bus stays in view: the stop it last called at
// and the one it comes to next, with their timetabled times, and the bus drawn between them as
// far along as it has got. Everything comes from the published timetable (bus.stopLine()).

const ROW = 24; // px per stop row; the bus sits a fraction of the way between the two

export class BusStopsPanel {
  constructor(el) {
    this.el = el;
    this.key = '';
  }

  clear() {
    this.el.replaceChildren();
    this.el.classList.add('hidden');
    this.key = '';
  }

  /** Draw (or move the bus along) the last and next stop for the followed bus; null hides it. */
  show(line) {
    if (!line || !line.stops.length) { this.clear(); return; }
    this.el.classList.remove('hidden');
    const i = Math.floor(line.at + 1e-6);
    const f = line.at - i;
    // waiting at the start, or at the end of the line: one stop with the bus at it
    const one = line.waiting || i >= line.stops.length - 1;
    if (line.key !== this.key) this.build(line, i, one);
    const y = one ? ROW / 2 : ROW / 2 + f * ROW;
    this.bus.style.top = `${y}px`;
    this.done.style.height = `${y}px`;
  }

  build(line, i, one) {
    this.key = line.key;
    this.el.style.setProperty('--route', line.color);
    const rail = document.createElement('div');
    rail.className = 'bus-rail';
    const shown = one ? [[i, line.waiting ? 'Leaves' : 'Last stop']] : [[i, 'Last stop'], [i + 1, 'Next stop']];
    rail.style.height = `${shown.length * ROW}px`;
    const done = document.createElement('div');
    done.className = 'bus-rail-done';
    rail.append(done);
    shown.forEach(([k, label], n) => {
      const s = line.stops[k];
      const row = document.createElement('div');
      row.className = `bus-stop${n === shown.length - 1 ? ' next' : ' past'}`;
      row.style.top = `${n * ROW}px`;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      const em = document.createElement('em');
      em.textContent = `${label} `;
      name.append(em, s.name);
      const t = document.createElement('b');
      t.textContent = s.time;
      row.append(dot, name, t);
      rail.append(row);
    });
    const bus = document.createElement('div');
    bus.className = 'bus-here';
    bus.textContent = '🚌';
    rail.append(bus);
    const note = document.createElement('div');
    note.className = 'bus-note';
    note.textContent = `Stop ${Math.min(i + (one ? 1 : 2), line.stops.length)} of ${line.stops.length} · timetable, no live tracking · `;
    if (line.source) {
      const a = document.createElement('a');
      a.href = line.source.href; a.textContent = line.source.text; a.target = '_blank'; a.rel = 'noopener';
      note.append(a);
    }
    this.done = done; this.bus = bus;
    this.el.replaceChildren(rail, note);
  }
}
