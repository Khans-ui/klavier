import { HIGHEST, LOWEST } from './notes.js';

// Ein Lied besteht aus Abschnitten, ein Abschnitt aus Schritten.
// Schritt: { id, notes: [{ m: Ton, h: 'r' | 'l', f: Finger 1–5 oder null }], len: Schläge oder null }
// Ein Schritt ohne Töne ist eine Pause. Alle Funktionen geben ein neues Lied zurück,
// das alte bleibt unverändert. So ist „Rückgängig“ einfach.

export const LENGTHS = [
  [0.25, '¼', 'Sechzehntel'],
  [0.5, '½', 'Achtel'],
  [0.75, '¾', 'Achtel mit Punkt'],
  [1, '1', 'Viertel'],
  [1.5, '1½', 'Viertel mit Punkt'],
  [2, '2', 'Halbe'],
  [3, '3', 'Halbe mit Punkt'],
  [4, '4', 'Ganze'],
];
export const lengthLabel = (len) => LENGTHS.find(([v]) => v === len)?.[1] ?? String(len).replace('.', ',');

export const SECTION_BEATS = 8;
export const TEMPO = { min: 20, max: 200, start: 60 };

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const beats = (step) => step.len ?? 1;
export const sectionBeats = (section) => section.steps.reduce((sum, s) => sum + beats(s), 0);
export const allSteps = (song) => song.sections.flatMap((s) => s.steps);

export function newSong(title) {
  const now = Date.now();
  return { id: newId(), title, tempo: TEMPO.start, flats: false, sections: [], created: now, updated: now };
}

export const newStep = (notes = [], len = null) => ({ id: newId(), notes: sortNotes(notes), len });
export const sortNotes = (notes) => [...notes].sort((a, b) => a.m - b.m);

export function findStep(song, stepId) {
  for (const [s, section] of song.sections.entries()) {
    const i = section.steps.findIndex((step) => step.id === stepId);
    if (i >= 0) return { s, i, section, step: section.steps[i] };
  }
  return null;
}

const withSections = (song, sections) => ({ ...song, sections: sections.filter((s) => s.steps.length) });
const mapSection = (song, index, change) =>
  withSections(song, song.sections.map((s, k) => (k === index ? { ...s, steps: change(s.steps) } : s)));

/**
 * Fügt einen Schritt nach `afterId` ein, ohne `afterId` ganz hinten.
 * Hinten beginnt nach acht Schlägen von allein ein neuer Abschnitt.
 */
export function addStep(song, step, afterId = null) {
  const at = afterId && findStep(song, afterId);
  const lastSection = song.sections.at(-1);
  if (at && !(at.section === lastSection && at.i === lastSection.steps.length - 1)) {
    return mapSection(song, at.s, (steps) => steps.toSpliced(at.i + 1, 0, step));
  }
  if (!lastSection || sectionBeats(lastSection) >= SECTION_BEATS) {
    return { ...song, sections: [...song.sections, { id: newId(), steps: [step] }] };
  }
  return mapSection(song, song.sections.length - 1, (steps) => [...steps, step]);
}

export function updateStep(song, stepId, change) {
  const at = findStep(song, stepId);
  if (!at) return song;
  return mapSection(song, at.s, (steps) => steps.with(at.i, { ...at.step, ...change }));
}

export function removeStep(song, stepId) {
  const at = findStep(song, stepId);
  return at ? mapSection(song, at.s, (steps) => steps.toSpliced(at.i, 1)) : song;
}

/** Tauscht einen Schritt mit seinem Nachbarn. Die Abschnitte behalten ihre Länge. */
export function moveStep(song, stepId, dir) {
  const steps = allSteps(song);
  const from = steps.findIndex((s) => s.id === stepId);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= steps.length) return song;
  [steps[from], steps[to]] = [steps[to], steps[from]];
  let start = 0;
  return {
    ...song,
    sections: song.sections.map((s) => ({ ...s, steps: steps.slice(start, (start += s.steps.length)) })),
  };
}

const copyOf = (step) => ({ ...step, id: newId(), notes: step.notes.map((n) => ({ ...n })) });

