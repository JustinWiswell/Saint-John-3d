// The followed bus's trip on its card: a line of stops with their timetabled times and the bus
// drawn between the two it is travelling between, then the route's departures that day.
// Everything comes from the published timetable (bus.stopLine() in buses.js).

const ROW = 26; // px per stop row (fixed, so the bus can sit at a fraction between two rows)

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

  /** Draw (or move the bus along) the stop line for the followed bus; null hides it. */
  show(line) {
    if (!line || !line.stops.length) { this.clear(); return; }
    this.el.classList.remove('hidden');
    if (line.key !== this.key) this.build(line);
    this.place(line);
  }

  build(line) {
    this.key = line.key;
    this.el.style.setProperty('--route', line.color);
    const head = document.createElement('div');
    head.className = 'bus-sec';
    head.textContent = `This trip · ${line.stops.length} stops`;
    const list = document.createElement('div');
    list.className = 'bus-stops';
    const rail = document.createElement('div');
    rail.className = 'bus-rail';
    rail.style.height = `${line.stops.length * ROW}px`;
    const done = document.createElement('div');
    done.className = 'bus-rail-done';
    rail.append(done);
    this.rows = line.stops.map((s, i) => {
      const row = document.createElement('div');
      row.className = 'bus-stop';
      row.style.top = `${i * ROW}px`;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      name.textContent = s.name;
      const t = document.createElement('b');
      t.textContent = s.time;
      row.append(dot, name, t);
      rail.append(row);
      return row;
    });
    const bus = document.createElement('div');
    bus.className = 'bus-here';
    bus.textContent = '🚌';
    rail.append(bus);
    list.append(rail);
    const mark = () => { this.touched = performance.now(); };
    list.addEventListener('touchstart', mark, { passive: true });
    list.addEventListener('wheel', mark, { passive: true });
    this.list = list; this.done = done; this.bus = bus;
    this.lastAt = null;
    this.scrolled = false;

    const parts = [head, list];
    if (line.departures.length) {
      const sh = document.createElement('div');
      sh.className = 'bus-sec';
      const n = line.departures.length;
      sh.textContent = `Today from ${line.from} · ${n} trip${n === 1 ? '' : 's'}`;
      const chips = document.createElement('div');
      chips.className = 'bus-deps';
      let mine = null;
      for (const d of line.departures) {
        const c = document.createElement('span');
        c.textContent = d.time;
        if (d.mine) { c.className = 'mine'; mine = c; } else if (d.sec < line.now) c.className = 'past';
        chips.append(c);
      }
      parts.push(sh, chips);
      this.mineChip = mine; this.chips = chips;
    } else this.mineChip = null;
    this.el.replaceChildren(...parts);
    if (this.mineChip) requestAnimationFrame(() => { this.chips.scrollLeft = Math.max(0, this.mineChip.offsetLeft - this.chips.clientWidth / 2 + this.mineChip.offsetWidth / 2); });
  }

  /** Move the bus to its place on the line: past stop i, a fraction f of the way to the next. */
  place(line) {
    const at = line.at;
    if (this.lastAt !== at) this.move(line);
    // keep the bus in view, a third of the way down, unless the person is looking around the list
    if (performance.now() - this.touched > 8000 && this.list.clientHeight) {
      const want = Math.max(0, this.busY - this.list.clientHeight / 3);
      if (Math.abs(this.list.scrollTop - want) > 4) this.list.scrollTo({ top: want, behavior: this.scrolled ? 'smooth' : 'auto' });
      this.scrolled = true;
    }
  }

  move(line) {
    const at = line.at;
    this.lastAt = at;
    const y = at * ROW + ROW / 2;
    this.bus.style.top = `${y}px`;
    this.bus.classList.toggle('waiting', !!line.waiting);
    this.done.style.height = `${y}px`;
    this.busY = y;
    const passed = Math.floor(at + 1e-6);
    const moving = at - passed >= 0.02; // between two stops, not standing at one
    const nextIx = moving ? passed + 1 : passed;
    this.rows.forEach((r, i) => {
      r.classList.toggle('past', i < nextIx && (moving || i < passed));
      r.classList.toggle('next', i === nextIx);
    });
  }
}
