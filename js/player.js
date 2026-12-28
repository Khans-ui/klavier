// Lässt eine Zeitachse im Tempo ablaufen: mit Ton, mit Klick oder stumm.

const AHEAD = 0.2; // So viele Sekunden im Voraus werden Töne eingeplant, damit der Rhythmus ruhig bleibt.
const LATE = 0.2; // Was länger her ist, wird nicht mehr nachgeholt.

export class Player {
  #audio;
  #clock;
  #timer = null;
  #queue = [];
  #anchor = { beat: 0, time: 0 };
  #offset = 0;
  #begun = false;
  #end = 0;
  #onEnd = null;
  tempo = 60;

  constructor(audio, clock = () => performance.now() / 1000) {
    this.#audio = audio;
    this.#clock = clock;
  }

  get running() {
    return this.#timer !== null;
  }

  /** Aktuelle Stelle in Schlägen. Beim Einzählen liegt sie vor dem Anfang. */
  get beat() {
    const { beat, time } = this.#anchor;
    return beat + ((this.#clock() - time) * this.tempo) / 60;
  }

  /** `from`: ab welchem Schlag. `countIn`: so viele Klicks vorher. */
  start({ events, end, from, tempo, sound = false, click = false, countIn = 0, onEnd = null }) {
    this.stop();
    this.tempo = tempo;
    this.#end = end;
    this.#onEnd = onEnd;
    const notes = !sound ? [] : events.filter((e) => e.t >= from).flatMap((e) =>
      e.notes.map((n) => ({ t: e.t, play: (when) => this.#audio.note(n.m, { when, duration: (n.dur * 60) / this.tempo, volume: 0.9 / Math.sqrt(e.notes.length) }) })));
    const firstClick = from - countIn;
    const lastClick = click ? Math.ceil(end) : from;
    const clicks = Array.from({ length: Math.max(0, lastClick - firstClick) }, (_, i) => (
      { t: firstClick + i, play: (when) => this.#audio.click(when) }));
    this.#queue = [...notes, ...clicks].sort((a, b) => a.t - b.t);
    // Kurzer Vorlauf: der Ton braucht auf dem iPhone einen Moment, bis er läuft.
    this.#anchor = { beat: firstClick - (0.5 * tempo) / 60, time: this.#clock() };
    this.#begun = false;
    this.#timer = setInterval(() => this.#pump(), 30);
    this.#pump();
  }

  setTempo(tempo) {
    if (this.running) this.#anchor = { beat: this.beat, time: this.#clock() };
    this.tempo = tempo;
  }

  stop() {
    if (!this.running) return;
    clearInterval(this.#timer);
    this.#timer = null;
    this.#queue = [];
    this.#audio.silence();
  }

  #timeOf(beat) {
    return this.#anchor.time + ((beat - this.#anchor.beat) * 60) / this.tempo;
  }

  #pump() {
    const now = this.#clock();
    if (this.#queue.length) {
      // Abstand zwischen Ton-Uhr und Anzeige-Uhr: bis zum ersten Ton nachmessen, danach fest lassen,
      // damit nichts zittert. Außer die Ton-Uhr ist gesprungen, zum Beispiel nach einem Anruf.
      const offset = this.#audio.now - now;
      if (!this.#begun || Math.abs(offset - this.#offset) > 0.2) this.#offset = offset;
    }
    while (this.#queue.length && this.#timeOf(this.#queue[0].t) < now + AHEAD) {
      const item = this.#queue.shift();
      const due = this.#timeOf(item.t);
      this.#begun = true;
      if (due > now - LATE) item.play(Math.max(this.#audio.now, due + this.#offset));
    }
    if (now >= this.#timeOf(this.#end)) {
      clearInterval(this.#timer);
      this.#timer = null;
      this.#onEnd?.();
    }
  }
}
