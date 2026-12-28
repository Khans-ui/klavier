import { beats } from './song.js';

const MAX_HOLD = 4;

/**
 * Macht aus Schritten eine Zeitachse in Schlägen.
 * hand: 'r', 'l' oder 'b' (beide). Schritte ohne Töne dieser Hand fallen weg, ihre Zeit bleibt.
 * Ein Ton klingt, bis dieselbe Hand wieder spielt oder eine Pause kommt, höchstens vier Schläge.
 */
export function buildTimeline(steps, hand = 'b') {
  let time = 0;
  const placed = steps.map((step) => {
    const at = time;
    time += beats(step);
    return { step, at };
  });
  const holdFrom = (index, h) => {
    const next = placed.find(({ step }, k) => k > index && (!step.notes.length || step.notes.some((n) => n.h === h)));
    return Math.min(MAX_HOLD, (next ? next.at : time) - placed[index].at);
  };
  const events = [];
  placed.forEach(({ step, at }, i) => {
    const notes = step.notes
      .filter((n) => hand === 'b' || n.h === hand)
      .map((n) => ({ ...n, dur: holdFrom(i, n.h) }));
    if (notes.length) events.push({ id: step.id, t: at, notes });
  });
  const start = events.length ? Math.floor(events[0].t) : 0;
  const end = events.reduce((max, e) => Math.max(max, ...e.notes.map((n) => e.t + n.dur)), start);
  return { events, start, end };
}

/** Nummer des letzten Schritts, der zur Zeit `t` schon begonnen hat, sonst -1. */
export function eventAt(events, t) {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].t <= t + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Welche Tasten sind zur Zeit `t` unten? Neu angeschlagene heißen 'now', gehaltene 'hold'.
 * Mit `release` geht eine Taste kurz vor dem Ende hoch, damit man Wiederholungen sieht.
 */
export function keysAt(events, t, { release = false } = {}) {
  const keys = new Map();
  const current = eventAt(events, t);
  for (let i = current; i >= 0 && events[i].t > t - MAX_HOLD - 1e-6; i--) {
    for (const n of events[i].notes) {
      const gap = release ? Math.min(0.15, n.dur * 0.2) : 0;
      if (events[i].t + n.dur - gap <= t + 1e-6 || keys.has(n.m)) continue;
      keys.set(n.m, { hand: n.h, finger: n.f, state: i === current ? 'now' : 'hold' });
    }
  }
  return keys;
}
