import { WHITE_KEYS, whiteSpan } from './notes.js';

// Rechnet aus, welcher Ausschnitt der Klaviatur zu sehen ist und wann er weiterrückt.
// Alle Maße in weißen Tasten.

export const PANE_GAP = 14;
const BIG_KEY = 42;
const SPLIT_KEY = 33;

const size = ([lo, hi]) => hi - lo + 1;
const join = (a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const centre = ([lo, hi], count) => clamp(Math.round((lo + hi + 1 - count) / 2), 0, WHITE_KEYS - count);

export const notesRange = (notes) => (notes.length ? notes.map((n) => whiteSpan(n.m)).reduce(join) : null);

/** Ein Ausschnitt für eine Reihe von Schritten: { count: sichtbare Tasten, pos: linke Taste je Schritt }. */
export function planPane(noteLists, { min, max }) {
  const ranges = noteLists.map(notesRange);
  const used = ranges.filter(Boolean);
  if (!used.length) return { count: min, pos: ranges.map(() => 23) };

  const whole = used.reduce(join);
  if (size(whole) <= max) {
    const count = clamp(size(whole) + 2, Math.min(min, max), max);
    return { count, pos: ranges.map(() => centre(whole, count)) };
  }

  const count = Math.max(max, ...used.map(size));
  const nextFrom = (i) => ranges.slice(i).find(Boolean);
  let pos = null;
  return {
    count,
    pos: ranges.map((range, i) => {
      const next = nextFrom(i + 1);
      // Spielt die Hand gerade nicht, rückt der Ausschnitt erst einen Schritt vor ihrem Einsatz weiter.
      let need = range ?? (pos === null ? next : ranges[i + 1]);
      if (range && next && size(join(range, next)) <= count) need = join(range, next);
      if (need && (pos === null || need[0] < pos || need[1] > pos + count - 1)) {
        let fit = need;
        for (const later of ranges.slice(i + 1).filter(Boolean)) {
          if (size(join(fit, later)) > count) break;
          fit = join(fit, later);
        }
        pos = centre(fit, count);
      }
      return pos;
    }),
  };
}

/**
 * Ausschnitte für die Übungsansicht. Normal ist es einer.
 * Liegen die Hände weit auseinander, bekommt jede ihren eigenen, damit die Tasten groß bleiben.
 */
export function planExcerpt(events, { hand, width }) {
  const max = Math.max(7, Math.floor(width / BIG_KEY));
  const single = { min: 10, max };
  const notes = events.map((e) => e.notes);
  const whole = notesRange(notes.flat());
  const hands = new Set(notes.flat().map((n) => n.h));
  if (hand !== 'b' || hands.size < 2 || !whole || size(whole) <= max) {
    return [{ hand, ...planPane(notes, single) }];
  }
  const half = Math.max(7, Math.floor((width - PANE_GAP) / 2 / SPLIT_KEY));
  return ['l', 'r'].map((h) => ({
    hand: h,
    ...planPane(notes.map((list) => list.filter((n) => n.h === h)), { min: 8, max: half }),
  }));
}
