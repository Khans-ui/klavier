// Pro Abschnitt: erst rechts, dann links, dann beide. Dreimal hintereinander fehlerfrei = sitzt.
export const GOAL = 3;
export const PHASES = { r: 'Rechts', l: 'Links', b: 'Beide' };

/** Was es in diesem Abschnitt zu üben gibt. Spielt nur eine Hand, gibt es nur diese. */
export function phasesOf(steps) {
  const hands = ['r', 'l'].filter((h) => steps.some((s) => s.notes.some((n) => n.h === h)));
  return hands.length === 2 ? ['r', 'l', 'b'] : hands;
}

/**
 * Der Fortschritt hängt am Inhalt, nicht an der Stelle im Lied: Kommt derselbe Abschnitt noch mal vor,
 * sitzt er dort auch. Ändert man seine Töne, fängt er wieder bei null an.
 */
export function phaseKey(steps, phase) {
  const text = steps
    .map((s) => s.notes.filter((n) => phase === 'b' || n.h === phase).map((n) => (phase === 'b' ? n.h : '') + n.m).join('+'))
    .filter(Boolean)
    .join(' ');
  return `${phase}-${hash(text)}`;
}

function hash(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const EMPTY = { streak: 0, done: false };
export const phaseState = (progress, steps, phase) => progress[phaseKey(steps, phase)] ?? EMPTY;

/** Trägt einen Durchgang ein. Was einmal sitzt, bleibt so, auch wenn später ein Fehler passiert. */
export function recordRun(progress, steps, phase, clean) {
  const before = phaseState(progress, steps, phase);
  const streak = clean ? Math.min(GOAL, before.streak + 1) : 0;
  return { ...progress, [phaseKey(steps, phase)]: { streak, done: before.done || streak >= GOAL, last: Date.now() } };
}

export const isDone = (progress, steps) => phasesOf(steps).every((p) => phaseState(progress, steps, p).done);
export const openPhase = (progress, steps) => phasesOf(steps).find((p) => !phaseState(progress, steps, p).done) ?? null;

/** Abschnitte, in denen etwas zu spielen ist. Reine Pausen gibt es nicht zu üben. */
export const playable = (song) => song.sections.filter((s) => phasesOf(s.steps).length);

export function songProgress(song, progress) {
  const sections = playable(song);
  const done = sections.filter((s) => isDone(progress, s.steps)).length;
  const phases = sections.flatMap((s) => phasesOf(s.steps).map((p) => phaseState(progress, s.steps, p)));
  const points = phases.reduce((sum, p) => sum + (p.done ? GOAL : p.streak), 0);
  return { done, total: sections.length, share: phases.length ? points / (phases.length * GOAL) : 0 };
}

/** Wo es weitergeht: der erste Abschnitt, der noch nicht sitzt. */
export function nextSection(song, progress) {
  return playable(song).find((s) => !isDone(progress, s.steps)) ?? null;
}
