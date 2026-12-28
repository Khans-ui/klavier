import { isIOS, isStandalone } from '../platform.js';
import { songProgress } from '../progress.js';
import { go } from '../router.js';
import { newSong } from '../song.js';
import { store } from '../store.js';
import { askText, button, h, icon, iconButton } from '../ui.js';
import { applyUpdate, updates } from '../updates.js';

export function progressText({ done, total }) {
  if (!total) return 'Noch keine Töne';
  if (done === total) return 'Sitzt komplett';
  return `${done} von ${total} ${total === 1 ? 'Abschnitt' : 'Abschnitten'} ${total === 1 || done === 1 ? 'sitzt' : 'sitzen'}`;
}

export const progressBar = (share) => {
  const bar = h('span', { class: 'progress', 'aria-hidden': 'true' }, h('i'));
  bar.firstChild.style.width = `${Math.round(share * 100)}%`;
  return bar;
};

export function libraryView(root) {
  const songs = [...store.songs.values()].sort((a, b) => b.updated - a.updated);
  const notices = h('div', { class: 'notices' });

  const showNotices = () => notices.replaceChildren(
    ...(updates.ready ? [h('div', { class: 'notice' }, h('p', {}, 'Es gibt eine neue Version der App.'), button('Jetzt laden', applyUpdate))] : []),
    ...(isIOS && !isStandalone ? [h('div', { class: 'notice warn' },
      h('p', {}, 'Du bist in Safari. Was du hier einträgst, fehlt später in der App auf dem Home-Bildschirm.'),
      button('So geht’s', () => go('install')))] : []),
    ...(store.works ? [] : [h('div', { class: 'notice warn' },
      h('p', {}, 'Hier lässt sich nichts speichern, vielleicht bist du im privaten Modus. Beim Schließen ist alles weg.'))]),
  );
  showNotices();
  updates.addEventListener('ready', showNotices);

  async function create() {
    const title = await askText({ title: 'Wie heißt das Lied?', placeholder: 'Titel', ok: 'Anlegen' });
    if (!title) return;
    const song = store.saveSong(newSong(title));
    go('editor', { songId: song.id });
  }

  root.append(
    h('header', { class: 'bar' },
      h('h1', {}, 'Meine Lieder'),
      button('Neues Lied', create, { symbol: 'plus', kind: 'primary' }),
      iconButton('options', 'Einstellungen', () => go('settings'))),
    h('main', { class: 'scroll' }, notices,
      h('div', { class: 'songs' }, songs.map((song) => {
        const progress = songProgress(song, store.progressOf(song.id));
        return h('button', { type: 'button', class: 'song', onclick: () => go('song', { songId: song.id }) },
          h('strong', {}, song.title),
          h('span', { class: `state${progress.total && progress.done === progress.total ? ' good' : ''}` }, progressText(progress)),
          progressBar(progress.share));
      })),
      !songs.length && h('p', { class: 'empty' }, icon('plus'), 'Hier ist noch nichts. Leg mit „Neues Lied“ los.')),
  );
  return () => updates.removeEventListener('ready', showNotices);
}