export function copyStep(song, stepId) {
  const at = findStep(song, stepId);
  if (!at) return { song, id: null };
  const copy = copyOf(at.step);
  return { song: mapSection(song, at.s, (steps) => steps.toSpliced(at.i + 1, 0, copy)), id: copy.id };
}

export function copySectionToEnd(song, sectionId) {
  const section = song.sections.find((s) => s.id === sectionId);
  if (!section) return song;
  return { ...song, sections: [...song.sections, { id: newId(), steps: section.steps.map(copyOf) }] };
}

export const removeSection = (song, sectionId) => ({
  ...song,
  sections: song.sections.filter((s) => s.id !== sectionId),
});

/** Ab diesem Schritt beginnt ein neuer Abschnitt. */
export function splitBefore(song, stepId) {
  const at = findStep(song, stepId);
  if (!at || at.i === 0) return song;
  const { id, steps } = at.section;
  return {
    ...song,
    sections: song.sections.toSpliced(at.s, 1,
      { id, steps: steps.slice(0, at.i) },
      { id: newId(), steps: steps.slice(at.i) }),
  };
}

/** Hängt den Abschnitt, der mit diesem Schritt beginnt, an den davor. */
export function joinWithPrevious(song, stepId) {
  const at = findStep(song, stepId);
  if (!at || at.i !== 0 || at.s === 0) return song;
  const before = song.sections[at.s - 1];
  return {
    ...song,
    sections: song.sections.toSpliced(at.s - 1, 2, { id: before.id, steps: [...before.steps, ...at.section.steps] }),
  };
}

/** Teilt das ganze Lied neu in Abschnitte mit ungefähr `size` Schlägen. */
export function resplit(song, size) {
  const sections = [];
  let sum = 0;
  for (const step of allSteps(song)) {
    if (!sections.length || sum >= size) {
      sections.push({ id: newId(), steps: [] });
      sum = 0;
    }
    sections.at(-1).steps.push(step);
    sum += beats(step);
  }
  // Ein kurzer Rest am Ende kommt noch zum letzten Abschnitt dazu.
  if (sections.length > 1 && sum < size / 3) {
    const rest = sections.pop();
    sections.at(-1).steps.push(...rest.steps);
  }
  return { ...song, sections };
}

/** Prüft ein Lied aus einer Datei und bringt es in Form. Unbrauchbares ergibt null. */
export function cleanSong(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections)) return null;
  const seen = new Set();
  const id = (value) => {
    const ok = typeof value === 'string' && /^[\w-]{1,64}$/.test(value) && !seen.has(value);
    const result = ok ? value : newId();
    seen.add(result);
    return result;
  };
  const time = (value) => (Number.isFinite(value) && value > 0 ? value : Date.now());
  const song = {
    id: id(raw.id),
    title: String(raw.title ?? '').trim().slice(0, 80) || 'Ohne Titel',
    tempo: Number.isFinite(raw.tempo) ? Math.round(Math.min(TEMPO.max, Math.max(TEMPO.min, raw.tempo))) : TEMPO.start,
    flats: raw.flats === true,
    created: time(raw.created),
    updated: time(raw.updated),
  };
  const sections = raw.sections.map((section) => ({
    id: id(section?.id),
    steps: (Array.isArray(section?.steps) ? section.steps : []).map((step) => ({
      id: id(step?.id),
      notes: cleanNotes(step?.notes),
      len: Number.isFinite(step?.len) && step.len > 0 && step.len <= 16 ? step.len : null,
    })),
  }));
  return withSections(song, sections);
}

function cleanNotes(raw) {
  const notes = new Map();
  for (const n of Array.isArray(raw) ? raw : []) {
    if (!Number.isInteger(n?.m) || n.m < LOWEST || n.m > HIGHEST || notes.has(n.m)) continue;
    const finger = Number.isInteger(n.f) && n.f >= 1 && n.f <= 5 ? n.f : null;
    notes.set(n.m, { m: n.m, h: n.h === 'l' ? 'l' : 'r', f: finger });
  }
  return sortNotes(notes.values());
}
