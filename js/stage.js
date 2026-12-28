import { PANE_GAP, planExcerpt } from './excerpt.js';
import { Keyboard } from './keyboard.js';
import { Minimap, cssColor, sizeCanvas } from './minimap.js';
import { WHITE_KEYS, isBlack, keyRect, noteName } from './notes.js';
import { eventAt, keysAt } from './timeline.js';
import { h } from './ui.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Die Bühne beim Üben: kleine Übersicht, fallende Balken und darunter die Klaviatur.
 * Liegen die Hände weit auseinander, gibt es zwei Klaviaturen nebeneinander.
 */
export class Stage {
  #timeline = { events: [], start: 0, end: 0 };
  #hand = 'b';
  #panes = [];
  #beat = 0;
  #goal = 0;
  #source = null;
  #raf = 0;
  #last = 0;
  #scale = 40;
  #flash = false;

  constructor({ flats = false, onKey = null } = {}) {
    this.flats = flats;
    this.onKey = onKey;
    this.minimap = new Minimap();
    this.row = h('div', { class: 'panes' });
    this.el = h('div', { class: 'stage' }, this.minimap.el, this.row);
    this.row.style.gap = `${PANE_GAP}px`;
    this.colors = { r: cssColor('--hand-r'), l: cssColor('--hand-l'), ink: cssColor('--ink'), grid: cssColor('--grid') };
    this.observer = new ResizeObserver(() => this.#rebuild());
    this.observer.observe(this.row);
  }

  destroy() {
    this.observer.disconnect();
    cancelAnimationFrame(this.#raf);
  }

  /** Zeigt eine neue Zeitachse, Stelle ist wieder der Anfang. */
  load(timeline, hand) {
    this.#timeline = timeline;
    this.#hand = hand;
    this.#source = null;
    this.#beat = this.#goal = timeline.events[0]?.t ?? 0;
    // Balken so hoch, dass auch auf dem kürzesten Schritt noch ein Name Platz hat
    const gaps = timeline.events.slice(1).map((e, i) => e.t - timeline.events[i].t);
    this.#scale = Math.min(140, Math.max(40, 36 / Math.min(...gaps, 1)));
    this.#rebuild();
  }

  /** Zu einer Stelle gehen und dort stehen bleiben. */
  goTo(beat, { jump = false } = {}) {
    this.#source = null;
    this.#goal = beat;
    this.#flash = !jump;
    if (jump || calm.matches) this.#beat = beat;
    this.#request();
  }

  /** Läuft mit: `source()` liefert laufend die aktuelle Stelle. */
  follow(source) {
    this.#source = source;
    this.#request();
  }

  #rebuild() {
    const width = this.row.clientWidth;
    if (!width) return;
    const plan = planExcerpt(this.#timeline.events, { hand: this.#hand, width });
    const same = plan.length === this.#panes.length && plan.every((p, i) => p.hand === this.#panes[i].hand);
    if (!same) {
      this.#panes = plan.map(({ hand }) => {
        const keyboard = new Keyboard({ flats: this.flats, onKey: this.onKey });
        const canvas = h('canvas', { class: 'fall' });
        return { hand, keyboard, canvas, el: h('div', { class: 'pane' }, canvas, keyboard.el) };
      });
      this.row.replaceChildren(...this.#panes.map((p) => p.el));
    }
    const paneWidth = (width - PANE_GAP * (plan.length - 1)) / plan.length;
    this.#panes.forEach((pane, i) => {
      pane.count = plan[i].count;
      pane.pos = plan[i].pos;
      pane.keyboard.fit(paneWidth, pane.count);
      pane.x = this.#windowAt(pane);
    });
    this.#draw();
  }

  #windowAt(pane) {
    if (!pane.pos.length) return Math.max(0, Math.min(WHITE_KEYS - pane.count, 23 - Math.floor(pane.count / 2)));
    const beat = this.#source ? this.#beat : this.#goal;
    return pane.pos[Math.max(0, eventAt(this.#timeline.events, beat))];
  }

  #request() {
    if (this.#raf) return;
    this.#last = performance.now();
    this.#raf = requestAnimationFrame((t) => this.#frame(t));
  }

  #frame(time) {
    this.#raf = 0;
    const dt = Math.min(0.1, Math.max(0, (time - this.#last) / 1000));
    this.#last = time;
    let moving = false;
    const ease = (from, to, pace, snap) => {
      if (Math.abs(to - from) < snap || calm.matches) return to;
      moving = true;
      return from + (to - from) * (1 - Math.exp(-dt / pace));
    };
    if (this.#source) {
      this.#beat = this.#source();
      moving = true;
    } else {
      this.#beat = ease(this.#beat, this.#goal, 0.06, 0.005);
    }
    for (const pane of this.#panes) pane.x = ease(pane.x, this.#windowAt(pane), 0.09, 0.01);
    this.#draw();
    if (this.#flash) {
      this.#flash = false;
      for (const pane of this.#panes) pane.keyboard.pulse();
    }
    if (moving) this.#raf = requestAnimationFrame((t) => this.#frame(t));
  }

  #keys() {
    const { events } = this.#timeline;
    if (!this.#source) return keysAt(events, this.#goal);
    const first = events[0];
    // Beim Einzählen schon zeigen, womit es losgeht
    if (first && this.#beat < first.t) {
      return new Map(first.notes.map((n) => [n.m, { hand: n.h, finger: n.f, state: 'next' }]));
    }
    return keysAt(events, this.#beat, { release: true });
  }

  #draw() {
    const keys = this.#keys();
    for (const pane of this.#panes) {
      pane.keyboard.scrollTo(pane.x);
      pane.keyboard.show(keys);
      this.#drawBars(pane);
    }
    this.minimap.draw(this.#panes.map((p) => ({ pos: p.x, count: p.count })), keys);
  }

  #drawBars(pane) {
    const { ctx, width, height } = sizeCanvas(pane.canvas);
    const unit = pane.keyboard.unit;
    const beat = this.#beat;
    const scale = this.#scale;

    // Feine Linie vor jedem C, zur Orientierung
    ctx.fillStyle = this.colors.grid;
    for (let c = 2; c < WHITE_KEYS; c += 7) ctx.fillRect(Math.round((c - pane.x) * unit) - 0.5, 0, 1, height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const event of this.#timeline.events) {
      if (event.t > beat + height / scale) break;
      for (const n of event.notes) {
        if (event.t + n.dur < beat || (pane.hand !== 'b' && n.h !== pane.hand)) continue;
        const { x, w } = keyRect(n.m);
        const inset = isBlack(n.m) ? 0 : unit * 0.08;
        const left = (x - pane.x) * unit + inset;
        const wide = w * unit - inset * 2;
        if (left > width || left + wide < 0) continue;
        const foot = height - (event.t - beat) * scale;
        const top = Math.max(-20, foot - n.dur * scale + 4);
        const bottom = Math.min(height + 10, foot);
        const held = event.t < beat - 0.02;
        ctx.globalAlpha = held ? 0.5 : 1;
        ctx.fillStyle = this.colors[n.h];
        ctx.beginPath();
        ctx.roundRect(left, top, wide, Math.max(4, bottom - top), Math.min(8, wide / 3));
        ctx.fill();
        if (isBlack(n.m)) {
          // Schwarze Tasten etwas dunkler
          ctx.fillStyle = 'rgb(0 0 0 / 0.24)';
          ctx.fill();
        }
        if (held) continue;
        this.#label(ctx, n, left + wide / 2, foot, wide, foot - top);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Notenname und Finger auf einem Balken. Ist er zu flach, stehen sie nebeneinander. */
  #label(ctx, n, x, foot, wide, tall) {
    const name = noteName(n.m, this.flats);
    const big = Math.min(20, wide * 0.52);
    const small = big * 0.85;
    ctx.fillStyle = this.colors.ink;
    ctx.font = `700 ${big}px ${FONT}`;
    if (!n.f || tall > big + 27) {
      ctx.fillText(name, x, foot - 9);
      if (!n.f) return;
      ctx.font = `600 ${small}px ${FONT}`;
      ctx.fillText(n.f, x, foot - 13 - big);
      return;
    }
    const nameWidth = ctx.measureText(name).width;
    ctx.font = `600 ${small}px ${FONT}`;
    const total = nameWidth + 5 + ctx.measureText(n.f).width;
    const fits = total < wide - 8;
    if (fits) ctx.fillText(n.f, x + total / 2 - ctx.measureText(n.f).width / 2, foot - 9);
    ctx.font = `700 ${big}px ${FONT}`;
    ctx.fillText(name, fits ? x - total / 2 + nameWidth / 2 : x, foot - 9);
  }
}

const FONT = 'ui-rounded, -apple-system, system-ui, sans-serif';
