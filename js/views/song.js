import { noteName } from '../notes.js';
import { GOAL, PHASES, isDone, nextSection, phaseState, phasesOf, playable, songProgress } from '../progress.js';
import { go } from '../router.js';
import { store } from '../store.js';
import { button, h, icon, iconButton } from '../ui.js';
import { progressBar, progressText } from './library.js';

/** Drei Punkte für drei saubere Durchgänge, oder ein Haken, wenn es sitzt. */
export const dots = ({ streak, done }) => (done
  ? h('span', { class: 'dots done' }, icon('check'))
  : h('span', { class: 'dots' }, Array.from({ length: GOAL }, (_, i) => h('i', { class: i < streak ? 'on' : '' }))));

/** Die ersten Töne eines Abschnitts als Text, damit man ihn wiedererkennt. */
function preview(section, flats) {
  const main = section.steps.some((s) => s.notes.some((n) => n.h === 'r')) ? 'r' : 'l';
  return section.steps
    .map((s) => s.notes.filter((n) => n.h === main).map((n) => noteName(n.m, flats)).join('+'))
    .filter(Boolean).join('  ');
}

export function songView(root, { songId }) {
  const song = store.songs.get(songId);
  if (!song) return void go('library');
  const progress = store.progressOf(songId);
  const summary = songProgress(song, progress);
  const sections = playable(song);
  const next = nextSection(song, progress);
  const practice = (params) => go('practice', { songId, ...params });

  root.append(
    h('header', { class: 'bar' },
      iconButton('back', 'Zurück zu den Liedern', () => go('library')),
      h('h1', {}, song.title),
      button('Bearbeiten', () => go('editor', { songId }), { symbol: 'pencil' })),
    sections.length
      ? h('main', { class: 'song-page' },
        h('aside', {},
          h('p', { class: `state${next ? '' : ' good'}` }, progressText(summary)),
          progressBar(summary.share),
          next && button(summary.share ? 'Weiter üben' : 'Üben', () => practice({ sectionId: next.id }), { kind: 'primary big' }),
          button('Ganzes Lied üben', () => practice({}), { kind: next ? '' : 'primary big' }),
          button('Ganzes Lied anhören', () => practice({ play: true }), { symbol: 'play' })),
        h('div', { class: 'scroll sections' }, sections.map((section, i) =>
          h('div', { class: `section${section === next ? ' next' : ''}` },
            h('button', { type: 'button', class: 'open', onclick: () => practice({ sectionId: section.id }) },
              h('span', { class: 'number' }, isDone(progress, section.steps) ? icon('check') : String(i + 1)),
              h('span', { class: 'what' }, h('strong', {}, `Abschnitt ${i + 1}`), h('span', { class: 'tones' }, preview(section, song.flats))),
              h('span', { class: 'phases' }, phasesOf(section.steps).map((p) =>
                h('span', { class: 'phase', 'data-hand': p }, h('small', {}, PHASES[p]), dots(phaseState(progress, section.steps, p)))))),
            iconButton('play', `Abschnitt ${i + 1} vorspielen`, () => practice({ sectionId: section.id, play: true }))))))
      : h('main', { class: 'empty-song' },
        h('p', {}, 'In diesem Lied sind noch keine Töne.'),
        button('Töne eintragen', () => go('editor', { songId }), { kind: 'primary big', symbol: 'pencil' })),
  );
}
