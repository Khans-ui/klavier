import { HIGHEST, LOWEST, MIDDLE_C, WHITE_KEYS, isBlack, keyRect } from './notes.js';
import { h } from './ui.js';

export const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Passt die Zeichenfläche an ihre Größe auf dem Bildschirm an. */
export function sizeCanvas(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/** Die ganze Klaviatur in klein: Wo auf dem Klavier bin ich gerade? */
export class Minimap {
  #state = null;

  constructor({ onMove = null } = {}) {
    this.el = h('canvas', { class: `minimap${onMove ? ' movable' : ''}`, 'aria-hidden': 'true' });
    this.colors = { r: cssColor('--hand-r'), l: cssColor('--hand-l') };
    if (onMove) {
      const move = (e) => onMove(((e.clientX - this.el.getBoundingClientRect().left) / this.el.clientWidth) * WHITE_KEYS);
      this.el.addEventListener('pointerdown', (e) => {
        this.el.setPointerCapture(e.pointerId);
        move(e);
      });
      this.el.addEventListener('pointermove', (e) => this.el.hasPointerCapture(e.pointerId) && move(e));
    }
  }

  /** windows: [{ pos, count }], keys: Map Ton → { hand, state } */
  draw(windows, keys) {
    // Nur neu malen, wenn sich etwas geändert hat
    const state = JSON.stringify([windows.map((w) => [w.pos.toFixed(2), w.count]), [...keys].map(([m, k]) => [m, k.hand, k.state]), this.el.clientWidth]);
    if (state === this.#state) return;
    this.#state = state;
    const { ctx, width, height } = sizeCanvas(this.el);
    const unit = width / WHITE_KEYS;
    const inside = (x) => windows.some((w) => x >= w.pos - 0.01 && x < w.pos + w.count - 0.01);
    for (const black of [false, true]) {
      for (let m = LOWEST; m <= HIGHEST; m++) {
        if (isBlack(m) !== black) continue;
        const { x, w } = keyRect(m);
        const key = keys.get(m);
        const lit = inside(x + w / 2);
        if (key) ctx.fillStyle = this.colors[key.hand];
        else if (black) ctx.fillStyle = lit ? '#15181d' : '#0d0f12';
        else ctx.fillStyle = lit ? '#c6cbd4' : '#3a414c';
        ctx.fillRect(x * unit + 0.5, 0, w * unit - 1, black ? height * 0.6 : height);
      }
    }
    // Punkt auf dem mittleren C
    if (!keys.has(MIDDLE_C)) {
      const { x } = keyRect(MIDDLE_C);
      ctx.fillStyle = inside(x) ? '#4a5160' : '#a3abb8';
      ctx.beginPath();
      ctx.arc((x + 0.5) * unit, height * 0.8, Math.min(2.5, height * 0.14), 0, 7);
      ctx.fill();
    }
  }
}
