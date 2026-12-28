// Lieder, Fortschritt und Einstellungen. Alles liegt in IndexedDB auf diesem Gerät,
// zusätzlich im Arbeitsspeicher, damit die Oberfläche nie warten muss.

const NAME = 'klavier';
const VERSION = 1;
const DEFAULTS = { mode: 'wait', click: true, along: false, savedAt: 0, seeded: false };

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

class Store extends EventTarget {
  songs = new Map();
  progress = new Map();
  settings = { ...DEFAULTS };
  works = true;
  #db = null;
  #waiting = new Map(); // was noch auf das Gerät muss: 'songs/abc' → [Ablage, Schlüssel, Inhalt]
  #writing = false;

  async load() {
    try {
      const [songs, progressKeys, progress, settingKeys, settings] = await this.#run(['songs', 'progress', 'settings'], 'readonly', (tx) => [
        tx.objectStore('songs').getAll(),
        tx.objectStore('progress').getAllKeys(), tx.objectStore('progress').getAll(),
        tx.objectStore('settings').getAllKeys(), tx.objectStore('settings').getAll(),
      ]);
      this.songs = new Map(songs.map((s) => [s.id, s]));
      this.progress = new Map(progressKeys.map((k, i) => [k, progress[i]]));
      this.settings = { ...DEFAULTS, ...Object.fromEntries(settingKeys.map((k, i) => [k, settings[i]])) };
    } catch (error) {
      console.error(error);
      this.works = false;
    }
  }

  progressOf(songId) {
    return this.progress.get(songId) ?? {};
  }

  saveSong(song) {
    const saved = { ...song, updated: Date.now() };
    this.songs.set(saved.id, saved);
    this.#write('songs', saved.id, saved);
    return saved;
  }

  removeSong(id) {
    this.songs.delete(id);
    this.progress.delete(id);
    this.#write('songs', id, null);
    this.#write('progress', id, null);
  }

  saveProgress(songId, progress) {
    this.progress.set(songId, progress);
    this.#write('progress', songId, progress);
  }

  set(key, value) {
    this.settings[key] = value;
    this.#write('settings', key, value);
  }

  /** Merkt etwas zum Speichern vor. `null` heißt löschen. */
  #write(name, key, value) {
    if (!this.works) return;
    this.#waiting.set(`${name}/${key}`, [name, key, value]);
    if (!this.#writing) this.#flush();
  }

  /** Schreibt alles Vorgemerkte zusammen. So staut sich nichts, und Lied und Fortschritt passen immer zueinander. */
  async #flush() {
    this.#writing = true;
    await null; // erst den ganzen Tipp zu Ende bearbeiten
    while (this.#waiting.size) {
      const batch = new Map(this.#waiting);
      this.#waiting.clear();
      try {
        await this.#run([...new Set([...batch.values()].map(([name]) => name))], 'readwrite', (tx) =>
          [...batch.values()].map(([name, key, value]) => {
            const target = tx.objectStore(name);
            if (value === null) return target.delete(key);
            return name === 'songs' ? target.put(value) : target.put(value, key);
          }));
      } catch (error) {
        console.error(error);
        this.#waiting = new Map([...batch, ...this.#waiting]); // beim nächsten Speichern noch mal versuchen
        this.dispatchEvent(new Event('failed'));
        break;
      }
    }
    this.#writing = false;
  }

  async #run(names, mode, work) {
    for (let attempt = 0; ; attempt++) {
      try {
        this.#db ??= await open();
        // „strict“: erst fertig, wenn es wirklich auf dem Gerät liegt
        const tx = this.#db.transaction(names, mode, { durability: 'strict' });
        const finished = new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = tx.onerror = () => reject(tx.error);
        });
        const requests = work(tx).map(done);
        // Sofort abschließen: So bleibt es gespeichert, auch wenn die App im selben Moment zugeht.
        if (mode === 'readwrite') tx.commit?.();
        return await Promise.all([...requests, finished]);
      } catch (error) {
        // iOS trennt die Verbindung manchmal, wenn die App im Hintergrund war. Einmal neu verbinden.
        this.#db?.close();
        this.#db = null;
        if (attempt || error?.name === 'QuotaExceededError') throw error;
      }
    }
  }
}

async function open() {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('songs', { keyPath: 'id' });
    request.result.createObjectStore('progress');
    request.result.createObjectStore('settings');
  };
  const db = await done(request);
  db.onversionchange = () => db.close();
  return db;
}

export const store = new Store();

/** Bittet darum, dass iOS die Daten nicht von allein löscht. */
export async function askToPersist() {
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}

export async function isPersisted() {
  try {
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}
