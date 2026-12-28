// Klavierklang aus 30 kurzen Aufnahmen (jeder dritte Halbton, die anderen werden umgestimmt) und der Klick.

const FIRST = 21;
const STEP = 3;
const COUNT = 30;
const RATE = 44100;
const nearest = (m) => FIRST + Math.min(COUNT - 1, Math.max(0, Math.round((m - FIRST) / STEP))) * STEP;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class PianoAudio {
  #ctx = null;
  #out = null;
  #samples = new Map();
  #voices = new Set();
  #loading = null;
  #nap = null;
  #asked = null; // seit wann der Ton aufwachen soll
  #seen = null; // letzter Stand der Ton-Uhr
  /** Ist an, solange eine Ansicht offen ist, die Töne spielt. Dann weckt jeder Tipp den Ton (siehe main.js). */
  wanted = false;
  loaded = false;

  /** Lädt die Aufnahmen. Geht schon vor dem ersten Tipp. */
  load() {
    this.#loading ??= (async () => {
      const decoder = new OfflineAudioContext(1, 1, RATE);
      await Promise.all(Array.from({ length: COUNT }, async (_, i) => {
        const m = FIRST + i * STEP;
        try {
          const response = await fetch(`sound/${m}.mp3`);
          if (!response.ok) throw new Error(`${response.status}`);
          const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
          this.#samples.set(m, { buffer, offset: onset(buffer) });
        } catch (error) {
          console.warn('Aufnahme fehlt:', m, error); // dann springt der Ersatzklang ein
        }
      }));
      this.loaded = true;
    })();
    return this.#loading;
  }

  #context() {
    if (this.#ctx && this.#ctx.state !== 'closed') return this.#ctx;
    // Ohne das bleibt der Ton stumm, wenn am iPhone der Stummschalter an ist.
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* ältere Geräte */ }
    const ctx = new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: 'interactive' });
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.#out = ctx.createGain();
    this.#out.connect(limiter);
    this.#ctx = ctx;
    return ctx;
  }

  /** Macht den Ton startklar. Muss beim ersten Mal aus einem Tipp heraus laufen, sonst sperrt iOS ihn. */
  async ready() {
    clearTimeout(this.#nap);
    if (this.#stuck()) this.#discard();
    const ctx = this.#context();
    if (ctx.state !== 'running') {
      this.#asked ??= performance.now();
      try {
        await Promise.race([ctx.resume(), wait(600)]);
      } catch { /* zum Beispiel während eines Anrufs */ }
    }
    if (ctx.state !== 'running') return false;
    this.#asked = null;
    return true;
  }

  /** Nach einem Anruf oder App-Wechsel hängt der Ton auf dem iPhone manchmal fest. Dann hilft nur neu anfangen. */
  #stuck() {
    if (!this.#ctx) return false;
    const { state, currentTime } = this.#ctx;
    const now = performance.now();
    if (state !== 'running') return this.#asked !== null && now - this.#asked > 3000;
    const before = this.#seen;
    if (before && now - before.at < 500) return false;
    this.#seen = { at: now, currentTime };
    return before?.currentTime === currentTime;
  }

  #discard() {
    this.#ctx.close().catch(() => {});
    this.#ctx = this.#out = this.#asked = this.#seen = null;
    this.#voices.clear();
  }

  /** Eine angetippte Taste anspielen. */
  tap(m) {
    this.ready().then((ok) => ok && this.note(m, { volume: 0.8 }));
  }

  /** Ton aus und nach einem Moment schlafen legen, das spart Akku. */
  rest() {
    this.wanted = false;
    this.silence();
    clearTimeout(this.#nap);
    this.#nap = setTimeout(() => this.sleep(), 4000);
  }

  sleep() {
    clearTimeout(this.#nap);
    this.silence();
    this.#asked = this.#seen = null;
    this.#ctx?.suspend().catch(() => {});
  }

  get now() {
    return this.#context().currentTime;
  }

  /** Spielt einen Ton. `duration` in Sekunden, ohne Angabe klingt er von selbst aus. */
  note(m, { when = this.now, duration = null, volume = 1 } = {}) {
    const ctx = this.#context();
    if (ctx.state !== 'running') return; // sonst käme später alles auf einmal
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, when);
    gain.connect(this.#out);
    const key = nearest(m);
    const sample = this.#samples.get(key);
    let sources;
    if (sample) {
      const source = ctx.createBufferSource();
      source.buffer = sample.buffer;
      source.playbackRate.value = 2 ** ((m - key) / 12);
      source.connect(gain);
      source.start(when, sample.offset);
      sources = [source];
    } else {
      sources = plainTone(ctx, m, when, gain);
    }
    if (duration !== null) {
      gain.gain.setTargetAtTime(0, when + duration, 0.06);
      sources.forEach((s) => s.stop(when + duration + 0.5));
    }
    this.#track(sources, gain);
  }

  click(when) {
    const ctx = this.#context();
    if (ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 1700;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.5, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(gain).connect(this.#out);
    osc.start(when);
    osc.stop(when + 0.06);
    this.#track([osc], gain);
  }

  silence() {
    if (!this.#ctx) return;
    const now = this.#ctx.currentTime;
    for (const { sources, gain } of this.#voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.03);
      sources.forEach((s) => s.stop(now + 0.15));
    }
    this.#voices.clear();
  }

  #track(sources, gain) {
    const voice = { sources, gain };
    this.#voices.add(voice);
    sources[0].onended = () => {
      this.#voices.delete(voice);
      gain.disconnect();
    };
  }
}

/** MP3 beginnt je nach Browser mit etwas Stille. Wo fängt der Ton wirklich an? */
function onset(buffer) {
  const data = buffer.getChannelData(0);
  const limit = Math.min(data.length, RATE / 5);
  let peak = 0;
  for (let i = 0; i < limit; i++) peak = Math.max(peak, Math.abs(data[i]));
  for (let i = 0; i < limit; i++) if (Math.abs(data[i]) > peak * 0.02) return Math.max(0, i / buffer.sampleRate - 0.002);
  return 0;
}

function plainTone(ctx, m, when, out) {
  const base = 440 * 2 ** ((m - 69) / 12);
  return [[1, 0.35, 1.6], [2, 0.14, 0.9], [3, 0.07, 0.6]].map(([k, level, length]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = base * k;
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(gain).connect(out);
    osc.start(when);
    osc.stop(when + length);
    return osc;
  });
}

export const audio = new PianoAudio();
