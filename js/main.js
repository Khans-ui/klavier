import { audio } from './audio.js';
import { exampleSongs } from './examples.js';
import { isIOS, isStandalone } from './platform.js';
import { go, register } from './router.js';
import { askToPersist, store } from './store.js';
import { toast } from './ui.js';
import { watchUpdates } from './updates.js';
import { editorView } from './views/editor.js';
import { installView } from './views/install.js';
import { libraryView } from './views/library.js';
import { practiceView } from './views/practice.js';
import { settingsView } from './views/settings.js';
import { songView } from './views/song.js';

register({ library: libraryView, song: songView, editor: editorView, practice: practiceView, settings: settingsView, install: installView });

// iOS gibt den Ton erst nach einem Tipp frei. In Ansichten mit Ton weckt ihn deshalb jeder Tipp.
for (const type of ['touchend', 'click']) {
  document.addEventListener(type, () => audio.wanted && audio.ready(), { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && audio.sleep());
// Kein Hineinzoomen mit zwei Fingern, sonst verrutscht alles beim Akkord-Tippen
document.addEventListener('gesturestart', (e) => e.preventDefault());

store.addEventListener('failed', () => toast('Das ließ sich nicht speichern. Ist der iPhone-Speicher voll?'));

await store.load();
if (store.works && !store.settings.seeded) {
  for (const song of exampleSongs()) store.saveSong(song);
  store.set('seeded', true);
}
go(isIOS && !isStandalone ? 'install' : 'library');
askToPersist();
watchUpdates();
