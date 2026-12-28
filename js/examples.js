import { newId, resplit } from './song.js';

// Nur zum Ausprobieren: eine Tonleiter und ein gemeinfreies Kinderlied.

const r = (m, f) => ({ m, h: 'r', f });
const l = (m, f) => ({ m, h: 'l', f });
const song = (title, tempo, steps) => {
  const now = Date.now();
  return resplit({
    id: newId(), title, tempo, flats: false, created: now, updated: now,
    sections: [{ id: newId(), steps: steps.map(([notes, len]) => ({ id: newId(), notes, len })) }],
  }, 8);
};

function scale() {
  const tones = [60, 62, 64, 65, 67, 69, 71, 72];
  const right = [1, 2, 3, 1, 2, 3, 4, 5];
  const left = [5, 4, 3, 2, 1, 3, 2, 1];
  const up = tones.map((m, i) => [[l(m - 12, left[i]), r(m, right[i])], 1]);
  const down = up.slice(0, -1).reverse();
  down[down.length - 1] = [down.at(-1)[0], 2];
  return song('C-Dur-Tonleiter', 60, [...up, ...down]);
}

function ducklings() {
  const C = [l(48, 5), l(52, 3), l(55, 1)];
  const F = [l(48, 5), l(53, 2), l(57, 1)];
  const G = [l(47, 5), l(50, 3), l(55, 1)];
  return song('Alle meine Entchen', 80, [
    [[...C, r(60, 1)], 1], [[r(62, 2)], 1], [[r(64, 3)], 1], [[r(65, 4)], 1],
    [[...C, r(67, 5)], 2], [[r(67, 5)], 2],
    [[...F, r(69, 5)], 1], [[r(69, 5)], 1], [[r(69, 5)], 1], [[r(69, 5)], 1],
    [[...C, r(67, 4)], 4],
    [[...F, r(69, 5)], 1], [[r(69, 5)], 1], [[r(69, 5)], 1], [[r(69, 5)], 1],
    [[...C, r(67, 4)], 4],
    [[...G, r(65, 4)], 1], [[r(65, 4)], 1], [[r(65, 4)], 1], [[r(65, 4)], 1],
    [[...C, r(64, 3)], 2], [[r(64, 3)], 2],
    [[...G, r(62, 2)], 1], [[r(62, 2)], 1], [[r(62, 2)], 1], [[r(62, 2)], 1],
    [[...C, r(60, 1)], 4],
  ]);
}

export const exampleSongs = () => [scale(), ducklings()];
