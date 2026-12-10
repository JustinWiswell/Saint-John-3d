// A bus trip as a line of stop nodes on a card, filling in green as the bus goes: the line and
// each stop it has reached turn green, up to the bus (🚌) between the stop it left and the next.
// The bus card shows just those two stops, so the card stays small and the bus stays in view.
// A stop's card shows the whole route of the next bus to call there, with the stop marked.
// Everything comes from the published timetable (stopLine() in buses.js).

const ROW = 24; // px per stop row; the bus sits a fraction of the way between two

export class BusStopsPanel {
  constructor(el) {
    this.el = el;
    this.key = '';
    this.touched = -Infinity; // the last time the person scrolled the stop list themselves
  }

  clear() {
    this.el.replaceChildren();
    this.el.classList.add('hidden');
    this.key = '';
  }

  /**
   * line: { key, stops: [{ name, time }], at (stop index + fraction to the next, or null when the
   * bus isn't on this trip yet), waiting, here (the tapped stop's index), full, title, note, source }.
   * null hides the panel.
   */
  show(line) {
    if (!line || !line.stops.length) { this.clear(); return; }
    this.el.classList.remove('hidden');
    const at = line.at;
    const i = at == null ? 0 : Math.floor(at + 1e-6);
    // the window of stops shown: the whole trip, or the stop the bus left and the next one
    let first = 0; let last = line.stops.length - 1;
    if (!line.full) {
      first = i;
      last = line.waiting || i >= line.stops.length - 1 ? i : i + 1;
    }
    if (line.key !== `${this.key}` || this.first !== first || this.last !== last) this.build(line, first, last);
    // the bus and the green fill up to it
    if (at == null) {
      this.bus.style.display = 'none';
      this.done.style.height = '0px';
    } else {
      const y = (Math.min(Math.max(at, first), last) - first) * ROW + ROW / 2;
      this.bus.style.display = '';
      this.bus.style.top = `${y}px`;
      this.done.style.height = `${y - ROW / 2}px`;
      this.rows.forEach((r, n) => r.classList.toggle('done', first + n <= at + 0.02));
      this.busY = y;
    }
    if (line.full) this.follow(line);
  }

  /** Keep the bus (or the tapped stop) in view in a long list, unless the person scrolled it. */
  follow(line) {
    if (performance.now() - this.touched < 8000 || !this.list.clientHeight) return;
    const y = line.at == null ? line.here * ROW + ROW / 2 : this.busY;
    const want = Math.max(0, y - this.list.clientHeight / 3);
    if (Math.abs(this.list.scrollTop - want) > 4) this.list.scrollTo({ top: want, behavior: this.scrolled ? 'smooth' : 'auto' });
    this.scrolled = true;
  }

  build(line, first, last) {
    this.key = line.key; this.first = first; this.last = last;
    this.scrolled = false;
    const parts = [];
    if (line.title) {
      const h = document.createElement('div');
      h.className = 'bus-sec';
      h.textContent = line.title;
      parts.push(h);
    }
    const rail = document.createElement('div');
    rail.className = 'bus-rail';
    rail.style.height = `${(last - first + 1) * ROW}px`;
    const done = document.createElement('div');
    done.className = 'bus-rail-done';
    rail.append(done);
    this.rows = [];
    for (let k = first; k <= last; k++) {
      const s = line.stops[k];
      const row = document.createElement('div');
      row.className = `bus-stop${k === line.here ? ' here' : ''}`;
      row.style.top = `${(k - first) * ROW}px`;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      if (!line.full) {
        const em = document.createElement('em');
        em.textContent = k === first && k !== last ? 'Last stop ' : line.waiting ? 'Leaves ' : k === line.stops.length - 1 && k === first ? 'Last stop ' : 'Next stop ';
        name.append(em);
      }
      name.append(s.name);
      const t = document.createElement('b');
      t.textContent = s.time;
      row.append(dot, name, t);
      rail.append(row);
      this.rows.push(row);
    }
    const bus = document.createElement('div');
    bus.className = 'bus-here'; // a dot on the leading edge of the green
    rail.append(bus);
    this.done = done; this.bus = bus;
    if (line.full) {
      const list = document.createElement('div');
      list.className = 'bus-list';
      list.append(rail);
      const mark = () => { this.touched = performance.now(); };
      list.addEventListener('touchstart', mark, { passive: true });
      list.addEventListener('wheel', mark, { passive: true });
      this.list = list;
      parts.push(list);
    } else parts.push(rail);
    const note = document.createElement('div');
    note.className = 'bus-note';
    note.textContent = `${line.note ? `${line.note} · ` : ''}timetable, no live tracking · `;
    if (line.source) {
      const a = document.createElement('a');
      a.href = line.source.href; a.textContent = line.source.text; a.target = '_blank'; a.rel = 'noopener';
      note.append(a);
    }
    parts.push(note);
    this.el.replaceChildren(...parts);
  }
}
