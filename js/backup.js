import { cleanSong } from './song.js';

const FORMAT = 'klavier-lieder';

export function makeBackup(songs, progress) {
  return JSON.stringify({ format: FORMAT, version: 1, saved: new Date().toISOString(), songs, progress }, null, 1);
}

/** Liest eine Sicherung. Wirft einen Fehler mit verständlichem Text, wenn die Datei nicht passt. */
export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Das ist keine Lieder-Datei aus dieser App.');
  }
  if (data?.format !== FORMAT || !Array.isArray(data.songs)) {
    throw new Error('Das ist keine Lieder-Datei aus dieser App.');
  }
  if (data.version > 1) throw new Error('Die Datei kommt aus einer neueren Version. Aktualisiere zuerst die App.');
  const entries = data.songs.map((raw) => ({ song: cleanSong(raw), progress: cleanProgress(data.progress?.[raw?.id]) }));
  const good = entries.filter((e) => e.song);
  if (!good.length) throw new Error('In der Datei sind keine Lieder.');
  return good;
}

function cleanProgress(raw) {
  const result = {};
  for (const [key, p] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!/^[rlb]-[0-9a-z]+$/.test(key) || !p || typeof p !== 'object') continue;
    const streak = Number.isInteger(p.streak) ? Math.min(3, Math.max(0, p.streak)) : 0;
    result[key] = { streak, done: p.done === true, last: Number.isFinite(p.last) ? p.last : 0 };
  }
  return result;
}
