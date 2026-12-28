// Töne sind MIDI-Nummern: 21 = tiefstes A, 60 = mittleres C, 108 = höchstes C.
export const LOWEST = 21;
export const HIGHEST = 108;
export const MIDDLE_C = 60;
export const WHITE_KEYS = 52;
export const BLACK_WIDTH = 0.6;

const SHARPS = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'Ais', 'H'];
const FLATS = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];
const WHITE_BELOW = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const BLACK_SHIFT = { 1: -0.09, 3: 0.09, 6: -0.12, 8: 0, 10: 0.12 };

export const isBlack = (m) => m % 12 in BLACK_SHIFT;

/** Deutscher Notenname, also H statt B. Schwarze Tasten wahlweise als Cis oder Des. */
export const noteName = (m, flats = false) => (flats ? FLATS : SHARPS)[m % 12];

/** Wievielte weiße Taste von links (0 bis 51). Bei schwarzen: die weiße links daneben. */
export const whiteIndex = (m) => Math.floor(m / 12) * 7 + WHITE_BELOW[m % 12] - 12;

/** Lage einer Taste, gemessen in Breiten einer weißen Taste. */
export function keyRect(m) {
  const i = whiteIndex(m);
  if (!isBlack(m)) return { x: i, w: 1 };
  return { x: i + 1 + BLACK_SHIFT[m % 12] - BLACK_WIDTH / 2, w: BLACK_WIDTH };
}

/** Erste und letzte weiße Taste, die man sehen muss, damit diese Taste ganz im Bild ist. */
export function whiteSpan(m) {
  const i = whiteIndex(m);
  return isBlack(m) ? [i, i + 1] : [i, i];
}
