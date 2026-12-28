import { HIGHEST, LOWEST, MIDDLE_C, WHITE_KEYS, isBlack, keyRect, noteName } from './notes.js';
import { h } from './ui.js';

/** Die Klaviatur. Alle 88 Tasten sind da, zu sehen ist nur der eingestellte Ausschnitt. */
export class Keyboard {
  #strip;
  #keys = new Map();
  #shown = new Map();
  unit = 0;

  constructor({ flats = false, onKey = null } = {}) {
    this.#strip = h('div', { class: 'keys' });
    for (let m = LOWEST; m <= HIGHEST; m++) {
      const { x, w } = keyRect(m);
      const key = h('div', {
        class: `key ${isBlack(m) ? 'black' : 'white'}${m === MIDDLE_C ? ' middle' : ''}`,
        'data-m': m,
        role: onKey && 'button', 'aria-label': onKey && noteName(m, flats),
      }, h('span', { class: 'finger' }), h('span', { class: 'name' }, noteName(m, flats)));
      key.style.setProperty('--x', x);
      key.style.setProperty('--w', w);
      this.#keys.set(m, key);
      this.#strip.append(key);
    }
    this.el = h('div', { class: 'keyboard' }, this.#strip);
    if (onKey) {
      // Jeder Finger meldet sich einzeln, so gehen auch Akkorde auf einmal.
      this.#strip.addEventListener('pointerdown', (e) => {
        const key = e.target.closest('.key');
        if (!key) return;
        e.preventDefault();
        onKey(Number(key.dataset.m));
      });
    }
  }

  /** Stellt ein, wie viele weiße Tasten in die Breite passen. */
  fit(width, count) {
    this.unit = width / count;
    this.#strip.style.setProperty('--kw', `${this.unit}px`);
    this.#strip.style.width = `${this.unit * WHITE_KEYS}px`;
  }

  scrollTo(pos) {
    this.#strip.style.transform = `translate3d(${-pos * this.unit}px, 0, 0)`;
  }

  /** keys: Map Ton → { hand, finger, state }. state: now, hold, next oder pick. */
  show(keys) {
    for (const m of this.#shown.keys()) if (!keys.has(m)) this.#paint(m, null);
    for (const [m, k] of keys) {
      const old = this.#shown.get(m);
      if (!old || old.hand !== k.hand || old.finger !== k.finger || old.state !== k.state) this.#paint(m, k);
    }
    this.#shown = new Map(keys);
  }

  /** Lässt die angezeigten Tasten kurz aufleuchten, damit man auch Wiederholungen bemerkt. */
  pulse() {
    for (const [m, k] of this.#shown) {
      if (k.state !== 'now') continue;
      this.#keys.get(m).animate([{ filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }], { duration: 260, easing: 'ease-out' });
    }
  }

  #paint(m, k) {
    const key = this.#keys.get(m);
    if (!key) return;
    if (k) key.dataset.hand = k.hand;
    else delete key.dataset.hand;
    if (k) key.dataset.state = k.state;
    else delete key.dataset.state;
    key.firstChild.textContent = k?.finger ?? '';
  }
}
