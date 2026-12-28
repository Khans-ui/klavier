import { makeBackup, readBackup } from '../backup.js';
import { go } from '../router.js';
import { newId } from '../song.js';
import { askToPersist, isPersisted, store } from '../store.js';
import { ask, button, h, iconButton, plural, toast } from '../ui.js';
import { applyUpdate, checkForUpdate, updates } from '../updates.js';
import { VERSION } from '../version.js';
import { awakeSupported } from '../wakelock.js';

const day = (time) => new Date(time).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

export function settingsView(root) {
  const saved = h('p', { class: 'note' });
  const safe = h('div', {});
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });

  const paint = async () => {
    saved.textContent = store.settings.savedAt ? `Zuletzt gesichert am ${day(store.settings.savedAt)}.` : 'Du hast noch nie gesichert.';
    const persisted = await isPersisted();
    safe.replaceChildren(
      h('p', { class: persisted ? 'ok' : '' }, persisted
        ? 'iOS löscht deine Lieder nicht von allein.'
        : 'iOS hat das noch nicht zugesagt. Sicher deine Lieder deshalb ab und zu als Datei.'),
      ...(persisted ? [] : [button('Noch mal anfragen', async () => {
        toast((await askToPersist()) ? 'Zugesagt.' : 'Noch nicht. Benutz die App ein paar Tage, dann noch mal.');
        paint();
      })]));
  };

  async function save() {
    const songs = [...store.songs.values()];
    const text = makeBackup(songs, Object.fromEntries(store.progress));
    const name = `Klavier-Lieder ${new Date().toLocaleDateString('sv')}.json`;
    if (await handOver(new File([text], name, { type: 'application/json' }))) {
      store.set('savedAt', Date.now());
      toast(`${plural(songs.length, 'Lied', 'Lieder')} gesichert.`);
      paint();
    }
  }

  async function restore(input) {
    const [chosen] = input.files;
    input.value = '';
    if (!chosen) return;
    let entries;
    try {
      entries = readBackup(await chosen.text());
    } catch (error) {
      return void ask('Das hat nicht geklappt', error.message, [['ok', 'Verstanden', 'primary']]);
    }
    const known = entries.filter((e) => store.songs.has(e.song.id)).length;
    let how = 'replace';
    if (known) {
      how = await ask(`${plural(entries.length, 'Lied', 'Lieder')} in der Datei`,
        known === 1 ? 'Eins davon hast du schon. Was soll damit passieren?' : `${known} davon hast du schon. Was soll damit passieren?`,
        [['replace', 'Durch die Datei ersetzen'], ['copy', 'Beide behalten', 'primary']]);
      if (!how) return;
    }
    for (const { song, progress } of entries) {
      const copy = how === 'copy' && store.songs.has(song.id);
      const target = copy ? { ...song, id: newId(), title: `${song.title} (Kopie)`.slice(0, 80) } : song;
      store.saveSong(target);
      store.saveProgress(target.id, progress);
    }
    toast(`${plural(entries.length, 'Lied', 'Lieder')} geladen.`);
  }

  const versionButton = button(updates.ready ? 'Neue Version laden' : 'Nach neuer Version suchen', async () => {
    if (updates.ready) return applyUpdate();
    versionButton.disabled = true;
    const found = await checkForUpdate().catch(() => null);
    versionButton.disabled = false;
    if (found) versionButton.lastChild.textContent = 'Neue Version laden';
    else toast(found === null ? 'Das hat nicht geklappt. Hast du Internet?' : 'Du hast schon die neueste.');
  });

  const card = (title, ...content) => h('section', { class: 'card' }, h('h2', {}, title), ...content);
  root.append(
    h('header', { class: 'bar' }, iconButton('back', 'Zurück', () => go('library')), h('h1', {}, 'Einstellungen')),
    h('main', { class: 'scroll cards' },
      card('Lieder sichern',
        h('p', {}, 'Speichert alle Lieder und deinen Fortschritt in einer Datei. Gut vor einem Handywechsel oder bevor du die App löschst.'),
        h('div', { class: 'row' }, button('Sichern', save, { symbol: 'share', kind: 'primary' }), button('Datei laden', () => file.click())),
        saved, file),
      card('Speicher', safe),
      card('Display', h('p', { class: awakeSupported ? 'ok' : '' }, awakeSupported
        ? 'Beim Üben und Eintragen bleibt das Display an.'
        : 'Dein iPhone kann das Display hier nicht anlassen. Stell in den iPhone-Einstellungen unter „Anzeige & Helligkeit“ die automatische Sperre auf „Nie“.')),
      card('App',
        h('p', {}, `Version ${VERSION}. Alles bleibt auf diesem Gerät.`),
        h('div', { class: 'row' }, versionButton),
        h('p', { class: 'note' }, 'Klavierklang: Salamander Grand Piano von Alexander Holm, Lizenz CC BY 3.0, gekürzt.'))));
  paint();
}

/** Übergibt die Datei: auf dem iPhone über „Teilen“, sonst als Download. */
async function handOver(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
